#!/usr/bin/env bash
# Opens the hosted Homegirl app full screen on the Raspberry Pi.
# The Pi is only a client: nothing about the app runs or is stored here,
# so app updates never touch the Pi.
#
# Usage: HOMEGIRL_URL=https://your-app.vercel.app ./homegirl-kiosk.sh
set -euo pipefail

URL="${HOMEGIRL_URL:?Set HOMEGIRL_URL to the app address}"
BROWSER="$(command -v chromium || command -v chromium-browser)"

# Keep the screen awake.
xset s off 2>/dev/null || true
xset -dpms 2>/dev/null || true
xset s noblank 2>/dev/null || true

# Clear the "Chromium didn't shut down correctly" bar after a power cut.
PREFS="$HOME/.config/chromium/Default/Preferences"
if [ -f "$PREFS" ]; then
  sed -i 's/"exited_cleanly":false/"exited_cleanly":true/; s/"exit_type":"Crashed"/"exit_type":"Normal"/' "$PREFS"
fi

# On a Wayland desktop (Wayfire, labwc) Chromium must run as a native Wayland app,
# or kiosk mode opens a small window that can sit off screen.
PLATFORM_FLAGS=()
if [ -n "${WAYLAND_DISPLAY:-}" ]; then
  PLATFORM_FLAGS=(--ozone-platform=wayland)
fi

# A normal (non-incognito) profile keeps the sign-in session between reboots.
# --password-store=basic: the Pi auto-logs in, so the desktop keyring is never unlocked;
# without this flag Chromium stops at a "unlock keyring" password prompt on every boot.
exec "$BROWSER" \
  --kiosk \
  --start-maximized \
  --no-first-run \
  "${PLATFORM_FLAGS[@]}" \
  --noerrdialogs \
  --disable-infobars \
  --disable-session-crashed-bubble \
  --password-store=basic \
  --check-for-update-interval=31536000 \
  --overscroll-history-navigation=0 \
  "$URL"
