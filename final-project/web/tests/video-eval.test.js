// 影片評估（立即判定）：規則一成立就判定跌倒，短影片也來得及；坐椅子、蹲下照樣不算
import { test } from "node:test";
import assert from "node:assert/strict";
import { SCENARIOS } from "../fall-sim.js";
import { sceneConfig } from "../scenes.js";
import { evalSteps, evalSummary, videoEvalCsv } from "../fall-video.js";
import { runScenario } from "./run-scenario.js";

const sc = id => SCENARIOS.find(s => s.id === id);
const firstConfirm = r => r.events.find(e => e.type === "confirmed");

for (const scene of ["home", "site"]) {
  const cfg = sceneConfig(scene);
  const instant = { ...cfg, instant: true };

  test(`${scene}：立即判定比兩段式警報早，且直接是跌倒（不經小聲提醒）`, () => {
    const a = firstConfirm(runScenario(sc("fall"), instant));
    const b = firstConfirm(runScenario(sc("fall"), cfg));
    assert.ok(a, "立即判定應該要判定跌倒");
    assert.equal(a.stage, "loud");
    assert.equal(a.instant, true);
    assert.ok(a.t < b.t, `立即判定 ${a.t} 秒應早於兩段式 ${b.t} 秒`);
    assert.ok(a.t <= 2.8, `倒地（2.0–2.7 秒）後應馬上判定，實際 ${a.t} 秒`);
  });

  test(`${scene}：影片在剛倒地（2.7 秒）就結束，立即判定抓得到、兩段式抓不到`, () => {
    const cut = { duration: 2.7 };
    assert.ok(firstConfirm(runScenario(sc("fall"), instant, cut)), "立即判定應該抓到");
    assert.equal(firstConfirm(runScenario(sc("fall"), cfg, cut)), undefined, "兩段式來不及確認（說明為什麼需要立即判定）");
  });

  test(`${scene}：立即判定下，坐椅子、蹲下仍然不算跌倒`, () => {
    for (const id of ["chair", "squat"]) {
      assert.equal(firstConfirm(runScenario(sc(id), instant)), undefined, `${id} 不應判定跌倒`);
    }
  });

  test(`${scene}：立即判定在每秒 15 格（影片評估的速度）也抓得到`, () => {
    assert.ok(firstConfirm(runScenario(sc("fall"), instant, { fps: 15 })));
  });
}

test("逐格分析的時間點：從 0 開始、每秒 15 格、最後一格貼近結尾", () => {
  const s = evalSteps(2);
  assert.equal(s[0], 0);
  assert.ok(Math.abs(s[1] - 1 / 15) < 1e-3);
  assert.ok(s.at(-1) > 1.95 && s.at(-1) < 2);
  assert.equal(s.length, 31);
  assert.deepEqual(evalSteps(0), []);
  assert.deepEqual(evalSteps(NaN), []);
  assert.ok(evalSteps(0.05).length >= 1);
});

test("評估結果統計與 CSV", () => {
  const rows = [
    { name: "adl-01.mp4", duration: 3.2, detected: false, hits: 0, rules: [], frames: 48, model: "MoveNet", scene: "居家", at: 0 },
    { name: "fall-01.mp4", duration: 1.5, detected: true, firstAt: 0.8, hits: 1, rules: ["身體橫躺"], fastDrop: true, frames: 23, model: "MoveNet", scene: "居家", at: 0 },
  ];
  assert.deepEqual(evalSummary(rows), { total: 2, detected: 1, missed: 1 });
  const csv = videoEvalCsv(rows);
  const lines = csv.replace(/^﻿/, "").split("\r\n");
  assert.equal(lines.length, 3);
  assert.match(lines[1], /"fall-01\.mp4","1\.50","偵測到跌倒","0\.80","1","身體橫躺","是"/); // 最舊的排第一
  assert.match(lines[2], /"adl-01\.mp4","3\.20","沒有偵測到",""/);
});
