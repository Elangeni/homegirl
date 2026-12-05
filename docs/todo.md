# To do

Small items noted along the way that aren't part of a milestone yet.

- **Library data refresh on always-on screens.** New deploys now reload open pages (see `DeploymentWatcher`), but new data doesn't. Once patterns arrive automatically, the library page should refresh its data on a timer too.
- **Sign-in form keeps the email after a failed attempt.** Right now the email field clears.
- **Quiet review count on the launcher.** The spec allows a small count next to "Review imports"; the launcher is static today, so it needs a streamed slot.
