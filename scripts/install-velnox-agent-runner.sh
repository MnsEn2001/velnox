#!/usr/bin/env bash
# Install a path-triggered Codex runner on a persistent Linux user service manager.
set -euo pipefail
umask 077
cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.."
root="$(pwd -P)"
if [[ "${1:-}" != "--install" || "$#" != 1 ]]; then
  echo "No changes made. Use --install only on a persistent Linux user session after Codex sign-in."
  exit 2
fi
if ! command -v systemctl >/dev/null || ! systemctl --user show-environment >/dev/null 2>&1; then
  echo "No active systemd user manager; did not install or start a background runner." >&2
  exit 2
fi
: "${VELNOX_CODEX_HOME:?Set a dedicated writable Codex home and sign in there first}"
case "$root:${VELNOX_CODEX_HOME}:$PATH" in
  *[!a-zA-Z0-9_./:-]*) echo "Use uncomplicated absolute paths without spaces for the runner." >&2; exit 2;;
esac
[[ "$VELNOX_CODEX_HOME" == /* ]] || { echo "Use an absolute Codex home." >&2; exit 2; }
branch="$(git branch --show-current)"
[[ "$branch" == "velnox/agent-staging" && -z "$(git status --porcelain)" ]] || {
  echo "Use the clean dedicated staging branch velnox/agent-staging." >&2; exit 2;
}
python3 scripts/velnox-agent-runner.py probe

unitdir="${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user"
mkdir -p "$unitdir" .velnox-agent
tmp="$(mktemp -d)"
trap 'rm -rf -- "$tmp"' EXIT
cat > "$tmp/velnox-codex.service" <<EOF
[Unit]
Description=Velnox staged Codex job

[Service]
Type=oneshot
WorkingDirectory=$root
Environment=VELNOX_CODEX_HOME=$VELNOX_CODEX_HOME
Environment=PATH=$PATH
ExecStart=/usr/bin/env python3 $root/scripts/velnox-agent-runner.py work
TimeoutStartSec=41m
KillMode=control-group
EOF
cat > "$tmp/velnox-codex.path" <<EOF
[Unit]
Description=Watch the private Velnox local job flag

[Path]
PathExists=$root/.velnox-agent/pending
Unit=velnox-codex.service

[Install]
WantedBy=default.target
EOF
for unit in velnox-codex.service velnox-codex.path; do
  if [[ -L "$unitdir/$unit" ]] || { [[ -e "$unitdir/$unit" ]] && ! cmp -s "$tmp/$unit" "$unitdir/$unit"; }; then
    echo "Existing service differs; nothing was overwritten." >&2
    exit 2
  fi
done
for unit in velnox-codex.service velnox-codex.path; do
  [[ -f "$unitdir/$unit" ]] || install -m 600 "$tmp/$unit" "$unitdir/$unit"
done
systemctl --user daemon-reload
systemctl --user enable --now velnox-codex.path
systemctl --user is-active velnox-codex.path
echo "Listener active in this user manager. Enqueue a job only when ready. No periodic schedule."
