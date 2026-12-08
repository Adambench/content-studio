#!/usr/bin/env bash
# The laptop's copy of what only ai-server holds: the database, the brain (lessons, CLAUDE.md files), the pages' kits,
# scripts and my own files. Not what can be made or fetched again (renders, work folders, downloaded lectures), and
# never the keys. One folder per weekday, so a week of days is kept; unchanged files share their space (hard links).
#
#   bash scripts/backup.sh            # now
#   bash scripts/backup.sh --install  # every day from now on (a systemd user timer; a missed day runs at next login)
set -euo pipefail

HOST="${CS_DEPLOY_HOST:-bouyaka@ai-server}"
DEST="${CS_BACKUP_DIR:-$HOME/Backups/content-studio}"

if [ "${1:-}" = --install ]; then
  units="$HOME/.config/systemd/user"
  mkdir -p "$units" "$HOME/.local/bin"
  # A copy of the script, so the timer doesn't depend on which branch is checked out.
  install -m 755 "$0" "$HOME/.local/bin/content-studio-backup"
  cat > "$units/content-studio-backup.service" <<EOF
[Unit]
Description=Copy Content Studio's data from ai-server

[Service]
Type=oneshot
ExecStart=%h/.local/bin/content-studio-backup
# ai-server or the network may not be up yet just after login.
Restart=on-failure
RestartSec=10min
EOF
  cat > "$units/content-studio-backup.timer" <<EOF
[Unit]
Description=Content Studio backup, daily

[Timer]
OnCalendar=daily
Persistent=true

[Install]
WantedBy=timers.target
EOF
  systemctl --user daemon-reload
  systemctl --user enable --now content-studio-backup.timer
  echo "Installed: every day, into $DEST"
  exit 0
fi

today="$DEST/$(date +%a)"
mkdir -p "$today/studio" "$today/data"
previous="$(cat "$DEST/last" 2>/dev/null || true)"
link=()
if [ -n "$previous" ] && [ "$previous" != "$today" ] && [ -d "$previous" ]; then link=(--link-dest="$previous/studio"); fi

# A copy of the database as it is at one moment (copying the live file could catch it halfway through a write).
ssh -o BatchMode=yes -o ConnectTimeout=20 "$HOST" bash -s <<'EOF'
set -euo pipefail
cd ~/.local/share/studio
mkdir -p backups
rm -f backups/snapshot.sqlite
~/.local/bin/node -e "const { DatabaseSync } = require('node:sqlite'); new DatabaseSync('studio.sqlite', { readOnly: true }).exec(\"VACUUM INTO 'backups/snapshot.sqlite'\")"
EOF
rsync -a --timeout=120 "$HOST:.local/share/studio/backups/snapshot.sqlite" "$today/data/studio.sqlite"
rsync -a --timeout=300 --delete "${link[@]}" \
  --exclude=work/ --exclude=renders/ --exclude=lectures/ --exclude=.graded/ --exclude=node_modules/ --exclude=.studio/ \
  "$HOST:studio/" "$today/studio/"
echo "$today" > "$DEST/last"
echo "Backed up to $today ($(du -sh "$today" | cut -f1))"
