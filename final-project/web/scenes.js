// 場景模式與場地（純邏輯＋存取 localStorage）
// 場景（工地／居家）是一組預設值；場地是使用者存下來的一組設定（模型、判斷設定、偵測範圍、統計）。
import { defaultConfig, presetValues } from "./fall-rules.js";

export const SCENES = {
  site: {
    label: "工地", model: "rtmo-s",
    hint: "建議圈出排除區：休息區、需要躺著作業的區域。鏡頭從高處斜拍工作區，避免正上方。",
    // 舊版用「至少 2 條＋軀幹傾倒」減少蹲跪誤報，但實測會漏掉大部分「跌倒後坐在地上」的情況；
    // 改用坐、蹲過濾：誤報一樣少，跌倒照樣抓得到
    cfg: {
      ...presetValues("standard"), minRules: 1, tiltOn: false, lowHipOn: true, maxPeople: 10,
      softMs: 5000, helperCancel: false, headFirst: true,
    },
  },
  home: {
    label: "居家", model: "movenet-multi",
    hint: "建議圈出排除區：床、沙發、常坐的椅子（坐著時大腿水平，容易被誤判）。鏡頭放在客廳或走道，離人 4 公尺內。",
    cfg: {
      ...presetValues("standard"), minRules: 1, tiltOn: false, lowHipOn: true, maxPeople: 4,
      softMs: 5000, helperCancel: true, headFirst: true,
    },
  },
};

export function sceneConfig(scene) {
  return { ...defaultConfig(), ...structuredClone(SCENES[scene]?.cfg ?? {}) };
}

const KEY = "pd:fallsites";
const uid = () => Math.random().toString(36).slice(2, 10);

export function newSite(name, scene = "home") {
  return { id: uid(), v2: true, name, scene, modelId: SCENES[scene].model, cfg: sceneConfig(scene), zones: [], stats: { monitorMs: 0 } };
}

// 舊版只存一組設定（pd:fallcfg2、pd:fallmodel），第一次載入時轉成「我的場地」
export function loadSites() {
  let data = null;
  try { data = JSON.parse(localStorage.getItem(KEY)); } catch { /* 壞掉就重建 */ }
  if (!data?.list?.length) {
    const site = newSite("我的場地", "home");
    try {
      const oldCfg = JSON.parse(localStorage.getItem("pd:fallcfg2"));
      const oldModel = JSON.parse(localStorage.getItem("pd:fallmodel"));
      if (oldCfg) Object.assign(site.cfg, oldCfg, { maxPeople: site.cfg.maxPeople });
      if (oldModel) site.modelId = oldModel;
      if (oldCfg || oldModel) site.scene = "custom";
    } catch { /* 沒有舊設定 */ }
    data = { current: site.id, list: [site] };
  }
  // 補上新版才有的設定鍵
  for (const s of data.list) {
    // 舊版工地預設（至少 2 條＋軀幹傾倒）會漏掉坐在地上的跌倒，沒改過的就換成新預設
    if (!s.v2 && s.scene === "site" && s.cfg?.minRules === 2 && s.cfg?.tiltOn === true) {
      s.cfg.minRules = 1; s.cfg.tiltOn = false; s.cfg.lowHipOn = true;
    }
    // 可信度門檻依實測調整：沒改過舊預設值的才更新
    if (!s.v2 && s.cfg?.minScore) {
      if (s.cfg.minScore.movenet === 0.3) s.cfg.minScore.movenet = 0.25;
      if (s.cfg.minScore.yolo === 0.5) s.cfg.minScore.yolo = 0.4;
    }
    s.v2 = true;
    s.cfg = { ...defaultConfig(), ...s.cfg, enabled: { ...defaultConfig().enabled, ...s.cfg?.enabled }, minScore: { ...defaultConfig().minScore, ...s.cfg?.minScore } };
    s.zones ??= [];
    s.stats ??= { monitorMs: 0 };
  }
  if (!data.list.some(s => s.id === data.current)) data.current = data.list[0].id;
  return data;
}

export function saveSites(data) {
  try { localStorage.setItem(KEY, JSON.stringify(data)); } catch { /* 私密模式等情況忽略 */ }
}

// 場地檢查的建議：依場景、人數與人在畫面中的大小，列出由好到輕的候選模型
export function modelCandidates({ scene, people = 1, personFrac = 0.5 }) {
  if (scene === "site" || (scene !== "home" && people >= 2)) {
    // RTMO-m 最準但較慢：裝置夠快才會被選上
    return personFrac < 0.25
      ? ["rtmo-m", "rtmo-s", "yolov8s-pose", "yolov8n-pose", "movenet-multi"]
      : ["rtmo-m", "rtmo-s", "yolov8n-pose", "movenet-multi"];
  }
  // 居家：有人來扶時常是多人同框，優先多人模型
  return ["movenet-multi", "mp-full", "mp-lite"];
}

// 太慢時建議改用的較輕模型
const LIGHTER = {
  "rtmo-m": "rtmo-s", "rtmo-s": "yolov8n-pose", "yolov8s-pose": "yolov8n-pose", "yolov8n-pose": "movenet-multi",
  "movenet-multi": "mp-lite", "movenet-thunder": "mp-lite", "mp-heavy": "mp-full", "mp-full": "mp-lite",
};
export const lighterModel = id => LIGHTER[id] ?? null;
