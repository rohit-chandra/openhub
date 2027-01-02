# Changelog

## v0.62.0 - 2027-01-02

### Added

- **Grok is an engine.** Pick **Grok (xAI)** beside Claude Code and Codex. It runs your own Grok CLI with your xAI account (SuperGrok, X Premium+) or an API key. Approvals, Auto mode, questions, plans, steering, sub-agents, commands in the background, restore points, forks, images, effort levels, saved secrets, the secret check, protected files and your terminal's sessions work as with the other engines. Its colour is Grok's pink. Install: `npm install -g @xai-official/grok`.

### Changed

- **New models come to the top by themselves, in every engine.** A model that comes out after this version of OpenHub, even the first of a line nobody knew, is now first in the list and tagged **NEW** on the day it turns up. Before, one without a known release date could land at the bottom.

### Fixed

- **OpenCode 1:** a model that came out while opencode was running did not show until VS Code was started again. OpenHub now asks for opencode's fresh list when you look at the models, and starts opencode again, when nothing runs, if there is a new one.
- **Start screen:** the dark side of the moon let shooting stars shine through. The moon is solid now.

## v0.61.1 - 2027-01-01

### Added

- **Your name in the greeting:** *Happy New Year, Rohit!*, and after January 8 *Good evening, Rohit*. The start screen asks once what OpenHub should call you. Close the question, and it uses the first name of your Claude account, or else the one git puts on your commits. When neither looks like a person's name, the greeting has none. Change it, or empty it for no name, with `/` → **Personalize → Your name**. The name stays on this computer and is never put into a prompt.

## v0.61.0 - 2027-01-01

### Added

- **Happy New Year!** The first time you open the start screen up to January 8, 2027, fireworks go up over the greeting, and Agent Smith jumps and wishes you a good 2027. That happens once; the greeting stays until January 8, and from January 9 the usual one is back by itself. With *reduce motion* or a high contrast theme there is only the greeting. Without the **Living start screen** there is none of it.

## v0.60.0 - 2027-01-01

An agent that is checked, careful and harder to stop. And Direct BYOK got repaired where it broke.

### Added

- **Check what the agent claims.** When a reply says that the tests, lint, the type check or the build pass, OpenHub compares that with the steps it saw. If none ran, the last one failed, or code was edited after it, one line says so, for example *No test ran in this reply*. **Run tests** runs your project's own command and shows the result in the same line. It asks no model. English replies only. Switch: **Agent helpers**.
- **Auto mode gets careful after outside content.** A web page, a GitHub issue or an MCP server's answer can hold hidden orders for the agent. Once it has read one in a chat, Auto asks before a step that uploads, posts, pushes, publishes or installs, and **Why** says what was read. Everything else goes on without asking. Your own computer (localhost) does not count as outside. Switch: beside Ask and Auto (`opencodeHub.carefulAuto`).
- **A stronger model when the agent is stuck.** When the same command keeps failing, or your checks still fail after the agent's try, the line offers a stronger model you already have: **Let Opus 5.6 try**. It says how that is paid for. One click hands over what failed, and afterwards one click goes back. Nothing switches without your click. With opencode, Claude Code and Codex.
- **Long chats go on with Direct BYOK and Copilot.** When a chat outgrows the model's context window, long outputs of earlier steps are shortened, and if that is not enough the same model summarizes the earliest messages: *Earlier messages were summarized*, with **Show**. Before, Direct BYOK left them out, and Copilot ended with an error. The summary is one extra request, counted in the chat's usage.
- **Test a skill before you keep the change.** When OpenHub offers a line that a skill of yours lacks, **Test it first** stands beside **Add**. It runs your message twice, with the line and without it, each in a copy of the project, and shows what the line changed. Nothing is pushed or published from there. With Claude Code, Codex and opencode, on Windows outside WSL with Claude Code only. It costs two runs.
- **Local models are ready when you press Send.** In a Direct BYOK chat with a model of Ollama or LM Studio on your computer, OpenHub loads the model as soon as you begin to write, and shows *getting ready* beside its name. Not on battery, and not when it looks too big for your computer. Switch: `opencodeHub.localModels.loadWhileTyping`.

### Fixed

- **Direct BYOK:** a tool call that arrived incomplete ran all the same, with empty input. It is no longer run; the model sends it again.
- **Direct BYOK:** when the connection broke in the middle of a reply, half an answer looked like a whole one. Now one line says **The reply was cut off**, with **Continue**.
- **Direct BYOK:** a provider that was busy for a moment ended the reply with an error. It is asked again, twice at most, after the time it names: *Groq is busy, trying again*.
- **Direct BYOK:** DeepSeek, Kimi, Gemini and Claude want their own thinking, or a signature on it, back after a tool call. It is now sent, so their work with tools goes on instead of failing or starting its thinking over.
- **Direct BYOK and Copilot:** MCP tools keep their order within a chat, so a server that starts late no longer makes the provider read the whole chat again at full price.
- **OpenCode 1:** it reports a command that failed as completed. OpenHub now reads the exit code and shows it, so *Notice going in circles* works there too.

## v0.59.4 - 2026-12-30

### Fixed

- **Claude Code:** a message sent right after its background process had died, for example because the system ended it, came back with *Claude Code exited before finishing* although Claude had never seen it. OpenHub now starts a new process and hands it the message, once. A reply that had already begun still ends with the error, so nothing is answered or billed twice.
- **Claude Code:** when its process ended while a program it had started ran on, OpenHub could take a long time to notice, and a message sent meanwhile got no answer. It now notices within half a second.

## v0.59.3 - 2026-12-28

### Fixed

- **A table the model wrote as plain text is shown as a table.** Models sometimes line columns up with spaces in a code block instead of writing a table, and the chat showed exactly that. It is now the same card as every other table, with **Copy table** and **Download**, and **Code** shows the text as it was written. This also goes for output of psql, Spark, `kubectl`, pandas and others in a code block without a language. Logs, file trees, commands and sketches stay as they are, and so does anything that is not clearly a table. It works with every engine, and in chats you already have.

## v0.59.2 - 2026-12-28

### Changed

- Cost estimates: the list prices that ship with the extension were refreshed. 2 new models (huggingface/tencent/Hy4.1-flash, huggingface/zai-org/GLM-5.4), 17 changed prices, 4 retired models removed. The model lists know the newest models' release dates. Copilot's prices were refreshed from GitHub's published list. The secret check knows the newest key formats.

## v0.59.1 - 2026-12-28

### Fixed

- **opencode:** a message sent at the moment OpenHub started opencode again by itself, for example after your first rule that stops a command, could be lost with *Could not create a session*. OpenHub now waits until what you sent has arrived, with OpenCode 2 as it did with OpenCode 1. The same goes for commands, side questions, forks, and a chat you open at that moment.
- **opencode:** saving your first secret cut off a reply that was still running, because opencode starts again to give its agent the tool for secrets. The reply now finishes first, and the restart comes before your next message, so the agent has the tool for it.
- **opencode:** restarting it while it was still starting could end in an error, or show opencode as ready when it was not.

## v0.59.0 - 2026-12-28

### Added

- **OpenHub tells you when a newer version of your model is out.** "Opus 5.6 is out. You use Opus 5.5", in one line over the message box, with **Switch**. Your effort stays, the arrow shows what it costs, and afterwards one click goes back. Nothing switches without your click. **Keep Opus 5.5** and it does not come up again for that model; **Never tell me** turns it off for all (`opencodeHub.chat.newerModels`).

### Fixed

- Claude Code: when your account lists the newest Opus only as *Default*, the model picker now has it under its own name too.

## v0.58.0 - 2026-12-27

### Added

- **pr-showcase**, a recommended skill in **Set up your agents**, in the new section **Rohit Chandra's Skills**: your agent writes pull requests that a reviewer understands in one scroll. A plain summary, before and after in one picture or in one GIF that plays both sides in step, tables laid out to be read at a glance, numbers drawn as bars, a small diagram, animated when the order of the steps is the point, what was tested and what was not, and how risky the merge is. It needs Python with Pillow for the pictures, and Playwright to capture web pages. It uploads the pictures to GitHub, so check them for private data first.
  Created by Rohit Chandra from two skills, **pr** by Matt Pocock (with **show-me** by Dex Horthy) and **visual-pr** by Cristian Crețu. Both stay in the catalog, listed under it.

### Changed

- The details of a skill or MCP server have its name alone as the title. Who publishes it is listed below, as before.

## v0.57.0 - 2026-12-27

OpenHub learns from what you do, not only from what you say. Nothing counts without your click.

### Added

- **A rule from what you undo or rewrite.** When you put back something similar for the third time, in different chats, one line offers a rule for it and shows the three pieces. The same goes for lines of the agent you write again by hand.
- **Say why you denied it.** After **Deny** on a command, one line takes the reason. The agent is told, and a reason that holds for later is offered as a rule. The same command denied in three chats: OpenHub offers to stop it.
- **Your own skills improve.** Correct a reply that used a skill of yours ("You forgot to run the tests before the tag"), and OpenHub offers the line the skill lacks, as a small diff. The last 10 versions are kept, with **Go back**.
- **Your usual effort.** When you picked the same effort for the same kind of work 8 of the last 10 times, OpenHub asks once whether to always use it. A line says each time that it did, and an effort you set by hand wins.
- **A new project starts with your model.** Where you picked no model yet, the chat starts with the one you use most on that engine, with its effort.
- All of it under one switch, **Learn from what I do** in **/ → Agent helpers → Memory**.

### Changed

- A step you denied says **You denied**, not *Command failed*.
- The README, which is also the Marketplace page, has new pictures, a shorter way to what matters, and an Achievements section with what got faster and how it was measured.

### Fixed

- **Undo** in the editor's title bar during a review was not noticed by the memory, and an undo that did not go through was.

## v0.56.1 - 2026-12-27

### Fixed

- **opencode no longer changes your model by itself.** When you had not picked a model and opencode was too busy to say which one is its default, OpenHub took the first of its list. Now the model on screen stays, and without one the newest is taken.

### Changed

- The README says more plainly what v0.54 does, and its downloads badge counts only OpenHub, without checksum files and OpenHub Voice.

## v0.56.0 - 2026-12-27

### Added

- **The juice bar.** When your plan's limit is reached and the engine says when it starts over, Agent Smith waits for that with two helpers and a drink. A board beside them says how long it still takes ("1h 12m"), also after you closed the line about it, and they raise their glasses when you can go on. Once a minute everyone sips; in between nothing is drawn. No board without a reset time. It takes the place of the alarm clock wherever that time is known.
- **Outfits for Agent Smith:** wizard, chef, builder, pirate, astronaut, cowboy, royal and graduate, under **Personalize → Outfit** in the `/` menu. With **One for each project** every project has its own, so you can tell your windows apart. An outfit goes before his winter clothes; helpers keep their own hats.

### Fixed

- He no longer puts a nightcap on over his winter hat.

## v0.55.0 - 2026-12-27

Agent Smith has company, and 61 new animations.

### Added

- **A small helper for each sub-agent** stands beside him on the message box, in the colour and with the hat, glasses or headphones of its card. It pops up when the agent starts, types along, hops into him when the agent is done and faints when it failed. They take the place of the see-through copies of him.
- **Paper planes.** When the agent writes to a sub-agent, he folds a plane and throws it to that helper, or they talk in a call. Several at once get a plane each, a report comes back as one, and a page goes from hand to hand when the last of three or more is done. Claude Code, Codex and opencode report such messages; GitHub Copilot and Direct BYOK have no sub-agents.
- **While he works:** a small screen shows what kind of step takes long (terminal, changes, reading, web, the reply), and a long thought gets a rubber duck, a tangle of string or a balloon that pops.
- **When something happens:** tests or a build that work again, a conflict resolved, a release, packages installed, a command in the background, a message in the queue, a lesson saved, no connection, a used-up plan with an alarm clock, a request the provider refused, a second opinion that comes as a letter.
- **In a quiet chat** he reads, listens to music, waters a plant, chases a butterfly and more, until he dozes off. On the start screen he flies a kite in the wind and looks at the stars on a clear night. When the chat opens he turns up in one of eight ways.

### Changed

- **Personalize → Moves → Subtle** has no helpers, small screens or things he does by himself; it keeps the new animations that tell you something.
- The line that says what is running gets shorter beside the helpers, so they never cover it.

## v0.54.4 - 2026-12-27

### Fixed

- **New settings work right after an update.** When OpenHub was updated while VS Code was open and you clicked *Restart Extensions*, a setting that came with the update could not be changed: picking a weather or the meme lines ended in "is not a registered configuration". Your choice now counts at once, and goes into your settings the next time the window loads.

## v0.54.3 - 2026-12-27

### Fixed

- **Codex and Claude Code: a message and its reply no longer appear twice.** When the chat was read again at the very moment a reply ended, mostly on a busy computer, OpenHub took both for something typed in a terminal and added them a second time.

## v0.54.2 - 2026-12-27

### Fixed

- **OpenCode 2: your own reply is not taken for a terminal's.** Now and then, mostly on a busy computer, the history marked the session you were working in as "Working in a terminal" for some seconds.

## v0.54.1 - 2026-12-27

### Changed

- **The memory hears more rules.** A correction such as "No, sizes in rem, not px" or "Not complete. A table has a created_at column" is offered as a rule too, also when a small model takes it for a remark about one answer. Until now it took words such as "always" or "in this project". On 80 corrections written by someone who did not know the patterns, OpenHub hears 37 by itself (before: 4) and takes 1 of 80 one-off remarks for a rule. You decide about each offer, as before. English only.
- Replies that begin with "Not quite", "Not complete" or "Nah" count as a correction.

## v0.54.0 - 2026-12-26

Your rules are held against the code agents write, not only against their commands, and every engine can follow what you once told Claude Code.

### Added

- **Rules about code are checked.** With "No any in TypeScript" in the memory, OpenHub reads the new lines of each reply and says when one breaks it, with **Fix it**, **It was fine** and **Show change**. No model is asked. Comments, text in quotes, tests, generated files and lines that only moved do not count.
- **Always have it fixed?** After three times *Fix it*, OpenHub asks once. With **Always** the agent sets such a line right without a question, once per reply; a grey line says so, and **Only warn** goes back.
- **You see and change what is looked for.** The pencil of a memory shows the words and files, and whether the rule is checked in new code, by the automatic review, or not at all. A check is first tried on your last 20 commits: one that would have warned in more than two of them stays advice.
- **The review of larger changes knows your rules** that words cannot catch, such as "Explain every public function".
- **Claude Code's notes for every engine.** Claude Code writes notes about your project for itself. **/ → Agent helpers → Memory** says how many there are; **Look** shows them, and you tick the ones every engine should follow. Its files are only read. Claude Code is not told the same thing twice.

### Fixed

- Two changes to the memory at the same moment could lose one of them.
- A rule added before the first message of a chat was not asked about again until VS Code was restarted, so it always went with every chat.

## v0.53.0 - 2026-12-26

The start screen has the weather you pick, for all engines or a different one for each, and a windy one that Agent Smith's scarf really blows in.

### Added

- **Pick the weather** of the start screen under **/ → Personalize → Weather**: snow (the default, now at any time of the year), northern lights, windy, rain, thunderstorm or clear sky. Each engine can have its own, such as snow with Claude Code and northern lights with Codex. **Random**, off at first, draws another one each day, as before. An agent changes it too when you ask.
- **Windy.** One wind moves the clouds, the leaves, thin lines of air that wave, loop and curl, and Agent Smith: his scarf streams in a gust and hangs down in a lull, his hat blows over, and he leans into it. The wind dies down before it turns, to either side at random.
- **The moon and shooting stars** on windy nights too.

### Changed

- **Personalize** in the **/** menu holds what is about the start screen and Agent Smith: living start screen, weather, moves, remarks, meme lines, winter outfit and style. The *Companion* section is down to his switch and this row. Typing in the menu still finds each of them.
- **The sun follows your computer's clock** so that it goes with the greeting: up at 5:30 AM, at the top at noon, down at 6:30 PM, all year. It used to be gone in December before "Good evening" began. It shows in a clear sky only.
- **The moon's phase** is right to about an hour; it could be off by almost a day. It is still worked out on your computer.
- *Winter look* is now **Winter outfit** and only about his hat, scarf and mittens; he also wears them whenever it snows. If you had it switched off, which used to keep the snow away too, you start with a clear sky.

### Fixed

- **Write the card** (Agent helpers) did nothing when no folder was open or the folder was not trusted. It now says so, with **Open folder** or **Trust folder**.
- The switches for the winter look and **Suggest next step** showed their new state only after something else changed.
- In the evening the sun rose into its place when the start screen opened. It sinks into it now.

## v0.52.1 - 2026-12-26

The memory learns whole rules, and offers fewer that are none. Found by its first measurement with a real model (`docs/BENCHMARK.md`).

### Fixed

- **A rule keeps its details.** "Every migration has a part under `-- up` and one under `-- down`" could be offered as "Never write a migration without a way back". When a name, path, value or example you typed is missing from the suggestion, OpenHub now offers your own words. A memory can have 300 characters instead of 200.
- **No rule you never said.** A small model could give back the example from OpenHub's instructions ("Use pnpm, never npm"). The instructions hold no example rule any more, and a suggestion that shares no word with your message is dropped.
- **Fewer offers for one-off remarks** such as "make this shorter": the model first has to say whether your message holds for this answer or for later chats.
- **A rule you state plainly is offered**, also when a small model takes it for a remark about one answer: "in this project…", "our tests need…", "we never…", "always…". It is offered in your own words, and you decide. English only.
- **Rules reach the chats they are for.** A memory also remembers what the request was about when you corrected it, so a rule learned while writing a TypeScript function goes along with the next one.
- "Code", "file" and "make" in a message no longer count as a match with a memory.

## v0.52.0 - 2026-12-26

Tables and pictures in the chat: CSV and SVG are drawn, large tables scroll, and everything drawn can be copied and downloaded. A reply that fails says why in plain words.

### Added

- **CSV is a table, SVG is a picture.** A `csv`, `tsv` or `svg` block in a reply is drawn; **Code** shows its text. Attached `.csv`, `.tsv` and `.svg` files open the same way, and in the list of changed files an eye button shows one without leaving the chat.
- **Copy table** puts the cells on the clipboard, ready to paste into Excel, Google Sheets or a document. **Download** saves the table as a CSV or an Excel file, with every row, also those a long table does not show. In the Excel file numbers are numbers, `00123` keeps its zeros, and text that looks like a formula stays text.
- **Copy and Download on every drawing**: diagrams, SVG, charts, and pictures under a reply. As a picture (PNG) or an SVG file, and the numbers of a chart as an Excel file.
- **A table is a card that folds** to one line with its row count and column names. Search opens it again and goes to the row.

### Changed

- **Tables are drawn in the engine's colour**: the column names and the line under them, with faint lines between the cells. A large table scrolls both ways inside its card, and its column names stay in view.
- On charts and pictures **Download** takes the place of **Save**, and on live visuals of **Save as HTML**.
- **A failed reply says why, in plain words**, when the model is not available to your account and when this computer does not trust the server's certificate, as behind a company proxy. It names the variable that engine reads: `NODE_EXTRA_CA_CERTS`, or `CODEX_CA_CERTIFICATE` for Codex. What the provider said stands behind it. Until now that was "fetch failed" with Direct BYOK, or "self signed certificate" with OpenCode 1.
- **OpenCode's "Persistent" effort is explained** under the slider, and marked as one that can use your limits much faster.

### Fixed

- **Codex without a connection** showed "Working" for minutes. It now says that it is reconnecting, and after the second try what may be wrong.
- An error of Claude Code was shown twice, as an answer and as an error.

## v0.51.1 - 2026-12-26

### Fixed

- **OpenCode 1: your own rule for edits or reads counts again.** With protected files on (they are, unless you switched them off), a rule in one word in `opencode.json`, such as `"edit": "ask"` or `"edit": "deny"`, was lost: the agent could edit any file that is not protected without asking you. The same went for `"read"`, and for `OPENCODE_PERMISSION`. Rules written as a list (`"edit": { "*": "ask" }`), `"permission": "ask"` for everything, and OpenCode 2 were not affected.

## v0.51.0 - 2026-12-25

Approvals take two slim lines, Codex asks you in the chat, and a change is checked by your own tests before it counts as done.

### Added

- **Codex asks in the chat** before a command or an edit leaves its sandbox, and before it uses a tool of an MCP server that does more than read. Until now OpenHub refused all of these. "no sandbox" behind the buttons gives Codex's reason.
- **Codex in Auto mode:** its own reviewer decides what may leave the sandbox (Codex 0.180 and newer), and the reply says so: "Codex's reviewer let 1 command out of the sandbox · Show". What it refused can be allowed once.
- **Done means checked.** After a reply that changed code, OpenHub runs your project's own tests and lint. A failure goes to the agent once, and the checks run again after its fix; if they still fail, you decide. It is off until you turn it on: one quiet line offers it, and the switch is the first one in **/ → Agent helpers**, where **Choose** picks the commands. For opencode, Claude Code and Codex. Once on, the checks run without asking each time, also on code the agent just wrote.
- **A diagram as a picture.** **Copy** on a diagram opens a small menu: **Copy as picture**, **Save as picture…** and **Copy code**. It is made in the chat; nothing is sent anywhere.
- **Screen readers.** The end of a reply is announced with its text, and approvals, questions, plans, finished background tasks and errors once each, with what is asked. Every message is a heading to jump to, and every step says what was done and how it went.
- **Agent Smith plays in the snow** on the start screen: an angel, a snowman from the snow he stands in, a snowball. Break the snow under them or send a message, and they fall with it, behind the message box.
- **He has moods.** Replies that end well cheer him up, failures get him down, and it fades within minutes. Three failures in a row put a small rain cloud over his own head, once. Five quick pats are too many. Double-click him: now and then he juggles.
- **Meme lines**, a pack for his remarks, off until you switch it on in the **/** menu (`opencodeHub.avatar.memes`). There are still at most six remarks a day.

### Changed

- **Approvals are two slim lines instead of a card**, with every engine: what the agent wants, always in full, then **Allow once**, **Deny** and **Always**. **Change** opens what an edit would change before you answer; **Details** shows what is sent to a tool. A dangerous command is red, with **Deny** as the button. Alt+1, Alt+2 and Alt+3 work as before; **Switch to Auto** is behind the sliders button.
- In Ask mode you decide what leaves Codex's sandbox, also when `approvals_reviewer` in `~/.codex/config.toml` names Codex's reviewer. To keep that reviewer, use Auto mode.
- Switching to Auto while a dangerous command waits no longer approves it.
- **The snow on the start screen rests on the message box.** It follows the box's round corners down and thins out there; its ends used to stand in the air beside them.
- **The keyboard follows what opens.** Sheets and small menus take it, arrow keys walk a menu, and `Esc` gives it back to what opened it.

### Fixed

- A screen reader was read every change of the status line, and was never told that a reply had finished.
- Snow came back in flat steps when the view got another width or was squeezed for a moment. It keeps its outline now.
- With many memories, every start and every saved memory held OpenHub up, about a second with a thousand of them.

## v0.50.0 - 2026-12-25

OpenHub now improves itself as you use it: it remembers what you taught it, checks that agents keep to it, and does what you ask of it, from any engine. What it is built on is in the [README](README.md#research-behind-it).

### Added

- **Memory** (it was called Lessons; everything you saved is still there). A few rules go with every chat. The others go only with a message they fit, up to five at a time, chosen again for each message. The chip on your message ("3 memories") shows which went, and **Not in this chat** leaves one out.
- **"Remember that…"** is saved at once, with **Undo**. What an agent wants to keep by itself is only offered to you.
- **A list of what waits.** A suggestion you do not answer is no longer lost: it waits in **/ → Agent helpers** until you say Keep or No.
- **Rules about commands are held.** "Use pnpm, never npm": when an agent runs npm all the same, one line says so, and **Fix it** has it set right. After three times OpenHub asks whether to stop such commands from then on. **Allow once** and **Only warn** are always there.
- **Change OpenHub by asking the agent**, with every engine: "turn the sound off", "use the subtle moves", "switch to Opus", "forget the rule about npm". Small things happen at once, with Undo. What touches safety, money or your data waits for your click, in Auto mode too. Keys, passwords and addresses only you can enter; the chat shows where.
- **Removed is not lost.** A removed memory can be restored, or erased for good from every copy. **Export** and **Import** take everything along in one file.

### Changed

- **Memory has a second copy** in your home folder (`~/.openhub/memory`), with a copy for each day. If VS Code's own state is reset or damaged, your memory comes back at the next start. Agents cannot open that folder, and commands that reach into it are asked about.
- After a change you took back or a reply you stopped, OpenHub now also looks for a lesson in what you write next, in any language.

### Fixed

- **With more than ten lessons, some were never sent**, and those for all projects went last. Now each one is sent where it fits.
- **More than 500 lessons:** the oldest were deleted without a word. None is dropped any more.
- Two lessons that say the opposite were both sent. Now the list shows them and asks which one holds.

## v0.49.0 - 2026-12-25

MCP servers work again in Claude Code, you sign in to them from the chat with every engine, and the snow behaves like snow.

### Added

- **Sign in to an MCP server from OpenHub.** A server that wants a sign-in, or whose sign-in has ended, has a **Sign in** button in **/ → MCP servers**. Your browser opens, and the server connects when you are done: with opencode, Claude Code, Codex, Direct BYOK and Copilot. In a chat, one line says which server is waiting for you.
- **What is wrong, and what helps.** A server that does not work says why in plain words (its program was not found, it refused the token, it did not answer) with the next step and **Try again**.

### Fixed

- **Claude Code: servers that run as a program** (Playwright, Serena and most others) failed with "Failed to connect", above all on Windows. The secret check of version 0.46 changed how Claude Code starts them. It no longer touches them.
- **Claude Code:** the list showed what the last run had seen. Refresh now asks again.
- **opencode 2: "the initialize handshake is not accepted".** A server that takes long to start, like Serena, was asked in two versions of the protocol and then refused both. **Fix** next to it writes the right one into your `opencode.json`.

### Changed

- **Snow.** The message box starts bare, the snow gathers on it as it falls, and Agent Smith rises with it. Hold the mouse on it and that spot breaks off and falls out of the view. When you send a message, all of it breaks into pieces and falls.
- Everything that falls passes behind the message box, never over your words, and the flakes go on behind it to the bottom.
- The falling pieces are moved by the browser itself, so they stay smooth while a reply starts. On a slow computer the snow and rain draw less, step by step, instead of slowing the chat.

## v0.48.2 - 2026-12-25

### Fixed

- **Passwords in pictures beside a label that is not English.** "Пароль", "密码", "パスワード", "पासवर्ड" and "كلمة السر" were unreadable to the picture check, so the password beside them went out. Now it is covered when it has the shape of a password. One made only of words, digits and dashes (`maple-tiger-263`) still passes.
- **Two agents compared side by side: their changes are always counted.** On Windows about one comparison in twelve said "0 files" for an agent that had changed files, and its **Keep** and **Review changes** could not be used. When git really cannot tell, the card now says "Changes not counted" and both buttons stay.
- **Product names are no longer taken for keys.** `Galaxy-S24-Ultra` in a message, or `llama3.3:70b` below the word "tokens", made the secret check ask.
- **The first snapshot of your files is much faster on Windows.** A project of a thousand files took 9 seconds there and now takes about one. The first message in a new project also waits about half as long for it. When it was not ready with the first message, the chat could not show or undo that turn's changes.
- **Undo with Windows line endings.** In a project whose `.gitattributes` converts line endings, Undo of a file with Windows line endings said the file had changed since. Now it puts the file back exactly as it was.

## v0.48.1 - 2026-12-25

### Fixed

- **Send later with a picture or a large file.** When the secret check was still reading the attachment at the time you picked, the message went out up to 20 seconds late. Now it goes as soon as the check is done.

## v0.48.0 - 2026-12-25

OpenHub suggests a skill when one fits what you asked, and turns a task you repeat into a skill of your own.

### Added

- **A checked skill for what you asked.** Ask for a review, tests, a pull request or one of about 25 everyday jobs, and one line after the reply offers the skill of OpenHub's catalog that does it: **Install**, or × to skip it for now. A low-cost model is asked once whether it fits. **Use it now** asks again with the skill, in the same chat.
- **Make a skill of what you repeat.** The third time you ask for the same task, in three different chats, OpenHub offers to write it down. You edit the draft and press **Save**; then `/` and its name brings it into any chat, with every engine.
- **Skill suggestions** in **/ → Agent helpers**: the tasks you asked for more than once, your own skills, **Write a skill**, and the switch (`opencodeHub.agentHelpers.skillSuggestions`, on at first). What is noticed stays on your computer, for 30 days.

### Fixed

- A skill you installed was not seen by Codex or OpenCode 1 until they started again. They now read the skills again after every install, update and removal.
- OpenCode 1: a message sent in the moment OpenHub started its server again could get no answer. It now waits for the server.

OpenHub recognises requests in English only for now.

## v0.47.0 - 2026-12-25

Attach any file, from any folder of your computer, and every engine can work with it. Click it to see what is in it.

### Added

- **Every kind of file.** Word, Excel, PowerPoint, OpenDocument, RTF and PDF files go to the model as their text, a ZIP as its list, and text in any common encoding as it is. OpenHub reads them on your computer. Before, the model got unreadable characters, or nothing. A video, a sound or a program is attached by its name and place, and its chip says **name only**.
- **Click an attached file to see it**, before you send it and in the sent message: a picture, an Excel sheet as a table, a document with its headings, the text of anything else. Close it with ×, `Esc` or a click elsewhere.
- **The file window of your own computer.** **Attach file** and `/attach` open it, also in a WSL, SSH or container window, where VS Code's dialog shows only the other machine and stays open when you click elsewhere. In WSL you go straight to your Windows folders.
- **The message box says how to drop files**: "Ask OpenHub, or Shift + drop files". The frame says how many you are about to attach. A drag that enters the chat straight from another window needs no `Shift`.
- **Hold the mouse button on the snow** of the start screen and it breaks off under the pointer and falls out of the view. Hold it still and the hole crumbles wider, or draw it along the snow to clear a way.

### Changed

- The **+** menu has three choices instead of eight: **Attach file**, **Terminal output** and **GitHub issue or PR**, plus **Debug session** and **Failed tests** while there is one. **Terminal output** takes what you selected in the terminal, else the last command. A PDF is attached like any other file; `@` finds the files of your project.
- A file may hold 50 MB, up from 5 MB. A picture larger than 5 MB is attached by its name.
- What you attach from outside the project is copied into OpenHub's own folder, where the engine can open it. Copies you have not used for 60 days are removed.
- The secret check reads these files too: a password in a Word file is found, and when you mask it the engine gets the masked text and not the file.
- Diagrams in replies are drawn by Mermaid 13. They look a little different, and the part of the extension that draws them is half the size.

### Fixed

- On a snow day the message box had snow on it while none was falling yet, for some seconds after OpenHub opened. Flakes now fall from the first moment, also while VS Code is still busy starting.
- A lesson, a closed notice or another choice could be forgotten when something else was saved in the same moment. v0.45.0 fixed most of these cases; VS Code can also bring an old value back a fifth of a second later, and that is handled now.
- A dropped file with `#` in its name could be attached under a shortened name.
- An SVG was sent as a picture, which no model takes. It goes as text.
- A PDF with a password in it could be sent whole when its text was masked. Now only the masked text goes to the model.

## v0.46.0 - 2026-12-25

The secret check now covers attached files, pictures and what agents read, not only what you type. It asks in one line instead of a card, and mostly once. And the whole app shows one notice at a time.

### Added

- **What agents read is checked.** A file, a command's output or an MCP tool's answer goes through the check on your computer before the model gets it. A secret becomes a name such as `[SECRET password-7f3a: kept by OpenHub]`; when the agent writes the file again, the value is put back. A grey line says "Kept 1 secret from the agent". Works with Claude Code (2.1.295 or newer), Codex, OpenCode 1 and 2, Copilot and Direct BYOK; **/ → Secret check** says how far with each.
- **Pictures are read before they are sent.** A small reader inside OpenHub finds keys and passwords in screenshots and covers them with black boxes. Click a box to uncover it. Nothing is downloaded and no picture leaves your computer for it.
- **Files attached by their path**, also with `@`, are checked too.
- **When the check can't run, you choose** Stop or Continue, once per chat.
- **Secret check** in the **/** menu: a switch for messages and files, pictures, and what agents read, and how often to ask.

### Changed

- **One line instead of a card.** "Password in message · **Mask and send**", with the other choices behind the arrow. **Send anyway** asks once more. With several secrets, click a marked value to leave it as it is.
- **It asks once.** After **Mask and send**, later sure finds in this project are masked without a question, and a grey line says so with **Ask me again**. A doubtful find is still asked about.
- **It finds more in what you send:** passwords in commands (`mysql -p…`, `curl -u`), config files, tables and other languages, keys broken over two lines, and values in base64.
- **One notice at a time** over the message box, the most important first, the others behind "+3". They wait while an approval is open. Agent Smith stands behind them and looks over the edge, wherever you put him, so he never covers one. **×** hides a notice for the day; a second time, for good. At most one offer a day, and none while an agent works.

### Fixed

- The Codex line about its command guard came in every new Codex chat. It now comes once.
- "Secrets kept from the engine", "Prompt caching is off" and the failed tests notice came back after you closed them.
- A file name with "key" or "token" in it could make the words after it in a JSON text count as a secret.
- With a secret only in an attachment, the message in the box could not be read while OpenHub asked.

It finds most secrets, not all. The extension is about 6 MB larger, for the picture reader.

## v0.45.0 - 2026-12-24

The start screen is alive: it greets you by the time of day and has a sky of its own for each day. All of it is gone as soon as you send a message.

### Added

- **Living start screen.** Good morning with the sun where it stands, a night with stars, the moon in its real phase and a shooting star now and then, rain that swells and eases, snow in winter. Each week has two days with a thunderstorm and two nights with northern lights, on random days. It goes by your computer's clock and calendar only: no location and no network.
- **Snow settles on the message box**, a full drift in about ten minutes. Click it to clear that spot. Agent Smith stands on it, leaves footprints, and a hollow where you drop him. In the rain he splashes.
- **He brings what fits**: a coffee in the morning, an umbrella in the rain, a lantern late at night. He waves hello and follows a big shooting star with his eyes.
- **Remarks.** Now and then he says a dry or a kind line, at most six a day, none twice until he has used them all up. They come with the extension; no model writes them and nothing is sent.
- Two switches in the `/` menu: **Living start screen** (`opencodeHub.chat.livingStart`) for all of it, and **Agent Smith’s remarks** (`opencodeHub.avatar.remarks`).
- It holds still while another window is active, while a panel is open and after three minutes without a touch. With *reduce motion* or a high contrast theme there is only the greeting.

### Changed

- Snow falls on some winter days, no longer on every one. **Winter look** now means those days and his winter clothes.
- Agent Smith stands in front of an open menu instead of behind it, and a click there still goes to the menu.

### Fixed

- **Two files were missing from the published extension**: agents could not use saved secrets or OpenHub's own tools, and the secret check before a push did nothing. A test now compares the package with what the build makes.
- **Lessons, spelling words and other small settings could be lost** when OpenHub saved two things at the same moment: VS Code then put an older copy of all of them back. OpenHub now saves one after the other.
- Agent Smith slept on after the first click or key press on the start screen. He wakes up at once.

## v0.44.1 - 2026-12-24

With Codex 0.180.0, a command could leave Codex's sandbox without you being asked. It can't any more.

### Fixed

- **Codex 0.180.0 approves by itself what wants out of its sandbox**: a model of Codex decides, and the chat showed nothing of it. This happened with OpenAI's own service and the default sandbox (`workspace-write`). OpenHub now tells Codex to send such requests to OpenHub, which refuses them, as with every Codex before. If you want Codex's own reviewer, set `approvals_reviewer = "auto_review"` at the top of `~/.codex/config.toml`: a choice of your own stays.

## v0.44.0 - 2026-12-24

Correct an agent once, and every engine knows it from then on. And OpenHub tells you when a reply passes only because a test or a check was switched off.

### Added

- **Lessons.** After you correct an agent ("No, this project uses pnpm"), one quiet line offers to remember it, for this project or for all of them. What you save goes with the first message of every new chat, on every engine. The same offer comes when the same failure is fixed the same way a second time. Nothing is saved without your click, × is a no for good, and a lesson that holds a secret is refused.
- **The list of your lessons** in **/ → Agent helpers**: add, edit, move between this project and all projects, or remove. A lesson you have not touched for 60 days asks once whether it is still right.
- **Copy to AGENTS.md** puts this project's lessons in the file your team shares. You see the lines first, and OpenHub commits nothing. An engine that reads the file does not get them a second time.
- **Lessons are shared by Windows and WSL** on one computer, and stay when OpenHub is uninstalled (**Remove all** deletes them). **Sync to my other computers** is off until you switch it on: it uses VS Code's own Settings Sync, so the lessons are then stored with your Microsoft or GitHub account.
- **Weakened checks.** After a reply, OpenHub reads the changed lines for tests that were switched off or removed, silenced lint rules and type checks, and loosened settings, and shows them on a card. **Restore it** has the agent put them back and fix the cause; **Skip** leaves them. It only warns, and asks no model.

Both are on, with a switch each in **Agent helpers**. Lessons cost one small request to a low-cost model, only after a message that looks like a correction. It knows the usual English ways to correct someone; in other languages, add a lesson yourself.

## v0.43.1 - 2026-12-24

Two more skills in **Set up your agents**, for pull requests a reviewer understands at a glance and for finding bugs in a running app.

### Added

- **visual-pr** (Cristian Crețu, MIT): the agent captures your change on both branches and puts it in the pull request as before/after screenshots, GIFs or slowed-down frames, with charts for backend work. It needs GitHub's `gh` 2.99 or newer, Python with Pillow, ffmpeg and, for web pages, Playwright. It uploads the pictures to GitHub, so check them for private data first.
- **dogfood** (Vercel, Apache-2.0): the agent tries out a running web app like a tester and writes a bug report with screenshots, videos and steps. It needs the agent-browser CLI. Point it at a test site: it submits forms and tries create, edit and delete.

### Changed

- Matt Pocock's **pr** skill says what it does: a summary in small diagrams, before/after evidence, and how risky the merge is. It lays the pull request out; visual-pr makes the pictures. They work well together.

## v0.43.0 - 2026-12-24

Codex answers again for everyone who has the Codex desktop app's plugin. The first start shows the exact command for the engine you picked. And every notice in the chat is now the same small card.

### Added

- **Install and sign in from one small card, on every engine.** It shows the exact command, such as `npm install -g @openai/codex` or `codex login`, with **Copy**, and a button that runs it in a terminal. After an install the engine starts by itself. Copilot opens VS Code's own sign-in, Direct BYOK asks for a provider, and opencode without a sign-in says in one line that it uses the free models. Before, a missing engine was a red box with a long sentence, and no card showed a command.
- A path in the settings that leads to no file is said as such, with **Open setting**.
- **Trust…** on the start screen of an untrusted folder opens VS Code's page for it.

### Fixed

- **Codex refused every message** with "Error loading config.toml: invalid transport in `mcp_servers.codex_app`". It was neither the sign-in nor your `config.toml`: OpenHub passed an on/off switch for every MCP server Codex lists, and for a server that a Codex plugin brings, Codex takes that switch for a new server without a command. Now only a server you switched in OpenHub is mentioned, and a plugin's server is switched where the plugin has it.
- **Claude Code lost the MCP servers of all plugins, and the account's connectors,** as soon as one server was switched off in OpenHub. Only that server is off now.
- **The card of running agents came and went** each time the reply ran a command of its own. It now stays in one place over the message box for as long as agents or commands run; only the line above it changes. "Stop ends the turn and its agents" stays too.
- Signing in to opencode from the chat failed in the terminal when `opencode` was not on its PATH, or when its path has a space on Windows. The path OpenHub found is used, in the form PowerShell takes.
- "Use /login to sign in" was added to Codex errors that had nothing to do with signing in.

### Changed

- **Every notice is small and looks alike.** 26 of them, from the budget warning to a stopped command, are now two lines: what happened with one button, then one short fact and the other choices as links. A longer explanation is behind the arrow. What you should know before choosing, such as "It may already have run", is always in view. The border says the kind: your engine's colour for something to do, amber for a warning, red for a stop, grey for information. Offers are one line without a box. Approvals, questions and plans stay as they were.
- Notices about the whole chat (sign-in, a session that is open in a terminal, dictation) stand over the message box and no longer scroll away.
- × on "Talk instead of typing" and "Skills and MCP servers" hides the line for good. Both stay in the `/` menu.
- **Agents are on the same folding card as background commands**: "Agents · 1 of 3 done". Open it for a line per agent with what it does right now; click one for its steps. It stays open or folded as you left it. It takes the place of the box under the last message and its **Details** window.

## v0.42.0 - 2026-12-23

A design canvas that you watch being drawn, on every engine. The agents of a reply as a picture you can click. And a quieter start screen.

### Added

- **Design canvas.** Ask for a mock-up, a wireframe or a design, or use `/design <what to design>`, and the model draws it on a canvas while you watch, usually three directions side by side. Click any part to say what should change, and press **Build this** on the one you like: the agent builds it in your project. It works on every engine; Copilot and Direct BYOK cannot change files, so there the button is **Get the code**. Designs run no scripts and load nothing from the network. They are kept in the conversation. `opencodeHub.design.auto` turns off drawing for plain requests and opening by itself.
- **The agents of a reply as a diagram.** When a model starts several agents, the reply shows who started whom. Each agent is Agent Smith in a look of his own, with a name that hints at its job (Ledger, Litmus, Cipher). Click one for its instructions, its tool calls and its report. **Open large** puts the diagram in an editor tab. It keeps its shape at any width and scrolls sideways when the chat is narrow. A finished reply folds it into one line.

### Changed

- **A quieter start screen.** What was kept from the engine is one small line; click it for the list. Sessions that wait for you are the first rows of **Continue**, marked **Question** or **Approval**, instead of a banner that said it again.
- **Inside a chat, a session that needs you is one thin line** beside Agent Smith: its name glows for a few seconds, and the button has the colour of your engine.
- The number on the chat's icon, its tab and the status bar show only while the chat is out of sight.
- **Models are ordered by the day they were released**, on every engine, in the short list and under **More models**. **NEW** marks a model for its first 30 days, until you pick it. Each model takes one line.
- The agent map is the same diagram, and also opens for agents of earlier replies.

### Fixed

- **The newest model could be missing from the top of the list**: with Claude Code, Opus 5.6 stood far down, because "Default" and "Opus Plan Mode" took its place.
- On a short panel the top of the start screen was cut off and could not be scrolled to.
- A waiting session was sometimes called "Untitled session" although it had a name.
- A queued or refused `/preview` message came back into the message box with OpenHub's instructions for the model in it. Now it comes back as you typed it.

## v0.41.0 - 2026-12-23

OpenHub notices when a session is also open in a terminal, before two agents get in each other's way.

### Added

- **Claude Code: a card when the session is also open** in a terminal, the Claude desktop app or Anthropic's own extension. The two do not see each other's new messages, and going on in both splits the conversation. **Use a copy** goes on in a session of its own, with the original left where it is; **Continue here** goes on all the same.
- **A message waits while a reply is being written there**, with Claude Code and OpenCode 2, and goes out by itself when that reply is done. **Send now** does not wait. With OpenCode 2 one quiet line over the message box says it, because both sides share one conversation and nothing gets lost.
- **What was said there shows here** as soon as the reply in the terminal is done, without opening the session again.
- **In the history** a tag says which sessions are open or working in a terminal: open and working for Claude Code, working for OpenCode 2.

OpenCode 1 gives no sign of what its terminal has open, so nothing is shown for it. Codex cannot be asked beforehand: its card comes with the first message it does not take (v0.40.1).

## v0.40.1 - 2026-12-23

### Fixed

- **Codex: a session that is also open in a terminal** no longer answers with a raw error ("thread already has an active writer") and loses your message. Codex lets only one side use a session at a time. OpenHub now says so in plain words, puts your message back in the box and offers **Send when free**, which sends it by itself once the terminal has let go, and **Use a copy**, which goes on in a session of its own that knows the whole conversation. After you quit Codex in the terminal it can keep the session for about a minute.
- What was said in the terminal meanwhile shows in the chat as soon as the session is free.
- Claude Code and Codex: messages added in a terminal could show twice in the chat when it was read twice at the same moment.

## v0.40.0 - 2026-12-23

Long commands run in the background while you go on in the same chat, the secret check finds keys of any format, and your MCP switches stay after a restart.

### Added

- **Run in background.** A command that still runs after 10 seconds gets a card with its last output and **Run in background**: the reply goes on, the command keeps running, and you can send the next message. Servers and watchers move by themselves in seconds, other commands after 2 minutes (`opencodeHub.chat.backgroundAfter`). Claude Code and OpenCode 2; Codex goes on by itself within 30 seconds. OpenCode 1 cannot do it.
- **One card for everything in the background**, over the message box: output, a server's address, and **Stop** for each. When a command ends or you stop it, a plain line stays in the conversation at that moment, and the agent is told with your next message when its engine does not tell it.
- **The secret check finds keys of any format and length** before they reach a model: over 400 more formats (from Betterleaks, refreshed every week), values you call a key or password in words, anything that looks random, and the values of your `.env` files and environment. For finds it is not sure of, the card offers **Not a secret** and does not ask about that value again. The guide says what can still pass.
- **Spelling as you type**, on every engine: click a marked word, or press `F7`, for a fix. English, with the words of programming; code, paths and other languages are left alone. It runs on your computer.
- **Charts you can explore:** point for the values, click a name to hide it, drag to zoom, switch between lines, bars and numbers, open at full size, save as a picture.
- **Winter look**, December 15, 2026 to February 28, 2027: snow behind the empty start screen, gone once you send a message, and Agent Smith in a hat, a scarf and mittens with winter moves. One switch in the `/` menu.

### Changed

- **Steer now is called Send now**, is always in view on a queued message, and moves a running command to the background first, so the agent reads your message at once. The agent is told that the command's result is not known yet. Codex takes messages during a reply now too.
- **Newest models on top**, on every engine, marked **NEW** when newer than yours; the ones you used lately come below.
- **Suggested next is now Next step**, a line that folds like the others, and is off until you turn on **Suggest next step** in the `/` menu.
- Every card and message in the chat has the same left and right edge, at every width.

### Fixed

- **MCP servers no longer switch themselves off, or on, after a restart.** opencode forgot a switch when its server ended, and Codex could not remember "on" for a server its config turns off. OpenHub keeps your choice per project and applies it at every start; your config files are not edited.
- Codex: a server the agent started no longer dies when the reply ends, and **Stop** also ends the command that was running.
- With an older Claude Code that does not say which version its `opus` runs, the newest version was missing from the list. It is there now.
- The message box grows when the panel gets narrower, instead of hiding the end of your text.
- The account line on the start screen is no longer stretched across the chat.

## v0.39.1 - 2026-12-22

### Fixed

- **An agent's look at your running app** no longer fails with "The browser did not answer in time" when Chrome or Edge starts slowly, as its first start on Windows can. The browser now has up to a minute to start, apart from the time for the page, and a message of its own when that is not enough. Its temporary folder is also removed when the browser closes late.
- **OpenCode 1**: a request with a saved secret failed when you took more than a minute to approve it. It now waits for you.

## v0.39.0 - 2026-12-22

Seven helpers for your agents, on every engine: the editor checks their edits, a fresh agent reviews larger changes, and more. Their switches are in the `/` menu under **Agent helpers**.

### Added

- **The editor checks every edit.** After the agent changed files, VS Code's own language tools look at them and at the files that import them. New errors go to the agent, which fixes them before you see them: in the same reply on Claude Code, OpenCode 2, Direct BYOK and Copilot, as a short follow-up on Codex and OpenCode 1. The chat shows one quiet line, and **No problems left** when they are gone.
- **Larger changes get a reviewer.** After a reply that changed 3 files or 80 lines, a fresh agent on a low-cost model compares your request with the changes and lists what is missing or wrong. It changes nothing: **Fix it** or **Ignore**. This uses a few thousand extra tokens per larger change; it does not run while your monthly budget is used up.
- **Find and rename like an editor.** Two tools for every agent that ask VS Code's language servers: where something is defined or used, and rename it everywhere. A rename asks first where the agent's own edits do, leaves protected and unsaved files alone, and can be undone like any change.
- **The agent sees your app.** In web projects the agent can open your running app, take a picture and read the browser errors. It uses the Chrome or Edge you have, in an invisible window without your sign-ins, and only addresses on this computer unless you allow a host.
- **Noticing circles.** When the same command failed three times, or one file is edited over and over between failures, OpenHub tells the agent to question its first idea and offers you **Stop and discuss**.
- **Project card.** How to test, build and run your project and what lives where, written once from your scripts and file names, checked by running it when you say so, and sent with every new chat on any engine. A line that stops being true is marked and no longer sent.
- **Think hard, then work fast**, under the effort slider: a high level for the plan and the final check, a lower one for the work in between. A message that changes files becomes up to three turns; a question stays one.

### Changed

- **How far to go explains itself.** An info button next to Depth, Aim for, Tests and Keep says what each choice makes the agent do and when to use it.
- **Chat names come from a low-cost model**: Haiku 5.5 on Claude Code, GPT-6 Luna on Codex and Copilot, the same provider's small model on opencode 1 and with your own keys (Anthropic, OpenAI, Google, DeepSeek). OpenCode 2 and local models use the chat's own model, and so does every engine when the small one is not there.
- **What is slowing my replies** counts OpenHub's own tools on every engine, about 400 tokens for all three.

## v0.38.0 - 2026-12-22

Prompt caching on for every engine, local models that say what fits your computer, and MCP tools that only read without asking each time.

### Added

- **Local models** (`/` menu): the models Ollama and LM Studio have on this computer, whether each one fits your memory and graphics card, and a slider for how much context to load it with. Load, unload and use a model from there. OpenHub asks the two programs only when you open the sheet or use one of their models.
- **A card when prompt caching is off**, for the engine it is off for. Caching is on by default with every engine, so normally you see nothing. When something switches it off (`DISABLE_PROMPT_CACHING` for Claude Code, `setCacheKey: false` on a provider in opencode's config, `promptCaching: false` on a Direct BYOK provider), the chat says what it is, where it is set and what it costs. **Turn caching on** does that for this engine in OpenHub and leaves your files alone; **Keep it off** is remembered. New setting `opencodeHub.promptCaching.keepOn`.
- **When caching looks off**: with any engine, also Codex, Copilot and gateways, the chat says so when three long replies in a row read nothing from the cache.
- **Read-only MCP tools without asking** (Direct BYOK and Copilot): a switch per server, off by default, and **Always allow reading** on the approval card. "Read only" is what the server says about its own tools, so turn it on only for servers you trust. Protected files and dangerous commands are still stopped.
- **Your Claude sign-in ends soon**: a reminder in the last three days, with **Sign in again** and **Remind me tomorrow**. It appears when the Claude Code CLI reports the date.
- **Right-to-left text**: messages, replies, lists and session names in Hebrew, Arabic and other such scripts read from the right. Code stays left to right.
- **More of what Codex does**: pictures it looks at, instructions a hook adds, other tools, and what an MCP server says while it works. An agent that was interrupted says so.

### Changed

- **Prompt caching is on for every provider of Direct BYOK**, not only Anthropic's own address: gateways that speak Anthropic's format, and Claude and Qwen models through OpenRouter, which have to be asked for it. A provider that refuses gets the request again without it.
- **Effort is remembered per model** instead of per engine. Claude 5.6 models start at their own default (medium) until you choose a level.
- Prices for Claude Opus 5.6 and Sonnet 5.6, and the other models that changed.
- A picture you paste, drop or pick is made smaller before it is sent (at most 2000 pixels on its longer side), so large screenshots no longer fail.

### Fixed

- Prices you set for a Direct BYOK provider on your own computer, and the price of Codex's **Default** model, were missing from the model details.
- With two windows open on the same folder, a reply could now and then show no changes and offer no Undo.
- A file over 5 MB was left out without a word. The chat now says so.
- Dictation: a problem with the network, a proxy or a certificate is named, with **Open proxy settings** where that is the fix. Needs OpenHub Voice 0.2.2 for the exact cause.
- The empty part of the effort slider was white in dark themes with some accents.

## v0.37.0 - 2026-12-22

Replies that start sooner, Codex word by word, long chats that open at once, and new tools: live visuals, a second opinion, a backup model, a view of what slows your replies, and a calmer screen.

### Faster

- **Codex replies appear as they are written.** Words, reasoning summaries and command output show up piece by piece instead of all at once at the end. OpenHub keeps one `codex app-server` running for this. When it does not start (an older Codex CLI, for example), each message runs `codex exec` as before, and a message is never sent twice. Turn it off with `opencodeHub.codex.stream`.
- **Your last chat, at once.** When VS Code opens, the chat you had open last is on screen straight away, from a copy on your computer, while the engine starts. You can read and type; a message you send waits under Queued and goes out once, when the engine is ready.
- **Long chats open at the newest messages** and add older ones as you scroll up. Search, bookmarks, the agent map and Select all still reach the whole conversation. Streaming in a long chat uses less processor time.
- **Replies start sooner in large projects.** OpenHub reads your files for Undo ahead of time, and still checks every file when you press Enter.
- The first words of a reply show the moment they arrive.
- A broken MCP server no longer holds your message (Direct BYOK and Copilot): it waits at most 1.5 seconds, goes on with the servers that are ready and says which one is missing.
- History opens faster, long Claude Code and Codex conversations no longer make VS Code stutter while they are read, and a long chat is saved bit by bit instead of as a whole.
- Direct BYOK with Anthropic uses prompt caching, so follow-up messages in a longer chat cost less.
- opencode's version is remembered, so its server starts without asking for it first. A sign-in to Claude or ChatGPT in the browser is noticed as soon as it is written to disk.
- Claude Code keeps fewer programs open when your computer is short of memory. Agent Smith stops drawing while a panel covers him, and the dictation ribbon needs less.

### Added

- **What is slowing my replies** (`/context`, or the `/` menu): how much each MCP server, instruction file and your skills add before your first message, with switches for servers and skills for this project only. Your own config files are not edited.
- **Say how far to go**: a small button in the message box sets depth, time and tests for the next message. It adds one short line you can read first; on Normal it adds nothing.
- **Second opinion**: under a reply that changed files, a fresh agent checks the changes and lists what it would fix. You tick what you want. The reviewer changes nothing.
- **Backup model**: pick one in the `/` menu. When a plan runs out or a provider is down, a card offers to carry on there or to wait. It always asks, and says when the backup is billed per token.
- **Live visuals**: ask for a 3D model, an animation or a drawing with sliders and it runs inside the reply, in a sealed frame without network, files or access to the chat. Turn it off with `opencodeHub.chat.liveVisuals`.
- **Charts** from the numbers in a reply, and **pictures** that a tool or an engine returns, right in the chat.
- **Where the time went**: the info button under a reply and `/doctor` show each stage from Enter to the first words.
- The line above the message box names the step in plain words (*Running tests*, *Reading files · 6 files so far*). With opencode it also says when a quiet command last printed something.
- **Dictation is ready when you are**: rest the pointer on the microphone and the speech model starts loading; click and it records at once, even while the model still loads. Pointing never opens the microphone. Needs OpenHub Voice 0.2.1.
- **47 more skills in Set up your agents**, each read, then pinned to a commit and a checksum: 25 more from pstack, five from Superpowers, four from Cursor (both new collections), six from OpenAI, five from Anthropic, Google's skill for ADK agents, and agent-browser for controlling a real browser. The catalog has 215 entries.

### Changed

- **Fewer buttons in the message box.** The agent, how far to go, approvals and Send later are behind one button next to the model's name. It has words only for what is not on its usual setting, and always says **Auto** when the agent does not ask.
- **Start with your next step.** A new chat offers to continue your latest session, and to review the files you changed but did not commit. That click only writes the request in the message box; you send it.
- **Search results you can click.** An opened search lists links to each file and line. File reads and web pages link to their file or address. **Raw** shows the input and output as before.
- **Red only when the reply failed.** A step that failed on the way keeps its own red line; the "Worked for…" summary stays quiet and says how many failed.
- **Your most used commands first** in the `/` menu. Agent Smith's switches moved to the end.
- **Usage › Session** leads with the figure the engine's own app shows and lists OpenHub's own requests (names, suggestions, side questions) on a line of their own.
- Codex: naming a session now sends about 4 KB instead of about 41 KB.
- Google's bigquery-basics and cloud-run-basics left the skill catalog. Installed copies stay.
- Snapshots that no Undo needs any more are cleaned up once a week. Token usage, drafts, messages for later and comparisons moved out of VS Code's settings storage into OpenHub's own files.

### Fixed

- **Never a wrong Undo.** If the agent began before the file snapshot was ready, the turn now says "Changes not tracked for this turn" and links to Source Control, instead of offering an Undo that could take out the wrong lines.
- opencode: forking or rewinding a session no longer counts its earlier replies a second time in the usage totals.
- Claude Code: the tokens of a reply's sub-agents, and of a reply you stop, are now counted. Codex: a stopped reply shows its tokens too. Totals recorded before this version are not corrected.
- Direct BYOK: long Claude answers are no longer cut at 8,192 tokens, and an answer that reaches the model's limit says so.
- Search in the chat: letters typed right after `Ctrl+F` are no longer typed over.
- Controls no longer stick out of the message box in a narrow side bar.
- Dictation: pressing Stop twice could end a dictation before its last words arrived.

## v0.36.1 - 2026-12-21

### Changed

- Cost estimates: the list prices that ship with the extension were refreshed. 11 new models (google/gemini-helium, huggingface/CohereLabs/c4ai-command-r-08-2024, huggingface/meta-models/Muse-Glimmer-1.5-30B, huggingface/mistralai/NemoChonk-Flash-422B-A24B-Preview, huggingface/mistralai/NemoChonk-Nano-95B-A7B-Preview, huggingface/PrimeIntellect/INTELLECT-4, …), 24 changed prices, 11 retired models removed. Copilot's prices were refreshed from GitHub's published list.

## v0.36.0 - 2026-12-19

Set up your agents, reorganised: one list of categories, a small set of essentials, 97 more entries, and a secret check before an agent pushes.

- **Start here, Browse all, Installed.** The setup sheet has three tabs and a search box on each. Every skill and MCP server is in exactly one of 11 categories (Token optimization, Security, Code review and PRs, Planning and tracking, Testing and debugging, Architecture and diagrams, Frontend and design, Data and SQL, Cloud and DevOps, Agent building, Documents and writing) and appears once; the "Token saving" group no longer shows twice.
- **Essentials, recommended for everyone** (ticked; untick what you do not want): ponytail, karpathy-guidelines, grill-me, scan-secrets, security-review, security-and-hardening, code-review, diagnosing-bugs, archify and asd-ste100, about 1.2k tokens in every session. caveman and token-efficiency are no longer ticked for you. Below it, packs you add with one tick: more token optimization, security review, architecture diagrams, Anthropic, OpenAI, Google, Matt Pocock, pstack and Noodle, Databricks, and the role bundles.
- **170 entries, up from 73**: all 26 of Addy Osmani's Agent Skills, 21 from pstack and 24 from Noodle (Lauren Tan), 20 more from Awesome GitHub Copilot (AI and general software development only), Karpathy Guidelines, ASD-STE100, GitGuardian's hook installer and Google's Cloud Run skill. Each was read and pinned like the rest.
- **Filter by type and by collection.** A collection (Anthropic Skills, Addy Osmani's Agent Skills, pstack …) lists every skill of that publisher, most installed first, with the install count skills.sh showed on the day the catalog was refreshed.
- **Recommended** marks the one or two top picks of a category. **Token optimization shows what independent tests found**, not the project's own claim: ponytail lowered cost in two tests; caveman is mixed; Headroom and snip are listed as external tools with their results and a link to their setup steps. OpenHub does not install them.
- **Similar skills.** Skills that do the same job (three tdd skills, four code reviews) fold under the recommended one. Ticking a second one asks **Swap to this one** or **Keep both**. Two skills that install into the same folder (the two `unslop`) can only be swapped.
- **What it costs.** The footer adds up the tokens your selection puts into every session, with a meter: Light, OK or Heavy. **Installed** lists what you have, largest first, and says when two installed skills do the same job.
- **Secret check before an agent pushes** (on by default). When an agent runs `git push` from OpenHub, the commits it would send are checked for tokens, keys and passwords first, and the push is stopped when one is found. The message names the commit, file and line, never the value. Checked on your computer: Betterleaks or gitleaks when installed, else OpenHub's own patterns; nothing is sent anywhere. Your repository's own pre-push hook still runs, and your own pushes are never checked. Turn it off with **Check for secrets before an agent pushes** in *Commits and pull requests*, in the Essentials card, or `opencodeHub.git.secretCheckBeforePush`. It cannot see a push made through the GitHub API or an MCP tool (see the guide).
- A line with a `gitleaks:allow` or `betterleaks:allow` comment is not reported.
- Command guard: `git push --no-verify` and other pushes that would skip the check are asked about while it is on.
- With AI co-author **On**, OpenHub's hooks folder now stays in place for the push check (it removes nothing from commit messages).
- Fixed: the GitGuardian scan-secrets skill could not be installed, because the files its pin leaves out were not left out at install.
- The secret card over the message box shows fewer than four characters of a short value.

## v0.35.0 - 2026-12-19

Dictation that is easy on your laptop, and a choice of how hard it may work. Needs OpenHub Voice 0.2.0, which VS Code updates by itself.

- **About half the processor time.** Reported on a four-core laptop whose fan sped up whenever the microphone was on: the speech model now rests while you pause, uses at most two processor threads, and its threads no longer spin between pieces of audio. Measured on that laptop (an i7-7700HQ), Nemotron went from 1.15 s to 0.34–0.50 s of processor time for each second of dictation, recognising the same words. Only one speech model is kept in memory, and it is unloaded a minute after the last recording.
- **Processor use: Eco, Balanced or Performance** in the Dictation settings (`opencodeHub.dictation.level`). Eco runs on one thread and moves to a lighter model as soon as Nemotron keeps the processor busy; Balanced (the default) moves only when Nemotron can't keep up; Performance always uses the model you chose and keeps it loaded longer. The first move shows one quiet line ("Using X-ASR · balanced: Nemotron kept this computer's processor busy. Dictation starts with it here from now on."); it is remembered on your computer, and the line under the choices says what was measured, with **Measure again**. Replaces *Switch to the light model by itself* (`opencodeHub.dictation.autoFallback`).
- **Three speech models.** **Nemotron · all languages** (475 MB) is the new default: as accurate in English as the English-only model it replaces, and it knows about 80 more languages. **X-ASR · balanced** (134 MB, new) does English and Chinese and shows words as you speak, at about a third of Nemotron's processor time. **Moonshine · light** (30 MB) stays for older computers.
- **Nemotron · English is no longer offered.** If you downloaded it, it keeps dictating in English until you download Nemotron · all languages, and the settings offer **Remove it (464 MB)**, so you can switch when it suits you.
- With an OpenHub Voice older than 0.2.0, dictation works as before; X-ASR says it needs 0.2.0.

## v0.34.0 - 2026-12-19

Set up your agents in a few clicks, if you want to: skills and MCP servers from a short catalog that OpenHub checks and pins, installed once for every engine.

- **Set up your agents (optional).** A new sheet installs skills and MCP servers for every engine at once, from a short catalog the OpenHub maintainers read and pinned: 60 skills (Sentry, Trail of Bits, Cloudflare, Anthropic, OpenAI, Matt Pocock, Vercel, Google, AWS, OWASP and others) and 13 MCP servers (Context7, GitHub, Playwright, Chrome DevTools, Sentry, Postgres, Supabase, Linear, Notion, Atlassian, Figma, Databricks, Serena). Open it from the welcome screen's **Set up your agents** line or **Skills and MCP** under Customize in the `/` menu; both show **NEW** until you first open it.
- The **Token saving** group (token-efficiency, caveman, ponytail) is ticked for everyone; **I work as** pre-ticks a small bundle for your role (software developer, AI engineer, ML engineer, data engineer, data analyst, lead or reviewer, manager, security-minded). Each item shows its publisher, licence, what it needs, whether it has scripts or posts to GitHub, and what it costs in tokens; the footer adds up your selection. Click a name for its source, pinned commit and the engines that see it.
- **One install for every engine.** Skills go once into `~/.agents/skills` (or this project's `.agents/skills`), which opencode and Codex read; OpenHub links each into `~/.claude/skills` for Claude Code, and lists them for Copilot and Direct BYOK itself (a `skill` tool reads one when the model needs it).
- **Checked before anything is written.** Each skill is downloaded at its pinned commit from GitHub, compared with the pinned checksum, and scanned with the secret check and the command guard; nothing in it is run. A skill with more flagged lines than the maintainers reviewed is held back for you to read.
- **MCP servers in every engine, safest first.** A server is added to opencode, Claude Code, Codex, and Direct BYOK/Copilot together, for all projects: GitHub read-only with three toolsets, Postgres in restricted mode, Supabase and Linear read-only, Chrome DevTools without usage statistics. The result says what still needs you (a sign-in per engine, a variable to set). Also from **Add from OpenHub's catalog…** in the MCP servers sheet.
- **Manage**: what OpenHub installed with the engines that see each one, **Update · reviewed** when a release ships a reviewed new version, Remove, Open folder, and skills found on this computer (never changed; **Link to Claude Code** for one Claude Code does not see).
- **Missing something?** **Request a skill or MCP server** opens a pre-filled GitHub issue in your browser. OpenHub sends nothing itself.
- Databricks skills are installed by the Databricks CLI (`databricks aitools install`) in a terminal, as their licence asks.
- **No surprise updates.** A skill changes only when a new OpenHub release ships a reviewed pin. Archify's own update check is turned off in the agents OpenHub starts (`ARCHIFY_UPDATE_CHECK_DISABLED=1`).

## v0.33.0 - 2026-12-19

Agent Smith now has moves: short one-shot animations for the moments worth noticing, played on top of his mood. Each lasts one to three seconds and then he is back to what he was doing.

- **A power-up when a big job starts.** Goal mode starts, an approved plan starts running, or a turn starts at the model's highest effort: he crouches and charges with crackles, then bursts up with a ring on the floor, shades on.
- **A copy of him for each sub-agent.** While sub-agents run, a see-through copy of him stands beside him for each one (up to four) and types along. Each zips back into him when its agent reports. With 3 or more agents a glow and a ring show on the floor round him; with 6 or more a second ring, orbs that circle him and rising sparks. The canvas on the message box widens while copies are out, so none is cut, and shrinks back afterwards.
- **Tests and builds.** Tests pass: a victory shuffle with a spin and a tick. Tests or a build fail: a pratfall, stars round his head, and he hops up again. A turn longer than five minutes that ends well, or a goal that is reached: the big dance, a moonwalk with confetti.
- **Git.** A commit: he points at a small branch beside his head as a new dot joins it. A push or a pull request opened (`git push`, `gh pr create`, or an MCP tool that creates one): he throws a glowing packet off the screen.
- **Safety.** The command guard stops a command: he holds up a hand behind a shield. A secret is caught in the message box and saved: he catches a key and pockets it. A budget warning: a sweat drop.
- **Session events.** The conversation is compacted (`/compact`, or the engine compacting on its own where it reports it): a deep breath. You switch the model or the engine: a colour sweep that changes him to the new model's colour halfway round. A rewind or fork: a backwards spin.
- **Double-click him** for a dance: the robot, the twist or the floss, picked at random.
- **He sings while you dictate.** While a dictation records and you speak, he holds a mic to his mouth that glows with your voice, with notes rising. He sings only while you speak (with a short hold between words), listens in the pauses, and stops when the recording does.
- **Manners.** One move at a time, at least 8 seconds between two (a newer one waits and is dropped after 10 seconds), at most one dance per turn, and none while you type, while a panel hides the chat, while he sleeps or while you carry him. With *reduce motion* he plays none.
- **Agent Smith moves** in the `/` menu, right under the Agent Smith switch, cycles **All**, **Subtle** (the short moves only: no dances, no aura, no copies of him) and **Off**. It carries a NEW tag until you click it once. Setting: `opencodeHub.avatar.moves`.
- Tests, builds, commits and pushes are read from the commands an agent runs, so they work with the engines that report their commands (opencode, Claude Code, Codex). Without WebGL the flat drawing plays simpler versions (his pose, the copies, the floor glow, the mic). His moods look exactly as before.

## v0.32.0 - 2026-12-19

Commits and pull requests an agent makes from OpenHub now carry only your name: no `Co-Authored-By: Claude …` trailer and no "🤖 Generated with …" line, whichever engine did the work. Commits you make yourself are never touched.

- **Off by default, for every engine.** `/` menu › Options › **AI co-author** (marked NEW until you open it) shows **Off** (the default) and **On** (each engine adds its own line, as it does without OpenHub). The setting `opencodeHub.git.aiAttribution` can be set per workspace: **Set for this workspace only…** opens the Workspace tab of the settings.
- **How it stays off.** Claude Code gets its own `attribution` setting turned off for the sessions OpenHub starts (in the settings file OpenHub already passes; your own Claude settings are not written). Every engine is told once: "Do not add Co-Authored-By, Generated-with or any other AI attribution to commit messages or pull request text." (Claude Code, opencode 1 and 2, Codex, Copilot and Direct BYOK.)
- **A git hook as a backstop.** Git in the processes OpenHub starts for an agent runs a `commit-msg` hook from OpenHub's own storage (never from your repository) that removes AI lines from the message, then hands over to your repository's own hooks (husky, lefthook, `.git/hooks`), which run as before and can still stop the commit. A human co-author, `Signed-off-by:` and `Refs:` are never removed, nor is a person called Claude or Devin. Your terminal is not affected. Add your own lines to remove with `opencodeHub.git.attributionPatterns`.
- **You see what was removed.** A quiet line under the turn: "Commit 3f2a91c · removed ~~Co-Authored-By: Claude Sonnet 5.5 …~~". The sheet counts the lines removed in this workspace and lists what counts as an AI line.
- **Pull requests.** When an agent opens a pull request (`gh pr create` or a GitHub MCP tool) and its text still has an AI line, a card under the turn shows the line struck through: **Remove it** runs `gh pr edit` with the text without it, **Keep it** leaves it, **Don't check pull requests** turns the check off (`opencodeHub.git.checkPullRequests`). OpenHub reads only the agent's own tool call and fetches nothing from GitHub.
- **Outside OpenHub, if you want.** A tick box, off by default, also keeps the line off when you run Claude Code or Codex in a terminal: it adds `attribution` to `~/.claude/settings.json` and the instruction to `~/.codex/config.toml`, keeps everything else, leaves a value you set yourself alone, and removes only what it added when you untick it. The sheet also shows VS Code's own **Git: Add AI Co Author** setting with **Open setting**.
- **Limits.** A commit made through an API (a GitHub MCP tool that creates commits) or with `git commit --no-verify` skips the hook, and the hook needs git 2.31 or later; there only the engine's setting and the instruction apply. Codex has no attribution setting of its own yet, so it gets the instruction and the hook. An opencode server you started yourself (`serverUrl`) gets neither.
- Settings: `opencodeHub.git.aiAttribution`, `opencodeHub.git.attributionPatterns`, `opencodeHub.git.checkPullRequests`.
- **opencode stays up after a restart.** When opencode was restarted (as changing this setting does), the old server's exit could arrive after the new one had started and mark opencode as not running. Only the running server's exit counts now.
- **Agents do not slow down git.** The hooks that remove AI lines no longer include `reference-transaction` and `post-index-change`, which git runs on every ref and index update, so the workspace snapshots opencode takes stay fast. A repository's own hooks of those two names do not run for git commands an agent starts from OpenHub while AI co-author lines are off.
- **NEW tags.** New features carry a small NEW tag where they live (a `/` menu row, a button) until you click them once; then it goes away in every window.

## v0.31.1 - 2026-12-19

OpenHub now sees the OpenHub Voice add-on once it is installed. Before, the card "Dictation needs one more piece" stayed and kept asking to install it.

- **The cause.** OpenHub looked for the add-on in VS Code's list of commands, but VS Code lists an add-on's commands only once the add-on has started, and OpenHub Voice 0.1.0 started only when OpenHub called it. Each waited for the other. This affected every way of installing it: the card's **Install OpenHub Voice**, the Marketplace page, and `code --install-extension` in a terminal.
- **Found by asking it.** OpenHub now runs the add-on's status command, which makes VS Code start the add-on wherever it lives (your own computer, also when OpenHub runs in WSL, over SSH or in a container). This works with OpenHub Voice 0.1.0 as it is.
- **The card moves on by itself.** While the card is open, OpenHub looks again every two seconds. Install the add-on from the Marketplace page or a terminal and the card goes on to the speech model, or straight to recording when the model is already there, with no reload and no second click. A failed install stays on the card until you close it, and is cleared when the add-on turns up after all.
- **OpenHub Voice 0.1.1** starts with VS Code and tells OpenHub at once, so the welcome line and the mic are right from the first moment after an install.
- **No more false "VS Code is not allowed to use the microphone".** On Windows a dictation could put your words in the box and then end with that red line, although the microphone was allowed and had just worked. Every microphone problem was worded as a permission problem. Now the line says what happened ("The microphone stopped (…). Your text is kept.") and only says "not allowed" when the add-on finds the microphone refused, checked at that moment. OpenHub Voice 0.1.1 also no longer stops on the hiccups the system reports while recording (a dropped buffer, a switch of input device, no real-time priority) or while it is closing the microphone.
- **The speech model download is an aurora ribbon.** The flat bar under "Getting the speech model" is now the ribbon from the recording pill: two waves in orange, rose and violet flowing up to how far the download is, a thin thread for what is left, and a breathing spark at the front that glides as it grows. CSS only, no script per frame; with *reduce motion* it holds still.

## v0.31.0 - 2026-12-18

Talk instead of typing. Dictation puts what you say into the message box, at the cursor, through a small separate add-on that OpenHub offers and never installs by itself.

- **A mic next to Send.** Click it, or press `Ctrl+Shift+Space` while the chat has the focus (the same keys on macOS): a tap starts and stops, holding the keys for a moment is push-to-talk and letting go stops. Words appear as they are heard, grey while they may still change and normal once final; your draft around the cursor stays. Click the pill to stop and keep the text, `Esc` to put the box back exactly as it was. Nothing is sent until you press Send, unless you choose **When I stop: Send it** (only for three words or more, and through the same secret check as typed text).
- **The recording look.** The mic becomes one pill: a slowly pulsing red dot, an aurora ribbon (orange to rose to violet) that swells with your voice and settles into a thin thread in pauses, the time and Stop. The message box's edge slowly circles in the same colours. Agent Smith listens. With *reduce motion* on, the ribbon holds still and nothing circles or pulses; nothing animates when you are not recording.
- **OpenHub Voice, a separate add-on** (v0.1.0, its own item on the Marketplace). VS Code does not let a chat panel use the microphone, and in WSL, SSH or a container OpenHub runs where there is no microphone, so recording happens in **OpenHub Voice** (`rohit-chandra.openhub-voice`), which runs on your own computer. OpenHub never lists it as a dependency or in an extension pack. It is offered once on the welcome screen ("Talk instead of typing · optional": **Add dictation…**, **Not now** for a week, **Don't show again**) and when you click the mic without it. **Install OpenHub Voice** installs it only on that click, and the next step follows without a reload.
- **The speech model.** The first time, a card asks before anything downloads: on this computer (Nemotron · English, 464 MB, free, your voice never leaves the machine, no key or account), or **Use my own API key**. The download shows in the message box ("Getting the speech model · 62% of 464 MB"), typing still works, and dictation starts by itself when it is done. The model's licence is shown under the button.
- **Dictation settings** (`/` menu › Customize › Dictation, or **OpenHub: Dictation Settings**): on this computer or your own key; the model (Nemotron · English, Nemotron · 40 languages, Moonshine · light, each with its size and Download or Remove); switch to the light model by itself when the computer can't keep up; the language (the same as VS Code by default); what happens when you stop; the shortcut; the project and branch names as hints; the mic button; **Test with a short recording**; uninstall the add-on.
- **Your own key**: OpenAI (`gpt-4o-mini-transcribe`), Groq (`whisper-large-v3-turbo`) or any compatible endpoint. Without a speech model on the computer, OpenHub Voice first gets a 644 KB voice-detection file from GitHub, once. A key already saved in OpenHub for OpenAI or Groq is used; otherwise add one there (VS Code's Secret Storage). The key is handed to the add-on for one recording at a time and never written to settings or logs. Your voice goes to that service and is billed to your key; text arrives after each pause.
- **When it stops by itself** (a minute without words, ten minutes in all, or the chat hidden), your text stays and one amber line in the box says why. Problems (the microphone not allowed, no microphone, an English-only model asked for another language, another recording already running) are one red line with the fix, such as **Open the system's microphone settings** on Windows and macOS. When the computer can't keep up, the add-on switches to the light model once, a few seconds in, and a quiet line says so.
- **Not yet verified with a real microphone** on Windows, macOS or in WSL: the add-on's capture is tested on its own, and OpenHub's side against a pretend add-on.
- Settings: `opencodeHub.dictation.showButton`, `.source`, `.model`, `.language`, `.whenStopped`, `.autoFallback`, `.useHotwords`, `.byok.provider`, `.byok.baseUrl`, `.byok.model`. Commands: **OpenHub: Dictate**, **OpenHub: Dictation Settings**.

## v0.30.0 - 2026-12-18

The card of changed files under a turn takes one line instead of a screenful.

- **Folded to one line.** "Changed 16 files +415 −15" with **Keep all** and **Review** on the right. Click the line to see the files; click it again to fold them. Each turn's card stays as you left it while the session is open. Before, the newest turn's card opened with every file listed (16 files took about 450 px of the chat).
- **Keep all on the card.** It marks every file of the turn you have not decided on as reviewed, as the session sheet's **Keep all** does. Nothing is committed. Once you have decided on some files the line says how many are left: "· 13 to review".
- **Keep and Undo are always there** on every file of the opened list, not only when you point at it, and they can be reached with `Tab`. A kept file says "kept" and dims; Undo stays for it. A long list scrolls after about ten files. The session sheet's rows work the same way.
- **Undo all… moves to the card's last row**, under the files, next to "Keep only marks a file as reviewed. Nothing is committed." It asks right there: "Undo all 16 files? They go back as they were before this turn." **Cancel** / **Undo all**. As before, your own later edits stay.
- **A decided turn is a quiet line.** When every file is kept the card loses its box and reads "✓ Kept 16 files +415 −15", dimmed; undone files read "Undid 16 files", a mix "Kept 12 · undid 4". It still opens, to look again or to Undo all.
- **Narrow panels.** The line never overflows: "· N to review" goes first, then "Changed" ("16 files"), and in a very narrow panel the line counts.
- **`opencodeHub.changes.cardStartsOpen`** ("Changed files card: start open", off by default) opens the newest turn's card with its files, as before.

## v0.29.0 - 2026-12-18

The line under the last message says what is actually happening, and a turn that is only waiting for something in the background says so instead of "Thinking…".

- **One status line, seven states.** *Thinking* only while the model's thinking streams. *Working* when the turn is open and nothing else is known. *Running* with the command (`Running npm test`; other tools keep *Editing with* and *Looking with*). *Waiting for 1 background task*. *Waiting for agents · 1 of 3 done*. A retry in the engine's own words. *No word from Claude Code for 40s* after 30 seconds of silence. Each has its own icon, and a timer that counts from when that state began, not from the start of the turn. Only what is being computed spins: waiting shows an hourglass, silence a clock.
- **A waiting strip.** When the model's reply has ended and the turn stays open for a background command, a Monitor or agents, a strip under the last message says what it waits for, for how long, the command, its last line of output and when it came, and "Claude carries on when it finishes. Nothing needed from you." **Details** lists everything running in the background: each command with its recent output and **Open full output**, each agent with its current step and **Open in agent map**.
- **Stop this task** (Claude Code) ends one background command or Monitor and leaves the rest of the turn alone. It needs Claude Code's kept process (`opencodeHub.claudeCode.keepProcess`, on by default); without it, and for agents, there is no such button and **Stop** ends the turn with everything it runs.
- **The message box says what it does meanwhile.** Its placeholder reads "Queue a message for when it's done…", and a line by **Stop** says "Stop ends the turn and its background task".
- **History and the tab.** A waiting session gets a grey hourglass and "Waiting for 1 background task · gh run watch", listed under **Working** after the busy sessions. It never counts as *Needs you*: no badge, no banner, no notification, no chime. The chat's editor tab reads "OpenHub · waiting".
- **Agent Smith waits with it.** He stands calm, as at rest, and keeps looking up at the strip instead of following the pointer; he does not stroll meanwhile. The "?" wave still means only "waiting for your approval or answer".
- **Which engines.** Claude Code reports background commands, Monitors and background agents, their output and the end of the reply. opencode, Codex, Copilot and Direct BYOK report no background commands, so "Waiting for a background task" never shows there; "Waiting for agents" shows on any engine, whenever a turn is kept open for sub-agents that still run.

## v0.28.2 - 2026-12-18

- **`Esc` closes the secret card from the moment it shows.** Pressed in the first instant after the card appeared, `Esc` could still reach the message box and stop a running reply, and the card stayed open. The card now listens for `Esc` before it is drawn.
- **The side-by-side compare tab always shows the comparison.** The tab could miss the run that the extension sends it as soon as it opens and stay on "Waiting for the comparison…". It now listens before it tells the extension it is ready.

## v0.28.1 - 2026-12-18

Every popup keeps a way out, however short the chat panel is.

- **The secret card has a close button.** **×** and `Esc` close it like **Edit message**: nothing is sent or saved, the message stays and the token is selected. `Esc` there no longer reaches the message box, where it would stop a running reply. In a short panel the choices scroll and the title and buttons stay in view; before, the buttons scrolled away and there was no way out.
- **MCP forms** ("jira needs a few details") keep **Send**, **Decline** and **Cancel the call** in view. A long form was taller than the space above the message box, so its buttons were hidden even at a normal panel height.
- **Questions from the agent** and approvals keep their buttons (**Back**, **Next**, **Skip**, **Deny**) in view, and two cards no longer squeeze each other: each keeps its size and the area scrolls between them.
- **Menus stay on screen.** The `+` menu, Send later, and the agent and approval menus fit the room they have and scroll, instead of opening past the top of a short panel.
- **Sessions that need you** and **Side question** keep their buttons in view when their text is long.

## v0.28.0 - 2026-12-17

Work with agents without handing them your secrets: a check before anything is sent, a way to let an agent use a token it never sees, engines that start without your secret variables, protected files and a guard for dangerous commands. Plus the rest of the ideas from the other chat extensions: a monthly budget, the debugger and failing tests as context, goal mode, and sessions that pick up after a reload. What these protect, and what they don't, is in [SECURITY.md](SECURITY.md#what-openhub-protects-and-what-it-doesnt).

### Secrets stay out of the model

- **A check before sending.** When you press Send, OpenHub looks for tokens, keys and passwords in the message, quoted text and everything attached (terminal output, a selection, a GitHub issue, a PDF's text, `!` output), on your computer. About 40 known formats (GitHub, OpenAI, Anthropic, AWS, Slack, Stripe, JWTs, private keys, passwords in connection strings, Bearer headers…) and random-looking values under a label such as `API_KEY=`. Placeholders, UUIDs and git hashes are left alone.
- **A card when it finds one**, with the token marked in the message: **Save for the agent to use** (Recommended), **Mask it** (`[SECRET: <kind> removed]`) or **Send anyway** (the model sees it, and it stays in the chat's history and the CLI's history files: rotate it afterwards). **Edit message** selects the token. Several secrets get a row each.
- **Every way out is checked**: queued and Send later messages (no token is written to disk), steering, side questions, comparisons, session names, Suggested next and plan comments. Where there is no card, the secret is masked and the chat says so. Drafts are kept with `[SECRET]` in place of the value. Models on this computer (localhost, Ollama, LM Studio, llama.cpp) are not checked.
- **Save for the agent to use** keeps the token encrypted by VS Code and sends `[saved as wiki-pat: use the openhub_request tool]` instead. The agent then calls `openhub_request`, and OpenHub adds the token to the request itself: HTTPS only, only the exact site you named, redirects not followed, credential headers from the agent dropped, the token scrubbed from the answer. The first read in a conversation asks, and every change (POST, PUT, PATCH, DELETE) asks, with a summary and **See change**. Keep it for *This session* or *Until I remove it*. Save is greyed, with the reason, for keys that sign requests (private keys, AWS, Azure storage), database passwords, webhook addresses, and on an opencode server OpenHub didn't start.
- **Saved secrets** (`/` menu › Customize, or **OpenHub: Manage Saved Secrets**): name, site, how long it is kept and when it was last used, never the value. **Copy** asks first and clears the clipboard after 30 seconds, **Replace…**, **Remove**, and **Add secret…** without pasting it in the chat.
- Settings: `opencodeHub.secrets.check` (on), `opencodeHub.secrets.extraPatterns`, `opencodeHub.secrets.ignore`.

### Engines start without your secrets

- **A clean environment.** opencode's server, Claude Code, Codex and the MCP servers Copilot and Direct BYOK use start without variables that look like secrets (`GITHUB_TOKEN`, `AWS_SECRET_ACCESS_KEY`, `NPM_TOKEN`, names with TOKEN, SECRET, PASSWORD, API_KEY…). What the engine signs in with, what its own config names, `PATH`, proxies and certificates are kept. A green card says "Started Claude Code without 3 secrets" with **Allow** next to each, per project (kept in VS Code's workspace storage, never committed). When a tool fails for want of one ("gh needs GITHUB_TOKEN"), a card offers **Allow for this project**. Setting `opencodeHub.environment.clean` (on); `/` › Options › **Environment…**.
- **Protected files.** The agents' own file tools are refused `.env`, `.env.*`, `*.pem`, `*.key`, `id_rsa*`, `~/.ssh/*`, `~/.aws/credentials`, `.npmrc`, `.netrc` and the like (`.env.example` and `*.pub` never). The chat shows "Blocked: read .env (protected file)" and **Allow once** where the engine can take it. The panel (`/` › Options › **Protected files**, or **OpenHub: Protected Files**) edits the list and says how each engine is held to it. A shell command such as `cat .env` can still read a file. Settings `opencodeHub.protectedFiles.enabled`, `opencodeHub.protectedFiles.patterns`.
- **Command guard.** Recursive deletes outside the project, `git push --force`, `git reset --hard`, `DROP TABLE`, `curl … | sh`, printing the environment, reading protected files and other common accidents turn a permission request into a red **Dangerous command** card, Deny first, no "Always allow", asked in Auto mode too. Engines that don't ask first (Codex; Claude Code when your Claude settings allow Bash) get the reply stopped as the command starts, with "It may already have run". Your own `!` commands are never guarded. Settings `opencodeHub.commandGuard.enabled`, `opencodeHub.commandGuard.extraPatterns`. `opencodeHub.codex.sandbox` warns about `danger-full-access`.

### Monthly spend and a budget

- `/usage` opens on **Month**: what is billed to your API keys (the big number, by provider), what your subscriptions covered (as list-price value, or requests for Copilot), when the month resets, and "At this pace: about $62 by 31 Dec". **Session** and **All time** show what the panel showed before.
- **Set budget…**: an amount, warning levels (70% and 85%), whether subscription value counts, and whether to ask before each send once it is used up. A card warns once per level a month (a VS Code notification when the chat is hidden). **Export CSV** writes this month and the twelve before it.
- Settings `opencodeHub.budget.monthly` (0, no budget), `.warnAt`, `.countSubscriptions`, `.askAtLimit`, `.perProvider`. All of it is an estimate kept on this computer; your provider's bill is the final word.

### The debugger, failing tests and goals

- **Debug session** in the `+` menu while the debugger is paused: one chip with where and why it stopped, the call stack, the frame's local variables, the exception and the source around the line. Variables can hold private data from your program: check the chip before you send.
- **Failing tests**: **Fix with OpenHub** on tests in the Testing view, and a card after a test command fails in the terminal ("2 tests failed in the terminal run"). The message box gets "Fix these failing tests, then rerun them." and waits for Enter. Setting `opencodeHub.tests.offerFix`.
- **Goal mode**: `/goal Make the refund tests pass` asks for a check command (`npm test`) and limits (5 rounds or $2), then works in rounds: after each reply OpenHub runs the check (asking the first time), and sends the failing output back until it passes, a limit is reached or you stop it. A card shows each round, the time and the cost. Setting `opencodeHub.goal.check`.

### Sessions

- **Pick up after a reload.** A reply cut off by a VS Code reload gets a card, "Stopped when VS Code reloaded at 14:31", with **Continue** (opencode, Claude Code, Codex), **Try again** and **Dismiss**, and the session shows under Needs you.
- **"Asked you a question."** A reply that ends by asking you something gets a blue tag and joins Needs you (badge, banner, notification). Spotted on your computer from the last paragraph; no extra model call.
- **History tabs**: All · Needs you · Working · On hold · Done, with counts, and **star**, **hold** and **done** on each row. A star keeps a session on top; held sessions stay out of the badges and the banner.
- **Math in replies**: `$…$`, `$$…$$`, `\(…\)` and `\[…\]` drawn with KaTeX, loaded only when a reply has math. Dollar amounts stay text.
- **File links open to the side** by default; `/` › **Open file links**: Here, To the side or Preview (`opencodeHub.fileLinks.open`). Ctrl/Cmd-click always opens to the side.
- **Paste a link over selected words** in the message box and they become `[words](url)`.

### Which engines do what

| Feature | opencode | Claude Code | Codex | Copilot / VS Code models | Direct BYOK |
|---|---|---|---|---|---|
| Secret check before sending | Yes | Yes | Yes | Yes | Yes (local models skip it) |
| Save for the agent (`openhub_request`) | Yes when OpenHub started the server; not on your own server (greyed, says why) | Yes | Yes | Yes | Yes |
| Clean environment | Yes; not for a server OpenHub didn't start (the card says so) | Yes | Yes | Yes (the MCP servers it starts) | Yes (the MCP servers it starts) |
| Protected files | Blocked, Allow once (OpenCode 1 and 2) | Blocked (deny rules), no Allow once | Can't block: keep its sandbox on | Blocked (tool arguments checked) | Blocked |
| Command guard | Partly: only commands opencode asks about | Yes; stops the reply instead when your Claude settings allow Bash without asking | Partly: stops the reply as the command starts; it may already have run | Yes (MCP tools with a command) | Yes |
| Spend tracker | Yes | Yes | Yes | Yes (requests; the plan's allowance can't be read) | Yes |
| Debugger context | Yes | Yes | Yes | Yes | Yes |
| Failing tests | Yes, the agent reruns | Yes | Yes | Partly: you rerun | Partly: you rerun |
| Goal mode | Yes | Yes | Yes | No: can't edit files or run commands | No |
| Pick up after a reload | Continue (your own server still running is followed again) | Continue | Continue | Try again only | Try again only |
| Asked a question, History tabs, math, file links, link paste | Yes | Yes | Yes | Yes | Yes |

## v0.27.0 - 2026-12-17

The rest of the ideas from the other chat extensions: compare two models (or two agents) on one message, sessions that work in a git worktree of their own, plans you comment on as a document, forms for MCP servers that ask for details, more context from the + menu, a suggested next task, and a message box that keeps what you typed.

### Compare models

- **Compare with…** in the model popup sends your next message to a second model as well, of any engine. The model chip reads "Sonnet vs GPT" with a **Compare once** tag, and it turns itself off after the send.
- **A question**: the session's model answers as usual and the second model answers read-only, like a side question. A card under the message shows both with time and cost: **Keep** either one (the kept answer goes to the model with your next message, and OpenHub offers to switch to that model), **Ask both again**, or **Side by side**.
- **Side by side** opens an editor tab with a column per model, the whole answers, **Continue with …**, **Copy**, **Add a model** (a third column) and a status line with the total cost and which was faster, cheaper and read more. **Highlight differences** makes one small model call, only when you click it ("Both: … Differ: …"), and marks what only one answer says.
- **Two agents that edit**: in build mode in a git repository both models work as agents, each in a worktree of its own, and your folder is not touched. The card shows the files and lines of each, **Review changes**, **Keep …'s changes** (merges that worktree and removes the other) and **Discard both**.

### Worktree sessions

- **New session in a worktree** (the **+** at the top of the chat, in a git repository): the first message runs `git worktree add` on a new branch `openhub/<words of the message>` in `<project>.worktrees/`, and the session's agent works there (Claude Code, Codex, OpenCode 1 and 2 run in that folder; Direct BYOK and Copilot are told to). The header shows the branch, History marks the session, and Review changes looks at the worktree.
- When a turn changed files, a card offers **Merge into main** (a conflict is taken back with `git merge --abort` and the chat names the files), **Open PR** (with the GitHub CLI), **Open folder** (a new window), **Review** (one multi-file diff) and **Discard** (asks first). New setting `opencodeHub.worktrees.folder`.

### Plans as documents

- When the agent proposes a plan (Claude Code's plan mode, opencode's `plan` agent), it opens in an editor tab, "plan.md · <session>", with a **Plan waiting for you** card in the chat.
- Click a line number (or select lines and press `Ctrl+Shift+M`) to comment. **Send comments** returns each commented line with your comment and the agent revises the plan in place; **Edit as text** lets you change it yourself; **Approve and build** lets the agent start (Claude Code reads your version as "Approved Plan (edited by user)"; opencode switches to the `build` agent). Auto mode never approves a plan. New setting `opencodeHub.plan.openAsDocument` (on).

### Forms for MCP servers

- An MCP server that needs details in the middle of a tool call (MCP elicitation) gets a form in the chat, "<server> needs a few details", built from its request: text, email, link, date, numbers with limits, yes/no and choices. **Send** checks the fields first, **Decline** lets the call go on without them, **Cancel the call** (or Stop) ends it. Only what you type goes to that server.
- Works on Direct BYOK, Copilot and Claude Code; OpenCode 2 shows them as its own forms; OpenCode 1 and Codex do not pass them on.

### More context from the + menu

- **Terminal output** (the last command of the active terminal, with its output, shortened like `!` results), **Terminal selection**, **GitHub issue or PR** (title, labels, description and the latest comments, through the GitHub CLI or VS Code's GitHub sign-in; pick one of the repository's open ones, paste a link, or type `#212`) and **PDF** (the text of up to 100 pages; Claude Code and Anthropic models in Direct BYOK get the file itself).
- Each shows as a chip ("npm run build · exit 2 · 38 lines", "#212 Refunds off by 1¢", "VAT-rules-2026.pdf · 14 pages") and goes with the next message. Pasting a GitHub issue or PR link into the message box turns it into a chip.

### Suggested next

- After a turn that ran tools and whose answer says something was left undone, a card under the answer offers one next task: **Start in new session** (same engine and model, with two lines on where it came from), **Here** (sends it as the next message) or **Dismiss**. It costs one small extra request, only for such turns; Claude Code's own suggestion is used when it makes one. Setting `opencodeHub.suggestNext` (on).

### A message box that keeps what you typed

- **Drafts survive a reload**: what you typed but did not send is kept per session and comes back after the view reloads or VS Code restarts, with "Draft restored from before the reload" and **Clear**.
- **Prompts no longer take the keyboard.** A permission prompt or a question that arrives while you type leaves the cursor in the message box. Enter or Space on a prompt button in the first moment after it appeared is ignored, so a key meant for something else cannot answer it. **Alt+1**, **Alt+2** and **Alt+3** answer the first permission prompt (Allow once, Always allow, Deny), and answering hands the keyboard back to the message box.

## v0.26.0 - 2026-12-16

Two things from the other chat extensions: review what the agent changed, file by file, as VS Code diffs; and steer the agent while it works.

### Review what the agent changed

- **See what a turn changed.** When a turn changed files, a card under its answer says "Changed 3 files +42 −7" and lists them with their folders and line counts; older turns fold it into one line.
- **Open a change as a diff.** Click a file to see it in VS Code's diff editor: the file before the turn on the left (read-only), the file on disk on the right. VS Code's arrows between the sides take back one block at a time.
- **Keep or undo.** Point at a file for Keep or Undo. Keep only marks it reviewed (nothing is committed or staged); Undo puts it back as it was before the turn, and a file the turn created goes to the bin. **Undo all** asks first and names the files. If you edited the file after the agent, Undo takes back only the agent's lines; where you both changed the same lines nothing is written and the diff opens.
- **Review.** Steps through the files you have not decided on. The diff editor's title bar has Keep This File, Undo This File, Previous and Next Changed File, and the status bar says "OpenHub · reviewing 1 of 3".
- **Session changes** ("/" menu → Review session changes, or **OpenHub: Review Session Changes**) lists every file the agent changed in the session, with the turns that touched it and whether you kept it, undid it or still have to look at it: Whole session, Last turn, To review; Review N files, Keep all, Undo all….
- **The agent hears about your edits.** When you change or undo files the agent had changed, your next message carries a short diff of what you did.
- **Works the same on every engine.** OpenHub compares snapshots of the project folder taken before and after each reply, kept in a private git repository in the extension's storage. Your own repository is never touched, a folder without one works, `.gitignore` is honoured, and files changed by commands the agent ran count too. Needs `git`.

### The queue, and steering

- **Queued messages have a list of their own**, over the message box, apart from the ones scheduled for a time. Change one where it is (the pencil; `Enter` saves, `Esc` cancels) without touching what you are typing, drag it (or `Alt+↑` / `Alt+↓`) to another place, remove it (with **Undo**), or move it to a time with the clock.
- **Steer now** hands a message to the agent while it works: it reads it after its current step and takes it into account in the same reply. Hover a queued message for **Steer now**, or press `Ctrl+Enter` (`Cmd+Enter`) in the message box during a reply; `Enter` still queues. Until the agent has read it, the message waits at the end of the reply; then it takes its place in the conversation, marked "Steered in after 3 steps". If the reply ends first, it goes first in the queue.
- **Where it works**: Claude Code (through the process kept open for the conversation; Claude reads it after the current tool call), OpenCode 2 (its inbox), Direct BYOK and Copilot (OpenHub's own loop adds it to the next request).
- **Stop and send** on OpenCode 1 and Codex, which cannot take a message during a reply: after a card that asks first (**Don't ask again** per engine), the reply is stopped and the message sent straight after. The rest of the queue then goes on as usual.
- A message sent during a reply no longer shows "It will be sent when this reply is done": the Queued list shows it.

## v0.25.0 - 2026-12-16

Three things from the other chat extensions: run a command from the message box, ask a side question without adding it to the session, and keep the computer awake while agents work.

### `!` runs a command

- **Type `!` and a command** (`!npm test`, `!git status`) to run it in the project folder, in your shell (the one VS Code's terminal uses; WSL, SSH and dev containers run it where the workspace is). The message box turns into a shell box while you type: "Runs in billing-service · not sent to the model". It runs at once, even while a reply is being written.
- **A card shows how it went**: exit code, time, number of lines, and a short view of the output with colours, progress bars and repeated lines folded ("… same line ×212") and error lines in red. **Stop** while it runs.
- **Nothing goes to the model** unless you press **Send to agent**. Then the output goes with your next message: whole when it is short (150 lines or fewer); otherwise the first 20 lines, every error or warning line with 3 lines around it, the last 60 lines, and where the full log is, so an agent that reads files can look up the rest. The button says how many tokens that is ("Send to agent · ~900 tokens", not 60k).
- **The full output is saved** in `.openhub/shell/` in the project (the folder ignores itself in git; logs older than 7 days are removed). **Show all N lines** opens it. Hover an error line to **Quote** just that line in your next message.
- **Up arrow** in the empty message box brings back the commands you ran. Type `\!` to send a message that starts with `!`. `!` commands are off in untrusted workspaces.

### Quote and side questions

- **Select text in a reply** and a small bar offers **Quote** and **Side question**. The row of icons under a reply has both too, for the whole reply.
- **Quote** puts the text over the message box; it goes first in your next message as a "> " block.
- **Side question** opens a sheet over the chat, marked "Not added to this session". The question is answered from the conversation, but neither it nor the answer becomes part of the session, and the answers are gone when you close the sheet (Esc). **Add to chat** quotes one in your next message; **Ask as a message** puts the question in the message box.
- **Claude Code** answers from a fork of the conversation that it does not save (`--fork-session --no-session-persistence`, in plan mode); **OpenCode 2** answers from the session itself (`session.generate`). Both read the session they already have. **OpenCode 1, Codex, Copilot and Direct BYOK** cannot branch a session, so the question goes with a copy of the conversation (the newest 80,000 characters), as one request apart from the session. Those engines say so under each answer, with the tokens it took: a side question there costs about as much as sending the conversation again.

### Keep the computer awake

- **The computer does not go to sleep while agents work**, so a long run is not cut off. By default this is **While agents run**: sub-agents, or a reply or `!` command that has run for more than 2 minutes. Change it in the "/" menu, **Keep computer awake**: Never, While agents run, or While any reply runs; **Give up after** 1, 3 or 8 hours; and **Also keep the screen on**.
- While it holds, the chat's header says **Awake** and the status bar "Awake · 3 agents". On battery it lets the computer sleep as usual and the header says why.
- It uses the system's own tool: `caffeinate` on macOS, `systemd-inhibit` on Linux, `SetThreadExecutionState` through PowerShell on Windows and from WSL (where it keeps Windows awake). Over SSH it keeps the remote machine awake. It lets go as soon as the work ends, at the time limit, or when VS Code closes.
- Settings: `opencodeHub.keepAwake.mode`, `opencodeHub.keepAwake.hours`, `opencodeHub.keepAwake.screen`.

## v0.24.0 - 2026-12-16

Know when a session needs you, wherever you are.

### Sessions that need you

- **Every session is followed, not only the one on screen.** When a session of any engine asks for approval or a question, finishes or stops with an error while you are elsewhere, OpenHub shows it: an amber dot (needs you), a spinner (working), a green check (finished, not opened yet) or a red cross (stopped). The shapes differ, not only the colours.
- **History lists them first**: *Needs you* (oldest first, with what each one waits for, such as "Wants to run npm test"), then *Working*, then the rest with their marks. The recent sessions on the start screen carry the same marks. A finished session counts as seen once it has been on screen for a moment.
- **A banner over the message box** names the other sessions that wait for you. **View** opens one; for a short, ordinary command (one line, nothing that deletes, moves, downloads, force-pushes or redirects) you can also **Deny** or **Allow once** right there. Edits, longer or risky commands, questions and plans always open the session, so you see the whole request first. The ✕ hides the banner until another session needs you.
- **Outside the chat:** a count on the History button and on the chat's icon in the activity bar, "OpenHub · 2 need you" on the chat's editor tab, and a status bar item while something waits (click it, or run **OpenHub: Go to the Next Session That Needs You**, to open the next one).
- **Notifications.** A VS Code notification when VS Code is in front but the session is not on screen, and a desktop notification while you are in another app (Windows, macOS, Linux and WSL; over SSH or in a browser you get VS Code's instead). Notifications only have **Show**: nothing is approved from a pop-up. Several at once become one ("2 sessions need you"). A session you are looking at never sends one.
- **You choose how far each event goes**, under `/` → **Notifications** or in the settings `opencodeHub.notifications.*`: Off, In OpenHub, + VS Code or + Desktop. By default approvals and questions go up to the desktop, finished and failed sessions up to VS Code. A short sound (off by default) and **Send a test notification** are there too.

### Fixed

- **A request from another session no longer shows in the open chat**, and one from a session you switched away from is no longer lost: each session's approvals and questions stay with it until they are answered, and a sub-agent's request still shows in the session that started it.

## v0.23.2 - 2026-12-16

- Changed: the model button is shorter and reads model first: "Sonnet 5.5 · Copilot  Med" instead of "opencode · GitHub Copilot / Claude Sonnet 5.5  Med". Claude models drop the word "Claude", GitHub Copilot reads "Copilot", and Claude Code and Codex show the model alone. The engine is named only where the provider alone would be ambiguous ("Copilot (opencode)" against the Copilot engine). The hover card still has the engine, the provider, how you are signed in and the full model name.
- Fixed: with a long draft in the message box, the model picker and the "/" menu opened partly off the top of the view, so their first rows (the engine switch, the newest models) could not be seen. They now fit in the room above the message box, and their list scrolls when it is short of room.
- Fixed: while a reply was running, the "/" menu jumped back to its first row whenever you scrolled it, so its lower rows could not be reached. Scrolling it by hand now holds; the arrow keys still bring their row into view.

## v0.23.1 - 2026-12-15

### Fixed

- **The engine's name on the model button is no longer cut to "Clau…"** when the model's name is short ("Claude Code / Opus 5.5"). The name kept a minimum width wider than "Opus 5.5" and took the room from the engine's name; it is now only as wide as the name, and in a narrow side bar the engine's name still gives way before the model's.

## v0.23.0 - 2026-12-15

Which provider you are on, at a glance, and a conversation that reads in one line from the left.

### Which provider, which account

- **The model's name in the message box now says where the model runs**: "Claude Code / Opus 5.5", or "opencode · GitHub Copilot / Opus 5.5". The provider is named for the engines that reach several (opencode, Direct BYOK), where the same model can come through Anthropic, GitHub Copilot or OpenRouter. In a narrow side bar the provider goes first (under 560 px), then the engine (under 440 px); the model's name always stays.
- **Point at the model's name** for a card with the engine and its version, the provider, **how you are signed in** (a subscription sign-in, an API key, a key from an environment variable or the opencode config, a login of another tool, your VS Code sign-in) with the account where the engine names it, and the model with its effort. For opencode only the kind of each saved login is read from its `auth.json`, never a key.

### The conversation

- **Your messages span the width of the chat** and start at the same left edge as the work line and the answer, instead of a bubble on the right.
- **A line with the date** ("Mon, Dec 14", with the year when it is not this year) stands at the top of a session and over the first message of each new day, so a conversation picked up the next morning shows where the day changed.
- **"Switched to Opus 5.5"** stands over the first message answered by another model when you change the model within a session; when only the provider changed, it names the provider too ("Switched to Opus 5.5 · GitHub Copilot").

## v0.22.1 - 2026-12-15

### Fixed

- **A turn whose agents still work is not shown as finished.** Some engines call the conversation idle while the agents it launched keep working in the background, and wake the model again when they report. The chat took that at its word: it folded the turn into "Worked for 36s" with agents still marked *running* under it, put Copy, Bookmark and **ⓘ** under a progress note, and opened and closed the turn again with every report. Now the turn stays in progress, steps visible and no footer, until its last agent has reported and the answer is written. It folds once, with the time of the whole turn. **Stop** ends such a turn at once, and on OpenCode 2 also stops the agents it left running. A message sent in the meantime gets the usual "Still working on the previous message".
- **Dropping files from VS Code's Explorer in a window connected to WSL, SSH or a container.** There the Explorer names a file as a `vscode-remote://` address, which was tried as a path: the drop warned "Could not attach" or did nothing. The address is now read as the path it stands for.
- **Dropping a file of another machine.** In a WSL window, a Windows path (`C:\Users\…`, `file:///C:/…`) is read through the drive mount (`/mnt/c/…`, or the root set in `/etc/wsl.conf`), and a `\\wsl.localhost\…` path as the Linux path it is. Where the extension cannot read the dropped file at all, the content that came with the drop is attached instead (up to 5 MB a file). When neither works the chat says which file and how to attach it instead.

### Changed

- **Attach file** in the `+` menu now says how to drop files: hold `Shift`. VS Code keeps a drag away from an extension's view until `Shift` is held, so the chat cannot show its "Drop to attach" frame before that, and no extension can lift the rule.

## v0.22.0 - 2026-12-14

A reply that reads as one answer, whatever the engine: one footer per turn, the turn's work in one line, and sessions that name themselves.

### A cleaner reply

- **One footer per turn.** Copy, Bookmark and **ⓘ** now stand once, under the answer. Before, every reply had its own, and opencode sends a reply for each model call, so one turn could show eight rows of icons, some of them a lone **ⓘ** under a tool call. **ⓘ** adds up the tokens, cost and model calls of the whole turn; Copy takes the answer.
- **A finished turn folds its work into one line**: "Worked for 3m 42s · 4 agents, 3 commands, 1 search". The answer stands under it. Click the line to see every step again, with what the model wrote on the way in grey between the steps. While the turn runs, the steps show as before. A turn with fewer than three steps and notes, a turn you stopped, and one that failed or ended without an answer are not folded. A failed step marks the line and is counted ("1 failed").
- **Sub-agents are named by their task**: "Agent  Hydrogen driving costs" instead of "Subagent". Opening one shows what it reported as readable text (the first 8 lines, the rest on request) instead of a box of JSON, with **Show prompt** and **Open transcript**.
- **Long outputs stay short.** A step's output shows its first 10 lines (it was 200) and says how many more there are; click that for all of it, or **Open in editor** to read it in an editor tab.
- **No gaps inside a turn.** The steps of one model call and the next stand together.
- Find-in-chat (`Ctrl+F`) counts what a closed work line holds and opens it; a bookmark on a reply that is now inside a work line goes to its turn; **Show in chat** in the agent map opens the work line first.

### Sessions name themselves

- **A new session is named after what the chat is about**, once, about a second and a half after its first reply: "Hydrogen cars research and stats" instead of the first words you typed ("YOLO") or text a tool put in front of your message (`<browser_instruction>…`).
- **How:** a name the engine wrote itself is kept (opencode names its sessions). Otherwise the session's own model is asked for a title of at most six words: one small extra request per new session, to the engine and model you already use, which adds nothing to the conversation and leaves no session behind in the CLI's history. If that fails or takes more than 15 seconds, the name is your first real message, tidied.
- **A greeting waits.** After "hi" there is nothing to name the chat by, so the name comes after the next reply (three at most).
- **Your sessions are left alone.** Sessions that already exist, forks, rewind copies and any session you renamed are never renamed, and a session is named at most once, also after a restart.
- **New setting `opencodeHub.sessions.autoName`**, on by default. Off: the first 60 characters of your first message, as before.
- With Claude Code and Codex the name is OpenHub's; the terminal's own list keeps the CLI's name. A conversation started in a terminal keeps the name it has.

### Agent Smith

- **His switch is the first row of the `/` menu.** He is on by default, as before; the switch remembers your choice.

## v0.21.2 - 2026-12-14

### Changed

- **The first message to Claude Code starts sooner too.** OpenHub now starts the Claude Code process when you begin writing a message, in a new chat or in one whose process has stopped, so the CLI and its MCP servers start while you type. Nothing is sent to the model until you send. Measured with two MCP servers that take 1.5 seconds to start and a test model that answers at once: the first message showed its first text after about 40 milliseconds when it was sent a few seconds after the first key, where it took 1.7 seconds before. A message sent sooner than the servers need waits for the rest of that time. The log line for such a reply says `process started while you wrote`. A slash command starts nothing, and neither does anything with `opencodeHub.claudeCode.keepProcess` off.

## v0.21.1 - 2026-12-14

This is the first release that carries everything listed under v0.21.0 below (faster follow-up messages with Claude Code, the quieter chat, Agent Smith on the message box): v0.21.0 was not released on its own.

### Changed

- Cost estimates: the list prices that ship with the extension were refreshed. 4 new models (huggingface/CohereLabs/c4ai-command-a-03-2025, huggingface/CohereLabs/c4ai-command-r-plus-08-2024, huggingface/CohereLabs/c4ai-command-r7b-12-2024, huggingface/deepseek-ai/DeepSeek-V4.1-Flash-1214), 7 changed prices. Copilot's prices were refreshed from GitHub's published list.

## v0.21.0 - 2026-12-14

Faster follow-up messages with Claude Code, a quieter chat modelled on Claude Code's own extension, and Agent Smith moves onto the message box.

### Speed

- **Claude Code answers follow-up messages much sooner.** OpenHub now keeps one Claude Code process open per conversation instead of starting one for every message, so only the first message waits for the CLI and its MCP servers. Measured with two MCP servers that take 1.5 seconds to start: the first message showed its first text after 1.7 seconds, each later one after about 15 milliseconds (with a test model that answers at once). Before, every message took 1.7 seconds.
- **Stop no longer ends the process.** Stop interrupts Claude Code's reply and keeps the process, so your next message starts at once.
- **New setting `opencodeHub.claudeCode.keepProcess`**, on by default. Turn it off to start a process for every message, as before. The process restarts when you change the model, effort, permission mode, MCP servers, account or key. It stops after 10 minutes without a message, at most 3 are kept, and all of them stop when VS Code closes.
- **You can see how soon a reply started.** The Output log (**OpenHub: Show Logs**) has one line per reply, for every engine, for example `Claude Code: first text after 412 ms (process reused; CLI ready after 3 ms; engine answered after 1 ms)`. `/doctor` shows the last reply and the average of the last five under **Reply start**.
- **Codex still starts a process for every message.** Its only long-lived mode is the experimental `codex app-server`, which speaks a different protocol. The timing line shows what that costs.
- **Replies from providers that send large pieces show sooner.** Gemini, Grok and others through opencode deliver a paragraph at a time, and the chat held that text back to write it out evenly: about 0.3 to 0.4 seconds behind what had arrived. It now runs about 0.25 seconds behind, with the same even pace and no more pauses than before. Replies that arrive in small pieces (Claude Code, most others) were already within a few hundredths of a second and are unchanged.

### A quieter chat

- **The header shows only the session title, History and New session.**
- **Everything else is in the message box.** `+` adds context: attach a file, mention a file, or add the file you have open. `/` opens one menu for the session, the model, tools, the view and support; type to filter, and it finds slash commands too. The model's name opens the model picker. Then come the agent button (opencode's build and plan), the context ring, Ask/Auto, Send later and Send. The row of buttons under the box is gone, and the box now says "Ask OpenHub".
- **The model picker is a small popup, not a full panel.** It lists the five newest models, with **More models** for the rest and a search box. The engine switch is in its header, and effort is a slider with the names of the levels.
- **Usage and cost, MCP servers, Bookmarks, Providers, Doctor, Feedback and the Agent Smith switch are in the `/` menu.** A red dot on `/` means an MCP server needs your attention.
- **The welcome screen shows the name and your recent sessions** (up to five, from every engine) instead of the large companion and three suggestions.
- **Tool steps are one small line each.** Finished steps of the same kind in a row fold into one line, such as "Wrote 3 files  a.py, b.py, c.py". Click it to see the single steps; each still opens to its complete output. File paths are shown relative to the project. A failed step is always red and on a line of its own, and a running step is shown live. Step icons keep the colour of the model's maker. Search (`Ctrl+F`) opens a folded group that holds a match.
- **One dim line above the message box says what is going on**, and only while the agent works, waits for you or has failed. The "Ready" strip with the engine and model is gone.

### Agent Smith

- **He stands on the top edge of the message box**, small, instead of in a strip at the top of the chat. He looks the same as before, and wears his shades only while he works at the laptop.
- **He strolls.** When nothing happens for a while he walks along the box: he turns, steps and swings his arms. After two minutes he falls asleep and then stops drawing completely, so he uses no CPU until you type or a reply starts.
- **You can carry him.** Pick him up with the mouse and take him anywhere in the chat. Let go and his antenna spins like a small propeller, he floats down and lands on the box below. He stays where you put him.
- **To hide him,** use the Agent Smith switch in the `/` menu, or `/avatar off`.

## v0.20.2 - 2026-12-13

### Changed

- **Prices and models are current again (13 Dec 2026).** New: GPT-6.3 Astra, GPT-6.2 Astra and Sol, Gemini 4 Neon, DeepSeek V4 Flash and about 90 more. Corrected: Gemini 4 Carbon and Argon are $4 / $20 per million tokens since 1 December (they were $2 / $10), GPT-5.6 Sol is back at $5 / $30, and about 60 prices at Groq, Hugging Face and Together AI moved. Retired models (GPT-5, o3, Grok Build 0.1 and others) are gone from the list.

### Fixed

- **The weekly price refresh had not picked up anything since 19 November.** It read the model catalogue through the opencode CLI, which kept answering with the list of 19 November, so every run found "no change". It now reads models.dev directly, the catalogue opencode itself is fed from.

## v0.20.1 - 2026-12-13

- **New name on the Marketplace: "OpenHub: opencode, Claude Code & Codex"** (it was "OpenHub — BYOK AI Chat"), so people searching for those agents find it. The extension itself is still called OpenHub everywhere inside VS Code.
- **A new icon.** OpenHub now has its own logo: an open ring that runs through the engine colours, with a prompt inside. Agent Smith stays in the chat and in the side bar.

## v0.20.0 - 2026-12-13

- **OpenHub gets its own extension ID: `rohit-chandra.openhub`** (it was `rohit-chandra.opencode-hub`), ahead of the listing on the Visual Studio Marketplace, where the ID is permanent. Install it with `code --install-extension rohit-chandra.openhub` once it is listed, or from the `.vsix` as before.
- **Your sessions come along.** On first start the new version copies the local sessions of Claude Code, Codex, Copilot and Direct BYOK from the old ID's folder. opencode sessions live in opencode itself and are not affected. Settings (`opencodeHub.*`) and keyboard shortcuts carry over too.
- **Two things to redo once:** VS Code keeps API keys and usage statistics per extension ID, so enter your API keys again (subscription sign-ins live in the CLIs and are kept), and the usage statistics start fresh.
- **Uninstall the old version.** VS Code treats the new ID as a different extension, so installing it does not replace the old one, and the two clash. OpenHub notices the old one and offers **Uninstall old version**.
- The repository moved to <https://github.com/rohit-chandra/openhub>. Links in the Marketplace page, the README and `/feedback` point there.

## v0.19.1 - 2026-12-13

- **One-click download.** Every release now also carries the extension as `openhub.vsix`, a name that never changes, so the **Download** button in the README always fetches the newest version directly instead of opening the release page.

## v0.19.0 - 2026-12-13

- **OpenCode Hub is now OpenHub.** The extension works with opencode, Claude Code, Codex, Copilot and any model with your own key, so the name no longer puts one of them first. The new name is in the side bar, the Command Palette (*OpenHub: …*), the Output channel, the lightbulb (**Fix with OpenHub**) and the docs. The download is now called `openhub-<version>.vsix`.
- **The companion has a new name too: Agent Smith** (it was Oki). `/avatar` and its settings work as before.
- **Agent Smith works like a developer.** While a tool runs it puts on dark glasses and types at a laptop: `>_` floats up for commands, `</>` for edits, and it holds a magnifying glass for look-ups. The hard hat, hammer and pencil are gone. The rest of the time it keeps its eyes.
- **Nothing to redo after updating.** Your sessions, sign-ins, API keys, settings (`opencodeHub.*`) and keyboard shortcuts carry over, because the extension's ID (`rohit-chandra.opencode-hub`) and its setting names are unchanged. Install the new `.vsix` over the old one.

## v0.18.1 - 2026-12-12

- **Less under each reply.** Copy and bookmark are icons now, and each says what it is when you point at it. The model name and the token counts (in, cached, out), the number of model calls and the cost are no longer written under every reply: they are behind a third icon, **i**, which shows them while you point at it. The session's total stays next to the composer.
- **A short message stays on one line.** A message of a word or two ("hi") was broken in the middle of the word, one letter per line. The bubble is now as wide as its text, up to 92% of the column, as before.

## v0.18.0 - 2026-12-11

### Added

- **All projects in the session history.** The history still opens on the sessions of the open folder. A switch at the top, **This project / All projects**, lists every session in your store instead, grouped by folder with the open one first, and search then covers all of them. A line under the list says how many sessions your other projects hold.
- **A session of another project opens to read.** The agent works on the files of the folder that is open, so such a session is not continued in place: **Open <folder>** switches VS Code to that folder and opens the session there, and **Use as context here** attaches a condensed copy to your next message. It cannot be renamed or deleted from another project.
- Works for every engine: opencode 1 and 2, Claude Code and Codex (their own stores and conversations started in a terminal included), Copilot and Direct BYOK.

### Changed

- The engine filter of the history ("All engines" or the current engine) is now a small list in the search row instead of a second row of buttons.

## v0.17.0 - 2026-12-11

### Added

- **Claude Code and Codex: the history here and the terminal's are one.** A conversation started with `claude` or `codex` in a terminal, in this project, is now listed in the history, opens with its messages and tool calls, and continues from here. A conversation started here and continued in a terminal (`claude --resume`, `codex resume`) shows the turns made there the next time it is opened. Until now only conversations started in the extension were listed for these two engines. Everything is read from the CLI's own files on your computer (`~/.claude/projects`, `~/.codex/sessions`); nothing is sent anywhere.
- Deleting such a conversation from the history removes it from the list for good. The CLI's own copy is left alone.

### Fixed

- **opencode: only the 100 most recent sessions of a project were listed** (OpenCode 1), and only the first 200 on OpenCode 2. The history now has all of them, as the terminal does.

### Good to know

- The history shows the sessions of the open project, from the CLI's store of the user account VS Code runs as. Sessions of other projects are in the same store (the terminal's `opencode session list` shows them in their own folders) but are not mixed into this project's history.
- opencode on Windows and opencode inside WSL keep separate stores. Sessions made while the Windows opencode was answering in a WSL window (before 0.16.3) are in the Windows store; `opencode export <id>` in a Windows terminal and `opencode import <file>` in WSL move one across.
- For contributors: `test/e2e/sessionSync.test.ts` checks, with the real CLIs, that every engine's history is the CLI's own, in both directions, and that another user's or another project's sessions never appear; `test/unit/privacy.test.ts` fails when a network request appears outside the code that talks to the chosen engine.

## v0.16.3 - 2026-12-10

### Fixed

- **In WSL, the opencode (or Claude Code, or Codex) installed inside WSL is the one that starts.** Windows' folders are on WSL's PATH as well, and when the editor's PATH lacked the Linux install folder (`~/.opencode/bin`, a Node version manager), the Windows program found there was started instead. Windows folders are now looked at last. This is the likely reason a Windows opencode answered in a WSL window although opencode was installed in WSL.

## v0.16.2 - 2026-12-10

### Fixed

- **VS Code running in WSL with the Windows opencode: attaching a file failed with "File URL path must be an absolute path".** When VS Code runs in WSL and opencode is installed only on the Windows side, the Windows opencode is what starts, and it cannot open a Linux path such as `/home/you/project/notes.html`. The extension now notices this pairing. A file in the WSL file system is sent as its content, and a file on a Windows drive (`/mnt/d/…`) is linked by its Windows path (`D:\…`).

### Good to know

- With that pairing, opencode's own tools (reading, editing, running commands) still work from the Windows side of the folder. Installing opencode inside WSL (`npm i -g opencode-ai`) makes it work on the project where it lives; the Output log says so when the Windows opencode is started from WSL.

## v0.16.1 - 2026-12-10

### Fixed

- **Attaching a file could fail with "File URL path must be an absolute path"** (opencode on Windows). The error is opencode refusing a link to the file, and with it the whole message. A file that cannot be handed to opencode as a plain drive-letter path, such as one in a WSL folder or on a network share (`\\wsl.localhost\…`, `\\server\share\…`), is now sent as its content instead, so it attaches like any other.
- **After such an error the chat stayed on "Thinking…"**, which is why Enter seemed to do nothing and Send had to be clicked twice: the button was still Stop, the first click stopped a reply that was not running, and only the second sent. The chat now asks the engine whether it is really still working, after an error and whenever a reply has been quiet for a while, and frees itself when it is not.
- **Enter and Send always do something.** A message sent while a reply is being written is no longer ignored: it waits its turn and goes out when the reply is done ("It will be sent when this reply is done"). While a reply runs and you have typed something, Send and Stop are both there.
- A message that could not be sent (no model, not signed in, engine not running) comes back into the message box instead of being lost.
- A file search for an `@` mention that answered after the message had gone could open its list over the empty box and take the next Enter.
- An engine's error is shown as what went wrong, without the list of stack frames after it (the full text is in the Output log).

### Changed

- **Model lists start with the newest models**, for every engine and provider. The newest version of each line (Claude, GPT, Gemini, …) comes first, then the one before it, down to the oldest; within a version the larger model comes before the smaller. The order is read from the version in each model's id, so a model released later sorts itself. Claude Code keeps its own order (your account's current models first), and its earlier versions now follow newest first instead of family by family. Which model is selected does not change.
- **The message actions button is on the right**, on the top right corner of your message, and says "Message actions" when you point at it. The menu has the same four actions, each with its description.

## v0.16.0 - 2026-12-10

### Added

- **Search in the conversation.** Press Ctrl+F (Cmd+F on a Mac) while the chat has focus, in the side bar or in an editor tab. Matches are marked, the bar shows which one you are on ("2 of 5"), and Enter and Shift+Enter move between them. Text you had selected becomes the search. Matches inside a closed step (its thinking, input or output) are counted too: the search stops on the step and Enter opens it. Escape closes the search.
- **Diagrams in replies.** A `mermaid` code block is drawn as a diagram in the theme's colours. **Code** switches to its source and back, **Expand** shows it at full size, **Copy** copies the source. A block that is still being written, or that does not parse, is shown as code. The drawing library is part of the extension (nothing is fetched from the network) and is loaded only when a reply has a diagram; it adds about 1.6 MB to the download.
- **Bookmarks.** Hover a reply and click **Bookmark** to keep it within reach. A bookmark button with the count appears at the top of the chat; it, or `/bookmarks`, lists the session's bookmarked replies, and picking one takes you to it. Bookmarks are kept on your machine with the session.

## v0.15.0 - 2026-12-10

### Added

- **Fork or rewind from any message you sent.** Hover one of your messages and click the curved arrow next to it (or right-click the arrow) for four actions:
  - **Fork session from here:** a new session that ends just before that message, with the message back in the prompt box so you can change it and send it again. Your files are not touched, and the original session stays in the history.
  - **Rewind code to here:** the files the agent edited go back to how they were before that message. The conversation stays as it is. You are asked first, with the files named.
  - **Fork session and rewind code:** both.
  - **Rewind session to here:** this session goes back to before that message and carries on from there under its own title, with the message back in the prompt box. Your files are not touched. Nothing is lost: the full conversation stays in the history as "… (before rewind)".
- **Which engines:** opencode (1 and 2) and Claude Code do all four. Copilot and Direct BYOK can fork and rewind the session, but keep no restore points for files, so the two actions that rewind code are greyed out there. Codex has neither, and shows no arrow.

### Good to know

- Rewinding puts back what the agent's editing tools changed. A file that only a shell command changed is not restored, and most edits made by sub-agents are not either: use Git for those.
- Rewinding also discards changes you made by hand to those same files after that message.
- **Claude Code:** restore points are recorded from this version on. Messages in conversations from before it have none, and the menu says so. Claude Code keeps restore points for about 30 days.
- The actions wait while a reply is being written.

## v0.14.0 - 2026-12-07

### Added

- **Open transcript: everything one sub-agent did.** An agent's details in the agent map have an **Open transcript** button. It shows the prompt the agent was given and then every step in order (what it wrote, each tool call with its input and complete output, its thinking where the engine reports it) drawn like a reply in the chat. The back arrow returns to the map.
  - **Claude Code:** the steps are kept with the conversation, now including what the agent wrote between its tool calls, so the transcript is also there for a saved conversation. Conversations from before this version show the tool calls without that text.
  - **opencode (1 and 2):** the transcript is read from the session the agent ran in when you open it, and again as the agent goes on.
  - **Codex:** Codex does not report its agents' steps, so the transcript shows what is known (the prompt, the calls by name where there are any, the report) and says so.

## v0.13.0 - 2026-12-07

### Added

- **The agent map shows agents started by agents.** When a sub-agent starts sub-agents of its own, they hang under it in the map, one step in per level, instead of all sitting in one flat list. Claude Code reports this; opencode and Codex do not report agents started by an agent, so their maps stay one level deep.
- **Who started an agent.** An agent's details say "Spawned by the main agent" or name the agent that started it; clicking that name opens the parent. An agent that started others says how many.
- **The full prompt, with a copy button.** The text the model wrote for an agent is now its own "Prompt" section (it was called "Task"), which can be folded away and copied.
- Claude Code agents launched in the background are marked "background".

## v0.12.0 - 2026-12-06

### Changed

- **Replies stream at an even pace.** A model that sends its text in large chunks (several hundred characters at a time, with pauses between) used to show each chunk at once and then nothing. The text is now revealed steadily, faster when it falls behind, and completely within a fifth of a second of the reply ending. With chunky models the shown text runs a few tenths of a second behind what has arrived, and the chat repaints more often while a reply streams. Nothing is paced when your system asks for reduced motion.
- **Markdown keeps its shape while it is being written.** Bold text, tables, code blocks and links appear in their final form from the first character instead of flashing as `**`, pipes or fences first.
- **The view glides after the text** instead of jumping a line or a whole chunk at a time.
- Long conversations lay out faster while a reply streams: the message list is drawn in groups.

## v0.11.1 - 2026-12-05

### Changed

- **Grok is pink.** xAI's own black and white came out as grey, which left the companion and the top line looking as if no colour had been set.
- **No model is left without a colour.** A model from a maker the extension does not know yet (MiniMax, Nova, an Azure deployment, your own endpoint) takes the colour of the engine it runs in: yellow in opencode, cyan in Direct BYOK. Local models are cyan instead of grey.
- **The session history tags each session with its engine in that engine's colour**: orange for Claude Code, yellow for opencode, green for Codex, purple for Copilot, cyan for Direct BYOK.

### Fixed

- **The opencode model list arrives without reloading VS Code.** When the first request for the list failed or timed out, the extension took that as "no models", saved it, and never asked again, so the picker stayed empty until a reload. It now keeps what it has and asks again after 1, 2, 4, 8, 15 and 30 seconds; a list that comes back empty right after opencode starts is checked again too, and opening the picker asks once more.
- **The model picker says what it is waiting for** instead of looking empty: opencode is starting, its models are loading, or the request failed, with the reason and a **Try again** button that also restarts an engine that did not start.
- **A slow first start of opencode is waited for**: two minutes instead of 45 seconds, with a note after ten seconds that it is taking longer than usual.
- **The accent reaches the places that kept the theme's blue**: the chosen item in the `/` menu, in other menus and in the *All engines* switch, the focus outline of the search box, fields and checkboxes, and spinners.

## v0.11.0 - 2026-12-04

### Added

- **Model details: effort, context size and prices of every model, on one page.** Each model in the picker has a small arrow that opens it. Effort levels can be chosen right there; prices are listed per million tokens for input, output, cache read and cache write, with the dearer long-context prices and the prompt size they start at where a model has them. Under the prices is where they come from. A part the engine did not report is left out, and a model nobody lists a price for says so.
- **Copilot: prices in AI credits, the same figures as Copilot's own model picker.** They are read from VS Code. On a VS Code that does not report them they come from the table GitHub publishes, which ships with the extension and is refreshed every week.
- **Copilot: what a reply cost, in credits.** Copilot ends a response with the tokens it counted, cached input included, and, when its server sends one, with what the request was billed. The reply and the session now show that, in credits. Until now Copilot replies showed tokens estimated with a tokenizer and no cost. On a VS Code that reports no usage the tokens are still estimated: the reply is then marked **≈** and its tooltip says why.
- **List prices for Claude Code and Codex models** in their details, marked as API prices: with a Claude or ChatGPT plan you are not billed per token.

### Changed

- **Copilot's effort level is explained instead of missing.** VS Code applies the effort level and context size you chose for a model in its own chat model picker to every request for that model, including ours, and lets no other extension read or change them. The model's details and `/effort` now say so.
- A long-context price is applied per model call, when that call's prompt is over the threshold, never to the sum of a reply.

## v0.10.0 - 2026-12-04

### Changed

- **A reply's steps are a timeline, not a stack of boxes.** Thinking and every tool call is one line on a thin rail, with an icon for the kind of action (read, search, run, edit, web, sub-agent, to-do, MCP tool), what it acted on, and how long it took. Click a line to open the step and again to close it. A running step shows its icon in a ring; a failed one is red.
- **A step shows its complete output.** Opening a step shows all of its input and output, in a block that scrolls once it gets tall, with a copy button for the whole text. A very long output draws its first 200 lines at once and offers the rest with **Show all**. opencode's tool output was cut at 20,000 characters; up to 500,000 are kept now (about 7,000 lines), for every engine, and a step says how much was left out if a command prints more.
- **Commands keep a box**, with what went **IN** and what came **OUT**, like a terminal.
- **The colour of the model's maker is the accent of the whole chat.** Until now it coloured the top strip, the message box and a dot. Now the send button, links, step icons, running states, the agent map and the companion take it too, so the colour alone says who is answering. Failed steps stay red and warnings amber. On a light theme the colour is darkened until text in it can be read.
- **opencode's own models are yellow.** Their teal was too close to OpenAI's green to tell apart at a glance. Claude stays orange and OpenAI green.
- **The companion takes the accent**: orange with Claude, green with OpenAI, yellow with opencode, in both the buddy and the dots style. With `opencodeHub.chat.providerColors` off it is teal as before.

## v0.9.0 - 2026-12-04

### Added

- **Agent map: see the sub-agents a reply starts, and what each one is doing.** When the model hands work to sub-agents, the row under the message box shows a pill with how many are running (**● 2 agents**). It opens a map with the conversation on one side and a branch for every agent on the other: what the agent is for, how long it has run and how many tokens are in its context. Click an agent for its task, what it is doing right now, its tool calls and its report; **Show in chat** goes to the call that started it. The map updates while the agents work and is there again when the conversation is opened later. It works with opencode (OpenCode 1's `task` and OpenCode 2's `subagent`), Claude Code (`Agent` / `Task`, background agents included) and Codex (`spawn_agent`; Codex reports no tokens or tool calls for its agents).
- **Tool calls made by a Claude Code sub-agent are indented** under the call that started the agent, so the reply shows who ran what.

### Fixed

- **Claude Code: a reply with background agents showed the agents as done the moment they were launched.** The card of the `Agent` call turned green at once and showed a note written for the model ("Async agent launched successfully…") as its output. It now keeps running until the agent reports, and then shows the report.
- **Claude Code: such a reply counted only part of its tokens.** Claude Code reports the reply in several pieces, one for each time an agent's report wakes the model again, and only the last piece was kept. They are added up now.
- **OpenCode 2: a `subagent` call looked finished while its agent was still working**, with a note written for the model as its output. It is shown as running until the agent is done, with the agent's report as its output.

## v0.8.2 - 2026-12-01

### Fixed

- **The "Drop to attach" overlay no longer gets stuck over the chat.** It could stay on screen after a drag ended without a drop (cancelled, moved out of the view, or interrupted by the file picker), covering the conversation even in a new session. It now goes away when the pointer leaves the chat, when the drag stops, and on any click or Escape, and it only appears when files are being dragged.

## v0.8.1 - 2026-11-30

### Security

- **DOMPurify 3.5.0.** The library that cleans model output before the chat shows it (replies and `/preview` drawings) is updated to its current security release.

## v0.8.0 - 2026-11-30

### Added

- **OpenCode 2 is supported.** OpenCode 2 (`@opencode/cli`, the version `opencode.ai` installs today) replaced the server API the extension talks to and the arguments of `opencode auth login`. The extension now asks the installed opencode which version it is and speaks its API: sessions, streaming replies, thinking levels, attachments, slash commands, agents, permissions, the agent's questions, MCP servers, fork, undo and redo, compact and stop all work on OpenCode 2. OpenCode 1 keeps working as before.
- **Sign in to a provider from the chat, without a terminal (OpenCode 2).** `/providers`, **Sign in with a subscription**, then GitHub Copilot, ChatGPT, your OpenCode account, GitLab Duo, xAI or another plan. The browser opens at the provider's page; when it asks for a code, the code is already on your clipboard, and the chat says what to do. The models appear when you are done. A sign-in that is refused or runs out says so. Providers that reuse a login another tool holds (Claude Code, an AWS profile, gcloud) connect with one click. An API key stays the last option and asks for what the provider needs with it (an Azure resource name, a Cloudflare account id).
- **`/providers` shows what is already signed in.** The menu starts with the providers that are ready to use, and the sign-in list marks the ones that are signed in, with the account name when opencode knows it and a note when a stored login needs to be renewed.

### Fixed

- **With OpenCode 2 installed, opencode looked ready but had no models, and its sign-in button did nothing useful.** A GitHub Copilot or ChatGPT login made with `opencode auth login` was not shown, and **Sign in with a subscription** ran `opencode auth login -p … -m …`, which OpenCode 2 does not accept. Every address the extension asked no longer exists on OpenCode 2, which answers such requests with a web page instead of an error, so nothing was reported. Logins that are already stored are now picked up when the chat opens: the models of every signed-in provider are listed straight away, including the free models OpenCode 2 offers without an account.
- When opencode answers a request with a web page instead of data, the chat now says that this opencode version uses a different API instead of showing an empty list.
- The message for a missing opencode names the current install command (`npm i -g @opencode/cli`, or the installer on opencode.ai).

### Changed

- OpenCode 2 has no share links, so `/share` is not offered there.
- On OpenCode 2, undo hides the last exchange and rolls its file changes back until your next message; `/redo` brings it back until then.

## v0.7.0 - 2026-11-23

### Added

- **Send later.** The clock next to **Send** schedules the message in the box, with its attachments, model, agent and effort: in 30 minutes, in an hour, this evening, tomorrow at 9:00, or at a date and time you choose. While a reply is being written, **When this reply is done** queues the message behind it. `/later 30m run the tests`, `/later 14:30 …`, `/later tomorrow 9am …` and `/later next …` do the same from the keyboard. What is waiting is listed under **Scheduled**, above the message box, with a countdown; each entry can be sent now, edited, moved to another time or cancelled, and the sessions list marks conversations that have one. When its time comes the chat opens the message's conversation and sends it as if you had pressed Send. It never interrupts a reply in progress, and a message queued behind a reply that you stop waits for you. Scheduled messages are kept on your computer; VS Code has to be open at that time, and a message that was missed is sent when the chat next runs (`opencodeHub.chat.sendLater.sendMissed` turns that off).
- **Visual answers.** `/preview <request>` asks the model for a report, chart, diagram or mock-up, and the reply is drawn in the chat: HTML, CSS, tables, inline SVG and `<details>` sections, in your colour theme. Hover a preview for **Source**, **Expand** and **Save HTML** (a self-contained file). HTML and SVG code blocks in any reply get a **Preview** button. It works with every engine. Previews are model output, so scripts, forms, links and anything loaded from the network are removed, and a preview cannot draw outside its own box. `opencodeHub.chat.htmlPreview` turns it off.
- **Claude Code: every Claude version in the model picker, by name.** After the models the CLI reports for your account, the picker lists every other Claude model with its real name and full id ("Opus 5.5", `claude-opus-5-5`), newest first, with earlier versions below. Entries that only said "Opus (latest)" are gone: picking "Opus 5.5" runs Opus 5.5, also when an older Claude Code still takes a bare `opus` to mean an earlier version. The list comes from the catalogue that ships with the extension and is refreshed every week.
- **The model that answered, under each reply.** The id the provider reports (`claude-opus-5-5`) is shown next to the reply's tokens. A model asked which model it is answers from its training data and often names an older version; this is the one that ran. Claude Code replies are now recorded under that real id in the usage panel instead of under the alias that was picked.
- **Why a first request can be large.** When the first request of a session already carries more than 50k tokens, `/usage` says so and what is in it: the engine's instructions, your project's instruction files, the definition of every tool (the tools of each connected MCP server included) and your attachments.

### Fixed

- **Scrolling is smooth.** Three things made the message list jump. Messages that had not been drawn yet were sized by a guess, so the list changed height as you scrolled through a long session and the scroll bar jumped under the pointer: every message now has its real height. The view followed a streaming reply by checking how close to the end it was, so the first pixels of a scroll up were pulled back down by the next chunk of text: it now lets go the moment you scroll up (wheel, keys, touch or the scroll bar) and follows again when you are back at the end. And the **Latest** button was part of the scrolled content, so the list grew and shrank as it came and went: it now floats over the list.
- **Codex: every reply showed the tokens of the whole conversation.** Codex reports a resumed thread's token counters from the thread's start, so the second reply was shown (and added to the totals) with the first reply's tokens as well, the third with the first two, and so on. Each reply now gets only its own turn.
- **Claude Code: every reply was charged the cost of the whole conversation.** Claude Code reports a resumed conversation's cost from its first turn. Each reply now shows its own cost. The token counts were already per turn.
- **Sessions saved before this version are corrected.** Codex and Claude Code sessions that hold those running totals are put right when you open them, and the usage totals follow.
- **Cache reads no longer inflate the numbers.** A reply that takes ten tool steps reads its conversation from the prompt cache ten times, at a fraction of the price. Those reads were added to "tokens in" and to every total, which made a single question look like hundreds of thousands of tokens and a session like millions. Replies now show **in** (new input), **cached** (read back from the cache) and **out** separately, with the number of model calls when there were several, and the session total, the status bar and the bars in `/usage` count tokens used without the cache reads, which have a figure of their own.
- **The context ring showed several times the real context.** For a reply of several model calls it used the sum over all of them. It now uses the context after the last call (Claude Code, Direct BYOK, Copilot and opencode report it). Codex does not, so the ring is not shown for Codex.

### Changed

- A model you add by name in Claude Code is listed right after your account's models, with its real name when it is a Claude version.
- When a reply is in progress, the message that says so also points at Send later.

## v0.6.2 - 2026-11-20

### Added

- **New models show up by themselves.** Every model list comes from the engine (the Claude Code and Codex CLIs for your account, opencode's catalogue, a BYOK provider's own list, VS Code's model API), so a newly released model needs no update of the extension. The chat now also asks again while VS Code stays open: when you open the model picker, when the chat comes back into view after a while, and after a reply. A model the provider has retired leaves the list, and if it was the selected one another is selected. A provider that cannot be reached keeps the list it had.
- **Cost estimates keep up with new models.** The list prices that ship with the extension are refreshed every week and released automatically when something changed.

## v0.6.1 - 2026-11-19

### Changed

- **The model list is there the moment you pick an engine.** Listing models means starting a CLI and asking your account (Claude Code, Codex), booting opencode's server, or calling a BYOK endpoint, which takes from a fraction of a second to several seconds. The chat now keeps the last list of each engine and shows it, with your selected model, agent and effort level, as soon as the engine is selected or VS Code starts; the fresh list is fetched in the background as before and replaces it when it arrives. Only the first use of an engine in a workspace still waits, and the picker says **Loading models…** while it does. The saved copy holds what the picker shows (names and capabilities), never keys or tokens, and no engine is contacted before you pick it.

## v0.6.0 - 2026-11-19

### Added

- **Effort: choose how hard the model thinks.** Models that have the setting get an effort button next to the model name, with the levels that model offers (for example Low, Medium, High, Extra high and Max), what each one trades, and a warning on the level that uses a plan's limits fastest. **Default** leaves it to the model. Works with Claude Code and Codex (the levels your account's models report), opencode (the model's variants) and Direct BYOK (OpenAI-compatible and Anthropic APIs). `/effort high`, `/effort default` and `/effort` do the same from the keyboard. The choice is kept per engine.
- **Questions from the agent, one at a time, with room for your own answer.** When the model asks clarifying questions, the chat shows one question at a time with its options and their descriptions, and a box to type an answer of your own instead of (or, where several can be chosen, as well as) the options. **Back** changes an earlier answer; nothing is sent until the last one is answered.
- **Claude Code can ask you questions in the chat.** Claude's own question tool now reaches the chat in every permission mode. Before, it showed up as an approval card and Claude was told you had not answered.
- **Direct BYOK and Copilot models can ask too**, through a small `ask_user` tool the extension offers them. `opencodeHub.chat.askQuestions` turns it off, and a model that takes no tools goes without it automatically.

### Changed

- Direct BYOK: when a model refuses an effort level, the message is sent again without it and the chat says so once, instead of failing.

## v0.5.1 - 2026-11-19

### Fixed

- **Claude Code and Codex: the model list now follows your account.** After signing in with a subscription, the list could stay as it was before the sign-in: it was fetched once and kept for ten minutes, and right after a sign-in the CLI itself may not know the plan yet. The list is now fetched again after a sign-in (twice, a few seconds apart), after the first reply, and in the background whenever it is more than a minute old. A sign-in, sign-out or account switch made outside the chat (in a terminal, or by signing in again while signed in) is noticed when the window gets the focus back.
- **Feedback from a browser signed in with a company-managed GitHub account.** GitHub does not let those accounts create issues outside their company and only answers *Unable to create issue*. The feedback form now has **Copy link**, to open the pre-filled issue in a private window or another browser with a personal account; `/feedback link` copies the last link again; and after opening GitHub a card in the chat says what that error means.
- When the Claude agent is asked to work on an issue but is not set up for the repository, it now says so in a comment on the issue instead of only in the workflow log.
- Extra models in `opencodeHub.claudeCode.models` / `opencodeHub.codex.models` appear as soon as the setting changes, not after a restart.

### Added

- **Every Claude model can be picked in Claude Code.** After the list the CLI reports for your account come the model families it left out (Fable, Opus, Sonnet, Haiku) and **Opus Plan Mode**. **Add a model by name…** in the model picker (Claude Code and Codex) adds any other model the CLI accepts, such as an earlier version.

## v0.5.0 - 2026-11-19

### Added

- **Send feedback from the chat.** `/feedback`, *OpenCode Hub: Send Feedback or Report a Problem…*, or **Report a problem** under a failed reply opens a short form (bug, idea or other). Continuing opens a pre-filled GitHub issue in your browser, which you review and submit yourself. Diagnostics (versions, operating system, engine status) are optional and shown before anything leaves; prompts, files, paths and keys are never included.
- **`/doctor`** and *OpenCode Hub: Run Doctor*: the extension and editor versions, your operating system, and the state and version of every engine, in the chat.
- **Cost for every engine that counts tokens.** Codex and Direct BYOK (OpenAI, Anthropic, Gemini, Groq, Mistral, DeepSeek, xAI, Together AI, Hugging Face) now show what each reply and session costs, estimated from list prices bundled with the extension, next to the costs opencode, Claude Code and OpenRouter already reported. Prices under `pricing` in `opencodeHub.providers` win; `opencodeHub.usage.estimateCost` turns estimates off.
- **Bring another session into a new chat.** The link icon in the sessions list, or `/context`, attaches a condensed copy of a saved session (from any engine) to your next message. Optional, never automatic, and no model is called to make it.
- **Long Direct BYOK conversations keep going.** When a provider reports that the context window is full, the oldest turns are left out of the request (whole turns, so tool calls keep their results) and the chat says so. `opencodeHub.direct.maxContextTokens` sets a budget up front for local servers that cut prompts silently.
- **Explain Selection** and **Fix Selection** in the editor's context menu, and **Fix with OpenCode Hub** in the lightbulb on errors and warnings (`opencodeHub.editor.quickFix`).
- A **Get Started** walkthrough (*OpenCode Hub: Get Started*).
- **The open file is one click away**, like Copilot's current file: a dashed chip above the message box shows the file you are editing (or its selected lines) and adds it as context when clicked.
- The output of `/help` and `/doctor` is a card with a **close button**.
- **The chat shows who you are talking to.** A strip along the top of the chat, the message box's border and a dot under the companion take the colour of the model's maker: orange for Claude, green for OpenAI, blue for Gemini, purple for Copilot, grey for local models. `opencodeHub.chat.providerColors` turns it off.

### Changed

- **Subscriptions first, API keys last, everywhere.** opencode's `/providers` now opens with **Sign in with a subscription**, lists opencode's own plan sign-ins (ChatGPT Plus/Pro, GitHub Copilot, GitLab Duo, …) and runs `opencode auth login` straight at the one you pick; an API key is the last option. Connecting a provider that has a plan offers the plan before the key. The engine picker lists the engines that sign in with a plan first and Direct BYOK (API keys only) last, and the Direct BYOK menu starts with *Use a subscription instead*.
- The model's name is no longer repeated under every reply; it is in the tooltip with the token breakdown.
- In a typical side bar width, the session pill shows the session's cost (tokens in its tooltip) instead of hiding the cost.
- **macOS and Linux:** the CLIs are also found where Homebrew, nvm, Volta, fnm, asdf, mise, pnpm, bun, Nix, Snap and Linuxbrew install them, so an editor started from the Dock or a desktop launcher (without your shell's `PATH`) finds them. The CLI's own folder is put on its `PATH` when it is started, so npm-installed CLIs that run on an nvm or Volta Node start too. Sign-in terminals use the full path when the plain command would not be found.
- CI runs the extension inside VS Code on macOS and Windows as well as Linux, and the engine tests with the real CLIs must pass on all three.
- The README's architecture diagrams are redesigned and rendered as images, so they also show on the Marketplace page.

### Fixed

- **opencode: models from an OpenCode Console sign-in (and other sign-ins of newer opencode CLIs) now show up.** Newer opencode keeps those sign-ins as "integrations" in its database, and lists their models only through its newer API; the chat read only the older list and the older `auth.json`, so it showed no models at all after such a sign-in. It now reads both lists and notices sign-ins in both places.
- **opencode: models from a subscription signed in in a terminal now appear by themselves.** After `opencode auth login` (ChatGPT Plus/Pro, GitHub Copilot or an API key), the running opencode server kept its old provider list until the engine was restarted, so the new models never showed up. The extension now notices the sign-in (or sign-out), has opencode reload its providers, and says which provider connected and how many models it brought.
- Fields the extension cleared (no session, no open file, a notice gone) could stay on screen, because VS Code's JSON transport to the chat view drops `undefined`. They are now sent as `null` and cleared in the view.
- Text attachments with no file on disk (a file dropped from outside VS Code) reached the opencode engine as a path it could not read.

### For maintainers

- The extension is ready for the Visual Studio Marketplace: the release workflow publishes with Trusted Publishing (no stored token) or `VSCE_PAT`, and to Open VSX with `OVSX_PAT`. See `docs/MAINTAINING.md`.
- `npm run stats` prints installs and downloads from the Marketplace, Open VSX and GitHub releases.
- A Claude agent workflow (`.github/workflows/claude.yml`) fixes issues labelled `claude-fix` and opens a pull request; issue forms, a pull request template, `SECURITY.md` and `CLAUDE.md` were added.

## v0.4.0 - 2026-11-19

### Added

- **Hugging Face** for Direct BYOK: open models from the Hub through Inference Providers (one Hugging Face token, `HF_TOKEN` / `HUGGINGFACE_HUB_TOKEN` also read from the environment), your own dedicated Inference Endpoint, and a local Text Generation Inference server.
- **Ask / Auto** approvals. Ask (default) waits for your approval before commands, file edits and tool calls; Auto proceeds without asking, like the Claude app's auto mode. A shield button under the message box, `/auto`, `/ask`, **Switch to Auto** on approval cards, *OpenCode Hub: Toggle Auto Mode*, and the user-only setting `opencodeHub.approvals`.
- **Claude Code can ask for approval.** Tool calls that its permission mode does not already allow are shown in the chat (through `--permission-prompt-tool` and a small local MCP bridge), with Allow once, Always allow (for the rest of the session) and Deny.
- **Tokens for the open session** next to the model under the message box, with cost when known; hover for in/out and replies, click for details.
- A **per-reply** table in the usage panel's "This session" section: model, tokens in and out, and cost of each reply.
- **Claude Code and Codex list the models your plan includes, by their real names.** Claude Code's models come from the CLI itself for the signed-in account (for example *Default (Opus 5.5)*, *Fable 5.2*, *Opus 5.5*, *Sonnet 5.5*, *Haiku 5.5*) instead of the bare aliases `opus`, `sonnet`, `haiku`; Codex's come from `codex app-server` (the GPT models of your ChatGPT plan). The list refreshes after you sign in or switch to an API key. The model picker also shows a short description of each model.

- **One history for every engine.** The sessions panel lists every engine's saved sessions for the folder (All engines), labelled by engine; opening one switches engine. A tab shows only the current engine.
- `opencodeHub.sessions.keepDays` (default 30, like Claude Code): sessions unused for longer are deleted at start-up; `0` keeps everything.

### Fixed

- **Sessions no longer look lost after closing VS Code.** Conversations are saved when you send and every few seconds while a reply streams (before, only when the reply finished), VS Code waits for the last write on shutdown, and Claude Code / Codex conversation ids are kept from the first event so they resume after a restart. The last engine and session are remembered per folder in the profile, so they come back even in a window with no folder open.

### Changed

- Saved sessions are listed from a small index and a conversation is read from disk only when opened (at most 8 stay in memory), so memory no longer grows with the number of sessions. Session files are readable only by your user account on macOS and Linux.
- The token count moved from the top bar's usage icon to the session pill under the message box.
- In a typical side bar width, the Ask label and the session cost collapse into their tooltips so the model name keeps its room. Auto always stays labelled.

## v0.3.0 - 2026-11-19

### Added

- A **Copy** button under every response. It copies the whole answer as Markdown (its text, without thinking or tool calls) and shows when the reply has finished.
- Claude Code and Codex sign in with your account by default. Picking either engine shows **Sign in with Claude** or **Sign in with ChatGPT**, which runs `claude auth login --claudeai` or `codex login` in a terminal and opens the browser; the chat picks up the sign-in by itself. Codex also offers a device-code sign-in for remote machines.
- **Use an API key instead** for both engines, with the key kept in VS Code Secret Storage. New settings `opencodeHub.claudeCode.auth` and `opencodeHub.codex.auth` (`subscription` by default, or `apiKey`).
- `/login` and **OpenCode Hub: Sign In / Manage Account** to sign in, switch between the account and an API key, remove the key or sign out. `/providers` opens the same options for these two engines.
- The signed-in account is shown on the start screen, and a warning appears when Codex or Claude Code is billing an API key while set to use your subscription.

### Changed

- In subscription mode, `ANTHROPIC_API_KEY` / `ANTHROPIC_AUTH_TOKEN` (Claude Code) and `CODEX_API_KEY` (Codex) are hidden from the CLI, so a key set in your shell for other tools can no longer silently switch you to per-token billing.
- Messages are not sent while Claude Code or Codex is signed out; the chat asks you to sign in instead of failing.

## v0.2.0 - 2026-11-18

### Added

- A new Oki. The companion is now an original round character with a full set of feelings: it listens while you type, thinks, talks while text streams, puts on a hard hat and works while a tool runs (hammer for commands, pencil for edits, magnifier for searches), cheers with confetti when a turn with tools succeeds, tears up when something fails, waves when the agent needs your approval, and falls asleep after three minutes of quiet. Each finished or failed tool gets its own small reaction, and you can poke it.
- A minimal `dots` companion style with the same moods. `/avatar buddy` and `/avatar dots` switch between them.
- The chat can live on the right: **Move Chat to the Right (Secondary Side Bar)**, **Move Chat to the Left (Primary Side Bar)** and `/move [left|right|editor]`.
- **Open Chat in an Editor Tab**: a full-size chat that can be split, resized or moved to its own window, and is restored after a reload.
- Text size for the chat: `Ctrl+Alt+=`, `Ctrl+Alt+-`, `Ctrl+Alt+0`, `/zoom`, and the `opencodeHub.chat.zoom` setting.
- A context-window meter in the message box, with a warning at 75% and 90% of the model's limit.
- **Retry** under a reply that failed or was stopped.
- Recently used models at the top of the model picker.
- README: system design diagram, a walkthrough of what happens when you send a message, and step-by-step installation.

### Changed

- Streaming is about six times faster to render. Tokens are grouped per frame, Markdown is parsed block by block, and finished messages are no longer re-rendered. A 977-chunk reply went from about 7.8 s to about 1.2 s in the UI benchmark.
- Off-screen messages are skipped during layout, and very large model lists are capped until you search.
- The companion renders only when something moves and stops completely when the chat is hidden.
- The conversation keeps a readable line length in wide panels and editor tabs.
- New extension icons that match the companion.
- `opencodeHub.avatar.style` is now `buddy` or `dots`. The old values `bot` and `orb` are still understood.

### Fixed

- A turn that an engine splits into several messages (a tool call, then the answer) is now judged as one turn by the companion.

## v0.1.0 - 2026-11-18

First release.

- Chat view with five engines: opencode, Direct BYOK (OpenAI-compatible and Anthropic), Claude Code, Codex and VS Code language models (GitHub Copilot).
- Sessions: create, search, switch, rename, delete, fork and export to Markdown.
- Slash commands with autocomplete, including commands defined by the engine.
- Attachments: file picker, `@` mentions, drag and drop, pasted images, editor selections.
- MCP panel with live status and a toggle per server, for every engine.
- Token usage per reply, per session and overall by provider and model, kept across restarts.
- Permission and question prompts for opencode, and approval for MCP tool calls in Direct BYOK and Copilot.
- Oki, a 3D companion that reacts to the chat, with an orb style and a 2D fallback.
