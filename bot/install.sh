#!/bin/bash
# Install or update the paper bot: copies the code to ~/.hoops-bot/app and runs it at login (launchd agent com.shain.hoops-bot).
# The ledger (~/.hoops-bot/state.json, ledger.jsonl) is never touched.  Remove with: bot/install.sh --uninstall
set -euo pipefail
cd "$(dirname "$0")/.."
LABEL=com.shain.hoops-bot DIR="$HOME/.hoops-bot" PLIST="$HOME/Library/LaunchAgents/com.shain.hoops-bot.plist" DOMAIN="gui/$(id -u)"
launchctl bootout "$DOMAIN/$LABEL" 2>/dev/null || true
if [ "${1:-}" = "--uninstall" ]; then rm -f "$PLIST"; echo "Stopped. The ledger is still in $DIR."; exit 0; fi
NODE="$(command -v node)"
mkdir -p "$DIR/app/bot" "$DIR/app/scripts/lib" "$HOME/Library/LaunchAgents"
cp bot/*.mjs bot/dashboard.html "$DIR/app/bot/"; rm -f "$DIR/app/bot/"*.test.mjs
cp scripts/lib/{edge,legs,polymarket,paper-bets,rating-model}.mjs "$DIR/app/scripts/lib/"
cat > "$PLIST" <<P
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>Label</key><string>$LABEL</string>
<key>ProgramArguments</key><array><string>$NODE</string><string>$DIR/app/bot/run.mjs</string></array>
<key>RunAtLoad</key><true/>
<key>KeepAlive</key><dict><key>SuccessfulExit</key><false/></dict>
<key>ThrottleInterval</key><integer>60</integer>
<key>ProcessType</key><string>Background</string>
<key>StandardOutPath</key><string>$DIR/bot.log</string>
<key>StandardErrorPath</key><string>$DIR/bot.log</string>
</dict></plist>
P
launchctl bootstrap "$DOMAIN" "$PLIST"
echo "Running. Dashboard http://127.0.0.1:4790  log $DIR/bot.log"
