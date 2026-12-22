import { createPoseSmoother } from "./pose-smooth.js";

// 人體姿勢模型的統一介面
// 不論用哪個模型，輸出都轉成 COCO 17 點（和 YOLOv8-pose 相同的點位與順序），
// 座標為 0–1 的正規化值，score 為 0–1 的可信度，判斷規則因此可以共用。

const MP_BASE = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14";
const MP_MODEL = v => `https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_${v}/float16/1/pose_landmarker_${v}.task`;
const TF_URL = "https://cdn.jsdelivr.net/npm/@tensorflow/tfjs@4.22.0/dist/tf.min.js";
const PD_URL = "https://cdn.jsdelivr.net/npm/@tensorflow-models/pose-detection@2.1.3/dist/pose-detection.min.js";
const ORT_BASE = "https://cdn.jsdelivr.net/npm/onnxruntime-web@1.22.0/dist/";

export const POSE_MODELS = [
  { id: "mp-lite", kind: "mediapipe", variant: "lite", name: "MediaPipe Lite", maxPeople: 4, size: "5.8 MB", note: "最快，適合手機" },
  { id: "mp-full", kind: "mediapipe", variant: "full", name: "MediaPipe Full", maxPeople: 4, size: "9.4 MB", note: "速度與準確度平衡" },
  { id: "mp-heavy", kind: "mediapipe", variant: "heavy", name: "MediaPipe Heavy", maxPeople: 4, size: "30.7 MB", note: "MediaPipe 中最準，較慢，建議用電腦" },
  { id: "movenet-multi", kind: "movenet", variant: "multipose", name: "MoveNet MultiPose", maxPeople: 6, size: "9.7 MB", note: "輕量多人模型，最多 6 人（居家預設）", url: "/models/movenet/movenet-multipose.json" },
  { id: "movenet-thunder", kind: "movenet", variant: "thunder", name: "MoveNet Thunder", maxPeople: 1, size: "12.6 MB", note: "只偵測 1 人，MoveNet 中最準", url: "/models/movenet/movenet-thunder.json" },
  // YOLOv8-pose（Ultralytics 官方權重轉成 ONNX，AGPL-3.0 授權）
  { id: "yolov8n-pose", kind: "yolo", name: "YOLOv8n-pose", maxPeople: 10, size: "13.5 MB", note: "YOLOv8 最小的多人模型（AGPL-3.0）", url: "/models/yolov8/yolov8n-pose.onnx", input: 640 },
  { id: "yolov8s-pose", kind: "yolo", name: "YOLOv8s-pose", maxPeople: 10, size: "46.8 MB", note: "精度較高的 YOLOv8 多人模型（AGPL-3.0）", url: "/models/yolov8/yolov8s-pose.onnx", input: 640 },
  // RTMO-s（OpenMMLab，Apache 2.0）
  { id: "rtmo-s", kind: "rtmo", name: "RTMO-s", maxPeople: 10, size: "39.6 MB", note: "多人模型，速度與精度平衡（工地預設）", url: "/models/rtmo/rtmo-s.onnx", input: 640 },
  { id: "rtmo-m", kind: "rtmo", name: "RTMO-m", maxPeople: 10, size: "89.3 MB", note: "RTMO 較大版，較準但較慢，建議用電腦", url: "/models/rtmo/rtmo-m.onnx", input: 640 },
];

// COCO 17 點
export const KP = {
  nose: 0, lEye: 1, rEye: 2, lEar: 3, rEar: 4, lSh: 5, rSh: 6, lEl: 7, rEl: 8, lWr: 9, rWr: 10,
  lHip: 11, rHip: 12, lKnee: 13, rKnee: 14, lAnk: 15, rAnk: 16,
};
export const COCO_EDGES = [
  [0, 1], [0, 2], [1, 3], [2, 4], [5, 6], [5, 7], [7, 9], [6, 8], [8, 10],
  [5, 11], [6, 12], [11, 12], [11, 13], [13, 15], [12, 14], [14, 16],
];
// MediaPipe 33 點 → COCO 17 點
const MP_TO_COCO = [0, 2, 5, 7, 8, 11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28];

export function modelInfo(id) {
  return POSE_MODELS.find(m => m.id === id) ?? POSE_MODELS[1];
}

// 建立模型。maxPeople：最多偵測幾人（超過模型上限時以模型上限為準）
export async function createPoseModel(id, { maxPeople = 1 } = {}) {
  const def = modelInfo(id);
  const n = clampPeople(def, maxPeople);
  const m = def.kind === "mediapipe" ? await createMediaPipe(def, n)
    : def.kind === "yolo" ? await createYolo(def, n)
    : def.kind === "rtmo" ? await createRtmo(def, n)
    : await createMoveNet(def, n);
  return m;
}
const clampPeople = (def, n) => Math.max(1, Math.min(n, def.maxPeople));
const BACKEND_NAME = { webgpu: "WebGPU", wasm: "CPU（WASM）", webgl: "WebGL", cpu: "CPU", GPU: "GPU（WebGL）", CPU: "CPU（WASM）" };

// ---------- MediaPipe Pose Landmarker ----------
let visionP = null;

async function createMediaPipe(def, maxPeople) {
  const { FilesetResolver, PoseLandmarker } = await import(`${MP_BASE}/vision_bundle.mjs`);
  visionP ??= FilesetResolver.forVisionTasks(`${MP_BASE}/wasm`).catch(e => { visionP = null; throw e; });
  const vision = await visionP;
  const opts = delegate => ({
    baseOptions: { modelAssetPath: MP_MODEL(def.variant), delegate },
    runningMode: "VIDEO", numPoses: maxPeople,
    minPoseDetectionConfidence: 0.5, minPosePresenceConfidence: 0.5, minTrackingConfidence: 0.5,
  });
  let lm, delegate = "GPU";
  try { lm = await PoseLandmarker.createFromOptions(vision, opts("GPU")); }
  catch { delegate = "CPU"; lm = await PoseLandmarker.createFromOptions(vision, opts("CPU")); }
  let mode = "VIDEO";

  return {
    def,
    backend: BACKEND_NAME[delegate],
    get maxPeople() { return maxPeople; },
    async setMaxPeople(n) {
      n = clampPeople(def, n);
      if (n !== maxPeople) { maxPeople = n; await lm.setOptions({ numPoses: n }); }
    },
    async detect(source, { still = false, now = performance.now() } = {}) {
      const want = still ? "IMAGE" : "VIDEO";
      if (mode !== want) { await lm.setOptions({ runningMode: want }); mode = want; }
      const res = still ? lm.detect(source) : lm.detectForVideo(source, now);
      return (res.landmarks || []).map(l => ({
        kps: MP_TO_COCO.map(i => ({ x: l[i].x, y: l[i].y, score: l[i].visibility ?? 1 })),
      }));
    },
    reset() {},
    close() { try { lm.close(); } catch { /* 已關閉 */ } },
  };
}

// ---------- MoveNet（TensorFlow.js） ----------
let tfP = null;

function loadScript(src) {
  return new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = src;
    s.crossOrigin = "anonymous";
    s.onload = resolve;
    s.onerror = () => reject(new Error("無法下載 " + src));
    document.head.append(s);
  });
}

function ensureTF() {
  tfP ??= (async () => {
    if (!window.tf) await loadScript(TF_URL);
    if (!window.poseDetection) await loadScript(PD_URL);
    let ok = false;
    try { ok = await window.tf.setBackend("webgl"); } catch { ok = false; }
    if (!ok) await window.tf.setBackend("cpu");
    await window.tf.ready();
  })().catch(e => { tfP = null; throw e; });
  return tfP;
}

async function createMoveNet(def, maxPeople) {
  await ensureTF();
  const pd = window.poseDetection;
  const multi = def.variant === "multipose";
  const make = smooth => pd.createDetector(pd.SupportedModels.MoveNet, {
    modelType: multi ? pd.movenet.modelType.MULTIPOSE_LIGHTNING : pd.movenet.modelType.SINGLEPOSE_THUNDER,
    modelUrl: def.url,
    enableSmoothing: smooth,
    enableTracking: multi && smooth, // 多人模式要開追蹤才能平滑
    minPoseScore: 0.2,
  });
  const detector = await make(true);
  let stillDetector = null; // 多人模型分析單張圖片時用不平滑的版本，避免和前一張混在一起
  // 多人模型的輸入固定為 256×256，所以先把畫面等比縮放後補成正方形
  const SQ = 256;
  const sq = document.createElement("canvas");
  sq.width = sq.height = SQ;
  const sqCtx = sq.getContext("2d");

  return {
    def,
    backend: BACKEND_NAME[window.tf.getBackend()] ?? window.tf.getBackend(),
    get maxPeople() { return maxPeople; },
    setMaxPeople(n) { maxPeople = clampPeople(def, n); },
    async detect(source, { still = false, now = performance.now() } = {}) {
      const w = source.videoWidth || source.naturalWidth || source.width;
      const h = source.videoHeight || source.naturalHeight || source.height;
      if (!w || !h) return [];
      let input = source, scale = 1;
      if (multi) {
        scale = SQ / Math.max(w, h);
        sqCtx.fillStyle = "#000";
        sqCtx.fillRect(0, 0, SQ, SQ);
        sqCtx.drawImage(source, 0, 0, w * scale, h * scale);
        input = sq;
      }
      const cfg = { maxPoses: multi ? maxPeople : 1, flipHorizontal: false };
      let poses;
      if (!still) {
        poses = await detector.estimatePoses(input, cfg, now);
      } else if (multi) {
        stillDetector ??= await make(false);
        poses = await stillDetector.estimatePoses(input, cfg);
      } else {
        // 單人模型會依上一幀的位置裁切放大；單張圖片跑兩次，第二次用第一次的位置裁切，較準
        detector.reset();
        await detector.estimatePoses(input, cfg);
        poses = await detector.estimatePoses(input, cfg);
      }
      // pose-detection 不理會 maxPoses，自己取分數最高的幾人
      poses = poses.slice().sort((a, b) => (b.score ?? 0) - (a.score ?? 0)).slice(0, multi ? maxPeople : 1);
      return poses.map(p => ({
        kps: p.keypoints.map(k => ({
          x: multi ? k.x / scale / w : k.x / w,
          y: multi ? k.y / scale / h : k.y / h,
          score: k.score ?? 0,
        })),
      }));
    },
    reset() {
      // 多人模型沒有單人用的平滑與裁切濾波器，直接呼叫 detector.reset() 會出錯
      if (multi) { detector.tracker?.reset?.(); detector.keypointFilterMap?.clear(); }
      else detector.reset();
    },
    close() {
      for (const d of [detector, stillDetector]) { try { d?.dispose(); } catch { /* 已釋放 */ } }
    },
  };
}

// ---------- YOLOv8-pose（ONNX Runtime Web） ----------
// 模型輸出 [1, 56, 8400]：每個候選框依序為 cx, cy, w, h, 人物分數, 17 × (x, y, 可見度)，
// 座標是 640×640 輸入影像上的像素，分數與可見度都已經過 sigmoid。
let ortP = null;

function ensureORT() {
  ortP ??= (async () => {
    if (!window.ort) await loadScript(ORT_BASE + "ort.min.js");
    window.ort.env.wasm.wasmPaths = ORT_BASE;
  })().catch(e => { ortP = null; throw e; });
  return ortP;
}

async function createYolo(def, maxPeople) {
  await ensureORT();
  const ort = window.ort;
  const { session, ep } = await createSession(def.url);
  const S = def.input;
  const cv = document.createElement("canvas");
  cv.width = cv.height = S;
  const cctx = cv.getContext("2d", { willReadFrequently: true });
  const input = new Float32Array(3 * S * S);
  const inName = session.inputNames[0], outName = session.outputNames[0];

  async function run(source) {
      const w = source.videoWidth || source.naturalWidth || source.width;
      const h = source.videoHeight || source.naturalHeight || source.height;
      if (!w || !h) return [];
      {
        // 等比縮放後置中，四周補灰色（和 Ultralytics 訓練時的 letterbox 相同）
        const scale = Math.min(S / w, S / h);
        const nw = Math.round(w * scale), nh = Math.round(h * scale);
        const dx = Math.floor((S - nw) / 2), dy = Math.floor((S - nh) / 2);
        cctx.fillStyle = "rgb(114,114,114)";
        cctx.fillRect(0, 0, S, S);
        cctx.drawImage(source, dx, dy, nw, nh);
        const px = cctx.getImageData(0, 0, S, S).data;
        const plane = S * S;
        for (let i = 0, j = 0; i < plane; i++, j += 4) {
          input[i] = px[j] / 255;
          input[i + plane] = px[j + 1] / 255;
          input[i + 2 * plane] = px[j + 2] / 255;
        }
        const out = await session.run({ [inName]: new ort.Tensor("float32", input, [1, 3, S, S]) });
        const t = out[outName];
        const d = t.data, N = t.dims[2];
        const cands = [];
        for (let i = 0; i < N; i++) {
          const conf = d[4 * N + i];
          if (conf < 0.25) continue;
          cands.push({ i, conf, cx: d[i], cy: d[N + i], bw: d[2 * N + i], bh: d[3 * N + i] });
        }
        const kept = nms(cands, 0.45).slice(0, maxPeople);
        const people = kept.map(c => ({
          score: c.conf,
          kps: Array.from({ length: 17 }, (_, k) => ({
            x: (d[(5 + k * 3) * N + c.i] - dx) / scale / w,
            y: (d[(6 + k * 3) * N + c.i] - dy) / scale / h,
            score: d[(7 + k * 3) * N + c.i],
          })),
        }));
        t.dispose?.();
        return people;
      }
  }

  const sd = smoothedDetect(run);
  return {
    def,
    backend: BACKEND_NAME[ep],
    get maxPeople() { return maxPeople; },
    setMaxPeople(n) { maxPeople = clampPeople(def, n); },
    detect: sd.detect,
    reset: sd.reset,
    close() { session.release?.().catch(() => {}); },
  };
}

// ---------- RTMO（ONNX Runtime Web） ----------
// 輸入：等比縮放後放在左上角、其餘補灰色 114，BGR，數值 0–255（模型內不需正規化）
// 輸出：dets [1, N, 5]（x1, y1, x2, y2, 分數）、keypoints [1, N, 17, 3]（x, y, 分數），座標是 640×640 輸入上的像素
async function createRtmo(def, maxPeople) {
  await ensureORT();
  const ort = window.ort;
  const { session, ep } = await createSession(def.url);
  const S = def.input;
  const cv = document.createElement("canvas");
  cv.width = cv.height = S;
  const cctx = cv.getContext("2d", { willReadFrequently: true });
  const input = new Float32Array(3 * S * S);

  async function run(source) {
    const w = source.videoWidth || source.naturalWidth || source.width;
    const h = source.videoHeight || source.naturalHeight || source.height;
    if (!w || !h) return [];
    const r = Math.min(S / w, S / h);
    cctx.fillStyle = "rgb(114,114,114)";
    cctx.fillRect(0, 0, S, S);
    cctx.drawImage(source, 0, 0, Math.round(w * r), Math.round(h * r));
    const px = cctx.getImageData(0, 0, S, S).data;
    const plane = S * S;
    for (let i = 0, j = 0; i < plane; i++, j += 4) {
      input[i] = px[j + 2];
      input[i + plane] = px[j + 1];
      input[i + 2 * plane] = px[j];
    }
    const out = await session.run({ [session.inputNames[0]]: new ort.Tensor("float32", input, [1, 3, S, S]) });
    const dets = out.dets, kps = out.keypoints;
    const d = dets.data, k = kps.data, N = dets.dims[1], K = kps.dims[2];
    const cands = [];
    for (let i = 0; i < N; i++) {
      const conf = d[i * 5 + 4];
      if (conf < 0.3) continue;
      const x1 = d[i * 5], y1 = d[i * 5 + 1], x2 = d[i * 5 + 2], y2 = d[i * 5 + 3];
      cands.push({ i, conf, cx: (x1 + x2) / 2, cy: (y1 + y2) / 2, bw: x2 - x1, bh: y2 - y1 });
    }
    const people = nms(cands, 0.65).slice(0, maxPeople).map(c => ({
      score: c.conf,
      kps: Array.from({ length: 17 }, (_, j) => {
        const o = (c.i * K + j) * 3;
        return { x: k[o] / r / w, y: k[o + 1] / r / h, score: k[o + 2] };
      }),
    }));
    dets.dispose?.(); kps.dispose?.();
    return people;
  }

  const sd = smoothedDetect(run);
  return {
    def,
    backend: BACKEND_NAME[ep],
    get maxPeople() { return maxPeople; },
    setMaxPeople(n) { maxPeople = clampPeople(def, n); },
    detect: sd.detect,
    reset: sd.reset,
    close() { session.release?.().catch(() => {}); },
  };
}

// YOLOv8、RTMO 每張畫面各自偵測：影片模式下套用關節平滑（單張圖片不套用）
export const SMOOTH_ONNX = true;
function smoothedDetect(run) {
  const sm = createPoseSmoother();
  let queue = Promise.resolve(); // 同一個模型一次只能跑一張，後來的排隊
  return {
    detect(source, { still = false, now = performance.now() } = {}) {
      const p = queue.then(() => run(source)).then(people => (still || !SMOOTH_ONNX ? people : sm.smooth(people, now)));
      queue = p.catch(() => {});
      return p;
    },
    reset() { sm.reset(); },
  };
}

// 有 WebGPU 就用顯示卡，否則用 CPU（WebAssembly）
async function createSession(url) {
  const providers = navigator.gpu ? ["webgpu", "wasm"] : ["wasm"];
  for (const ep of providers) {
    try { return { session: await window.ort.InferenceSession.create(url, { executionProviders: [ep] }), ep }; }
    catch (e) { if (ep === "wasm") throw e; }
  }
}

function nms(cands, iouTh) {
  cands.sort((a, b) => b.conf - a.conf);
  const keep = [];
  for (const c of cands) {
    if (keep.every(k => iou(k, c) < iouTh)) keep.push(c);
  }
  return keep;
}

function iou(a, b) {
  const ix = Math.max(0, Math.min(a.cx + a.bw / 2, b.cx + b.bw / 2) - Math.max(a.cx - a.bw / 2, b.cx - b.bw / 2));
  const iy = Math.max(0, Math.min(a.cy + a.bh / 2, b.cy + b.bh / 2) - Math.max(a.cy - a.bh / 2, b.cy - b.bh / 2));
  const inter = ix * iy;
  return inter / (a.bw * a.bh + b.bw * b.bh - inter || 1);
}

// ---------- 繪圖 ----------
export function drawSkeleton(ctx, kps, w, h, { color, minScore = 0.3, lineWidth = 3, radius = 4 } = {}) {
  ctx.lineCap = "round";
  ctx.lineWidth = lineWidth;
  ctx.strokeStyle = color;
  for (const [a, b] of COCO_EDGES) {
    if (kps[a].score < minScore || kps[b].score < minScore) continue;
    ctx.beginPath();
    ctx.moveTo(kps[a].x * w, kps[a].y * h);
    ctx.lineTo(kps[b].x * w, kps[b].y * h);
    ctx.stroke();
  }
  ctx.lineWidth = Math.max(1, lineWidth / 2);
  ctx.strokeStyle = "#ffffff";
  ctx.fillStyle = "#0f1417";
  for (const k of kps) {
    if (k.score < minScore) continue;
    ctx.beginPath();
    ctx.arc(k.x * w, k.y * h, radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }
}
