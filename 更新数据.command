#!/bin/zsh
cd "$(dirname "$0")"
node update.mjs
echo
echo "更新完成，按任意键关闭"
read -k 1
