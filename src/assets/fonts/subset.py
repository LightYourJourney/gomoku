#!/usr/bin/env python3
"""裁出标题用的思源宋体子集：`title-serif.woff2` 与它的清单 `title-serif.json`。

什么时候要重跑：`title-font.test.ts` 红了——说明某个标题里出现了子集里没有的字
（新增一节课、一道题、一个页面标题）。重跑之后把三个产物一起提交。

用法（fonttools 与 brotli 不是项目依赖，装在仓库外的虚拟环境里即可）：

    python3 -m venv ~/.venvs/fonttools && ~/.venvs/fonttools/bin/pip install fonttools brotli
    ~/.venvs/fonttools/bin/python src/assets/fonts/subset.py --source <SourceHanSerif-SemiBold.ttc 或 SourceHanSerifSC-SemiBold.otf>

字源：Adobe 的 Source Han Serif（思源宋体）SemiBold，SIL OFL 1.1。它带保留字名 `Source`，
所以裁出来的文件在自己的 name 表里改叫 `Gomoku Lab Title`，不再自称 Source Han Serif
（OFL 第 3 条）；授权全文在同目录的 `OFL.txt`。
"""
from __future__ import annotations

import argparse
import hashlib
import json
import re
from pathlib import Path

from fontTools import subset
from fontTools.ttLib import TTCollection, TTFont

HERE = Path(__file__).resolve().parent
SRC = HERE.parent.parent
FAMILY = "Gomoku Lab Title"
SC_FACE = "Source Han Serif SC SemiBold"

# 与 `title-font.test.ts` 的取字规则保持一致——那边是裁判，这边漏了它会红。
ALWAYS = (
    "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789"
    " .,:;!?-/()[]+·—…、，。：；！？（）「」《》"
)
HAN = re.compile(r"[一-鿿]")


def strip_comments(text: str) -> str:
    text = re.sub(r"/\*.*?\*/", "", text, flags=re.S)
    return re.sub(r"(?m)^\s*//.*$", "", text)


def title_text() -> str:
    parts: list[str] = [ALWAYS]
    # 课名与题名（步骤标题一并带上，量很小）
    for name in ("learn/lessons.ts", "learn/puzzles.ts"):
        parts += re.findall(r"title:\s*'([^']+)'", (SRC / name).read_text("utf-8"))
    # 终局结论的全部措辞
    parts.append(strip_comments((SRC / "features/battle/status.ts").read_text("utf-8")))
    # 写死在组件里的一级标题、PageHeader 的 title、字标
    for path in sorted(SRC.rglob("*.tsx")):
        if ".test." in path.name:
            continue
        text = path.read_text("utf-8")
        parts += re.findall(r"<h1[^>]*>([^<{]+)</h1>", text)
        parts += re.findall(r"<PageHeader[^>]*?\btitle=\"([^\"]+)\"", text, flags=re.S)
        parts += re.findall(r"data-title-font[^>]*>\s*([^<{]+?)\s*<", text)
    return "".join(parts)


def needed_chars() -> str:
    text = title_text()
    chars = set(HAN.findall(text)) | set(ALWAYS)
    return "".join(sorted(chars))


def open_source(path: Path) -> TTFont:
    if path.suffix.lower() == ".ttc":
        for font in TTCollection(str(path)).fonts:
            if font["name"].getDebugName(4) == SC_FACE:
                return font
        raise SystemExit(f"{path} 里没有 {SC_FACE}")
    return TTFont(str(path))


def rename(font: TTFont) -> None:
    name = font["name"]
    keep = {0, 13, 14}  # 版权、授权说明、授权网址原样保留
    name.names = [record for record in name.names if record.nameID in keep]
    for name_id, value in ((1, FAMILY), (2, "Regular"), (3, f"{FAMILY} subset"), (4, FAMILY), (6, "GomokuLabTitle")):
        name.setName(value, name_id, 3, 1, 0x409)
    if "CFF " in font:
        cff = font["CFF "].cff
        cff.fontNames = ["GomokuLabTitle"]
        top = cff.topDictIndex[0]
        for attr in ("FullName", "FamilyName"):
            if hasattr(top, attr):
                setattr(top, attr, FAMILY)


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--source", required=True, type=Path)
    args = parser.parse_args()

    chars = needed_chars()
    font = open_source(args.source)
    version = font["name"].getDebugName(5)

    options = subset.Options()
    options.flavor = "woff2"
    options.layout_features = ["kern"]
    # 竖排用的表横排标题用不上
    options.drop_tables += ["vhea", "vmtx", "VORG", "BASE"]
    options.name_IDs = ["*"]
    options.notdef_outline = True
    options.desubroutinize = True
    subsetter = subset.Subsetter(options)
    subsetter.populate(text=chars)
    subsetter.subset(font)
    rename(font)

    missing = [char for char in chars if ord(char) not in font.getBestCmap()]
    if missing:
        raise SystemExit(f"字源里没有这些字：{''.join(missing)}")

    out = HERE / "title-serif.woff2"
    font.flavor = "woff2"
    # 不重写 `head.modified`：同一份字源、同一批字，裁出来的文件逐字节相同，清单里的 sha256 才有意义
    font.recalcTimestamp = False
    font.save(str(out))
    data = out.read_bytes()
    manifest = {
        "family": FAMILY,
        "source": f"Source Han Serif SC SemiBold（{version}）",
        "license": "SIL Open Font License 1.1，见 OFL.txt",
        "bytes": len(data),
        "sha256": hashlib.sha256(data).hexdigest(),
        "chars": chars,
    }
    (HERE / "title-serif.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", "utf-8")
    print(f"{out.name}: {len(data)} B，{len(chars)} 个字")


if __name__ == "__main__":
    main()
