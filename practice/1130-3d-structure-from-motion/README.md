# 11/30 2D 運動反推 3D 結構、姿態估計與視覺里程計

`第三週3D Structure from 2D Motion.pdf`：整理 11/30 雲端課堂教材與實作脈絡，涵蓋 2D 座標轉換雅可比矩陣、相機姿態估計、棋盤格標定、SIFT 特徵匹配與單目視覺里程計（Monocular Visual Odometry）。

## 課程與作業檔案（雲端硬碟：[1130上課資料](https://drive.google.com/drive/folders/1mcNRyNZvGZEP9dIVskq9eLXw7CWmUpUA)）

| 檔案名稱 | 類型 | 內容說明 |
| --- | --- | --- |
| `第三週3D Structure from 2D Motion.pdf` | 教材簡報 | 平移／歐幾里得／相似／仿射／投影轉換 Jacobian、相機投影矩陣 $P = K[R \mid t]$、棋盤格角點偵測、SIFT 特徵匹配、RANSAC、單目視覺里程計與 Bundle Adjustment 講義 |

## 本週學習重點

### 1. 幾何轉換與相機姿態估計

- **2D 座標轉換與 Jacobian**：掌握平移、歐幾里得、相似、仿射與投影轉換的參數化與雅可比矩陣 $J$，作為影像對齊與非線性最佳化基礎。
- **內外參與 PnP 姿態估計**：由投影關係 $x = K[R \mid t]X$ 區分內參 $K$ 與外參 $(R, t)$，並透過已知 3D–2D 對應求解 PnP（Perspective-n-Point）相機姿態。

### 2. 特徵重建與單目視覺里程計

- **SIFT 特徵與 RANSAC 篩選**：提取尺度與旋轉不變特徵點並建立對應，利用 RANSAC 剔除誤配，支援多視角 3D 重建與紋理貼圖。
- **單目 VO 與漂移抑制**：以 Essential Matrix 分解初始化雙視角相對位姿，透過三角化與 PnP 遞迴追蹤軌跡，並以 Global／Windowed Bundle Adjustment 抑制累積漂移（Drift）。
