#!/bin/bash
# Run the paper bot on the Raspberry Pi (ssh alias pi4, or HOOPS_PI=host) as a systemd service: it starts at boot, restarts
# itself and doesn't need anyone logged in, so it keeps going when the Mac sleeps or its battery runs out.
#   bot/install-pi.sh          install or update the code on the Pi and (re)start it there
#   bot/install-pi.sh --move   first time only: stop the Mac copy, carry the ledger over, set up phone alerts and publishing
# --move creates a GitHub deploy key on shaincarrasco/Sports-Analytics so the Pi can publish bot.json to the bot-data branch.
# A write deploy key can push to the whole repo; it lives only on the Pi (~/.ssh/hoops_bot_deploy). Remove it with
# `gh repo deploy-key list -R shaincarrasco/Sports-Analytics` and `gh repo deploy-key delete <id> -R ...`.
set -euo pipefail
cd "$(dirname "$0")/.."
HOST="${HOOPS_PI:-pi4}" REPO=shaincarrasco/Sports-Analytics
ssh -o ConnectTimeout=10 "$HOST" true || { echo "Can't reach $HOST. Is the Pi on its own power supply and on the network?"; exit 1; }

# Node 20+ (fetch, AbortSignal.timeout) and git.
ssh "$HOST" 'command -v git >/dev/null && command -v node >/dev/null && node -e "process.exit(+process.versions.node.split(\".\")[0] < 20 ? 1 : 0)"' \
  || ssh "$HOST" 'sudo apt-get update -qq && sudo apt-get install -y -qq nodejs git'
PI_HOME="$(ssh "$HOST" 'echo $HOME')" PI_USER="$(ssh "$HOST" whoami)" PI_NODE="$(ssh "$HOST" 'command -v node')"
ssh "$HOST" 'mkdir -p ~/.hoops-bot/app/bot ~/.hoops-bot/app/scripts/lib'
rsync -a $(ls bot/*.mjs | grep -v '\.test\.mjs$') bot/dashboard.html "$HOST:.hoops-bot/app/bot/"
rsync -a scripts/lib/{edge,legs,polymarket,paper-bets,rating-model}.mjs "$HOST:.hoops-bot/app/scripts/lib/"

if [ "${1:-}" = "--move" ]; then
  if ssh "$HOST" 'test -e ~/.hoops-bot/state.json'; then echo "The Pi already has a ledger; not overwriting it."; exit 1; fi
  # Publishing over SSH with a deploy key, and phone alerts through the Pi's own ntfy (subscribe to the hoops-bot topic).
  # Done before the Mac copy stops, so a failure here leaves the Mac bot running.
  ssh "$HOST" 'test -f ~/.ssh/hoops_bot_deploy || ssh-keygen -q -t ed25519 -N "" -C hoops-bot@pi4 -f ~/.ssh/hoops_bot_deploy'
  KEY="$(mktemp)"; ssh "$HOST" 'cat ~/.ssh/hoops_bot_deploy.pub' > "$KEY"
  gh repo deploy-key add "$KEY" --allow-write --title "hoops-bot on $HOST" -R "$REPO"; rm -f "$KEY"
  ssh "$HOST" "cat > ~/.hoops-bot/config.json" <<J
{"ntfy": "http://localhost:8090/hoops-bot", "publishRemote": "git@github.com:$REPO.git"}
J
  # Two bots on one ledger would trade every game twice: stop the Mac copy (it saves the ledger as it stops), then copy it.
  bot/install.sh --uninstall; sleep 3
  rsync -a "$HOME/.hoops-bot/state.json" "$HOME/.hoops-bot/ledger.jsonl" "$HOST:.hoops-bot/"
fi

ssh "$HOST" "sudo tee /etc/systemd/system/hoops-bot.service >/dev/null" <<U
[Unit]
Description=Hoops paper bot (paper money, no real orders)
After=network-online.target
Wants=network-online.target

[Service]
User=$PI_USER
ExecStart=$PI_NODE $PI_HOME/.hoops-bot/app/bot/run.mjs
Restart=always
RestartSec=60
Environment=GIT_SSH_COMMAND=ssh -i $PI_HOME/.ssh/hoops_bot_deploy -o IdentitiesOnly=yes -o StrictHostKeyChecking=accept-new
StandardOutput=append:$PI_HOME/.hoops-bot/bot.log
StandardError=append:$PI_HOME/.hoops-bot/bot.log

[Install]
WantedBy=multi-user.target
U
ssh "$HOST" 'sudo systemctl daemon-reload && sudo systemctl enable -q hoops-bot && sudo systemctl restart hoops-bot && sleep 3 && systemctl is-active hoops-bot && tail -3 ~/.hoops-bot/bot.log'
echo "Running on $HOST. Dashboard: ssh -L 4790:127.0.0.1:4790 $HOST, then open http://127.0.0.1:4790"
