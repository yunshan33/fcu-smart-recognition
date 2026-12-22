# YOLOv8-pose 模型檔（測試中）

| 檔案 | 原始權重 | 參數量 |
| --- | --- | --- |
| `yolov8n-pose.onnx` | https://github.com/ultralytics/assets/releases/download/v8.3.0/yolov8n-pose.pt | 3.3 M |
| `yolov8s-pose.onnx` | https://github.com/ultralytics/assets/releases/download/v8.3.0/yolov8s-pose.pt | 11.6 M |

- 權重由 Ultralytics 發布，授權為 **AGPL-3.0**。
- 用 `ultralytics==8.3.40` 匯出：`model.export(format="onnx", imgsz=640, opset=17, simplify=True, dynamic=False)`，未做其他修改。
- 輸入 `images` [1, 3, 640, 640]（RGB、0–1、灰色 114 letterbox）；輸出 `output0` [1, 56, 8400]。
