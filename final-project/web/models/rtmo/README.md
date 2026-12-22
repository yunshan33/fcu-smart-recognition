# RTMO-s 模型檔

| 檔案 | 模型 | 原始來源 |
| --- | --- | --- |
| `rtmo-s.onnx` | RTMO-s（body7 訓練，640×640） | https://download.openmmlab.com/mmpose/v1/projects/rtmo/onnx_sdk/rtmo-s_8xb32-600e_body7-640x640-dac2bf74_20231211.zip 內的 `end2end.onnx` |

- OpenMMLab MMPose 發布，授權為 Apache License 2.0。
- 檔案未修改，只改了檔名。
- 輸入 `input` [1, 3, 640, 640]：等比縮放後放在左上角、其餘補灰色 114，BGR 順序，數值 0–255（不正規化）。
- 輸出 `dets` [1, N, 5]（x1, y1, x2, y2, 分數）與 `keypoints` [1, N, 17, 3]（x, y, 分數），座標為 640×640 輸入上的像素。
