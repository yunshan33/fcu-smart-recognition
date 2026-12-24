# 09/21 GPU 環境與 YOLO 入門

`GPU.ipynb`、`hw1.ipynb`：在 Google Colab 與本地端建立 GPU 執行環境，透過 YOLO-World 進行物件偵測、使用 OpenCV 進行影像前處理與操作，並延伸實作語意分割。

## 課程與作業檔案

| 檔案名稱 | 類型 | 內容說明 |
| --- | --- | --- |
| `GPU.ipynb` | Colab Notebook | 在 Colab 確認 GPU 型號、測試 CUDA 環境與執行 YOLO 物件偵測 |
| `hw1.ipynb` | Colab Notebook | 本週實作與延伸練習筆記本 |
| `1151智慧辨識檢測與應用 第三週作業` | 課程紀錄簡報| 雲端與本地端環境建置、人臉／貓狗辨識、OpenCV 應用與語意分割回家作業 |
| `0921_GPU_applications.pptx` | 老師筆記範例 | CUDA / cuDNN 原理、PyTorch GPU 虛擬環境建置與 YOLO-World 預測 |
| `AI影像辨識_50分鐘_手把手.pptx` | 課程教材 | Colab GPU 開關、Python 基礎回顧、影像陣列概念、OpenCV 與 CNN 流程 |
| `OpenCV 影像處理入門｜兩小時實作課.pptx` | 課程教材 | OpenCV 本機／Colab 雙軌環境、BGR 陷阱、色彩空間、濾波、形態學與輪廓 |

## 本週學習重點

### 1. GPU 運算環境建置（雲端 vs. 本地端）

- **雲端環境（Google Colab）**：切換硬體加速器為 T4 GPU，使用 `!nvidia-smi` 確認顯卡型號，並透過 `tf.config.list_physical_devices("GPU")` 或 `torch.cuda.is_available()` 驗證套件是否成功呼叫 GPU。
- **本地端環境（Anaconda）**：
  - 了解 **CUDA**（NVIDIA 平行運算平台／異構運算架構）與 **cuDNN**（深度神經網路加速函式庫）的作用，並安裝對應版本（提醒：避免盲目追求最新版，需注意套件相容性）。
  - 建立獨立虛擬環境並安裝 PyTorch：
    ```bash
    conda create -n AI_Yolo python=3.11
    conda activate AI_Yolo
    pip install torch==2.7.1 torchvision==0.22.1 torchaudio==2.7.1 --index-url https://download.pytorch.org/whl/cu128
    ```
- 撰寫 `testGPU.py` 測試 CUDA 是否可用、偵測 GPU 數量與名稱，並建立 Tensor 移至 GPU 運算。

### 2. Python 與影像資料本質回顧

- **Python 基礎**：變數與型別（`str`、`int`、`float`、`bool`、`#` 註解）、容器（`list` 排隊取值、`dict` 鍵值配對如 `{"cat": 0.93, "dog": 0.07}`）、流程控制（`if`/`for`）與函式。
- **影像即陣列（NumPy）**：一張彩色照片在程式中是形狀為 `(高, 寬, 通道)`、`uint8`（0～255）的 NumPy 陣列；單張影像送入模型推論前常需透過 `np.expand_dims` 補上批次維度。

### 3. YOLO-World 物件偵測入門

- 在虛擬環境中安裝 `ultralytics`：
  ```bash
  pip install ultralytics
  ```
- 撰寫 `testYolo.py` 或於 Colab 載入 `YOLOWorld` 權重進行推論：
  ```python
  from ultralytics import YOLOWorld

  model = YOLOWorld("yolov8s-world.pt")
  results = model.predict("image.jpg")
  results[0].show()
  ```
- 留意本機與 Colab 的環境差異：Colab 需先確認硬體加速器已切至 GPU，且若要保存權重或輸出檔案，建議掛載 Google Drive 避免斷線遺失。

## 課堂與作業實作紀錄

### 4. 實作一：人臉與貓狗辨識

```python
from ultralytics import YOLOWorld

model = YOLOWorld("yolov8s-world.pt")

# 人臉辨識
face_results = model.predict("face.jpg")
face_results[0].save(filename="assets/0921-face.png")

# 貓狗辨識
pet_results = model.predict(["cat.jpg", "dog.jpg"])
pet_results[0].save(filename="assets/0921-cat-dog-1.png")
pet_results[1].save(filename="assets/0921-cat-dog-2.png")
```

- 人臉辨識：
 ![人臉辨識](photo/0921-01.png)
- 貓狗辨識（1）：
 ![貓狗辨識 1](photo/0921-02.png)
- 貓狗辨識（2）：
 ![貓狗辨識 2](photo/0921-03.png)

### 5. 實作二：OpenCV 影像處理與 BGR 轉換

```python
import cv2

img = cv2.imread("sample.jpg")
if img is None:
    raise FileNotFoundError("找不到圖片，請確認路徑")

resized = cv2.resize(img, (640, 480))
flipped = cv2.flip(resized, 1)  # 1: 左右翻轉
gray = cv2.cvtColor(flipped, cv2.COLOR_BGR2GRAY)
edges = cv2.Canny(gray, 100, 200)

cv2.imwrite("assets/0921-opencv-edges.png", edges)
```

- 尺寸調整：
 ![OpenCV 尺寸調整](photo/0921-04.png)
- 翻轉：
 ![OpenCV 翻轉](photo/0921-05.png)
- 邊緣偵測對照：
 ![OpenCV 邊緣偵測對照](photo/0921-06.png)

### 6. 延伸作業：語意分割與 `hw1.ipynb` 整理（對應簡報 Slide 24–26）

```python
from ultralytics import YOLO

seg_model = YOLO("yolov8n-seg.pt")
seg_results = seg_model.predict("scene.jpg")
seg_results[0].save(filename="assets/0921-seg-1.png")
```

### 6. 延伸作業：語意分割

```python
import os
import cv2
import numpy as np
from ultralytics import YOLO

os.makedirs("assets", exist_ok=True)

# 1. 載入語意／實例分割模型並推論
seg_model = YOLO("yolov8n-seg.pt")
image_path = "scene.jpg"
results = seg_model.predict(source=image_path, conf=0.25)

# 2. 儲存模型內建繪製結果（對應簡報 Slide 24）
results[0].save(filename="assets/0921-seg-1.png")

# 3. 取出像素級遮罩（Mask）並疊加到原圖（對應簡報 Slide 25–26）
orig = cv2.imread(image_path)
if orig is None:
    raise FileNotFoundError(f"找不到圖片：{image_path}")

overlay = orig.copy()
if results[0].masks is not None:
    masks = results[0].masks.data.cpu().numpy()  # shape: (N, H_mask, W_mask)
    h, w = orig.shape[:2]
    rng = np.random.default_rng(42)

    for mask in masks:
        mask_resized = cv2.resize(mask, (w, h), interpolation=cv2.INTER_NEAREST) > 0.5
        color = rng.integers(60, 255, size=3, dtype=np.uint8)
        overlay[mask_resized] = (0.55 * overlay[mask_resized] + 0.45 * color).astype(np.uint8)

cv2.imwrite("assets/0921-seg-2.png", overlay)

# 4. 併排輸出「原圖 | 分割疊加」對照圖
comparison = np.hstack([orig, overlay])
cv2.imwrite("assets/0921-seg-3.png", comparison)
```
-語意分割成果圖：
  ![語意分割 1](photo/0921-07.png)

- `hw1.ipynb` 結果：`![hw1 結果](assets/0921-hw1.png)` <!-- 放 hw1.ipynb 輸出截圖 -->
