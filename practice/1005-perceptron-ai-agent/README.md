# 10/05 從影像辨識到 AI Agent

`perceptron_training.py`、`perceptron_inference.py`：以二維感知器（Perceptron）示範模型訓練、權重／偏差更新與推論視覺化，並結合課堂簡報「影像辨識心得」與演講教材「從影像辨識到 AI Agent」，理解模型訓練到實際部署的工程觀念。

## 課程與作業檔案 (雲端硬碟：[1005上課資料](https://drive.google.com/drive/folders/1REFjEYWZYM8cW8duFm1l79vsg2261gVs)）

| 檔案名稱 | 類型 | 內容說明 |
| --- | --- | --- |
| `perceptron_training.py` | Python 腳本 | 感知器訓練腳本（含 `LEARNING_RATE`、`MAX_EPOCHS`、`LOSS_THRESHOLD`、`PATIENCE`、最佳模型儲存與動畫紀錄） |
| `perceptron_inference.py` | Python 腳本 | 感知器推論腳本（載入 `perceptron_model.pkl`、計算 `z = w·x + b`、繪製決策邊界與輸入點標註） |
| `可以跑得/perceptron_training.py` | Python 腳本 | 可正常收斂更新權重與偏差的訓練版本（含提前停止與 `STOP CONDITION #2` 還原最佳模型） |
| `可以跑得/perceptron_inference.py` | Python 腳本 | 對應可跑版本的推論腳本 |
| `影像辨識心得` | 課程心得簡報 | 可變電阻類比 `w, b`、Anaconda 環境、訓練／推論截圖、CNN 架構與錯誤成本 |
| `影像辨識到AI_Agent.pdf` | 課程教材（蘇俊瑋） | AI 看見世界、CNN 到現代辨識、AI 為什麼犯錯、Model → Product 部署與等價性驗證 |

## 本週學習重點

### 1. 感知器（Perceptron）核心概念與參數

- 以可變電阻類比權重 $w_i$ 與偏差 $b$ 的調整過程，透過線性組合 $z = w \cdot x + b$ 與階躍函式（Step Function）輸出類別。
- 理解訓練關鍵名詞：`fit`（訓練）、`loss`（錯誤點比例）、`epoch`（訓練輪數）、`learning rate`（學習率），以及訓練後需存檔（`perceptron_model.pkl`）供推論使用。

### 2. CNN 架構與工程落地思維

- **卷積神經網路**：解決早期需人工設計特徵的限制；前層看邊緣／紋理、中層看局部形狀、後層看語意特徵；Detector 可拆分為 `Backbone`（特徵提取）、`Neck`（資訊整合）與 `Head`。
- **模型會跑 ≠ 系統能用**：需留意 Dataset Bias、Domain Shift、Edge Case（遮擋、反光、逆光、鏡頭髒污）以及 FP / FN 錯誤成本權衡。
- **Model → Product 部署路徑**：PyTorch FP32 → ONNX FP32 → TensorRT（FP32 / FP16 / INT8），每一步都應做等價性驗證（IoU、score、類別與延遲／FPS）。

## 課堂與作業實作紀錄

### 3. 實作一：感知器訓練與收斂控制（`perceptron_training.py`）

- 訓練流程截圖（第一版 1000 epochs）：
  - cmd結果呈現

  ![感知器訓練第一版](photo/1005-01.png)

- 訓練流程截圖（修改版／加速收斂與提前停止）：
  - cmd結果呈現

  ![感知器訓練修改版](photo/1005-02.png)

  - 提早結束訓練程式碼：129行註解取消，ctrl+/

  ![感知器訓練修改版](photo/1005-03.png)

  - 使用的模型

  ![感知器訓練修改版](photo/1005-04.png)


### 4. 實作二：感知器推論與決策邊界視覺化（`perceptron_inference.py`）

- 訓練流程截圖：
  - cmd結果呈現

  ![訓練資料--inference](photo/1005-05.png)

  - 星星為剛剛選擇的輸入點 (3.2，2.5)

  ![訓練資料--inference](photo/1005-06.png)


### 5. 課堂心得與錯誤案例補充

| 項目 | 重點整理 | 備註／延伸思考 |
| --- | --- | --- |
| 訓練流程與參數觀念 | 以 `fit` 進行訓練、以 `loss` 評估錯誤點比例，透過 `epoch` 與 `learning rate` 控制更新，完成後需存檔供推論 | 簡報中以可變電阻類比權重 $w_i$ 與偏差 $b$ 的調整 |
| 環境與收斂實驗 | 建立 Anaconda 虛擬環境並安裝 `numpy`、`matplotlib`；比較第一版（1000 epochs）與修改版（加速收斂、提前停止） | 推論時可指定輸入點（如 `(3.2, 2.5)`）驗證決策邊界 |
| 模型架構與選型 | 卷積神經網路（CNN）解決早期人工特徵限制；不同卷積層看不同層級特徵，Detector 可拆分為 `Backbone`、`Neck`、`Head` | 選型需考量錯誤成本（FP / FN），而非只看單一準確率 |
| 瑕疵／錯誤案例（`mouse_bite` 等） | 實際辨識與檢測會遇到局部缺損／邊界異常（如 `mouse_bite` 鼠咬瑕疵）、光影或遮擋造成的誤判 | 上線前需搭配錯誤分布分析與資料清洗，避免模型走捷徑 |
