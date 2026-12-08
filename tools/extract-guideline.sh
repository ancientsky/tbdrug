#!/usr/bin/env bash
# 把指引 PDF 轉成純文字，供 tools/verify-rules.mjs 比對規則的原句與章節。
# 用法：tools/extract-guideline.sh <PDF 資料夾> <版次代碼>     例：tools/extract-guideline.sh raw TW-TB-7
# 需要 pdftotext（poppler-utils）。輸出到 raw/text/<版次代碼>/，請一併提交。
set -euo pipefail
src="${1:?請指定 PDF 資料夾}"; ed="${2:?請指定版次代碼，例如 TW-TB-8}"
out="$(dirname "$0")/../raw/text/$ed"; mkdir -p "$out"
for f in "$src"/[0-9]*.pdf; do
  pdftotext -enc UTF-8 "$f" "$out/$(basename "$f" .pdf).txt" 2>/dev/null || echo "無法轉換（不是有效的 PDF）：$f" >&2
done
find "$out" -name '*.txt' -size -200c -delete   # 無文字層的檔案（例如只有連結的章節）不保留
ls "$out" | wc -l
