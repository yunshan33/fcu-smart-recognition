import { FilesetResolver, HandLandmarker, DrawingUtils }
  from "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/vision_bundle.mjs";
import { POSE_MODELS, modelInfo, createPoseModel, drawSkeleton } from "./pose-models.js";
import {
  GESTURE_DEFAULTS, GESTURE_SLIDERS, handRules, poseRules, makeGeometry, classifyHand, classifyPose,
  createSquatCounter, createStabilizer,
} from "./gestures.js";

const WASM = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm";
const HAND_MODEL = "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task";
const COLORS = { hand: "#4fd1b5", pose: "#f2b54a" };
const FINGER_NAMES = ["拇指", "食指", "中指", "無名指", "小指"];
const KIND_NAME = { mediapipe: "MediaPipe", movenet: "MoveNet", yolo: "YOLOv8", rtmo: "RTMO" };

const $ = id => document.getElementById(id);
const els = {
  stage: $("stage"), video: $("video"), canvas: $("canvas"), badge: $("badge"), fps: $("fps"),
  empty: $("empty"), status: $("status"), now: $("now"), nowSub: $("nowSub"), fingers: $("fingers"),
  poseCard: $("poseCard"), squatCount: $("squatCount"), kv: $("kv"), log: $("log"), rules: $("rules"),
  modeHand: $("modeHand"), modePose: $("modePose"), btnCam: $("btnCam"), btnFlip: $("btnFlip"),
  btnStop: $("btnStop"), btnMirror: $("btnMirror"), btnReset: $("btnReset"), fileIn: $("fileIn"),
  modelWrap: $("modelWrap"), modelSel: $("modelSel"), sliders: $("sliders"), btnDefaults: $("btnDefaults"),
  modelInfo: $("modelInfo"),
};
const ctx = els.canvas.getContext("2d");
const draw = new DrawingUtils(ctx);
const fingerEls = [...els.fingers.children];

const cfg = loadCfg();
const state = {
  mode: loadPref("mode", "hand") === "pose" ? "pose" : "hand",
  bodyModelId: modelInfo(loadPref("bodymodel", "mp-lite")).id,
  facing: "user",
  vision: null,
  hand: null, handLoading: null,
  body: null, bodyLoading: null,
  running: false, busy: false, gen: 0,
  lastVideoTime: -1,
  kvKey: "",
  wakeLock: null,
};
const stabilizer = createStabilizer();
const squat = createSquatCounter();
let fpsT = performance.now(), fpsN = 0;

function loadPref(k, d) { try { return localStorage.getItem("pd:" + k) ?? d; } catch { return d; } }
function savePref(k, v) { try { localStorage.setItem("pd:" + k, v); } catch { /* 私密模式等情況忽略 */ } }

function loadCfg() {
  const c = structuredClone(GESTURE_DEFAULTS);
  let saved = {};
  try { saved = JSON.parse(loadPref("gesturecfg", "{}")) || {}; } catch { /* 壞掉的設定就用預設值 */ }
  for (const k of Object.keys(c)) {
    if (saved[k] === undefined) continue;
    c[k] = typeof c[k] === "object" ? { ...c[k], ...saved[k] } : saved[k];
  }
  return c;
}

// ---------- 模型（GPU 失敗自動改用 CPU） ----------
function ensureHand() {
  if (state.hand) return Promise.resolve(state.hand);
  state.handLoading ??= (async () => {
    setStatus("正在載入手部模型…");
    state.vision ??= await FilesetResolver.forVisionTasks(WASM);
    const opts = delegate => ({ baseOptions: { modelAssetPath: HAND_MODEL, delegate }, runningMode: "VIDEO", numHands: 2 });
    try { state.hand = await HandLandmarker.createFromOptions(state.vision, opts("GPU")); }
    catch { state.hand = await HandLandmarker.createFromOptions(state.vision, opts("CPU")); }
    setStatus("");
    return state.hand;
  })().catch(e => { state.handLoading = null; throw e; });
  return state.handLoading;
}

// 全身模型可以切換；新模型載入完成前，舊模型繼續偵測
function ensureBody() {
  const id = state.bodyModelId;
  if (state.body?.def.id === id) return Promise.resolve(state.body);
  if (state.bodyLoading?.id === id) return state.bodyLoading.p;
  const def = modelInfo(id);
  setStatus(`正在載入 ${def.name} 模型（${def.size}）…`);
  setModelInfo(`正在載入 ${def.name}（${def.size}）…`);
  const p = createPoseModel(id, { maxPeople: 1 }).then(m => {
    if (state.bodyModelId !== id) { m.close(); return ensureBody(); }
    const old = state.body;
    state.body = m;
    state.bodyLoading = null;
    if (old) setTimeout(() => old.close(), 1000);
    setStatus("");
    setModelInfo();
    buildSliders(); // 可信度門檻跟著實際使用的模型種類
    return m;
  }).catch(e => {
    if (state.bodyLoading?.id === id) state.bodyLoading = null;
    setStatus("");
    setModelInfo();
    throw e;
  });
  state.bodyLoading = { id, p };
  return p;
}

const ensureCurrent = () => (state.mode === "hand" ? ensureHand() : ensureBody());

function setModelInfo(text) {
  const def = state.body?.def ?? modelInfo(state.bodyModelId);
  els.modelInfo.textContent = text ?? `全身模型：${def.name}・${def.note}`;
}

// ---------- 介面 ----------
function setStatus(text, isErr = false) {
  els.status.textContent = text;
  els.status.classList.toggle("err", isErr);
}

function addLog(text) {
  const li = document.createElement("li");
  const s = document.createElement("span");
  const t = document.createElement("time");
  s.textContent = text;
  t.textContent = new Date().toLocaleTimeString("zh-TW", { hour12: false });
  li.append(s, t);
  els.log.prepend(li);
  while (els.log.children.length > 50) els.log.lastChild.remove();
}

function setKV(obj) {
  const entries = Object.entries(obj).map(([k, v]) => [k, typeof v === "number" ? `${v.toFixed(0)}°` : v]);
  const key = JSON.stringify(entries);
  if (key === state.kvKey) return; // 數值沒變就不重繪 DOM
  state.kvKey = key;
  els.kv.replaceChildren(...entries.flatMap(([k, v]) => {
    const a = document.createElement("span"), b = document.createElement("span");
    a.textContent = k; b.textContent = v;
    return [a, b];
  }));
}

function setFingers(states) {
  fingerEls.forEach((d, i) => d.classList.toggle("up", !!states?.[i]));
}

function renderRules() {
  els.rules.replaceChildren(...(state.mode === "hand" ? handRules(cfg) : poseRules(cfg)).map(r => {
    const li = document.createElement("li"); li.textContent = r; return li;
  }));
}

// 膝蓋的三個門檻要維持 深蹲 ≤ 半蹲 ≤ 站立，拉動其中一個時順便推動其他兩個
const KNEE_KEYS = ["squatKnee", "halfKnee", "standKnee"];
function keepKneeOrder(changed) {
  const i = KNEE_KEYS.indexOf(changed);
  if (i < 0) return;
  for (let j = i + 1; j < 3; j++) cfg[KNEE_KEYS[j]] = Math.max(cfg[KNEE_KEYS[j]], cfg[KNEE_KEYS[j - 1]]);
  for (let j = i - 1; j >= 0; j--) cfg[KNEE_KEYS[j]] = Math.min(cfg[KNEE_KEYS[j]], cfg[KNEE_KEYS[j + 1]]);
  for (const k of KNEE_KEYS) {
    const input = document.getElementById("g-" + k);
    if (!input || k === changed) continue;
    input.value = cfg[k];
    input.closest(".slider").querySelector("output").textContent = `${cfg[k]}°`;
  }
}

function buildSliders() {
  const kind = (state.body?.def ?? modelInfo(state.bodyModelId)).kind;
  els.sliders.replaceChildren(...GESTURE_SLIDERS[state.mode].map(s => {
    const isScore = s.key === "minScore";
    const get = () => (isScore ? cfg.minScore[kind] : cfg[s.key]);
    const set = v => { if (isScore) cfg.minScore[kind] = v; else cfg[s.key] = v; };
    const wrap = document.createElement("label");
    wrap.className = "slider";
    const top = document.createElement("span");
    const name = document.createElement("span");
    name.textContent = isScore ? `${s.label}（${KIND_NAME[kind]} 模型）` : s.label;
    const val = document.createElement("output"); val.textContent = s.fmt(get());
    top.append(name, val);
    const input = document.createElement("input");
    Object.assign(input, { type: "range", id: "g-" + s.key, min: s.min, max: s.max, step: s.step, value: get() });
    input.addEventListener("input", () => {
      set(Number(input.value));
      keepKneeOrder(s.key);
      val.textContent = s.fmt(get());
      savePref("gesturecfg", JSON.stringify(cfg));
      renderRules();
    });
    wrap.append(top, input);
    return wrap;
  }));
}

function buildModelSelect() {
  els.modelSel.replaceChildren(...POSE_MODELS.map(m => {
    const o = document.createElement("option");
    o.value = m.id;
    o.textContent = `${m.name}（${m.size}）`;
    return o;
  }));
  els.modelSel.value = state.bodyModelId;
}

function setMode(m) {
  state.mode = m;
  savePref("mode", m);
  els.modeHand.setAttribute("aria-pressed", m === "hand");
  els.modePose.setAttribute("aria-pressed", m === "pose");
  els.fingers.hidden = m !== "hand";
  els.poseCard.hidden = m !== "pose";
  els.modelWrap.hidden = m !== "pose";
  els.modelInfo.hidden = m !== "pose";
  els.badge.dataset.mode = m;
  stabilizer.reset();
  setFingers(null);
  ctx.clearRect(0, 0, els.canvas.width, els.canvas.height);
  renderRules();
  buildSliders();
  ensureCurrent().catch(showError);
}

function setMirror(on) {
  els.stage.classList.toggle("mirror", on);
  els.btnMirror.setAttribute("aria-pressed", on);
}

function showError(e) {
  console.error(e);
  const name = e?.name;
  const msg =
    name === "NotAllowedError" ? "鏡頭權限被拒絕。請在瀏覽器網址列旁的權限設定中允許使用鏡頭，再重試。" :
    name === "NotFoundError" ? "找不到鏡頭裝置。可以改用「載入影片」。" :
    name === "NotReadableError" ? "鏡頭正被其他程式使用中，請關閉後再試。" :
    "無法啟動：" + (e?.message || e) + (window.isSecureContext ? "" : "（鏡頭只能在 https 網址下使用）");
  els.empty.hidden = false;
  setStatus(msg, true);
}

// ---------- 主迴圈 ----------
function frame() {
  if (!state.running) return;
  requestAnimationFrame(frame);
  const v = els.video;
  if (state.busy || document.hidden || v.readyState < 2 || v.currentTime === state.lastVideoTime) return;
  const mode = state.mode;
  const det = mode === "hand" ? state.hand : state.body;
  if (!det) return;
  state.lastVideoTime = v.currentTime;
  const w = v.videoWidth, h = v.videoHeight;
  if (els.canvas.width !== w || els.canvas.height !== h) { els.canvas.width = w; els.canvas.height = h; }
  const g = makeGeometry(w, h);
  const now = performance.now(), gen = state.gen;

  if (mode === "hand") {
    const res = det.detectForVideo(v, now);
    ctx.clearRect(0, 0, w, h);
    const hands = res.landmarks || [];
    const kv = {};
    const labels = hands.map((lm, i) => {
      draw.drawConnectors(lm, HandLandmarker.HAND_CONNECTIONS, { color: COLORS.hand, lineWidth: 3 });
      draw.drawLandmarks(lm, { color: "#ffffff", fillColor: "#0f1417", lineWidth: 1.5, radius: 4 });
      const r = classifyHand(lm, g, cfg);
      kv[`手 ${i + 1} 伸直手指`] = `${r.count} 根`;
      if (i === 0) {
        setFingers(r.states);
        // 第一隻手的各指角度，方便對照門檻調整
        r.angles.forEach((a, k) => { kv[`${FINGER_NAMES[k]}角度`] = a; });
      }
      return r.label;
    });
    if (!hands.length) setFingers(null);
    finish(labels.length ? labels.join("＋") : null,
      hands.length ? `偵測到 ${hands.length} 隻手（每隻 21 個關節點）` : "畫面中沒有手", kv);
    return;
  }

  // 全身模型可能是非同步的（MoveNet），偵測完成前不送下一幀
  state.busy = true;
  det.detect(v, { now }).then(people => {
    if (gen !== state.gen || state.mode !== "pose" || det !== state.body) return;
    ctx.clearRect(0, 0, w, h);
    const p = people[0];
    if (!p) { finish(null, "畫面中沒有人", {}); return; }
    const kind = det.def.kind;
    drawSkeleton(ctx, p.kps, w, h, { color: COLORS.pose, minScore: cfg.minScore[kind] ?? 0.5, lineWidth: 3, radius: 4 });
    const r = classifyPose(p.kps, g, cfg, kind);
    if (squat.update(r.knee, cfg)) {
      els.squatCount.textContent = squat.count;
      addLog(`深蹲 第 ${squat.count} 下`);
    }
    finish(r.label, `偵測到全身（${det.def.name}・17 個關節點）`, r.data);
  }).catch(e => console.error(e)).finally(() => { state.busy = false; });
}

function finish(raw, sub, kv) {
  const { value, changed } = stabilizer.push(raw, cfg.stableFrames);
  if (changed && value) addLog(value);
  const text = value ?? "—";
  if (els.now.textContent !== text) {
    els.now.textContent = text;
    els.badge.textContent = value ?? "";
    els.badge.hidden = !value;
  }
  if (els.nowSub.textContent !== sub) els.nowSub.textContent = sub;
  setKV(Object.keys(kv).length ? kv : { "等待偵測": "" });

  fpsN++;
  const now = performance.now();
  if (now - fpsT >= 1000) { els.fps.textContent = `${fpsN} FPS`; fpsN = 0; fpsT = now; }
}

// ---------- 影像來源 ----------
function stopStream() {
  const s = els.video.srcObject;
  if (s) { s.getTracks().forEach(t => t.stop()); els.video.srcObject = null; }
}
function clearVideoSrc() {
  if (els.video.src.startsWith("blob:")) URL.revokeObjectURL(els.video.src);
  els.video.removeAttribute("src");
}

async function requestWakeLock() {
  try { state.wakeLock = await navigator.wakeLock?.request("screen"); } catch { /* 不支援就略過 */ }
}

async function start(setupSource) {
  try {
    setStatus("");
    els.empty.hidden = false;
    els.btnCam.disabled = true;
    state.gen++;
    // 模型下載與開鏡頭同時進行，縮短等待時間
    await Promise.all([ensureCurrent(), setupSource()]);
    await els.video.play();
    els.empty.hidden = true;
    els.btnStop.hidden = false;
    state.lastVideoTime = -1;
    if (state.mode === "pose") state.body?.reset();
    requestWakeLock();
    if (!state.running) { state.running = true; requestAnimationFrame(frame); }
  } catch (e) {
    showError(e);
  } finally {
    els.btnCam.disabled = false;
  }
}

async function openCamera() {
  stopStream();
  clearVideoSrc();
  els.video.loop = false;
  els.video.srcObject = await navigator.mediaDevices.getUserMedia({
    video: { facingMode: state.facing, width: { ideal: 1280 }, height: { ideal: 720 } },
    audio: false,
  });
  setMirror(state.facing === "user");
  els.btnFlip.hidden = false;
}

function stop() {
  state.running = false;
  state.gen++;
  stopStream();
  els.video.pause();
  clearVideoSrc();
  els.video.load();
  ctx.clearRect(0, 0, els.canvas.width, els.canvas.height);
  els.badge.hidden = true;
  els.empty.hidden = false;
  els.btnStop.hidden = true;
  els.btnFlip.hidden = true;
  els.fps.textContent = "";
  stabilizer.reset();
  els.now.textContent = "—";
  els.nowSub.textContent = "尚未偵測到";
  setFingers(null);
  setKV({ "等待偵測": "" });
  state.wakeLock?.release().catch(() => {});
  state.wakeLock = null;
}

// ---------- 事件 ----------
els.btnCam.addEventListener("click", () => start(openCamera));
els.btnFlip.addEventListener("click", () => {
  state.facing = state.facing === "user" ? "environment" : "user";
  start(openCamera);
});
els.btnStop.addEventListener("click", stop);
els.fileIn.addEventListener("change", e => {
  const f = e.target.files[0];
  e.target.value = "";
  if (!f) return;
  start(async () => {
    stopStream();
    clearVideoSrc();
    els.video.src = URL.createObjectURL(f);
    els.video.loop = true;
    setMirror(false);
    els.btnFlip.hidden = true;
  });
});
els.btnMirror.addEventListener("click", () => setMirror(!els.stage.classList.contains("mirror")));
els.modeHand.addEventListener("click", () => setMode("hand"));
els.modePose.addEventListener("click", () => setMode("pose"));
els.modelSel.addEventListener("change", async () => {
  const want = modelInfo(els.modelSel.value).id;
  const prev = state.body?.def.id ?? state.bodyModelId;
  state.bodyModelId = want;
  try {
    await ensureBody();
    savePref("bodymodel", want);
    setModelInfo();
  } catch (e) {
    console.error(e);
    if (state.bodyModelId !== want) return;
    state.bodyModelId = prev;
    els.modelSel.value = prev;
    if (state.running) setModelInfo(`無法載入 ${modelInfo(want).name}（${e?.message || e}），繼續使用 ${modelInfo(prev).name}。`);
    else { setModelInfo(); showError(e); }
  }
});
els.btnDefaults.addEventListener("click", () => {
  const fresh = structuredClone(GESTURE_DEFAULTS);
  for (const k of Object.keys(cfg)) delete cfg[k];
  Object.assign(cfg, fresh);
  savePref("gesturecfg", JSON.stringify(cfg));
  buildSliders();
  renderRules();
});
els.video.addEventListener("loadedmetadata", () => {
  const { videoWidth: w, videoHeight: h } = els.video;
  if (!w || !h) return;
  // 畫面比例跟著鏡頭走，避免黑邊
  els.stage.style.setProperty("--ar", `${w} / ${h}`);
  els.stage.style.setProperty("--ar-num", String(w / h));
});
els.btnReset.addEventListener("click", () => { squat.reset(); els.squatCount.textContent = "0"; });
document.addEventListener("visibilitychange", () => {
  if (!document.hidden && state.running && els.video.srcObject) requestWakeLock();
});

buildModelSelect();
setModelInfo();
setMode(state.mode); // 套用上次的模式，並在背景預先下載模型

if ("serviceWorker" in navigator && location.protocol === "https:") {
  navigator.serviceWorker.register("/sw.js").catch(() => {});
}
