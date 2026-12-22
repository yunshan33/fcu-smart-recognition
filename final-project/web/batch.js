// 批次評估頁：資料夾裡每支影片 × 勾選的每個模型，逐格分析後匯出一份 CSV
import { POSE_MODELS, createPoseModel, drawSkeleton } from "./pose-models.js";
import { evalSteps } from "./fall-video.js";
import { VIDEO_EXT, labelFromPath, evalConfig, createVideoEval, rowKey, batchCsv, modelStats, fmtDur } from "./batch-core.js";

const $ = id => document.getElementById(id);
const els = Object.fromEntries(["dirIn", "filesIn", "fileSummary", "labelWarn", "models", "btnAll", "btnNone", "sceneSel", "fpsSel",
  "showChk", "btnStart", "btnPause", "btnCsv", "btnClear", "progBar", "progText", "stage", "video", "canvas", "fps", "statTable", "rowCount"].map(k => [k, $(k)]));
const ctx = els.canvas.getContext("2d");
const KEY = "pd:batch";
const SCENE_LABEL = { home: "居家", site: "工地" };
const STAGE_COLOR = { normal: "#4fd1b5", ok: "#7fb3d5", suspect: "#f2b54a", soft: "#f2944a", loud: "#ef6f5e", ignored: "#8a9ca5" };

let files = [];
let rows = loadRows();
let running = false, pausing = false, clock = 0, wake = null;

function loadRows() {
  try { return new Map((JSON.parse(localStorage.getItem(KEY)) ?? []).map(r => [rowKey(r.path, r.modelId), r])); }
  catch { return new Map(); }
}
let saveT = 0;
function saveRows(force = false) {
  if (!force && performance.now() - saveT < 3000) return;
  saveT = performance.now();
  try { localStorage.setItem(KEY, JSON.stringify([...rows.values()])); }
  catch { els.progText.textContent = "瀏覽器空間不足，結果沒有存起來，請先匯出 CSV。"; }
}

// ---------- 介面 ----------
els.models.innerHTML = POSE_MODELS.map(m =>
  `<label><input type="checkbox" value="${m.id}" checked> <span>${m.name}<br><span class="sub">${m.size}・${m.note}</span></span></label>`).join("");
const checkedModels = () => [...els.models.querySelectorAll("input:checked")].map(i => POSE_MODELS.find(m => m.id === i.value));
els.btnAll.onclick = () => { els.models.querySelectorAll("input").forEach(i => { i.checked = true; }); refresh(); };
els.btnNone.onclick = () => { els.models.querySelectorAll("input").forEach(i => { i.checked = false; }); refresh(); };
els.models.addEventListener("change", refresh);
els.showChk.onchange = () => { els.stage.hidden = !els.showChk.checked; };

function pickFiles(list) {
  const seen = new Set();
  files = [...list].filter(f => VIDEO_EXT.test(f.name)).map(f => {
    const path = f.webkitRelativePath || f.name;
    return { file: f, path, name: f.name, label: labelFromPath(path) };
  }).filter(f => !seen.has(f.path) && seen.add(f.path))
    .sort((a, b) => a.path.localeCompare(b.path));
  const n = { fall: 0, adl: 0, "": 0 };
  files.forEach(f => n[f.label]++);
  els.fileSummary.textContent = files.length
    ? `${files.length} 支影片：跌倒 ${n.fall}・一般動作 ${n.adl}${n[""] ? `・看不出標註 ${n[""]}` : ""}`
    : "這裡面沒有影片檔";
  const odd = files.filter(f => !f.label).slice(0, 5);
  els.labelWarn.hidden = !odd.length;
  els.labelWarn.innerHTML = odd.map(f => `<li>看不出標註：${esc(f.path)}</li>`).join("") +
    (n[""] > 5 ? `<li>還有 ${n[""] - 5} 支。看不出標註的影片照樣會跑，CSV 的 label 欄會空著。</li>` : "");
  refresh();
}
els.dirIn.onchange = e => pickFiles(e.target.files);
els.filesIn.onchange = e => pickFiles(e.target.files);
const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

function pending() {
  const out = [];
  for (const m of checkedModels()) for (const f of files) if (!rows.has(rowKey(f.path, m.id))) out.push([m, f]);
  return out;
}

function refresh() {
  const total = files.length * checkedModels().length;
  const left = files.length ? pending().length : 0;
  els.btnStart.disabled = running || !left;
  els.btnStart.textContent = total && left < total ? "繼續" : "開始";
  els.btnCsv.disabled = !rows.size;
  if (!running) {
    els.progBar.style.width = total ? `${(total - left) / total * 100}%` : "0";
    els.progText.textContent = !files.length ? (rows.size ? `已存 ${rows.size} 筆結果。重新選資料夾可以繼續跑。` : "—")
      : !total ? "請至少勾一個模型"
      : left ? `共 ${total} 次分析（${files.length} 支 × ${checkedModels().length} 個模型），還有 ${left} 次沒跑`
      : `全部 ${total} 次都跑完了，可以匯出 CSV`;
  }
  renderStats();
}

function renderStats() {
  const pct = v => v == null ? "—" : `${(v * 100).toFixed(1)}%`;
  const stats = modelStats([...rows.values()]);
  els.statTable.tBodies[0].innerHTML = stats.length ? stats.map(s => `<tr><td>${esc(s.model)}</td><td>${s.n}</td><td>${pct(s.recall)}</td><td>${pct(s.far)}</td>` +
    `<td>${s.meanT == null ? "—" : `${s.meanT.toFixed(2)} 秒`}</td><td>${s.ms == null ? "—" : `${s.ms.toFixed(0)} ms`}</td><td>${s.err || ""}</td></tr>`).join("")
    : `<tr><td colspan="7" class="sub">還沒有結果</td></tr>`;
  els.rowCount.textContent = rows.size ? `共 ${rows.size} 筆` : "";
}

els.btnCsv.onclick = () => {
  const blob = new Blob([batchCsv([...rows.values()])], { type: "text/csv;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `fall-batch-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, "")}.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
};
els.btnClear.onclick = () => {
  if (running || !rows.size) return;
  if (!confirm(`清除已存的 ${rows.size} 筆結果？建議先匯出 CSV。`)) return;
  rows.clear(); saveRows(true); refresh();
};
els.btnPause.onclick = () => { pausing = true; els.btnPause.disabled = true; els.btnPause.textContent = "這支跑完就暫停"; };
els.btnStart.onclick = () => run();
window.addEventListener("beforeunload", e => { saveRows(true); if (running) e.preventDefault(); });

// ---------- 執行 ----------
async function run() {
  const jobs = pending();
  if (!jobs.length) return;
  running = true; pausing = false;
  els.btnStart.disabled = true; els.btnPause.hidden = false; els.btnPause.disabled = false; els.btnPause.textContent = "暫停";
  [els.dirIn, els.filesIn, els.sceneSel, els.fpsSel].forEach(x => { x.disabled = true; });
  els.models.querySelectorAll("input").forEach(i => { i.disabled = true; });
  try { wake = await navigator.wakeLock?.request("screen"); } catch { /* 不支援就算了 */ }

  const scene = els.sceneSel.value, fps = +els.fpsSel.value, cfg = evalConfig(scene);
  const total = files.length * checkedModels().length, start = performance.now();
  let done = total - jobs.length, doneHere = 0, model = null;
  try {
    for (let i = 0; i < jobs.length && !pausing; i++) {
      const [def, f] = jobs[i];
      if (model?.def.id !== def.id) {
        model?.close(); model = null;
        els.progText.textContent = `載入 ${def.name}（${def.size}）…`;
        try { model = await createPoseModel(def.id, { maxPeople: cfg.maxPeople }); }
        catch (e) {
          // 模型載不進來：這個模型剩下的影片全部記成錯誤，繼續下一個模型
          console.error(e);
          for (; i < jobs.length && jobs[i][0].id === def.id; i++) {
            addRow(jobs[i][1], def, "", scene, fps, { error: `模型載入失敗：${e.message ?? e}` });
            done++;
          }
          i--; continue;
        }
      }
      const eta = doneHere ? (performance.now() - start) / doneHere * (jobs.length - doneHere) / 1000 : NaN;
      els.progText.textContent = `${done + 1} / ${total}・${def.name}（${model.backend}）・${f.path}${doneHere ? `・剩約 ${fmtDur(eta)}` : ""}`;
      let res;
      try { res = await evalOne(f, model, cfg, fps); }
      catch (e) { console.error(e); res = { error: String(e.message ?? e) }; }
      addRow(f, def, model.backend, scene, fps, res);
      done++; doneHere++;
      els.progBar.style.width = `${done / total * 100}%`;
      renderStats();
    }
  } finally {
    model?.close();
    saveRows(true);
    running = false;
    try { await wake?.release(); } catch { /* 已釋放 */ }
    [els.dirIn, els.filesIn, els.sceneSel, els.fpsSel].forEach(x => { x.disabled = false; });
    els.models.querySelectorAll("input").forEach(x => { x.disabled = false; });
    els.btnPause.hidden = true;
    els.fps.textContent = "";
    refresh();
    if (pausing) els.progText.textContent = `已暫停，跑完 ${done} / ${total}。按「繼續」接著跑。`;
    else els.progText.textContent = `跑完了，共 ${total} 次，花了 ${fmtDur((performance.now() - start) / 1000)}。可以匯出 CSV。`;
  }
}

function addRow(f, def, backend, scene, fps, res) {
  rows.set(rowKey(f.path, def.id), {
    file: f.name, path: f.path, label: f.label, modelId: def.id, model: def.name, backend, scene: SCENE_LABEL[scene], fps, at: Date.now(), ...res,
  });
  saveRows();
}

const once = (el, ok, bad, ms, msg) => new Promise((res, rej) => {
  const t = setTimeout(() => { done(); rej(new Error(msg)); }, ms);
  const okf = () => { done(); res(); }, badf = () => { done(); rej(new Error(el.error?.message || "瀏覽器無法播放這支影片（格式不支援？）")); };
  const done = () => { clearTimeout(t); el.removeEventListener(ok, okf); el.removeEventListener(bad, badf); };
  el.addEventListener(ok, okf); el.addEventListener(bad, badf);
});

async function seek(v, t) {
  if (Math.abs(v.currentTime - t) < 1e-4 && v.readyState >= 2) return;
  const p = once(v, "seeked", "error", 15000, "跳到指定時間逾時");
  v.currentTime = t;
  await p;
}

async function evalOne(f, model, cfg, fps) {
  const v = els.video, url = URL.createObjectURL(f.file);
  try {
    const loaded = once(v, "loadeddata", "error", 20000, "讀取影片逾時");
    v.src = url;
    v.load();
    await loaded;
    const dur = v.duration, w = v.videoWidth, h = v.videoHeight;
    const steps = evalSteps(dur, fps);
    if (!steps.length || !w) throw new Error("讀不到影片長度或畫面");
    if (els.canvas.width !== w || els.canvas.height !== h) { els.canvas.width = w; els.canvas.height = h; }
    model.reset?.();
    const ve = createVideoEval(cfg, model.def.kind);
    // 影片時間當時鐘；每支影片接在上一支之後，模型收到的時間一直往前
    const base = Math.max(performance.now(), clock + 1000);
    let ms = 0;
    for (const t of steps) {
      await seek(v, t);
      const now = base + t * 1000;
      const t0 = performance.now();
      const raw = await model.detect(v, { now });
      ms += performance.now() - t0;
      clock = now;
      const { people, results } = ve.step(raw, w, h, t, now);
      if (els.showChk.checked) {
        ctx.clearRect(0, 0, w, h);
        people.forEach((p, i) => drawSkeleton(ctx, p.kps, w, h, { color: STAGE_COLOR[results[i]?.stage] ?? STAGE_COLOR.normal, lineWidth: Math.max(2, w / 320) }));
        els.fps.textContent = `${t.toFixed(1)} / ${dur.toFixed(1)} 秒`;
      }
      // 立即判定：一偵測到就可以換下一支，省下一半時間
      if (ve.result().detected) break;
    }
    const r = ve.result();
    return { ...r, duration: dur, msPerFrame: r.frames ? ms / r.frames : null };
  } finally {
    v.removeAttribute("src"); v.load();
    URL.revokeObjectURL(url);
  }
}

refresh();
