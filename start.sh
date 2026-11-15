#!/bin/bash
# Запуск Trilha B3 на этом компьютере: http://localhost:8767
cd "$(dirname "$0")"
( sleep 1; xdg-open http://localhost:8767/ >/dev/null 2>&1 ) &
python3 -m http.server 8767
