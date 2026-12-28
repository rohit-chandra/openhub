# Tables that are pleasant to read

GitHub takes no colours or widths from a pull request, so a table looks good through its layout: few columns, short cells, numbers aligned right, one thing in bold. Keep tables as real tables, never as pictures of them: they can be searched, copied and read aloud.

## Rules

- **Two to four columns, at most eight rows.** The rest goes into `<details>`.
- **A cell is a few words.** A sentence belongs under the table.
- **Align:** words left (`:--`), numbers right (`--:`), marks in the middle (`:-:`).
- **Bold one thing in a row:** its name, or the new value. Bold everywhere is bold nowhere.
- **Marks come first and in a column of their own,** and the words beside them say the same: ✅ passed, ❌ failed, ⚠️ look here, ⏭️ not run. No other emoji.
- **Same unit in a column,** thousands with a comma, and the difference worked out for the reader.
- **Empty cells get a dash** (–), so nobody wonders whether something is missing.
- A table with one row is a sentence.

## Checks

| | Check | Result |
|:-:|:--|--:|
| ✅ | **Unit tests** | 2,210 passed |
| ✅ | **Chat view in Chrome** | 480 passed |
| ⚠️ | **End to end, OpenCode 2** | 1 flaky, passed again |
| ⏭️ | **macOS** | left to CI |

## Before and after, in numbers

| | Before | After | Change |
|:--|--:|--:|--:|
| **First words of a reply** | 2,983 ms | **206 ms** | 14× faster |
| **Open 2,000 messages** | 1,800 ms | **120 ms** | 15× faster |

<sub>Median of 20 runs on one Linux machine, other work stopped.</sub>

When these numbers are the point of the pull request, draw them as well and put this table under the picture:

```sh
python scripts/shots.py numbers -o speed.png --title "Time until you see it" --note "Median of 20 runs, lower is better" \
  --row "First words of a reply|2983|206|ms" --row "Open 2,000 messages|1800|120|ms"
```

## Behaviour

| When | Before | After |
|:--|:--|:--|
| **The limit is reached** | Alarm clock | **Juice bar with a countdown** |
| **No reset time is known** | Alarm clock | Alarm clock, as before |

## Pictures of several states

One row for each state, the same crop in every cell. Good for narrow things: a phone, a side bar, a button.

| | Before | After |
|:--|:-:|:-:|
| **Dark** | ![Dark, before: the line is missing](./dark-before.png) | ![Dark, after: a thin line](./dark-after.png) |
| **Light** | ![Light, before](./light-before.png) | ![Light, after](./light-after.png) |

For one pair, use `shots.py pair` instead: it keeps both sides at one size and labels them.
