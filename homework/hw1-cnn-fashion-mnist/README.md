# 作業 1：CNN 參數調整實驗（Fashion-MNIST）

以課堂提供的 CNN 程式為基礎，調整訓練參數、卷積通道數、正規化方法與網路架構，提高 Fashion-MNIST 測試集準確度。

**結果：** 訓練 5 個 Epoch 紀錄，訓練準確度自 `94.97%`（Loss `0.1333`）提升至 `96.60%`（Loss `0.0880`）。

## 課程與作業檔案（雲端硬碟：[1019上課資料](https://drive.google.com/drive/folders/1yVMlDixm8ZPKDLYeTSbF-e97lLYuHEX_)）

| 檔案名稱 | 類型 | 內容說明 |
| --- | --- | --- |
| `Google_Colab_CNN_教學操作手冊.ipynb` | Colab Notebook | 課堂 CNN 基礎建模、訓練迴圈與評估操作手冊 |
| `機器學習與卷積神經網路.pdf` | 課程教材 | 張量維度、損失函數、反向傳播、優化器、卷積尺寸計算、正規化與 AOI 案例 |
| `螢幕擷取畫面 2026-10-19 170402.png` | 訓練紀錄截圖 | Colab 訓練過程與 Epoch Loss / Accuracy 輸出紀錄 |
| `report.pdf` | 發布檔名建議 | 實驗報告 |

**執行環境：** Google Colab，Tesla T4，PyTorch。

## 本週學習重點

### 1. 機器學習管線與優化基礎

- **張量與流程**：理解 1D／2D／4D（`[B, C, H, W]`）張量維度，走完資料正規化、正向傳播、損失計算（分類常用 `CrossEntropyLoss`）、反向傳播與參數更新。
- **優化器與防過擬合**：比較 SGD、Momentum 與 Adam 的收斂特性，並搭配 Dropout、權重衰減（L2 Decay）與資料增強降低過擬合。

### 2. CNN 架構與維度計算

- **卷積與池化**：以可訓練卷積核取代傳統固定濾波器，透過 `Kernel Size`、`Padding`、`Stride` 與池化層控制特徵圖尺寸與感受野。
- **工程落地視角**：從特徵圖層級理解淺層邊緣到深層語意的抽象過程，並結合虛警率、漏檢率與混淆矩陣檢視模型表現。
