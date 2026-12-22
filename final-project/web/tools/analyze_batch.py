#!/usr/bin/env python3
"""讀批次評估頁匯出的 CSV，算出每個模型的偵測率、誤報率、判定時間，畫混淆矩陣與比較圖。

用法：
    pip install matplotlib
    python analyze_batch.py fall-batch-XXXX.csv -o results
    python analyze_batch.py a.csv b.csv -o results     # 分幾次跑的 CSV 可以一起讀，重複的列以後面的為準

輸出（results 資料夾）：
    summary.csv               每個模型一列的數字，可貼進報告表格
    summary.md                同一張表的 Markdown 版
    confusion_matrices.png    每個模型的混淆矩陣
    compare_rates.png         偵測率、誤報率、準確率、F1 比較
    compare_time.png          平均判定時間與每格運算時間比較
    errors.csv                跑失敗的影片（有的話）

名詞：
    偵測率 Recall（Sensitivity）＝ 跌倒影片中偵測到的比例 TP / (TP + FN)
    誤報率 FPR ＝ 一般動作影片中被判定跌倒的比例 FP / (FP + TN)
    特異度 Specificity ＝ 1 − 誤報率
    精確率 Precision ＝ 判定跌倒的影片中真的是跌倒的比例 TP / (TP + FP)
    F1 ＝ 偵測率與精確率的調和平均
    平均判定時間 ＝ 偵測到的跌倒影片中，第一次判定跌倒的影片時間（秒）
"""
import argparse
import csv
import math
import sys
from pathlib import Path

ORDER = ["mp-lite", "mp-full", "mp-heavy", "movenet-multi", "movenet-thunder", "yolov8n-pose", "yolov8s-pose", "rtmo-s", "rtmo-m"]


def read_rows(paths):
    rows = {}
    for p in paths:
        with open(p, newline="", encoding="utf-8-sig") as f:
            for r in csv.DictReader(f):
                rows[(r["model_id"], r["path"])] = r
    return list(rows.values())


def wilson(k, n, z=1.96):
    """比例的 95% 信賴區間（Wilson），樣本少時比常態近似可靠"""
    if not n:
        return (math.nan, math.nan)
    p = k / n
    d = 1 + z * z / n
    c = (p + z * z / (2 * n)) / d
    h = z * math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / d
    return (c - h, c + h)


def div(a, b):
    return a / b if b else math.nan


def summarize(rows):
    models = {}
    for r in rows:
        m = models.setdefault(r["model_id"], {"model": r["model"], "backend": set(), "tp": 0, "fn": 0, "fp": 0, "tn": 0,
                                               "unlabeled": 0, "errors": 0, "t": [], "ms": []})
        if r.get("backend"):
            m["backend"].add(r["backend"])
        if r.get("error"):
            m["errors"] += 1
            continue
        det = r["detected"] == "1"
        if r.get("ms_per_frame"):
            m["ms"].append(float(r["ms_per_frame"]))
        if r["label"] == "fall":
            if det:
                m["tp"] += 1
                if r.get("first_s"):
                    m["t"].append(float(r["first_s"]))
            else:
                m["fn"] += 1
        elif r["label"] == "adl":
            m["fp" if det else "tn"] += 1
        else:
            m["unlabeled"] += 1
    out = []
    ids = [i for i in ORDER if i in models] + sorted(i for i in models if i not in ORDER)
    for mid in ids:
        m = models[mid]
        tp, fn, fp, tn = m["tp"], m["fn"], m["fp"], m["tn"]
        rec, far = div(tp, tp + fn), div(fp, fp + tn)
        prec = div(tp, tp + fp)
        f1 = div(2 * prec * rec, prec + rec) if not (math.isnan(prec) or math.isnan(rec)) else math.nan
        t = m["t"]
        out.append({
            "model_id": mid, "model": m["model"], "backend": "/".join(sorted(m["backend"])),
            "n": tp + fn + fp + tn, "TP": tp, "FN": fn, "FP": fp, "TN": tn,
            "recall": rec, "recall_lo": wilson(tp, tp + fn)[0], "recall_hi": wilson(tp, tp + fn)[1],
            "far": far, "far_lo": wilson(fp, fp + tn)[0], "far_hi": wilson(fp, fp + tn)[1],
            "specificity": div(tn, fp + tn), "precision": prec, "f1": f1, "accuracy": div(tp + tn, tp + fn + fp + tn),
            "mean_t": sum(t) / len(t) if t else math.nan,
            "median_t": sorted(t)[len(t) // 2] if t else math.nan,
            "ms_per_frame": sum(m["ms"]) / len(m["ms"]) if m["ms"] else math.nan,
            "errors": m["errors"], "unlabeled": m["unlabeled"],
        })
    return out


def fmt(v, pct=False, nd=2):
    if v is None or (isinstance(v, float) and math.isnan(v)):
        return "—"
    return f"{v * 100:.1f}%" if pct else f"{v:.{nd}f}"


def pick_font(plt):
    """有中文字型就用中文標籤，沒有就用英文，避免圖上變成方塊"""
    from matplotlib import font_manager
    have = {f.name for f in font_manager.fontManager.ttflist}
    for name in ["Microsoft JhengHei", "Noto Sans CJK TC", "Noto Sans TC", "PingFang TC", "Heiti TC", "Noto Sans CJK JP", "Microsoft YaHei", "SimHei"]:
        if name in have:
            plt.rcParams["font.family"] = name
            plt.rcParams["axes.unicode_minus"] = False
            return True
    return False


def plots(summary, out):
    import matplotlib
    matplotlib.use("Agg")
    import matplotlib.pyplot as plt
    import numpy as np
    zh = pick_font(plt)
    L = (lambda a, b: a) if zh else (lambda a, b: b)
    names = [s["model"] for s in summary]
    x = np.arange(len(summary))

    # 混淆矩陣
    n = len(summary)
    cols = min(3, n)
    rows_ = math.ceil(n / cols)
    fig, axes = plt.subplots(rows_, cols, figsize=(3.6 * cols, 3.3 * rows_), squeeze=False)
    for ax in axes.flat[n:]:
        ax.axis("off")
    for ax, s in zip(axes.flat, summary):
        mat = np.array([[s["TP"], s["FN"]], [s["FP"], s["TN"]]])
        tot = mat.sum(axis=1, keepdims=True)
        frac = np.divide(mat, tot, out=np.zeros_like(mat, dtype=float), where=tot > 0)
        ax.imshow(frac, cmap="Blues", vmin=0, vmax=1)
        for i in range(2):
            for j in range(2):
                ax.text(j, i, f"{mat[i, j]}\n{frac[i, j] * 100:.0f}%", ha="center", va="center",
                        color="white" if frac[i, j] > 0.6 else "black", fontsize=10)
        ax.set_xticks([0, 1], [L("判定跌倒", "Pred fall"), L("判定正常", "Pred normal")])
        ax.set_yticks([0, 1], [L("真跌倒", "True fall"), L("一般動作", "True ADL")])
        ax.set_title(s["model"], fontsize=10)
    fig.suptitle(L("各模型混淆矩陣（立即判定）", "Confusion matrix per model (instant mode)"))
    fig.tight_layout()
    fig.savefig(out / "confusion_matrices.png", dpi=200)
    plt.close(fig)

    # 比例比較
    metrics = [("recall", L("偵測率", "Recall")), ("far", L("誤報率", "False alarm rate")),
               ("accuracy", L("準確率", "Accuracy")), ("f1", "F1")]
    w = 0.2
    fig, ax = plt.subplots(figsize=(max(8, 1.1 * n + 3), 4.5))
    for k, (key, lab) in enumerate(metrics):
        vals = [s[key] * 100 if not math.isnan(s[key]) else 0 for s in summary]
        bars = ax.bar(x + (k - 1.5) * w, vals, w, label=lab)
        tops = list(vals)
        if key in ("recall", "far"):
            lo = [max(0, (s[key] - s[key + "_lo"]) * 100) if not math.isnan(s[key + "_lo"]) else 0 for s in summary]
            hi = [max(0, (s[key + "_hi"] - s[key]) * 100) if not math.isnan(s[key + "_hi"]) else 0 for s in summary]
            ax.errorbar(x + (k - 1.5) * w, vals, yerr=[lo, hi], fmt="none", ecolor="#333", capsize=2, lw=0.8)
            tops = [v + h for v, h in zip(vals, hi)]
        for b, v, top in zip(bars, vals, tops):
            ax.text(b.get_x() + b.get_width() / 2, top + 1, f"{v:.0f}", ha="center", fontsize=7)
    ax.set_xticks(x, names, rotation=25, ha="right")
    ax.set_ylim(0, 115)
    ax.set_ylabel("%")
    ax.set_title(L("各模型表現比較（誤差線為 95% 信賴區間）", "Model comparison (error bars: 95% CI)"))
    ax.legend(ncol=4, fontsize=8, loc="upper center")
    fig.tight_layout()
    fig.savefig(out / "compare_rates.png", dpi=200)
    plt.close(fig)

    # 時間比較
    fig, (a1, a2) = plt.subplots(1, 2, figsize=(max(10, 1.3 * n + 4), 4))
    a1.bar(x, [0 if math.isnan(s["mean_t"]) else s["mean_t"] for s in summary], color="#4c9be8")
    a1.set_xticks(x, names, rotation=25, ha="right")
    a1.set_ylabel(L("秒", "s"))
    a1.set_title(L("平均判定時間（影片時間）", "Mean time to detection (video time)"))
    a2.bar(x, [0 if math.isnan(s["ms_per_frame"]) else s["ms_per_frame"] for s in summary], color="#f2944a")
    a2.set_xticks(x, names, rotation=25, ha="right")
    a2.set_ylabel("ms")
    a2.set_title(L("每格運算時間（這台電腦）", "Inference time per frame (this PC)"))
    fig.tight_layout()
    fig.savefig(out / "compare_time.png", dpi=200)
    plt.close(fig)


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("csv", nargs="+", type=Path, help="批次評估頁匯出的 CSV")
    ap.add_argument("-o", "--out", type=Path, default=Path("results"), help="輸出資料夾（預設 results）")
    ap.add_argument("--no-plot", action="store_true", help="只算數字，不畫圖")
    a = ap.parse_args()

    rows = read_rows(a.csv)
    if not rows:
        sys.exit("CSV 裡沒有資料")
    a.out.mkdir(parents=True, exist_ok=True)
    summary = summarize(rows)

    keys = ["model_id", "model", "backend", "n", "TP", "FN", "FP", "TN", "recall", "recall_lo", "recall_hi", "far", "far_lo", "far_hi",
            "specificity", "precision", "f1", "accuracy", "mean_t", "median_t", "ms_per_frame", "errors", "unlabeled"]
    with open(a.out / "summary.csv", "w", newline="", encoding="utf-8-sig") as f:
        w = csv.DictWriter(f, fieldnames=keys)
        w.writeheader()
        for s in summary:
            w.writerow({k: (round(v, 4) if isinstance(v, float) and not math.isnan(v) else ("" if isinstance(v, float) else v)) for k, v in s.items()})

    head = "| 模型 | 影片數 | 偵測率 | 誤報率 | 準確率 | F1 | 平均判定時間 | 每格運算 |\n|---|---|---|---|---|---|---|---|\n"
    lines = [f"| {s['model']} | {s['n']} | {fmt(s['recall'], True)} ({s['TP']}/{s['TP'] + s['FN']}) | {fmt(s['far'], True)} ({s['FP']}/{s['FP'] + s['TN']}) | "
             f"{fmt(s['accuracy'], True)} | {fmt(s['f1'])} | {fmt(s['mean_t'])} 秒 | {fmt(s['ms_per_frame'], nd=0)} ms |" for s in summary]
    md = head + "\n".join(lines) + "\n"
    (a.out / "summary.md").write_text(md, encoding="utf-8")
    print(md)

    errs = [r for r in rows if r.get("error")]
    if errs:
        with open(a.out / "errors.csv", "w", newline="", encoding="utf-8-sig") as f:
            w = csv.DictWriter(f, fieldnames=list(errs[0].keys()))
            w.writeheader()
            w.writerows(errs)
        print(f"有 {len(errs)} 筆跑失敗，列在 errors.csv")
    unl = sum(s["unlabeled"] for s in summary)
    if unl:
        print(f"有 {unl} 筆看不出標註（label 欄空白），沒有算進偵測率與誤報率")

    if not a.no_plot:
        try:
            plots(summary, a.out)
            print(f"圖已存到 {a.out}：confusion_matrices.png、compare_rates.png、compare_time.png")
        except ImportError:
            print("沒有安裝 matplotlib，只輸出數字。要畫圖請先 pip install matplotlib")


if __name__ == "__main__":
    main()
