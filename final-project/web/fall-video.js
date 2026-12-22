// 影片評估（純邏輯，不依賴 DOM，可在 Node 測試）
// 載入影片時不照即時播放，而是依影片時間逐格分析：每支影片分析的張數只和影片長度有關，
// 不會因為裝置慢、影片短就只分析到幾張；每格用「影片時間」當時鐘，規則的計時和速度都以影片為準。

export const EVAL_FPS = 15; // 每秒分析幾格（頭部先著地需要每秒 14 張以上）
export const EVAL_MAX = 1000; // 最多保留幾筆結果

// 要分析的時間點（秒）：從 0 開始每 1/fps 秒一格，最後一格放在影片結尾前一點點，確保看得到最後畫面
export function evalSteps(duration, fps = EVAL_FPS) {
  if (!(duration > 0) || !Number.isFinite(duration)) return [];
  const end = Math.max(0, duration - 0.001);
  const steps = [];
  for (let i = 0; i / fps < end; i++) steps.push(+(i / fps).toFixed(4));
  if (!steps.length || end - steps.at(-1) > 0.02) steps.push(+end.toFixed(4));
  return steps;
}

export function evalSummary(rows) {
  const detected = rows.filter(r => r.detected).length;
  return { total: rows.length, detected, missed: rows.length - detected };
}

const fmtDate = ms => new Date(ms).toLocaleString("zh-TW", { hour12: false });

// 每支影片一列；結果欄只寫「偵測到／沒有偵測到」，是不是真的跌倒由使用者依資料集的標註對照
export function videoEvalCsv(rows) {
  const head = ["編號", "檔名", "影片長度（秒）", "結果", "第一次判定（秒）", "判定次數", "觸發規則", "急速倒下", "頭部先著地",
    "分析張數", "模型", "場景", "評估時間"];
  const esc = v => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const body = rows.slice().reverse().map((r, i) => [
    i + 1, r.name, r.duration?.toFixed(2), r.detected ? "偵測到跌倒" : "沒有偵測到", r.firstAt != null ? r.firstAt.toFixed(2) : "",
    r.hits ?? 0, (r.rules ?? []).join("、"), r.fastDrop ? "是" : "", r.headFirst ? "是" : "",
    r.frames ?? "", r.model ?? "", r.scene ?? "", r.at ? fmtDate(r.at) : "",
  ]);
  return "﻿" + [head, ...body].map(r => r.map(esc).join(",")).join("\r\n");
}
