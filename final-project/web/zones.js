// 偵測範圍（純邏輯）
// 範圍存成畫面比例座標（0–1、未鏡像），換解析度也對得上。
// zone = { id, name, kind: "include" | "exclude", pts: [{x, y}, …] }
import { KP } from "./pose-models.js";

export function pointInPolygon(p, pts) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const a = pts[i], b = pts[j];
    if ((a.y > p.y) !== (b.y > p.y) && p.x < (b.x - a.x) * (p.y - a.y) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

// 人的位置：站著看兩腳踝中點（腳踩的地方），倒下後看髖部中點；都看不到時用外接框底部中央
export function personAnchor(kps, res, minScore, uprightDeg = 60, box = null) {
  const vis = i => kps[i].score >= minScore;
  const upright = res.tilt !== undefined && res.tilt >= uprightDeg;
  if (upright && vis(KP.lAnk) && vis(KP.rAnk)) {
    return { x: (kps[KP.lAnk].x + kps[KP.rAnk].x) / 2, y: (kps[KP.lAnk].y + kps[KP.rAnk].y) / 2 };
  }
  if (vis(KP.lHip) && vis(KP.rHip)) {
    return { x: (kps[KP.lHip].x + kps[KP.rHip].x) / 2, y: (kps[KP.lHip].y + kps[KP.rHip].y) / 2 };
  }
  if (box) return { x: (box.x0 + box.x1) / 2, y: box.y1 };
  return null;
}

// 判斷這個位置要不要偵測：在任何排除區內就不偵測；有畫偵測區時，要在其中一個偵測區內
export function zoneVerdict(p, zones = []) {
  const valid = zones.filter(z => z.pts?.length >= 3);
  if (!valid.length || !p) return { ok: true, zone: null };
  const ex = valid.find(z => z.kind === "exclude" && pointInPolygon(p, z.pts));
  if (ex) return { ok: false, zone: ex, reason: "exclude" };
  const inc = valid.filter(z => z.kind === "include");
  if (!inc.length) return { ok: true, zone: null };
  const hit = inc.find(z => pointInPolygon(p, z.pts));
  return hit ? { ok: true, zone: hit } : { ok: false, zone: null, reason: "outside" };
}

export function zoneSummary(zones = []) {
  const inc = zones.filter(z => z.kind === "include").length, ex = zones.filter(z => z.kind === "exclude").length;
  if (!inc && !ex) return "全畫面";
  return [inc && `偵測區 ${inc}`, ex && `排除區 ${ex}`].filter(Boolean).join("・");
}
