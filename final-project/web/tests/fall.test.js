// 自動測試：node --test tests/
// 用模擬骨架跑每個情境，檢查規則、坐蹲過濾與兩段式警報的結果符合設計。
// 模擬骨架只能驗證程式邏輯，準確度仍要用真人影片評估（見 README「測試方式」）。
import { test } from "node:test";
import assert from "node:assert/strict";
import { evaluateFall, isSuspect, DEFAULTS, presetValues } from "../fall-rules.js";
import { SCENARIOS, POSES, poseToKps } from "../fall-sim.js";
import { sceneConfig } from "../scenes.js";
import { runScenario } from "./run-scenario.js";

const evalPose = (name, cfg = DEFAULTS) => evaluateFall(poseToKps(POSES[name]), 1280, 720, cfg, "mediapipe");

test("站著不成立任何規則", () => {
  const r = evalPose("stand");
  assert.equal(r.active, 0);
  assert.equal(isSuspect(r, DEFAULTS), false);
});

test("橫躺：身體橫躺、大腿水平成立，算疑似跌倒", () => {
  const r = evalPose("lie");
  assert.ok(r.hits.r3 && r.hits.r4);
  assert.equal(isSuspect(r, DEFAULTS), true);
});

test("坐椅子、蹲下：規則成立但被坐蹲過濾", () => {
  for (const name of ["chair", "squat"]) {
    const r = evalPose(name);
    assert.ok(r.suspect, `${name} 應該有規則成立`);
    assert.ok(r.sitLike, `${name} 應該被判定為坐或蹲`);
    assert.equal(isSuspect(r, DEFAULTS), false);
    assert.equal(isSuspect(r, DEFAULTS, true), true, `${name} 剛急速倒下時不過濾`);
  }
});

test("關閉坐蹲過濾時，坐椅子會被當成疑似跌倒", () => {
  const cfg = { ...DEFAULTS, lowHipOn: false };
  assert.equal(isSuspect(evalPose("chair", cfg), cfg), true);
});

test("看不到關節時規則不成立", () => {
  const kps = poseToKps(POSES.lie).map(k => ({ ...k, score: 0.1 }));
  const r = evaluateFall(kps, 1280, 720, DEFAULTS, "mediapipe");
  assert.equal(r.active, 0);
  assert.equal(r.suspect, false);
});

test("嚴格模式至少要 2 條規則", () => {
  const cfg = { ...DEFAULTS, ...presetValues("strict") };
  const chair = evalPose("chair", cfg);
  assert.equal(chair.active, 1);
  assert.equal(chair.suspect, false);
});

for (const scene of ["home", "site"]) {
  const cfg = sceneConfig(scene);
  for (const sc of SCENARIOS) {
    if (sc.id === "helper" && !cfg.helperCancel) continue; // 工地預設不開「有人協助」
    test(`[${scene === "home" ? "居家" : "工地"}] ${sc.label}`, () => {
      const { events, stages } = runScenario(sc, cfg);
      const confirmed = events.filter(e => e.type === "confirmed");
      if (!sc.expect.confirmed) {
        assert.equal(confirmed.length, 0, `不該警報，卻在 ${confirmed[0]?.t.toFixed(2)} 秒確認跌倒`);
        return;
      }
      assert.equal(confirmed.length, 1, "應該剛好確認一次跌倒");
      // 倒地（約第 2.7 秒）後 2 秒內要確認
      assert.ok(confirmed[0].t < 4.7, `確認太慢：${confirmed[0].t.toFixed(2)} 秒`);
      const resolved = events.find(e => e.type === "resolved");
      assert.equal(resolved?.by ?? null, sc.expect.resolvedBy);
      if (sc.expect.stage === "loud") {
        const esc = events.find(e => e.type === "escalated");
        assert.ok(esc, "應該轉成大聲警報");
        const wait = esc.t - confirmed[0].t;
        assert.ok(Math.abs(wait - cfg.softMs / 1000) < 0.1, `小聲提醒 ${wait.toFixed(2)} 秒，應為 ${cfg.softMs / 1000} 秒`);
      } else {
        assert.equal(events.some(e => e.type === "escalated"), false, "解除前不該轉大聲");
      }
      assert.equal(stages[0], sc.expect.stage);
    });
  }
}

test("每秒只有 5 張時仍能確認跌倒", () => {
  const { events } = runScenario(SCENARIOS[0], sceneConfig("home"), { fps: 5 });
  assert.ok(events.some(e => e.type === "confirmed"));
});
