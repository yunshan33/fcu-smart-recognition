# 批次評估：9 種模型 × 100 支跌倒＋100 支一般動作

長時間的運算都在你自己的電腦上跑，不需要伺服器或 Colab。

## 需要的東西

- 電腦版 Chrome 或 Edge（有獨立顯卡會用 WebGPU，快很多）
- Python 3.9 以上；畫圖要 `pip install matplotlib`
- 資料集：Sensor-Based Fall Detection Dataset with 2017 Activities from 29 Subjects（Ivan Ursul，figshare，CC BY 4.0，約 2.4 GB）。報告引用資料集時請註明作者與授權。

## 步驟

### 1. 抽樣（約幾分鐘）

```
python sample_dataset.py 下載的.zip -o eval_set
```

- 不用先解壓縮，只會讀出抽到的 200 支。zip 裡面還有 zip 也可以。
- 預設每類 100 支、亂數種子 42；同一個種子每次抽到的都一樣。改數量用 `--n 50`，換種子用 `--seed 7`。
- 先看資料夾結構和標註統計：加 `--list`。
- 腳本看不出哪些是跌倒時，會列出資料夾結構，請照結構加上比對規則，例如 `--fall "/Falls?/" --adl "/ADLs?/"`。
- 影片不是 mp4／webm 時，瀏覽器可能播不了，加 `--to-mp4`（需要先裝 ffmpeg，Windows 可用 `winget install ffmpeg`）。
- `eval_set/manifest.csv` 記錄每支影片原本在資料集的哪裡，報告附錄可以用。

### 2. 在網頁上跑（時間看電腦）

1. 打開網站的 `/batch` 頁。
2. 按「選資料夾」，選 `eval_set`。上方會顯示跌倒幾支、一般動作幾支。
3. 勾要跑的模型（預設全選），場景選「居家」或「工地」。
4. 按「開始」。跑的時候分頁留在前景、電腦不要睡眠。可以按「暫停」，或直接關掉；重新打開、選同一個資料夾再按「繼續」，會跳過跑完的部分。
5. 跑完按「匯出 CSV」。

時間估計：200 支影片 × 9 個模型＝1800 次。偵測到跌倒就換下一支，一般動作要跑完整支。頁面會顯示剩餘時間。建議先勾 1～2 個模型試跑幾分鐘，確認沒有錯誤再全部跑。RTMO-m、YOLOv8s 最慢。

### 3. 統計與畫圖（幾秒）

```
pip install matplotlib
python analyze_batch.py fall-batch-XXXX.csv -o results
```

分幾次跑的 CSV 可以一起給：`python analyze_batch.py a.csv b.csv -o results`。

輸出：

| 檔案 | 內容 |
| --- | --- |
| `summary.md` / `summary.csv` | 每個模型：TP、FN、FP、TN、偵測率與誤報率（含 95% 信賴區間）、特異度、精確率、F1、準確率、平均與中位判定時間、每格運算時間 |
| `confusion_matrices.png` | 每個模型的混淆矩陣 |
| `compare_rates.png` | 偵測率、誤報率、準確率、F1 比較 |
| `compare_time.png` | 平均判定時間、每格運算時間比較 |
| `errors.csv` | 跑失敗的影片（格式不支援、讀取逾時等） |

電腦有中文字型（Windows 的微軟正黑體）時圖上用中文，沒有就用英文。

## CSV 欄位

| 欄位 | 意思 |
| --- | --- |
| `file` / `path` | 檔名、在選取資料夾內的路徑 |
| `label` | 標註：`fall` 跌倒、`adl` 一般動作（從路徑判斷） |
| `model_id` / `model` / `backend` | 模型與執行方式（WebGPU、GPU、CPU） |
| `detected` | 1＝判定跌倒，0＝沒有；跑失敗時空白 |
| `first_s` | 第一次判定跌倒的影片時間（秒） |
| `rules` | 判定當下成立的規則 |
| `fast_drop` / `head_first` | 急速倒下、頭部先著地 |
| `max_people` | 畫面中最多偵測到幾人 |
| `duration_s` / `frames` / `ms_per_frame` / `fps` | 影片長度、分析張數、每格運算毫秒、每秒分析幾格 |
| `scene` | 用的場景設定 |
| `error` | 失敗原因 |

## 判斷方式

和首頁的「影片評估」相同：依影片時間每秒分析 15 格，規則一成立（且沒被坐、蹲過濾）就判定跌倒，不等兩段式警報的計時。全畫面偵測，不套偵測範圍。偵測到跌倒就停止這支影片，所以判定次數最多 1 次。
