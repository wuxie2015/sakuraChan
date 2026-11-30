#!/bin/zsh
set -e
cd -- "${0:A:h}"
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"

if ! command -v node >/dev/null 2>&1 || ! command -v npm >/dev/null 2>&1; then
  print "未找到 Node.js。请先安装 Node.js，再重新双击此文件。"
  read "?按回车关闭…"
  exit 1
fi

if [[ ! -f node_modules/vite/bin/vite.js ]]; then
  npm install
fi

print "正在启动 Silk，浏览器将自动打开。保留此终端窗口；关闭窗口会停止网站。"
npm run dev -- --port 5173 --open
