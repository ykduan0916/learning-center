#!/bin/zsh
cd "${0:A:h}" || exit 1
node scripts/local-stop.mjs
read 'reply?按回车关闭此窗口。'
