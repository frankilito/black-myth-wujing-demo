#!/bin/bash
cd "$(dirname "$0")"
PORT=8967
# 已在运行则直接打开
if ! lsof -i :$PORT >/dev/null 2>&1; then
  (python3 -m http.server $PORT >/dev/null 2>&1 &)
  sleep 1
fi
open "http://localhost:$PORT/"
