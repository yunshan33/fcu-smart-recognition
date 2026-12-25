# 作業 2：工地安全檢查 CNN

把課堂「工地安全檢查 CNN」程式改用真實工地照片訓練安全帽分類器，再結合電子圍籬（危險區域多邊形）輸出警報畫面。

**結果：** 改用 `construction-ppe` 工地資料集與 ResNet-18 遷移學習微調後，訓練集準確率可達 90% 以上，並於 `train + val + test`（共 1,416 張影像）完成電子圍籬入侵判定與警報輸出。

## 課程與作業檔案（雲端硬碟：[1102上課資料](https://drive.google.com/drive/folders/1I5ePFcRnQDK9bzxXEEWQUofkWuohPahG)）

| 檔案名稱 | 類型 | 內容說明 |
| --- | --- | --- |
| `工地安全檢查_CNN_實作操作手冊.ipynb` | Colab Notebook | 工地安全檢查 CNN 實作與電子圍籬整合筆記本 |
| `簡妘珊 .pdf` | 實作報告 | 含 `DirectImageDataset`、ResNet-18 微調（11,177,538 參數）、混淆矩陣與警報範例 |
| `工地安全檢查實作.pdf` | 課程教材 | PPE 檢核、多邊形電子圍籬、64×64 CNN 基準與 Colab T4 實作說明 |

**資料集：** Ultralytics Construction-PPE（AGPL-3.0），不放在 repo。

**執行環境：** Google Colab，Tesla T4，PyTorch。

## 本週學習重點

### 1. 安全帽分類與資料管線調整

- **自訂資料集讀取**：以 `DirectImageDataset` 掃描解壓縮後的 `construction-ppe` 工地影像與標籤配對，避免預設目錄結構不相容造成的讀取錯誤。
- **解析度與增強**：將輸入尺寸由基準 64×64 提升至 224×224，並搭配 `RandomHorizontalFlip`、`RandomRotation(10)` 與 `ColorJitter` 因應戶外光影與視角變化。

### 2. ResNet-18 遷移學習與電子圍籬告警

- **骨幹替換與微調**：載入 `ResNet18_Weights.DEFAULT` 預訓練權重，調整輸出為 2 分類（有無安全帽）並進行微調（總參數量約 11.18M / 11,177,538）。
- **空間告警邏輯**：結合人員框接地點與危險區域多邊形（Point-in-Polygon）判定是否入侵，並依安全帽配戴狀態觸發警報。

## 課堂與作業實作紀錄

### 3. 實驗模組與調整摘要

| 模組／項目 | 調整重點 | 紀錄說明 |
| --- | --- | --- |
| 模組一：資料載入與前處理 | `DirectImageDataset`、224×224、幾何與色彩增強 | 取代模擬張量，相容真實工地影像 |
| 模組二：網路架構 | ResNet-18 遷移學習（11,177,538 參數） | 滿足參數量需求並強化紋理辨識 |
| 模組三：訓練收斂 | `train` 集迭代訓練 | 準確率達 90% 以上 |
| 模組四：電子圍籬與驗證 | `train + val + test`（共 1,416 張）全域驗證與混淆矩陣 | 輸出安全帽狀態與多邊形區域警報判定 |
