# 10/05 從影像辨識到 AI Agent

`perceptron_training.py`、`perceptron_inference.py`：以二維感知器（Perceptron）示範模型訓練、權重／偏差更新與推論視覺化，並結合課堂簡報「影像辨識心得」與演講教材「從影像辨識到 AI Agent」，理解模型訓練到實際部署的工程觀念。

## 課程與作業檔案 (雲端硬碟：[1005上課資料](https://drive.google.com/drive/folders/1REFjEYWZYM8cW8duFm1l79vsg2261gVs)）

| 檔案名稱 | 類型 | 內容說明 |
| --- | --- | --- |
| `perceptron_training.py` | Python 腳本 | 感知器訓練腳本（含 `LEARNING_RATE`、`MAX_EPOCHS`、`LOSS_THRESHOLD`、`PATIENCE`、最佳模型儲存與動畫紀錄） |
| `perceptron_inference.py` | Python 腳本 | 感知器推論腳本（載入 `perceptron_model.pkl`、計算 `z = w·x + b`、繪製決策邊界與輸入點標註） |
| `可以跑得/perceptron_training.py` | Python 腳本 | 可正常收斂更新權重與偏差的訓練版本（含提前停止與 `STOP CONDITION #2` 還原最佳模型） |
| `可以跑得/perceptron_inference.py` | Python 腳本 | 對應可跑版本的推論腳本 |
| `影像辨識心得` | 課程紀錄簡報（24 頁） | 可變電阻類比 `w, b`、Anaconda 環境、訓練／推論截圖、CNN 架構與錯誤成本 |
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

```python
import numpy as np


class Perceptron:
    def __init__(self, input_size=2, learning_rate=0.05, epochs=100):
        self.input_size = input_size
        self.lr = learning_rate
        self.epochs = epochs
        self.w = np.zeros(input_size, dtype=np.float64)
        self.b = 0.0

    def predict_raw(self, x):
        x = np.asarray(x, dtype=np.float64)
        return float(np.dot(self.w, x) + self.b)

    def predict(self, x):
        return 1 if self.predict_raw(x) >= 0 else 0
```

- 訓練流程截圖（第一版 1000 epochs）：

  ![感知器訓練第一版](assets/1005-train-v1.png)

- 訓練流程截圖（修改版／加速收斂與提前停止）：

  ![感知器訓練修改版](assets/1005-train-v2.png)

### 4. 實作二：感知器推論與決策邊界視覺化（`perceptron_inference.py`）

```python
import pickle
import numpy as np


def load_model(filename="perceptron_model.pkl"):
    with open(filename, "rb") as f:
        return pickle.load(f)


def predict_point(model_data, point):
    w = model_data["w"]
    b = model_data["b"]
    z = float(np.dot(w, point) + b)
    pred = 1 if z >= 0 else 0
    return z, pred
```

- 推論結果截圖（例如輸入點 `(3.2, 2.5)` 標註）：

  ![感知器推論結果](assets/1005-inference.png)

### 5. 課堂心得與錯誤案例補充

- 簡報重點整理截圖：

  ![影像辨識心得重點](assets/1005-notes.png)

- 瑕疵／錯誤案例（`mouse_bite` 等）：

  ![錯誤案例截圖](assets/1005-mouse-bite.png)
