#!/bin/zsh
set -eu
cd -- "$(dirname -- "$0")"
python3 work/semantic-selection/configure-cloud.py
read -r '?按回车关闭窗口。'
