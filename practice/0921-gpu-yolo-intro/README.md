# 09/21 GPU 環境與 YOLO 入門

`GPU.ipynb`、`hw1.ipynb`：在 Google Colab 與本地端建立 GPU 執行環境，透過 YOLO-World 進行物件偵測、使用 OpenCV 進行影像前處理與操作，並延伸實作語意分割。

## 課程與作業檔案

| 檔案名稱 | 類型 | 內容說明 |
| --- | --- | --- |
| `GPU.ipynb` | Colab Notebook | 在 Colab 確認 GPU 型號、測試 CUDA 環境與執行 YOLO 物件偵測 |
| `hw1.ipynb` | Colab Notebook | 本週實作與延伸練習筆記本 |
| `1151智慧辨識檢測與應用 第三週作業` | 課程紀錄簡報（26 頁） | 雲端與本地端環境建置、人臉／貓狗辨識、OpenCV 應用與語意分割回家作業 |
| `0921_GPU_applications.pptx` | 課程教材（林峰正） | CUDA / cuDNN 原理、PyTorch GPU 虛擬環境建置與 YOLO-World 預測 |
| `AI影像辨識_50分鐘_手把手.pptx` | 課程教材 | Colab GPU 開關、Python 基礎回顧、影像陣列概念、OpenCV 與 CNN 流程 |
| `OpenCV 影像處理入門｜兩小時實作課.pptx` | 課程教材 | OpenCV 本機／Colab 雙軌環境、BGR 陷阱、色彩空間、濾波、形態學與輪廓 |

## 本週學習重點

### 1. GPU 運算環境建置（雲端 vs. 本地端）

* **雲端環境（Google Colab）**：切換硬體加速器為 T4 GPU，使用 `!nvidia-smi` 確認顯卡型號，並透過 `tf.config.list_physical_devices("GPU")` 或 `torch.cuda.is_available()` 驗證套件是否成功呼叫 GPU。
* **本地端環境（Anaconda）**：
  * 了解 **CUDA**（NVIDIA 平行運算平台／異構運算架構）與 **cuDNN**（深度神經網路加速函式庫）的作用，並安裝對應版本（實作筆記提醒：避免盲目追求最新版，需注意套件相容性）。
  * 建立獨立虛擬環境並安裝 PyTorch：
    ```bash
    conda create -n AI_Yolo python=3.11
    conda activate AI_Yolo
    pip install torch==2.7.1 torchvision==0.22.1 torchaudio==2.7.1 --index-url [https://download.pytorch.org/whl/cu128](https://download.pytorch.org/whl/cu128)
    ```
  * 撰寫 `testGPU.py` 測試 CUDA 是否可用、偵測 GPU 數量與名稱，並建立 Tensor 移至 GPU 運算。

### 2. Python 與影像資料本質回顧

* **Python 基礎**：變數與型別（`str`、`int`、`float`、`bool`、`#` 註解）、容器（`list` 排隊取值、`dict` 鍵值配對如 `{"cat": 0.93, "dog": 0.07}`）、流程控制（`if`/`for`）與函式。
* **影像即陣列（NumPy）**：一張彩色照片在程式中是形狀為 `(高, 寬, 通道)`、`uint8`（0～255）的 NumPy 陣列；單張影像送入模型推論前常需透過 `np.expand_dims` 補上批次維度。

### 3. YOLO-World 物件偵測入門

* 在虛擬環境中安裝 `ultralytics`：
  ```bash
  pip install ultralytics
