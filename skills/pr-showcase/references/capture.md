# Capturing before and after

## The same on every platform

- **Two builds, one script.** Check out the base in a second folder (`git worktree add ../base <base-commit>`), build both, and drive both with the same script. Remove the worktree afterwards.
- **Fix everything that can vary:** data, "now", random numbers, window size, theme, language, fonts. Hide the text cursor.
- **Step the clock** instead of recording in real time. Every frame is then exact and both sides stay in step.
- **Take frames as `frame_0000.png`, `frame_0001.png`, …** in one folder for each side.
- **Capture at twice the size**, cropped to the part that changed plus enough around it to know where you are.
- **Start at rest** and show the click: draw a pointer, since headless browsers have none.
- **Keep a GIF to 2 to 6 seconds.** Longer flows get split.
- **Use what the repository has first:** screenshot tests, Storybook, a recorder script, fixtures.

## Web pages

`scripts/web-frames.mjs` needs Playwright in the project. Run it from the project's folder.

```sh
# one picture
node <skill>/scripts/web-frames.mjs --still --url http://localhost:3000/cart --clip "#cart" --width 390 --height 844 --out after.png
# frames: 40 of them, 80 ms apart, after a click
node <skill>/scripts/web-frames.mjs --url http://localhost:3000/ --clip "#menu" --action "click:#open" --frames 40 --step 80 --out frames-after/
```

`--setup` runs before the first frame, `--action` after it. For a flow of several clicks: `--action file:flow.mjs`, exporting `default async (page) => {…}`. `--scheme dark` switches the theme. `--channel chrome` uses the installed Chrome. Hold an API answer back with `page.route` to show a loading state.

## VS Code extensions and Electron apps

A webview is a web page: serve the built bundle with a small HTML page that stands in for the host, post it fixed state, and capture that. For the window itself use Playwright's `_electron.launch`.

## Phones

- **iOS simulator:** `xcrun simctl status_bar booted override --time 9:41`, then `xcrun simctl io booted screenshot after.png`.
- **Android:** `adb exec-out screencap -p > after.png`; `adb shell settings put global animator_duration_scale 10` slows animations down (set it back to 1). In PowerShell, `>` damages the picture: use `adb shell screencap -p /sdcard/a.png` and `adb pull`.
- A real-time recording becomes frames with `ffmpeg -i take.mp4 -vf fps=12.5 -start_number 0 frames/frame_%04d.png`. Say in the caption that it was recorded in real time.

## No screen

- **Command line:** the same command on both builds, as a `diff` block. Text stays text, so it can be searched and copied.
- **API:** the changed part of the answer, as a `diff` block.
- **Performance:** a table with both builds (`references/tables.md`), the number of runs, the spread and the machine; `shots.py numbers` draws it. If a user feels it, add a GIF of that too.
- **Database:** two or three sample rows before and after, and how the change is undone.

## Existing flows

Most regressions are in flows the change did not aim at. Find who else reads what you changed, run one such flow on both builds, and say in *Merge danger* that it stayed the same, or what differs. Look above all at things that change while a screen is open: new to saved, loading to loaded, signed out to signed in.
