#!/usr/bin/env bash
# Update the paper bot wherever it runs, in one step: pull the latest code, then reinstall on the Raspberry Pi if the bot's
# service is running there (ssh alias pi4, or HOOPS_PI=host), otherwise on this Mac. The ledger and config carry over.
#   bot/update.sh            from anywhere inside the repo
set -euo pipefail
cd "$(dirname "$0")/.."

echo "Pulling the latest code…"
git pull --ff-only

HOST="${HOOPS_PI:-pi4}"
if ssh -o BatchMode=yes -o ConnectTimeout=5 "$HOST" 'systemctl is-active --quiet hoops-bot' 2>/dev/null; then
  echo "The bot runs on $HOST: updating it there."
  bot/install-pi.sh
  echo "Settings: run  ssh -L 4790:127.0.0.1:4790 $HOST  then open http://127.0.0.1:4790"
else
  echo "Updating the bot on this Mac."
  bot/install.sh
  echo "Settings: http://127.0.0.1:4790"
  command -v open >/dev/null && open "http://127.0.0.1:4790" || true
fi
command -v open >/dev/null && open "https://shaincarrasco.github.io/Sports-Analytics/d1-hoops/book/" || true
echo "Done. The Sportsbook: https://shaincarrasco.github.io/Sports-Analytics/d1-hoops/book/"
