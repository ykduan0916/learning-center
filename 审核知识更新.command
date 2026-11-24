#!/bin/zsh
cd -- "${0:A:h}" || exit 1
node --env-file=.env scripts/open-content-review.mjs
