#!/usr/bin/env bash
# Forge Gate · Termux 安装脚本
# 用法：
#   bash install-termux.sh                          # 自动找 ~/SillyTavern，源用当前目录
#   bash install-termux.sh ~/SillyTavern            # 指定 ST 目录
#   bash install-termux.sh ~/SillyTavern ~/storage/downloads/forge-gate-v1.0.0.zip
set -euo pipefail

EXT_NAME="forge-gate"
ST_DIR="${1:-$HOME/SillyTavern}"
SRC="${2:-$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)}"

echo "== Forge Gate 安装 =="
echo "SillyTavern: $ST_DIR"
echo "源:          $SRC"

# 1. 校验 ST 目录
if [ ! -d "$ST_DIR/public/scripts/extensions" ]; then
    echo "✗ 找不到 $ST_DIR/public/scripts/extensions"
    echo "  请确认 SillyTavern 路径，或用：bash install-termux.sh /path/to/SillyTavern"
    exit 1
fi

# 2. 解压 / 定位源目录
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

if [ -f "$SRC" ]; then
    echo "  解压 zip…"
    unzip -q "$SRC" -d "$WORK"
    SRC_DIR="$WORK/$EXT_NAME"
elif [ -d "$SRC/$EXT_NAME" ]; then
    SRC_DIR="$SRC/$EXT_NAME"
elif [ -f "$SRC/manifest.json" ]; then
    SRC_DIR="$SRC"
else
    echo "✗ 源里找不到 $EXT_NAME 目录或 manifest.json"
    exit 1
fi

if [ ! -f "$SRC_DIR/manifest.json" ]; then
    echo "✗ $SRC_DIR 下没有 manifest.json，不是合法的 ST 扩展"
    exit 1
fi

# 3. 备份已有版本
DEST="$ST_DIR/public/scripts/extensions/third-party/$EXT_NAME"
if [ -d "$DEST" ]; then
    BAK="${DEST}.bak.$(date +%Y%m%d%H%M%S)"
    echo "  发现旧版本，备份到 $(basename "$BAK")"
    mv "$DEST" "$BAK"
fi

# 4. 安装（不带 tests 目录，省空间）
mkdir -p "$DEST"
cp -r "$SRC_DIR"/. "$DEST"/
rm -rf "$DEST/tests"
rm -f "$DEST/install-termux.sh" "$DEST/install-windows.ps1"

echo "✓ 已安装到 $DEST"
ls "$DEST"

cat <<'EOT'

== 最后一步：重启 SillyTavern 进程 ==
扩展列表只在启动时扫描，刷新网页无效。

  在跑 ST 的终端按 Ctrl+C，然后重新：
      node server.js

重启后在浏览器里：
  左侧「扩展」图标 → Forge Gate · 反AI味门禁 → 启用
EOT
