# OpenHub features, in pictures

Every feature OpenHub has shipped so far, each with a picture of how it looks. The [README](../README.md) is the short tour and the [full guide](GUIDE.md) has every detail; each feature below links to its part of the guide.

The pictures are the real chat view, taken by the UI tests (`npm run test:ui`) with sample conversations. Versions say when a feature first arrived; the [changelog](../CHANGELOG.md) has the rest.

## Contents

- 🚀 [Getting started](#start)
- 🧠 [Models and effort](#models)
- 💬 [Reading a reply](#replies)
- 🔍 [Review and steer](#review)
- ⚖️ [Compare and worktrees](#compare)
- 📝 [Plans and forms](#plans)
- ➕ [More context and follow-ups](#context)
- 🤖 [Sub-agents](#agents)
- 🔐 [Secrets and safety](#secrets)
- ✋ [Approvals and questions](#approvals)
- 🗂️ [Sessions](#sessions)
- 🔄 [Reloads, states, math and links](#carry-on)
- ⌨️ [The message box](#message-box)
- 🎙️ [Dictation](#dictation)
- 💰 [Spend, debugger, tests and goals](#workflow)
- 📊 [Usage, MCP, skills and help](#usage)
- 🎨 [Look and feel](#look)

<a name="start"></a>

## 🚀 Getting started

<table>
<tr>
<td width="50%" valign="top">

#### Six engines, one chat
<sub>Since v0.1 · <a href="GUIDE.md#engines">In the guide</a></sub>

Pick **opencode**, **Claude Code**, **Codex (ChatGPT)**, **Grok (xAI)**, **Copilot / VS Code models** or **Direct BYOK** from the model popup. Each shows its version and whether it is ready; switching opens that engine's own sessions; the commands and the shortcuts stay the same.

<img src="images/features/engine-menu.png" alt="The engine list in the model popup: opencode, Claude Code, Codex, Grok, Copilot and Direct BYOK, each with its version or status">

</td>
<td width="50%" valign="top">

#### Your subscription first
<sub>Since v0.3 · <a href="GUIDE.md#step-4-connect-an-engine">In the guide</a></sub>

A small card shows the exact sign-in command with **Copy**, and **Sign in** runs it: your Claude, ChatGPT or xAI account first. An API key is the last option, kept in VS Code Secret Storage, and the chat tells you when a key is billing you per token.

<img src="images/features/sign-in.png" alt="A small card: Sign in to Claude Code, the command claude auth login --claudeai with Copy, a Sign in button and Use an API key">

<img src="images/features/api-key.png" alt="One line over the message box: Add an API key for Claude Code, with Add API key and Use my Claude plan">

</td>
</tr>
<tr>
<td width="50%" valign="top">

#### Back to where you were
<sub>Since v0.17 · <a href="GUIDE.md#sessions">In the guide</a></sub>

A new chat starts with your next step: **Continue** with your latest session, or **Review 4 changed files** when your folder has uncommitted changes (it writes the request, you send it). The sessions before it are below, from every engine.

<img src="images/features/welcome.png" alt="The start screen: Continue with the latest session and Review 4 changed files, then two recent sessions">

</td>
<td width="50%" valign="top">

#### When an engine is missing
<sub><a href="GUIDE.md#if-something-does-not-work">In the guide</a></sub>

If an engine's CLI is not installed or not signed in, the chat says what is wrong and offers **Try again** or another engine. `/doctor` lists versions and the state of every engine.

<img src="images/features/engine-unavailable.png" alt="A small card: Codex is not installed, the command npm install -g @openai/codex with Copy, Install, Check again and Other engines">

</td>
</tr>
</table>

<p align="right"><sub><a href="#contents">Back to the contents</a></sub></p>

<a name="models"></a>

## 🧠 Models and effort

<table>
<tr>
<td width="50%" valign="top">

#### Every model, newest first
<sub>Since v0.6 · <a href="GUIDE.md#retry-and-recent-models">In the guide</a></sub>

Click the model's name: a small popup lists the newest models first, with a **NEW** mark on those newer than yours, then the ones you used lately. **More models** has the full list by provider, with search. Lists come live from the engine and your account, so a model released today shows up today.

<img src="images/features/model-popup.png" alt="The model popup over the message box with five models and More models">

<img src="images/features/more-models.png" alt="More models: every model grouped by provider, with a search box">

</td>
<td width="50%" valign="top">

#### Which provider, which account
<sub>Since v0.23 · <a href="GUIDE.md#the-message-box">In the guide</a></sub>

The message box says where the model runs ("Sonnet 5.5 · Copilot"). Point at it for the engine and its version, the provider and how you are signed in.

<img src="images/features/model-card.png" alt="The hover card on the model button: engine opencode 1.19.6, provider Anthropic, signed in with a subscription">

</td>
</tr>
<tr>
<td width="50%" valign="top">

#### Every Claude version by name
<sub>Since v0.7 · <a href="GUIDE.md#retry-and-recent-models">In the guide</a></sub>

With Claude Code the picker lists the models your account has, then every other Claude version with its real name. Nothing is called "latest".

<img src="images/features/claude-models.png" alt="The Claude Code model list: Default (Opus 5.5), Opus 5.5, Fable 5.2, Sonnet 5.5, Haiku 5.5, Opus Plan Mode">

</td>
<td width="50%" valign="top">

#### Effort as a slider
<sub>Since v0.6 · <a href="GUIDE.md#effort">In the guide</a></sub>

Models that can think harder or lighter get a slider from **Default** to the levels that model has (Low, Med, High, XHigh, Max). The line under it says what the level trades.

<img src="images/features/effort.png" alt="The effort slider under the model list, set to Default, with stops up to Max">

</td>
</tr>
<tr>
<td width="50%" valign="top">

#### Know what a model costs before you pick it
<sub>Since v0.11 · <a href="GUIDE.md#model-details">In the guide</a></sub>

The **ⓘ** on a model's row opens its effort levels, context size and prices per million tokens, with where each figure comes from. Copilot's are in AI credits.

<img src="images/features/model-details.png" alt="Details of a Copilot model: effort set in VS Code, 1M token context, prices in credits">

<img src="images/features/model-details-effort.png" alt="Details of Opus 5.5: effort levels, 200K context, prices in dollars">

</td>
<td width="50%" valign="top">

#### Models that don't load say why
<sub>Since v0.11.1 · <a href="GUIDE.md#retry-and-recent-models">In the guide</a></sub>

If an engine is slow to answer, the picker says what it is waiting for and retries by itself; **Try again** and **Connect provider** are right there. No reload needed.

<img src="images/features/models-failed.png" alt="The model popup saying the models of opencode could not be loaded, with Try again and Connect provider">

</td>
</tr>
<tr>
<td width="50%" valign="top">

#### Local models
<sub>Since v0.38 · <a href="GUIDE.md#local-models">In the guide</a></sub>

What Ollama and LM Studio have on your computer, whether each model fits, and how much context to load it with. Free, and nothing leaves the computer.

<img src="images/features/local-models.png" alt="Local models: memory and graphics card, Ollama running, and three models marked Fits slower, Fits and Too big">

</td>
<td width="50%" valign="top">

#### How much it can keep in mind
<sub>Since v0.38 · <a href="GUIDE.md#local-models">In the guide</a></sub>

A slider sets the context length and shows the memory it needs before you load the model.

<img src="images/features/local-model.png" alt="qwen3-coder:30b with the context slider at 32K, the memory it needs, Use this model and Unload from memory">

</td>
</tr>
<tr>
<td width="50%" valign="top">

#### Prompt caching is off
<sub>Since v0.38 · <a href="GUIDE.md#prompt-caching">In the guide</a></sub>

Caching is on for every engine and you see nothing of it. When something switched it off for one, a card says what, where and what it costs, and one click turns it on again for that engine.

<img src="images/features/caching-off.png" alt="Prompt caching is off, with Turn on and Keep it off, opened to say that DISABLE_PROMPT_CACHING_OPUS is set and what it costs">

</td>
<td width="50%" valign="top">

#### Before your sign-in ends
<sub>Since v0.38 · <a href="GUIDE.md#step-4-connect-an-engine">In the guide</a></sub>

In the last three days of a Claude sign-in the chat offers to sign in again, so it does not end in the middle of your work.

<img src="images/features/sign-in-ends.png" alt="One line over the message box: Claude sign-in expires in 2 days, with Sign in again">

</td>
</tr>
<tr>
<td width="50%" valign="top">

#### Local models, ready at Send
<sub>Since v0.60 · <a href="GUIDE.md#local-models">In the guide</a></sub>

A model of Ollama or LM Studio loads while you write, so the reply does not wait for it.

<img src="images/features/local-ready.png" alt="The message box with qwen3-coder:30b, getting ready beside its name while a message is written">

</td>
<td width="50%" valign="top">

#### A dropped connection says so
<sub>Since v0.60 · <a href="GUIDE.md#limits-worth-knowing">In the guide</a></sub>

With your own keys, half an answer no longer looks like a whole one: **Continue** asks for the rest. A busy provider is asked again by itself.

<img src="images/features/cut-off.png" alt="The reply was cut off: the connection to Groq ended before it was complete, with Continue">

</td>
</tr>
</table>

<p align="right"><sub><a href="#contents">Back to the contents</a></sub></p>

<a name="replies"></a>

## 💬 Reading a reply

<table>
<tr>
<td width="50%" valign="top">

#### Every step, one quiet line
<sub>Since v0.10 · <a href="GUIDE.md#steps-of-a-reply">In the guide</a></sub>

Thinking, reads, searches, edits and commands are one small line each, with an icon in the provider's colour. A failed step is always red.

<img src="images/features/steps.png" alt="A reply's steps: Thought, Read, Ran 2 commands, Edited, a docs search and a failed command in red">

</td>
<td width="50%" valign="top">

#### Steps fold and open
<sub>Since v0.21 · <a href="GUIDE.md#steps-of-a-reply">In the guide</a></sub>

Finished steps of the same kind fold into one line ("Wrote 3 files"). Click any line for its details: a search lists links to each file and line, a read links to its file, and commands keep an IN / OUT box like a terminal. **Raw** has the complete input and output. A failed step is red; the summary above it only counts it.

<img src="images/features/steps-folded.png" alt="Folded steps such as Wrote 3 files and Ran 2 commands between short notes">

<img src="images/features/search-links.png" alt="An opened search for retry: five links to file and line, 5 matches in 4 files, and Raw">

<img src="images/features/step-open.png" alt="An opened Read step with a link to its file and the raw input and output, and a command with its IN and OUT box">

</td>
</tr>
<tr>
<td width="50%" valign="top">

#### One turn, one answer, one footer
<sub>Since v0.22 · <a href="GUIDE.md#one-turn-one-answer-one-footer">In the guide</a></sub>

While the agent works you see every step. When the turn is over, its work folds into one line ("Worked for 3m 41s · 4 agents, 2 commands") and the answer stands under it, with one row of icons.

<img src="images/features/turn-running.png" alt="A turn still running: a skill, commands, searches and agents with their times">

<img src="images/features/turn-folded.png" alt="The same turn finished: Worked for 3m 41s in one line, the answer under it">

</td>
<td width="50%" valign="top">

#### Long output, shortened
<sub>Since v0.22 · <a href="GUIDE.md#steps-of-a-reply">In the guide</a></sub>

A long output shows 10 lines; the rest is one click away, or in an editor tab.

<img src="images/features/long-output.png" alt="An agent's long output shortened, with Show prompt and Open transcript">

</td>
</tr>
<tr>
<td width="50%" valign="top">

#### What answered, and what it cost
<sub>Since v0.22 · <a href="GUIDE.md#token-usage">In the guide</a></sub>

The **ⓘ** under an answer shows the model that produced it, the turn's tokens in, cached and out, and the cost.

<img src="images/features/reply-details.png" alt="The reply details card: claude-sonnet-5-5, 8.2k in, 15k cached, 852 out, $0.04">

</td>
<td width="50%" valign="top">

#### Days and model switches
<sub>Since v0.23 · <a href="GUIDE.md#your-messages-days-and-model-switches">In the guide</a></sub>

Your messages span the chat. A dated line marks where a session carries over to a new day, and "Switched to …" where you changed the model.

<img src="images/features/day-lines.png" alt="A conversation with a Wed, Dec 16 line and Switched to Claude Opus 5.5 lines">

</td>
</tr>
<tr>
<td width="50%" valign="top">

#### Tables you can use
<sub>Since v0.52 · <a href="GUIDE.md#search-diagrams-math-and-bookmarks">In the guide</a></sub>

A table or a `csv` block in a reply is a card in the engine's colour, also when the model only lined its columns up with spaces. A large one scrolls both ways under column names that stay, and a click on its head folds it to one line.

<img src="images/features/table-large.png" alt="A table of 1,204 rows in a reply, scrolled to the side and down, with its column names still in view">

**Copy table** pastes as cells into Excel or Google Sheets. **Download** gives a CSV or an Excel file with every row.

<img src="images/features/table-download.png" alt="A table in a reply with Code, Expand, Copy table and Download, whose menu offers a CSV file and an Excel file">

</td>
<td width="50%" valign="top">

#### See a CSV or SVG file in the chat
<sub>Since v0.52 · <a href="GUIDE.md#search-diagrams-math-and-bookmarks">In the guide</a></sub>

Click an attached file, or the eye beside a changed one: a CSV opens as a table, an SVG as a picture, with **Copy** and **Download**. A click on the name opens it in the editor.

<img src="images/features/table-file.png" alt="A card over the message box: refunds.csv as a table, with copy and download buttons">

<img src="images/features/table-changed.png" alt="The list of changed files, with an eye button beside refunds.csv and flow.svg">

</td>
</tr>
<tr>
<td width="50%" valign="top">

#### Diagrams, drawn in the reply
<sub>Since v0.16 · <a href="GUIDE.md#search-diagrams-math-and-bookmarks">In the guide</a></sub>

A `mermaid` block becomes a diagram in your theme's colours, with **Code**, **Expand**, **Download** and **Copy**. Nothing is fetched from the network.

<img src="images/features/diagram.png" alt="A mermaid flowchart drawn in a reply, with Code, Expand, Download and Copy">

**Copy** also gives you the diagram as a picture, sharp and on the chat's background, on the clipboard, or as a PNG or SVG file.

<img src="images/features/diagram-picture.png" alt="The menu under Copy of a diagram: Copy as picture, Copy code">

</td>
<td width="50%" valign="top">

#### The line says what is happening
<sub>Since v0.29 · <a href="GUIDE.md#what-the-agent-is-doing-right-now">In the guide</a></sub>

*Thinking* only while the model thinks. Otherwise *Working*, the step in plain words (*Running tests*, *Reading files · 6 files so far*), *Waiting for agents*, a retry in the engine's words, or *No word from Claude Code for 40s*. Each state has its own icon and a timer that starts when the state does.

<img src="images/features/status-states.png" alt="The line above the message box: Reading files, 3 files so far, with a spinner">

</td>
</tr>
<tr>
<td width="50%" valign="top">

#### A long command does not hold the chat
<sub>Since v0.40 · <a href="GUIDE.md#commands-in-the-background">In the guide</a></sub>

A command that still runs after 10 seconds gets a card with its last output and **Run in background**. Click it and the reply goes on, or let it: servers move by themselves in seconds, other commands after 2 minutes. You can send the next message while it runs. Claude Code and OpenCode 2; Codex goes on by itself within 30 seconds.

<img src="images/features/run-in-background.png" alt="In a reply, npm run test:e2e is running: its last lines of output, Run in background, Stop, and that it goes to the background by itself after 2 minutes">

</td>
<td width="50%" valign="top">

#### What runs in the background
<sub>Since v0.40 · <a href="GUIDE.md#commands-in-the-background">In the guide</a></sub>

One folding card over the message box lists every command, Monitor and agent with its output, a server's address, and **Stop** for each. When one ends or you stop it, a plain line stays in the conversation at that moment, and the agent is told.

<img src="images/features/background-card.png" alt="The card over the message box: 2 running in the background, uvicorn and npm run test:e2e, each with Stop, and Stop all">

<img src="images/features/background-stopped.png" alt="A folding line in the conversation: You stopped npm run test:e2e after 3m 12s, with the messages after it below">

</td>
</tr>
<tr>
<td width="50%" valign="top">

#### A quiet command says so
<sub>Since v0.37 · <a href="GUIDE.md#what-the-agent-is-doing-right-now">In the guide</a></sub>

With opencode, a command that prints nothing says since when, and after a minute that it is still running and its process is alive. The other engines do not report output as it comes, so nothing is claimed about them.

<img src="images/features/quiet-command.png" alt="The line above the message box: Still running tests, 1m 35s, and under it No output for 1m 02s. The process is alive.">

</td>
<td width="50%" valign="top">

#### Where the time went
<sub>Since v0.37 · <a href="GUIDE.md#how-soon-a-reply-starts">In the guide</a></sub>

The **ⓘ** under a reply splits the time from Enter to the first words into OpenHub's checks, the file snapshot for Undo, the engine and model, and showing the text, with one sentence on what OpenHub itself added.

<img src="images/features/reply-timing.png" alt="Where the time went: Checks 9 ms, File snapshot 1.5 s, Engine and model 2.9 s, Showing the text 60 ms">

</td>
</tr>
<tr>
<td width="50%" valign="top">

#### Design canvas
<sub>Since v0.42 · <a href="GUIDE.md#design-canvas">In the guide</a></sub>

Ask for a mock-up, or use `/design`, and watch the model draw it, usually three directions side by side. Click a part to say what should change. **Build this** hands the design to the agent. On every engine.

<img src="images/features/design-canvas.png" alt="Three designs of a booking screen side by side on the canvas, each with Change and Build this">

</td>
<td width="50%" valign="top">

#### Designs in the chat
<sub>Since v0.42 · <a href="GUIDE.md#design-canvas">In the guide</a></sub>

In the reply the designs are one card with small pictures, never their code. They stay with the conversation.

<img src="images/features/design-card.png" alt="A card in a reply: Booking confirmation, 3 designs, with three small pictures and Open canvas">

</td>
</tr>
<tr>
<td width="50%" valign="top">

#### Live visuals
<sub>Since v0.37 · <a href="GUIDE.md#live-visuals-charts-and-pictures">In the guide</a></sub>

Ask to see how something works and the reply can hold a drawing that moves, with sliders, or a 3D model you can turn. It runs in a sealed frame without network, files or access to the chat, pauses when you scroll away, and saves as HTML.

<img src="images/features/live-visual.png" alt="A hash ring drawn in a reply: keys coloured by server, a slider set to 7 servers, and Pause, Reset, Full size, Code, Copy code and Download">

<img src="images/features/live-visual-3d.png" alt="A planetary gear in 3D in a reply, in the light theme: an orange sun, three green planets and a blue ring">

</td>
<td width="50%" valign="top">

#### Charts
<sub>Since v0.37 · <a href="GUIDE.md#live-visuals-charts-and-pictures">In the guide</a></sub>

Bars, lines and shares drawn by OpenHub from the numbers in the reply, in your theme. Point at one for its values, click a name to hide it, drag to zoom in, switch between **Lines**, **Bars** and **Numbers**, open it at full size or save it as a picture.

<img src="images/features/charts.png" alt="Two charts in a reply: response time by route before and after as bars, and requests per day as lines">

</td>
</tr>
<tr>
<td width="50%" valign="top">

#### Pictures in replies
<sub>Since v0.37 · <a href="GUIDE.md#live-visuals-charts-and-pictures">In the guide</a></sub>

Screenshots and images that a tool or an engine returned show under the answer. Click one for its full size, **Save** or **Attach to message**.

<img src="images/features/reply-picture.png" alt="A browser screenshot step, the answer, and under it the picture of a sign-in page">

</td>
<td width="50%" valign="top">

#### Right to left
<sub>Since v0.38 · <a href="GUIDE.md#steps-of-a-reply">In the guide</a></sub>

Hebrew, Arabic and other such scripts read from the right, paragraph by paragraph. Code and paths stay left to right.

<img src="images/features/right-to-left.png" alt="A Hebrew question and reply set from the right, with a code block set from the left">

</td>
</tr>
<tr>
<td width="50%" valign="top">

#### More of what Codex does
<sub>Since v0.38 · <a href="GUIDE.md#steps-of-a-reply">In the guide</a></sub>

Pictures it looks at, instructions from your hooks, and what an MCP server says while it works.

<img src="images/features/codex-steps.png" alt="Codex steps: Looked at an image design.png, Ran a command, Hook, and figma reading frame 12 of 40">

</td>
<td width="50%" valign="top">

</td>
</tr>
</table>

<p align="right"><sub><a href="#contents">Back to the contents</a></sub></p>

<a name="review"></a>

## 🔍 Review and steer

<table>
<tr>
<td width="50%" valign="top">

#### See what a turn changed
<sub>Since v0.26 · <a href="GUIDE.md#review-changes">In the guide</a></sub>

"Changed 16 files +415 −15" under the answer, on every engine, folded to one line with **Keep all** and **Review** (since v0.30). Open it for the files, each with **Keep** and **Undo**; click one for a VS Code diff of it before and after the turn. **Undo all…** asks in the card's last row and keeps your own later edits. A turn you have decided on becomes a quiet "✓ Kept 16 files" line.

<img src="images/features/changes-card.png" alt="Changed 16 files +415 −15 · 13 to review, with Keep all and Review, opened: three files kept and dimmed, the others with Keep and Undo, and Undo all at the bottom">

<img src="images/features/changes-undo-all.png" alt="The card's last row asking: Undo all 16 files? They go back as they were before this turn. Cancel, Undo all">

</td>
<td width="50%" valign="top">

#### Session changes
<sub>Since v0.26 · <a href="GUIDE.md#review-changes">In the guide</a></sub>

Every file the agent changed in the session, the turns that touched it, and whether you kept or undid it. **Review** steps through the files left, with Keep and Undo in the diff editor's title bar.

<img src="images/features/changes-sheet.png" alt="The Session changes sheet: Whole session, Last turn and To review, three files with their turns and line counts, and Review 3 files, Keep all, Undo all">

</td>
</tr>
<tr>
<td width="50%" valign="top">

#### An editable queue
<sub>Since v0.26 · <a href="GUIDE.md#queue-and-steering">In the guide</a></sub>

Messages sent during a reply wait under **Queued**. Edit one where it is, drag it to another place, remove it (with Undo) or send it later.

<img src="images/features/queue.png" alt="The Queued list over the message box with three messages, each with Send now, one hovered with edit, send later, remove and a drag handle">

<img src="images/features/queue-edit.png" alt="A queued message being edited in place, with Save and Cancel">

</td>
<td width="50%" valign="top">

#### Send now
<sub>Since v0.26 · <a href="GUIDE.md#queue-and-steering">In the guide</a></sub>

**Send now** (`Ctrl+Enter`) hands a message to the agent while it works: it reads it after its current step, in the same reply, on every engine but OpenCode 1, which offers **Stop and send**. A running command moves to the background first, and the agent is told that its result is not known yet.

<img src="images/features/steered.png" alt="A message marked Sent while it worked, after 2 steps, and another waiting with Reaches the agent after its current step">

<img src="images/features/stop-and-send.png" alt="A card explaining that opencode cannot take a message during a reply, with Stop and send, Keep it queued and Don't ask again">

</td>
</tr>
<tr>
<td width="50%" valign="top">

#### Second opinion
<sub>Since v0.37 · <a href="GUIDE.md#second-opinion">In the guide</a></sub>

Under a reply that changed files, a fresh agent reads your request and the diff and lists what it would fix. You see about how many tokens that sends before you start it. Tick what you agree with, and that goes to the chat as a message.

<img src="images/features/second-opinion.png" alt="Two things to look at: A cancelled upload still retries, ticked, and The wait has no upper limit, with Fix the ticked ones">

</td>
<td width="50%" valign="top">

#### Agent helpers
<sub>Since v0.39 · <a href="GUIDE.md#agent-helpers">In the guide</a></sub>

Eleven ways to help the agents, each with a switch. The **project card** tells every new chat how to test, build and run your project and what lives where, so no agent starts from zero.

<img src="images/features/agent-helpers.png" alt="Agent helpers: a switch for each helper, skill suggestions, the memory, and the project card">

</td>
</tr>
<tr>
<td width="50%" valign="top">

#### Done means checked
<sub>Since v0.51 · <a href="GUIDE.md#check-the-work-after-a-change">In the guide</a></sub>

After a reply that changed code, OpenHub runs your project's own tests and lint. A failure goes back to the agent once; if it still fails, you decide. Off until you turn it on. With opencode, Claude Code and Codex.

<img src="images/features/check-the-work.png" alt="One line over the message box: 2 tests still fail. The agent has had one try at fixing them. With Try again">

</td>
<td width="50%" valign="top">

#### You choose what runs
<sub>Since v0.51 · <a href="GUIDE.md#check-the-work-after-a-change">In the guide</a></sub>

The commands come from your project's files, or you type one. The agent's words never decide what runs, and what the commands print is checked for secrets first.

<img src="images/features/check-the-work-choose.png" alt="Agent helpers with Check the work after a change opened: npm test, npm run lint and npm run typecheck to tick, a command of your own, and a box for another one">

</td>
</tr>
<tr>
<td width="50%" valign="top">

#### The editor checks every edit
<sub>Since v0.39 · <a href="GUIDE.md#agent-helpers">In the guide</a></sub>

VS Code knows when an edit breaks a type or an import. The agent hears about new errors at once and fixes them; you see one quiet line. After a larger change a fresh, low-cost agent also compares your request with the result.

<img src="images/features/editor-checks.png" alt="2 new errors in users.ts, sent to the agent, opened to show the error, with No problems left">

<img src="images/features/auto-review.png" alt="Reviewed: 1 thing to look at. You asked for a limit of three tries; the code has no limit. Fix it, Ignore">

</td>
<td width="50%" valign="top">

#### Noticing circles
<sub>Since v0.39 · <a href="GUIDE.md#agent-helpers">In the guide</a></sub>

The same command failed three times: OpenHub asks the agent to question its first idea, and you can step in.

<img src="images/features/circles.png" alt="Same command failed 3 times, with Stop and discuss and Carry on">

</td>
</tr>
<tr>
<td width="50%" valign="top">

#### A skill for what you asked
<sub>Since v0.48 · <a href="GUIDE.md#skill-suggestions">In the guide</a></sub>

You ask for a review, tests or a pull request, and OpenHub has a checked skill for it: one line offers it. One click installs it for every engine, and **Use it now** asks again with the skill.

<img src="images/features/skill-offer.png" alt="One line over the message box: Skill for this: code-review, with Install, opened to show who made it and what it costs">

</td>
<td width="50%" valign="top">

#### Make a skill of what you repeat
<sub>Since v0.48 · <a href="GUIDE.md#skill-suggestions">In the guide</a></sub>

Ask for the same task a third time, and OpenHub offers to write it down. You edit the draft, press **Save**, and type `/release-version` from then on, with any engine.

<img src="images/features/skill-draft.png" alt="New skill: a name, when to use it, the steps, When I ask or When it fits, This project or All projects">

</td>
</tr>
<tr>
<td width="50%" valign="top">

#### Memory
<sub>Since v0.44, wider in v0.50 · <a href="GUIDE.md#memory">In the guide</a></sub>

Correct an agent once, or say "remember that". A few rules go with every chat, the others only with a message they fit, on every engine. Nothing is lost: what you remove can come back.

<img src="images/readme/gifs/learns.gif" alt="One rule in four steps: corrected once, known by every agent, a slip noticed, and the next one stopped">

<img src="images/features/lessons.png" alt="One line over the message box: Remember: Use pnpm, never npm, with Save">

<img src="images/features/memory.png" alt="Memory: two suggestions that wait, and the rules that go with every chat">

</td>
<td width="50%" valign="top">

#### Weakened checks
<sub>Since v0.44 · <a href="GUIDE.md#agent-helpers">In the guide</a></sub>

A reply switched off a test, a lint rule or a type check to get a pass: OpenHub shows which, and has the agent restore it when you say so.

<img src="images/features/weakened-checks.png" alt="3 checks were weakened: a test switched off, a lint rule switched off and a test removed, with Restore them, Show change and Skip">

</td>
</tr>
<tr>
<td width="50%" valign="top">

#### Rules that are held
<sub>Since v0.50 · <a href="GUIDE.md#memory">In the guide</a></sub>

"Use pnpm, never npm": when an agent runs npm all the same, OpenHub says so and has it set right. After three times it asks whether to stop such commands.

<img src="images/features/memory-rule.png" alt="Broke your rule: Use pnpm, never npm, with Fix it, opened to show the command, It was fine and Change rule">

Since v0.54 this holds for code too: "No any in TypeScript" is looked for in the lines a reply added. After three times the agent can set it right by itself.

<img src="images/features/memory-code.png" alt="Broke your rule: No any in TypeScript, with Fix it, opened to show the line, Show change, It was fine and Change rule">

<img src="images/features/memory-check.png" alt="A rule being edited: checked in new code, the words and files, and how often it would have warned in the last 20 commits">

</td>
<td width="50%" valign="top">

#### Change OpenHub by asking
<sub>Since v0.50 · <a href="GUIDE.md#change-openhub-by-asking">In the guide</a></sub>

"Turn the sound off", "switch to Opus", "forget that rule": any agent does it, with Undo. What touches safety or money waits for your click, also in Auto mode.

<img src="images/features/ask-openhub.png" alt="Turn on Auto mode? with Turn on, and under it: Agents then run commands without asking you, Keep asking">

</td>
</tr>
<tr>
<td width="50%" valign="top">

#### Claude Code's notes for every engine
<sub>Since v0.54 · <a href="GUIDE.md#memory">In the guide</a></sub>

What you once told Claude Code, it keeps in notes of its own. Tick the ones Codex, opencode and the others should follow too. Its files are only read.

<img src="images/features/memory-notes.png" alt="Claude Code's notes on this project: one ticked, one not ticked because it says the opposite of a rule, and Add 1">

</td>
<td width="50%" valign="top">

#### Learns from what you do
<sub>Since v0.57 · <a href="GUIDE.md#memory">In the guide</a></sub>

Undo the same kind of change in three chats, and OpenHub offers a rule. Deny a command and say why: the agent is told.

<img src="images/features/learn-undo.png" alt="Remember: No comments that repeat the code, with three pieces that were undone on Tuesday, Thursday and today">

<img src="images/features/learn-why.png" alt="You denied npm install moment, and a box with the reason: We use date-fns, moment is too big">

</td>
</tr>
<tr>
<td width="50%" valign="top">

#### Your own skills improve
<sub>Since v0.57 · <a href="GUIDE.md#memory">In the guide</a></sub>

Correct a reply that used a skill of yours, and OpenHub offers the line the skill lacks. Earlier versions stay, with a way back.

<img src="images/features/learn-skill.png" alt="Add to /release-version: Run pnpm test. Stop if it fails, with the new line shown between the two around it">

<img src="images/features/learn-versions.png" alt="A skill of the user's own with three versions and Go back on the older two">

</td>
<td width="50%" valign="top">

#### Your usual effort
<sub>Since v0.57 · <a href="GUIDE.md#memory">In the guide</a></sub>

Always high effort for reviews? OpenHub asks once, then does it, and says so. What you set by hand wins.

<img src="images/features/learn-habit.png" alt="High effort for reviews: 8 of your last 10, with Always and Never suggest">

#### Tells you about newer models
<sub>Since v0.59 · <a href="GUIDE.md#retry-and-recent-models">In the guide</a></sub>

Opus 5.6 is out and you use 5.5? One line says so. Switch and keep your effort, or stay.

<img src="images/features/learn-newer.png" alt="Opus 5.6 is out. You use Opus 5.5, with Switch, the price, Keep Opus 5.5 and Never tell me">

</td>
</tr>
<tr>
<td width="50%" valign="top">

#### Think hard, then work fast
<sub>Since v0.39 · <a href="GUIDE.md#effort">In the guide</a></sub>

A high effort for the plan and the final check, a lower one for the work in between, with one switch under the slider.

<img src="images/features/effort-mix.png" alt="Think hard, then work fast switched on: Plan Extra high, Build Medium, Check Extra high">

</td>
<td width="50%" valign="top">

#### Changes not tracked, said plainly
<sub>Since v0.37 · <a href="GUIDE.md#review-changes">In the guide</a></sub>

If the agent began before OpenHub's snapshot of your files was ready, the turn says so and offers no Undo, because Undo could take out the wrong lines. Source Control still shows the changes.

<img src="images/features/changes-untracked.png" alt="Changes not tracked for this turn, opened to say that the agent began before the snapshot was ready, with Source Control">

</td>
</tr>
<tr>
<td width="50%" valign="top">

#### Checks what the agent claims
<sub>Since v0.60 · <a href="GUIDE.md#agent-helpers">In the guide</a></sub>

The reply says that all tests pass, but none ran: one line says so, with a button that runs them. It asks no model.

<img src="images/features/claims.png" alt="No test ran in this reply, with Run tests, opened to show that the last run was two replies ago and failed">

</td>
<td width="50%" valign="top">

#### A stronger model when it is stuck
<sub>Since v0.60 · <a href="GUIDE.md#a-stronger-model-when-the-agent-is-stuck">In the guide</a></sub>

The same command failed three times: one click lets a stronger model of your own list try, with what failed. One more click goes back.

<img src="images/features/stronger.png" alt="Same command failed 3 times, with Let Opus 5.6 try, and under it: included in your Claude plan">

</td>
</tr>
<tr>
<td width="50%" valign="top">

#### Test a skill before you keep the change
<sub>Since v0.60 · <a href="GUIDE.md#memory">In the guide</a></sub>

The same message twice, with the new line and without it, each in a copy of your project. You see what the line changed. Nothing is pushed.

<img src="images/features/skill-test.png" alt="Two runs of a release skill: only with the new line the tests ran before the tag, with Add the line">

</td>
<td width="50%" valign="top">

#### Long chats go on
<sub>Since v0.60 · <a href="GUIDE.md#limits-worth-knowing">In the guide</a></sub>

With Direct BYOK and Copilot, a chat that outgrows the model is summarized and goes on. You can read the summary, and nothing on screen is lost.

<img src="images/features/long-chat.png" alt="Earlier messages were summarized, opened to show the goal, what was decided and what was changed">

</td>
</tr>
</table>

<a name="compare"></a>

## ⚖️ Compare and worktrees

<table>
<tr>
<td width="50%" valign="top">

#### Compare two models
<sub>Since v0.27 · <a href="GUIDE.md#compare-models">In the guide</a></sub>

**Compare with…** in the model popup sends your next message to a second model too, of any engine, then turns itself off. A card shows both answers with time and cost: keep either one, ask both again, or open them side by side.

<img src="images/features/compare-card.png" alt="Compared 2 models: Sonnet 5.5 and GPT-5.6 Terra, each with time, cost and the start of its answer, a Both and Differ line, and Keep buttons">

</td>
<td width="50%" valign="top">

#### Two agents, two worktrees
<sub>Since v0.27 · <a href="GUIDE.md#compare-models">In the guide</a></sub>

In build mode in a git repository both models work as agents, each in a worktree of its own, and your folder stays as it was. Review each agent’s changes, keep one (it is merged and the other removed), or discard both.

<img src="images/features/compare-agents.png" alt="Compared 2 agents, each in its own worktree: files and lines per agent, Review changes, Keep Sonnet’s changes, Keep GPT-5.6’s and Discard both">

</td>
</tr>
<tr>
<td colspan="2" valign="top">

#### Side by side
<sub>Since v0.27 · <a href="GUIDE.md#compare-models">In the guide</a></sub>

The answers as columns in an editor tab, with **Continue with …**, **Copy** and **Add a model**. **Highlight differences** makes one small call, only when you click it, and marks what only one answer says.

<img src="images/features/compare-side-by-side.png" alt="An editor tab with the question, a Both and Differ line, and the answers of Sonnet 5.5 and GPT-5.6 Terra in two columns with time, cost and tokens">

</td>
</tr>
<tr>
<td width="50%" valign="top">

#### Worktree sessions
<sub>Since v0.27 · <a href="GUIDE.md#worktree-sessions">In the guide</a></sub>

**New session in a worktree** gives a session its own branch and folder next to the project, so two agents can change files at once. The header shows the branch.

<img src="images/features/worktree-menu.png" alt="The + menu at the top of the chat: New session, and New session in a worktree">

</td>
<td width="50%" valign="top">

#### Merge, open a PR, or discard
<sub>Since v0.27 · <a href="GUIDE.md#worktree-sessions">In the guide</a></sub>

When a worktree session has changed files: **Merge into main** (a conflict is taken back and named), **Open PR**, **Open folder**, **Review** as one diff, or **Discard**.

<img src="images/features/worktree-done.png" alt="Refund rounding is done, +42 −7 in 3 files, with Merge into main, Open PR, Open folder, Review and Discard">

</td>
</tr>
</table>

<a name="plans"></a>

## 📝 Plans and forms

<table>
<tr>
<td colspan="2" valign="top">

#### Plans as documents
<sub>Since v0.27 · <a href="GUIDE.md#plans-as-documents">In the guide</a></sub>

The agent’s plan opens in its own tab, numbered like a file. Comment on any line, send the comments back for a revision, edit it yourself, or **Approve and build**.

<img src="images/features/plan-document.png" alt="plan.md in an editor tab: five numbered steps, two commented lines, and the comments for the agent beside them">

</td>
</tr>
<tr>
<td width="50%" valign="top">

#### Plan waiting for you
<sub>Since v0.27 · <a href="GUIDE.md#plans-as-documents">In the guide</a></sub>

In the chat, a card says a plan waits, opens it, or approves it in one click.

<img src="images/features/plan-card.png" alt="Plan waiting for you: Plan: keep money in cents, 9 lines, 2 comments, with Open plan and Approve and build">

</td>
<td width="50%" valign="top">

#### Forms for MCP servers
<sub>Since v0.27 · <a href="GUIDE.md#forms-for-mcp-servers">In the guide</a></sub>

An MCP server that needs details in the middle of a call gets a form with the right fields. **Send** checks them first; only what you type goes to that server.

<img src="images/features/mcp-form.png" alt="jira needs a few details: Project, Type, Summary, Your email and Story points, with Send, Decline and Cancel the call">

</td>
</tr>
</table>

<a name="context"></a>

## ➕ More context and follow-ups

<table>
<tr>
<td width="50%" valign="top">

#### Terminal and GitHub
<sub>Since v0.27 · <a href="GUIDE.md#more-context-terminal-and-github">In the guide</a></sub>

The **+** menu adds what you selected in the terminal, or its last command with the output, and a GitHub issue or pull request (or paste its link). Each becomes a chip that goes with your next message.

<img src="images/features/context-menu.png" alt="The + menu: Attach file, Terminal output, and GitHub issue or PR">

<img src="images/features/context-chips.png" alt="Three chips over the message box: npm run build, exit 2, 38 lines; #212 Refunds off by 1¢; VAT-rules-2026.pdf, 14 pages">

</td>
<td width="50%" valign="top">

#### Next step
<sub>Since v0.27 · <a href="GUIDE.md#next-step">In the guide</a></sub>

After a turn that did work and left something undone, one line under the answer names the next task: **Do it**, start it in a **New session**, or close it. Off until you turn on **Suggest next step** in the `/` menu.

<img src="images/features/suggested-next.png" alt="Under the answer a folding card, Next step: Fix the same rounding in the CSV invoice export, opened with Do it and New session">

</td>
</tr>
<tr>
<td width="50%" valign="top">

#### Drafts that survive a reload
<sub>Since v0.27 · <a href="GUIDE.md#the-message-box">In the guide</a></sub>

What you typed but did not send comes back after the view reloads or VS Code restarts. Prompts never take the keyboard: a stray Enter cannot answer one, and **Alt+1/2/3** answers on purpose.

<img src="images/features/draft-restored.png" alt="A Run a command prompt with Alt+1, Alt+2 and Alt+3 on its buttons, and Draft restored from before the reload over the message box">

</td>
<td width="50%" valign="top"></td>
</tr>
</table>

<a name="agents"></a>

## 🤖 Sub-agents

<table>
<tr>
<td width="50%" valign="top">

#### A live count of agents
<sub>Since v0.9 · <a href="GUIDE.md#sub-agents">In the guide</a></sub>

A reply that uses several agents shows them as a diagram: who started whom, each with a name that hints at its job and a look of its own. It scrolls sideways when the chat is narrow, and **Open large** puts it in an editor tab. The pill in the message box says how many are running.

<img src="images/features/agent-team.png" alt="Six agents of a reply: Agent Smith on top, lines to Ledger, Litmus, Cipher and Footnote, and two more under Litmus">

<img src="images/features/agent-large.png" alt="The same agents in an editor tab, with the details of Litmus beside them">

</td>
<td width="50%" valign="top">

#### The agent map
<sub>Since v0.13 · <a href="GUIDE.md#sub-agents">In the guide</a></sub>

The pill in the message box opens the diagram with the picked agent under it: how long each has run and how big its context is. Claude Code also reports agents started by agents.

<img src="images/features/agent-map.png" alt="The agent map: seven agents, some nested under the agent that started them">

</td>
</tr>
<tr>
<td width="50%" valign="top">

#### An agent's details
<sub>Since v0.13 · <a href="GUIDE.md#sub-agents">In the guide</a></sub>

Who spawned it, how long it ran, its context and model, the full prompt with a copy button, and every tool call.

<img src="images/features/agent-details.png" alt="An agent's details: running for 3m 48s, 119,600 tokens of context, its prompt and tool calls">

</td>
<td width="50%" valign="top">

#### Open any agent's transcript
<sub>Since v0.14 · <a href="GUIDE.md#sub-agents">In the guide</a></sub>

The prompt it was given, then every step it took with its output, exactly like a reply in the chat.

<img src="images/features/transcript.png" alt="The transcript of one sub-agent: its prompt, then its steps with input and output">

</td>
</tr>
</table>

<p align="right"><sub><a href="#contents">Back to the contents</a></sub></p>

<a name="secrets"></a>

## 🔐 Secrets and safety

<table>
<tr>
<td width="50%" valign="top">

#### A secret check before sending
<sub>Since v0.28 · <a href="GUIDE.md#tokens-and-passwords-in-messages">In the guide</a></sub>

When a message or an attached file holds a token, key or password, one line opens before anything is sent, with the value marked in the message box: **Mask and send**, or **Save and send** for a token the agent should use without seeing it. The arrow has the other choices. After the first **Mask and send**, later sure finds are masked without a question. The check runs on your computer.

<img src="images/features/secret-card.png" alt="One line over the message box: Password in message, Mask and send, and behind the arrow Save it for the agent, Not a secret and Send anyway. The password is marked in the message box">

<img src="images/features/secret-any-format.png" alt="Token in message, Save and send, with the name, the one site it is for and how long to keep it">

</td>
<td width="50%" valign="top">

#### Send anyway, knowing what it means
<sub>Since v0.28 · <a href="GUIDE.md#tokens-and-passwords-in-messages">In the guide</a></sub>

**Send anyway** asks once more and says where the secret ends up: the model sees it, and it stays in the chat history. Rotate it once you're done.

<img src="images/features/send-anyway.png" alt="Send it as it is? in red, with Send anyway: the model sees it, and it stays in the chat history">

</td>
</tr>
<tr>
<td width="50%" valign="top">

#### Secrets in pictures
<sub>Since v0.46 · <a href="GUIDE.md#secrets-in-pictures">In the guide</a></sub>

A screenshot is read on your computer before it is sent, and what looks like a key or password is covered. Click a black box to uncover it. The reader is part of OpenHub: nothing is downloaded.

<img src="images/features/secret-picture.png" alt="2 secrets in picture, Cover and send, with the picture as it goes out: two black boxes over a key and a password">

</td>
<td width="50%" valign="top">

#### What agents read is checked too
<sub>Since v0.46 · <a href="GUIDE.md#what-agents-read">In the guide</a></sub>

Files, command output and MCP answers lose their secrets before the model gets them, and files keep theirs when the agent writes them. When the check can't run, you choose Stop or Continue.

<img src="images/features/secret-kept.png" alt="Grey lines under a reply: Kept 2 secrets from the agent, with their names and files; Stopped psql: it needs a secret the agent can't see; Did not run ./deploy.sh, Run it">

</td>
</tr>
<tr>
<td width="50%" valign="top">

#### Saved secrets
<sub>Since v0.28 · <a href="GUIDE.md#saved-secrets">In the guide</a></sub>

Each secret with the one site it works on, how long it is kept and when an agent last used it, never the value. **Copy** clears the clipboard after 30 seconds; **Replace…**, **Remove** and **Add secret…**. Also **OpenHub: Manage Saved Secrets**.

<img src="images/features/saved-secrets.png" alt="The Saved secrets panel: wiki-pat, jira-token and grafana-key, each with its site, how long it is kept and when it was last used, with Copy, Replace and Remove">

</td>
<td width="50%" valign="top">

#### The agent uses it, you approve
<sub>Since v0.28 · <a href="GUIDE.md#what-the-agent-does-with-a-saved-secret">In the guide</a></sub>

The agent calls `openhub_request` and OpenHub adds the token itself: HTTPS only, the exact site, no redirects. The first read asks, and every change asks with a summary and **See change**.

<img src="images/features/saved-secret-ask.png" alt="Agent wants to change the wiki: PUT wiki.example.com/rest/api/content/48213, updates the page Release notes +34 −6 lines, with Allow once, Deny and See change">

</td>
</tr>
<tr>
<td width="50%" valign="top">

#### Engines start without your secrets
<sub>Since v0.28 · <a href="GUIDE.md#engines-start-without-your-secrets">In the guide</a></sub>

Engines and their MCP servers start without `GITHUB_TOKEN`, AWS keys and other secret-looking variables. **Allow** one per project, and when a tool fails for want of one, a card says which.

<img src="images/features/clean-env.png" alt="One line, 3 secrets kept from Claude Code, opened to a list with Allow for each, and a card saying gh needs GITHUB_TOKEN with Allow">

</td>
<td width="50%" valign="top">

#### Kept from the agent
<sub>Since v0.28 · <a href="GUIDE.md#protected-files">In the guide</a></sub>

An agent's file tool that reaches for `.env` or a key is refused: "Blocked: read .env (protected file)", with **Allow once** where the engine can take it.

<img src="images/features/protected-blocked.png" alt="Blocked: read .env (protected file), and a card Kept .env from the agent with Allow once and Protected files">

</td>
</tr>
<tr>
<td width="50%" valign="top">

#### Protected files
<sub>Since v0.28 · <a href="GUIDE.md#protected-files">In the guide</a></sub>

The list the agents may not open, with **Add pattern…**, **Reset to defaults** and how each engine is held to it. A shell command can still read a file: the command guard warns about common ones.

<img src="images/features/protected-files.png" alt="The Protected files panel: .env, .env.*, *.pem, *.key, id_rsa*, ~/.ssh/* and more, each with a remove button, Add pattern and Reset to defaults, and By engine: Claude Code Blocked">

</td>
<td width="50%" valign="top">

#### Dangerous commands ask first
<sub>Since v0.28 · <a href="GUIDE.md#command-guard">In the guide</a></sub>

A recursive delete outside the project, a force push, `DROP TABLE` or `curl | sh` turns the request red: the reason in a few words, **Deny** first, no "Always". Asked in Auto mode too.

<img src="images/features/dangerous-command.png" alt="A dangerous command in red: rm -rf ./dist ../shared/cache, outside the project, with Deny as the button and Allow once as a link">

</td>
</tr>
<tr>
<td width="50%" valign="top">

#### Stopped as it starts
<sub>Since v0.28 · <a href="GUIDE.md#command-guard">In the guide</a></sub>

Where nobody is asked first (Codex inside its sandbox) the reply is stopped as the command starts, and the card says it may already have run. Keep Codex's sandbox on.

<img src="images/features/codex-stop.png" alt="Stopped: dangerous command, git push --force origin main, It may already have run, with Leave stopped and Let it continue, and one line saying that Codex commands are stopped, not asked first">

</td>
<td width="50%" valign="top">

#### No AI co-author on commits
<sub>Since v0.32 · <a href="GUIDE.md#no-ai-co-author-on-commits-and-pull-requests">In the guide</a></sub>

Commits and pull requests an agent makes from OpenHub carry only your name, for every engine. `/` → **AI co-author** says how each engine keeps the line out, and switches it back on per workspace.

<img src="images/features/ai-coauthor-sheet.png" alt="Commits and pull requests: Off (default) and On, how it stays off per engine (opencode, Claude Code, Codex, GitHub Copilot, your own endpoint), the git hook with 3 lines removed in this workspace, the pull request check, Outside OpenHub, and VS Code's own Add AI co-author setting">

</td>
</tr>
<tr>
<td width="50%" valign="top">

#### A pull request that still has the line
<sub>Since v0.32 · <a href="GUIDE.md#no-ai-co-author-on-commits-and-pull-requests">In the guide</a></sub>

A quiet line under the turn names the commit the hook cleaned. When an agent's pull request text still ends with "Generated with …", a card offers **Remove it** (`gh pr edit`) or **Keep it**.

<img src="images/features/ai-coauthor-pr-card.png" alt="Under a turn: Commit 3f2a91c, removed Co-Authored-By: Claude Sonnet 5.5 struck through, and a card Pull request #42 has an AI line with the Generated with Claude Code line struck through, Remove it, Keep it and Don't check pull requests">

</td>
<td width="50%" valign="top">

#### Secret check before an agent pushes
<sub>Since v0.36 · <a href="GUIDE.md#secret-check-before-an-agent-pushes">In the guide</a></sub>

Before an agent's `git push` leaves this computer, OpenHub reads the commits being pushed and stops the push when they add a token, key or password. The agent sees why and what to do; your own pushes are never checked. On by default, under **Pushes** in `/` → **AI co-author**.

<img src="images/features/push-check-sheet.png" alt="Commits and pull requests: under the heading Pushes, the ticked box Check for secrets before an agent pushes, which stops the push when its commits add a token, key or password, checked on this computer">

<img src="images/features/push-check-blocked.png" alt="A reply where git push origin main is a failed command: OpenHub stopped this push, its secret check found what looks like a secret in config/example.env line 3 (a password, masked), nothing was pushed, and what to do next">

</td>
</tr>
</table>

<p align="right"><sub><a href="#contents">Back to the contents</a></sub></p>

<a name="approvals"></a>

## ✋ Approvals and questions

<table>
<tr>
<td width="50%" valign="top">

#### Ask or Auto
<sub>Since v0.4 · <a href="GUIDE.md#ask-or-auto">In the guide</a></sub>

In **Ask** mode the agent waits for you before commands, file edits and tool calls, in two slim lines: what, in full, then **Allow once**, **Deny** or **Always**. **Change** opens an edit in the editor first. **Auto** lets it go ahead. The switch is behind the sliders button in the message box, which always says **Auto** while it is on.

<img src="images/features/permission.png" alt="Run npm install react-day-picker, with a copy icon, over Allow once, Deny and Always, beside Agent Smith">

<img src="images/features/approvals.png" alt="The approvals choices: Ask before acting, or Auto">

</td>
<td width="50%" valign="top">

#### Questions from the agent
<sub>Since v0.6 · <a href="GUIDE.md#questions-from-the-agent">In the guide</a></sub>

When the agent asks clarifying questions, they come one at a time, each with its options and room for your own answer.

<img src="images/features/question.png" alt="Question 1 of 3: Which database should the service use? Postgres, SQLite, or your own answer">

</td>
</tr>
<tr>
<td width="50%" valign="top">

#### Let reading through
<sub>Since v0.38 · <a href="GUIDE.md#mcp-servers">In the guide</a></sub>

A server can mark tools that only read. Allow those for a server you trust, and keep the question for the rest.

<img src="images/features/read-only-card.png" alt="Use Github: search issues, only reads, with Allow once, Deny, Always and Details, and under Details what is sent and Always allow reading from github">

</td>
<td width="50%" valign="top">

#### A switch per server
<sub>Since v0.38 · <a href="GUIDE.md#mcp-servers">In the guide</a></sub>

Off by default, for each MCP server of Direct BYOK and Copilot.

<img src="images/features/mcp-read-only.png" alt="MCP servers with a switch under github and postgres: Run its read-only tools without asking">

</td>
</tr>
<tr>
<td width="50%" valign="top">

#### Codex asks before it leaves its sandbox
<sub>Since v0.51 · <a href="GUIDE.md#ask-or-auto">In the guide</a></sub>

A command, an edit or an MCP tool of Codex that needs more than its sandbox allows waits for you like any other. Point at **no sandbox** for the reason.

<img src="images/features/codex-ask.png" alt="Run npm install react-day-picker, with Allow once, Deny, Always and no sandbox">

</td>
<td width="50%" valign="top">

#### Codex's reviewer, in the open
<sub>Since v0.51 · <a href="GUIDE.md#ask-or-auto">In the guide</a></sub>

In **Auto** mode Codex's own reviewer decides, and the reply says what it let out of the sandbox. What it refused, you can allow once.

<img src="images/features/codex-refused.png" alt="Refused: rm -r ~/builds/old-1, with a copy icon, Allow once and Why">

</td>
</tr>
<tr>
<td width="50%" valign="top">

#### Auto gets careful
<sub>Since v0.60 · <a href="GUIDE.md#auto-after-outside-content">In the guide</a></sub>

After the agent reads a web page or an issue, Auto asks before it sends, publishes or installs something, and says why.

<img src="images/features/careful-auto.png" alt="Run curl with config.json, sends data out after reading a web page, with Allow once, Deny, Allow in this chat and Why">

</td>
<td width="50%" valign="top">

</td>
</tr>
</table>

<p align="right"><sub><a href="#contents">Back to the contents</a></sub></p>

<a name="sessions"></a>

## 🗂️ Sessions

<table>
<tr>
<td width="50%" valign="top">

#### One history for every engine
<sub>Since v0.17 · <a href="GUIDE.md#sessions">In the guide</a></sub>

History lists your sessions newest first, each tagged with its engine in that engine's colour. A chat started in the terminal with `claude`, `codex` or `opencode` is here too, and continues from here.

<img src="images/features/history.png" alt="The session history: This project, All projects, search and an engine filter">

</td>
<td width="50%" valign="top">

#### All projects
<sub>Since v0.18 · <a href="GUIDE.md#sessions">In the guide</a></sub>

Switch to **All projects** to find anything, grouped by folder. A session of another project opens to read; **Open <folder>** continues it there, **Use as context here** brings it into this chat.

<img src="images/features/all-projects.png" alt="All projects: sessions grouped by folder, the open project first">

<img src="images/features/other-project.png" alt="A session from another project, with Open docs-site and Use as context here">

</td>
</tr>
<tr>
<td width="50%" valign="top">

#### Sessions name themselves
<sub>Since v0.22 · <a href="GUIDE.md#session-names">In the guide</a></sub>

A new session is named once after what the chat is about. A name you gave it is never replaced, and `opencodeHub.sessions.autoName` turns it off.

<img src="images/features/engine-tags.png" alt="Session history with engine tags in each engine's colour">

</td>
<td width="50%" valign="top">

#### Know when a session needs you
<sub>Since v0.24 · <a href="GUIDE.md#when-a-session-needs-you">In the guide</a></sub>

Run several sessions at once. A thin line over the message box names the one waiting for you, and lets you allow a short, ordinary command once. On the start screen they are the first rows. History lists **Needs you** first, and since v0.28 has [tabs](#carry-on) for each state.

<img src="images/features/attention-line.png" alt="A thin line over the message box: Why is the CI job flaky? asked a question, with Answer">

<img src="images/features/attention-history.png" alt="History with Needs you, Working and Recent sections">

#### One notice at a time
<sub>Since v0.46</sub>

A weakened test, a sign-in that ends soon, a budget: only the most important one shows, in one line, with the others behind **+3**. **×** hides one for the day, a second time for good. Offers come once a day at most, never while an agent works.

<img src="images/features/notices.png" alt="Over the message box: A test was switched off, with Restore it, and three more opened as rows: the budget, a sign-in that ends in 2 days, and a rule to remember">

</td>
</tr>
<tr>
<td width="50%" valign="top">

#### You choose how far each event goes
<sub>Since v0.24 · <a href="GUIDE.md#notification-settings">In the guide</a></sub>

For approvals, questions, finished and failed sessions: off, in OpenHub only, a VS Code notification, or a desktop notification too. A sound and a test button are there as well.

<img src="images/features/notifications.png" alt="Notification settings with Off, In OpenHub, + VS Code and + Desktop for each event">

</td>
<td width="50%" valign="top">

#### Fork and rewind from any message
<sub>Since v0.15 · <a href="GUIDE.md#fork-and-rewind">In the guide</a></sub>

Four actions on every message you sent: **Fork session**, **Rewind code**, **both**, or **Rewind session**. Full support on opencode and Claude Code.

<img src="images/features/rewind.png" alt="The message actions menu: Fork session from here, Rewind code to here, Fork session and rewind code, Rewind session to here">

</td>
</tr>
<tr>
<td width="50%" valign="top">

#### Search everything, even inside steps
<sub>Since v0.16 · <a href="GUIDE.md#search-diagrams-math-and-bookmarks">In the guide</a></sub>

`Ctrl+F` marks every match and steps through them, including matches hidden in a closed step's output.

<img src="images/features/search.png" alt="Searching for VERIFY: 1 of 3, 2 inside an open step">

<img src="images/features/search-step.png" alt="The search stopped on a step and opened it">

</td>
<td width="50%" valign="top">

#### Bookmarks
<sub>Since v0.16 · <a href="GUIDE.md#search-diagrams-math-and-bookmarks">In the guide</a></sub>

Bookmark a reply to keep it within reach; **Bookmarks** in the `/` menu takes you back to it. They stay on your machine with the session.

<img src="images/features/bookmarks.png" alt="Bookmarks in this session, with one saved reply">

</td>
</tr>
<tr>
<td width="50%" valign="top">

#### Waiting is not "needs you"
<sub>Since v0.29 · <a href="GUIDE.md#when-a-session-needs-you">In the guide</a></sub>

A session whose turn only waits for a background command gets a grey hourglass in History, under **Working** after the busy ones. No badge, no line, no notification: there is nothing for you to do.

<img src="images/features/waiting-history.png" alt="History: Rename the ledger columns is working, Ship the VAT fix has an hourglass and Waiting for 1 background task, gh run watch">

</td>
<td></td>
</tr>
<tr>
<td width="50%" valign="top">

#### Also open in a terminal
<sub>Since v0.41 · <a href="GUIDE.md#open-in-a-terminal-at-the-same-time">In the guide</a></sub>

The same session is open in the engine's own terminal: the chat says so, holds your message back while the terminal is working, and offers to go on in a copy. Claude Code, Codex and OpenCode 2; OpenCode 1 gives no sign of it.

<img src="images/features/open-in-terminal.png" alt="A card over the message box: Working in a terminal, with Send when done, Use a copy and Send now">

</td>
<td width="50%" valign="top">

#### Seen in the history too
<sub>Since v0.41 · <a href="GUIDE.md#open-in-a-terminal-at-the-same-time">In the guide</a></sub>

A tag marks the sessions that are open or working in a terminal, before you open one.

<img src="images/features/open-in-terminal-history.png" alt="The session history with the tags Open in a terminal and Working in a terminal">

</td>
</tr>
</table>

<p align="right"><sub><a href="#contents">Back to the contents</a></sub></p>

<a name="carry-on"></a>

## 🔄 Reloads, states, math and links

<table>
<tr>
<td width="50%" valign="top">

#### Pick up after a reload
<sub>Since v0.28 · <a href="GUIDE.md#pick-up-after-a-reload">In the guide</a></sub>

A reply cut off by a VS Code reload leaves a card with **Continue** (opencode, Claude Code, Codex), **Start over** and ×, and the session shows under Needs you.

<img src="images/features/resume-reload.png" alt="Stopped when VS Code reloaded at 02:31 PM: a step that was cut off may run again, with Continue and Start over">

</td>
<td width="50%" valign="top">

#### Asked you a question
<sub>Since v0.28 · <a href="GUIDE.md#when-a-session-needs-you">In the guide</a></sub>

A reply that ends by asking you something gets a blue tag and joins Needs you. Spotted on your computer from the last paragraph; no extra model call.

<img src="images/features/asked-question.png" alt="A reply ending with Which do you prefer?, and a blue Asked you a question tag next to its icons">

</td>
</tr>
<tr>
<td width="50%" valign="top">

#### History tabs, stars and holds
<sub>Since v0.28 · <a href="GUIDE.md#states-and-priority">In the guide</a></sub>

**All · Needs you · Working · On hold · Done**, with counts. Star a session to keep it on top, put one on hold, or mark it done.

<img src="images/features/history-tabs.png" alt="History on the Needs you tab: a starred session waiting for approval and two that asked a question, with star, hold and done on the hovered row">

</td>
<td width="50%" valign="top">

#### Math in replies
<sub>Since v0.28 · <a href="GUIDE.md#search-diagrams-math-and-bookmarks">In the guide</a></sub>

LaTeX drawn with KaTeX, loaded only when a reply has math, with **LaTeX** to copy the source. Dollar amounts and code stay as written.

<img src="images/features/math.png" alt="A reply with an annuity formula drawn as a block with a LaTeX copy button, inline math, dollar amounts left as text and a broken formula shown as red code">

</td>
</tr>
<tr>
<td width="50%" valign="top">

#### File links where you want them
<sub>Since v0.28 · <a href="GUIDE.md#steps-of-a-reply">In the guide</a></sub>

File links in replies open to the side by default; `/` → **Open file links**: Here, To the side or Preview. Ctrl/Cmd-click always opens to the side.

<img src="images/features/file-links.png" alt="The / menu with While agents work, Options (Protected files, Environment) and View, where Open file links offers Here, To the side and Preview">

</td>
<td width="50%" valign="top">

#### Paste a link over words
<sub>Since v0.28 · <a href="GUIDE.md#the-message-box">In the guide</a></sub>

Select words in the message box and paste a web address: they become a Markdown link instead of being replaced. Undo takes it back.

<img src="images/features/paste-link.png" alt="The message box reading Follow [the rounding rules](https://tax.example.gov/vat/rounding) from the tax office">

</td>
</tr>
<tr>
<td width="50%" valign="top">

#### Your last chat, at once
<sub>Since v0.37 · <a href="GUIDE.md#sessions">In the guide</a></sub>

When VS Code opens, the chat you had open last is on screen straight away, from a copy on your computer, while the engine starts. Read it, type, send: the message waits under Queued and goes out once, when the engine is ready.

<img src="images/features/last-chat.png" alt="The last chat on screen with opencode is starting at the top, and a message under Queued that goes when opencode is ready">

</td>
<td width="50%" valign="top">

</td>
</tr>
</table>

<p align="right"><sub><a href="#contents">Back to the contents</a></sub></p>

<a name="message-box"></a>

## ⌨️ The message box

<table>
<tr>
<td width="50%" valign="top">

#### Any kind of file
<sub>Since v0.46 · <a href="GUIDE.md#attachments">In the guide</a></sub>

Word, Excel, PowerPoint, PDF, ZIP, logs: pick them from any folder of your computer, and every engine gets something it can read. A video or a program goes by its name, and its chip says so.

<img src="images/features/file-chips.png" alt="Four chips over the message box: spec.docx, prices.xlsx, demo.mp4 with name only in yellow, and service.log">

</td>
<td width="50%" valign="top">

#### See what you attached
<sub>Since v0.46 · <a href="GUIDE.md#attachments">In the guide</a></sub>

Click an attached file, before you send it or in the sent message: a sheet as a table, a document with its headings, a picture, a log. ×, `Esc` or a click elsewhere closes it.

<img src="images/features/file-preview.png" alt="prices.xlsx opened over the message box: its first sheet as a table with Item, Gross, Since, and the second sheet under it">

</td>
</tr>
<tr>
<td width="50%" valign="top">

#### Everything is one `/` away
<sub>Since v0.21 · <a href="GUIDE.md#slash-commands">In the guide</a></sub>

`/` opens one menu, with the three commands you use most on top, for context, session, model, MCP servers, usage, bookmarks, providers, Doctor and Feedback. Type to filter; it finds slash commands too, including the engine's own commands and skills.

<img src="images/features/slash-menu.png" alt="The / menu: You use these most, then the Context, Session and Model sections">

<img src="images/features/slash-commands.png" alt="Typing / lists commands such as /new, /sessions, /model, /mcp and /usage">

</td>
<td width="50%" valign="top">

#### Attach files, selections and images
<sub>Since v0.1 · <a href="GUIDE.md#attachments">In the guide</a></sub>

`@` searches the project’s files, `+` opens your computer’s file window, `Shift` + drop works too, the file you have open waits as a dashed chip, and images can be pasted.

<img src="images/features/attachments.png" alt="Attachment chips for a file, a selection and a pasted screenshot, and an @ mention">

<img src="images/features/current-file.png" alt="The current file offered as a dashed chip above the message box">

</td>
</tr>
<tr>
<td width="50%" valign="top">

#### Send later
<sub>Since v0.7 · <a href="GUIDE.md#send-later">In the guide</a></sub>

**Send later**, behind the sliders button in the message box, schedules the message: in 30 minutes, tomorrow at 9, a date you pick, or **when this reply is done**. Waiting messages are listed with a countdown and can be sent now, edited, moved or cancelled.

<img src="images/features/send-later.png" alt="The send later menu: In 30 minutes, In 1 hour, In 3 hours, Tomorrow at 9:00, Choose date and time">

<img src="images/features/scheduled.png" alt="Scheduled messages above the message box, one not sent with the reason">

</td>
<td width="50%" valign="top">

#### Type while it works
<sub>Since v0.16.1 · <a href="GUIDE.md#the-message-box">In the guide</a></sub>

A message sent while a reply is being written is never lost: Enter and Send always do something.

<img src="images/features/send-while-busy.png" alt="A follow-up typed in the message box while the agent is thinking">

</td>
</tr>
<tr>
<td width="50%" valign="top">

#### `!` runs a command
<sub>Since v0.25 · <a href="GUIDE.md#-commands">In the guide</a></sub>

`!npm test` runs in your project, not through the model. The card folds repeats and shows the errors; **Send to agent** hands the output over, shortened when it is long, with the full log saved.

<img src="images/features/shell.png" alt="Command cards for git status and a failing npm test, with Send to agent and the token count">

</td>
<td width="50%" valign="top">

#### Quote and side questions
<sub>Since v0.25 · <a href="GUIDE.md#quote-and-side-questions">In the guide</a></sub>

Select text in a reply for **Quote** (it goes in your next message) or **Side question**: answered from the conversation but not added to it.

<img src="images/features/selection.png" alt="Selected text in a reply with the Quote and Side question bar">

<img src="images/features/side-question.png" alt="The side question sheet, marked Not added to this session, with its answer">

</td>
</tr>
<tr>
<td width="50%" valign="top">

#### Quote one line of output
<sub>Since v0.25 · <a href="GUIDE.md#-commands">In the guide</a></sub>

Point at an error line in a command card and quote just that line.

<img src="images/features/quote.png" alt="A quoted line from npm test waiting above the message box">

</td>
<td width="50%" valign="top">

#### The computer stays awake
<sub>Since v0.25 · <a href="GUIDE.md#keep-the-computer-awake">In the guide</a></sub>

While agents work, OpenHub keeps the computer from sleeping (on mains power), and the header says **Awake**. Choose **Never**, **While agents run** or **While any reply runs**.

<img src="images/features/keep-awake.png" alt="The Keep computer awake menu: Never, While agents run, While any reply runs, Give up after, Also keep the screen on">

<img src="images/features/awake-chip.png" alt="The Awake chip in the chat's header">

</td>
</tr>
<tr>
<td width="50%" valign="top">

#### Say how far to go
<sub>Since v0.37 · <a href="GUIDE.md#say-how-far-to-go">In the guide</a></sub>

The sliders button in the message box sets depth, time and tests for your next message. It adds one short line, which you can read first; left on Normal it adds nothing.

<img src="images/features/run-options.png" alt="How far to go: Depth on Polished, Aim for 1 hour, Tests on Agent decides, and the line it adds to the message">

</td>
<td width="50%" valign="top">

#### One button for the next message
<sub><a href="GUIDE.md#the-message-box">In the guide</a></sub>

The agent, how far to go, approvals and Send later are behind one button next to the model's name. It has words only for what is not on its usual setting, and always says **Auto** when the agent does not ask.

<img src="images/features/next-message.png" alt="The list For the next message: Agent build, How far to go Normal, Approvals Ask first, and Send later, which asks for a message first">

</td>
</tr>
<tr>
<td width="50%" valign="top">

#### Spelling, as you type
<sub>Since v0.40 · <a href="GUIDE.md#the-message-box">In the guide</a></sub>

Misspelled words get a wavy line on every engine. Click one, or press `F7`, for a fix, **Add to my dictionary** or **Ignore in this message**. It knows the words of programming, leaves code, paths and other languages alone, and runs on your computer.

<img src="images/features/spelling.png" alt="can you add all the tickcts: the word is marked, and a small list offers tickets, Add to my dictionary and Ignore in this message">

</td>
<td width="50%" valign="top">

#### Your MCP switches stay
<sub>Since v0.40 · <a href="GUIDE.md#mcp-servers">In the guide</a></sub>

A server you switch on or off stays that way in this project after a restart of VS Code, on every engine. Your config files are not edited.

<img src="images/features/mcp-read-only.png" alt="The MCP servers sheet with a switch for each server">

</td>
</tr>
</table>

<p align="right"><sub><a href="#contents">Back to the contents</a></sub></p>

<a name="dictation"></a>

## 🎙️ Dictation

<table>
<tr>
<td width="50%" valign="top">

#### Talk instead of typing
<sub>Since v0.31 · <a href="GUIDE.md#dictation">In the guide</a></sub>

Click the mic next to Send, or press `Ctrl+Shift+Space` (hold it to talk). Words go in at the cursor, grey while they may still change; the aurora ribbon swells with your voice and the box's edge glows. Click the pill to keep the text, `Esc` to put the box back.

<img src="images/features/dictation-recording.png" alt="The message box while dictating: Please refactor, then the token check in grey, and a pill with a red dot, an orange-to-violet ribbon, 0:06 and Stop">

</td>
<td width="50%" valign="top">

#### Asked first, never installed by itself
<sub>Since v0.31 · <a href="GUIDE.md#the-openhub-voice-add-on">In the guide</a></sub>

Recording needs the small OpenHub Voice add-on, which runs on your own computer, also in WSL or SSH. OpenHub offers it and installs it only when you click **Install**.

<img src="images/features/dictation-addon.png" alt="A card over the message box: Dictation needs an add-on, OpenHub Voice, free, with Install and Marketplace">

</td>
</tr>
<tr>
<td width="50%" valign="top">

#### A free speech model on your computer
<sub>Since v0.31 · <a href="GUIDE.md#speech-models">In the guide</a></sub>

A one-time download of 475 MB for Nemotron, which knows English and about 80 other languages (or 134 MB for X-ASR, 30 MB for Moonshine): your voice never leaves the machine, and no key or account is needed. Or use your own OpenAI or Groq key. The model's licence is a link on the card.

<img src="images/features/dictation-model.png" alt="A card: Dictation needs a speech model, 475 MB, runs on this computer, with Download, Use my own key and Licence">

</td>
<td width="50%" valign="top">

#### Dictation settings
<sub>Since v0.31 · <a href="GUIDE.md#dictation-settings">In the guide</a></sub>

Where speech becomes text, three models (Nemotron · all languages, X-ASR · balanced, Moonshine · light) with Download and Remove, processor use, the language, what happens when you stop, the shortcut and a test recording.

<img src="images/features/dictation-settings.png" alt="The Dictation sheet: Nemotron all languages chosen and ready, X-ASR balanced to download, Moonshine light ready, and a line offering to remove the older Nemotron English model">

</td>
</tr>
<tr>
<td width="50%" valign="top">

#### Processor use: Eco, Balanced, Performance
<sub>Since v0.35 · <a href="GUIDE.md#dictation-settings">In the guide</a></sub>

How hard dictation may make your computer work. Eco and Balanced move to a lighter model when Nemotron keeps the processor busy, and remember it on this computer; the line underneath says what was measured, with **Measure again**.

<img src="images/features/dictation-processor-use.png" alt="Processor use: Eco, Balanced (recommended) and Performance, and a line saying Nemotron keeps up on this computer, with Measure again">

</td>
<td width="50%" valign="top">

#### Ready when you are
<sub>Since v0.37 · <a href="GUIDE.md#dictation">In the guide</a></sub>

Rest the pointer on the mic and the speech model gets ready; nothing records until you click. Click and it records at once, even while the model still loads, and what you say is kept. Needs OpenHub Voice 0.2.1.

<img src="images/features/dictation-getting-ready.png" alt="Getting ready, a small label over the microphone in the message box">

</td>
</tr>
</table>

<a name="workflow"></a>

## 💰 Spend, debugger, tests and goals

<table>
<tr>
<td width="50%" valign="top">

#### This month's spend
<sub>Since v0.28 · <a href="GUIDE.md#monthly-spend-and-a-budget">In the guide</a></sub>

`/usage` opens on **Month**: what is billed to your API keys against a budget, by provider, what your subscriptions covered, and where the month is heading. **Export CSV** too.

<img src="images/features/month-spend.png" alt="Usage, Month tab: $34.10 of a $50 budget, warnings at 70% and 85%, at this pace about $62 by 31 Dec, API keys billed by provider and subscriptions not billed per use">

</td>
<td width="50%" valign="top">

#### A budget that warns
<sub>Since v0.28 · <a href="GUIDE.md#monthly-spend-and-a-budget">In the guide</a></sub>

Set an amount and warning levels; a card warns once per level a month, and past 100% the chat asks before each send. An estimate, kept on this computer.

<img src="images/features/budget-warning.png" alt="86% of this month&#x27;s $50 budget used, with Change budget and Usage, and the Monthly budget popup: budget, warn at 70 and 85, count subscription value, ask at 100%">

</td>
</tr>
<tr>
<td width="50%" valign="top">

#### The debugger as context
<sub>Since v0.28 · <a href="GUIDE.md#the-debugger-as-context">In the guide</a></sub>

While the debugger is paused, `+` adds one chip with where and why it stopped, the call stack, the local variables and the exception.

<img src="images/features/debug-chip.png" alt="A chip over the message box: Paused · refund.ts:42 · TypeError · 6 variables">

</td>
<td width="50%" valign="top">

#### Failing tests
<sub>Since v0.28 · <a href="GUIDE.md#failing-tests">In the guide</a></sub>

After a test command fails in the terminal, a card offers **Fix**; the Testing view has **Fix with OpenHub** on each test too. The message waits for you to press Enter.

<img src="images/features/tests-card.png" alt="2 tests failed in the terminal, with Fix">

</td>
</tr>
<tr>
<td width="50%" valign="top">

#### Goal mode
<sub>Since v0.28 · <a href="GUIDE.md#goal-mode">In the guide</a></sub>

`/goal Make the refund tests pass` works in rounds: after each reply OpenHub runs the check and sends the failure back, until it passes or a limit is reached. Not on Copilot or Direct BYOK, which can't edit files.

<img src="images/features/goal-running.png" alt="Goal round 3 of 5 until npm test passes, 4m 13s and $0.38: round 1 7 failing, round 2 2 failing, round 3 fixing, with Stop goal and Steer">

<img src="images/features/goal-copilot.png" alt="/goal greyed out with Copilot / VS Code models: they can&#x27;t edit files or run commands">

</td>
<td></td>
</tr>
</table>

<p align="right"><sub><a href="#contents">Back to the contents</a></sub></p>

<a name="usage"></a>

## 📊 Usage, MCP, skills and help

<table>
<tr>
<td width="50%" valign="top">

#### Tokens and cost, without the noise
<sub>Since v0.1 · <a href="GUIDE.md#token-usage">In the guide</a></sub>

**Usage and cost** shows this month, this session and all time: each provider and model, and tokens per day. Per reply on request.

<img src="images/features/usage.png" alt="The usage panel on All time: totals, by provider and model, tokens per day and recent sessions">

<img src="images/features/usage-reply.png" alt="This session: the context now, all replies, OpenHub's own requests, and the per-reply table open">

</td>
<td width="50%" valign="top">

#### The context ring and Retry
<sub>Since v0.2 · <a href="GUIDE.md#token-usage">In the guide</a></sub>

A ring in the message box fills as the context window does. A failed or stopped reply gets **Retry** and **Report a problem**.

<img src="images/features/context-ring.png" alt="The context ring next to the model button">

<img src="images/features/retry.png" alt="Retry and Report a problem under a failed reply">

</td>
</tr>
<tr>
<td width="50%" valign="top">

#### MCP servers
<sub>Since v0.1 · <a href="GUIDE.md#mcp-servers">In the guide</a></sub>

Every MCP server with its status, its tool count and a toggle each. Since v0.49 you sign in to one from here, with every engine, and a server that does not work says why and what helps.

<img src="images/features/mcp-sign-in.png" alt="MCP servers: playwright connected, linear with Sign in, serena with Fix, headroom with Try again">

</td>
<td width="50%" valign="top">

#### Feedback and help
<sub>Since v0.5 · <a href="GUIDE.md#feedback">In the guide</a></sub>

`/feedback` opens a pre-filled GitHub issue in your browser; nothing is sent until you submit it. `/help` and `/doctor` show a card that is never sent to the model.

<img src="images/features/feedback.png" alt="The Send feedback form: Bug, Idea or Other, a title, details and the diagnostics to include">

<img src="images/features/help.png" alt="The /help card with a close button">

</td>
</tr>
<tr>
<td width="50%" valign="top">

#### Skills and MCP servers, set up once
<sub>Since v0.34 · <a href="GUIDE.md#skills-and-mcp-servers-agent-setup">In the guide</a></sub>

An optional sheet installs skills and MCP servers for every engine at once, from a short catalog the maintainers read and pinned to a commit. The essentials are ticked for everyone, packs and roles add more, and Browse all lists every entry (218 now) once by category, with a collection filter, search, and a meter for what the selection adds to every session. Missing something? Request it as a GitHub issue. Since v0.36 the sheet has the tabs Start here, Browse all and Installed. Since v0.37 it has a Superpowers pack, and OpenHub's own secret check before a push as the first of the essentials. Since v0.58 it recommends `pr-showcase`, a skill for pull requests with before and after pictures, in the new section **Rohit Chandra's Skills**.

<img src="images/features/agent-setup.png" alt="Set up your agents: the tabs Start here, Browse all 218 and Installed, a search box, and the Essentials card ticked, with the built-in secret check before push first and each skill's category at the right">

</td>
<td width="50%" valign="top">

#### What each engine sees, and what OpenHub installed
<sub>Since v0.34 · <a href="GUIDE.md#skills-and-mcp-servers-agent-setup">In the guide</a></sub>

Each skill is checked against its pinned checksum, scanned, and installed once in `~/.agents/skills` (linked for Claude Code). The result says what each engine now sees and what still needs you. The **Installed** tab lists what OpenHub installed by cost, reviewed updates, and the skills it found but never touches.

<img src="images/features/agent-setup-result.png" alt="Your agents are set up: 6 skills and 1 MCP server installed, a line per engine, and Serena under Needs you with Run in terminal">

<img src="images/features/agent-setup-manage.png" alt="The Installed tab: about 5.3k tokens before your first message with the meter on Heavy, then what OpenHub installed sorted by cost with Update, Show and Remove, and two skills that say they do the same job">

</td>
</tr>
<tr>
<td width="50%" valign="top">

#### What is slowing my replies
<sub>Since v0.37 · <a href="GUIDE.md#what-is-slowing-my-replies">In the guide</a></sub>

See how much each MCP server, instruction file and your skills add before your first message, and turn off what this project does not need. Your own config files are not edited.

<img src="images/features/prompt-size.png" alt="What is slowing my replies: about 98k tokens before the first message, jira switched off, github, linear and 14 skills on, AGENTS.md as a link, and Use for this project">

</td>
<td width="50%" valign="top">

#### Tokens that match
<sub>Since v0.37 · <a href="GUIDE.md#token-usage">In the guide</a></sub>

Usage › Session leads with the figure the engine's own app shows: the context in opencode, the session's cost in Claude Code, token usage in Codex. OpenHub's own requests, such as session names, have a line of their own.

<img src="images/features/token-board.png" alt="Usage, Session: Session cost $0.85, counted like /cost in Claude Code, all replies, and OpenHub's own requests: 1 name, 2 side questions">

</td>
</tr>
<tr>
<td width="50%" valign="top">

#### Backup model
<sub>Since v0.37 · <a href="GUIDE.md#backup-model">In the guide</a></sub>

Pick a second model. When your plan runs out or the provider is down, a card offers to carry on there with a condensed copy of the chat, or to wait for the reset. It always asks, and says how the backup is billed.

<img src="images/features/backup-model.png" alt="Claude plan limit reached, resets 11:59 PM, with Use GPT-6, included in your ChatGPT plan, and Wait">

</td>
<td width="50%" valign="top">

</td>
</tr>
</table>

<p align="right"><sub><a href="#contents">Back to the contents</a></sub></p>

<a name="look"></a>

## 🎨 Look and feel

<table>
<tr>
<td width="50%" valign="top">

#### The provider's colour
<sub>Since v0.10 · <a href="GUIDE.md#steps-of-a-reply">In the guide</a></sub>

The accent follows the model's maker: orange for Claude, green for OpenAI, yellow for opencode, pink for Grok. Nothing is left colourless; toolbar icons stay neutral.

<img src="images/features/accent-claude.png" alt="The chat in Claude's orange accent">

<img src="images/features/accent-openai.png" alt="The chat in OpenAI's green accent">

</td>
<td width="50%" valign="top">

#### Agent Smith
<sub>Since v0.19 · <a href="GUIDE.md#agent-smith-the-companion">In the guide</a></sub>

The companion thinks while the model thinks, puts on his shades and types at a laptop while tools run, and celebrates when things work. Pick him up and he floats back down. Prefer quiet? `/avatar dots` or `/avatar off`.

<img src="images/features/moods.png" alt="Agent Smith's moods: idle, listening, thinking, speaking, waiting, working, happy, excited, sad and sleepy">

<img src="images/features/carried.png" alt="Agent Smith being carried over a reply">

</td>
</tr>
<tr>
<td width="50%" valign="top">

#### Helpers and paper planes
<sub>Since v0.55 · <a href="GUIDE.md#helpers-and-paper-planes">In the guide</a></sub>

Each running sub-agent is a small helper beside Agent Smith, in the colour it has in the agents' picture. When he writes to one, he folds a paper plane and throws it over; when several report, a page goes from hand to hand. Messages show with Claude Code, Codex and opencode; Copilot and Direct BYOK have no sub-agents.

<img src="images/features/avatar-helpers.png" alt="Three small helpers type beside Agent Smith on the message box, and he throws one of them a paper plane">

</td>
<td width="50%" valign="top">

#### 61 animations with things of their own
<sub>Since v0.55 · <a href="GUIDE.md#his-moves">In the guide</a></sub>

Small screens for a step that takes long, a rubber duck for a long thought, a net for a bug that is fixed, a rocket for a release, an alarm clock when the plan's limit is reached, a book or a butterfly in a quiet chat, and eight ways to turn up. One at a time, never while you type, and nothing is drawn while nothing moves.

<img src="images/features/avatar-acts.png" alt="Agent Smith's animations with things of their own, each at its key moment">

</td>
</tr>
<tr>
<td width="50%" valign="top">

#### The juice bar
<sub>Since v0.56 · <a href="GUIDE.md#the-juice-bar">In the guide</a></sub>

Your plan's limit is reached: Agent Smith waits with two helpers and a drink, and a board says how long it still takes. They raise their glasses when you can go on. For every engine that says when the limit starts over.

<img src="images/features/juice-bar.png" alt="Agent Smith and two helpers at a bar on the message box, and a board that says 1h 12m">

</td>
<td width="50%" valign="top">

#### Outfits, one for each project
<sub>Since v0.56 · <a href="GUIDE.md#outfits">In the guide</a></sub>

Eight outfits for Agent Smith. Give each project its own, and you see which window you are typing in.

<img src="images/features/avatar-outfits.png" alt="Agent Smith as a wizard, a chef, a builder, a pirate, an astronaut, a cowboy, a king and a graduate">

<img src="images/features/outfit-menu.png" alt="The Outfit page of the / menu with the switch One for each project">

</td>
</tr>
<tr>
<td width="50%" valign="top">

#### Agent Smith's moves
<sub>Since v0.33 · <a href="GUIDE.md#his-moves">In the guide</a></sub>

Short moves for the moments worth noticing: a power-up when a big job starts, an aura on the floor when many agents run, a victory shuffle when tests pass and a pratfall when they fail, a commit graph, a packet thrown for a push or a pull request, a shield when the command guard stops something, a key pocketed when a secret is saved, a deep breath when the conversation is compacted, a colour sweep when you switch models, a rewind spin, a sweat drop at a budget warning, and a dance when you double-click him. While you dictate he sings into a mic that glows with your voice. **Agent Smith moves** in the `/` menu cycles **All**, **Subtle** (no dances, aura or helpers) and **Off**.

<img src="images/features/avatar-moves.png" alt="Agent Smith's first sixteen moves, each caught at its key moment">

<img src="images/features/avatar-moves-menu.png" alt="The Personalize page of the / menu: Agent Smith's moves with a NEW tag and the value All, his remarks and his style">

</td>
<td width="50%" valign="top">

#### Or just dots
<sub>Since v0.2 · <a href="GUIDE.md#agent-smith-the-companion">In the guide</a></sub>

The same moods as a row of dots, for a quieter chat.

<img src="images/features/moods-dots.png" alt="The dots companion in each mood">

</td>
</tr>
<tr>
<td width="50%" valign="top">

#### A start screen with weather
<sub>Since v0.45 · <a href="GUIDE.md#living-start-screen">In the guide</a></sub>

Snow that gathers on the message box, wind, rain, a thunderstorm, northern lights, or a clear sky with the sun by your computer’s clock and the moon in its real phase. It is gone as soon as you send a message.

<img src="images/features/start-snow.png" alt="Snow falling on the start screen and lying on the message box, with Agent Smith standing in it">

</td>
<td width="50%" valign="top">

#### Agent Smith in winter
<sub>Since v0.40 · <a href="GUIDE.md#winter-look">In the guide</a></sub>

In winter, and whenever it snows on the start screen, he wears a hat, a scarf and mittens, and has winter moves: a snowball, a present, a snowman, a cocoa and a dance with a candy cane.

<img src="images/features/winter-smith.png" alt="Agent Smith in his winter clothes, warming up with a cup of cocoa">

</td>
</tr>
<tr>
<td width="50%" valign="top">

#### Northern lights
<sub>Since v0.45 · <a href="GUIDE.md#living-start-screen">In the guide</a></sub>

For every engine, for one, or with Random on two nights a week, with stars and a shooting star now and then.

<img src="images/features/start-aurora.png" alt="Green and violet northern lights over the start screen">

</td>
<td width="50%" valign="top">

#### Agent Smith’s remarks
<sub>Since v0.45 · <a href="GUIDE.md#living-start-screen">In the guide</a></sub>

A dry or a kind line now and then, at most six a day. They come with the extension; no model writes them. Meme lines are a pack of their own, off until you switch it on.

<img src="images/features/start-remark.png" alt="Agent Smith on the start screen with a speech bubble">

</td>
</tr>
<tr>
<td width="50%" valign="top">

#### Agent Smith plays in the snow
<sub>Since v0.51 · <a href="GUIDE.md#living-start-screen">In the guide</a></sub>

A snowman from the snow he stands in, a snow angel, or a snowball. All of it falls with the snow when you break it or send a message.

<img src="images/features/start-snowman.png" alt="Agent Smith beside the snowman he built from the snow on the message box">

</td>
<td width="50%" valign="top">

#### Agent Smith has moods
<sub>Since v0.51 · <a href="GUIDE.md#living-start-screen">In the guide</a></sub>

He hums when things go well, and three failures in a row put a small cloud over his head, once. Pat him too much and he turns his back.

<img src="images/features/smith-cloud.png" alt="Agent Smith in the chat with a small rain cloud over his own head after three failed commands">

</td>
</tr>
<tr>
<td width="50%" valign="top">

#### A windy start screen
<sub>Since v0.53 · <a href="GUIDE.md#living-start-screen">In the guide</a></sub>

Leaves, clouds and lines of air go with one wind that gusts and turns. Agent Smith’s scarf streams in it and hangs down in a lull.

<img src="images/features/start-windy.png" alt="A windy start screen: clouds, leaves and curling lines of air, and Agent Smith with his scarf streaming to the side">

</td>
<td width="50%" valign="top">

#### A weather for each engine
<sub>Since v0.53 · <a href="GUIDE.md#the-weather-for-each-engine">In the guide</a></sub>

Snow with one engine, northern lights with another, or another weather each day. Everything about Agent Smith and the start screen is under **Personalize** in the `/` menu.

<img src="images/features/engine-weather.png" alt="The Weather page of the / menu: snow for all engines, northern lights for Codex">

</td>
</tr>
<tr>
<td width="50%" valign="top">

#### Light themes and narrow side bars
<sub>Since v0.1 · <a href="GUIDE.md#where-the-chat-lives">In the guide</a></sub>

The chat follows your VS Code theme and reflows down to a narrow side bar.

<img src="images/features/light-theme.png" alt="The chat in a light theme in a narrow side bar">

</td>
<td width="50%" valign="top">

#### Left, right or an editor tab
<sub>Since v0.2 · <a href="GUIDE.md#where-the-chat-lives">In the guide</a></sub>

Put the chat in the side bar on either side, or open it as a full editor tab you can split or move to its own window. `/move` and `/zoom` do it from the keyboard.

<img src="images/features/editor-tab.png" alt="The chat as a wide editor tab">

</td>
</tr>
<tr>
<td width="50%" valign="top">

#### Happy New Year
<sub>Since v0.61 · <a href="GUIDE.md#living-start-screen">In the guide</a></sub>

Once, up to January 8, 2027: fireworks over the greeting, and a wish from Agent Smith.

<img src="images/features/new-year.png" alt="Fireworks above the words Happy New Year on the start screen, and Agent Smith saying: Happy 2027! Let’s build something good.">

</td>
<td width="50%" valign="top">

#### It knows your name
<sub>Since v0.61.1 · <a href="GUIDE.md#your-name">In the guide</a></sub>

The start screen asks once what to call you. Without an answer it goes by your Claude account, then git, or greets you without a name. It stays on your computer.

<img src="images/features/your-name.png" alt="The start screen with Happy New Year, Rohit! and the question What should OpenHub call you?">

</td>
</tr>
</table>

<p align="right"><sub><a href="#contents">Back to the contents</a></sub></p>

---

Something missing or out of date? `/feedback` in the chat, or [open an issue](https://github.com/rohit-chandra/openhub/issues).
