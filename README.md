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
| 練習 1012 | 影像資料蒐集、標註與 YOLO 資料集 | 自建 coffee_mug 資料集（YOLO 格式）；附課程教材 | [practice/1012-image-dataset-yolo](practice/1012-image-dataset-yolo) |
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
