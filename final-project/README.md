# 期末專題：跌倒偵測識別

**第六組｜指導教授：張志宏 教授**

用一般鏡頭在瀏覽器裡即時偵測畫面中每個人的 17 個關節，判斷是否跌倒，並用兩段式警報減少誤報。所有影像都在使用者的裝置上運算，不會上傳。

- **線上成果網頁：** https://pose-detector-six.vercel.app
- **網頁程式：** [`web/`](web)（純前端，HTML／CSS／JavaScript）
- **報告與簡報：** [`docs/`](docs)

## 系統流程

1. 影像輸入：鏡頭、影片或照片
2. 姿勢估計：9 種模型可選（MediaPipe、MoveNet、YOLOv8-pose、RTMO），統一成 COCO 17 個關節
3. 跌倒判斷：5 條關鍵點規則＋坐、蹲過濾
4. 兩段式警報：疑似跌倒 → 小聲提醒 → 大聲警報；舉手、站起來、有人協助可解除
5. 事件紀錄：截圖、回放、標記與統計

## 實驗結果（2,017 部影片 × 9 種模型）

| 模型 | 準確率 | 召回率 | 特異度 | F1 |
| --- | --- | --- | --- | --- |
| YOLOv8s-pose | **81.06%** | **66.80%** | 95.08% | **77.76%** |
| RTMO-s | 79.62% | 61.80% | **97.15%** | 75.05% |
| MediaPipe Full | 79.08% | 61.00% | 96.85% | 74.30% |
| MoveNet MultiPose | 76.90% | 57.50% | 95.97% | 71.16% |

完整 9 個模型的結果見報告。資料集：Ivan Ursul (2025), Video-Based Fall Detection Dataset (v2), Figshare, CC BY 4.0。

<img src="../docs/images/fp-confusion-9models.png" width="640">
