#!/bin/zsh
set -e
cd "$(dirname "$0")"
export PATH="/opt/homebrew/opt/node@24/bin:/opt/homebrew/bin:$PATH"
export LC_ALL=en_US.UTF-8
npm run cloud:deploy -- --login
