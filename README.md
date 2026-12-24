<div align="center">

# 智慧辨識檢測與應用 · 課程作品集

**逢甲大學 115 學年度第 1 學期｜電機三甲｜簡妘珊**

作業程式、課堂練習與期末專題（跌倒偵測識別）

[![Python](https://img.shields.io/badge/Python-3.10+-3776AB?logo=python&logoColor=white)](#)
[![PyTorch](https://img.shields.io/badge/PyTorch-CNN-EE4C2C?logo=pytorch&logoColor=white)](#)
[![Google Colab](https://img.shields.io/badge/Colab-T4%20GPU-F9AB00?logo=googlecolab&logoColor=white)](#)
[![YOLO](https://img.shields.io/badge/Ultralytics-YOLO-111F68)](#)
[![JavaScript](https://img.shields.io/badge/JavaScript-Web%20App-F7DF1E?logo=javascript&logoColor=black)](final-project/web)
[![Live Demo](https://img.shields.io/badge/Demo-pose--detector--six.vercel.app-000000?logo=vercel&logoColor=white)](https://pose-detector-six.vercel.app)

<img src="docs/images/fall-detection-og.png" width="720" alt="跌倒偵測系統畫面">

</div>

## 目錄

| 類別 | 內容 | 重點成果 | 連結 |
| --- | --- | --- | --- |
| 作業 1 | CNN 參數調整（Fashion-MNIST） | Train Loss=0.0551 , Train Acc=97.92% , Val Acc=92.81% ；附課程教材 | [homework/hw1-cnn-fashion-mnist](homework/hw1-cnn-fashion-mnist) |
| 作業 2 | 工地安全檢查 CNN（安全帽辨識＋電子圍籬） | Loss=0.0473 , Acc=98.76% ；附課程教材 | [homework/hw2-construction-safety-cnn](homework/hw2-construction-safety-cnn) |
| 練習 0921 | GPU 環境與 YOLO 物件偵測入門 | Colab T4 跑 YOLO 偵測、OpenCV 影像處理；附課程教材 | [practice/0921-gpu-yolo-intro](practice/0921-gpu-yolo-intro) |
| 練習 1012 | 影像資料蒐集、標註與 YOLO 資料集 | (資料整理)；附課程教材 | [practice/1012-image-dataset-yolo](practice/1012-image-dataset-yolo) |
| 期末專題 | 跌倒偵測識別（瀏覽器端姿勢估計） | 9 種模型 × 2,017 部影片評估，F1 最高 77.76% | [final-project](final-project) |
## 目錄

| 類別 | 內容 | 重點成果 | 連結 |
| --- | --- | --- | --- |
| 作業 1 | CNN 參數調整（Fashion-MNIST）（1019） | Train Loss=0.0551 , Train Acc=97.92% , Val Acc=92.81% ；含 Colab 操作手冊、Epoch 5 Acc=96.60% 驗證截圖與混淆矩陣；附課程教材 | [homework/hw1-cnn-fashion-mnist](homework/hw1-cnn-fashion-mnist) |
| 作業 2 | 工地安全檢查 CNN（安全帽辨識＋電子圍籬）（1102） | Loss=0.0473 , Acc=98.76% ；ResNet-18 遷移學習微調（11.18M 參數）、1,416 張圖安全帽辨識與電子圍籬警報；附課程教材 | [homework/hw2-construction-safety-cnn](homework/hw2-construction-safety-cnn) |
| 練習 0921 | GPU 環境與 YOLO 物件偵測入門 | Colab T4 跑 YOLO 偵測、OpenCV 影像處理；附課程教材 | [practice/0921-gpu-yolo-intro](practice/0921-gpu-yolo-intro) |
| 練習 1005 | 從影像辨識到 AI Agent | Perceptron 訓練／推論腳本實作、影像辨識心得簡報；附課程教材 | [practice/1005-perceptron-ai-agent](practice/1005-perceptron-ai-agent) |
| 練習 1012 | 影像資料蒐集與標註實務 | 爬蟲批次下載、MD5 去重、YOLO 格式轉換與資料增強（Albumentations）及 `data.yaml` 封裝；附兩份 Colab 實作與第六週作業簡報 | [practice/1012-image-dataset-yolo](practice/1012-image-dataset-yolo) |
| 練習 1116 | MATLAB Onramp 基礎訓練與課程實作 | 完成 MATLAB Onramp 認證（100% 完課證書）；附實作壓縮檔與照片 | [practice/1116-matlab-onramp](practice/1116-matlab-onramp) |
| 練習 1123 | Compute Fundamental Matrix、基礎矩陣、BRDF 與 3D 表面重建 | Fundamental Matrix、RANSAC、BRDF、月球隕石坑 SFS 3D 重建圖與作業 3 成果；附課程教材 | [practice/1123-sfs-3d-reconstruction](practice/1123-sfs-3d-reconstruction) |
| 練習 1130 | 3D Structure from 2D Motion 、2D 運動估計 3D 結構（SfM / 視覺里程計）| 相機標定、單目視覺里程計（Visual Odometry）與 SIFT / SfM 多視角重建；附課程教材 | [practice/1130-3d-structure-from-motion](practice/1130-3d-structure-from-motion) |
| 練習 1207 | 影像定位（子題四智慧辨識自駕車定位教材） | GNSS/INS/UWB 定位概述、MATLAB 相機工具箱安裝與影像拼接；附課程教材 | [practice/1207-vehicle-localization-stitching](practice/1207-vehicle-localization-stitching) |
| 練習 1214 | 智慧辨識檢測與應用（子題四智慧辨識 UAV 定位教材） | SuperGlue 特徵匹配、無 GPS 視覺定位（PnP）與 WGS84/TWD97 座標轉換實作；附課程教材 | [practice/1214-uav-pnp-localization](practice/1214-uav-pnp-localization) |
| 期末專題 | 跌倒偵測識別（瀏覽器端姿勢估計） | 9 種模型 × 2,017 部影片評估，F1 最高 77.76% | [final-project](final-project) |


## 期末專題：跌倒偵測識別

用一般鏡頭在瀏覽器裡即時偵測每個人的 17 個關節，用 5 條關鍵點規則判斷跌倒，再用兩段式警報減少誤報。影像都在使用者的裝置上運算，不會上傳。

- **線上成果網頁：** https://pose-detector-six.vercel.app
- **網頁程式：** [final-project/web](final-project/web)
- **報告與簡報：** [final-project/docs](final-project/docs)

| 9 種模型的混淆矩陣 | F1-score 比較 |
| --- | --- |
| <img src="docs/images/fp-confusion-9models.png" width="420"> | <img src="docs/images/fp-f1.png" width="420"> |

## 作業成果一覽

（把作業的結果圖放到 `docs/images/`，再用 `![說明](docs/images/檔名.png)` 插在這裡）

## 資料夾結構

```
fcu-smart-recognition/
├── homework/                 作業
│   ├── hw1-cnn-fashion-mnist/        CNN 參數調整（Fashion-MNIST）
│   └── hw2-construction-safety-cnn/  工地安全檢查 CNN
├── practice/                 課堂練習
│   ├── 0921-gpu-yolo-intro/          GPU 與 YOLO 入門
│   └── 1012-image-dataset-yolo/      影像蒐集、標註與資料集
├── final-project/            期末專題：跌倒偵測識別
│   ├── web/                          成果網頁程式（純前端）
│   └── docs/                         報告、簡報、海報
└── docs/images/              README 用的圖片
```

## 怎麼執行

- **Notebook（.ipynb）：** 在 GitHub 打開檔案後，把網址的 `github.com` 換成 `githubtocolab.com` 就能直接在 Colab 開啟；執行階段選 **T4 GPU**。
- **成果網頁：** 直接開 [線上網址](https://pose-detector-six.vercel.app)，或在 `final-project/web` 執行 `npx serve .` 本機開啟（模型檔需另外下載，見該資料夾說明）。

## 授權與資料來源

- `final-project/web/` 以 [AGPL-3.0](final-project/web/LICENSE) 授權（內含 AGPL-3.0 的 YOLOv8 模型）。
- 其餘作業與練習程式為課程作業，僅供學習參考。
- 資料集：[Fashion-MNIST](https://github.com/zalandoresearch/fashion-mnist)（MIT）、[Ultralytics Construction-PPE](https://docs.ultralytics.com/datasets/detect/construction-ppe/)（AGPL-3.0）、Ivan Ursul (2025) [Video-Based Fall Detection Dataset](https://doi.org/10.6084/m9.figshare.28596332.v2)（CC BY 4.0）。資料集影像不放在本 repo。
