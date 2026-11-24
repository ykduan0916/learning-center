#!/bin/zsh
set -eu
cd -- "${0:A:h}"
if [[ ! -x ./node_modules/.bin/tsx ]]; then
  print "缺少本项目已锁定的依赖。请按项目文档处理，不在此自动安装。"
  exit 1
fi
./node_modules/.bin/tsx tools/teaching-review/cli.ts build --open
