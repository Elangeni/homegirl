# To do

Small items noted along the way that aren't part of a milestone yet.

- **Library data refresh on always-on screens.** New deploys now reload open pages (see `DeploymentWatcher`), but new data doesn't. Once patterns arrive automatically, the library page should refresh its data on a timer too.
- **Sign-in form keeps the email after a failed attempt.** Right now the email field clears.
- **Quiet review count on the launcher.** The spec allows a small count next to "Review imports"; the launcher is static today, so it needs a streamed slot.
- **Image export size on Vercel.** The image zip streams one file at a time and worked locally (31 images, 11.5 MB). It hasn't been tried on Vercel with the full library; if it hits a function limit, split it by designer or craft.
- **Pattern picker on a project.** It's a plain select of every pattern. Fine at ~200 patterns; it'll want search once the library is much bigger.
- **Archived goals view.** Closing a goal keeps its history, but there's no page listing closed goals yet; they're in the export.
- **Settings page.** Still a placeholder apart from sign-out.
