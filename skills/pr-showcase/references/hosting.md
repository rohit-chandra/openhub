# Getting the pictures into the pull request

Check each picture for private data first: on a public repository everyone can open them.

1. **The repository's own way**, if it has one (a branch for pictures, a rule in `CLAUDE.md` or `CONTRIBUTING.md`).
2. **`gh` 2.99 or newer** uploads them, like pasting into the page. Nothing is committed. Run it in the folder with the pictures:

   ```sh
   gh pr create --title "…" --body-file body.md --attach ./hero.png --attach ./open-menu.gif
   gh pr edit 123 --body-file body.md --attach ./hero.png
   ```

   It replaces `![alt](./hero.png)` with the uploaded address, also in tables. It does not do that for `<img src>`.
3. **A branch only for pictures**, if the first two are not possible and the user agrees to it. It is never merged.

   ```sh
   git fetch origin pr-assets && git worktree add --detach ../pr-assets origin/pr-assets
   # the first time instead: git worktree add --orphan -b pr-assets ../pr-assets
   # copy the pictures into ../pr-assets/<branch-name>/, then in that folder:
   git add . && git commit -m "Pictures for <branch-name>" && git push origin HEAD:pr-assets
   git rev-parse HEAD
   ```

   Link them by commit, so that they never change:
   `https://raw.githubusercontent.com/<owner>/<repo>/<commit>/<branch-name>/hero.png`, or for a private repository
   `https://github.com/<owner>/<repo>/blob/<commit>/<branch-name>/hero.png?raw=true`.
   Never force-push or delete this branch: old pull requests lose their pictures.
4. **None of these:** give the user the body and the pictures, to paste in by hand.
