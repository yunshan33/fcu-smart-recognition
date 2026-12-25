# 10/12 影像資料蒐集、標註與 YOLO 資料集

`1012影像收集與標註.ipynb`、`yolo_dataset_pipeline.ipynb 的副本`：圍繞 Data-Centric AI 實務，涵蓋影像蒐集合規、Pascal VOC／COCO／YOLO 標註格式轉換、IoU 品質檢核、MD5 去重清洗、Albumentations 邊界框同步增強與 YOLO 資料集封裝。

## 課程與作業檔案（雲端硬碟：[1012上課資料](https://drive.google.com/drive/folders/1PEioU0aCGNtyDFQOl4Oi6c7a3vYBMcbe)）

| 檔案名稱 | 類型 | 內容說明 |
| --- | --- | --- |
| `1012影像收集與標註.ipynb` | Colab Notebook | 第六週影像蒐集與標註實作筆記本 |
| `yolo_dataset_pipeline.ipynb 的副本` | Colab Notebook | YOLO 資料集建置、清洗、增強與封裝管線筆記本 |
| `第六週作業 影像收集與標註` | 課程紀錄簡報 | 1151 智慧辨識檢測與應用第六週作業紀錄（影像資料收集／爬蟲） |
| `影像資料蒐集與標註實務.pdf` | 課程教材 | 蒐集與合規、格式與品質、Colab 爬蟲去重與 YOLO 座標驗證、Albumentations 與 `data.yaml` 封裝 |
| `dataset/` | 資料集目錄 | 自建資料集的 `data.yaml`、標註與來源清單 |

## 本週學習重點

### 1. Data-Centric AI 與資料蒐集合規

- **以資料為中心**：工程實務中約 80% 時間應放在資料管線、去重與標註品質；修正模糊標籤與錯誤框往往比盲目換骨幹網路更有效。
- **取樣偏差防範**：兼顧光照、角度與尺度多樣性，並保留約 10%～15% 負樣本（純背景圖）降低誤檢。
- **授權與隱私去識別化**：區分 CC0、CC BY 4.0、CC BY-NC 4.0 與未授權爬取風險；人臉、車牌與敏感資訊需在像素層做不可逆遮蔽。

### 2. 標註格式、品質檢核與防洩漏切分

- **主流格式差異**：
  - Pascal VOC（`.xml`）：整數絕對座標 `[xmin, ymin, xmax, ymax]`
  - COCO（`.json`）：浮點數 `[xmin, ymin, width, height]`
  - YOLO（`.txt`）：歸一化相對座標 `[class_id, x_center, y_center, w, h]`
- **品質控管與 IoU**：以 IoU 評估標註一致性（一般瑕疵檢測常見門檻 `IoU >= 0.7`，精細定位 `>= 0.85`），處理極小目標、群聚框、反光陰影與透明材質邊界。
- **防資料洩漏**：連續影片影格不可隨機拆進 Train 與 Val，應依時間段或空間來源切分。

## 課堂實作紀錄

### 3. 實作一：YOLO 座標反向歸一化與繪圖驗證

- 將 YOLO 格式的相對歸一化座標（`[class_id, x_center, y_center, w, h]`）乘回影像實際寬高，還原為左上與右下像素座標。
- 搭配 OpenCV 將還原後的邊界框繪製到原圖上，目視確認標註位置與物件是否緊密貼合、沒有偏移或錯誤標籤。

### 4. 實作二：MD5 去重、資料增強與 `data.yaml` 封裝

- **MD5 去重清洗**：批次下載影像後計算檔案 MD5 雜湊值，過濾重複或冗餘圖片，避免訓練與驗證集混入相同影像。
- **邊界框同步增強**：透過 Albumentations 進行影像增強（如翻轉、縮放、亮度調整）時，同步更新對應的邊界框座標，確保標註不偏移。
- **YOLO 標準目錄與封裝**：整理為 `images/` 與 `labels/` 下的 `train`、`val`、`test` 子目錄，並建立 `data.yaml` 記錄資料路徑與類別名稱。
