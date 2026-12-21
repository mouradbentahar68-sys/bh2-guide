#!/bin/zsh
# 双击启动：后台运行，关掉这个窗口服务也不会停；已在运行就直接打开网页
cd "$(dirname "$0")"
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
PORT=4273
URL="http://localhost:$PORT"

if lsof -ti tcp:$PORT -sTCP:LISTEN >/dev/null 2>&1; then
  echo "服务已在运行：$URL"
  open "$URL"
  exit 0
fi

mkdir -p cache
PORT=$PORT nohup node server.mjs > cache/server.log 2>&1 &
echo $! > cache/server.pid

for i in {1..30}; do
  lsof -ti tcp:$PORT -sTCP:LISTEN >/dev/null 2>&1 && break
  sleep 0.2
done

if lsof -ti tcp:$PORT -sTCP:LISTEN >/dev/null 2>&1; then
  echo "已启动：$URL（日志 cache/server.log，停止请双击 停止.command）"
  open "$URL"
else
  echo "启动失败，日志如下："
  cat cache/server.log
  read -k1 "?按任意键关闭"
fi
