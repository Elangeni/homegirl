# Raspberry Pi kiosk

The Pi is just a screen. It runs Chromium pointed at the hosted app, and nothing about Homegirl runs or is stored on it. App updates deploy to Vercel and never touch the Pi.

## Setup (Raspberry Pi OS with desktop)

1. Copy the script and make it executable:

   ```bash
   scp scripts/pi/homegirl-kiosk.sh pi@<pi-address>:~/homegirl-kiosk.sh
   ssh pi@<pi-address> chmod +x ~/homegirl-kiosk.sh
   ```

2. Start it at login, with your app's address:
   - **Bookworm and later (Wayland / labwc):** add this line to `~/.config/labwc/autostart`:

     ```bash
     HOMEGIRL_URL=https://<your-vercel-address> /home/pi/homegirl-kiosk.sh &
     ```

   - **Older X11 desktops:** copy `scripts/pi/homegirl-kiosk.desktop` to `~/.config/autostart/`, and set `HOMEGIRL_URL` in `~/.profile`.
3. Reboot. Chromium opens the sign-in screen full screen. Sign in once. The session is kept in Chromium's normal profile and refreshes on its own, so you don't need to sign in again.

To leave kiosk mode for maintenance, press `Alt+F4` or connect over SSH.

## Check

- Signed out (for example, after clearing Chromium's data), the Pi shows only the sign-in screen.
- Signed in, it shows the app launcher.
