// 姿勢判斷邏輯（純函式，不依賴 DOM）
// 座標皆為正規化座標（0–1），以 w/h 換算成像素後再算距離與角度，避免長寬比造成誤差。
// 手部用 MediaPipe 的 21 點；全身用 COCO 17 點（任何全身模型的輸出都先轉成這個格式）。
// 所有門檻都放在設定 t 裡，可以在網頁上調整。
import { KP } from "./pose-models.js";

export const GESTURE_DEFAULTS = {
  // 手部
  fingerAngle: 150,  // 手指中間關節（PIP）打直超過此角度才算伸直
  tipRatio: 1.1,     // 指尖離手腕要比 PIP 遠這個倍數
  thumbAngle: 140,   // 拇指 IP 關節打直超過此角度
  thumbSpread: 0.55, // 拇指尖離食指根部要超過「掌長 × 此值」
  okDist: 0.25,      // OK 手勢：拇指與食指指尖距離小於「掌長 × 此值」
  stableFrames: 5,   // 同一個結果要連續出現幾幀才顯示
  // 全身
  minScore: { mediapipe: 0.5, movenet: 0.3, yolo: 0.5, rtmo: 0.5 },
  squatKnee: 100,    // 膝蓋角度小於此值為深蹲
  halfKnee: 150,     // 小於此值為半蹲
  standKnee: 160,    // 大於此值為站立
  tElbow: 150,       // T 字：手肘打直超過此角度
  tTol: 0.35,        // T 字：手腕與肩膀的高度差小於「軀幹長 × 此值」
  tSpread: 2.5,      // T 字：兩手腕距離大於「肩寬 × 此值」
  tilt: 15,          // 肩線傾斜超過此角度為身體傾斜
};

const deg = v => `${v}°`;
const x2 = v => v.toFixed(2);
export const GESTURE_SLIDERS = {
  hand: [
    { key: "fingerAngle", label: "手指伸直角度", min: 100, max: 175, step: 1, fmt: deg },
    { key: "tipRatio", label: "指尖距離倍數", min: 0.9, max: 1.5, step: 0.01, fmt: x2 },
    { key: "thumbAngle", label: "拇指伸直角度", min: 100, max: 175, step: 1, fmt: deg },
    { key: "thumbSpread", label: "拇指張開距離（掌長倍數）", min: 0.2, max: 1, step: 0.01, fmt: x2 },
    { key: "okDist", label: "OK 指尖距離（掌長倍數）", min: 0.1, max: 0.6, step: 0.01, fmt: x2 },
    { key: "stableFrames", label: "連續幾幀才顯示", min: 1, max: 20, step: 1, fmt: v => `${v} 幀` },
  ],
  pose: [
    { key: "minScore", label: "關節可信度門檻", min: 0.1, max: 0.9, step: 0.05, fmt: x2 },
    { key: "squatKnee", label: "深蹲：膝蓋小於", min: 60, max: 140, step: 1, fmt: deg },
    { key: "halfKnee", label: "半蹲：膝蓋小於", min: 100, max: 170, step: 1, fmt: deg },
    { key: "standKnee", label: "站立：膝蓋大於", min: 130, max: 179, step: 1, fmt: deg },
    { key: "tElbow", label: "T 字：手肘大於", min: 100, max: 179, step: 1, fmt: deg },
    { key: "tTol", label: "T 字：手腕與肩高度差（軀幹倍數）", min: 0.1, max: 1, step: 0.05, fmt: x2 },
    { key: "tSpread", label: "T 字：兩手距離（肩寬倍數）", min: 1.5, max: 4, step: 0.1, fmt: v => v.toFixed(1) },
    { key: "tilt", label: "身體傾斜：肩線大於", min: 5, max: 45, step: 1, fmt: deg },
    { key: "stableFrames", label: "連續幾幀才顯示", min: 1, max: 20, step: 1, fmt: v => `${v} 幀` },
  ],
};

export function handRules(t) {
  return [
    "握拳 ✊：五指全彎",
    "張開手掌 🖐️：五指全伸",
    "比讚 👍／倒讚 👎：只有拇指伸直，朝上或朝下",
    "YA ✌️：食指＋中指",
    "指向 ☝️：只有食指",
    `OK 👌：拇指與食指指尖距離 < 掌長 × ${t.okDist.toFixed(2)}，其餘三指伸直`,
    "我愛你 🤟：拇指＋食指＋小指",
    "打電話 🤙：拇指＋小指",
    "數字 1–4：依伸直手指數量（5 根全伸是張開手掌）",
    `手指伸直：中間關節 > ${t.fingerAngle}°，且指尖離手腕是關節的 ${t.tipRatio.toFixed(2)} 倍以上`,
  ];
}

export function poseRules(t) {
  return [
    "雙手舉高 🙌：兩手腕高於鼻子",
    "舉左手／舉右手：單手腕高於鼻子",
    `T 字：雙臂打直（手肘 > ${t.tElbow}°）且與肩同高`,
    `深蹲：膝蓋角度 < ${t.squatKnee}°（含自動計數）`,
    `半蹲：膝蓋角度 ${t.squatKnee}°–${t.halfKnee}°`,
    `站立：膝蓋角度 > ${t.standKnee}°`,
    `身體傾斜：肩線傾斜 > ${t.tilt}°`,
  ];
}

export function makeGeometry(w, h) {
  const px = p => ({ x: p.x * w, y: p.y * h });
  const dist = (a, b) => Math.hypot((a.x - b.x) * w, (a.y - b.y) * h);
  // 以 b 為頂點的夾角（度）
  const angle = (a, b, c) => {
    const ax = (a.x - b.x) * w, ay = (a.y - b.y) * h;
    const cx = (c.x - b.x) * w, cy = (c.y - b.y) * h;
    const den = Math.hypot(ax, ay) * Math.hypot(cx, cy) || 1;
    const cos = Math.max(-1, Math.min(1, (ax * cx + ay * cy) / den));
    return Math.acos(cos) * 180 / Math.PI;
  };
  return { px, dist, angle };
}

const FINGERS = [[5, 6, 7, 8], [9, 10, 11, 12], [13, 14, 15, 16], [17, 18, 19, 20]];

// 回傳每根手指是否伸直，以及判斷用的角度（拇指為 IP 關節，其餘為 PIP 關節）
export function fingerStates(lm, g, t = GESTURE_DEFAULTS) {
  const palm = g.dist(lm[0], lm[9]);
  const thumbAngle = g.angle(lm[2], lm[3], lm[4]);
  // 拇指：指尖遠離食指根部且 IP 關節夠直
  const thumb = g.dist(lm[4], lm[5]) > palm * t.thumbSpread && thumbAngle > t.thumbAngle;
  const angles = [thumbAngle];
  // 其餘四指：PIP 關節打直，且指尖比 PIP 更遠離手腕
  const rest = FINGERS.map(([m, p, d, tip]) => {
    const a = g.angle(lm[m], lm[p], lm[d]);
    angles.push(a);
    return a > t.fingerAngle && g.dist(lm[tip], lm[0]) > g.dist(lm[p], lm[0]) * t.tipRatio;
  });
  return { states: [thumb, ...rest], angles };
}

export function classifyHand(lm, g, t = GESTURE_DEFAULTS) {
  const { states, angles } = fingerStates(lm, g, t);
  const [, , M, R, P] = states;
  const count = states.filter(Boolean).length;
  const palm = g.dist(lm[0], lm[9]);
  const key = states.map(b => (b ? 1 : 0)).join("");
  let label;
  if (g.dist(lm[4], lm[8]) < palm * t.okDist && M && R && P) label = "OK 👌";
  else if (key === "00000") label = "握拳 ✊";
  else if (key === "11111") label = "張開手掌 🖐️";
  else if (key === "10000") label = lm[4].y < lm[2].y ? "比讚 👍" : "倒讚 👎";
  else if (key === "01100") label = "YA ✌️";
  else if (key === "01000") label = "指向 ☝️";
  else if (key === "11001") label = "我愛你 🤟";
  else if (key === "10001") label = "打電話 🤙";
  else label = `數字 ${count}`;
  return { label, states, angles, count };
}

// kps：COCO 17 點。回傳 { label, data, knee }；knee 為雙膝平均角度（腿不在畫面時為 null），供深蹲計數使用
export function classifyPose(kps, g, t = GESTURE_DEFAULTS, kind = "mediapipe") {
  const minScore = t.minScore?.[kind] ?? 0.5;
  const vis = (...ids) => ids.every(i => kps[i].score >= minScore);
  const { nose, lSh, rSh, lEl, rEl, lWr, rWr, lHip, rHip, lKnee, rKnee, lAnk, rAnk } = KP;
  const out = [], data = {};

  if (vis(lSh, lEl, lWr)) data["左手肘"] = g.angle(kps[lSh], kps[lEl], kps[lWr]);
  if (vis(rSh, rEl, rWr)) data["右手肘"] = g.angle(kps[rSh], kps[rEl], kps[rWr]);

  const lUp = vis(lWr, nose) && kps[lWr].y < kps[nose].y;
  const rUp = vis(rWr, nose) && kps[rWr].y < kps[nose].y;
  let tPose = false;
  if (vis(lSh, rSh, lHip, rHip) && data["左手肘"] != null && data["右手肘"] != null) {
    const shY = (g.px(kps[lSh]).y + g.px(kps[rSh]).y) / 2;
    const torso = g.dist({ x: (kps[lSh].x + kps[rSh].x) / 2, y: (kps[lSh].y + kps[rSh].y) / 2 },
      { x: (kps[lHip].x + kps[rHip].x) / 2, y: (kps[lHip].y + kps[rHip].y) / 2 });
    const near = i => Math.abs(g.px(kps[i]).y - shY) < torso * t.tTol;
    tPose = data["左手肘"] > t.tElbow && data["右手肘"] > t.tElbow && near(lWr) && near(rWr) &&
      g.dist(kps[lWr], kps[rWr]) > g.dist(kps[lSh], kps[rSh]) * t.tSpread;
  }

  if (lUp && rUp) out.push("雙手舉高 🙌");
  else if (lUp) out.push("舉左手 ✋");
  else if (rUp) out.push("舉右手 ✋");
  else if (tPose) out.push("T 字");

  let knee = null;
  if (vis(lHip, rHip, lKnee, rKnee, lAnk, rAnk)) {
    const lk = g.angle(kps[lHip], kps[lKnee], kps[lAnk]);
    const rk = g.angle(kps[rHip], kps[rKnee], kps[rAnk]);
    knee = (lk + rk) / 2;
    data["左膝"] = lk;
    data["右膝"] = rk;
    if (knee < t.squatKnee) out.push("深蹲 🏋️");
    else if (knee < t.halfKnee) out.push("半蹲");
    else if (knee > t.standKnee) out.push("站立 🧍");
  } else {
    data["腿部"] = "不在畫面中";
  }

  if (vis(lSh, rSh)) {
    const a = g.px(kps[lSh]), b = g.px(kps[rSh]);
    const tilt = Math.abs(Math.atan2(a.y - b.y, a.x - b.x) * 180 / Math.PI);
    const tiltDeg = Math.min(tilt, 180 - tilt);
    data["肩線傾斜"] = tiltDeg;
    if (tiltDeg > t.tilt) out.push("身體傾斜");
  }

  return { label: out.length ? out.join("・") : "一般姿勢", data, knee };
}

// 深蹲計數：膝蓋小於深蹲角度視為蹲下，再站到大於站立角度算完成一下
export function createSquatCounter() {
  let down = false, count = 0;
  return {
    update(knee, t = GESTURE_DEFAULTS) {
      if (knee == null) return false;
      if (knee < t.squatKnee) down = true;
      if (knee > t.standKnee && down) { down = false; count++; return true; }
      return false;
    },
    get count() { return count; },
    reset() { down = false; count = 0; },
  };
}

// 同一判斷需連續出現 n 幀才確定，避免畫面跳動
export function createStabilizer() {
  let label = null, streak = 0, committed = null;
  return {
    push(next, n = 5) {
      if (next === label) streak++; else { label = next; streak = 1; }
      if (streak >= n && committed !== next) { committed = next; return { value: committed, changed: true }; }
      return { value: committed, changed: false };
    },
    reset() { label = null; streak = 0; committed = null; },
  };
}
