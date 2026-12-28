---
name: pr-showcase
description: Write a pull request a reviewer understands in one scroll - a plain summary, matching before/after pictures or a synced GIF, one small diagram, real evidence and how risky the merge is. Use when opening a pull request, writing or rewriting its description, or when asked for before/after screenshots or a GIF of a change.
license: MIT
metadata:
  author: Rohit Chandra
  credits: Combines "pr" by Matt Pocock (with "show-me" by Dex Horthy) and "visual-pr" by Cristian Crețu; marks after "image-annotations" of Awesome GitHub Copilot. See LICENSE.
---

# PR showcase

The reviewer should know **what changed, that it works and what could go wrong** before opening the diff. Pictures carry the change, words carry the reasons.

## The body

Use these headings in this order. Leave out a section that would have nothing to say.

```markdown
<One or two sentences: what a user saw before, what they see now. No heading above it.>

![<what the picture shows>](./hero.png)

**Merge risk: low** · two-way door · blast radius: the avatar only · releases v1.4.0

## Summary

- **<Short name>.** <One sentence, as a user would notice it.>

## Before and after

**<Two to five words>.** <One sentence: the input, what differs, where to look.>

![<alt text>](./open-menu.gif)

## How it works

<The smallest diagram that shows the idea, and the decision behind it.>

## Evidence

| | Check | Result |
|:-:|:--|--:|
| ✅ | **Unit tests** | 2,210 passed |
| ⏭️ | **macOS** | left to CI |

**Not tested:** <what, and why>

## Merge danger

**Door:** two-way. <How to go back.>
**Blast radius:** low. <Who else goes through this code, and what was checked for them.>
```

- **Opening:** at most 60 words, for someone who has read neither the issue nor the code. Name the symptom ("the total wrapped under the button"), not the category ("improves layout"). No file names.
- **Hero:** the one picture that explains the change. If it already shows everything, drop *Before and after*.
- **Risk line:** always there, so the reviewer knows early how carefully to read. For a one-way door, use this instead of the line:
  ```markdown
  > [!WARNING]
  > **One-way door.** This drops the `legacy_id` column. Going back needs a restore from backup.
  ```
- **Summary:** at most five bullets, no repetition of the opening.
- **Evidence:** numbers from runs you saw. Keep what you ran apart from what someone else reported. For a bug, name the test that failed before and passes now. *Not tested* stays visible, never folded.
- **Tables:** two to four columns, short cells, numbers aligned right, one bold thing in a row, a mark column where something passed or failed. Read `references/tables.md` before you write one.
- **Fold** long file lists, the second theme and extra cases into `<details><summary>…</summary>`.
- The whole visible body is about 400 words. A small fix needs the opening, one picture or one test result, and the risk line.
- If the repository has a pull request template or its own rules (`AGENTS.md`, `CLAUDE.md`, `CONTRIBUTING.md`), those win: put these parts under its headings.

## Which picture

Ask which question the reviewer has. No question, no picture; two strong ones beat six.

| The change | Show |
|---|---|
| How something looks | `pair`: one before/after picture |
| How something moves, or a flow of clicks | `pair` on two folders of frames: one GIF, both sides in step |
| Timing or easing under 300 ms | `strip`, or a GIF with `--slow 5` |
| Something new, with no "before" | One picture with `mark`, numbers explained in the caption; `gif` when it moves |
| Several parts that work one after another | An animated diagram with `flow.py`: a dot walks from box to box, new boxes are green |
| A small detail | `pair --crop … --zoom 3` |
| Faster, smaller, fewer | `numbers`: before and after as bars, with the table under it |
| No screen (API, data) | A diagram, or a `diff` of the output. Also show the effect on a user, if there is one |

**How it works** takes one of: pseudocode, call tree, component tree, file tree, `diff`, Mermaid, or an animated diagram. Animate only when the order of the steps is the point: structure alone is a still Mermaid diagram. Examples: `references/diagrams.md`.

## Steps

1. **Plan the shots** while you build. List the states and the clicks a reviewer needs to see, and check on the base branch that the problem looks as described.
2. **Capture both builds the same way**: same data, size, theme, clicks and clock. Use made-up but realistic data. Recipes: `references/capture.md`.
3. **Make the pictures** with `scripts/shots.py` (Python 3 with Pillow; works on Windows, macOS and Linux):

   ```sh
   python scripts/shots.py pair before.png after.png -o hero.png \
     --before-note "The total wraps under the button" --after-note "One line at 320 px" --mark 40,210,300,44
   python scripts/shots.py pair frames-before/ frames-after/ -o open-menu.gif --fps 12.5
   python scripts/shots.py gif frames/ -o new-flow.gif --fps 12.5 --note "Pick an outfit, and he wears it"
   python scripts/flow.py flow.json -o flow.gif
   python scripts/shots.py mark new-page.png -o new-page-marked.png --mark 20,80,200,40 --mark 20,140,200,40
   python scripts/shots.py strip frames-after/ -o easing.png --ms 16 --range 0:12
   python scripts/shots.py numbers -o speed.png --title "Time until you see it" --row "First words|2983|206|ms"
   ```

   Marks are `x,y,width,height` in pixels of the captured picture. `pair` prints which part differs and warns when nothing does.
4. **Look at every picture** you made, at the size GitHub shows it (about 900 px wide). For a GIF, look at the first, a middle and the last frame. Does it show what the caption says? Can the words be read? Is there anything private in it: a name, an email, a token, a customer? Retake it if not right.
5. **Write the body** to a file of its own beside the pictures, then check it: `python scripts/shots.py check body.md`.
6. **Post it** only when the user asked for a pull request; otherwise show them the body. How to upload pictures: `references/hosting.md`. Afterwards run `python scripts/shots.py check --pr <number>`, which also loads every picture.

## Rules

- Never commit pictures to the pull request's own branch.
- Never mock up a "before", and never retouch a capture. Frames, labels and marks are fine. If something was exaggerated or simulated, the caption says so.
- A before/after GIF is one file. Two GIFs side by side drift apart.
- Colour never carries the meaning alone: the labels say *Before* and *After*.
- A GIF is at most 5 MB, and at most two in a body: more of them pull the eye away from the text. What an animated diagram shows is also in words under it, as short numbered steps, for those who cannot watch it.
- Every picture has alt text that says what it shows, and one sentence next to it.
- Do not claim a result you did not see.
