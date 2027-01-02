<p align="center">
  <a href="https://marketplace.visualstudio.com/items?itemName=rohit-chandra.openhub">
    <img src="docs/images/readme/hero.png" alt="OpenHub: one chat for every coding agent. Five Agent Smiths, one in the colour of each engine (opencode, Claude Code, Codex, Copilot and your own keys), stand on one message box" width="100%">
  </a>
</p>

<p align="center">
  <b>A free, open-source chat for VS Code that works with the AI coding agents and plans you already have,<br>and learns how you work as you use it.</b>
</p>

<p align="center">
  <a href="https://marketplace.visualstudio.com/items?itemName=rohit-chandra.openhub"><img src="docs/images/readme/marketplace.png" alt="Install OpenHub, free, from the VS Code Marketplace" width="400"></a>
  &nbsp;
  <a href="https://github.com/rohit-chandra/openhub/releases/latest/download/openhub.vsix"><img src="docs/images/readme/install.png" alt="Download OpenHub: the latest .vsix for Windows, macOS, Linux and WSL" width="400"></a>
</p>

<p align="center">
  <a href="https://github.com/rohit-chandra/openhub/releases/latest"><img src="https://img.shields.io/github/v/release/rohit-chandra/openhub?label=latest&color=d97757" alt="Latest release"></a>
  <a href="https://github.com/rohit-chandra/openhub/releases"><img src="https://img.shields.io/endpoint?url=https%3A%2F%2Fraw.githubusercontent.com%2Frohit-chandra%2Fopenhub%2Fbadges%2Fdownloads.json" alt="Downloads"></a>
  <a href="https://github.com/rohit-chandra/openhub/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/rohit-chandra/openhub/ci.yml?branch=main&label=CI" alt="CI status"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/licence-MIT-10a37f" alt="MIT licence"></a>
  <a href="#privacy"><img src="https://img.shields.io/badge/telemetry-none-22d3ee" alt="No telemetry"></a>
</p>

<p align="center">
  <a href="#what-you-can-do">What you can do</a> &nbsp;·&nbsp; <a href="#a-chat-that-improves-itself">How it learns</a> &nbsp;·&nbsp; <a href="#achievements">Achievements</a> &nbsp;·&nbsp; <a href="#engines-and-plans">Engines and plans</a> &nbsp;·&nbsp; <a href="#privacy">Privacy</a> &nbsp;·&nbsp; <a href="docs/GUIDE.md">Guide</a> &nbsp;·&nbsp; <a href="docs/FEATURES.md">All features, with pictures</a>
</p>

<br>

<p align="center">
  <img src="docs/images/readme/gifs/hero.gif" alt="Asking OpenHub to retry failed uploads: it reads a file, edits it and runs the tests, one line each, then writes the answer and shows Changed 2 files with Keep all and Review, while Agent Smith works at his laptop on the message box" width="720">
</p>

## What you can do

<table>
<tr>
<td width="50%" valign="top">

### Use any engine in one chat
Click the model's name to change engine or model. The chat takes the colour of the model's maker, and commands and shortcuts stay the same.

<img src="docs/images/readme/gifs/engines.gif" alt="Switching from Claude Code to Codex in the model popup: the accent colour and Agent Smith change from orange to green, then GPT-6.2 Sol is picked">

</td>
<td width="50%" valign="top">

### Get a second opinion
A fresh agent checks the changes and lists what it would fix. You see about how many tokens that takes first. Tick what you agree with; the reviewer changes nothing.

<img src="docs/images/readme/gifs/second-opinion.gif" alt="Second opinion under a reply: a fresh agent finds two things to look at, one is unticked, and Fix the ticked ones sends the other to the chat">

</td>
</tr>
<tr>
<td valign="top">

### Ask for something you can see
"Show me how a planetary gear works in 3D" runs right in the reply. Turn it, pause it, or save it as a file. Diagrams work too, and charts you can point at, zoom and save.

<img src="docs/images/readme/gifs/visual.gif" alt="A 3D planetary gear running inside a reply: the pointer turns it, then pauses it and runs it again">

</td>
<td valign="top">

### Go back to any message
Fork the session, rewind the code, or both, from any message you sent. All four actions work with opencode and Claude Code; [other engines do less](docs/GUIDE.md#fork-and-rewind).

<img src="docs/images/readme/gifs/fork.gif" alt="The menu on a message with Fork session from here, Rewind code to here, Fork session and rewind code, and Rewind session to here. Fork opens a new session with the message back in the box, ready to change">

</td>
</tr>
<tr>
<td valign="top">

### See what is slowing your replies
MCP servers, skills and instruction files are sent before your first word. See how much each one adds, and switch servers and skills off for this project only.

<img src="docs/images/readme/gifs/slow-replies.gif" alt="What is slowing my replies: switching off two MCP servers takes the tokens before the first message from about 88k to about 9k">

</td>
<td valign="top">

### Talk instead of typing
Click the mic and your words appear as you speak. Speech becomes text on your computer with a free model, or with your own OpenAI or Groq key. Needs the small OpenHub Voice add-on, which OpenHub offers the first time.

<img src="docs/images/readme/gifs/dictation.gif" alt="Dictation: words appear in the message box as they are spoken, grey until they are final, next to a moving orange-to-violet ribbon and a timer">

</td>
</tr>
<tr>
<td valign="top">

### Watch a design being drawn
Ask for a mock-up, or use `/design`. The model draws it on a canvas while you watch, on any engine. Click a part to change it, and **Build this** hands your pick to the agent.

<img src="docs/images/features/design-canvas.png" alt="Three designs of a booking screen side by side on the design canvas, each with Change and Build this">

</td>
<td valign="top">

### See your agents at work
When a reply uses several agents, you see who started whom. Each has a name that hints at its job. Click one for its instructions, its steps and its report.

<img src="docs/images/features/agent-large.png" alt="Six agents as a diagram in an editor tab: Agent Smith on top, the agents he started under him, and the details of one beside them">

</td>
</tr>
</table>

## A chat that improves itself

**Correct it once. Every agent knows. The mistake stops coming back.** Most agents start every chat from zero. In OpenHub, what goes wrong today becomes a rule, a check or a skill tomorrow, and the next round starts from there. You stay in charge of it.

<p align="center">
  <img src="docs/images/readme/loop.png" alt="A ring of five steps round Agent Smith. 1, Notice: you correct an agent, undo its work, or say no to a command. 2, Suggest: one line offers a rule or a skill; you say yes, change it, or say no. 3, Use: every engine gets it, and each message only what fits it. 4, Check: what agents run and write is compared with your rules. 5, Tighten: a rule that proved right three times can stop the mistake before it happens. Then it starts again" width="100%">
</p>

One rule on its way through two engines:

<p align="center">
  <img src="docs/images/readme/gifs/learns.gif" alt="One rule in four steps. 1: you tell Claude Code to use pnpm, never npm, and press Save. 2: Codex, in a new chat, already knows it. 3: an agent runs npm all the same, OpenHub says so and has it set right, then asks whether to stop such commands. 4: npm install is stopped, and the agent uses pnpm by itself" width="720">
</p>

**What it does not do:** it does not train a model and does not rewrite its own code. It improves what surrounds the model: memory, rules, checks and skills. Nothing counts without your yes. There is no OpenHub server: your rules go only to the engine you are chatting with, and now and then its low-cost model gets one small question.

<details>
<summary><b>What keeps it trustworthy</b></summary>

<br>

| | |
|---|---|
| **You are the judge** | An agent can suggest, never approve. What it read in a web page or a file does not become a memory unless you say so |
| **One memory, six engines** | Taught in Claude Code, known in Codex, Grok, opencode, Copilot and your own API key |
| **Small, however much it knows** | At most about 1,000 tokens in one chat. Choosing among 1,000 memories takes about 10 ms on your computer, without a model |
| **Rules, not hopes** | A rule about a command is checked in front of the engine, and one about code in every new line, not only written into a prompt |
| **Hard to lose, easy to erase** | Two copies with checksums and daily backups. Restore what you removed, or erase it from every copy |

</details>

<a id="research-behind-it"></a>
<details>
<summary><b>The research behind it</b></summary>

<br>

The learning loop takes its ideas from work on recursive self-improvement and agent memory. What each one changed here:

| Source | What OpenHub took from it |
|---|---|
| [When AI builds itself](https://www.anthropic.com/institute/recursive-self-improvement), Anthropic | People choose the goals and judge the results. So every change needs your yes |
| [TellOnce: Correcting Coding Agents Once, Improving Their Future Actions](https://arxiv.org/abs/2606.13174) | In its test, agents kept 55% of preferences written into the prompt, and 70% when they were turned into checks. So a rule about commands or code is checked |
| [Agentic Context Engineering (ACE)](https://arxiv.org/abs/2510.04618) | A memory rewritten as a whole can collapse. So entries are separate and change one at a time |
| [From Untrusted Input to Trusted Memory](https://arxiv.org/abs/2606.04329) | One poisoned entry steers later sessions. So only you can put something in |
| [SkillsBench](https://arxiv.org/abs/2602.12670) | Small, curated skills help most. So you read and edit a skill before it is saved |
| [Self evolving AI in practice](https://developers.googleblog.com/self-evolving-ai-in-practice-six-emerging-enterprise-patterns/), Google | Improve the harness around the model, not only the model |
| [CS329A: Self-Improving AI Agents](https://www.youtube.com/playlist?list=PLangBM27OtEA), Stanford | Checking is the hard part. So doing, checking and approving are kept apart |
| Talks: [recursive self-improvement](https://www.youtube.com/watch?v=Tx5XOjJhdQ8), [a self-improvement method with Claude](https://www.youtube.com/watch?v=UUg5oij7ptw), [Lydia Hallie on Claude Code](https://www.youtube.com/watch?v=vlfCjWuv4es) | What must never happen belongs in a hook, not in a prompt |
| [awesome-rsi](https://github.com/Picrew/awesome-rsi) | The reading list that led to several of these |

These are the authors' own results, not measurements of OpenHub.

</details>

**Does it work?** OpenHub [measures it](docs/BENCHMARK.md) with real models: you correct the agent once, and a new chat gets another task that needs the rule. With `qwen2.5-coder:14b`, 75% of those chats kept the rule, against 3% without memory and 97% when the rule was typed again. With the smaller 7B model it was 61%, against 8% and 83%. Of 72 one-off remarks 2 were offered as a rule. These are 12 short tasks written by the project, with rules mostly stated in plain words, so your own numbers will differ. More [in the guide](docs/GUIDE.md#memory).

## Achievements

More than 80 releases since 18 November 2026. Today each one has to pass its tests on Windows, macOS and Linux first.

### Faster, measured before and after

<p align="center">
  <img src="docs/images/readme/speed.png" alt="Before and after. Follow-up message to Claude Code: 1.7 s, now 15 ms. First words from Codex: 3.0 s, now 0.2 s. Your last chat on screen: 4.6 s, now 0.1 s. Opening a chat of 2,000 messages: 1.6 s, now 0.12 s. First snapshot for Undo on Windows: 9 s, now 1 s. Drawing a long streamed reply: 7.8 s, now 1.2 s" width="100%">
</p>

These are the parts OpenHub is responsible for. How long the model thinks is up to the model.

<details>
<summary><b>All numbers, and how they were measured</b></summary>

<br>

| What | Before | After | Since | How |
|---|---|---|---|---|
| Follow-up message to Claude Code, until its first text | 1.7 s | 15 ms | v0.21 | Two MCP servers that take 1.5 s to start |
| First message to Claude Code, sent a few seconds after you begin to type | 1.7 s | 40 ms | v0.21 | The same |
| First words from Codex | 2,983 ms | 206 ms | v0.37 | A reply that takes 2 s to write |
| Last chat on screen after VS Code starts, with opencode | 4.6 to 10.5 s | under 0.1 s | v0.37 | From a copy on your computer |
| Opening a chat of 2,000 messages | 1.6 to 2.0 s | about 0.12 s | v0.37 | |
| First message in a project of 21,741 files, until the model gets it | about 1.5 s | 0.23 to 0.43 s | v0.37 | |
| A message while an MCP server hangs (Direct BYOK) | 19.8 s | 1.9 s | v0.37 | |
| Naming a Codex session | about 41 KB sent | about 4 KB | v0.37 | |
| First snapshot for Undo on Windows | 9 s | about 1 s | v0.48 | A project of 1,000 files |
| Drawing a streamed reply of 977 pieces | about 7.8 s | about 1.2 s | v0.2 | The chat in headless Chrome |

Replies came from a test model that answers at once, so the numbers show what OpenHub adds and not what a provider needs. All but the Windows row were measured on Linux; your computer will differ. The log (**OpenHub: Show Logs**) and `/doctor` say how soon your own replies start.

</details>

### Major features shipped

| Area | What shipped |
|---|---|
| **Six engines, one chat** | opencode, Claude Code, Codex, Copilot and your own keys since the first release (v0.1); OpenCode 2 (v0.8); Grok (v0.62) |
| **Agents you can follow** | The map of sub-agents (v0.9), their transcripts (v0.14), a design canvas (v0.42) |
| **Nothing gets lost** | Fork and rewind (v0.15), one history with the terminal (v0.17), a review file by file (v0.26), worktrees and compared models (v0.27) |
| **Safe by default** | Secrets kept from models (v0.28), only your name on commits (v0.32), a secret check before a push (v0.36) |
| **More than text** | Dictation on your computer (v0.31), live visuals (v0.37), any file attached (v0.47), tables and SVG (v0.52) |
| **It improves itself** | Correct it once (v0.44), skills of what you repeat (v0.48), a memory for every engine (v0.50), rules held against code (v0.54), learning from what you do (v0.57) |

## Install

```bash
code --install-extension rohit-chandra.openhub
```

Or in VS Code: open Extensions (`Ctrl+Shift+X`, `Cmd+Shift+X` on macOS), search for **OpenHub** and click **Install**.

1. **Open the chat.** Press `Ctrl+Alt+O` (`Cmd+Alt+O` on macOS), or click Agent Smith in the activity bar.
2. **Pick an engine.** Click the model's name in the message box, then the engine at the top of the popup, and [sign in](#engines-and-plans) with the plan you have.
3. **Say what you want.** "Why does this test fail?" is a good first message.

Works on Windows, macOS and Linux, and in WSL, SSH and dev-container windows. Needs VS Code 1.98 or newer.

<details>
<summary><b>Cursor, VSCodium, Devin Desktop, Antigravity IDE: install the .vsix</b></summary>

<br>

These editors search Open VSX, where OpenHub is not listed yet.

1. Download **[openhub.vsix](https://github.com/rohit-chandra/openhub/releases/latest/download/openhub.vsix)**. The link always fetches the newest version, and the same file works on every system.
2. In the Extensions view click **⋯** → **Install from VSIX…** and choose the file. Or use a terminal in the folder it is in:

   ```bash
   cursor --install-extension openhub.vsix        # or: codium, antigravity
   ```

3. Press `Ctrl+Alt+O` (`Cmd+Alt+O` on macOS).

These editors do not update it by themselves: install the new file when there is a [new release](https://github.com/rohit-chandra/openhub/releases/latest). The Copilot engine shows only models that another installed extension provides, so outside VS Code it may have none; the other four engines work the same. Antigravity 2.0, the agent app, is not a VS Code editor and can't run extensions: use Antigravity IDE.

</details>

<details>
<summary><b>Coming from OpenCode Hub, the old name?</b></summary>

<br>

OpenHub was called *OpenCode Hub* until v0.19.0, and its extension ID changed to `rohit-chandra.openhub` in v0.20.0. Install OpenHub from the Marketplace, then uninstall the old one (OpenHub offers **Uninstall old version**). Sessions, sign-ins and settings carry over; API keys have to be entered once more. Details in the [v0.20.0 notes](CHANGELOG.md#v0200---2026-12-13).

</details>

## Engines and plans

You need one engine. Use the plan you already pay for; an API key is always the last option.

| Engine | Works with | Install | Sign in |
|---|---|---|---|
| **opencode** (default) | An OpenCode account, ChatGPT Plus or Pro, GitHub Copilot, or API keys | `npm i -g @opencode/cli` (OpenCode 2) or `npm i -g opencode-ai` (OpenCode 1) | Nothing to do after `opencode auth login`. Otherwise `/providers` → **Sign in with a subscription** |
| **Claude Code** | Claude Pro or Max, or an API key | `npm i -g @anthropic-ai/claude-code` | **Sign in** on the card (`claude auth login --claudeai`) |
| **Codex** | ChatGPT Plus, Pro or Team, or an API key | `npm i -g @openai/codex` | **Sign in** on the card (`codex login`) |
| **Grok** (new) | SuperGrok or X Premium+, or an xAI API key | `npm i -g @xai-official/grok` | **Sign in** on the card (`grok login`) |
| **GitHub Copilot** | Your Copilot plan | The Copilot Chat extension | **Allow** on the first message |
| **Direct BYOK** | OpenAI, Anthropic, OpenRouter, Gemini, Hugging Face and more with your own key; Ollama and LM Studio with none | Nothing | `/providers`, then paste a key |

`/doctor` in the chat shows which engines are installed and ready. Copilot and Direct BYOK answer questions and use MCP tools, but do not edit files or run commands by themselves. Step by step: [Connect an engine](docs/GUIDE.md#step-4-connect-an-engine).

## Also in the box

<table>
<tr>
<td width="50%" valign="top">

### Keep or undo each file
A turn that changed files ends with a list of them. Keep, review or undo each one.

<img src="docs/images/features/changes-card.png" alt="Changed 16 files +415 −15, 13 to review: the files with their added and removed lines, three of them kept, a tick and an undo arrow on each, and Keep all, Review and Undo all">

</td>
<td width="50%" valign="top">

### One history
Every engine and project in one list, with the chats you started in a terminal, and a tab for those that need you.

<img src="docs/images/features/history-tabs.png" alt="History on the Needs you tab: a starred session waiting for approval and two that asked a question, with star, hold and done on the hovered row">

</td>
</tr>
<tr>
<td width="50%" valign="top">

### Secrets are caught
A key you paste, a password in a screenshot or in a file the agent reads: kept from the model.

<img src="docs/images/features/secret-card.png" alt="One line over the message box: Password in message, Mask and send, and behind the arrow Save it for the agent, Not a secret and Send anyway. The password is marked in the message box">

</td>
<td width="50%" valign="top">

### Send later
In 30 minutes, tomorrow at 9, or when this reply is done.

<img src="docs/images/features/send-later.png" alt="The send later menu: In 30 minutes, In 1 hour, In 3 hours, Tomorrow at 9:00, Choose date and time">

</td>
</tr>
<tr>
<td width="50%" valign="top">

### Compare two models
Send one message to two models and keep the better answer.

<img src="docs/images/features/compare-card.png" alt="Compared 2 models: Sonnet 5.5 and GPT-5.6 Terra, each with time, cost and the start of its answer, a Both and Differ line, and Keep buttons">

</td>
<td width="50%" valign="top">

### Skills for every engine
Pick from 218 checked and pinned skills and MCP servers, and install them once.

<img src="docs/images/readme/agent-setup.png" alt="Set up your agents: the tabs Start here, Browse all and Installed, a search box, and the Essentials card ticked, with the built-in secret check before push first">

</td>
</tr>
<tr>
<td width="50%" valign="top">

### Every step in plain words
One quiet line for each read, edit and command. Click it for the full output.

<img src="docs/images/readme/steps.png" alt="A reply's steps: folded lines such as Wrote 3 files and Ran 2 commands, a failed command in red, and a read that is still running">

</td>
<td width="50%" valign="top">

### Tokens and cost
This session, this month against a budget, and each model.

<img src="docs/images/readme/usage.png" alt="The Usage panel: this month's spend of $34.10 against a $50 budget, spend per API key, and the subscriptions that are not billed per use">

</td>
</tr>
</table>

<details>
<summary><b>More, with pictures</b>: background tasks, diagrams, search, <code>!</code> commands, side questions, model prices, keep awake</summary>

<br>

<table>
<tr>
<td width="50%" valign="top">

**A long command does not hold the chat.** **Run in background** lets the reply go on while tests or a server run; servers move by themselves. One card stays over the message box and lists what runs, agents too, with its output and **Stop**, and you send the next message meanwhile.

<img src="docs/images/readme/waiting.png" alt="The card over the message box: 2 running in the background, uvicorn and npm run test:e2e, each with Stop, and Stop all">

</td>
<td width="50%" valign="top">

**One turn, one answer.** A finished turn folds its steps into one line and the answer stands under it. An opened search is a list of links to file and line. **ⓘ** holds the model that answered, its tokens and cost, and where the time went.

<img src="docs/images/readme/turn.png" alt="A finished turn: its work folded into the line Worked for 3m 41s, and the answer under it">

</td>
</tr>
<tr>
<td valign="top">

**Any agent's transcript.** The prompt it was given, then every step it took with its output, like a reply in the chat.

<img src="docs/images/readme/transcript.png" alt="The transcript of one sub-agent">

</td>
<td valign="top">

**Diagrams in the reply.** A `mermaid` block becomes a diagram in your theme's colours, with **Code**, **Expand**, **Download** and **Copy**, also as a picture for a document or a ticket. Nothing is fetched from the network.

**Tables you can use.** A table or a CSV in a reply scrolls inside its own card and folds to one line. **Copy table** pastes as cells into Excel or Google Sheets; **Download** gives a CSV or an Excel file.

<img src="docs/images/readme/diagram.png" alt="A mermaid flowchart in a reply">

</td>
</tr>
<tr>
<td valign="top">

**Search inside steps.** `Ctrl+F` marks every match and steps through them, also those hidden in a closed step's output.

<img src="docs/images/readme/search.png" alt="Searching the conversation">

</td>
<td valign="top">

**`!` runs a command.** `!npm test` runs in your project, not through the model. **Send to agent** hands over the output with your next message; a long one is shortened, with the full log saved for the agent.

<img src="docs/images/readme/shell.png" alt="Two command cards: git status, and npm test failing with one test, the error lines in red and a Send to agent button">

</td>
</tr>
<tr>
<td valign="top">

**Side questions.** Select text in a reply and ask about it. The answer comes from the conversation but is not added to it. **Quote** puts the text in your next message instead.

<img src="docs/images/readme/side-question.png" alt="A side question sheet over the chat, marked Not added to this session, with the quoted text, the question and the answer">

</td>
<td valign="top">

**Stay awake.** Your computer does not go to sleep while agents run, on mains power only, and gives up after a few hours. An **Awake** chip shows when it is on.

<img src="docs/images/readme/keep-awake.png" alt="The Keep computer awake menu: Never, While agents run (chosen), While any reply runs, Give up after 3 hours, and Also keep the screen on">

</td>
</tr>
<tr>
<td valign="top">

**Models, newest first**, on every engine. The list comes live from the engine and your account. Effort is a slider where the model has levels.

<img src="docs/images/readme/models.png" alt="The model popup: the newest models, More models, the engine switch, an effort slider from Default to Max, and the agent">

</td>
<td valign="top">

**The price before you pick.** Context size, effort levels and prices per million tokens, with where each figure comes from (Copilot's in AI credits). The price table is refreshed every week from [models.dev](https://github.com/anomalyco/models.dev) and ships as an update.

<img src="docs/images/readme/model-details.png" alt="Model details with context size and prices">

</td>
</tr>
<tr>
<td valign="top">

**Everything is one `/` away.** The three commands you use most, then session, model, MCP servers, usage, bookmarks, providers, Doctor and feedback in one menu. Type to filter; it finds the engine's own commands and skills too. `+` adds context.

<img src="docs/images/readme/slash-menu.png" alt="The / menu over the message box: You use these most with three rows first, then the sections Context and Session">

</td>
<td valign="top">

**Back to where you were.** The chat you had open last is on screen as soon as VS Code opens. A new chat offers to continue your latest session, or to review the files you changed, and lists the sessions before it from every engine.

<img src="docs/images/readme/welcome.png" alt="The welcome screen: Continue with the latest session and Review 4 changed files, two recent sessions, and Agent Smith standing on the message box">

</td>
</tr>
</table>

</details>

<details>
<summary><b>The full list</b></summary>

<br>

- **Steering:** edit, reorder or remove queued messages, or **Send now** to hand one to the agent mid-reply; long commands run in the background; say how far to go (depth, time, tests) for the next message; **Ask / Auto** approvals; questions from the agent; `/goal`.
- **Agent helpers:** your project's tests and lint after a change (when you turn it on), editor checks after edits, a reviewer for larger changes, exact find and rename, a look at your running web app, noticing circles and checks that were made weaker, a checked skill offered when one fits, a skill made of a task you repeat, a memory for every engine that sends each chat what fits it, rules about commands that are held, OpenHub's own settings changed by asking the agent, a project card, and a high effort for the plan with a lower one for the work. Each has a switch.
- **When a plan runs out:** choose a backup model, and a card offers to carry on there or wait for the reset. It always asks first.
- **Trying things out:** worktree sessions, two agents in worktrees of their own, plans as documents you comment on.
- **Context:** any file (Word, Excel, PDF and more, with a preview), `@` file mentions, image paste, terminal output, GitHub issues, failing tests, the debugger.
- **Safety:** protected files, a command guard, saved secrets an agent uses without seeing them, a secret check on messages, pictures and what agents read, another before an agent pushes, no AI co-author on commits and pull requests.
- **Writing:** misspelled words are marked as you type, with a fix on click; nothing leaves your computer for it.
- **Tools:** MCP servers with a switch each that stays as you set it and a **Sign in** button when one needs it, forms for MCP servers that need details, Explain / Fix Selection and a lightbulb fix.
- **Reading:** HTML previews, LaTeX math, pictures from tools, bookmarks, the chat on the left, the right or in an editor tab.
- **When something is off:** `/doctor`, and a line in the log that says how soon each reply started.

</details>

Every feature has a picture in the **[feature gallery](docs/FEATURES.md)**, and every detail is in the **[guide](docs/GUIDE.md)**.

## Meet Agent Smith

<p align="center">
  <img src="docs/images/readme/smith.png" alt="Eight Agent Smiths in their outfits: wizard, chef, builder, pirate, astronaut, cowboy, royal and graduate" width="100%">
</p>

He stands on the message box and acts out how the work is going: he thinks while the model thinks, types at a laptop while tools run, and celebrates when things work. Give each project [an outfit of its own](docs/GUIDE.md#outfits), and you see which window you are in. Pick him up with the mouse, or double-click him to dance. Prefer quiet? Type `/avatar dots` or `/avatar off`.

<details>
<summary><b>His moods, his walks and his moves</b></summary>

<br>

<p align="center">
  <img src="docs/images/moods.png" alt="Agent Smith's moods: idle, listening, thinking, speaking, waiting, three kinds of working, happy, excited, sad and sleepy" width="88%">
</p>

<p align="center">
  <img src="docs/images/readme/agent-smith.png" alt="Agent Smith standing on the top edge of the message box, strolling along it, being carried over a reply, and floating back down with his antenna spinning" width="88%">
</p>

He strolls along the box when nothing happens and falls asleep after two minutes; then he stops drawing and uses no CPU. Drop him and he floats back down under his antenna.

<p align="center">
  <img src="docs/images/features/avatar-moves.png" alt="Agent Smith's sixteen moves: power-up, helpers, aura levels, victory shuffle, big dance, commit, launch, pratfall, halt, pocket the key, deep breath, colour sweep, rewind, sweat, random dance and singing" width="88%">
</p>

A power-up when a big job starts, a shuffle when tests pass and a pratfall when they fail, a packet thrown for a push, a shield when the command guard steps in, a mic while you dictate.

<p align="center">
  <img src="docs/images/features/avatar-helpers.png" alt="Three small helpers in blue, violet and green type beside Agent Smith on the message box; he throws one of them a paper plane" width="60%">
</p>

Each running sub-agent is a small helper beside him, in the colour it has in the agents' picture. When he writes to one, a paper plane flies over. Small screens show what kind of step takes long, and in a quiet chat he reads, chases a butterfly or waters a plant. [All of them](docs/GUIDE.md#his-moves). When your plan runs out he waits at a juice bar with a board that counts down.

One at a time and never while you type; **Personalize → Moves** in the `/` menu makes them subtle or turns them off.

</details>

## Privacy

- **No telemetry, no server, no account.** Your prompts go from your editor to the engine and model you chose.
- **Sessions stay on your computer.** Keys go to VS Code Secret Storage, never to settings files.
- **Tokens, keys and passwords in your messages are caught before they are sent**, whatever their format. Agents' file tools are kept from `.env` files and keys. This helps a lot but is not a wall: read [what OpenHub protects, and what it doesn't](SECURITY.md#what-openhub-protects-and-what-it-doesnt).
- **Only your name on an agent's commits.** No `Co-Authored-By` or "Generated with" line, whichever engine it is.

<details>
<summary><b>The details</b></summary>

<br>

- **Other network requests** happen only when you ask for them: to GitHub, when you add an issue or pull request as context or click **Install** in agent setup (it downloads the pinned skill); to a site you saved a secret for, when an agent asks and your approval rules allow it; and to the MCP servers you set up, when you click **Measure** in *What is slowing my replies*. Agents can look at your running web app on this computer; other hosts are refused unless you allow them.
- **Skill suggestions keep the words of your requests on your computer** for 30 days, without file names, numbers and links, to notice what repeats. Switch them off in **/ → Agent helpers**.
- **Your memory stays on your computer**, in VS Code's state and as a copy in `~/.openhub/memory`, unless you switch on its sync; VS Code's Settings Sync then stores it with your Microsoft or GitHub account. Erasing takes a text out of every copy on this computer.
- **The name in the greeting** is what you tell OpenHub, or the first name of your Claude account or git. It stays on this computer and is never put into a prompt.
- **Engines start without your secret variables.**
- **Dictation sends no audio from OpenHub.** The optional OpenHub Voice add-on (installed only when you click Install) records on your computer while you dictate; speech becomes text there, or with the service of your own key if you choose that. Pointing at the mic only gets the speech model ready; it does not record.
- **Model output is sanitized** before it is shown; previews cannot run scripts or load anything remote. Live visuals and designs run in sealed frames with no network, files or access to the chat, and designs have no scripts at all; `opencodeHub.chat.liveVisuals` turns live visuals off.
- **Untrusted folders start no engine.**
- **AI co-author lines** are off by default (`opencodeHub.git.aiAttribution`); switch them on per workspace from **/ → AI co-author**. Commits you make yourself are never touched.

More in [Security and privacy](docs/GUIDE.md#security-and-privacy).

</details>

## New lately

| Version | What you get |
|---|---|
| **v0.62** | Grok is an engine: your own Grok CLI, with SuperGrok, X Premium+ or an API key, beside Claude Code and Codex. And a model that comes out tomorrow is first in the list tomorrow, in every engine. |
| **v0.61** | Happy New Year! The first time you open the start screen, fireworks go up over the greeting and Agent Smith wishes you a good 2027. The greeting stays until January 8. And it knows your name: it asks once what to call you. |
| **v0.60** | The agent says the tests pass, but none ran? One line tells you. Stuck on the same error? Let a stronger model try, with one click. After reading a web page, Auto asks before it sends anything. Long chats with your own keys go on with a summary, and a dropped connection no longer looks like a finished answer. |
| **v0.59** | When a newer version of your model comes out, OpenHub tells you in one line. Switch with a click and keep your effort, or stay. Nothing changes by itself. |
| **v0.58** | Pull requests that show the change: with the new recommended skill **pr-showcase** your agent puts before and after side by side, as a picture or a GIF, draws an animated diagram when the order matters, and says how risky the merge is. |

Everything else is in the [changelog](CHANGELOG.md).

## Help and contributing

- **[The full guide](docs/GUIDE.md)**: every engine, feature and setting, and what to do when something does not work
- **[Feature gallery](docs/FEATURES.md)**: every feature, each with a picture
- **[Feedback](https://github.com/rohit-chandra/openhub/issues)**: `/feedback` in the chat opens a pre-filled GitHub issue; nothing is sent until you submit it
- **[Contributing](CONTRIBUTING.md)** and **[Architecture](docs/ARCHITECTURE.md)**: build it, test it, add an engine of your own, and how the parts fit together

If OpenHub saves you time, a star on GitHub helps others find it.

## Licence

[MIT](LICENSE). OpenHub is an independent community project, not built by or affiliated with the opencode team, Anthropic, OpenAI, GitHub or Microsoft.
