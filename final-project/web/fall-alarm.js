// 跌倒警報狀態機與多人追蹤（純邏輯，不依賴 DOM，可在 Node 測試）
//
// 每個人的階段：
//   normal  正常
//   suspect 疑似跌倒（規則成立中，持續 holdMs 才確認）
//   soft    小聲提醒（確認跌倒後的前 softMs；可舉手取消）
//   loud    大聲警報（站起來、有人協助或按「已處理」才解除）
//   ok      已解除（例如舉手表示沒事但還躺著）；要等規則不再成立才回到 normal，避免同一次跌倒重複警報
//
// 頭部先著地：確認跌倒時若剛偵測到頭部先著地，跳過小聲提醒直接大聲警報。
// 立即判定（cfg.instant，評估影片用）：不等持續時間，規則一成立（且沒被坐蹲過濾）就直接判定跌倒。
import { KP } from "./pose-models.js";
import { isSuspect } from "./fall-rules.js";

export const STAGES = ["ignored", "normal", "ok", "suspect", "soft", "loud"]; // 由輕到重
export const rank = stage => STAGES.indexOf(stage);
export const isActive = stage => stage === "soft" || stage === "loud";

const HEAD = [KP.nose, KP.lEye, KP.rEye, KP.lEar, KP.rEar];
const GAP_MS = 400;          // 條件短暫中斷（偵測閃爍）多久內不算中斷
const LOST_SOFT_MS = 10000;  // 小聲提醒階段的人消失多久就當作離開畫面
const TRACK_GAP_MS = 1500;   // 一般追蹤的保留時間
const MIN_FPS_HEAD = 14;     // 判斷「頭部先著地」需要的最低每秒張數

// 持續條件計時：cond 成立就累計，短暫中斷不歸零
function holdTimer() {
  let since = null, last = -Infinity;
  return {
    feed(cond, now) {
      if (cond) { since ??= now; last = now; }
      else if (since !== null && now - last > GAP_MS) since = null;
      return since === null ? 0 : last - since;
    },
    reset() { since = null; last = -Infinity; },
  };
}

const avgY = (kps, ids, minScore, h) => {
  const v = ids.filter(i => kps[i].score >= minScore);
  return v.length ? v.reduce((s, i) => s + kps[i].y, 0) / v.length * h : undefined;
};

// 單人狀態機
// update(person, now, cfg, env)：person = { kps, res, h(影像高度), minScore }；env = { inZone, helperNear }
export function createPersonState() {
  let stage = "normal";
  let since = null, lastSuspect = -Infinity;      // 疑似跌倒的起點與最後一次成立
  let lastDropAt = -Infinity, prev = null, speed = 0;
  let confirmAt = 0, softUntil = 0, direct = false;
  let baseWrist = null;                            // 確認跌倒時的手腕高度，舉手要從這裡往上
  const hand = holdTimer(), stand = holdTimer(), helper = holdTimer(), release = holdTimer(), eff = holdTimer();
  let effMs = 0;
  let handMs = 0, standMs = 0, helperMs = 0;
  // 頭部先著地
  let ref = null, hist = [], peak = { v: 0, t: -Infinity }, headFirstAt = -Infinity, headUnreliable = false;

  function resolve(by, now) {
    stage = "ok";
    since = null;
    hand.reset(); stand.reset(); helper.reset(); release.reset(); eff.reset();
    handMs = standMs = helperMs = 0;
    return { type: "resolved", by, at: now };
  }

  function escalate(now) {
    if (stage === "soft" && now >= softUntil) { stage = "loud"; return { type: "escalated", at: now }; }
    return null;
  }

  function trackHead(kps, res, H, now, cfg, minScore) {
    const headY = avgY(kps, HEAD, minScore, H);
    const hipY = avgY(kps, [KP.lHip, KP.rHip], minScore, H);
    const ankles = [KP.lAnk, KP.rAnk].filter(i => kps[i].score >= minScore);
    const ankY = ankles.length ? Math.max(...ankles.map(i => kps[i].y)) * H : undefined;
    const height = res.torso ? res.torso.len * 3 : 0;
    // 站著時記下頭、髖、腳踝（地面線）的位置
    if (res.tilt !== undefined && res.tilt >= cfg.uprightDeg && !res.suspect &&
      headY !== undefined && hipY !== undefined && ankY !== undefined && height > 0) {
      ref = { t: now, headY, hipY, groundY: ankY, height };
    }
    if (headY !== undefined) hist.push({ t: now, headY });
    hist = hist.filter(s => now - s.t <= 1000);
    if (!cfg.headFirst || !ref || now - ref.t > 3000 || headY === undefined || hist.length < 3) return;
    // 每秒張數太低時看不出先後順序，不判斷
    const fps = (hist.length - 1) / ((hist.at(-1).t - hist[0].t) / 1000 || 1);
    headUnreliable = fps < MIN_FPS_HEAD;
    if (headUnreliable) return;
    const old = hist.findLast(s => now - s.t >= 150) ?? hist[0]; // 約 0.15 秒前的位置
    const v = (headY - old.headY) / ref.height / Math.max(0.05, (now - old.t) / 1000);
    if (v > peak.v || now - peak.t > 600) peak = { v, t: now };
    const headProg = (headY - ref.headY) / (ref.groundY - ref.headY || 1);
    const hipProg = hipY === undefined ? 0 : (hipY - ref.hipY) / (ref.groundY - ref.hipY || 1);
    if (headProg >= 0.8 && hipProg < 0.6 && peak.v >= cfg.headSpeed) headFirstAt = now;
  }

  return {
    get stage() { return stage; },
    // 沒偵測到這個人的幀也要呼叫，讓小聲提醒照時間升級
    tick(now) {
      const e = escalate(now);
      return e ? [e] : [];
    },
    resolve(by, now) {
      if (!isActive(stage)) return [];
      return [resolve(by, now)];
    },
    update(person, now, cfg, env = {}) {
      const { kps, h: H, minScore = 0.5 } = person;
      const events = [];
      // 下降速度（身高／秒）：只用相隔 1 秒內的兩幀
      speed = 0;
      const tor = person.res.torso;
      if (tor && prev && now > prev.t && now - prev.t < 1000) {
        speed = (tor.c.y - prev.y) / (tor.len * 3 || 1) / ((now - prev.t) / 1000);
        if (speed > cfg.dropSpeed) lastDropAt = now;
      }
      if (person.res.torso) prev = { y: person.res.torso.c.y, t: now };
      // 坐、蹲過濾：剛急速倒下（3 秒內）的人不過濾，跌倒後坐在地上照樣算
      const res = { ...person.res, suspect: isSuspect(person.res, cfg, now - lastDropAt < 3000) };
      trackHead(kps, res, H, now, cfg, minScore);
      const fastDrop = now - lastDropAt < 2000;
      const headFirst = cfg.headFirst && now - headFirstAt < 3000;

      if (stage === "normal" || stage === "suspect") {
        // 計時從規則成立就開始（包含被坐蹲過濾的畫面，跌倒過程中常有一瞬間像坐著）；
        // 但要「不像坐著」的畫面持續夠久才確認，坐在椅子上的人永遠不會被確認。
        // 只有在偵測範圍內才會開始新的一次疑似跌倒；已經開始的不因滑出範圍而中斷
        const raw = person.res.suspect;
        if (raw && (since !== null || env.inZone !== false)) {
          lastSuspect = now; since ??= now;
        } else if (since !== null && now - lastSuspect >= cfg.releaseMs) {
          since = null;
        }
        effMs = eff.feed(since !== null && res.suspect, now);
        stage = since !== null && (effMs > 0 || res.suspect) ? "suspect" : "normal";
        if (stage === "suspect") {
          const hold = cfg.instant ? 0 : fastDrop || headFirst ? cfg.holdMs / 3 : cfg.holdMs;
          const held = lastSuspect - since;
          if (res.suspect && held >= hold && (cfg.instant || !cfg.lowHipOn || effMs >= hold / 2)) {
            direct = headFirst;
            stage = cfg.instant || direct ? "loud" : "soft";
            confirmAt = now; softUntil = now + cfg.softMs;
            const sy = avgY(kps, [KP.lSh, KP.rSh], minScore, H);
            baseWrist = {
              [KP.lWr]: kps[KP.lWr].score >= minScore ? kps[KP.lWr].y * H : sy,
              [KP.rWr]: kps[KP.rWr].score >= minScore ? kps[KP.rWr].y * H : sy,
            };
            events.push({ type: "confirmed", stage, direct, instant: !!cfg.instant, at: now });
          }
        }
      } else if (isActive(stage)) {
        const e = escalate(now);
        if (e) events.push(e);
        const torsoLen = res.torso?.len ?? 0;
        // 舉手：只在小聲提醒階段；任一手腕比確認跌倒時高出半個軀幹、且高過同側肩膀
        const raised = cfg.handCancel && stage === "soft" && torsoLen > 0 && baseWrist &&
          [[KP.lWr, KP.lSh], [KP.rWr, KP.rSh]].some(([w, s]) =>
            kps[w].score >= minScore && kps[s].score >= minScore &&
            baseWrist[w] - kps[w].y * H >= torsoLen * 0.5 && kps[w].y < kps[s].y);
        handMs = hand.feed(raised, now);
        // 站起來或被扶起：軀幹回到直立、規則都不成立
        const upright = res.tilt !== undefined && res.tilt >= cfg.uprightDeg && !res.suspect;
        standMs = stand.feed(upright, now);
        helperMs = helper.feed(cfg.helperCancel && !!env.helperNear, now);
        if (handMs >= cfg.handHoldMs) events.push(resolve("舉手", now));
        else if (standMs >= cfg.standHoldMs) events.push(resolve("站起來", now));
        else if (helperMs >= cfg.helperHoldMs) events.push(resolve("有人協助", now));
      } else if (stage === "ok") {
        // 規則不再成立一段時間，才重新開始監看
        if (release.feed(!res.suspect, now) >= cfg.releaseMs) { stage = "normal"; release.reset(); }
      }

      const holdNow = Math.max(1, cfg.instant ? 0 : fastDrop || headFirst ? cfg.holdMs / 3 : cfg.holdMs);
      return {
        stage, events, speed, fastDrop, headFirst: stage === "loud" ? direct : headFirst, headUnreliable,
        suspect: res.suspect, sitFiltered: person.res.suspect && !res.suspect,
        progress: stage === "suspect" ? Math.min(1, (lastSuspect - since) / holdNow) : isActive(stage) ? 1 : 0,
        softLeft: stage === "soft" ? Math.max(0, softUntil - now) : 0,
        confirmAt,
        cancel: isActive(stage) ? {
          hand: stage === "soft" && cfg.handCancel ? Math.min(1, handMs / cfg.handHoldMs) : null,
          stand: Math.min(1, standMs / cfg.standHoldMs),
          helper: cfg.helperCancel ? Math.min(1, helperMs / cfg.helperHoldMs) : null,
        } : null,
      };
    },
  };
}

// 多人監看：追蹤每個人的編號與狀態機，處理「有人協助」與離開畫面
// people：[{ kps, res, center:{x,y}(像素), height(像素), inZone }]
export function createMonitor({ matching = "global" } = {}) {
  let nextId = 1, nextIncident = 1;
  let tracks = []; // { id, x, y, height, seen, st, stage, incident }

  function trackEvents(tr, evs, now) {
    return evs.map(e => {
      if (e.type === "confirmed") tr.incident = nextIncident++;
      const out = { ...e, trackId: tr.id, incident: tr.incident };
      if (e.type === "resolved") tr.incident = null;
      return out;
    });
  }

  return {
    update(people, now, w, h, cfg, minScore = 0.5) {
      const diag = Math.hypot(w, h);
      const free = new Set(tracks);
      const newTrack = () => {
        const tr = { id: nextId++, st: createPersonState(), stage: "normal", incident: null, height: 0 };
        tracks.push(tr);
        return tr;
      };
      let assigned;
      if (matching === "global") {
        // 所有「人－軌跡」配對依距離由近到遠挑，避免先處理的人搶走別人的編號
        const pairs = [];
        people.forEach((p, i) => tracks.forEach(tr => {
          const d = Math.hypot(tr.x - p.center.x, tr.y - p.center.y);
          if (d < diag * 0.2) pairs.push([d, i, tr]);
        }));
        pairs.sort((a, b) => a[0] - b[0]);
        assigned = new Array(people.length).fill(null);
        for (const [, i, tr] of pairs) if (!assigned[i] && free.has(tr)) { assigned[i] = tr; free.delete(tr); }
        assigned = assigned.map(tr => tr ?? newTrack());
      } else {
        assigned = people.map(p => {
          let best = null, bestD = diag * 0.2;
          for (const tr of free) {
            const d = Math.hypot(tr.x - p.center.x, tr.y - p.center.y);
            if (d < bestD) { best = tr; bestD = d; }
          }
          if (best) free.delete(best);
          return best ?? newTrack();
        });
      }
      const events = [];
      // 有人協助：其他人（自己沒在警報中）走到倒地者身邊
      const helperNear = tr => people.some((p, j) => {
        const other = assigned[j];
        if (other === tr || isActive(other.stage)) return false;
        const reach = cfg.helperDist * (tr.height || diag * 0.25);
        return Math.hypot(p.center.x - tr.x, p.center.y - tr.y) <= reach;
      });
      const results = people.map((p, i) => {
        const tr = assigned[i];
        const env = { inZone: p.inZone, helperNear: isActive(tr.stage) && helperNear(tr) };
        const r = tr.st.update({ kps: p.kps, res: p.res, h, minScore }, now, cfg, env);
        events.push(...trackEvents(tr, r.events, now));
        tr.x = p.center.x; tr.y = p.center.y; tr.seen = now; tr.stage = r.stage;
        if (p.height) tr.height = p.height;
        return { id: tr.id, incident: tr.incident, ...r };
      });
      // 這一幀沒看到的人：警報照時間升級；有人走到他最後的位置也算協助
      for (const tr of free) {
        const evs = tr.st.tick(now);
        if (isActive(tr.st.stage) && cfg.helperCancel) {
          tr.helperT ??= holdTimer();
          if (tr.helperT.feed(helperNear(tr), now) >= cfg.helperHoldMs) evs.push(...tr.st.resolve("有人協助", now));
        }
        if (tr.st.stage === "soft" && now - tr.seen > LOST_SOFT_MS) evs.push(...tr.st.resolve("離開畫面", now));
        events.push(...trackEvents(tr, evs, now));
        tr.stage = tr.st.stage;
      }
      // 大聲警報中的人消失也保留，直到解除；其他人超過保留時間就移除
      tracks = tracks.filter(tr => isActive(tr.stage) || now - tr.seen <= TRACK_GAP_MS);
      return { results, events };
    },
    // 按「已處理」：解除所有警報
    resolveAll(by, now) {
      const events = [];
      for (const tr of tracks) {
        events.push(...trackEvents(tr, tr.st.resolve(by, now), now));
        tr.stage = tr.st.stage;
      }
      return events;
    },
    // 沒有新畫面時（例如分頁在背景）也讓小聲提醒照時間升級
    tick(now) {
      const events = [];
      for (const tr of tracks) { events.push(...trackEvents(tr, tr.st.tick(now), now)); tr.stage = tr.st.stage; }
      return events;
    },
    // 目前最嚴重的警報階段（包含暫時沒被偵測到的人）
    activeStage() {
      return tracks.some(t => t.stage === "loud") ? "loud" : tracks.some(t => t.stage === "soft") ? "soft" : null;
    },
    hidden(now) { return tracks.filter(t => isActive(t.stage) && t.seen < now); },
    reset() { tracks = []; nextId = 1; },
  };
}
