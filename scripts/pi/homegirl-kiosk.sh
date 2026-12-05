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

# A normal (non-incognito) profile keeps the sign-in session between reboots.
exec "$BROWSER" \
  --kiosk \
  --noerrdialogs \
  --disable-infobars \
  --disable-session-crashed-bubble \
  --check-for-update-interval=31536000 \
  --overscroll-history-navigation=0 \
  "$URL"
