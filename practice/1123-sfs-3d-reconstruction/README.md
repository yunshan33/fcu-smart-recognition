# 11/23 影像特徵、立體視覺與 3D 重建

`簡妘珊_愛因斯坦.png`、`簡妘珊_月球表面.png`、`作業3.png`：整理 11/23 雲端課堂教材與實作成果，涵蓋基礎矩陣／特徵匹配、影像處理與 3D 表面重建練習。

## 課程與作業檔案（雲端硬碟：[1123上課資料](https://drive.google.com/drive/folders/1NticclvsqY9ZUV0ExQhKtTej1xJTILIs)）

| 檔案名稱 | 類型 | 內容說明 |
| --- | --- | --- |
| `第二週Compute Fundamental Matrix.pdf` | 教材簡報 | 基礎矩陣估計、RANSAC 離群點剔除、CNN（ResNet-18）特徵匹配流程、BRDF 與 Shape from Shading 3D 重建講義 |
| `作業3.png` | 作業截圖 | 11/23 課堂作業 3 成果畫面 |
| `簡妘珊_愛因斯坦.png` | 實作影像 | 愛因斯坦影像處理／辨識練習輸出（含學號與姓名標註，上傳前建議留意個資） |
| `簡妘珊_月球表面.png` | 實作影像 | 月球隕石坑 3D Shape from Shading（SFS & Frankot-Chellappa DEM）重建結果（含法線場、等高線、剖面圖與 3D 模型） |

## 本週學習重點

### 1. 對極幾何與特徵匹配

- **基礎矩陣與 RANSAC**：在至少 8 對匹配點條件下估計基礎矩陣 $F$，並透過 RANSAC 剔除誤配離群點，建立雙視角幾何約束。
- **深度特徵匹配銜接**：結合 CNN（如 ResNet-18）特徵提取與匹配流程，提升視角變化或紋理較弱場景的對應穩定度。

### 2. 光照模型與 3D 表面重建

- **反射與著色模型**：理解 BRDF 與 Phong 漫反射／鏡面反射組成，掌握影像亮度與表面法線之間的物理關係。
- **Shape from Shading（SFS）**：由單張衛星影像反推法線場（Normal Map），並搭配 Frankot-Chellappa 積分重建 DEM 等高線、剖面與 3D 地形。
