# To do

Small items noted along the way that aren't part of a milestone yet.

- **Library data refresh on always-on screens.** New deploys now reload open pages (see `DeploymentWatcher`), but new data doesn't. Once patterns arrive automatically, the library page should refresh its data on a timer too.
- **Sign-in form keeps the email after a failed attempt.** Right now the email field clears.
- **Edit pattern entries by hand.** Some seed rows are wrong (Frank Jeans was filed under Daughter Judy; it's Closet Core, fixed directly in the database as a manual value). Any field, including designer, should be editable in place on the pattern detail page, saved as a manual value that imports and enrichment never overwrite. Planned for milestone 3's second PR.
