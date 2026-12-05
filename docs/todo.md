# To do

Small items noted along the way that aren't part of a milestone yet.

- **Auto-refresh for always-on screens (Pi kiosk).** A new deploy doesn't show on the Pi until someone navigates or reloads. Add a small client check that looks for a new deployment every few minutes and reloads the page if there is one. Once patterns arrive automatically, the library page should refresh its data on a timer too. Changes are app-side only, nothing on the Pi.
- **Sign-in form keeps the email after a failed attempt.** Right now the email field clears.
