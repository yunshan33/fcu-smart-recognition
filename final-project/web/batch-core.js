// 批次評估（純邏輯，不依賴 DOM，可在 Node 測試）
// 一支影片 × 一個模型＝一列結果。判斷流程和首頁的「影片評估」相同：
// 依影片時間逐格分析、規則一成立就判定跌倒（立即判定），全畫面偵測、不套偵測範圍。
import { RULES, evaluateFall } from "./fall-rules.js";
import { createMonitor } from "./fall-alarm.js";
import { personAnchor, zoneVerdict } from "./zones.js";
import { sceneConfig } from "./scenes.js";

export const VIDEO_EXT = /\.(mp4|m4v|mov|avi|mkv|webm|mpg|mpeg|wmv)$/i;

// 從路徑或檔名判斷標註：fall（跌倒）、adl（一般動作）、""（看不出來）
// 先比對一般動作，因為 nonfall、no_fall、not-fall 這類字裡也有 fall
const ADL_RE = /(^|[^a-z])(adl|adls|non[-_ ]?falls?|no[-_ ]?falls?|not[-_ ]?falls?|normal|daily|activit(y|ies)|nofall|nonfall)([^a-z]|$)/i;
const FALL_RE = /(^|[^a-z])(falls?|falling|fallen|fall\d+)([^a-z]|$)|跌倒/i;
const ADL_ZH = /一般|正常|日常|非跌倒|未跌倒/;
const EXACT_FALL = new Set(["fall", "falls", "跌倒"]);
const EXACT_ADL = new Set(["adl", "adls", "nonfall", "non_fall", "non-fall", "normal", "一般動作"]);

export function labelFromPath(path) {
  const parts = String(path ?? "").split(/[\\/]/).filter(Boolean);
  // 資料夾名稱剛好是 fall／adl（抽樣腳本的輸出）就以資料夾為準，不看檔名
  for (let i = parts.length - 2; i >= 0; i--) {
    const d = parts[i].toLowerCase();
    if (EXACT_ADL.has(d)) return "adl";
    if (EXACT_FALL.has(d)) return "fall";
  }
  // 否則從最內層（檔名）往外找，最接近檔案的線索優先
  for (let i = parts.length - 1; i >= 0; i--) {
    const s = parts[i].replace(VIDEO_EXT, "");
    if (ADL_RE.test(s) || ADL_ZH.test(s)) return "adl";
    if (FALL_RE.test(s)) return "fall";
  }
  return "";
}

export function evalConfig(scene = "home") {
  return { ...sceneConfig(scene), instant: true };
}

// 一支影片的評估器：每格送進模型輸出，最後取結果
export function createVideoEval(cfg, kind) {
  const monitor = createMonitor();
  const minScore = cfg.minScore[kind] ?? 0.5;
  const r = { detected: false, firstAt: null, hits: 0, rules: [], fastDrop: false, headFirst: false, frames: 0, people: 0 };
  return {
    // raw：模型輸出 [{ kps }]；t：影片時間（秒）；now：送給狀態機的毫秒時鐘
    step(raw, w, h, t, now) {
      const people = raw.map(({ kps }) => {
        const res = evaluateFall(kps, w, h, cfg, kind);
        const vis = kps.filter(k => k.score >= minScore);
        const pts = vis.length ? vis : kps;
        const xs = pts.map(k => k.x), ys = pts.map(k => k.y);
        const box = { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
        const center = res.torso?.c ?? { x: (box.x0 + box.x1) / 2 * w, y: (box.y0 + box.y1) / 2 * h };
        const height = res.torso ? res.torso.len * 3 : Math.hypot((box.x1 - box.x0) * w, (box.y1 - box.y0) * h);
        const anchor = personAnchor(kps, res, minScore, cfg.uprightDeg, box);
        return { kps, res, box, center, height, anchor, inZone: zoneVerdict(anchor, []).ok };
      });
      const { results, events } = monitor.update(people, now, w, h, cfg, minScore);
      r.frames++;
      r.people = Math.max(r.people, people.length);
      for (const e of events) {
        if (e.type !== "confirmed") continue;
        r.hits++;
        if (r.firstAt != null) continue;
        r.detected = true;
        r.firstAt = t;
        const i = results.findIndex(x => x.id === e.trackId);
        const p = people[i];
        r.rules = p ? RULES.filter(x => cfg.enabled[x.id] !== false && p.res.hits[x.id]).map(x => x.id) : [];
        r.fastDrop = !!results[i]?.fastDrop;
        r.headFirst = !!e.direct;
      }
      return { people, results, events };
    },
    result: () => ({ ...r, rules: [...r.rules] }),
  };
}

export const rowKey = (path, modelId) => `${modelId}\u0001${path}`;

// 欄位用英文，Python 讀起來方便；值保留中文規則名稱方便人看
export const CSV_COLS = ["file", "path", "label", "model_id", "model", "backend", "detected", "first_s", "rules", "hits",
  "fast_drop", "head_first", "max_people", "duration_s", "frames", "ms_per_frame", "fps", "scene", "error", "at"];

const RULE_NAME = Object.fromEntries(RULES.map(r => [r.id, r.name]));

export function batchCsv(rows) {
  const esc = v => {
    const s = String(v ?? "");
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const body = rows.map(r => [
    r.file, r.path, r.label, r.modelId, r.model, r.backend, r.error ? "" : r.detected ? 1 : 0,
    r.firstAt != null ? r.firstAt.toFixed(3) : "", (r.rules ?? []).map(id => `${id}:${RULE_NAME[id] ?? id}`).join(" | "), r.hits ?? 0,
    r.fastDrop ? 1 : 0, r.headFirst ? 1 : 0, r.people ?? "", r.duration != null ? r.duration.toFixed(3) : "", r.frames ?? "",
    r.msPerFrame != null ? r.msPerFrame.toFixed(1) : "", r.fps ?? "", r.scene ?? "", r.error ?? "",
    r.at ? new Date(r.at).toISOString() : "",
  ]);
  return "﻿" + [CSV_COLS, ...body].map(x => x.map(esc).join(",")).join("\r\n") + "\r\n";
}

// 每個模型的即時統計（網頁上的小表，正式分析用 Python 腳本）
export function modelStats(rows) {
  const by = new Map();
  for (const r of rows) {
    const s = by.get(r.modelId) ?? { model: r.model, n: 0, err: 0, tp: 0, fn: 0, fp: 0, tn: 0, unl: 0, tSum: 0, msSum: 0, msN: 0 };
    by.set(r.modelId, s);
    s.n++;
    if (r.error) { s.err++; continue; }
    if (r.msPerFrame != null) { s.msSum += r.msPerFrame; s.msN++; }
    if (r.label === "fall") { if (r.detected) { s.tp++; s.tSum += r.firstAt ?? 0; } else s.fn++; }
    else if (r.label === "adl") { if (r.detected) s.fp++; else s.tn++; }
    else s.unl++;
  }
  return [...by.entries()].map(([id, s]) => ({
    id, model: s.model, n: s.n, err: s.err, unlabeled: s.unl, tp: s.tp, fn: s.fn, fp: s.fp, tn: s.tn,
    recall: s.tp + s.fn ? s.tp / (s.tp + s.fn) : null,
    far: s.fp + s.tn ? s.fp / (s.fp + s.tn) : null,
    meanT: s.tp ? s.tSum / s.tp : null,
    ms: s.msN ? s.msSum / s.msN : null,
  }));
}

export const fmtDur = sec => {
  if (!Number.isFinite(sec) || sec < 0) return "—";
  const h = Math.floor(sec / 3600), m = Math.floor(sec % 3600 / 60), s = Math.round(sec % 60);
  return h ? `${h} 小時 ${m} 分` : m ? `${m} 分 ${s} 秒` : `${s} 秒`;
};
