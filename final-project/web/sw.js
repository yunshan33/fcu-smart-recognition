// 快取策略：
// - 網站自身的頁面與程式用「網路優先」，更新後馬上生效，離線時才用快取。
// - 網址含版本號的函式庫、模型、字型檔用「快取優先」，第二次開啟幾乎秒開。
// - 本站 /models/ 的 MoveNet 模型檔也用快取優先；模型更新時要改 MODELS 的名稱。
// - Google Fonts 的 CSS 網址不含版本號，先回快取、同時在背景更新。
const VERSION = "v9";
const APP = `app-${VERSION}`;
const LIB = "lib-v1";
const MODELS = "models-v1";
const SHELL = [
  "/", "/styles.css", "/fall.js", "/fall-rules.js", "/pose-models.js", "/fall-alarm.js", "/fall-audio.js",
  "/pose-smooth.js", "/fall-events.js", "/fall-zones-ui.js", "/zones.js", "/scenes.js", "/fall-sim.js", "/fall-video.js",
  "/icon.svg", "/manifest.webmanifest",
]; // 手勢頁（/gesture/）不預先快取，開過一次後照樣會存進快取
const VERSIONED_HOSTS = ["cdn.jsdelivr.net", "storage.googleapis.com", "fonts.gstatic.com"];

self.addEventListener("install", e => {
  e.waitUntil(caches.open(APP).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", e => {
  const keep = [APP, LIB, MODELS];
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => !keep.includes(k)).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

async function cacheFirst(cacheName, req) {
  const c = await caches.open(cacheName);
  const hit = await c.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok) c.put(req, res.clone());
  return res;
}

async function staleWhileRevalidate(cacheName, req) {
  const c = await caches.open(cacheName);
  const hit = await c.match(req);
  // Google Fonts 的 CSS 以 no-cors 載入，回應是 opaque（看不到狀態碼），也照樣快取
  const fresh = fetch(req).then(res => { if (res.ok || res.type === "opaque") c.put(req, res.clone()); return res; });
  return hit || fresh;
}

self.addEventListener("fetch", e => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);

  if (VERSIONED_HOSTS.includes(url.hostname)) { e.respondWith(cacheFirst(LIB, req)); return; }
  if (url.hostname === "fonts.googleapis.com") { e.respondWith(staleWhileRevalidate(LIB, req)); return; }
  if (url.origin !== location.origin) return;
  if (url.pathname.startsWith("/models/")) { e.respondWith(cacheFirst(MODELS, req)); return; }

  e.respondWith(
    fetch(req)
      .then(res => {
        if (res.ok) { const copy = res.clone(); caches.open(APP).then(c => c.put(req, copy)); }
        return res;
      })
      .catch(async () => {
        const hit = await caches.match(req);
        if (hit) return hit;
        // 離線時只有「開頁面」才退回首頁，其他檔案照實回報失敗
        if (req.mode === "navigate") return caches.match("/");
        return Response.error();
      })
  );
});
