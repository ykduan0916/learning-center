#!/bin/zsh
set -e
cd "$(dirname "$0")"
export LC_ALL=en_US.UTF-8
npm run cloud:deploy
