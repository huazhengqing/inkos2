#!/usr/bin/env bash
# 在 orchestrator/ 下运行 dagu，避免相对路径随 shell 位置漂移。
set -euo pipefail
cd "$(dirname "$0")/.."
exec dagu --dagu-home .dagu "$@"
