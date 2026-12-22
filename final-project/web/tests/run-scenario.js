// 把模擬情境逐格送進判斷規則與警報狀態機（和網頁的 analyze() 同一條路徑），收集結果
import { evaluateFall } from "../fall-rules.js";
import { createMonitor } from "../fall-alarm.js";
import { scenarioFrame, seeded } from "../fall-sim.js";

// duration：只跑到這個秒數（模擬「影片很短、播完就停」）
export function runScenario(sc, cfg, { fps = 30, kind = "mediapipe", W = 1280, H = 720, seed = 7, duration = sc.duration } = {}) {
  const monitor = createMonitor();
  const rand = seeded(seed);
  const minScore = cfg.minScore[kind] ?? 0.5;
  const events = [];
  let stages = [];
  const frames = Math.round(duration * fps);
  for (let i = 0; i <= frames; i++) {
    const t = i / fps, now = 1000 + t * 1000;
    const people = scenarioFrame(sc, t, { W, H, rand }).map(({ kps }) => {
      const res = evaluateFall(kps, W, H, cfg, kind);
      const xs = kps.map(k => k.x * W), ys = kps.map(k => k.y * H);
      const center = res.torso?.c ?? { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2 };
      return { kps, res, center, height: res.torso ? res.torso.len * 3 : 0, inZone: true };
    });
    const out = monitor.update(people, now, W, H, cfg, minScore);
    for (const e of out.events) events.push({ ...e, t });
    stages = out.results.map(r => r.stage);
  }
  return { events, stages };
}
