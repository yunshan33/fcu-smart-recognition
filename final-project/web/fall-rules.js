// 跌倒判斷規則（純函式，不依賴 DOM）
// 規則來源：zhahoi/yolov8-pose-fall-detection（依專利 202311633969.8 的人體關鍵點規則）
// 輸入為 COCO 17 點（和參考專案的 YOLOv8-pose 同樣的點位），任何模型的輸出都先轉成這個格式。
// 每條規則都可以停用、調整門檻；修正過的地方見各規則註解。
import { KP } from "./pose-models.js";

const { lSh, rSh, lHip, rHip, lKnee, rKnee, lAnk, rAnk } = KP;
// 外接框只用頭、軀幹、腿（不含手臂），避免張開雙臂被當成躺下
const BOX_POINTS = [0, 1, 2, 3, 4, lSh, rSh, lHip, rHip, lKnee, rKnee, lAnk, rAnk];

// 設定分成三組：判斷規則（快速設定「靈敏／標準／嚴格」只改這組）、警報與解除、偵測人數
export const DEFAULTS = {
  enabled: { r1: true, r2: true, r3: true, r4: true, r5: true },
  minRules: 1,                              // 同時成立幾條規則才算「疑似跌倒」
  minScore: { mediapipe: 0.5, movenet: 0.25, yolo: 0.4, rtmo: 0.5 }, // 關節可信度低於此值視為看不到（各模型的分數尺度不同；依實測調整）
  r1Margin: 0,     // 規則 1：肩膀比腳踝高出的距離（身高倍數）≤ 此值就成立。0 = 原版「肩膀不高於腳踝」
  r2Margin: 0,     // 規則 2：肩膀比膝蓋高出的距離（身高倍數）< 此值就成立。0 = 原版「肩膀低於膝蓋」
  aspectRatio: 0.9, // 規則 3：外接框寬／高 超過此值
  th1: 30,         // 規則 4：髖→膝連線與地面夾角，較小者低於此值
  th2: 70,         //          且較大者也低於此值
  th3: 70,         // 規則 5：肩-髖-膝夾角低於此值
  th4: 30,         //          且髖-膝-踝夾角低於此值
  holdMs: 1000,    // 疑似狀態持續多久才發出警報
  releaseMs: 600,  // 規則不成立持續多久才解除（避免偵測閃爍造成重新計時）
  dropSpeed: 1.2,  // 軀幹中心下降速度（身高／秒）超過此值視為「急速倒下」，警報等待時間縮短
  tiltOn: false,   // 軀幹傾倒條件：開啟時，軀幹與地面夾角要小於 tiltMax 才算疑似跌倒（排除坐椅子、蹲下）
  tiltMax: 45,
  lowHipOn: true,  // 坐、蹲過濾：肩膀沒有低於膝蓋、軀幹大致直立、髖部明顯離地時，看起來像坐著或蹲著，
                   //           除非剛剛急速倒下，否則不算疑似跌倒
  hipLiftMax: 0.15, //          髖部比腳踝高出的距離（身高倍數）低於此值算貼近地面
  ankleExtra: 0.1,  //          量髖部高度用的腳踝，可信度要比一般門檻再高這麼多

  // 警報與解除
  softMs: 5000,       // 確認跌倒後先小聲提醒多久，才轉大聲警報
  handCancel: true,   // 小聲提醒階段舉手可取消
  handHoldMs: 1000,
  standHoldMs: 2000,  // 站起來（或被扶起）要維持多久才解除
  uprightDeg: 60,     // 軀幹與地面夾角大於此值視為直立
  helperCancel: true, // 有人走到倒地者身邊並停留，就解除
  helperDist: 1.0,    // 「身邊」的距離（倒地者身高倍數）
  helperHoldMs: 2000,
  headFirst: true,    // 頭部先著地時跳過小聲提醒，直接大聲警報（實驗功能）
  headSpeed: 2.0,     // 頭部下降速度（身高／秒）超過此值才算
  videoInstant: true, // 載入影片時逐格分析（每秒 15 張），規則一成立就判定跌倒、不等持續時間（評估公開資料集的短影片用；鏡頭監看不受影響）

  maxPeople: 4,       // 同時偵測人數上限（還會受模型本身上限限制）
};

// 快速設定只影響這些鍵
export const RULE_KEYS = ["enabled", "minRules", "minScore", "r1Margin", "r2Margin", "aspectRatio", "th1", "th2", "th3", "th4", "holdMs", "releaseMs", "dropSpeed"];

const SENSITIVE = {
  enabled: { r1: true, r2: true, r3: true, r4: true, r5: true },
  minRules: 1, minScore: { mediapipe: 0.4, movenet: 0.2, yolo: 0.35, rtmo: 0.4 },
  r1Margin: 0.05, r2Margin: 0.05, aspectRatio: 0.8, th1: 35, th2: 75, th3: 80, th4: 40,
  holdMs: 700, releaseMs: 800, dropSpeed: 1.0,
};
const STRICT = {
  enabled: { r1: true, r2: true, r3: true, r4: true, r5: true },
  minRules: 2, minScore: { mediapipe: 0.6, movenet: 0.3, yolo: 0.5, rtmo: 0.6 },
  r1Margin: 0, r2Margin: -0.02, aspectRatio: 1.1, th1: 25, th2: 60, th3: 60, th4: 25,
  holdMs: 2000, releaseMs: 500, dropSpeed: 1.5,
};
export const PRESETS = [
  { id: "sensitive", label: "靈敏", detail: "比較容易觸發，適合不想漏掉任何跌倒" },
  { id: "standard", label: "標準", detail: "參考專案的原始門檻" },
  { id: "strict", label: "嚴格", detail: "至少 2 條規則同時成立、持續 2 秒才警報，誤報較少" },
];
// 回傳該快速設定的「判斷規則」數值（只含 RULE_KEYS）
export function presetValues(id) {
  const src = id === "sensitive" ? SENSITIVE : id === "strict" ? STRICT : DEFAULTS;
  return structuredClone(Object.fromEntries(RULE_KEYS.map(k => [k, src[k]])));
}
// 完整預設值（含警報設定）
export function defaultConfig() { return structuredClone(DEFAULTS); }

export const RULES = [
  { id: "r1", name: "肩膀低於腳踝", detail: "兩肩中較高者，比腳踝中點高不到門檻" },
  { id: "r2", name: "肩膀低於膝蓋", detail: "兩肩中較低者，比膝蓋高不到門檻" },
  { id: "r3", name: "身體橫躺", detail: "頭、軀幹、腿的外接框寬高比超過門檻" },
  { id: "r4", name: "大腿接近水平", detail: "髖→膝連線與地面的夾角過小" },
  { id: "r5", name: "身體蜷縮", detail: "肩-髖-膝與髖-膝-踝同時彎折" },
];

const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

function vecAngle(ax, ay, bx, by) {
  const den = Math.hypot(ax, ay) * Math.hypot(bx, by);
  if (!den) return 180;
  return Math.acos(Math.max(-1, Math.min(1, (ax * bx + ay * by) / den))) * 180 / Math.PI;
}

// 線段與水平線的夾角，0°（水平）～90°（垂直）
function toGround(a, b) {
  return Math.atan2(Math.abs(b.y - a.y), Math.abs(b.x - a.x)) * 180 / Math.PI;
}

// kps：COCO 17 點（正規化座標＋score）；w、h：影像像素尺寸；kind：模型種類（決定可信度門檻）
// 回傳每條規則是否成立（看不到相關關節時為 undefined）與量測值
export function evaluateFall(kps, w, h, t = DEFAULTS, kind = "mediapipe") {
  const minScore = t.minScore?.[kind] ?? 0.5;
  const P = i => ({ x: kps[i].x * w, y: kps[i].y * h });
  const ok = (...ids) => ids.every(i => kps[i].score >= minScore);
  const hits = {}, metrics = {};

  // 軀幹中心與長度：用於身高估計、追蹤與下降速度
  let torso = null;
  if (ok(lSh, rSh, lHip, rHip)) {
    const sh = mid(P(lSh), P(rSh)), hip = mid(P(lHip), P(rHip));
    torso = { c: mid(sh, hip), len: Math.hypot(sh.x - hip.x, sh.y - hip.y) };
  }
  const boxPts = BOX_POINTS.filter(i => ok(i)).map(P);
  let box = null;
  if (boxPts.length >= 2) {
    const xs = boxPts.map(p => p.x), ys = boxPts.map(p => p.y);
    box = { w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
  }
  // 身高估計：軀幹長 × 3（不受躺下的方向影響）；看不到軀幹時用外接框較長邊
  const height = torso?.len ? torso.len * 3 : box ? Math.max(box.w, box.h) : 0;

  // 規則 1：原版只比較上下（門檻 0），這裡把差距換算成身高倍數，可以設容許值
  if (ok(lSh, rSh, lAnk, rAnk) && height > 0) {
    const ankle = mid(P(lAnk), P(rAnk));
    metrics.r1 = (ankle.y - Math.min(P(lSh).y, P(rSh).y)) / height;
    hits.r1 = metrics.r1 <= t.r1Margin;
  }

  // 規則 2
  if (ok(lSh, rSh, lKnee, rKnee) && height > 0) {
    metrics.r2 = (Math.min(P(lKnee).y, P(rKnee).y) - Math.max(P(lSh).y, P(rSh).y)) / height;
    hits.r2 = metrics.r2 < t.r2Margin;
  }

  // 規則 3（原版用全部 17 點，手臂張開時會誤判，這裡排除手臂）
  if (boxPts.length >= 6 && box.h > 0) {
    metrics.r3 = box.w / box.h;
    hits.r3 = metrics.r3 > t.aspectRatio;
  }

  // 規則 4（原版用 |atan2|，膝蓋在髖部左側時會得到接近 180° 而漏判；改成與地面的銳角）
  if (ok(lHip, rHip, lKnee, rKnee)) {
    const hip = mid(P(lHip), P(rHip));
    const a1 = toGround(hip, P(lKnee)), a2 = toGround(hip, P(rKnee));
    metrics.r4 = [Math.min(a1, a2), Math.max(a1, a2)];
    hits.r4 = metrics.r4[0] < t.th1 && metrics.r4[1] < t.th2;
  }

  // 規則 5
  if (ok(lSh, rSh, lHip, rHip, lKnee, rKnee, lAnk, rAnk)) {
    const sh = mid(P(lSh), P(rSh)), hip = mid(P(lHip), P(rHip));
    const knee = mid(P(lKnee), P(rKnee)), ank = mid(P(lAnk), P(rAnk));
    metrics.r5 = [
      vecAngle(sh.x - hip.x, sh.y - hip.y, knee.x - hip.x, knee.y - hip.y),
      vecAngle(hip.x - knee.x, hip.y - knee.y, ank.x - knee.x, ank.y - knee.y),
    ];
    hits.r5 = metrics.r5[0] < t.th3 && metrics.r5[1] < t.th4;
  }

  // 軀幹與地面的夾角：90° 直立、0° 橫躺（看不到軀幹時為 undefined）
  let tilt;
  if (ok(lSh, rSh, lHip, rHip)) tilt = toGround(mid(P(lSh), P(rSh)), mid(P(lHip), P(rHip)));
  metrics.tilt = tilt;

  // 髖部離地高度（身高倍數）：腳踝比髖部低多少。坐椅子、蹲著約 0.2–0.3，坐倒或躺在地上接近 0。
  // 腳被桌子等擋住時，模型常把腳踝猜在膝蓋旁邊；小腿短於大腿一半就當作看不到。
  const dist = (a, b) => Math.hypot(P(a).x - P(b).x, P(a).y - P(b).y);
  const sure = i => kps[i].score >= minScore + (t.ankleExtra ?? 0); // 量髖部高度的腳踝要比一般關節更確定
  const ankles = [[lAnk, lKnee, lHip], [rAnk, rKnee, rHip]]
    .filter(([a, k, hp]) => sure(a) && ok(k, hp) && dist(a, k) >= 0.5 * dist(k, hp)).map(([a]) => a);
  if (ok(lHip, rHip) && ankles.length && height > 0) {
    metrics.hipLift = (Math.max(...ankles.map(i => P(i).y)) - mid(P(lHip), P(rHip)).y) / height;
  }
  // 像坐著或蹲著：肩膀沒有低於膝蓋或腳踝（規則 1、2 不成立）、軀幹大致直立（與地面夾角 45° 以上），
  // 而且髖部明顯離地；看不到腳時，只有「大腿水平」「蜷縮」成立才當作坐著
  const on = id => hits[id] && t.enabled?.[id] !== false;
  const onlySitRules = !on("r3") && !on("r1") && !on("r2");
  const hipsUp = metrics.hipLift !== undefined ? metrics.hipLift >= t.hipLiftMax : onlySitRules;
  const sitLike = !on("r1") && !on("r2") && tilt !== undefined && tilt >= 45 && hipsUp;
  // 軀幹傾倒條件：看不到軀幹時不擋（交給規則判斷）
  const gate = !t.tiltOn || tilt === undefined || tilt < t.tiltMax;

  const active = RULES.filter(r => t.enabled?.[r.id] !== false && hits[r.id]).length;
  const visible = kps.filter(k => k.score >= minScore).length;
  const suspect = active >= t.minRules && gate;
  return { hits, metrics, active, visible, gate, suspect, sitLike: suspect && sitLike, torso, tilt };
}

// 套用坐、蹲過濾後是否算疑似跌倒；recentDrop：這個人剛剛急速倒下過（單張圖片沒有這項資訊）
export function isSuspect(res, t, recentDrop = false) {
  return res.suspect && !(t.lowHipOn && res.sitLike && !recentDrop);
}
