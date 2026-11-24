#!/bin/zsh
cd "${0:A:h}" || exit 1
node scripts/local-start.mjs
if (( $? != 0 )); then
  read 'reply?启动未完成，按回车关闭此窗口。'
fi
