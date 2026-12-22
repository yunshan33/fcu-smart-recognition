// 關節點平滑（One Euro 濾波器）：靜止時壓掉抖動，快速動作時幾乎不延遲。
// YOLOv8、RTMO 每張畫面各自偵測，關節會抖；MediaPipe、MoveNet 已內建平滑，不用再套。
// 前後畫面的人用外接框重疊程度配對。純函式，可在 Node 測試。

function lowpass() {
  let y = null;
  return { f(x, a) { y = y === null ? x : a * x + (1 - a) * y; return y; }, get last() { return y; } };
}
const alpha = (cutoff, dt) => 1 / (1 + 1 / (2 * Math.PI * cutoff * dt));

function oneEuro({ minCutoff, beta, dCutoff }) {
  const xf = lowpass(), dxf = lowpass();
  let prev = null, prevT = null;
  return t => x => {
    if (prev === null) { prev = x; prevT = t; xf.f(x, 1); dxf.f(0, 1); return x; }
    const dt = Math.max(1e-3, (t - prevT) / 1000);
    const dx = (x - prev) / dt;
    const edx = dxf.f(dx, alpha(dCutoff, dt));
    const cutoff = minCutoff + beta * Math.abs(edx);
    const y = xf.f(x, alpha(cutoff, dt));
    prev = x; prevT = t;
    return y;
  };
}

function box(kps) {
  const v = kps.filter(k => k.score >= 0.3);
  const pts = v.length >= 2 ? v : kps;
  const xs = pts.map(k => k.x), ys = pts.map(k => k.y);
  return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
}
function iou(a, b) {
  const ix = Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0));
  const iy = Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0));
  const inter = ix * iy;
  return inter / ((a.x1 - a.x0) * (a.y1 - a.y0) + (b.x1 - b.x0) * (b.y1 - b.y0) - inter || 1);
}

export function createPoseSmoother({ minCutoff = 1.5, beta = 5, dCutoff = 1, maxGap = 500 } = {}) {
  let tracks = []; // { box, last, f: [{ x, y }], s: [score 濾波] }
  const make = () => ({
    f: Array.from({ length: 17 }, () => ({ x: oneEuro({ minCutoff, beta, dCutoff }), y: oneEuro({ minCutoff, beta, dCutoff }) })),
    s: Array.from({ length: 17 }, () => lowpass()),
  });
  return {
    // people：[{ kps: [{x, y, score}], ... }]，座標為 0–1；t：毫秒
    smooth(people, t) {
      const boxes = people.map(p => box(p.kps));
      // 全部配對依重疊程度由高到低挑，避免先處理的人搶走別人的軌跡
      const pairs = [];
      people.forEach((_, i) => tracks.forEach((tr, j) => {
        const o = iou(boxes[i], tr.box);
        if (o > 0.2) pairs.push([o, i, j]);
      }));
      pairs.sort((a, b) => b[0] - a[0]);
      const pi = new Map(), used = new Set();
      for (const [, i, j] of pairs) if (!pi.has(i) && !used.has(j)) { pi.set(i, tracks[j]); used.add(j); }
      const out = people.map((p, i) => {
        let tr = pi.get(i);
        if (!tr) { tr = { ...make() }; tracks.push(tr); }
        tr.box = boxes[i]; tr.last = t;
        const kps = p.kps.map((k, n) => ({
          x: tr.f[n].x(t)(k.x), y: tr.f[n].y(t)(k.y), score: tr.s[n].f(k.score, 0.6),
        }));
        return { ...p, kps };
      });
      tracks = tracks.filter(tr => t - tr.last <= maxGap);
      return out;
    },
    reset() { tracks = []; },
  };
}
