// 批次評估：標註判斷、單支影片評估器（和首頁影片評估同一套判斷）、CSV 與統計
import { test } from "node:test";
import assert from "node:assert/strict";
import { SCENARIOS, scenarioFrame, seeded } from "../fall-sim.js";
import { evalSteps } from "../fall-video.js";
import { labelFromPath, evalConfig, createVideoEval, batchCsv, modelStats, CSV_COLS, rowKey } from "../batch-core.js";

test("從路徑判斷標註", () => {
  const cases = {
    "eval_set/fall/Subject1__walk_normal.mp4": "fall", // 抽樣腳本的資料夾優先於檔名
    "eval_set/adl/Falls__S1__stand_up_after_fall.mp4": "adl",
    "data/Falls/S01/front_01.mp4": "fall",
    "data/ADL/S01/walking.mp4": "adl",
    "data/Non_Fall/S01/clip.mp4": "adl",
    "data/x/nonfall_03.avi": "adl",
    "data/x/fall_left_03.avi": "fall",
    "data/x/Fall12.mp4": "fall",
    "data/跌倒/1.mp4": "fall",
    "data/一般動作/1.mp4": "adl",
    "data/S01/clip_03.mp4": "",
    "data/football/clip.mp4": "",
  };
  for (const [p, want] of Object.entries(cases)) assert.equal(labelFromPath(p), want, p);
});

function runVideo(id, scene, { fps = 15, duration } = {}) {
  const sc = SCENARIOS.find(s => s.id === id);
  const cfg = evalConfig(scene), W = 1280, H = 720, rand = seeded(7);
  const ve = createVideoEval(cfg, "mediapipe");
  for (const t of evalSteps(duration ?? sc.duration, fps)) {
    ve.step(scenarioFrame(sc, t, { W, H, rand }), W, H, t, 1000 + t * 1000);
    if (ve.result().detected) break;
  }
  return ve.result();
}

for (const scene of ["home", "site"]) {
  test(`${scene}：跌倒影片判定跌倒，記下時間與規則`, () => {
    const r = runVideo("fall", scene);
    assert.equal(r.detected, true);
    assert.ok(r.firstAt > 1.9 && r.firstAt <= 2.8, `判定時間 ${r.firstAt}`);
    assert.ok(r.rules.length >= 1);
    assert.ok(r.rules.every(x => /^r[1-5]$/.test(x)));
    assert.ok(r.frames < evalSteps(6, 15).length, "偵測到就停止");
  });
  test(`${scene}：剛倒地就結束的短影片也抓得到`, () => {
    assert.equal(runVideo("fall", scene, { duration: 2.7 }).detected, true);
  });
  test(`${scene}：坐椅子、蹲下不算跌倒`, () => {
    for (const id of ["chair", "squat"]) assert.equal(runVideo(id, scene).detected, false, id);
  });
}

test("每支影片的狀態各自獨立", () => {
  const cfg = evalConfig("home");
  const a = createVideoEval(cfg, "mediapipe"), b = createVideoEval(cfg, "mediapipe");
  const sc = SCENARIOS.find(s => s.id === "fall"), rand = seeded(1);
  for (const t of evalSteps(sc.duration, 15)) a.step(scenarioFrame(sc, t, { rand }), 1280, 720, t, 1000 + t * 1000);
  assert.equal(a.result().detected, true);
  assert.equal(b.result().detected, false);
  assert.equal(b.result().frames, 0);
});

test("CSV：英文欄位、一列一支影片一個模型、逗號與引號有跳脫", () => {
  const rows = [
    { file: "a,b.mp4", path: 'x/fall/a,b.mp4', label: "fall", modelId: "mp-lite", model: "MediaPipe Lite", backend: "GPU", detected: true,
      firstAt: 2.4667, rules: ["r1", "r3"], hits: 1, fastDrop: true, headFirst: false, people: 1, duration: 3.2, frames: 38, msPerFrame: 12.34, fps: 15, scene: "居家", at: 0 },
    { file: 'q"1.mp4', path: 'x/adl/q"1.mp4', label: "adl", modelId: "rtmo-s", model: "RTMO-s", backend: "WebGPU", detected: false,
      firstAt: null, rules: [], hits: 0, duration: 5, frames: 75, msPerFrame: 40, fps: 15, scene: "居家" },
    { file: "bad.avi", path: "x/adl/bad.avi", label: "adl", modelId: "rtmo-s", model: "RTMO-s", error: "瀏覽器無法播放這支影片" },
  ];
  const csv = batchCsv(rows);
  assert.ok(csv.startsWith("﻿"));
  const lines = csv.slice(1).trim().split("\r\n");
  assert.equal(lines.length, 4);
  assert.equal(lines[0], CSV_COLS.join(","));
  assert.ok(lines[1].startsWith('"a,b.mp4","x/fall/a,b.mp4",fall,mp-lite,MediaPipe Lite,GPU,1,2.467,r1:肩膀低於腳踝 | r3:身體橫躺,1,1,0,1,3.200,38,12.3,15,居家,,'));
  assert.ok(lines[2].startsWith('"q""1.mp4","x/adl/q""1.mp4",adl,rtmo-s,RTMO-s,WebGPU,0,,'));
  assert.match(lines[3], /,adl,rtmo-s,RTMO-s,,,,/, "錯誤的列 detected 留白");
  assert.match(lines[3], /瀏覽器無法播放這支影片/);
});

test("模型統計：偵測率、誤報率、平均判定時間，錯誤與沒標註的不算進比例", () => {
  const mk = (label, detected, firstAt = null, extra = {}) => ({ modelId: "m", model: "M", label, detected, firstAt, msPerFrame: 10, ...extra });
  const [s] = modelStats([
    mk("fall", true, 2), mk("fall", true, 3), mk("fall", false), mk("fall", false),
    mk("adl", true), mk("adl", false), mk("adl", false), mk("adl", false),
    mk("", true), mk("fall", false, null, { error: "x" }),
  ]);
  assert.equal(s.n, 10);
  assert.equal(s.err, 1);
  assert.equal(s.unlabeled, 1);
  assert.equal(s.recall, 0.5);
  assert.equal(s.far, 0.25);
  assert.equal(s.meanT, 2.5);
  assert.equal(s.ms, 10);
});

test("續跑用的鍵：同一支影片不同模型不衝突", () => {
  assert.notEqual(rowKey("a/b.mp4", "mp-lite"), rowKey("a/b.mp4", "mp-full"));
  assert.notEqual(rowKey("a/b.mp4", "mp-lite"), rowKey("a/c.mp4", "mp-lite"));
});
