#!/usr/bin/env bash
# 逐个校验 dags/*.yaml（dagu v2 schema）。
set -euo pipefail
cd "$(dirname "$0")/.."
status=0
for f in dags/*.yaml; do
  if ./scripts/dagu.sh validate "$f"; then
    echo "ok   $f"
  else
    echo "FAIL $f"
    status=1
  fi
done
exit $status
