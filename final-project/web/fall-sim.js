// 模擬骨架（純函式，不依賴 DOM，可在 Node 測試）
// 用幾個關節角度描述一個姿勢，換算成 COCO 17 點，讓「示範模式」和自動測試
// 不用鏡頭、不用真人影片，也能把跌倒、坐下、蹲下、舉手、站起來、有人協助等情境
// 完整跑過一次判斷規則與兩段式警報。這是簡化的 2D 骨架，只用來展示與檢查程式邏輯，
// 不能取代真人影片的準確度測試。

// 各段長度（身高倍數）
const SEG = { torso: 0.3, neck: 0.13, thigh: 0.245, shin: 0.245, upperArm: 0.16, foreArm: 0.15, shoulder: 0.1, hip: 0.07 };
const rad = d => d * Math.PI / 180;
// 軀幹、頭往上的方向：0° 直立，90° 向右橫躺
const up = a => ({ x: Math.sin(rad(a)), y: -Math.cos(rad(a)) });
// 四肢往下的方向：0° 垂直向下，90° 水平向右，-90° 水平向左，180° 向上
const down = a => ({ x: Math.sin(rad(a)), y: Math.cos(rad(a)) });
const add = (p, d, len) => ({ x: p.x + d.x * len, y: p.y + d.y * len });

// 常用姿勢（角度單位：度）
// t 軀幹；lt/rt 左右大腿；ls/rs 左右小腿；la/ra 左右上臂；lf/rf 左右前臂
export const POSES = {
  stand: { t: 0, lt: 3, ls: 0, rt: -3, rs: 0, la: 8, lf: 5, ra: -8, rf: -5 },
  stepA: { t: 2, lt: 18, ls: 5, rt: -14, rs: -8, la: -14, lf: -6, ra: 14, rf: 8 },
  stepB: { t: 2, lt: -14, ls: -8, rt: 18, rs: 5, la: 14, lf: 8, ra: -14, rf: -6 },
  // 往右倒下後橫躺，雙手沿著身體
  lie: { t: 88, lt: -91, ls: -90, rt: -87, rs: -86, la: -80, lf: -86, ra: -96, rf: -90 },
  // 躺著舉起一隻手
  lieHand: { t: 88, lt: -91, ls: -90, rt: -87, rs: -86, la: 178, lf: 180, ra: -96, rf: -90 },
  // 坐在地上（剛撐起上半身）
  sitFloor: { t: 15, lt: -88, ls: -90, rt: -84, rs: -88, la: 25, lf: 10, ra: -20, rf: -10 },
  // 單膝跪起
  kneel: { t: 8, lt: 70, ls: 0, rt: -5, rs: -88, la: 20, lf: 30, ra: -15, rf: -10 },
  // 坐椅子：大腿水平、小腿垂直
  chair: { t: -5, lt: 90, ls: 0, rt: 86, rs: 2, la: 25, lf: 80, ra: 20, rf: 75 },
  // 蹲下撿東西
  squat: { t: 32, lt: 72, ls: -25, rt: 66, rs: -22, la: 40, lf: 30, ra: 35, rf: 25 },
};

// 把姿勢換算成 COCO 17 點（正規化座標）。腳、膝、髖、肩、頭中最低的那一點貼在地面上。
// opt：{ x 髖部中點的水平位置（0–1）、height 站立身高（畫面高度的比例）、floor 地面位置（0–1）、W、H、score、rand }
export function poseToKps(pose, { x = 0.5, height = 0.55, floor = 0.92, W = 1280, H = 720, score = 0.9, rand = null } = {}) {
  const s = height * H;
  const hip = { x: 0, y: 0 };
  const side = (w, a) => ({ x: Math.cos(rad(a)) * w * s, y: 0 }); // 左右寬度只算水平投影，橫躺時兩側重疊
  const P = {};
  const tu = up(pose.t);
  const shMid = add(hip, tu, SEG.torso * s);
  const head = add(shMid, tu, SEG.neck * s);
  const hipOff = side(SEG.hip, pose.t), shOff = side(SEG.shoulder, pose.t);
  P.lHip = { x: hip.x + hipOff.x, y: 0 }; P.rHip = { x: hip.x - hipOff.x, y: 0 };
  P.lSh = { x: shMid.x + shOff.x, y: shMid.y }; P.rSh = { x: shMid.x - shOff.x, y: shMid.y };
  P.lKnee = add(P.lHip, down(pose.lt), SEG.thigh * s); P.lAnk = add(P.lKnee, down(pose.ls), SEG.shin * s);
  P.rKnee = add(P.rHip, down(pose.rt), SEG.thigh * s); P.rAnk = add(P.rKnee, down(pose.rs), SEG.shin * s);
  P.lEl = add(P.lSh, down(pose.la), SEG.upperArm * s); P.lWr = add(P.lEl, down(pose.lf), SEG.foreArm * s);
  P.rEl = add(P.rSh, down(pose.ra), SEG.upperArm * s); P.rWr = add(P.rEl, down(pose.rf), SEG.foreArm * s);
  const perp = { x: Math.cos(rad(pose.t)), y: Math.sin(rad(pose.t)) };
  P.nose = add(head, tu, -0.01 * s);
  P.lEye = add(add(head, tu, 0.015 * s), perp, 0.025 * s); P.rEye = add(add(head, tu, 0.015 * s), perp, -0.025 * s);
  P.lEar = add(head, perp, 0.05 * s); P.rEar = add(head, perp, -0.05 * s);
  // 貼地：手不撐地，只用腳、膝、髖、肩、頭（頭的半徑 0.06）
  const lowest = Math.max(P.lAnk.y, P.rAnk.y, P.lKnee.y, P.rKnee.y, P.lHip.y, P.rHip.y, P.lSh.y, P.rSh.y, head.y + 0.06 * s);
  const dy = floor * H - 0.015 * s - lowest, dx = x * W;
  const ORDER = ["nose", "lEye", "rEye", "lEar", "rEar", "lSh", "rSh", "lEl", "rEl", "lWr", "rWr", "lHip", "rHip", "lKnee", "rKnee", "lAnk", "rAnk"];
  return ORDER.map(k => {
    const j = rand ? (rand() - 0.5) * 0.006 * s : 0;
    const k2 = rand ? (rand() - 0.5) * 0.006 * s : 0;
    const px = P[k].x + dx + j, py = Math.min(floor * H, P[k].y + dy + k2);
    return { x: px / W, y: py / H, score };
  });
}

// 固定種子的亂數（讓測試結果每次都一樣）
export function seeded(seed = 1) {
  let s = seed >>> 0 || 1;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}

const lerp = (a, b, k) => a + (b - a) * k;
function mixPose(a, b, k) {
  const out = {};
  for (const key of Object.keys(a)) out[key] = lerp(a[key], b[key] ?? a[key], k);
  return out;
}
const EASE = { linear: k => k, in: k => k * k, out: k => 1 - (1 - k) ** 2, inOut: k => k < 0.5 ? 2 * k * k : 1 - 2 * (1 - k) ** 2 };

// 一個人的動作：關鍵影格 [{ at 秒, pose, x, ease }]，ease 是「從前一格到這一格」的速度曲線
function actorAt(keys, t) {
  if (t <= keys[0].at) return { pose: POSES[keys[0].pose] ?? keys[0].pose, x: keys[0].x };
  for (let i = 1; i < keys.length; i++) {
    const a = keys[i - 1], b = keys[i];
    if (t <= b.at) {
      const k = EASE[b.ease ?? "inOut"]((t - a.at) / (b.at - a.at || 1));
      return { pose: mixPose(POSES[a.pose] ?? a.pose, POSES[b.pose] ?? b.pose, k), x: lerp(a.x, b.x ?? a.x, k) };
    }
  }
  const last = keys.at(-1);
  return { pose: POSES[last.pose] ?? last.pose, x: last.x };
}

// 走路：在兩個位置之間來回擺腿
function walk(from, to, t0, t1, keys) {
  const steps = Math.max(2, Math.round((t1 - t0) / 0.45));
  for (let i = 1; i <= steps; i++) {
    keys.push({ at: t0 + (t1 - t0) * i / steps, pose: i === steps ? "stand" : i % 2 ? "stepA" : "stepB", x: lerp(from, to, i / steps), ease: "linear" });
  }
  return keys;
}

// 示範與測試用的情境。expect：這個情境「應該」得到的結果，自動測試會檢查
// （stage 是情境結束時倒地者的階段：ok＝已解除但還躺著，normal＝已經站起來恢復監看）
export const SCENARIOS = [
  {
    id: "fall", label: "跌倒後沒有反應", duration: 13,
    detail: "站著 → 往旁邊倒下 → 躺著不動：先小聲提醒，5 秒後轉大聲警報",
    expect: { confirmed: true, stage: "loud", resolvedBy: null },
    actors: [[{ at: 0, pose: "stand", x: 0.4 }, { at: 2, pose: "stand", x: 0.4 }, { at: 2.7, pose: "lie", x: 0.43, ease: "in" }]],
  },
  {
    id: "hand", label: "跌倒後舉手表示沒事", duration: 9,
    detail: "倒下後在小聲提醒階段舉手 1 秒，警報解除，不會轉大聲",
    expect: { confirmed: true, stage: "ok", resolvedBy: "舉手" },
    actors: [[
      { at: 0, pose: "stand", x: 0.4 }, { at: 2, pose: "stand", x: 0.4 }, { at: 2.7, pose: "lie", x: 0.43, ease: "in" },
      { at: 4.6, pose: "lie", x: 0.43 }, { at: 5.1, pose: "lieHand", x: 0.43 },
    ]],
  },
  {
    id: "standup", label: "跌倒後自己站起來", duration: 11,
    detail: "倒下後撐起、跪起、站直，站穩 2 秒後警報解除",
    expect: { confirmed: true, stage: "normal", resolvedBy: "站起來" },
    actors: [[
      { at: 0, pose: "stand", x: 0.4 }, { at: 2, pose: "stand", x: 0.4 }, { at: 2.7, pose: "lie", x: 0.43, ease: "in" },
      { at: 4.2, pose: "lie", x: 0.43 }, { at: 5, pose: "sitFloor", x: 0.43 }, { at: 5.8, pose: "kneel", x: 0.43 },
      { at: 6.6, pose: "stand", x: 0.43 },
    ]],
  },
  {
    id: "helper", label: "跌倒後有人過來幫忙", duration: 12,
    detail: "兩個人在畫面中，一人倒下，另一人走到旁邊停留 2 秒，警報解除",
    expect: { confirmed: true, stage: "ok", resolvedBy: "有人協助" },
    actors: [
      [{ at: 0, pose: "stand", x: 0.62 }, { at: 2, pose: "stand", x: 0.62 }, { at: 2.7, pose: "lie", x: 0.65, ease: "in" }],
      walk(0.12, 0.53, 2.9, 4.7, [{ at: 0, pose: "stand", x: 0.12 }, { at: 2.9, pose: "stand", x: 0.12 }]),
    ],
  },
  {
    id: "chair", label: "坐到椅子上", duration: 9,
    detail: "大腿水平會讓「大腿接近水平」成立，但軀幹直立、髖部離地，坐蹲過濾判定是坐著，不警報",
    expect: { confirmed: false },
    actors: [[{ at: 0, pose: "stand", x: 0.45 }, { at: 2, pose: "stand", x: 0.45 }, { at: 3.2, pose: "chair", x: 0.42 }]],
  },
  {
    id: "squat", label: "蹲下撿東西", duration: 9,
    detail: "蹲下 4 秒再站起來：規則有成立，但坐蹲過濾判定是蹲著，不警報",
    expect: { confirmed: false },
    actors: [[
      { at: 0, pose: "stand", x: 0.45 }, { at: 2, pose: "stand", x: 0.45 }, { at: 3, pose: "squat", x: 0.45 },
      { at: 7, pose: "squat", x: 0.45 }, { at: 8, pose: "stand", x: 0.45 },
    ]],
  },
];

// 情境在第 t 秒的畫面：每個人一組 COCO 17 點
export function scenarioFrame(sc, t, opt = {}) {
  return sc.actors.map(keys => {
    const { pose, x } = actorAt(keys, t);
    return { kps: poseToKps(pose, { ...opt, x }) };
  });
}
