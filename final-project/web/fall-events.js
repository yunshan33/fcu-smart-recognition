// 事件紀錄：存每次警報的經過、截圖與前後影片片段（IndexedDB），可回放、標記真跌倒／誤報，並統計誤報與漏報。
// IndexedDB 不能用時（例如部分私密模式）改存在記憶體，關掉網頁就會消失。

// ---------- 儲存 ----------
const DB_NAME = "pd-fall", STORE = "events";

function openDb() {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open(DB_NAME, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE, { keyPath: "id", autoIncrement: true }).createIndex("site", "siteId");
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

export function createEventStore() {
  let dbP = null;
  const mem = new Map();
  let memId = 1;
  const db = () => {
    dbP ??= (window.indexedDB ? openDb() : Promise.reject(new Error("no idb"))).catch(() => null);
    return dbP;
  };
  const req = (d, mode, fn) => new Promise((resolve, reject) => {
    const tx = d.transaction(STORE, mode);
    const r = fn(tx.objectStore(STORE));
    tx.oncomplete = () => resolve(r?.result);
    tx.onerror = () => reject(tx.error);
  });
  return {
    async put(rec) {
      const d = await db();
      if (!d) { rec.id ??= memId++; mem.set(rec.id, rec); return rec.id; }
      return req(d, "readwrite", s => s.put(rec));
    },
    async get(id) {
      const d = await db();
      return d ? req(d, "readonly", s => s.get(id)) : mem.get(id);
    },
    async list(siteId) {
      const d = await db();
      const all = d ? await req(d, "readonly", s => s.index("site").getAll(siteId)) : [...mem.values()].filter(r => r.siteId === siteId);
      return all.sort((a, b) => b.start - a.start);
    },
    async remove(id) {
      const d = await db();
      if (!d) { mem.delete(id); return; }
      await req(d, "readwrite", s => s.delete(id));
    },
    // 一次交易刪掉某個場地的所有紀錄（只讀鍵，不載入影片內容，比較快）
    async clearSite(siteId) {
      const d = await db();
      if (!d) { for (const [id, r] of mem) if (r.siteId === siteId) mem.delete(id); return; }
      await new Promise((resolve, reject) => {
        const tx = d.transaction(STORE, "readwrite");
        const st = tx.objectStore(STORE);
        const cur = st.index("site").openKeyCursor(IDBKeyRange.only(siteId));
        cur.onsuccess = () => { const c = cur.result; if (c) { st.delete(c.primaryKey); c.continue(); } };
        tx.oncomplete = resolve;
        tx.onerror = () => reject(tx.error);
      });
    },
    // 只保留最近 30 段影片，避免佔太多空間
    async trimClips(siteId, keep = 30) {
      const list = (await this.list(siteId)).filter(r => r.clip?.length);
      for (const r of list.slice(keep)) { r.clip = null; await this.put(r); }
    },
    get persistent() { return db().then(d => !!d); },
  };
}

// 把畫布壓成 JPEG。不用 toBlob：瀏覽器會等網頁閒下來才壓縮，偵測時網頁一直在忙，會拖很久。
export function canvasToJpeg(c, quality = 0.6) {
  const url = c.toDataURL("image/jpeg", quality);
  const bin = atob(url.slice(url.indexOf(",") + 1));
  const arr = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
  return new Blob([arr], { type: "image/jpeg" });
}

// ---------- 錄影：一直保留最近幾秒的畫面，警報時存下前後片段 ----------
// 平常只把縮小的畫面存成 ImageBitmap（很快），收齊一段片段後才壓成 JPEG 存檔。
export function createRecorder({ fps = 5, width = 320, preMs = 5000, postMs = 8000 } = {}) {
  const cv = document.createElement("canvas");
  const g = cv.getContext("2d");
  let ring = [], clips = [], last = -Infinity;

  async function encode(frames) {
    const out = [];
    const c = document.createElement("canvas"), cg = c.getContext("2d");
    for (const [i, f] of frames.entries()) {
      c.width = f.bmp.width; c.height = f.bmp.height;
      cg.drawImage(f.bmp, 0, 0);
      out.push({ t: f.t, blob: canvasToJpeg(c) });
      if (i % 5 === 4) await new Promise(r => setTimeout(r, 0)); // 分批做，不卡住畫面
    }
    return out;
  }
  function finish(c) { encode(c.frames).then(frames => c.resolve({ t0: c.t0, frames })); }

  return {
    // draw(ctx, w, h)：把目前畫面（影像＋骨架）畫進縮小的畫布
    capture(now, aspect, draw) {
      if (now - last < 1000 / fps) return;
      last = now;
      cv.width = width; cv.height = Math.round(width / aspect);
      draw(g, cv.width, cv.height);
      createImageBitmap(cv).then(bmp => {
        const f = { t: now, bmp };
        ring.push(f);
        ring = ring.filter(x => now - x.t <= preMs);
        for (const c of clips) if (now <= c.endAt) c.frames.push(f);
        clips.filter(c => now > c.endAt).forEach(finish);
        clips = clips.filter(c => now <= c.endAt);
      }).catch(() => {});
    },
    // 回傳 Promise：警報後 postMs 收齊片段（停止監看時提早結束）
    startClip(now) {
      return new Promise(resolve => clips.push({ t0: now, endAt: now + postMs, frames: ring.slice(), resolve }));
    },
    flush() { clips.forEach(finish); clips = []; },
    reset() { this.flush(); ring = []; last = -Infinity; },
  };
}

// ---------- 介面 ----------
const fmtTime = ms => new Date(ms).toLocaleTimeString("zh-TW", { hour12: false });
const fmtDate = ms => new Date(ms).toLocaleString("zh-TW", { hour12: false });
const fmtDur = ms => {
  const s = Math.round(ms / 1000);
  return s < 60 ? `${s} 秒` : `${Math.floor(s / 60)} 分 ${s % 60} 秒`;
};
export const fmtHours = ms => {
  const m = Math.floor(ms / 60000);
  return `${Math.floor(m / 60)} 小時 ${m % 60} 分`;
};
const STAGE_TEXT = { soft: "小聲提醒", loud: "大聲警報" };

export function describe(r) {
  if (r.type === "miss") return { title: "漏報（手動記錄）", detail: r.note || "有跌倒但沒有發出警報" };
  const parts = [r.stage === "loud" ? (r.direct ? "頭部先著地・直接大聲警報" : "大聲警報") : "小聲提醒"];
  parts.push(r.resolvedBy ? `${r.resolvedBy}解除` : "進行中");
  if (r.end) parts.push(`持續 ${fmtDur(r.end - r.start)}`);
  if (r.rules?.length) parts.push(r.rules.join("、"));
  if (r.zone) parts.push(r.zone);
  parts.push(r.model);
  return { title: `#${r.trackId} 跌倒警報`, detail: parts.join("・") };
}

export function computeStats(records, monitorMs) {
  const alarms = records.filter(r => r.type === "alarm");
  const t = alarms.filter(r => r.label === "true").length;
  const f = alarms.filter(r => r.label === "false").length;
  const misses = records.filter(r => r.type === "miss").length;
  const hours = monitorMs / 3600000;
  return {
    alarms: alarms.length, loud: alarms.filter(r => r.stage === "loud").length,
    trueFalls: t, falseAlarms: f, unlabeled: alarms.length - t - f, misses, monitorMs,
    falsePerHour: hours >= 0.01 ? f / hours : null,
    recall: t + misses ? t / (t + misses) : null,
  };
}

export function toCsv(records, siteName = "") {
  const head = ["場地", "編號", "類型", "開始", "結束", "持續秒數", "最高階段", "頭部先著地", "解除方式", "觸發規則", "範圍", "模型", "標記"];
  const esc = v => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const rows = records.slice().reverse().map((r, i) => [
    siteName, i + 1, r.type === "miss" ? "漏報" : "警報", fmtDate(r.start), r.end ? fmtDate(r.end) : "",
    r.end ? ((r.end - r.start) / 1000).toFixed(1) : "", STAGE_TEXT[r.stage] ?? "", r.direct ? "是" : "",
    r.resolvedBy ?? "", (r.rules ?? []).join("、"), r.zone ?? "", r.model ?? "",
    r.type === "miss" ? "漏報" : r.label === "true" ? "真跌倒" : r.label === "false" ? "誤報" : "未標記",
  ]);
  return "﻿" + [head, ...rows].map(r => r.map(esc).join(",")).join("\r\n");
}

// 回放視窗
export function createReplay(dlg, { onLabel }) {
  const img = dlg.querySelector("img"), seek = dlg.querySelector("input[type=range]");
  const time = dlg.querySelector(".rp-time"), play = dlg.querySelector(".rp-play"), title = dlg.querySelector(".rp-title");
  const labelBtns = [...dlg.querySelectorAll("[data-label]")];
  let urls = [], frames = [], i = 0, timer = null, rec = null;
  const show = k => {
    i = Math.max(0, Math.min(frames.length - 1, k));
    if (!urls[i]) return;
    img.src = urls[i];
    seek.value = i;
    const rel = (frames[i].t - rec.clipT0) / 1000;
    time.textContent = `${rel >= 0 ? "+" : "−"}${Math.abs(rel).toFixed(1)} 秒`;
    time.classList.toggle("after", rel >= 0);
  };
  const stopPlay = () => { clearInterval(timer); timer = null; play.textContent = "播放"; };
  const startPlay = () => {
    if (i >= frames.length - 1) show(0);
    play.textContent = "暫停";
    timer = setInterval(() => { if (i >= frames.length - 1) stopPlay(); else show(i + 1); }, 1000 / (rec.clipFps || 5));
  };
  const markLabel = () => labelBtns.forEach(b => b.setAttribute("aria-pressed", b.dataset.label === rec.label));
  play.addEventListener("click", () => (timer ? stopPlay() : startPlay()));
  seek.addEventListener("input", () => { stopPlay(); show(Number(seek.value)); });
  labelBtns.forEach(b => b.addEventListener("click", async () => {
    rec.label = rec.label === b.dataset.label ? null : b.dataset.label;
    markLabel();
    await onLabel(rec);
  }));
  dlg.addEventListener("close", () => { stopPlay(); urls.forEach(u => URL.revokeObjectURL(u)); urls = []; img.removeAttribute("src"); });
  dlg.querySelector(".rp-close").addEventListener("click", () => dlg.close());
  return {
    open(r) {
      rec = r;
      frames = r.clip ?? [];
      urls = frames.map(f => URL.createObjectURL(f.blob));
      seek.max = Math.max(0, frames.length - 1);
      title.textContent = `${describe(r).title}・${fmtDate(r.start)}`;
      markLabel();
      // 從警報前 2 秒開始播
      const k = frames.findIndex(f => f.t >= r.clipT0 - 2000);
      show(k < 0 ? 0 : k);
      dlg.showModal();
      startPlay();
    },
  };
}

// 事件清單
export function renderEventList(ol, records, { onReplay, onLabel, onDelete, transient = [] }) {
  const items = records.map(r => {
    const li = document.createElement("li");
    li.dataset.id = r.id;
    if (r.thumbUrl) { const im = new Image(); im.src = r.thumbUrl; im.alt = ""; li.append(im); }
    const body = document.createElement("div");
    const head = document.createElement("div");
    const { title, detail } = describe(r);
    const s = document.createElement("strong"); s.textContent = title;
    const t = document.createElement("time"); t.textContent = fmtTime(r.start); t.title = fmtDate(r.start);
    head.append(s, t);
    const d = document.createElement("div"); d.className = "sub"; d.textContent = detail;
    const acts = document.createElement("div"); acts.className = "ev-actions";
    if (r.type === "alarm") {
      if (r.clip?.length) {
        const rp = document.createElement("button"); rp.type = "button"; rp.textContent = "回放"; rp.className = "small";
        rp.addEventListener("click", () => onReplay(r));
        acts.append(rp);
      }
      for (const [v, text] of [["true", "真跌倒"], ["false", "誤報"]]) {
        const b = document.createElement("button");
        b.type = "button"; b.className = "small label-" + v; b.textContent = text;
        b.setAttribute("aria-pressed", r.label === v);
        b.addEventListener("click", () => { r.label = r.label === v ? null : v; onLabel(r); });
        acts.append(b);
      }
    }
    const del = document.createElement("button");
    del.type = "button"; del.className = "small ghost"; del.textContent = "刪除"; del.title = "刪除這筆紀錄";
    del.addEventListener("click", () => onDelete(r));
    acts.append(del);
    body.append(head, d, acts);
    li.append(body);
    return li;
  });
  const temp = transient.map(x => {
    const li = document.createElement("li");
    li.className = "transient";
    if (x.img) { const im = new Image(); im.src = x.img; im.alt = ""; li.append(im); }
    const body = document.createElement("div");
    const head = document.createElement("div");
    const s = document.createElement("strong"); s.textContent = x.title;
    const t = document.createElement("time"); t.textContent = fmtTime(x.at);
    head.append(s, t);
    const d = document.createElement("div"); d.className = "sub"; d.textContent = x.detail;
    body.append(head, d);
    li.append(body);
    return li;
  });
  ol.replaceChildren(...temp, ...items);
}

export function renderStats(el, st) {
  const kv = {
    "監控時間": fmtHours(st.monitorMs),
    "警報次數": `${st.alarms} 次（大聲 ${st.loud}）`,
    "標記結果": `真跌倒 ${st.trueFalls}・誤報 ${st.falseAlarms}・未標記 ${st.unlabeled}`,
    "漏報（手動記錄）": `${st.misses} 次`,
    "每小時誤報": st.falsePerHour == null ? "—" : `${st.falsePerHour.toFixed(2)} 次`,
    "偵測率": st.recall == null ? "—" : `${Math.round(st.recall * 100)}%（真跌倒 ÷（真跌倒＋漏報））`,
  };
  el.replaceChildren(...Object.entries(kv).flatMap(([k, v]) => {
    const a = document.createElement("span"), b = document.createElement("span");
    a.textContent = k; b.textContent = v;
    return [a, b];
  }));
}
