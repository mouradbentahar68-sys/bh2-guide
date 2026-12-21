#!/bin/zsh
cd "$(dirname "$0")"
PIDS=$(lsof -ti tcp:4273 -sTCP:LISTEN)
if [[ -n "$PIDS" ]]; then
  kill $PIDS && echo "服务已停止"
else
  echo "服务没有在运行"
fi
rm -f cache/server.pid
