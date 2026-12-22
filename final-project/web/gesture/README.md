# 手勢姿勢偵測（從主專案拆出）

用瀏覽器即時偵測 **手部 21 個關節** 或 **全身 17 個關節**，並根據關節位置與角度判斷手勢與姿勢。這部分原本是網站首頁，專題收斂到跌倒偵測後搬到這個資料夾，程式與功能都保留。

網址：https://pose-detector-six.vercel.app/gesture/

## 功能

- **手部模式**：握拳、張開手掌、比讚／倒讚、YA、指向、OK、我愛你、打電話、數字 1–4，並顯示五根手指的伸直狀態
- **全身模式**：雙手舉高、舉左／右手、T 字、深蹲／半蹲／站立、身體傾斜，並有深蹲自動計數；可切換 MediaPipe、MoveNet、YOLOv8、RTMO 模型
- **調整判斷條件**：每個門檻都可以在網頁上用滑桿調整，設定存在瀏覽器裡
- 前後鏡頭切換、鏡像顯示、載入影片檔測試

## 檔案

| 檔案 | 用途 |
| --- | --- |
| `index.html` / `app.js` | 手勢姿勢頁 |
| `gestures.js` | 手勢與全身姿勢的判斷規則與預設門檻（純函式） |
| `pose-models.js` / `pose-smooth.js` | 全身模型介面與關節平滑（從主專案複製一份，兩邊可以各自修改） |
| `styles.css` | 樣式（從主專案複製一份） |
| `manifest.webmanifest` | 安裝成 App 的設定 |
| `og.png` | 分享預覽圖 |

全身模型檔仍然放在網站根目錄的 `/models/`，和跌倒偵測共用；手部模型從 Google 的 CDN 下載。

## 新增手勢

在 `gestures.js` 的 `classifyHand()`（手部）或 `classifyPose()`（全身）加一條判斷，並在 `handRules()` / `poseRules()` 補上說明。要讓門檻可以調整，就把它加進 `GESTURE_DEFAULTS` 和 `GESTURE_SLIDERS`。

## 授權

和主專案相同，AGPL-3.0（見根目錄的 `LICENSE`）。
