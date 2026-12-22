#!/usr/bin/env python3
"""從跌倒資料集隨機抽出跌倒與一般動作影片，複製到一個資料夾給批次評估頁用。

用法（在自己的電腦上）：
    python sample_dataset.py 下載的.zip -o eval_set
    python sample_dataset.py 解壓縮後的資料夾 -o eval_set --n 100 --seed 42

輸出：
    eval_set/fall/…   抽到的跌倒影片
    eval_set/adl/…    抽到的一般動作影片
    eval_set/manifest.csv  每支影片的新檔名、原本路徑、標註

不需要先解壓縮整包：直接給 zip 只會讀出抽到的影片。zip 裡面還有 zip 也可以（例如每位受試者一個 zip）。
標註從路徑判斷（資料夾或檔名有 fall／adl／non_fall／normal 等字）。判斷不出來時腳本會列出資料夾結構，
再用 --fall 和 --adl 指定比對路徑的正規表示式，例如：--fall "/Falls?/" --adl "/ADLs?/"
同一個 --seed 每次抽到的都一樣，報告可以寫「以亂數種子 42 隨機抽樣」。
只用 Python 標準函式庫；加 --to-mp4 需要先安裝 ffmpeg。
"""
import argparse
import csv
import random
import re
import shutil
import subprocess
import sys
import tempfile
import zipfile
from collections import Counter
from pathlib import Path, PurePosixPath

VIDEO_EXT = {".mp4", ".m4v", ".mov", ".avi", ".mkv", ".webm", ".mpg", ".mpeg", ".wmv"}
BROWSER_OK = {".mp4", ".m4v", ".webm", ".mov"}
# 和網頁的 labelFromPath 相同：先比對一般動作（non_fall 裡也有 fall）
ADL_RE = re.compile(r"(^|[^a-z])(adl|adls|non[-_ ]?falls?|no[-_ ]?falls?|not[-_ ]?falls?|normal|daily|activit(y|ies)|nofall|nonfall)([^a-z]|$)", re.I)
FALL_RE = re.compile(r"(^|[^a-z])(falls?|falling|fallen|fall\d+)([^a-z]|$)|跌倒", re.I)
ADL_ZH = re.compile(r"一般|正常|日常|非跌倒|未跌倒")


EXACT_FALL = {"fall", "falls", "跌倒"}
EXACT_ADL = {"adl", "adls", "nonfall", "non_fall", "non-fall", "normal", "一般動作"}


def auto_label(path):
    parts = [p for p in re.split(r"[\\/]", path) if p]
    for d in reversed(parts[:-1]):
        d = re.sub(r"\.zip$", "", d.lower())
        if d in EXACT_ADL:
            return "adl"
        if d in EXACT_FALL:
            return "fall"
    for s in reversed(parts):
        s = re.sub(r"\.[A-Za-z0-9]+$", "", s)
        if ADL_RE.search(s) or ADL_ZH.search(s):
            return "adl"
        if FALL_RE.search(s):
            return "fall"
    return ""


class Item:
    """資料集中的一支影片：path 是顯示用的完整路徑，open() 取得內容。"""

    def __init__(self, path, opener):
        self.path, self.open = path, opener


def walk_zip(zf, prefix=""):
    for info in zf.infolist():
        if info.is_dir():
            continue
        name = info.filename
        ext = PurePosixPath(name).suffix.lower()
        full = f"{prefix}{name}"
        if ext in VIDEO_EXT:
            yield Item(full, lambda zf=zf, info=info: zf.open(info))
        elif ext == ".zip":
            # zip 裡的 zip：先寫到暫存檔（不佔記憶體）再往下找
            tmp = tempfile.TemporaryFile()
            with zf.open(info) as f:
                shutil.copyfileobj(f, tmp)
            tmp.seek(0)
            inner = zipfile.ZipFile(tmp)
            yield from walk_zip(inner, f"{full}/")


def walk_dir(root):
    for p in sorted(root.rglob("*")):
        if not p.is_file():
            continue
        ext = p.suffix.lower()
        rel = p.relative_to(root).as_posix()
        if ext in VIDEO_EXT:
            yield Item(rel, lambda p=p: open(p, "rb"))
        elif ext == ".zip":
            yield from walk_zip(zipfile.ZipFile(p), f"{rel}/")


def tree_summary(items, depth=3):
    c = Counter("/".join(PurePosixPath(i.path).parts[:depth]) for i in items)
    return "\n".join(f"  {n:5d}  {k}" for k, n in c.most_common(30))


def safe_name(path):
    s = re.sub(r"[\\/]+", "__", path)
    return re.sub(r"[^\w.\-一-鿿]+", "_", s)


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("source", type=Path, help="資料集 zip 檔或解壓縮後的資料夾")
    ap.add_argument("-o", "--out", type=Path, default=Path("eval_set"), help="輸出資料夾（預設 eval_set）")
    ap.add_argument("--n", type=int, default=100, help="每一類抽幾支（預設 100）")
    ap.add_argument("--seed", type=int, default=42, help="亂數種子（預設 42）")
    ap.add_argument("--fall", help="跌倒影片路徑的正規表示式（自動判斷不出來時用）")
    ap.add_argument("--adl", help="一般動作影片路徑的正規表示式")
    ap.add_argument("--to-mp4", action="store_true", help="用 ffmpeg 轉成瀏覽器能播的 mp4（H.264）")
    ap.add_argument("--list", action="store_true", help="只列出資料夾結構與標註統計，不複製")
    a = ap.parse_args()

    if not a.source.exists():
        sys.exit(f"找不到 {a.source}")
    src_zip = zipfile.ZipFile(a.source) if a.source.is_file() else None
    items = list(walk_zip(src_zip) if src_zip else walk_dir(a.source))
    if not items:
        sys.exit("裡面沒有影片檔")

    fall_re = re.compile(a.fall, re.I) if a.fall else None
    adl_re = re.compile(a.adl, re.I) if a.adl else None

    def label(path):
        if fall_re or adl_re:
            if adl_re and adl_re.search(path):
                return "adl"
            if fall_re and fall_re.search(path):
                return "fall"
            return ""
        return auto_label(path)

    groups = {"fall": [], "adl": [], "": []}
    for it in items:
        groups[label(it.path)].append(it)
    print(f"共 {len(items)} 支影片：跌倒 {len(groups['fall'])}、一般動作 {len(groups['adl'])}、看不出標註 {len(groups[''])}")
    exts = Counter(PurePosixPath(i.path).suffix.lower() for i in items)
    print("副檔名：" + "、".join(f"{k} {v}" for k, v in exts.most_common()))
    if a.list or not groups["fall"] or not groups["adl"]:
        print("資料夾結構（前三層，影片數）：")
        print(tree_summary(items))
        if groups[""]:
            print("看不出標註的例子：")
            for it in groups[""][:8]:
                print("  " + it.path)
        if not a.list:
            sys.exit("跌倒或一般動作有一類是 0 支，請用 --fall 和 --adl 指定比對規則後再跑一次。")
        return

    rng = random.Random(a.seed)
    picked = []
    for lab in ("fall", "adl"):
        pool = sorted(groups[lab], key=lambda i: i.path)  # 先排序，同一個種子在任何電腦上結果都相同
        if len(pool) < a.n:
            print(f"注意：{lab} 只有 {len(pool)} 支，全部都用")
        picked += [(lab, it) for it in rng.sample(pool, min(a.n, len(pool)))]

    need_mp4 = a.to_mp4
    if not need_mp4 and any(PurePosixPath(it.path).suffix.lower() not in BROWSER_OK for _, it in picked):
        print("注意：有些影片不是 mp4／webm，瀏覽器可能播不了。建議加 --to-mp4（需要 ffmpeg）。")
    if need_mp4 and not shutil.which("ffmpeg"):
        sys.exit("找不到 ffmpeg，請先安裝（Windows 可用 winget install ffmpeg），或拿掉 --to-mp4")

    a.out.mkdir(parents=True, exist_ok=True)
    rows = []
    for k, (lab, it) in enumerate(picked, 1):
        d = a.out / lab
        d.mkdir(exist_ok=True)
        name = safe_name(it.path)
        dst = d / name
        with it.open() as fsrc:
            if need_mp4:
                dst = dst.with_suffix(".mp4")
                tmp = d / ("_tmp_" + name)
                with open(tmp, "wb") as f:
                    shutil.copyfileobj(fsrc, f)
                r = subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", str(tmp), "-an", "-c:v", "libx264",
                                    "-pix_fmt", "yuv420p", "-movflags", "+faststart", str(dst)])
                tmp.unlink(missing_ok=True)
                if r.returncode:
                    print(f"轉檔失敗，略過：{it.path}")
                    continue
            else:
                with open(dst, "wb") as f:
                    shutil.copyfileobj(fsrc, f)
        rows.append({"file": dst.name, "label": lab, "source_path": it.path})
        print(f"\r{k}/{len(picked)}", end="", flush=True)
    print()
    with open(a.out / "manifest.csv", "w", newline="", encoding="utf-8-sig") as f:
        w = csv.DictWriter(f, fieldnames=["file", "label", "source_path"])
        w.writeheader()
        w.writerows(rows)
    n = Counter(r["label"] for r in rows)
    print(f"完成：{a.out}（跌倒 {n['fall']}、一般動作 {n['adl']}，亂數種子 {a.seed}）")
    print("下一步：打開網站的 /batch 頁，按「選資料夾」選這個資料夾。")


if __name__ == "__main__":
    main()
