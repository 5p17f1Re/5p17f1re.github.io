#!/bin/zsh
# Start the local workshop from Finder, even when pnpm is not on its PATH.
set -eu
cd -- "${0:A:h}/../.."
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
export PORT=5196
url="http://127.0.0.1:$PORT/a/menu/"
if curl --noproxy '*' -fs --max-time 2 "${url}echo/" | grep -q 'window.menuStudio='; then
  print "Мастерская уже запущена. $url"
  exit 0
fi
if ! command -v node > /dev/null || [[ ! -d node_modules/sharp || ! -d node_modules/dialkit ]]; then
  print -u2 'Для запуска мастерской нужны Node.js и зависимости проекта (pnpm install).'
  exit 1
fi
print 'Откройте адрес из следующей строки. Пока работаете, оставьте окно Терминала открытым.'
print 'Чтобы остановить мастерскую, нажмите Ctrl+C.'
exec node scripts/avgvst-menu/server.cjs
