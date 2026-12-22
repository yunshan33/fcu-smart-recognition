import { POSE_MODELS, modelInfo, createPoseModel, drawSkeleton } from "./pose-models.js";
import { RULES, PRESETS, RULE_KEYS, presetValues, evaluateFall, isSuspect } from "./fall-rules.js";
import { createMonitor, rank } from "./fall-alarm.js";
import { personAnchor, zoneVerdict, zoneSummary } from "./zones.js";
import { SCENES, sceneConfig, newSite, loadSites, saveSites, modelCandidates, lighterModel } from "./scenes.js";
import { createAlarmSound } from "./fall-audio.js";
import { createZoneEditor } from "./fall-zones-ui.js";
import { SCENARIOS, scenarioFrame, seeded } from "./fall-sim.js";
import { EVAL_FPS, EVAL_MAX, evalSteps, evalSummary, videoEvalCsv } from "./fall-video.js";
import {
  createEventStore, createRecorder, createReplay, renderEventList, renderStats, computeStats, toCsv, canvasToJpeg,
} from "./fall-events.js";

const COLOR = { ignored: "#6b7b83", normal: "#4fd1b5", ok: "#7fb3d5", suspect: "#f2b54a", soft: "#f2944a", loud: "#ef6f5e" };
const LEVEL_TEXT = {
  idle: "尚未開始", empty: "畫面中沒有人", ignored: "範圍外", normal: "正常", ok: "已解除",
  suspect: "疑似跌倒", soft: "小聲提醒", loud: "跌倒警報",
};
const KIND_NAME = { mediapipe: "MediaPipe", movenet: "MoveNet", yolo: "YOLOv8", rtmo: "RTMO" };
const SLOW_FPS = 8;        // 每秒處理張數低於此值持續 5 秒，就建議改用較輕的模型
const GOOD_FPS = 12;       // 場地檢查時，達到這個速度才算合適
const sec = v => `${(v / 1000).toFixed(1)} 秒`;
const sleep = ms => new Promise(r => setTimeout(r, ms));

// 每條規則的門檻滑桿與即時數值的顯示方式
const RULE_TUNING = {
  r1: {
    sliders: [{ key: "r1Margin", label: "容許高度差", min: -0.2, max: 0.5, step: 0.01, fmt: v => `${v.toFixed(2)} 身高` }],
    live: (m, t) => `肩膀比腳踝高 ${m.toFixed(2)} 身高（≤ ${t.r1Margin.toFixed(2)} 成立）`,
  },
  r2: {
    sliders: [{ key: "r2Margin", label: "容許高度差", min: -0.2, max: 0.5, step: 0.01, fmt: v => `${v.toFixed(2)} 身高` }],
    live: (m, t) => `肩膀比膝蓋高 ${m.toFixed(2)} 身高（< ${t.r2Margin.toFixed(2)} 成立）`,
  },
  r3: {
    sliders: [{ key: "aspectRatio", label: "寬高比門檻", min: 0.5, max: 2, step: 0.05, fmt: v => v.toFixed(2) }],
    live: (m, t) => `寬高比 ${m.toFixed(2)}（> ${t.aspectRatio.toFixed(2)} 成立）`,
  },
  r4: {
    sliders: [
      { key: "th1", label: "較平的大腿低於", min: 5, max: 60, step: 1, fmt: v => `${v}°` },
      { key: "th2", label: "另一條大腿也低於", min: 20, max: 89, step: 1, fmt: v => `${v}°` },
    ],
    live: (m, t) => `大腿與地面 ${m[0].toFixed(0)}°／${m[1].toFixed(0)}°（< ${t.th1}° 且 < ${t.th2}° 成立）`,
  },
  r5: {
    sliders: [
      { key: "th3", label: "肩-髖-膝低於", min: 20, max: 150, step: 1, fmt: v => `${v}°` },
      { key: "th4", label: "髖-膝-踝低於", min: 10, max: 150, step: 1, fmt: v => `${v}°` },
    ],
    live: (m, t) => `肩-髖-膝 ${m[0].toFixed(0)}°、髖-膝-踝 ${m[1].toFixed(0)}°（< ${t.th3}° 且 < ${t.th4}° 成立）`,
  },
  tilt: {
    sliders: [{ key: "tiltMax", label: "軀幹與地面夾角低於", min: 20, max: 80, step: 1, fmt: v => `${v}°` }],
    live: (m, t) => `軀幹與地面 ${m.toFixed(0)}°（< ${t.tiltMax}° 才算跌倒）`,
  },
  sit: {
    sliders: [{ key: "hipLiftMax", label: "髖部離地超過多少算坐或蹲", min: 0.05, max: 0.3, step: 0.01, fmt: v => `${v.toFixed(2)} 身高` }],
    live: (m, t) => `髖部比腳踝高 ${m.toFixed(2)} 身高（≥ ${t.hipLiftMax.toFixed(2)} 且軀幹直立時視為坐或蹲）`,
  },
};
const TILT_RULE = { id: "tilt", name: "軀幹傾倒（必要條件）", detail: "開啟後，軀幹要傾倒到門檻以下才算跌倒。會連「跌倒後坐在地上」也排除，一般建議改用下面的坐、蹲過濾" };
const SIT_RULE = { id: "sit", name: "坐、蹲過濾", detail: "肩膀沒有低於膝蓋、軀幹直立、髖部明顯離地時，視為坐著或蹲著，不算跌倒；剛急速倒下的人不過濾" };
const EXTRA_RULES = { tilt: { rule: TILT_RULE, key: "tiltOn" }, sit: { rule: SIT_RULE, key: "lowHipOn" } };

const $ = id => document.getElementById(id);
const els = {
  stage: $("stage"), video: $("video"), still: $("still"), canvas: $("canvas"), tags: $("tags"), fps: $("fps"),
  zoneLayer: $("zoneLayer"), drawHint: $("drawHint"), drawHintText: $("drawHintText"),
  btnDrawDone: $("btnDrawDone"), btnDrawCancel: $("btnDrawCancel"),
  empty: $("empty"), status: $("status"), statusCard: $("statusCard"), now: $("now"), nowSub: $("nowSub"),
  countdown: $("countdown"), countBar: $("countBar"), countText: $("countText"),
  modelInfo: $("modelInfo"), btnAck: $("btnAck"), banner: $("banner"), bannerText: $("bannerText"),
  bannerSub: $("bannerSub"), btnAck2: $("btnAck2"), btnFull: $("btnFull"), slowWarn: $("slowWarn"), slowText: $("slowText"),
  btnSlowSwitch: $("btnSlowSwitch"), btnSlowDismiss: $("btnSlowDismiss"),
  siteSel: $("siteSel"), siteMeta: $("siteMeta"), btnSiteNew: $("btnSiteNew"), btnSiteRename: $("btnSiteRename"),
  btnSiteDelete: $("btnSiteDelete"), sceneSeg: $("sceneSeg"), sceneHint: $("sceneHint"), btnCheck: $("btnCheck"),
  checkBox: $("checkBox"), siteDlg: $("siteDlg"), siteDlgTitle: $("siteDlgTitle"), siteName: $("siteName"),
  siteSceneField: $("siteSceneField"),
  zoneSummary: $("zoneSummary"), zoneList: $("zoneList"), btnZoneEdit: $("btnZoneEdit"),
  btnAddInclude: $("btnAddInclude"), btnAddExclude: $("btnAddExclude"), zoneHint: $("zoneHint"),
  ruleList: $("ruleList"), ruleSummary: $("ruleSummary"), alarmSettings: $("alarmSettings"),
  kv: $("kv"), log: $("log"), stats: $("stats"), storeNote: $("storeNote"), presets: $("presets"), sliders: $("sliders"),
  evalSummary: $("evalSummary"), evalList: $("evalList"), btnEvalCsv: $("btnEvalCsv"), btnEvalClear: $("btnEvalClear"),
  btnMiss: $("btnMiss"), btnCsv: $("btnCsv"), btnClearEv: $("btnClearEv"), replayDlg: $("replayDlg"),
  modelSel: $("modelSel"), btnCam: $("btnCam"), btnFlip: $("btnFlip"), btnStop: $("btnStop"), btnMirror: $("btnMirror"),
  btnSound: $("btnSound"), btnDefaults: $("btnDefaults"), fileIn: $("fileIn"),
  demoList: $("demoList"), demoResult: $("demoResult"), btnDemoEmpty: $("btnDemoEmpty"),
};
const ctx = els.canvas.getContext("2d");

const sites = loadSites();
let site = sites.list.find(s => s.id === sites.current);
let cfg = site.cfg;
const state = {
  modelId: modelInfo(site.modelId).id, model: null, loading: null,
  facing: "user", running: false, busy: false, paused: false, gen: 0, lastVideoTime: -1,
  stillRaw: null, stillName: "", wakeLock: null, sound: loadJSON("fallsound") ?? true,
  level: "idle", kvKey: "", liveSample: null, lastPeople: [], lastSize: null,
  transient: [], records: [], thumbUrls: new Map(), incidents: new Map(),
  fps: 0, slowSince: null, slowDismissed: null, monitorT: null, savedAt: 0, check: null, demo: null,
  ve: null, veQueue: [], veRows: loadJSON("videoeval") ?? [], evalClock: 0,
};
const monitor = createMonitor();
const sound = createAlarmSound();
const store = createEventStore();
const recorder = createRecorder();
let fpsT = performance.now(), fpsN = 0;

function loadJSON(k) { try { return JSON.parse(localStorage.getItem("pd:" + k)); } catch { return null; } }
function saveJSON(k, v) { try { localStorage.setItem("pd:" + k, JSON.stringify(v)); } catch { /* 忽略 */ } }
const isMirror = () => els.stage.classList.contains("mirror");
const saveSite = () => saveSites(sites);

// ---------- 模型 ----------
// 切換模型時，舊模型繼續偵測到新模型載入完成才換手
function ensureModel() {
  const id = state.modelId;
  if (state.model?.def.id === id) return Promise.resolve(state.model);
  if (state.loading?.id === id) return state.loading.p;
  const def = modelInfo(id);
  setModelInfo(`正在載入 ${def.name}（${def.size}）…`);
  if (!state.model) setStatus(`正在載入 ${def.name} 模型（${def.size}）…`);
  const p = createPoseModel(id, { maxPeople: cfg.maxPeople }).then(m => {
    if (state.modelId !== id) { m.close(); return ensureModel(); }
    const old = state.model;
    state.model = m;
    state.loading = null;
    if (old) setTimeout(() => old.close(), 1000); // 等進行中的偵測結束再釋放
    setStatus("");
    setModelInfo();
    buildSliders(); // 可信度門檻跟著實際使用的模型種類
    buildAlarmSettings();
    return m;
  }).catch(e => {
    if (state.loading?.id === id) state.loading = null;
    setModelInfo();
    throw e;
  });
  state.loading = { id, p };
  return p;
}

function setModelInfo(text) {
  const def = modelInfo(state.modelId);
  const backend = state.model?.def.id === def.id && state.model.backend ? `・${state.model.backend}` : "";
  els.modelInfo.textContent = text ?? `模型：${def.name}・最多 ${Math.min(def.maxPeople, cfg.maxPeople)} 人${backend}・${def.note}`;
}

async function switchModel(id) {
  const want = modelInfo(id).id;
  const prev = state.model?.def.id ?? state.modelId;
  state.modelId = want;
  els.modelSel.value = want;
  hideSlow();
  try {
    await ensureModel();
    site.modelId = want;
    saveSite();
    renderSiteMeta();
    setModelInfo(); // 換回已載入的模型時也要清掉先前的錯誤訊息
    if (!els.still.hidden) await runStill(true);
  } catch (e) {
    console.error(e);
    if (state.modelId !== want) return; // 使用者已經改選別的模型
    state.modelId = prev;
    els.modelSel.value = prev;
    if (state.running || !els.still.hidden) {
      setModelInfo(`無法載入 ${modelInfo(want).name}（${e?.message || e}），繼續使用 ${modelInfo(prev).name}。請檢查網路後再試。`);
    } else {
      setModelInfo();
      showError(e);
    }
  }
}

// ---------- 偵測與判斷 ----------
function analyze(raw, w, h, now, isStill, kind, zones = site.zones) {
  const minScore = cfg.minScore[kind] ?? 0.5;
  const people = raw.map(({ kps }) => {
    const res = evaluateFall(kps, w, h, cfg, kind);
    const vis = kps.filter(k => k.score >= minScore);
    const pts = vis.length ? vis : kps;
    const xs = pts.map(k => k.x), ys = pts.map(k => k.y);
    const box = { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
    const center = res.torso?.c ?? { x: (box.x0 + box.x1) / 2 * w, y: (box.y0 + box.y1) / 2 * h };
    const height = res.torso ? res.torso.len * 3 : Math.hypot((box.x1 - box.x0) * w, (box.y1 - box.y0) * h);
    const anchor = personAnchor(kps, res, minScore, cfg.uprightDeg, box);
    const zone = zoneVerdict(anchor, zones);
    return { kps, res, box, center, height, anchor, zone, inZone: zone.ok };
  });
  if (isStill) {
    // 單張圖片沒有時間資訊：在範圍內且規則成立就判定跌倒
    people.forEach((p, i) => {
      p.id = i + 1;
      const sus = isSuspect(p.res, cfg, false);
      p.st = { sitFiltered: p.res.suspect && !sus };
      p.stage = !p.inZone ? "ignored" : sus ? "loud" : "normal";
    });
    return { people, events: [] };
  }
  // 影片評估：規則一成立就判定跌倒，不等持續時間
  const useCfg = state.ve ? { ...cfg, instant: true } : cfg;
  const { results, events } = monitor.update(people, now, w, h, useCfg, minScore);
  results.forEach((r, i) => {
    const p = people[i];
    p.id = r.id; p.st = r;
    p.stage = r.stage === "normal" && !p.inZone ? "ignored" : r.stage;
  });
  return { people, events };
}

function render(people, w, h, kind, isStill = false, showZones = true) {
  ctx.clearRect(0, 0, w, h);
  if (showZones) zoneEditor.draw(ctx, w, h);
  const minScore = cfg.minScore[kind] ?? 0.5;
  for (const p of people) {
    const color = COLOR[p.stage];
    drawSkeleton(ctx, p.kps, w, h, { color, minScore, lineWidth: Math.max(2, w / 320), radius: Math.max(2, w / 400) });
    const { x0, y0, x1, y1 } = p.box;
    ctx.strokeStyle = color;
    ctx.lineWidth = Math.max(2, w / 300);
    ctx.setLineDash(["normal", "ignored", "ok"].includes(p.stage) ? [8, 6] : []);
    ctx.strokeRect(x0 * w, y0 * h, (x1 - x0) * w, (y1 - y0) * h);
    ctx.setLineDash([]);
  }
  // 文字標籤用 HTML 疊在上面，鏡像時才不會左右顛倒
  const mirror = isMirror();
  while (els.tags.children.length < people.length) els.tags.append(document.createElement("div"));
  [...els.tags.children].forEach((el, i) => {
    const p = people[i];
    el.hidden = !p;
    if (!p) return;
    const lv = p.stage;
    el.className = "tag " + lv;
    let text = `#${p.id} ${isStill && lv === "loud" ? "判定跌倒" : LEVEL_TEXT[lv]}`;
    if (lv === "suspect") text += ` ${Math.round((p.st.progress ?? 0) * 100)}%`;
    if (lv === "soft") text += ` ${Math.ceil((p.st.softLeft ?? 0) / 1000)}`;
    if (lv === "loud" && p.st.headFirst) text += "・頭部先著地";
    el.textContent = text;
    // 標籤貼在框的左上角；框太靠上時放進框內、太靠右時改對齊框的右緣，避免被切掉
    const left = mirror ? 1 - p.box.x1 : p.box.x0, right = mirror ? 1 - p.box.x0 : p.box.x1;
    const atRight = left > 0.65;
    el.style.left = atRight ? "auto" : `${left * 100}%`;
    el.style.right = atRight ? `${(1 - right) * 100}%` : "auto";
    el.style.top = `${p.box.y0 * 100}%`;
    el.classList.toggle("inside", p.box.y0 < 0.07);
  });
}

function pickWorst(people) {
  let worst = null;
  for (const p of people) {
    if (!worst || rank(p.stage) > rank(worst.stage) ||
      (p.stage === worst.stage && p.res.active > worst.res.active)) worst = p;
  }
  return worst;
}

function updatePanel(people, isStill, ms) {
  const worst = pickWorst(people);
  const hiddenStage = isStill ? null : monitor.activeStage();
  let level = !people.length ? "empty" : worst.stage;
  if (hiddenStage && rank(hiddenStage) > rank(level)) level = hiddenStage;
  if (people.length && people.every(p => p.stage === "ignored")) level = "ignored";
  if (level !== state.level) {
    state.level = level;
    els.statusCard.dataset.level = level;
    els.stage.classList.toggle("alarm", level === "loud");
    els.stage.classList.toggle("soft", level === "soft");
    els.now.textContent = isStill && level === "loud" ? "判定跌倒"
      : level === "ignored" ? "畫面中的人都在範圍外" : LEVEL_TEXT[level];
  }
  // 倒數與解除提示
  const active = !isStill && (level === "soft" || level === "loud");
  els.countdown.hidden = !active;
  if (active) {
    const p = people.filter(x => x.stage === level).sort((a, b) => (a.st.softLeft ?? 0) - (b.st.softLeft ?? 0))[0];
    let text;
    if (level === "soft" && !p) {
      text = "倒地者暫時不在畫面中，時間到會轉大聲警報";
    } else if (level === "soft") {
      const left = p.st.softLeft ?? 0;
      els.countBar.style.width = `${(1 - left / cfg.softMs) * 100}%`;
      text = `${Math.ceil(left / 1000)} 秒後轉大聲警報・${cfg.handCancel ? "舉手、" : ""}站起來${cfg.helperCancel ? "或有人協助" : ""}可取消`;
    } else {
      els.countBar.style.width = "100%";
      text = p ? `站起來${cfg.helperCancel ? "、有人協助" : ""}或按「已處理」才會解除` : "倒地者目前不在畫面中，按「已處理」解除";
    }
    const c = p?.st.cancel;
    const hint = c && [
      c.hand > 0 && `偵測到舉手 ${Math.round(c.hand * 100)}%`,
      c.stand > 0 && `正在站起 ${Math.round(c.stand * 100)}%`,
      c.helper > 0 && `有人在旁邊 ${Math.round(c.helper * 100)}%`,
    ].filter(Boolean).join("・");
    if (hint) text += `（${hint}）`;
    if (els.countText.textContent !== text) els.countText.textContent = text;
  }
  setAckVisible(!isStill && !!hiddenStage);
  sound.set(isStill ? "off" : hiddenStage ?? "off");

  const ignored = people.filter(p => p.stage === "ignored").length;
  const sub = `畫面中 ${people.length} 人` + (ignored ? `（${ignored} 人在範圍外）` : "") +
    (worst?.st?.fastDrop ? "・偵測到急速倒下" : "") + (worst?.st?.sitFiltered ? `・#${worst.id} 像坐著或蹲著，不算跌倒` : "") +
    (worst?.st?.headUnreliable && cfg.headFirst && rank(worst.stage) >= rank("suspect") ? "・每秒張數不足 15，這次無法判斷頭部先著地" : "");
  if (els.nowSub.textContent !== sub) els.nowSub.textContent = sub;

  updateRuleLive(worst?.res);

  const kv = {};
  if (worst) {
    kv["對象"] = `#${worst.id}`;
    kv["看得到的關節"] = `${worst.res.visible} / 17`;
    if (worst.res.tilt !== undefined) kv["軀幹與地面"] = `${worst.res.tilt.toFixed(0)}°`;
    if (!isStill) kv["下降速度"] = `${Math.max(0, worst.st.speed ?? 0).toFixed(1)} 身高/秒`;
    kv["位置"] = worst.zone.zone ? worst.zone.zone.name : worst.inZone ? "全畫面" : "範圍外";
  }
  if (ms != null) kv["推論時間"] = `${Math.round(ms)} ms`;
  if (!isStill && state.fps) kv["每秒處理"] = `${state.fps} 張`;
  setKV(Object.keys(kv).length ? kv : { "等待偵測": "" });
  updateBanner(level, active ? els.countText.textContent : sub);
}

// 畫面上的狀態橫幅：有狀況時（或全螢幕時）顯示，投影或遠處也看得清楚
function updateBanner(level, subText) {
  els.banner.hidden = level === "idle";
  if (els.banner.dataset.level !== level) els.banner.dataset.level = level;
  if (els.bannerText.textContent !== els.now.textContent) els.bannerText.textContent = els.now.textContent;
  if (els.bannerSub.textContent !== subText) els.bannerSub.textContent = subText;
}

function setAckVisible(on) {
  els.btnAck.hidden = !on;
  els.btnAck2.hidden = !on;
}

// 規則列：狀態燈號＋即時數值
function updateRuleLive(res) {
  let on = 0, hit = 0;
  for (const li of els.ruleList.children) {
    const id = li.dataset.id;
    const extra = EXTRA_RULES[id];
    const enabled = extra ? cfg[extra.key] : cfg.enabled[id] !== false;
    const m = id === "tilt" ? res?.tilt : id === "sit" ? res?.metrics.hipLift : res?.metrics[id];
    // 坐蹲過濾：像坐著時顯示綠色（這個人不算跌倒）
    const v = id === "tilt" ? (m === undefined ? undefined : m < cfg.tiltMax) : id === "sit" ? (res?.sitLike ? false : undefined) : res?.hits[id];
    if (enabled && !extra) { on++; if (v) hit++; }
    const st = !enabled ? "off" : v === true ? "hit" : v === false ? "pass" : "na";
    if (li.dataset.state !== st) li.dataset.state = st;
    let text = !res ? "等待偵測" : m == null ? (id === "sit" ? "看不到腳，無法量髖部高度" : "看不到相關關節，暫時無法判斷") : RULE_TUNING[id].live(m, cfg);
    if (res && id === "sit" && res.sitLike) text = "像坐著或蹲著：" + text;
    if (!enabled && res) text += "・已停用";
    const live = li.querySelector(".rule-live");
    if (live.textContent !== text) live.textContent = text;
  }
  const need = `需 ${cfg.minRules} 條${cfg.tiltOn ? "＋軀幹傾倒" : ""}${cfg.lowHipOn ? "・坐蹲過濾" : ""}`;
  const sum = res ? `成立 ${hit}／啟用 ${on}・${need}` : `啟用 ${RULES.filter(r => cfg.enabled[r.id] !== false).length} 條・${need}`;
  if (els.ruleSummary.textContent !== sum) els.ruleSummary.textContent = sum;
}

// ---------- 警報事件 ----------
function handleEvents(events, people = []) {
  if (state.demo) { demoEvents(events); return; } // 示範不寫進事件紀錄與統計
  if (state.ve) { evalEvents(events, people); return; } // 影片評估寫進評估結果，不算警報統計
  for (const e of events) {
    if (e.type === "confirmed") onConfirmed(e, people.find(p => p.id === e.trackId));
    else updateIncident(e);
  }
}

function onConfirmed(e, p) {
  const rules = p ? RULES.filter(r => cfg.enabled[r.id] !== false && p.res.hits[r.id]).map(r => r.name) : [];
  if (p?.st.fastDrop) rules.push("急速倒下");
  const rec = {
    siteId: site.id, type: "alarm", start: Date.now(), stage: e.stage, direct: e.direct, trackId: e.trackId,
    incident: e.incident, rules, zone: p?.zone.zone?.name ?? null, model: state.model?.def.name ?? "",
    label: null, clipT0: e.at, clipFps: 5, thumb: null, clip: null,
  };
  const inc = { rec, saving: store.put(rec).then(id => { rec.id = id; }) };
  state.incidents.set(e.incident, inc);
  snapshotBlob().then(b => { rec.thumb = b; saveIncident(inc); });
  recorder.startClip(e.at).then(clip => {
    rec.clip = clip.frames;
    saveIncident(inc).then(() => store.trimClips(site.id)).then(refreshEvents);
  });
  navigator.vibrate?.([300, 150, 300]);
  refreshEvents();
}

function updateIncident(e) {
  const inc = state.incidents.get(e.incident);
  if (!inc) return;
  if (e.type === "escalated") { inc.rec.stage = "loud"; inc.rec.escalatedAt = Date.now(); }
  if (e.type === "resolved") { inc.rec.resolvedBy = e.by; inc.rec.end = Date.now(); }
  saveIncident(inc);
  refreshEvents();
}

function saveIncident(inc) {
  inc.saving = inc.saving.then(() => store.put(inc.rec)).catch(err => console.error(err));
  return inc.saving;
}

let refreshTimer = null;
function refreshEvents() {
  clearTimeout(refreshTimer);
  refreshTimer = setTimeout(loadEvents, 300);
}

async function loadEvents() {
  const siteId = site.id;
  let records = await store.list(siteId);
  if (siteId !== site.id) return;
  // 還沒存進資料庫的新事件也先顯示
  for (const { rec } of state.incidents.values()) {
    if (rec.siteId === siteId && !records.some(r => r.id === rec.id)) records.unshift(rec);
  }
  for (const r of records) {
    if (r.thumb && !state.thumbUrls.has(r.id ?? r)) state.thumbUrls.set(r.id ?? r, URL.createObjectURL(r.thumb));
    r.thumbUrl = state.thumbUrls.get(r.id ?? r);
  }
  state.records = records;
  renderEventList(els.log, records, {
    transient: state.transient,
    onReplay: r => replay.open(r),
    onLabel: r => saveRecord(r),
    onDelete: async r => {
      if (!confirm("刪除這筆紀錄？")) return;
      if (r.id != null) await store.remove(r.id);
      loadEvents();
    },
  });
  renderStatsNow();
}

async function saveRecord(r) {
  // 進行中的事件以記憶體中的那一份為準
  const inc = [...state.incidents.values()].find(x => x.rec.id === r.id);
  if (inc) { inc.rec.label = r.label; await saveIncident(inc); }
  else { const { thumbUrl, ...plain } = r; await store.put(plain); }
  loadEvents();
}

function renderStatsNow() {
  renderStats(els.stats, computeStats(state.records, site.stats.monitorMs));
}

// ---------- 主迴圈 ----------
function frame() {
  if (!state.running) return;
  requestAnimationFrame(frame);
  const v = els.video, model = state.model;
  if (!model || state.ve || state.busy || state.paused || document.hidden || v.readyState < 2 || v.currentTime === state.lastVideoTime) return;
  state.lastVideoTime = v.currentTime;
  const w = v.videoWidth, h = v.videoHeight;
  fitCanvas(w, h);
  const gen = state.gen, now = performance.now();
  state.busy = true;
  model.detect(v, { now }).then(raw => {
    if (gen !== state.gen || model !== state.model) return;
    const ms = performance.now() - now;
    const { people, events } = analyze(raw, w, h, now, false, model.def.kind);
    const worst = pickWorst(people);
    state.liveSample = worst ? { kps: worst.kps, w, h, kind: model.def.kind } : null;
    state.lastPeople = people; state.lastSize = { w, h, kind: model.def.kind };
    render(people, w, h, model.def.kind);
    updatePanel(people, false, ms);
    handleEvents(events, people);
    recorder.capture(now, w / h, (g, cw, ch) => {
      if (isMirror()) { g.translate(cw, 0); g.scale(-1, 1); }
      g.drawImage(v, 0, 0, cw, ch);
      g.drawImage(els.canvas, 0, 0, cw, ch);
      g.setTransform(1, 0, 0, 1, 0, 0);
    });
    if (state.check) collectCheck(people, h);
    fpsN++;
    const t = performance.now();
    if (t - fpsT >= 1000) { state.fps = fpsN; els.fps.textContent = `${fpsN} FPS`; fpsN = 0; fpsT = t; checkSlow(); }
  }).catch(e => console.error(e)).finally(() => { state.busy = false; });
}

// 沒有新畫面時也要讓警報照時間升級，並累計監控時間
setInterval(() => {
  if (!state.running) { state.monitorT = null; return; }
  const now = performance.now();
  handleEvents(monitor.tick(now));
  sound.set(state.ve ? "off" : monitor.activeStage() ?? "off"); // 影片評估不響警報
  setAckVisible(!!monitor.activeStage());
  // 分頁在背景時瀏覽器會暫停偵測，這段時間不算監控時間
  if (state.monitorT != null && !els.video.paused && !document.hidden && !state.paused) site.stats.monitorMs += Math.min(2000, now - state.monitorT);
  state.monitorT = now;
  if (now - state.savedAt > 10000) { state.savedAt = now; saveSite(); renderStatsNow(); }
}, 500);

// 這個網址能用的模型
const available = id => POSE_MODELS.some(m => m.id === id);
function lighterAvailable(id) {
  let x = lighterModel(id);
  while (x && !available(x)) x = lighterModel(x);
  return x;
}

function checkSlow() {
  const light = lighterAvailable(state.modelId);
  if (!state.running || state.check || !light || state.slowDismissed === state.modelId || state.fps >= SLOW_FPS) {
    state.slowSince = null;
    return;
  }
  state.slowSince ??= performance.now();
  if (performance.now() - state.slowSince < 5000 || !els.slowWarn.hidden) return;
  els.slowText.textContent = `目前每秒只處理 ${state.fps} 張，判斷可能不準（頭部先著地需要每秒 15 張以上）。建議改用較輕的 ${modelInfo(light).name}。`;
  els.btnSlowSwitch.textContent = `改用 ${modelInfo(light).name}`;
  els.btnSlowSwitch.dataset.model = light;
  els.slowWarn.hidden = false;
}
function hideSlow() { els.slowWarn.hidden = true; state.slowSince = null; }

function setStageAspect(stage, w, h) {
  stage.style.setProperty("--ar", `${w} / ${h}`);
  stage.style.setProperty("--ar-num", String(w / h));
}

function fitCanvas(w, h) {
  if (els.canvas.width !== w || els.canvas.height !== h) {
    els.canvas.width = w; els.canvas.height = h;
    setStageAspect(els.stage, w, h);
  }
}

// ---------- 來源 ----------
function stopStream() {
  const s = els.video.srcObject;
  if (s) { s.getTracks().forEach(t => t.stop()); els.video.srcObject = null; }
}
function clearVideoSrc() {
  if (els.video.src.startsWith("blob:")) URL.revokeObjectURL(els.video.src);
  els.video.removeAttribute("src");
}

async function startVideo(setupSource, { play = true } = {}) {
  if (state.demo) stop();
  state.ve = null;
  try {
    setStatus("");
    els.empty.hidden = false;
    els.btnCam.disabled = true;
    sound.unlock();
    finishOpenIncidents("重新開始");
    state.gen++;
    await Promise.all([ensureModel(), setupSource()]);
    clearStill();
    els.video.hidden = false;
    if (play) await els.video.play();
    else await videoReady(els.video);
    els.empty.hidden = true;
    els.btnStop.hidden = false;
    els.fps.textContent = "";
    state.lastVideoTime = -1;
    monitor.reset();
    recorder.reset();
    state.model.reset();
    hideSlow();
    requestWakeLock();
    if (!state.running) { state.running = true; requestAnimationFrame(frame); }
    zoneEditor.refresh();
    return true;
  } catch (e) { state.ve = null; showError(e); return false; }
  finally { els.btnCam.disabled = false; }
}

function videoReady(v) {
  if (v.readyState >= 2) return Promise.resolve();
  return new Promise((res, rej) => {
    v.addEventListener("loadeddata", () => res(), { once: true });
    v.addEventListener("error", () => rej(new Error("無法讀取這個影片，可能是瀏覽器不支援的格式")), { once: true });
  });
}

async function openCamera() {
  stopStream();
  clearVideoSrc();
  els.video.loop = false;
  els.video.srcObject = await navigator.mediaDevices.getUserMedia({
    video: { facingMode: state.facing, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false,
  });
  setMirror(state.facing === "user");
  els.btnFlip.hidden = false;
}

async function analyzeImage(file) {
  try {
    stop();
    setStatus("");
    els.still.src = URL.createObjectURL(file);
    await els.still.decode();
    state.stillName = file.name;
    setMirror(false);
    els.video.hidden = true;
    els.still.hidden = false;
    els.empty.hidden = true;
    els.btnStop.hidden = false;
    fitCanvas(els.still.naturalWidth, els.still.naturalHeight);
    await runStill(true);
  } catch (e) { showError(e); }
}

// 用目前的模型分析畫面上的圖片；結果暫存起來，改門檻時不必重跑模型
async function runStill(logIt) {
  const gen = ++state.gen;
  const model = await ensureModel();
  const t0 = performance.now();
  const raw = await model.detect(els.still, { still: true });
  if (gen !== state.gen || els.still.hidden) return;
  state.stillRaw = { raw, kind: model.def.kind, name: model.def.name, ms: performance.now() - t0 };
  renderStill(logIt);
}

function renderStill(logIt) {
  const s = state.stillRaw;
  if (!s) return;
  const w = els.still.naturalWidth, h = els.still.naturalHeight;
  const { people } = analyze(s.raw, w, h, performance.now(), true, s.kind);
  render(people, w, h, s.kind, true);
  state.level = "";
  updatePanel(people, true, s.ms);
  zoneEditor.refresh();
  if (!logIt) return;
  const fallen = people.filter(p => p.stage === "loud");
  state.transient.unshift({
    at: Date.now(), img: snapshot(),
    title: `圖片：${people.length} 人，${fallen.length} 人判定跌倒`,
    detail: (fallen.map(p => `#${p.id} ${RULES.filter(r => cfg.enabled[r.id] !== false && p.res.hits[r.id]).map(r => r.name).join("、")}`).join("；") || state.stillName) + `・${s.name}`,
  });
  state.transient.length = Math.min(state.transient.length, 5);
  loadEvents();
}

function clearStill() {
  state.stillRaw = null;
  if (els.still.src.startsWith("blob:")) URL.revokeObjectURL(els.still.src);
  els.still.removeAttribute("src");
  els.still.hidden = true;
}

// 停止或重新開始時，還沒解除的警報記錄為該原因
function finishOpenIncidents(by) {
  handleEvents(monitor.resolveAll(by, performance.now()));
  recorder.flush();
}

function stop() {
  state.demo = null;
  state.ve = null;
  state.veQueue = [];
  els.stage.classList.remove("demo");
  markDemo(null);
  finishOpenIncidents("停止監看");
  state.running = false;
  state.gen++;
  stopStream();
  els.video.pause();
  clearVideoSrc();
  els.video.load();
  clearStill();
  if (zoneEditor.editing) setZoneEditing(false);
  els.video.hidden = false;
  ctx.clearRect(0, 0, els.canvas.width, els.canvas.height);
  [...els.tags.children].forEach(el => { el.hidden = true; });
  els.empty.hidden = false;
  els.btnStop.hidden = true;
  els.btnFlip.hidden = true;
  setAckVisible(false);
  els.countdown.hidden = true;
  els.fps.textContent = "";
  els.stage.classList.remove("alarm", "soft");
  els.statusCard.dataset.level = "idle";
  els.now.textContent = LEVEL_TEXT.idle;
  updateBanner("idle", "");
  els.nowSub.textContent = "畫面中 0 人";
  updateRuleLive(null);
  setKV({ "等待偵測": "" });
  state.level = "idle";
  state.liveSample = null;
  state.lastPeople = [];
  state.fps = 0;
  hideSlow();
  monitor.reset();
  sound.set("off");
  saveSite();
  state.wakeLock?.release().catch(() => {});
  state.wakeLock = null;
}

// ---------- 模擬示範 ----------
// 不用鏡頭：用模擬骨架（fall-sim.js）跑一次完整的判斷規則與兩段式警報，展示時說明系統怎麼運作。
// 走的是和鏡頭相同的 analyze()／監看狀態機，用的是目前場地的判斷設定；不套用偵測範圍，也不寫進事件紀錄。
const DEMO = { W: 1280, H: 720, floor: 0.92, kind: "mediapipe" };

function buildDemoList() {
  els.demoList.replaceChildren(...SCENARIOS.map(sc => {
    const b = document.createElement("button");
    b.type = "button"; b.className = "demo-item"; b.dataset.id = sc.id;
    const t = document.createElement("b"); t.textContent = sc.label;
    const d = document.createElement("span"); d.textContent = sc.detail;
    b.append(t, d);
    b.addEventListener("click", () => startDemo(sc.id));
    return b;
  }));
}

function markDemo(id) {
  for (const b of els.demoList.children) b.setAttribute("aria-pressed", b.dataset.id === id);
}

function startDemo(id) {
  const sc = SCENARIOS.find(s => s.id === id) ?? SCENARIOS[0];
  stop();
  sound.unlock();
  setStatus("");
  setMirror(false);
  els.video.hidden = true;
  els.empty.hidden = true;
  els.btnStop.hidden = false;
  els.stage.classList.add("demo");
  fitCanvas(DEMO.W, DEMO.H);
  monitor.reset();
  state.level = "";
  const d = { sc, t0: performance.now(), rand: seeded(7), log: [], gen: ++state.gen };
  state.demo = d;
  markDemo(sc.id);
  els.demoResult.textContent = `播放中：${sc.label}`;
  zoneEditor.refresh();
  requestAnimationFrame(() => demoFrame(d));
}

function demoFrame(d) {
  if (state.demo !== d) return;
  const now = performance.now(), t = Math.min((now - d.t0) / 1000, d.sc.duration);
  const { W, H, floor, kind } = DEMO;
  const raw = scenarioFrame(d.sc, t, { W, H, floor, rand: d.rand });
  const { people, events } = analyze(raw, W, H, now, false, kind, []);
  render(people, W, H, kind, false, false);
  // 地板與格線畫在骨架下面
  ctx.save();
  ctx.globalCompositeOperation = "destination-over";
  ctx.strokeStyle = "rgba(127, 179, 213, .5)"; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(0, floor * H); ctx.lineTo(W, floor * H); ctx.stroke();
  ctx.strokeStyle = "rgba(127, 179, 213, .08)"; ctx.lineWidth = 1;
  for (let x = 80; x < W; x += 80) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, floor * H); ctx.stroke(); }
  for (let y = floor * H - 80; y > 0; y -= 80) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke(); }
  ctx.restore();
  updatePanel(people, false, null);
  d.t = t;
  handleEvents(events, people);
  els.fps.textContent = `模擬 ${t.toFixed(1)} / ${d.sc.duration} 秒`;
  if (t >= d.sc.duration) finishDemo(d);
  else requestAnimationFrame(() => demoFrame(d));
}

const DEMO_EVENT = { confirmed: e => e.direct ? "確認跌倒，直接大聲警報" : "確認跌倒，小聲提醒", escalated: () => "轉大聲警報", resolved: e => `解除（${e.by}）` };
function demoEvents(events) {
  const d = state.demo;
  for (const e of events) {
    const text = DEMO_EVENT[e.type]?.(e);
    if (!text) continue;
    d.log.push({ type: e.type, by: e.by, text: `${(d.t ?? 0).toFixed(1)} 秒 ${text}` });
  }
}

function finishDemo(d) {
  sound.set("off");
  els.fps.textContent = `示範結束・${d.sc.duration} 秒`;
  setAckVisible(false);
  const confirmed = d.log.some(x => x.type === "confirmed");
  const by = d.log.find(x => x.type === "resolved")?.by ?? null;
  const ex = d.sc.expect;
  const asExpected = confirmed === ex.confirmed && (!ex.confirmed || by === ex.resolvedBy);
  const summary = d.log.map(x => x.text).join("・") || "全程沒有警報";
  els.demoResult.textContent = `${d.sc.label}：${summary}。` +
    (asExpected ? "結果和設計相同。" : "結果和預設設定下的設計不同，可能是判斷設定被調整過。");
  const c = document.createElement("canvas");
  c.width = 240; c.height = Math.round(240 * DEMO.H / DEMO.W);
  const g = c.getContext("2d");
  g.fillStyle = "#0d1418"; g.fillRect(0, 0, c.width, c.height);
  g.drawImage(els.canvas, 0, 0, c.width, c.height);
  state.transient.unshift({ at: Date.now(), img: c.toDataURL("image/jpeg", 0.7), title: `模擬示範：${d.sc.label}`, detail: summary });
  state.transient.length = Math.min(state.transient.length, 5);
  loadEvents();
}

// ---------- 影片評估 ----------
// 載入影片時（「警報與解除」裡可關閉）：暫停影片、依影片時間逐格分析（每秒 EVAL_FPS 格），
// 規則一成立就判定跌倒並記下影片秒數，不等兩段式警報的計時；播完停在最後一格，保留判斷結果。
// 可一次選多支影片依序評估。結果另外存，不寫進警報紀錄與統計；鏡頭監看仍用兩段式警報。
function startEvalBatch(files) {
  stop();
  state.veQueue = files.slice(1).map((f, i) => ({ file: f, idx: i + 2 }));
  state.veTotal = files.length;
  startEvalVideo(files[0], 1);
}

async function startEvalVideo(file, idx) {
  const ve = { name: file.name, idx, total: state.veTotal ?? 1, t: 0, first: null, hits: 0, frames: 0, rules: [], fastDrop: false, headFirst: false, img: null };
  const queue = state.veQueue;
  const ok = await startVideo(async () => {
    stopStream();
    clearVideoSrc();
    els.video.loop = false;
    els.video.src = URL.createObjectURL(file);
    setMirror(false);
    els.btnFlip.hidden = true;
    state.ve = ve;
  }, { play: false });
  state.veQueue = queue; // startVideo 不會清，但保險起見還原
  if (!ok || state.ve !== ve) return;
  runEval(ve);
}

function seekTo(v, t) {
  return new Promise(res => {
    if (Math.abs(v.currentTime - t) < 1e-4) { res(); return; }
    v.addEventListener("seeked", () => res(), { once: true });
    v.currentTime = t;
  });
}

async function runEval(ve) {
  const v = els.video, gen = state.gen;
  const alive = () => gen === state.gen && state.ve === ve;
  v.pause();
  const dur = v.duration;
  ve.duration = dur;
  const steps = evalSteps(dur, EVAL_FPS);
  if (!steps.length) { setStatus("讀不到這支影片的長度，無法逐格分析。可以在「警報與解除」關閉影片評估，改用即時播放。"); return; }
  // 影片時間當時鐘；接在上一支影片之後，模型收到的時間才會一直往前
  const base = Math.max(performance.now(), state.evalClock + 1000);
  const tag = ve.total > 1 ? `第 ${ve.idx}／${ve.total} 支・` : "";
  try {
    for (const t of steps) {
      await seekTo(v, t);
      if (!alive()) return;
      const model = await ensureModel();
      if (!alive()) return;
      const w = v.videoWidth, h = v.videoHeight;
      fitCanvas(w, h);
      const now = base + t * 1000;
      const t0 = performance.now();
      const raw = await model.detect(v, { now });
      if (!alive()) return;
      ve.t = t;
      state.evalClock = now;
      const { people, events } = analyze(raw, w, h, now, false, model.def.kind);
      state.lastPeople = people; state.lastSize = { w, h, kind: model.def.kind };
      const worst = pickWorst(people);
      state.liveSample = worst ? { kps: worst.kps, w, h, kind: model.def.kind } : null;
      render(people, w, h, model.def.kind);
      updatePanel(people, false, performance.now() - t0);
      handleEvents(events, people);
      ve.frames++;
      els.fps.textContent = `${tag}逐格分析 ${t.toFixed(1)} / ${dur.toFixed(1)} 秒`;
    }
  } catch (e) { console.error(e); if (alive()) showError(e); return; }
  if (alive()) finishEval(ve);
}

function evalEvents(events, people) {
  const ve = state.ve;
  for (const e of events) {
    if (e.type !== "confirmed") continue;
    ve.hits++;
    if (ve.first != null) continue;
    ve.first = ve.t;
    const p = people.find(x => x.id === e.trackId);
    ve.rules = p ? RULES.filter(r => cfg.enabled[r.id] !== false && p.res.hits[r.id]).map(r => r.name) : [];
    ve.fastDrop = !!p?.st.fastDrop;
    ve.headFirst = !!e.direct;
    ve.img = snapshot();
  }
}

function finishEval(ve) {
  const detected = ve.first != null;
  const row = {
    name: ve.name, duration: ve.duration, detected, firstAt: ve.first, hits: ve.hits, rules: ve.rules,
    fastDrop: ve.fastDrop, headFirst: ve.headFirst, frames: ve.frames, model: state.model?.def.name ?? "",
    scene: SCENES[site.scene]?.label ?? "自訂", at: Date.now(),
  };
  state.veRows.unshift(row);
  state.veRows.length = Math.min(state.veRows.length, EVAL_MAX);
  saveJSON("videoeval", state.veRows);
  renderEval();
  const result = detected ? `偵測到跌倒（第 ${ve.first.toFixed(2)} 秒）` : "沒有偵測到跌倒";
  els.fps.textContent = `${ve.total > 1 ? `第 ${ve.idx}／${ve.total} 支・` : ""}影片結束・${result}`;
  state.transient.unshift({
    at: Date.now(), img: ve.img ?? snapshot(), title: `影片評估：${ve.name}`,
    detail: `${result}${ve.rules.length ? `・${ve.rules.join("、")}` : ""}${ve.fastDrop ? "・急速倒下" : ""}・${row.model}`,
  });
  state.transient.length = Math.min(state.transient.length, 5);
  loadEvents();
  const next = state.veQueue.shift();
  if (next) setTimeout(() => { if (state.ve === ve) startEvalVideo(next.file, next.idx); }, 800);
}

function renderEval() {
  const rows = state.veRows;
  const s = evalSummary(rows);
  els.evalSummary.textContent = s.total ? `共 ${s.total} 支・偵測到 ${s.detected} 支` : "還沒有結果";
  els.evalList.replaceChildren(...rows.slice(0, 8).map(r => {
    const li = document.createElement("li");
    li.dataset.hit = String(r.detected);
    const n = document.createElement("span"); n.className = "ev-name"; n.textContent = r.name;
    const v = document.createElement("span"); v.className = "ev-res";
    v.textContent = r.detected ? `第 ${r.firstAt.toFixed(2)} 秒判定` : "沒有偵測到";
    li.append(n, v);
    return li;
  }));
  els.btnEvalCsv.disabled = els.btnEvalClear.disabled = !rows.length;
}

// ---------- 場地檢查 ----------
function collectCheck(people, h) {
  const c = state.check;
  if (!c?.collect) return;
  c.frames++;
  c.peopleMax = Math.max(c.peopleMax, people.filter(p => p.inZone).length);
  for (const p of people) if (p.height) c.fracs.push(p.height / h);
}

async function benchmark(id, ms) {
  const m = await createPoseModel(id, { maxPeople: cfg.maxPeople });
  try {
    const v = els.video;
    await m.detect(v, { now: performance.now() }); // 第一張含暖機，不計時
    let n = 0;
    const t0 = performance.now();
    while (performance.now() - t0 < ms) {
      await m.detect(v, { now: performance.now() });
      n++;
      await new Promise(r => requestAnimationFrame(r));
    }
    return n / ((performance.now() - t0) / 1000);
  } finally { m.close(); }
}

async function runSiteCheck() {
  if (!state.running) {
    showCheck(`<span>請先開啟鏡頭（或載入現場拍的影片），讓畫面中有人，再做場地檢查。</span>`);
    return;
  }
  els.btnCheck.disabled = true;
  const c = state.check = { collect: true, frames: 0, peopleMax: 0, fracs: [] };
  try {
    const t0 = performance.now();
    while (performance.now() - t0 < 5000) {
      showCheck(`<span>觀察畫面中…（用 ${modelInfo(state.modelId).name}）</span><div class="bar"><span style="width:${(performance.now() - t0) / 50}%"></span></div>`);
      await sleep(200);
    }
    c.collect = false;
    const curId = state.modelId;
    const measured = { [curId]: c.frames / 5 };
    const fracs = c.fracs.sort((a, b) => a - b);
    const personFrac = fracs.length ? fracs[Math.floor(fracs.length / 2)] : 0;
    const scene = site.scene === "custom" ? (c.peopleMax >= 2 ? "site" : "home") : site.scene;
    const cands = modelCandidates({ scene, people: c.peopleMax, personFrac }).filter(available);
    let pick = null;
    state.paused = true; // 測其他模型的速度時暫停監看，避免互相搶資源
    for (const id of cands) {
      if (measured[id] == null) {
        if (Object.keys(measured).length >= 4) break;
        showCheck(`<span>測試 ${modelInfo(id).name} 的速度…（第一次要下載 ${modelInfo(id).size}）</span>`);
        try { measured[id] = await benchmark(id, 2500); } catch (e) { console.error(e); measured[id] = 0; }
      }
      if (measured[id] >= GOOD_FPS) { pick = id; break; }
    }
    state.paused = false;
    pick ??= cands.find(id => measured[id] >= SLOW_FPS) ?? Object.entries(measured).sort((a, b) => b[1] - a[1])[0][0];
    const rows = Object.entries(measured).map(([id, f]) => `<span>${modelInfo(id).name}</span><span>${f.toFixed(1)} 張/秒</span>`).join("");
    const warn = [];
    if (!c.frames) warn.push("這 5 秒沒有偵測到畫面更新，請確認鏡頭或影片正在播放。");
    else if (!fracs.length) warn.push("畫面中沒有偵測到人，建議請一個人站進畫面再檢查一次。");
    else if (personFrac < 0.15) warn.push(`人在畫面中只佔約 ${Math.round(personFrac * 100)}% 高，太小時關節容易抓錯，建議鏡頭靠近一點。`);
    if (measured[pick] < GOOD_FPS) warn.push("這台裝置較慢，建議改用電腦或較新的手機。");
    // MediaPipe 雖然能設定多人，但官方是為單人設計
    const multi = modelInfo(pick).kind !== "mediapipe" && modelInfo(pick).maxPeople > 1;
    const first = cands[0];
    let why;
    if (pick === first) why = scene === "site" || c.peopleMax >= 2 ? "畫面中可能有多人，選可同時偵測多人的模型，且速度足夠" : "居家常有人來扶，優先用多人模型，且速度足夠";
    else why = `${modelInfo(first).name} 在這台裝置太慢（${(measured[first] ?? 0).toFixed(1)} 張/秒），改用速度足夠的模型`;
    if (!multi && (c.peopleMax >= 2 || scene !== "site")) warn.push(`${modelInfo(pick).name} 只偵測 1 人，有人來扶時可能追錯人，「有人協助即解除」也無法使用。`);
    showCheck(`
      <div class="kv">
        <span>畫面中最多</span><span>${c.peopleMax} 人</span>
        <span>人的高度約佔畫面</span><span>${Math.round(personFrac * 100)}%</span>
        ${rows}
      </div>
      <span>建議模型：<strong>${modelInfo(pick).name}</strong>（${why}）</span>
      ${warn.map(w => `<span class="err">${w}</span>`).join("")}
      ${pick !== state.modelId ? `<button type="button" class="small" data-use="${pick}">改用 ${modelInfo(pick).name}</button>` : `<span class="sub">目前的模型就是建議的模型。</span>`}
    `);
  } finally {
    state.paused = false;
    state.check = null;
    els.btnCheck.disabled = false;
  }
}

function showCheck(html) {
  els.checkBox.hidden = false;
  els.checkBox.innerHTML = html;
}

// ---------- 設定介面 ----------
function onSettingsChanged() {
  saveSite();
  markPreset();
  renderSiteMeta();
  const s = state.liveSample;
  if (state.stillRaw) renderStill(false);
  else if (state.running && s) updateRuleLive(evaluateFall(s.kps, s.w, s.h, cfg, s.kind));
  else updateRuleLive(null);
}

function makeSlider(s, get, set) {
  const wrap = document.createElement("label");
  wrap.className = "slider";
  const top = document.createElement("span");
  const name = document.createElement("span"); name.textContent = s.label;
  const val = document.createElement("output"); val.textContent = s.fmt(get());
  top.append(name, val);
  const input = document.createElement("input");
  Object.assign(input, { type: "range", id: "cfg-" + s.key, min: s.min, max: s.max, step: s.step, value: get() });
  input.addEventListener("input", () => {
    set(Number(input.value));
    val.textContent = s.fmt(get());
    s.after?.();
    onSettingsChanged();
  });
  wrap.append(top, input);
  return wrap;
}

function makeToggle(key, label, detail, after) {
  const wrap = document.createElement("label");
  wrap.className = "toggle";
  const cb = document.createElement("input");
  Object.assign(cb, { type: "checkbox", id: "cfg-" + key, checked: !!cfg[key] });
  const t = document.createElement("span");
  const b = document.createElement("strong"); b.textContent = label;
  t.append(b);
  if (detail) { const d = document.createElement("span"); d.className = "sub"; d.textContent = `・${detail}`; t.append(d); }
  cb.addEventListener("change", () => { cfg[key] = cb.checked; after?.(cb.checked); onSettingsChanged(); });
  wrap.append(cb, t);
  return wrap;
}

function buildRuleList() {
  const all = [...RULES, SIT_RULE, TILT_RULE];
  els.ruleList.replaceChildren(...all.map((r, i) => {
    const extra = EXTRA_RULES[r.id];
    const li = document.createElement("li");
    li.dataset.id = r.id;
    const enabled = extra ? cfg[extra.key] : cfg.enabled[r.id] !== false;
    li.dataset.state = enabled ? "na" : "off";

    const dot = document.createElement("span"); dot.className = "dot"; dot.textContent = extra ? "＋" : i + 1;
    const body = document.createElement("div"); body.className = "rule-body";
    const head = document.createElement("label"); head.className = "rule-head";
    const cb = document.createElement("input");
    Object.assign(cb, { type: "checkbox", id: "rule-" + r.id, checked: enabled });
    cb.addEventListener("change", () => {
      if (extra) cfg[extra.key] = cb.checked; else cfg.enabled[r.id] = cb.checked;
      li.dataset.state = cb.checked ? "na" : "off";
      onSettingsChanged();
    });
    const nm = document.createElement("strong"); nm.textContent = r.name;
    head.append(cb, nm);
    const d = document.createElement("span"); d.className = "sub"; d.textContent = r.detail;
    const live = document.createElement("span"); live.className = "rule-live"; live.textContent = "等待偵測";

    const tune = document.createElement("details"); tune.className = "rule-tune";
    const sum = document.createElement("summary"); sum.textContent = "調整門檻";
    tune.append(sum, ...RULE_TUNING[r.id].sliders.map(s => makeSlider(s, () => cfg[s.key], v => { cfg[s.key] = v; })));
    body.append(head, d, live, tune);
    li.append(dot, body);
    return li;
  }));
  updateRuleLive(null);
}

function buildSliders() {
  const kind = (state.model?.def ?? modelInfo(state.modelId)).kind;
  const general = [
    { key: "minRules", label: "需同時成立的規則數", min: 1, max: 5, step: 1, fmt: v => `${v} 條` },
    { key: "minScore", label: `關節可信度門檻（${KIND_NAME[kind]} 模型）`, min: 0.1, max: 0.9, step: 0.05, fmt: v => v.toFixed(2) },
    { key: "holdMs", label: "疑似跌倒持續多久才確認", min: 300, max: 5000, step: 100, fmt: sec },
    { key: "releaseMs", label: "規則不成立多久才解除疑似", min: 0, max: 3000, step: 100, fmt: sec },
    { key: "dropSpeed", label: "急速倒下速度", min: 0.5, max: 4, step: 0.1, fmt: v => `${v.toFixed(1)} 身高/秒` },
    { key: "maxPeople", label: "同時偵測人數上限", min: 1, max: 10, step: 1, fmt: v => `${v} 人`, after: applyMaxPeople },
  ];
  els.sliders.replaceChildren(...general.map(s => s.key === "minScore"
    ? makeSlider(s, () => cfg.minScore[kind], v => { cfg.minScore[kind] = v; })
    : makeSlider(s, () => cfg[s.key], v => { cfg[s.key] = v; })));
}

function applyMaxPeople() {
  state.model?.setMaxPeople?.(cfg.maxPeople);
  setModelInfo();
}

function buildAlarmSettings() {
  const def = state.model?.def ?? modelInfo(state.modelId);
  const single = Math.min(def.maxPeople, cfg.maxPeople) < 2;
  const group = (off, ...children) => {
    const g = document.createElement("div"); g.className = "group";
    g.dataset.off = String(!!off);
    g.append(...children);
    return g;
  };
  const note = text => { const p = document.createElement("p"); p.className = "note"; p.textContent = text; return p; };
  const slider = (key, label, min, max, step, fmt) => makeSlider({ key, label, min, max, step, fmt }, () => cfg[key], v => { cfg[key] = v; });
  const rebuild = () => buildAlarmSettings();
  els.alarmSettings.replaceChildren(
    group(false,
      slider("softMs", "小聲提醒多久後轉大聲警報", 3000, 15000, 500, sec),
      note("確認跌倒後先每秒輕聲「滴」一下，這段時間內可以取消；時間到才轉成大聲警報。")),
    group(!cfg.handCancel,
      makeToggle("handCancel", "舉手取消", "只在小聲提醒階段有效", rebuild),
      slider("handHoldMs", "舉手要維持", 500, 3000, 100, sec),
      note("手腕要從倒地時的位置往上超過半個軀幹長、並高過肩膀。")),
    group(false,
      slider("standHoldMs", "站起來或被扶起要維持", 1000, 5000, 100, sec),
      slider("uprightDeg", "軀幹與地面夾角大於多少算直立", 45, 85, 1, v => `${v}°`)),
    group(!cfg.helperCancel,
      makeToggle("helperCancel", "有人協助即解除", "工地建議關閉", rebuild),
      slider("helperDist", "距離倒地者多近算「身邊」", 0.5, 2, 0.1, v => `${v.toFixed(1)} 身高`),
      slider("helperHoldMs", "要停留多久", 1000, 5000, 100, sec),
      note(single ? "目前的模型（或人數上限）只偵測 1 人，看不到來協助的人，這項無法使用。" : "需要能同時偵測多人的模型。")),
    group(!cfg.videoInstant,
      makeToggle("videoInstant", "載入影片時逐格分析、立即判定", "評估短影片用", rebuild),
      note(`影片暫停後依影片時間每秒分析 ${EVAL_FPS} 格，規則一成立就判定跌倒、不等計時，播完停在最後一格；結果記在「影片評估」，可匯出 CSV。鏡頭監看不受影響。關閉後影片改為即時播放、重複播放，用兩段式警報。`)),
    group(!cfg.headFirst,
      makeToggle("headFirst", "頭部先著地直接大聲警報", "實驗功能", rebuild),
      slider("headSpeed", "頭部下降速度超過", 1, 4, 0.1, v => `${v.toFixed(1)} 身高/秒`),
      note("倒下時頭部比髖部先到達地面線（站著時腳踝的高度）就跳過小聲提醒。需要每秒 15 張以上才判斷。")),
  );
}

function buildPresets() {
  els.presets.replaceChildren(...PRESETS.map(p => {
    const b = document.createElement("button");
    b.type = "button";
    b.dataset.preset = p.id;
    b.textContent = p.label;
    b.title = p.detail;
    b.addEventListener("click", () => applyRuleValues(presetValues(p.id)));
    return b;
  }));
  markPreset();
}

// 套用快速設定：只改判斷規則的數值，警報設定不變
function applyRuleValues(values) {
  Object.assign(cfg, values);
  rebuildSettingsUi();
  onSettingsChanged();
}

function rebuildSettingsUi() {
  const open = [...els.ruleList.querySelectorAll(".rule-tune[open]")].map(d => d.closest("li").dataset.id);
  buildRuleList();
  for (const id of open) els.ruleList.querySelector(`li[data-id="${id}"] .rule-tune`)?.setAttribute("open", "");
  buildSliders();
  buildAlarmSettings();
  markPreset();
}

// 標出目前判斷規則符合哪個快速設定
function markPreset() {
  const pick = o => JSON.stringify(RULE_KEYS.map(k => (typeof o[k] === "object" ? JSON.stringify(o[k], Object.keys(o[k]).sort()) : o[k])));
  const cur = pick(cfg);
  for (const b of els.presets.children) b.setAttribute("aria-pressed", pick(presetValues(b.dataset.preset)) === cur);
}

function buildModelSelect() {
  els.modelSel.replaceChildren(...POSE_MODELS.map(m => {
    const o = document.createElement("option");
    o.value = m.id;
    o.textContent = `${m.name}（${m.size}）`;
    return o;
  }));
  els.modelSel.value = state.modelId;
}

// ---------- 場地 ----------
function renderSites() {
  els.siteSel.replaceChildren(...sites.list.map(s => {
    const o = document.createElement("option");
    o.value = s.id; o.textContent = s.name;
    return o;
  }));
  els.siteSel.value = site.id;
  els.btnSiteDelete.disabled = sites.list.length < 2;
  renderSiteMeta();
}

function renderSiteMeta() {
  const scene = SCENES[site.scene];
  els.siteMeta.textContent = `${scene ? scene.label + "模式" : "自訂設定"}・${modelInfo(site.modelId).name}`;
  for (const b of els.sceneSeg.children) b.setAttribute("aria-pressed", b.dataset.scene === site.scene);
  els.sceneHint.textContent = scene ? scene.hint : "這個場地是從舊版設定轉過來的。點上面的場景，可以套用工地或居家的預設值。";
}

function renderZones() {
  els.zoneSummary.textContent = zoneSummary(site.zones);
  zoneEditor.renderList(els.zoneList);
}

function loadSite(id) {
  finishOpenIncidents("切換場地");
  monitor.reset();
  site = sites.list.find(s => s.id === id) ?? sites.list[0];
  sites.current = site.id;
  cfg = site.cfg;
  saveSite();
  state.incidents.clear();
  if (zoneEditor.editing) setZoneEditing(false);
  renderSites();
  renderZones();
  rebuildSettingsUi();
  els.checkBox.hidden = true;
  if (state.modelId !== modelInfo(site.modelId).id) switchModel(site.modelId);
  else applyMaxPeople();
  if (state.stillRaw) renderStill(false);
  loadEvents();
}

// 套用場景預設：模型、判斷與警報設定都換成該場景的值（偵測範圍不變）
function applyScene(scene) {
  if (site.scene === scene) return;
  if (!confirm(`套用「${SCENES[scene].label}」的預設值？模型、判斷規則與警報設定會換成${SCENES[scene].label}模式的設定（偵測範圍不變）。`)) return;
  site.scene = scene;
  site.cfg = cfg = sceneConfig(scene);
  saveSite();
  renderSiteMeta();
  rebuildSettingsUi();
  switchModel(SCENES[scene].model).then(applyMaxPeople);
  onSettingsChanged();
}

function siteDialog({ title, name = "", showScene = true }) {
  els.siteDlgTitle.textContent = title;
  els.siteName.value = name;
  els.siteSceneField.hidden = !showScene;
  els.siteDlg.returnValue = "";
  els.siteDlg.showModal();
  return new Promise(resolve => {
    els.siteDlg.addEventListener("close", () => {
      if (els.siteDlg.returnValue !== "ok") return resolve(null);
      const scene = els.siteDlg.querySelector("input[name=siteScene]:checked")?.value ?? "home";
      resolve({ name: els.siteName.value.trim(), scene });
    }, { once: true });
  });
}

// ---------- 偵測範圍 ----------
const zoneEditor = createZoneEditor({
  stage: els.stage, layer: els.zoneLayer,
  getZones: () => site.zones,
  saveZones: zones => { site.zones = zones; saveSite(); els.zoneSummary.textContent = zoneSummary(zones); },
  isMirror,
  redraw: () => {
    if (state.stillRaw) renderStill(false);
    else if (state.lastSize) render(state.lastPeople, state.lastSize.w, state.lastSize.h, state.lastSize.kind);
  },
  onState: s => {
    els.drawHint.hidden = !s.drawing;
    els.drawHintText.textContent = s.draftPoints < 3
      ? `在畫面上點出範圍的頂點（已點 ${s.draftPoints} 個，至少 3 個）`
      : `已點 ${s.draftPoints} 個頂點：點第一個點或按「完成」封閉範圍`;
    els.btnDrawDone.disabled = s.draftPoints < 3;
    if (!s.drawing) renderZones();
  },
});

function setZoneEditing(on) {
  if (on && els.empty.hidden === false) {
    els.zoneHint.textContent = "請先開啟鏡頭或載入影片／圖片，再在畫面上圈選範圍。";
    els.zoneHint.classList.add("err");
    return;
  }
  els.zoneHint.classList.remove("err");
  els.zoneHint.textContent = on
    ? "按「＋ 偵測區」或「＋ 排除區」後在畫面上點出頂點；拖曳圓點可調整位置，雙擊圓點刪除。"
    : "只判斷偵測區內的人；排除區（床、休息區）裡的人一律不判斷；沒畫就是全畫面。";
  zoneEditor.setEditing(on);
  els.btnZoneEdit.textContent = on ? "完成編輯" : "編輯範圍";
  els.btnZoneEdit.setAttribute("aria-pressed", on);
  els.btnAddInclude.hidden = els.btnAddExclude.hidden = !on;
  renderZones();
}

// ---------- 介面工具 ----------
function snapshotCanvas(width = 240) {
  const src = els.still.hidden ? els.video : els.still;
  const w = els.canvas.width, h = els.canvas.height;
  if (!w || !h) return null;
  const c = document.createElement("canvas");
  c.width = width; c.height = Math.round(width * h / w);
  const g = c.getContext("2d");
  if (isMirror()) { g.translate(c.width, 0); g.scale(-1, 1); }
  g.drawImage(src, 0, 0, c.width, c.height);
  g.drawImage(els.canvas, 0, 0, c.width, c.height);
  return c;
}
function snapshot() { return snapshotCanvas()?.toDataURL("image/jpeg", 0.7) ?? null; }
function snapshotBlob() {
  const c = snapshotCanvas();
  return Promise.resolve(c ? canvasToJpeg(c, 0.7) : null);
}

function setKV(obj) {
  const key = JSON.stringify(obj);
  if (key === state.kvKey) return;
  state.kvKey = key;
  els.kv.replaceChildren(...Object.entries(obj).flatMap(([k, v]) => {
    const a = document.createElement("span"), b = document.createElement("span");
    a.textContent = k; b.textContent = v;
    return [a, b];
  }));
}

function setStatus(text, isErr = false) {
  els.status.textContent = text;
  els.status.classList.toggle("err", isErr);
}

function showError(e) {
  console.error(e);
  const name = e?.name;
  const msg =
    name === "NotAllowedError" ? "鏡頭權限被拒絕。請在瀏覽器網址列旁的權限設定中允許使用鏡頭，再重試。" :
    name === "NotFoundError" ? "找不到鏡頭裝置。可以改用「載入影片／圖片」。" :
    name === "NotReadableError" ? "鏡頭正被其他程式使用中，請關閉後再試。" :
    name === "EncodingError" ? "這個檔案無法讀取，請換一個影片或圖片。" :
    "無法啟動：" + (e?.message || e) + (window.isSecureContext ? "" : "（鏡頭只能在 https 網址下使用）");
  els.empty.hidden = false;
  setStatus(msg, true);
}

function setMirror(on) {
  els.stage.classList.toggle("mirror", on);
  els.btnMirror.setAttribute("aria-pressed", on);
  zoneEditor.refresh();
}

async function requestWakeLock() {
  try { state.wakeLock = await navigator.wakeLock?.request("screen"); } catch { /* 不支援就略過 */ }
}

function download(name, text) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type: "text/csv;charset=utf-8" }));
  a.download = name;
  document.body.append(a); // 部分瀏覽器要放進頁面裡，檔名才會生效
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

// ---------- 事件 ----------
const replay = createReplay(els.replayDlg, { onLabel: r => saveRecord(r) });

const aboutDlg = $("aboutDlg");
$("btnAbout").addEventListener("click", () => { aboutDlg.showModal(); aboutDlg.scrollTop = 0; });
$("btnAboutX").addEventListener("click", () => aboutDlg.close());
$("btnAboutClose").addEventListener("click", () => aboutDlg.close());
// 點對話框外面（背景）也能關閉；對話框本身的留白不算
aboutDlg.addEventListener("click", e => {
  if (e.target !== aboutDlg) return;
  const r = aboutDlg.getBoundingClientRect();
  if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) aboutDlg.close();
});

els.btnCam.addEventListener("click", () => startVideo(openCamera));
els.btnFlip.addEventListener("click", () => {
  state.facing = state.facing === "user" ? "environment" : "user";
  startVideo(openCamera);
});
els.btnStop.addEventListener("click", stop);
// 全螢幕監看：只放大畫面（含狀態橫幅與「已處理」按鈕），適合展示或放在監看螢幕上
const stageWrap = $("stageWrap");
if (stageWrap.requestFullscreen && document.fullscreenEnabled) {
  els.btnFull.hidden = false;
  els.btnFull.addEventListener("click", () => {
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    else stageWrap.requestFullscreen().catch(e => console.error(e));
  });
  document.addEventListener("fullscreenchange", () => {
    const on = document.fullscreenElement === stageWrap;
    els.btnFull.setAttribute("aria-pressed", on);
    els.btnFull.textContent = on ? "離開全螢幕" : "全螢幕";
    zoneEditor.refresh(); // 畫面大小改變，範圍編輯的控制點要重新擺放
  });
}
els.fileIn.addEventListener("change", e => {
  const files = [...e.target.files];
  e.target.value = "";
  if (!files.length) return;
  const videos = files.filter(f => !f.type.startsWith("image/"));
  if (!videos.length) { analyzeImage(files[0]); return; }
  if (cfg.videoInstant) { startEvalBatch(videos); return; }
  const f = videos[0];
  startVideo(async () => {
    stopStream();
    clearVideoSrc();
    els.video.src = URL.createObjectURL(f);
    els.video.loop = true;
    setMirror(false);
    els.btnFlip.hidden = true;
  });
});
els.modelSel.addEventListener("change", () => switchModel(els.modelSel.value));
els.btnMirror.addEventListener("click", () => {
  setMirror(!isMirror());
  if (state.stillRaw) renderStill(false); // 重新擺放標籤
});
els.btnSound.addEventListener("click", () => {
  state.sound = !state.sound;
  els.btnSound.setAttribute("aria-pressed", state.sound);
  saveJSON("fallsound", state.sound);
  if (state.sound) sound.unlock();
  sound.setMuted(!state.sound);
});
function acknowledge() {
  handleEvents(monitor.resolveAll("已處理", performance.now()));
  sound.set("off");
  setAckVisible(false);
}
els.btnAck.addEventListener("click", acknowledge);
els.btnAck2.addEventListener("click", acknowledge);
els.btnDefaults.addEventListener("click", () => {
  const keepScores = site.scene === "custom";
  site.cfg = cfg = sceneConfig(SCENES[site.scene] ? site.scene : "home");
  if (keepScores) site.scene = "home";
  rebuildSettingsUi();
  applyMaxPeople();
  onSettingsChanged();
});
els.btnSlowSwitch.addEventListener("click", () => switchModel(els.btnSlowSwitch.dataset.model));
els.btnSlowDismiss.addEventListener("click", () => { state.slowDismissed = state.modelId; hideSlow(); });

els.siteSel.addEventListener("change", () => loadSite(els.siteSel.value));
els.btnSiteNew.addEventListener("click", async () => {
  const r = await siteDialog({ title: "新增場地" });
  if (!r?.name) return;
  const s = newSite(r.name, r.scene);
  sites.list.push(s);
  loadSite(s.id);
});
els.btnSiteRename.addEventListener("click", async () => {
  const r = await siteDialog({ title: "場地改名", name: site.name, showScene: false });
  if (!r?.name) return;
  site.name = r.name;
  saveSite();
  renderSites();
});
els.btnSiteDelete.addEventListener("click", async () => {
  if (sites.list.length < 2) return;
  if (!confirm(`刪除場地「${site.name}」？它的設定、偵測範圍和事件紀錄都會刪除。`)) return;
  const gone = site;
  sites.list = sites.list.filter(s => s !== gone);
  loadSite(sites.list[0].id);
  store.clearSite(gone.id).catch(e => console.error(e)); // 紀錄在背景刪除
});
els.sceneSeg.addEventListener("click", e => {
  const b = e.target.closest("button[data-scene]");
  if (b) applyScene(b.dataset.scene);
});
els.btnCheck.addEventListener("click", runSiteCheck);
els.checkBox.addEventListener("click", e => {
  const b = e.target.closest("button[data-use]");
  if (b) { switchModel(b.dataset.use); els.checkBox.hidden = true; }
});

els.btnZoneEdit.addEventListener("click", () => setZoneEditing(!zoneEditor.editing));
els.btnAddInclude.addEventListener("click", () => zoneEditor.add("include"));
els.btnAddExclude.addEventListener("click", () => zoneEditor.add("exclude"));
els.btnDrawDone.addEventListener("click", () => zoneEditor.finish());
els.btnDrawCancel.addEventListener("click", () => zoneEditor.cancel());

els.btnMiss.addEventListener("click", async () => {
  const note = prompt("記錄一次漏報（有跌倒但沒有警報）。可以簡單描述情況，或直接按確定：", "");
  if (note === null) return;
  await store.put({ siteId: site.id, type: "miss", start: Date.now(), note: note.trim() });
  loadEvents();
});
els.btnCsv.addEventListener("click", async () => {
  const records = await store.list(site.id);
  const day = new Date().toISOString().slice(0, 10);
  // 檔名只用英數字：部分瀏覽器遇到中文檔名會變成沒有副檔名的「download」
  download(`fall-events-${day}.csv`, toCsv(records, site.name));
});
els.btnEvalCsv.addEventListener("click", () => {
  const day = new Date().toISOString().slice(0, 10);
  download(`fall-video-eval-${day}.csv`, videoEvalCsv(state.veRows));
});
els.btnEvalClear.addEventListener("click", () => {
  if (!confirm(`清除 ${state.veRows.length} 筆影片評估結果？`)) return;
  state.veRows = [];
  saveJSON("videoeval", state.veRows);
  renderEval();
});
els.btnClearEv.addEventListener("click", async () => {
  if (!confirm(`清除「${site.name}」的所有事件紀錄與監控時間？`)) return;
  await store.clearSite(site.id);
  site.stats.monitorMs = 0;
  state.transient = [];
  saveSite();
  loadEvents();
});

document.addEventListener("visibilitychange", () => {
  if (!document.hidden && state.running && els.video.srcObject) requestWakeLock();
  if (document.hidden) saveSite();
});
window.addEventListener("pagehide", () => saveSite());

els.btnSound.setAttribute("aria-pressed", state.sound);
sound.setMuted(!state.sound);
buildModelSelect();
buildPresets();
renderSites();
renderZones();
rebuildSettingsUi();
buildDemoList();
renderEval();
els.btnDemoEmpty.addEventListener("click", () => startDemo(SCENARIOS[0].id));
setModelInfo();
loadEvents();
store.persistent.then(ok => { if (!ok) els.storeNote.textContent = "這個瀏覽器不能長期保存，關掉網頁後紀錄會消失"; });
ensureModel().catch(showError); // 背景預先下載模型

if ("serviceWorker" in navigator && location.protocol === "https:") {
  navigator.serviceWorker.register("/sw.js").catch(() => {});
}
