# 09/21 GPU 環境與 YOLO 入門

`GPU.ipynb`、`hw1.ipynb`：在 Google Colab 與本地端建立 GPU 執行環境，透過 YOLO-World 進行物件偵測、使用 OpenCV 進行影像前處理與操作，並延伸實作語意分割。

## 課程與作業檔案 (雲端硬碟：[0921上課資料](https://drive.google.com/drive/folders/1JcAqQyjEeI0pE0xdZUDAnX4JKbndUJij))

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

### 實作一：人臉與貓狗辨識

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

### 實作二：OpenCV 影像處理與 BGR 轉換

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

### 延伸作業：語意分割

```python
import torch
import torchvision.transforms as T
from torchvision.models.segmentation import deeplabv3_resnet101, DeepLabV3_ResNet101_Weights
from PIL import Image
import matplotlib.pyplot as plt
import numpy as np

# 1. 檢查並使用 GPU
device = torch.device('cuda' if torch.cuda.is_available() else 'cpu')

# 2. 載入模型與權重（含 21 個 PASCAL VOC 類別名稱）
weights = DeepLabV3_ResNet101_Weights.DEFAULT
model = deeplabv3_resnet101(weights=weights).to(device).eval()

# 取得 21 個類別名稱（如 'background', 'train', 'person', 'pottedplant' 等）
categories = weights.meta["categories"]

# 3. 讀取並預處理圖片
img_path = '123.jpg'
img = Image.open(img_path).convert('RGB')
preprocess = weights.transforms()
input_tensor = preprocess(img).unsqueeze(0).to(device)

# 4. 使用 GPU 進行語意分割推論
with torch.no_grad():
    output = model(input_tensor)['out'][0]
output_predictions = output.argmax(0).byte().cpu().numpy()

# 5. 找出這張圖片裡面出現了哪些類別
unique_classes = np.unique(output_predictions)
print("【這張圖片中偵測到的類別】:")
for idx in unique_classes:
    print(f"- 類別 ID {idx}: {categories[idx]}")

# 6. 繪製結果與類別圖例（Legend）
plt.figure(figsize=(16, 8))

plt.subplot(1, 2, 1)
plt.imshow(img)
plt.title("Original Image")
plt.axis('off')

# 繪製遮罩並取得 Colorbar 對照
plt.subplot(1, 2, 2)
im = plt.imshow(output_predictions, cmap='tab20', vmin=0, vmax=20)
plt.title("Semantic Segmentation with Class Labels")
plt.axis('off')

# 加入色彩與類別名稱對照條
cbar = plt.colorbar(im, ticks=range(21), fraction=0.046, pad=0.04)
cbar.ax.set_yticklabels(categories)

plt.tight_layout()
plt.show()
```

- 語意分割成果圖：

![語意分割](photo/0921-07.png)
