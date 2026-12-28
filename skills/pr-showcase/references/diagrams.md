# Small diagrams for "How it works"

Pick the smallest one that makes the point. Keep only the calls, files and states the reviewer needs. Put it next to the sentence it supports. Often one is enough; none is fine when a sentence does it.

**Logic: pseudocode**

```text
on(save)
  if content is unchanged
    return cached result
  write new content
```

**What calls what: call tree.** As a `diff` when the shape existed before.

```diff
 submitForm
   createSession
     persistPrompt
+    expandSkillMention
     launchAgent
-  navigateToSession
```

**Screens: component tree**

```diff
 <SessionPage>
   <SessionToolbar>
+    <RunSkillButton />
   <SessionTimeline>
```

**A refactor: shallow file tree,** one comment for each file

```text
src/
├── commands/    # reads what the user typed
├── sessions/    # owns the state
└── transport/   # talks to the API
```

**Several parts talking, a state machine, a cycle: Mermaid.** GitHub draws it. At most about eight boxes. Draw the new state, or the broken one if that is the point, rarely both.

```mermaid
flowchart LR
    limit[Plan limit reached] --> known{Reset time known?}
    known -->|yes| bar[Juice bar with countdown]
    known -->|no| clock[Alarm clock, as before]
```

**Several parts, one after another: an animated diagram.** Use it when the order is what the reviewer has to get, such as a request that now passes a new check, or two parts that talk back and forth. At most eight boxes and six or seven steps. Write what happens to `flow.json`:

```json
{
  "title": "A message on its way to the model",
  "columns": [["chat"], ["host", "gate"], ["engine"]],
  "nodes": {
    "chat": "Chat view | what you type",
    "host": "Controller",
    "gate": "Secret check | on your computer",
    "engine": "Engine | the model"
  },
  "new": ["gate"],
  "steps": [
    ["chat", "host", "sends the text"],
    ["host", "gate", "is there a key in it?"],
    ["gate", "host", "key replaced by a placeholder"],
    ["host", "engine", "sends the safe text"]
  ]
}
```

`python scripts/flow.py flow.json -o flow.gif` draws it. `columns` places the boxes from left to right; put boxes that talk to each other in neighbouring columns or under each other. `new` boxes are green. `--still flow.png` also writes a picture that does not move. Under the GIF, write the same steps as a short numbered list.

**Same facts about three or more things: a table,** not bullets.

Keep Mermaid's own colours: they follow the reader's light or dark theme, fixed ones do not.
