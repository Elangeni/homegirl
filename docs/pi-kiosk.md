# Raspberry Pi kiosk

The Pi is just a screen. It runs Chromium pointed at the hosted app, and nothing about Homegirl runs or is stored on it. App updates deploy to Vercel and never touch the Pi.

## Setup (Raspberry Pi OS with desktop)

Replace `<user>` with the Pi's own username (run `whoami` on the Pi; plain `ssh <address>` uses your Mac's username and fails), and `<app-address>` with the app's Vercel address.

1. Copy the script from your computer and make it executable:

   ```bash
   scp scripts/pi/homegirl-kiosk.sh <user>@<pi-address>:~/homegirl-kiosk.sh
   ssh <user>@<pi-address> chmod +x ~/homegirl-kiosk.sh
   ```

2. Start it at login. Check which desktop the Pi runs with `ps -e | grep -Ei 'wayfire|labwc|lxsession'`:
   - **Wayfire (earlier Bookworm):** add to `~/.config/wayfire.ini`. If an `[autostart]` section already exists, add only the second line to it.

     ```ini
     [autostart]
     homegirl = env HOMEGIRL_URL=https://<app-address> /home/<user>/homegirl-kiosk.sh
     ```

   - **labwc (later Bookworm):** add this line to `~/.config/labwc/autostart`:

     ```bash
     HOMEGIRL_URL=https://<app-address> /home/<user>/homegirl-kiosk.sh &
     ```

   - **Older X11 desktops:** copy `scripts/pi/homegirl-kiosk.desktop` to `~/.config/autostart/`, and set `HOMEGIRL_URL` in `~/.profile`.
3. Reboot. Chromium opens the Homegirl sign-in screen full screen. Sign in once. The session is kept in Chromium's normal profile and refreshes on its own, so you don't need to sign in again.

To leave kiosk mode for maintenance, press `Alt+F4` or connect over SSH and run `pkill chromium`.

## Troubleshooting

- **A small window, or one off screen:** Chromium isn't running as a Wayland app. The script adds `--ozone-platform=wayland` when `WAYLAND_DISPLAY` is set; make sure the Pi has the current script.
- **"Unlock keyring" password prompt:** the script uses `--password-store=basic` so Chromium never needs the keyring. Copy the current script over.
- **A sign-in page that isn't Homegirl's:** the autostart line has the wrong address. Check it with `grep homegirl ~/.config/wayfire.ini` (or the labwc file), fix it, then clear Chromium's data with `pkill chromium; rm -rf ~/.config/chromium` and reboot.

## Check

- Signed out (for example, after clearing Chromium's data), the Pi shows only the Homegirl sign-in screen.
- Signed in, it shows the app launcher.
