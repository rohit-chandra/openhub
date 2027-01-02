# OpenHub: the full guide

Everything about [OpenHub](../README.md): installing it, connecting each engine, every feature and setting, and how it works inside. The [README](../README.md) is the short tour, and the [feature gallery](FEATURES.md) shows every feature in a picture.

## Contents

| **Get started** | **Daily use** | **Under the hood** | **Project** |
|---|---|---|---|
| [Engines](#engines) | [Slash commands](#slash-commands) | [System design](#system-design) | [Feedback](#feedback) |
| [Install](#install) | [Ask about your code](#ask-about-your-code) | [Sending a message](#what-happens-when-you-send-a-message) | [Development](#development) |
| [Connect an engine](#step-4-connect-an-engine) | [Attachments](#attachments) | [Performance](#performance) | [Tests](#tests) |
| [Where the chat lives](#where-the-chat-lives) | [Sessions](#sessions) | [Settings](#settings) | [Releasing and maintaining](#releasing-and-maintaining) |
| [If something does not work](#if-something-does-not-work) | [Effort](#effort), [Local models](#local-models) and [Prompt caching](#prompt-caching) | [Security and privacy](#security-and-privacy) | [Licence](#licence) |
|  | [Tokens and passwords in messages](#tokens-and-passwords-in-messages) |  |  |
|  | [Engines start without your secrets](#engines-start-without-your-secrets) |  |  |
|  | [Protected files](#protected-files) and [Command guard](#command-guard) |  |  |
|  | [No AI co-author on commits](#no-ai-co-author-on-commits-and-pull-requests) |  |  |
|  | [Pick up after a reload](#pick-up-after-a-reload) |  |  |
|  | [Review changes](#review-changes) and [Second opinion](#second-opinion) | [How soon a reply starts](#how-soon-a-reply-starts) |  |
|  | [Agent helpers](#agent-helpers) |  |  |
|  | [Fork and rewind](#fork-and-rewind) |  |  |
|  | [Search, diagrams, math and bookmarks](#search-diagrams-math-and-bookmarks) |  |  |
|  | [Send later](#send-later) | [Limits worth knowing](#limits-worth-knowing) |  |
|  | [Queue and steering](#queue-and-steering) |  |  |
|  | [Say how far to go](#say-how-far-to-go) |  |  |
|  | [More context: terminal and GitHub](#more-context-terminal-and-github) |  |  |
|  | [Monthly spend and a budget](#monthly-spend-and-a-budget) |  |  |
|  | [The debugger as context](#the-debugger-as-context) and [Failing tests](#failing-tests) |  |  |
|  | [Goal mode](#goal-mode) |  |  |
|  | [Which engines support the v0.28 features](#which-engines-support-the-v028-features) |  |  |
|  | [Next step](#next-step) |  |  |
|  | [Worktree sessions](#worktree-sessions) |  |  |
|  | [Compare models](#compare-models) |  |  |
|  | [Plans as documents](#plans-as-documents) |  |  |
|  | [Forms for MCP servers](#forms-for-mcp-servers) |  |  |
|  | [`!` commands](#-commands) |  |  |
|  | [Quote and side questions](#quote-and-side-questions) |  |  |
|  | [Keep the computer awake](#keep-the-computer-awake) |  |  |
|  | [Visual answers](#visual-answers-html-previews) and [Live visuals, charts and pictures](#live-visuals-charts-and-pictures) |  |  |
|  | [The message box](#the-message-box) |  |  |
|  | [Skills and MCP servers](#skills-and-mcp-servers-agent-setup) |  |  |
|  | [Dictation](#dictation) |  |  |
|  | [What the agent is doing right now](#what-the-agent-is-doing-right-now) |  |  |
|  | [Ask or Auto](#ask-or-auto) |  |  |
|  | [Questions from the agent](#questions-from-the-agent) |  |  |
|  | [Screen readers](#screen-readers) |  |  |
|  | [Steps of a reply](#steps-of-a-reply) |  |  |
|  | [Sub-agents](#sub-agents) |  |  |
|  | [MCP servers](#mcp-servers) |  |  |
|  | [Token usage and cost](#token-usage) |  |  |
|  | [What is slowing my replies](#what-is-slowing-my-replies) |  |  |
|  | [Backup model](#backup-model) |  |  |
|  | [Agent Smith, the companion](#agent-smith-the-companion) |  |  |

## Engines

| Engine | What it uses | Sign-in |
|---|---|---|
| **opencode** (default) | Your installed `opencode` CLI, started as a local server | Any opencode provider: subscription logins such as ChatGPT Plus/Pro and GitHub Copilot, signed in from the chat (or with `opencode auth login`), or API keys. Works with OpenCode 2 and OpenCode 1 |
| **Direct BYOK** | OpenAI-compatible and Anthropic APIs called directly | Your API keys, kept in VS Code Secret Storage. Local servers (Ollama, LM Studio, vLLM, llama.cpp) need no key |
| **Claude Code** | Your installed `claude` CLI | Your Claude account (Pro / Max) by default; an Anthropic API key if you choose it |
| **Codex** | Your installed `codex` CLI | Your ChatGPT account (Plus / Pro / Team) by default; an OpenAI API key if you choose it |
| **Grok** | Your installed `grok` CLI (Grok Build) | Your xAI account (SuperGrok, X Premium+) by default; an xAI API key if you choose it |
| **Copilot / VS Code models** | VS Code's Language Model API | Your GitHub Copilot subscription, plus models other extensions register |

The chat takes the colour of the model's maker as its accent, so you always see who you are talking to: **orange for Claude**, green for OpenAI, yellow for opencode's own models, blue for Gemini, pink for Grok, purple for Copilot, cyan for local models and your own endpoints, and so on. A model from a maker the extension does not know yet takes the colour of the engine it runs in, so nothing is left grey. The strip along the top of the chat, the message box, the send button, links, the icons of a reply's steps and the companion all take it. It follows the model, not the route: Claude through Copilot or OpenRouter is still orange. Chosen items, focus outlines and spinners follow it too, and the session history tags each session with its engine in that engine's colour. A step that failed is red whatever the colour. `opencodeHub.chat.providerColors` turns it off.

**Your subscription comes first.** Every engine that can sign in with a plan (opencode, Claude Code, Codex, Grok, Copilot) offers that before an API key, which is billed per token and is always the last option. Direct BYOK is for API keys and local models only, so its menu starts by pointing you to the engines that use your plan.

Switch at any time with `/engine`, with **Engine** in the `/` menu, or with the engine name in the header of the model picker. Each engine keeps its own sessions and model choice per folder, and the history shows all of them (see [Sessions](#sessions)).

## Install

Installing takes about two minutes; connecting an engine takes a few more.

### What you need

- **VS Code 1.98 or newer** (check under *Help → About*) on Windows, macOS or Linux. Editors built on that version or later, such as Cursor, VSCodium, Devin Desktop (formerly Windsurf) and Antigravity IDE, can install it too. Antigravity 2.0, the agent app, is not a VS Code editor and can't.
- **At least one engine** from the table above. You can add more later.
- **Node.js** only if you install a CLI with `npm` or build the extension yourself.

| Platform | Tested in CI |
|---|---|
| Windows | Unit tests, the engines against the real CLIs, and the extension inside VS Code |
| macOS | Unit tests, the engines against the real CLIs, and the extension inside VS Code: on Intel for every change, on Apple silicon every night |
| Linux, including WSL, SSH and dev containers | Every suite, on the oldest supported VS Code and the current one |

The extension is one platform-independent package with no native modules, so the same file installs everywhere. In a remote window it runs on the remote machine, next to your code and your CLIs.

### Step 1: Install from the Marketplace

In VS Code open the Extensions view (`Ctrl+Shift+X`, `Cmd+Shift+X` on macOS), search for **OpenHub** and click **Install**, or open its [Marketplace page](https://marketplace.visualstudio.com/items?itemName=rohit-chandra.openhub). From a terminal:

```bash
code --install-extension rohit-chandra.openhub
```

VS Code then updates it by itself. That is all for VS Code; skip to [Step 3](#step-3-open-the-chat). The `.vsix` steps that follow are for Cursor, VSCodium, Devin Desktop and Antigravity IDE, which search Open VSX (OpenHub is not listed there yet), and for machines that cannot reach the Marketplace.

### Step 1b: Or download the `.vsix`

Download **[openhub.vsix](https://github.com/rohit-chandra/openhub/releases/latest/download/openhub.vsix)**. That link always fetches the newest version. Every release is also on the [Releases page](https://github.com/rohit-chandra/openhub/releases/latest) as `openhub-<version>.vsix`, under *Assets*. The same file works on Windows, macOS and Linux.

### Step 2: Install the `.vsix`

If you would rather not use the release file, you can also get a `.vsix` these ways:

- **Download a CI build.** Open the [Actions tab](https://github.com/rohit-chandra/openhub/actions), choose the latest green *CI* run and download the `openhub-vsix` artifact. Unzip it to get `openhub.vsix`.
- **Build it yourself** (Node.js 22):

  ```bash
  git clone https://github.com/rohit-chandra/openhub.git
  cd openhub
  npm ci
  npm run package        # writes openhub.vsix in this folder
  ```

Then install it: in the Extensions view, click the **…** menu, choose **Install from VSIX…** and select the file. Or run **Extensions: Install from VSIX…** from the Command Palette, or use a terminal:

```bash
code --install-extension openhub.vsix
```

Use `cursor`, `codium` or `antigravity` in place of `code` for those editors; in Devin Desktop, use **Install from VSIX…**. If `code` is not found on macOS, run *Shell Command: Install 'code' command in PATH* from the Command Palette first. On Windows, quote the path if it contains spaces: `code --install-extension "D:\Downloads\openhub-0.19.0.vsix"`.

### Step 3: Open the chat

Click the Agent Smith icon in the activity bar, or press `Ctrl+Alt+O` (`Cmd+Alt+O` on macOS). You can also run **OpenHub: Open Chat** from the Command Palette.

The first time, VS Code may ask whether you trust the folder. Chat only works in trusted folders, because engines run programs and can change files.

**OpenHub: Get Started** in the Command Palette opens a short walkthrough of the steps below.

### Step 4: Connect an engine

You need one of these.

Pick an engine with `/engine`. While something is missing, a small card on the start screen shows the exact command with **Copy**: **Install** runs `npm install -g …` in a terminal and the engine starts by itself when it is there; **Sign in** runs the engine's own sign-in. The steps below are the same by hand.

<details open>
<summary><b>opencode</b> (the default)</summary>

1. Install the CLI. Any of the install methods on [opencode.ai](https://opencode.ai) works, for example:

   ```bash
   npm install -g @opencode/cli
   ```

   That is OpenCode 2. OpenCode 1 (`npm install -g opencode-ai`) works too; the extension finds out which one is installed and talks to it accordingly.
2. Check that it runs: `opencode --version`
3. Connect a model provider. **If you already signed in with `opencode auth login`, there is nothing to do:** the chat lists the models of every provider opencode is signed in to (GitHub Copilot, ChatGPT, your OpenCode account, …) as soon as it opens.

   Otherwise type `/providers` in the chat and choose **Sign in with a subscription**, then your plan: GitHub Copilot, ChatGPT Plus/Pro, an OpenCode account, GitLab Duo or another one opencode supports. Your browser opens at the provider's sign-in page; when the page asks for a code, it is already on your clipboard. The models appear in the chat as soon as you are done, with no restart and no terminal. `/providers` also shows which providers are signed in.

   With OpenCode 1 the same menu opens a terminal at that sign-in instead. You can also sign in yourself in any terminal, with either version:

   ```bash
   opencode auth login
   ```

   An API key (billed per token) is the last option in the same menu, for providers without a subscription sign-in.
4. Choose a model: click the model's name in the message box.

The extension looks for the CLIs on your `PATH` and in the usual install locations (Homebrew, nvm, Volta, fnm, asdf, mise, pnpm, bun, `~/.local/bin`, npm's global folder on Windows, and more), so an editor started from the macOS Dock or a Linux launcher finds them too. If `opencode` is installed somewhere else, set `opencodeHub.opencode.path` to the full path of the executable. `/doctor` shows what was found.

</details>

<details>
<summary><b>Direct BYOK</b>: your own API key, or a local model</summary>

1. Type `/engine` in the chat and choose **Direct BYOK**.
2. Type `/providers`, choose a provider (OpenAI, Anthropic, OpenRouter, Hugging Face, Google Gemini, Groq, Mistral, DeepSeek, xAI, Together AI, Ollama or LM Studio) and paste your API key. Keys go to VS Code Secret Storage, not to settings files.
3. Choose a model: click the model's name in the message box.

**Hugging Face** has three entries:

- **Hugging Face**: open models from the Hub (Qwen, Llama, DeepSeek, gpt-oss, Kimi and more) through [Inference Providers](https://huggingface.co/docs/inference-providers), with one Hugging Face token. Create a fine-grained token with *Make calls to Inference Providers* at huggingface.co/settings/tokens. `HF_TOKEN` or `HUGGINGFACE_HUB_TOKEN` in your environment also works. Model ids look like `Qwen/Qwen3-Coder-480B-A35B-Instruct`; add `:fastest`, `:cheapest` or a provider name (`:together`) to choose where it runs.
- **Hugging Face Inference Endpoint**: your own dedicated endpoint. You paste its URL and your token.
- **Hugging Face TGI (local)**: Text Generation Inference on `localhost:8080`, no key.

With the **opencode** engine, Hugging Face is also in opencode's own provider list (`/providers`, then *Connect an opencode provider*).

For Ollama or LM Studio, start its server first, then see [Local models](#local-models); no key is needed. Any other OpenAI-compatible endpoint can be added under `opencodeHub.providers` (see [Settings](#settings)).

</details>

<details>
<summary><b>Claude Code</b></summary>

1. `npm install -g @anthropic-ai/claude-code`
2. In the chat: `/engine`, then **Claude Code**.
3. A small card shows the sign-in command. Click **Sign in**: a terminal runs `claude auth login --claudeai` and your browser opens; sign in with your Claude account. The chat notices when you are done.

The model picker lists the models your Claude plan includes, as Claude Code reports them for your account (for example Fable 5.2, Opus 5.5, Sonnet 5.5, Haiku 5.5). The list follows your account: it is fetched again after you sign in, after the first reply, when you open the model picker, and whenever the window gets the focus back after a sign-in elsewhere. For a model with an effort setting, the model picker has an effort slider (see [Effort](#effort)).

After that list come the entries Claude Code accepts but may leave out for your account: any of the Fable, Opus, Sonnet and Haiku families that is missing, and **Opus Plan Mode** (Opus while planning, Sonnet for the rest). For anything else, such as an earlier version, open **More models** in the picker, click **Add a model by name…** at the end of the list and type its id (for example `claude-opus-5`); it is kept in `opencodeHub.claudeCode.models`. If your plan does not include a model, Claude's reply says so.

Your Claude Pro or Max plan is used, not per-token API billing. In this mode the extension also hides `ANTHROPIC_API_KEY` from the CLI, so a key set in your shell for other tools cannot quietly take over. To use an API key instead, click **Use an API key** (or `/login`); the key is kept in VS Code Secret Storage. `/login` switches back at any time.

</details>

<details>
<summary><b>Codex</b> (ChatGPT)</summary>

1. `npm install -g @openai/codex`
2. In the chat: `/engine`, then **Codex (ChatGPT)**.
3. A small card shows the sign-in command. Click **Sign in**: a terminal runs `codex login` and your browser opens; sign in with your ChatGPT account. On a remote machine (SSH, WSL, a container) use **Device code** instead.

The model picker lists the models of your ChatGPT plan, as `codex app-server` reports them, with *Default* (your `config.toml` model or Codex's recommended one) first, and each model's reasoning effort levels (see [Effort](#effort)). Codex only lists the models your installed CLI version supports: if the newest ones are missing, run `npm install -g @openai/codex@latest` and reload the window.

Your ChatGPT Plus or Pro plan is used, not per-token API billing; `CODEX_API_KEY` is hidden from the CLI in this mode. If Codex was signed in with an API key earlier, the chat says so and offers the ChatGPT sign-in. **Use an API key** (or `/login`) switches to a key kept in VS Code Secret Storage.

</details>

<details>
<summary><b>Grok</b> (xAI)</summary>

1. `npm install -g @xai-official/grok`
2. In the chat: `/engine`, then **Grok (xAI)**.
3. A small card shows the sign-in command. Click **Sign in**: a terminal runs `grok login` and your browser opens; sign in with your xAI or X account. On a remote machine (SSH, WSL, a container) use **Device code** instead.

The model picker lists the models xAI offers your account, with *Default* for the one Grok picks, and each model's effort levels. Which plans include Grok Build is up to xAI; the chat shows Grok's own words when yours does not.

The project's `AGENTS.md`, skills and MCP servers count from the start: you trusted the folder in VS Code, so Grok is not asked about it again. Your own list of trusted folders in Grok stays as it is.

Your plan is used, not per-token API billing; `XAI_API_KEY` is hidden from the CLI in this mode. **Use an API key** (or `/login`) switches to a key kept in VS Code Secret Storage.

Grok asks before it edits a file or runs a command that changes something; commands that only read run without asking, and Auto mode answers for you. Sessions you had in the terminal (`grok`) are in the history and go on in the chat.

To use Grok models with your own key and without the CLI, choose **Direct BYOK** and the provider **xAI**.

</details>

<details>
<summary><b>GitHub Copilot</b> and other VS Code models</summary>

1. Install the GitHub Copilot Chat extension and sign in.
2. In the chat: `/engine`, then **Copilot / VS Code models**.
3. The first message makes VS Code ask whether OpenHub may use Copilot's models. Choose **Allow**.

This engine lists only the models that another installed extension provides. In editors other than VS Code (Cursor, Devin Desktop, Antigravity IDE) there may be none, and then the model list is empty; use one of the other engines there.

</details>

### Step 5: Check that it works

1. Type `hello` and press `Enter`. Agent Smith starts thinking and the reply streams in.
2. Type `/` to see the commands, and `@` to attach a file from the workspace.
3. Click `/` in the message box for everything else: your MCP servers, usage and cost, the history, providers and more (see [The message box](#the-message-box)).
4. Type `/doctor` to see which engines are installed and ready on this machine.

### Updating and removing

- **Update:** installed from the Marketplace, VS Code updates OpenHub by itself. Installed from a `.vsix`, download the newer one from the [latest release](https://github.com/rohit-chandra/openhub/releases/latest) and install it the same way. Sessions, keys and usage statistics are kept either way.
- **Remove:** in the Extensions view, find *OpenHub*, click the gear and choose **Uninstall**. From a terminal: `code --uninstall-extension rohit-chandra.openhub`.

### If something does not work

| What you see | What to do |
|---|---|
| *Engine not available* and a sad Agent Smith | The CLI for that engine was not found or did not start. The card on the start screen has the install command and **Install**, or the wrong path setting. Otherwise see Step 4, then click **Check again** or run **OpenHub: Restart Active Engine** |
| *No model available* | Run `/providers` and connect a provider, then pick a model |
| The chat says the workspace is not trusted | Run **Workspaces: Manage Workspace Trust** and trust the folder |
| *This computer does not trust the certificate of the model's server* | Usual behind a company proxy that reads the traffic. Ask your IT department for its certificate file (`.pem`), set the environment variable `NODE_EXTRA_CA_CERTS` to its path (`CODEX_CA_CERTIFICATE` for Codex), then close every VS Code window and start it again |
| *You cannot use this model here* | The name is wrong, or your account or key has no access to it. Pick another model; the provider's own words are behind the message |
| *Codex: Reconnecting…* | Codex cannot reach its server and tries again until you press Stop. Check the connection, then the certificate as above |
| Nothing happens after installing | Run **Developer: Reload Window** |
| After an update, a new setting is missing in VS Code's settings editor | Run **Developer: Reload Window**. *Restart Extensions* can leave the window with the old list of settings; what you pick in the chat counts all the same |
| An engine is installed but shows as missing | Type `/doctor`. If the CLI is not found, set its path in settings (`opencodeHub.opencode.path`, `.claudeCode.path`, `.codex.path`, `.grok.path`) |
| The first message takes seconds to start, later ones do not | The CLI and its MCP servers start with the first message. See [How soon a reply starts](#how-soon-a-reply-starts) |
| Anything else | Run **OpenHub: Show Logs**. The log shows how each engine was started and what it answered. `/feedback` reports it to the maintainers |

## Where the chat lives

The chat can sit on the left, on the right, or in an editor tab, and you can change your mind at any time. VS Code remembers the choice.

| | |
|---|---|
| ![Chat docked in the secondary side bar on the right](images/chat-right.png) | ![Chat opened as an editor tab](images/readme/editor-tab.png) |
| On the right, next to the editor (the picture is from an earlier version, before the rename to OpenHub: the buttons in the header and the companion at the top have since moved into the message box) | As an editor tab |

| You want | Do this |
|---|---|
| Chat on the **right** (secondary side bar) | Run **OpenHub: Move Chat to the Right (Secondary Side Bar)**, type `/move right`, or use the **…** menu of the chat view |
| Chat back on the **left** | **OpenHub: Move Chat to the Left (Primary Side Bar)** or `/move left` |
| Chat as an **editor tab** | The *Open Chat in an Editor Tab* button in the chat's title bar, or `/move editor`. A tab can be split, dragged beside your code, or moved to its own window like any other editor |
| A **wider or narrower** chat | Drag the border between the chat and the editor. The layout follows the width, and long lines stay readable because the conversation column stops growing at 880 px |
| **Bigger or smaller text** | `Ctrl+Alt+=` and `Ctrl+Alt+-` (`Cmd` on macOS), `Ctrl+Alt+0` to reset, or `/zoom 125%`. Range 80% to 160%, saved in `opencodeHub.chat.zoom` |

Moving to the right with one command needs a VS Code version that lets extensions add views to the secondary side bar; it is tested on 1.143. On older versions (tested on 1.98) the same command opens VS Code's *Move View* picker, where you choose *New Secondary Side Bar Entry*. Dragging the Agent Smith icon from the activity bar into the secondary side bar works on every version.

The side bar view and the editor tab can be open at the same time. Both show the same conversation.

## Features

### Slash commands

Type `/` to see every command, filtered as you type. Commands defined by the engine (opencode custom commands and skills, Claude Code commands) appear in the same list. The `/` button in the message box opens a menu that finds them too (see [The message box](#the-message-box)).

![The list of slash commands that opens over the message box when you type /](images/commands.png)

| Command | What it does |
|---|---|
| `/new`, `/clear` | Start a new session |
| `/sessions` | Search and switch sessions, rename or delete them |
| `/context [title]` | See what is sent before your first message (see [What is slowing my replies](#what-is-slowing-my-replies)), or bring another session into this chat as condensed context |
| `/model [name]`, `/agent [name]`, `/engine [name]` | Change model, agent or engine |
| `/effort [level\|default]` | How hard the model thinks (see [Effort](#effort)) |
| `/mcp` | Show MCP servers with their status and a toggle each |
| `/usage` | Spend this month (with a budget), token usage for this session and overall (see [Monthly spend](#monthly-spend-and-a-budget)) |
| `/goal <what should be done>` | Work in rounds until a check command passes (see [Goal mode](#goal-mode)) |
| `/attach` | Attach files |
| `/login` | Claude Code and Codex: sign in with your Claude / ChatGPT account, use an API key, or sign out |
| `/providers` | Connect providers and manage API keys |
| `/compact`, `/undo`, `/redo`, `/share`, `/unshare`, `/fork` | Session tools, where the engine supports them |
| `/rename <title>`, `/export` | Rename the session, or save it as Markdown |
| `/stop` | Stop the current response (`Esc` also works) |
| `/later <when> <message>` | Send a message later (see [Send later](#send-later)) |
| `/preview <request>` | Ask for a visual answer drawn in the chat (see [Visual answers](#visual-answers-html-previews)) |
| `/design <what to design>` | Draw designs or mock-ups on a canvas while you watch (see [Design canvas](#design-canvas)) |
| `/move [left\|right\|editor]` | Put the chat on the left, on the right, or in an editor tab |
| `/zoom [in\|out\|reset\|125%]` | Change the chat's text size |
| `/avatar [on\|off\|buddy\|dots]` | Show, hide or restyle Agent Smith, the companion |
| `/doctor` | Versions, your system, the state of every engine, how soon the last replies started and where the time went (**Reply start**, see [How soon a reply starts](#how-soon-a-reply-starts)) |
| `/feedback [bug\|idea\|other] [text]` | Report a bug or share an idea (opens a pre-filled GitHub issue) |
| `/help` | List all commands |

Output of `/help` and `/doctor` is a card with a close button; it is not part of the conversation and is never sent to the model.

### Ask about your code

- Select code, right-click, then **Explain Selection** or **Fix Selection**. The selection is attached and the question is sent in one step.
- On an error or warning, open the lightbulb (`Ctrl+.`) and choose **Fix with OpenHub**. The lines around the problem and the message from the compiler or linter go to the chat. The lightbulb entry appears once the chat has been opened in the window; turn it off with `opencodeHub.editor.quickFix`.
- With opencode, Claude Code and Codex the agent edits the file. Direct BYOK and Copilot answer with the corrected code.

### Retry and recent models

- When a reply fails, or you stop it, a **Retry** button appears under it. It sends your last message again (attachments are not re-sent).
- The model picker is a small popup over the model's name. The newest models come first, by the day they were released, on every engine, then the ones you picked lately under **Recently used**. **NEW** marks a model for its first 30 days, until you pick it. **More models** shows the full list by provider in the same order, with each model's release day and a search box. The days come from [models.dev](https://github.com/anomalyco/models.dev) and ship with the extension; a model it does not know yet is placed by its version number, and the first of a new line (say, *Nova 1*) counts as released on the day it turns up in your list.
- New models appear by themselves. The lists are not built into the extension: they come from the engine each time (the CLI's list for your account, opencode's catalogue, a BYOK provider's `/models`, VS Code's model API). The chat asks again when you open the picker, when it comes back into view after a while and after a reply, so a window left open for days still gets a model released today. OpenCode 1 keeps its list for as long as it runs: OpenHub asks for a fresh one, at most once an hour, and starts opencode again, when nothing runs, if it has a new model. With Codex the CLI decides what it lists, and an old CLI may not list the newest models: update the CLI when one is missing.
- **Claude Code lists every Claude version by name.** First come the models the CLI reports for your account ("Opus 5.5", "Sonnet 5.5"…). After them comes every other Claude model, newest first, each with its real name and full id (`claude-opus-5-5`), from the catalogue that ships with the extension and is refreshed every week. Nothing is called "latest": picking "Opus 5.5" runs Opus 5.5, also when an older CLI still takes a bare `opus` to mean an earlier version. A model your plan does not include answers with Anthropic's own message.
- **Which model a chat starts with.** The one you picked last in this project. Without one: the model [you usually work with](#memory), then the engine's own default. When opencode is too busy to name its default, the model on screen stays, or the newest one is taken.
- **A newer version of your model.** Opus 5.6 comes out while you use Opus 5.5: one line over the message box says so, at most one such offer a day. **Switch** changes this project's model and keeps your effort if the new model has it; until your next message **Back to Opus 5.5** undoes it. The arrow shows the price beside the old one, and says when your account does not list the model yet. **Keep Opus 5.5** is remembered for every project, and so is picking the older model yourself while the newer one is in the list. × means later; the second time, no more. Only the same family, size, edition and provider counts: Opus for Opus, not Sonnet, not a *fast* edition. **Never tell me** turns off `opencodeHub.chat.newerModels`.
- **Which model answered.** Point at the **ⓘ** under the answer to see the id of the model that produced it, as the provider reports it (`claude-opus-5-5`). That is the one to trust: a model asked "which model are you?" answers from its training data and often names an older version.

### Effort

Models that can think harder or lighter get an effort slider, in the model picker and in the `/` menu. Its stops are **Default**, which leaves the choice to the model, and then the levels that model has, lightest first: for example **Low**, **Med**, **High**, **XHigh** and **Max**. The line under the slider says what the chosen level trades. Higher levels give more thorough answers, take longer, and use up a plan's limits (or tokens) faster; a costly level tints the model's name in the message box. **Persistent**, which OpenCode offers for some OpenAI models, keeps the agent working until the task is done and checked. In a wide chat the level is also written next to the model's name.

![The model picker with the effort slider: Default, Low, Med, High, XHigh, Max](images/readme/models.png)

**Think hard, then work fast**, under the slider, uses two levels: **Extra high** (or High) for the plan and the final check, **Medium** (or Low) for the work in between. Your message then becomes up to three turns of the same chat. First the agent plans without changing files; if it ends with *Plan ready*, OpenHub sends it on to do the work, and when files were changed, to check them. A question stays one turn. It needs a model with a high and a lower level, and it rests in plan mode and while a [goal](#goal-mode) runs. Moving the slider switches it off.

The levels are never guessed for an account: they are the ones the engine reports for the model you picked.

| Engine | Where the levels come from | How the choice is sent |
|---|---|---|
| Claude Code | The CLI's model list for your account | `claude --effort <level>` |
| Codex | The CLI's model list (with its own descriptions and default) | `model_reasoning_effort` |
| Grok | Grok's model list for your account | The conversation's `reasoning_effort` |
| opencode | The model's *variants* | The prompt's `variant` |
| Direct BYOK | Low, medium and high for OpenAI-compatible APIs; low to max for Anthropic's | `reasoning_effort`, or `output_config.effort` |
| Copilot | Set in VS Code's own chat model picker, per model. VS Code applies that level (and the context size chosen there) to every request for the model, including ours, and does not let another extension read or change it | No slider; the model's details say where it is set |

`/effort high` sets a level by name, `/effort default` clears it, and `/effort` alone shows what the model has. The choice is kept per model, so a high level on one model does not follow you to a cheaper one. A BYOK endpoint does not say which of its models take the setting, so when one refuses a level the message is sent again without it and the chat says so once.

### Model details

Every model in the picker has an **ⓘ** on its row. It opens one page about that model:

- **Effort level**: the levels the model has, to choose from right there. For Copilot it says where the level is set instead.
- **Context size**: how much the model can read at once.
- **Pricing**: input, output, cache read and cache write per million tokens, and the dearer long-context prices where a model has them, with the prompt size they start at. Copilot's are in AI credits, as Copilot bills them; everything else is in dollars.

![Details of a Copilot model: where its effort level is set, its context size, and its prices in AI credits with where they come from](images/readme/model-details.png)

Under the prices is where they come from. Nothing on the page is a guess: a part the engine did not report is left out, and a model nobody lists a price for says so.

| Engine | Prices come from |
|---|---|
| opencode | opencode, for the model and provider you are signed in to |
| Copilot | VS Code itself, the same figures as Copilot's own picker. On a VS Code that does not report them: the table GitHub publishes, which ships with the extension |
| Claude Code, Codex | The provider's API list price. With a Claude or ChatGPT plan you are not billed per token, and the page says so |
| Direct BYOK | Prices you set under `pricing`, otherwise the provider's API list price |

### Local models

**Local models** in the `/` menu lists what Ollama and LM Studio have on this computer. Local models are free, and nothing you send them leaves the computer. They run through the Direct BYOK engine.

![Local models: 32 GB of memory and an RTX 4070, Ollama running with three models that fit, fit slower and are too big](images/features/local-models.png)

- **Fits**, **Fits, slower** (part of it runs on the processor) or **Too big**: an estimate from the model's size, the context and your memory.
- Open a model to choose its **context length**, how much it can keep in mind. Ollama starts many models with a short context, which makes an agent forget the start of its work; 32K or more suits agents. More context needs more memory, and the sheet shows how much.
- **Use this model** loads it with that context and picks it for the chat. **Unload from memory** frees the memory.
- A program that is installed but not running says how to start it. OpenHub never starts, installs or downloads anything by itself.
- **Ready when you press Send.** A large model takes seconds to minutes to load. OpenHub loads it as soon as you begin to write in a Direct BYOK chat, with the context length you chose, and shows *getting ready* beside the model's name until it is there. It stays loaded as long as it would after a message. Not when it is on another computer, looks too big for this one, or on battery. LM Studio: only for a model whose context length you chose here, because LM Studio otherwise keeps it loaded until you unload it. Turn it off with `opencodeHub.localModels.loadWhileTyping`.
- In WSL, over SSH or in a container, OpenHub looks on the machine your project is on, not on the one in front of you. Set another address under `opencodeHub.providers` (`ollama` or `lmstudio`).

### Prompt caching

An agent sends the whole conversation again with every step. With prompt caching the provider keeps what it has already read and charges a fraction for reading it back: for Claude Opus 5.6, $0.20 instead of $4.00 per million tokens. It is on for every engine:

| Engine | How |
|---|---|
| Claude Code, Codex, Copilot, opencode | Each does it by itself |
| Direct BYOK | OpenHub asks for it where a request has to: Anthropic's format, and Claude and Qwen models through OpenRouter. OpenAI, Gemini and most others do it by themselves. A provider that refuses gets the request again without it |

You see nothing of this while it works. A card appears only for an engine where it does not:

| Card | Why | What you can do |
|---|---|---|
| **Prompt caching is off** for Claude Code | `DISABLE_PROMPT_CACHING` (or `DISABLE_PROMPT_CACHING_OPUS`, `_SONNET` and so on) in the environment or in Claude Code's settings | **Turn on** |
| **Prompt caching is off** for Direct BYOK | `"promptCaching": false` on the provider | **Turn on** |
| **Prompt caching is limited** for opencode | `"setCacheKey": false` on an OpenAI, Azure, xAI or similar provider in opencode's config. The provider still caches by itself, but finds your conversation there less often | **Turn on**. opencode starts again, and your conversation goes on |
| **Prompt caching looks off** for any engine | The last three long replies read nothing from the cache, and OpenHub found no switch on your computer | Check the provider's or gateway's settings, or choose another provider |

![A card: Prompt caching is off, with Turn on and Keep it off, opened to say that DISABLE_PROMPT_CACHING_OPUS is set](images/features/caching-off.png)

The arrow opens what switched it off, where, and what it costs.

- **Turn on** applies to that engine in OpenHub only (for opencode and Direct BYOK, to that provider). It is kept in `opencodeHub.promptCaching.keepOn`; your environment and settings files stay as they are.
- **Keep it off** is remembered, and the card comes back only for another reason.
- "Looks off" needs the tokens an engine reports. It says nothing for providers that have no price for cached input, or when the counts are estimates.

### Attachments

- **The file you have open** appears as a dashed chip above the message box (its selected lines, when you have a selection). Click it to add it, like Copilot's *current file*.
- Type `@` to search workspace files and attach one.
- Click `+` in the message box and choose **Attach file**. Your computer's own file window opens, on Windows, macOS and Linux, and also when VS Code is connected to WSL, SSH or a container: pick any files, several at once.
- Or **drop files** on the chat while holding `Shift`. VS Code keeps a drag away from an extension's view until `Shift` is held, so the "Let go to attach" frame appears only then. A drag that enters the chat straight from another window needs no `Shift`. Right-clicking a file in the Explorer and choosing **Attach Files to Chat…** needs no drag at all.
- **Click an attached file to see it**, before you send it and later in the sent message. ×, `Esc` or a click elsewhere closes it; the name of a text file opens it in the editor.
- Paste an image from the clipboard. A picture larger than 2000 pixels on its longer side is made smaller before it is sent.
- A file may hold 50 MB. A picture over 5 MB is attached by its name, because models refuse larger ones; one you paste or pick is made smaller first.
- Select code and press `Ctrl+Alt+L`, or right-click → **Add Selection to Chat**.
- Terminal output, or a GitHub issue or pull request: see [More context: terminal and GitHub](#more-context-terminal-and-github).

**What each engine gets.** OpenHub reads the file on your computer and gives every engine something it can use:

| File | What the model gets |
|---|---|
| Code and other text, also in UTF-16 or an older Windows encoding, SVG | The text. An agent reads a file of the project itself, from its place |
| PNG, JPEG, GIF, WebP | The picture, on engines and models that take pictures. BMP and AVIF are turned into PNG when you pick or paste them |
| Word (`.docx`), OpenDocument text, RTF | The text with its headings, lists and tables |
| Excel (`.xlsx`), OpenDocument sheets | Every sheet as rows and columns |
| PowerPoint (`.pptx`), OpenDocument slides | The text of each slide |
| PDF | The text of up to 100 pages. Claude Code and Direct BYOK with an Anthropic model get the file itself, so they also see its pictures. A scanned PDF has no text |
| ZIP | The list of its files |
| Video, sound, programs, the old `.doc`, `.xls` and `.ppt`, files with a password | The name and place only: the chip says **name only** |

A very long file is cut at about 200,000 characters, and the model is told. Documents are read for their words: pictures, comments and speaker notes in them are left out.

**Where the files are.** A file of your project is attached where it is. One from anywhere else is copied to OpenHub's own folder on the machine where the engine runs, so that the engine can open it, whatever the path was on your computer: a file from Windows works in a WSL window. The copies stay on that machine; those you have not used for 60 days are removed.

### Tokens and passwords in messages

When you press Send, OpenHub looks for tokens, keys and passwords of any format and length in the message, in quoted text, in everything attached to it (files, also with `@`, terminal output, a selection, a GitHub issue, a PDF's text, `!` command output) and in [pictures](#secrets-in-pictures). This happens on your computer, before anything is sent. When it finds one, one line opens over the message box, the message stays where it is, and the value is marked in it:

> ● **Password in message**  `Mask and send`

- **Mask and send.** The model gets a name such as `[SECRET password-7f3a: kept by OpenHub]` in its place.
- **Save and send** is offered instead for a token whose site the message names. The token is kept encrypted by VS Code on this computer, never in `.env` or the chat, and the message goes out with `[saved as wiki-pat: use the openhub_request tool]` in its place. The agent can then make HTTPS requests to that one site, and OpenHub adds the token to each request itself: the agent never sees it. Click **wiki.example.com only** to change the name, the site or how long it is kept: *This session* (removed when the session is deleted or VS Code starts again) or *Until I remove it*. For other secrets this is **Save it for the agent** behind the arrow.

The arrow opens the other choices:

- **Not a secret** sends it as it is, and OpenHub does not ask about that value again, in any project. Only a salted hash of it is remembered, never the value.
- **Send anyway** asks once more, in red: the model sees the secret, and it stays in this chat's history on your computer and in the CLI's own history files, where agents in later sessions can read it. Revoke or rotate it once you're done.

**×** or `Esc` closes the line without sending or saving anything, and selects the value in the message box so you can delete it. `Esc` here does not stop a reply that is running. With several secrets it is still one line ("3 secrets in message"): click a marked value to leave that one as it is.

**It asks once.** After you chose **Mask and send**, later sure finds in this project are masked without a question, and a grey line under your message says "Masked 1 password, like last time" with **Ask me again**. What may be something else is still asked about, and OpenHub never sends a secret unmasked by itself. To be asked every time: **/ → Secret check**.

Save is not offered where it can't work: for private keys, AWS keys and Azure storage keys (they sign requests rather than travel as a header), database passwords (not web requests), webhook addresses (the secret is the address), and on opencode when OpenHub is attached to a server it did not start (`opencodeHub.opencode.serverUrl`).

**What is found**, in six ways, all on this computer:

1. **Secrets this computer already has:** the values in your project's `.env*` files (up to three folders deep, not the `.example` ones) and in environment variables whose name says token, key, password or secret. They are found whatever they look like. OpenHub reads them, keeps only salted hashes in memory, and writes nothing down.
2. **Known formats:** GitHub, GitLab, OpenAI, Anthropic, Google, Slack, Stripe, AWS, Azure, JWTs, PEM private keys, passwords in connection strings and more, and over 400 formats taken from [Betterleaks](https://github.com/betterleaks/betterleaks), refreshed every week.
3. **What the message calls a key or password:** `token: …`, `DB_PASSWORD=…`, "the password is hunter2", "log in with admin and pass …", short ones too.
4. **What looks made by a computer:** letters and digits in an order that words and names in code do not have.
5. **A message that is nothing but a code.**
6. **Where commands and files keep a password** that has no shape of its own: `mysql -p…`, `curl -u name:…`, `.pgpass`, `define('DB_PASSWORD', …)`, SQL, XML, a table with a password column, "Passwort ist …" in other languages; also a key broken over two lines, one with invisible letters in it, and one in base64.

Placeholders (`<your-key>`, `xxxx`, `changeme`, `${TOKEN}`), git commits, checksums, session ids, versions, paths and AWS's documented example keys are left alone. `opencodeHub.secrets.extraPatterns` adds a format of your own, `opencodeHub.secrets.ignore` leaves a value or pattern alone.

**What can still pass.** In the project's own test about 96 of 100 random keys are found, written seven ways in 28 shapes. Passwords in unusual places are harder: of the 600 examples it was tuned with, about 9 in 10 are found. The ones that pass are mostly: a key that looks exactly like a git commit (40 hex digits) or a UUID in the middle of a sentence with no word such as *key* near it, a random value under 12 characters that nothing names, and a password made of plain words that is not in your `.env` files. And now and then an ordinary value is taken for a key: say **Not a secret**.

**Every way out is checked.** Messages that are not sent from the message box are checked too: queued and Send later messages (when they are queued or scheduled, so no token is written to disk; a "Send anyway" token waits in VS Code's secret storage until the message goes), steering messages, side questions, comparisons, session names, next steps and plan comments. Where nobody is asked (an edit of a queued message, a side question), a secret is masked and the chat says so. Unsent drafts are kept with `[SECRET]` instead of the value, and a restored draft says "A token was removed from this draft".

**What is not checked:** messages to models that run on this computer (a provider at `localhost`, `127.0.0.1` or `::1`, or opencode's Ollama, LM Studio and llama.cpp providers), and an attached text file over 2 MB, which the agent reads in parts (those are checked, see below).

A Word, Excel, PowerPoint or PDF file is checked by its text. When something in it is masked, only the masked text goes to the model, not the file or its place, and OpenHub's own copy of the file is removed. Pictures inside such a file are not read, and a file with **name only** can't be checked.

#### Secrets in pictures

A picture you paste, drop or attach is read on this computer while you write; its chip says "Checking settings-page.png". When it shows a key or password, the picture is covered with black boxes at once, and Send asks: "2 secrets in picture · **Cover and send**". The arrow opens the picture as it would go out. Click a black box to uncover what is under it, or choose **Not secrets** or **Send anyway** to send it as it was. What is sent is a new picture: there is nothing under the boxes.

The reader is part of OpenHub (Tesseract, about 6 MB): nothing is downloaded, and no picture leaves your computer for it. It starts with the first picture and leaves the memory again after a minute and a half. A picture usually takes a second or two. It reads printed text in Latin letters. Long keys are found beside labels in any script. Beside a label in another script (Пароль, 密码) a password is covered when it has the shape of one, such as `Copper#4821` or twelve random letters and digits; one made only of words, digits and dashes (`maple-tiger-263`), or one that stands on the line below such a label, can pass. Of neat handwriting it finds about two in three; that and a photo of a screen can pass. When a picture clearly has text that is too blurred to read, the line says "Picture not readable" and you decide. Pictures an agent opens by itself are not read.

#### What agents read

An agent reads far more than you send: files, the output of commands, answers of MCP tools. Before the model gets any of it, OpenHub checks it on this computer. A secret becomes a name, and a grey line under the reply says "Kept 1 secret from the agent"; **Details** lists the names and where they were.

- **The name is made from the value**, so the same password has the same name in a message, a file and a command's output, and the agent can still tell that two files use the same one.
- **Files stay whole.** When the agent writes or edits a file with a name in it, OpenHub puts the value back. If the value is not in that file, the step is refused and the agent is told why.
- **A command that holds a name is stopped** ("Stopped psql: it needs a secret the agent can't see"): the program should read the value from its own config or an environment variable, or you save the secret for the agent.
- Here nobody can be asked, and a wrong mask would damage the agent's work, so only sure finds count: known formats, `password: …` lines of config files, values from your `.env` files, and secrets seen before in this window. Code is not searched for `name: value` lines.

| Engine | What is checked |
|---|---|
| Claude Code | Files, commands, MCP tools. Needs version 2.1.295 or newer. On Windows, not the output of a failed command |
| opencode (1 and 2) | Files, commands, MCP tools. Not on a server you started yourself. OpenCode 1 first downloads its own plugin package (about a minute, once per project); until then you are asked |
| Codex | Commands and MCP tools. Not pictures it opens; on Windows, not the output of a command that is still running |
| Copilot / VS Code models, Direct BYOK | MCP tools (they have no others) |

**When the check can't run**, OpenHub tries again by itself. If that fails, one line asks, once per chat: "Can't check for secrets · **Stop** · **Continue**", while the command waits. Continue goes on without the check in this chat; a grey line says so, with **Turn on**. Stop does not run it and tells the agent; **Run it** is there if you change your mind.

**/ → Secret check** has a switch for each part, how often to ask, what to do when the check can't run, and what is checked with each engine.

#### Saved secrets

`/` → Customize → **Saved secrets**, or **OpenHub: Manage Saved Secrets** in the Command Palette. Each row shows the name, the one site it works on, how long it is kept and when an agent last used it; values are never shown.

- **Copy** asks first, copies the value and clears the clipboard after 30 seconds (if it still holds the value). Until then other programs, and an agent with a shell, could read it there.
- **Replace…** asks for a new value in a VS Code password box.
- **Remove** stops every agent from using it at once.
- **Add secret…** saves one without pasting it in the chat (name, site and value in VS Code's input boxes; the value box is a password box).

#### What the agent does with a saved secret

The agent calls the `openhub_request` tool (`secret`, `method`, `url`, optional `headers` and `body`); `openhub_saved_secrets` lists names and sites. Rules, all enforced by OpenHub, not the agent:

- HTTPS only, and only the exact host saved for the secret (`wiki.example.com` does not cover `api.wiki.example.com` or another port).
- Redirects are never followed: the agent gets the status and the `Location`.
- Only OpenHub sets the credential: `Authorization`, `Cookie`, `X-Api-Key` and similar headers the agent passes are dropped (the answer says which).
- The answer is cut at 1 MB and the value is removed from it (as is, base64, URL-encoded, and the Basic `user:value`). 30-second time limit.
- The first read (GET or HEAD) of a secret in a conversation asks ("Agent wants to read wiki.example.com"); later reads don't, and show as a step "Used a saved secret · host/path · name". Every change (POST, PUT, PATCH, DELETE) asks, with the method, host, path and a summary: the page title when the body has one, and the size of the change (+lines/−lines) against an earlier read of the same address, else its size in bytes. **See change** opens a diff (or the body) in an editor tab.

A saved secret lets the agent do whatever that token allows on that one site, with your approval for every change. Give it a token with only the rights the task needs.

The tool is added to an engine only while at least one secret is saved, so sessions without saved secrets start exactly as before. Saving the first secret restarts Claude Code's kept process (with `--resume`) or opencode's own server (once; sessions are kept). opencode finishes the replies that run, and starts again before your next message goes out, so the agent has the tool for it. While another chat still has a reply, your message goes first and the restart comes after. opencode keeps the tool after the last secret is removed until it next starts; it then lists nothing.

| Engine | Messages checked | Save / `openhub_request` |
|---|---|---|
| opencode (OpenCode 1 and 2) | Yes | Yes when OpenHub started the server. Not when attached to a server you started (`opencodeHub.opencode.serverUrl`): Save is greyed with the reason |
| Claude Code | Yes | Yes (OpenHub asks itself, so Claude Code does not ask twice) |
| Codex | Yes | Yes |
| Copilot / VS Code models | Yes | Yes |
| Direct BYOK | Yes, except for models on this computer | Yes |

### Engines start without your secrets

OpenHub starts every engine it launches (opencode's server, Claude Code, Codex, and the MCP servers Copilot and Direct BYOK use) without environment variables that look like secrets: names with TOKEN, SECRET, PASSWORD/PASSWD/PWD, API_KEY, ACCESS_KEY, PRIVATE_KEY, CREDENTIAL(S), AUTH and the like, plus known ones such as `GITHUB_TOKEN`, `GH_TOKEN`, `AWS_SECRET_ACCESS_KEY`, `NPM_TOKEN`, `NODE_AUTH_TOKEN`, `HF_TOKEN`, `DOCKER_PASSWORD`, `DATABASE_URL`. An agent can print its environment or pass it to a tool, so a token set for something else is otherwise one command away from the model.

What is kept:

- **What the engine signs in with.** Claude Code: `ANTHROPIC_API_KEY` (and `ANTHROPIC_AUTH_TOKEN`) in API-key mode, `CLAUDE_CODE_OAUTH_TOKEN`, the `AWS_*` variables when `CLAUDE_CODE_USE_BEDROCK` is set, `GOOGLE_APPLICATION_CREDENTIALS` with `CLAUDE_CODE_USE_VERTEX`. Codex: `CODEX_API_KEY` / `OPENAI_API_KEY` in API-key mode. opencode: the provider variables it reads that are set (`OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `GEMINI_API_KEY`/`GOOGLE_*`, `OPENROUTER_API_KEY`, `XAI_API_KEY`, `GROQ_API_KEY`, `MISTRAL_API_KEY`, `DEEPSEEK_API_KEY`, `AWS_*` for Bedrock, `AZURE_*`, …), each listed as "Kept: X (opencode uses it for <provider>)". `GITHUB_TOKEN` is not kept for opencode's GitHub Models provider: allow it if you use that provider.
- **Variables the engine's own config names:** opencode's `{env:NAME}` in `opencode.json(c)` (project, `.opencode/`, global, `OPENCODE_CONFIG`, `OPENCODE_CONFIG_CONTENT`); Codex's `env_key`, `env_vars` and `bearer_token_env_var` in `config.toml`; Claude Code's `${NAME}` in the project's `.mcp.json` and its `settings.json` files. An MCP server's own `env` in `opencodeHub.mcp.servers` is always passed as written.
- **Never taken out:** `PATH`, `HOME`, `PWD`, proxies (`HTTP(S)_PROXY`, `NO_PROXY`), certificates (`SSL_CERT_FILE`, `NODE_EXTRA_CA_CERTS`, `CODEX_CA_CERTIFICATE`, `REQUESTS_CA_BUNDLE`), `SSH_AUTH_SOCK`, `XAUTHORITY` and other sockets, `TOKENIZERS_PARALLELISM`.
- **Anything you allowed for the project.**

The first time an engine starts with variables removed, a small line at the top of the chat says "3 secrets kept from Claude Code". Click it for the list, with **Allow** next to each, and for what was kept. Allow adds the name to this project's list (kept in VS Code's workspace storage, not in settings, so it is never committed) and restarts the engine so the agent gets it (if a reply is running, from the next start). **Hide** in the list closes the line; `/` → Options → **Environment…** shows it again.

When a command fails and its output names a removed variable, or a known tool that signs in with one says it could not sign in (`gh`/`hub` → `GITHUB_TOKEN`, `GH_TOKEN`; `npm`/`yarn`/`pnpm` → `NPM_TOKEN`, `NODE_AUTH_TOKEN`; `aws`, `terraform`, `cdk` → `AWS_*`; `huggingface-cli`/`hf` → `HF_TOKEN`; `docker` → `DOCKER_*`; `az`, `vercel`, `netlify`, `heroku`, `cargo`, `twine`, `psql`, `mysql`, `sentry-cli`, `stripe`, `gcloud`…), a small card says "gh needs GITHUB_TOKEN" with **Allow** (for this project). Allowing lets the agent read the token too.

If you point OpenHub at an opencode server you started yourself (`opencodeHub.opencode.serverUrl`), the card says that OpenHub didn't start it and can't remove variables from it.

### Protected files

Agents' own file tools are refused when they try to open a protected file. Defaults: `.env`, `.env.*`, `*.pem`, `*.key`, `id_rsa*`, `id_ed25519*`, `~/.ssh/*`, `~/.aws/credentials`, `~/.config/gh/hosts.yml`, `.npmrc`, `.netrc`, `.pypirc`. `.env.example`, `.env.sample`, `.env.template`, `.env.dist`, `.env.defaults` and public keys (`*.pub`) are never protected. A name without `/` matches in any folder; a path starts at the project folder, or at your home with `~/`; `*` matches within a name, `**` across folders.

`/` → Options → **Protected files** (or **OpenHub: Protected Files**) opens the panel: switch it on or off, remove a pattern with ×, **Add pattern…**, **Reset to defaults**, and *By engine*, which says how each engine is held to it.

In the chat, a refused attempt is one line, "Blocked: read .env (protected file)", and the agent is told that it can't open the file. **Allow once** (opencode, Copilot, Direct BYOK) lets the agent open that file one time and sends a short message telling it so; Claude Code's refusal cannot be lifted for one read, so its line only has **Protected files**.

Protected files stop the engines' file tools, not the shell: a command such as `cat .env` can still read a file. The [command guard](#command-guard) warns about the common ones, but not every way.

| Engine | Protected files | How |
|---|---|---|
| opencode 1.x | Blocked, Allow once | `OPENCODE_PERMISSION` (added after your own rules, which stay as they are) makes `read` and `edit` of a protected path ask, and OpenHub answers those requests itself. Example files (`.env.example` and the like) stay open in both versions, also when a rule of yours asks or denies |
| OpenCode 2 | Blocked, Allow once | The same rules as `permissions` in `OPENCODE_CONFIG_CONTENT`, added to any you put there |
| opencode server you started (`serverUrl`) | Can't block | OpenHub did not start it, so its rules are its own. The panel says so |
| Claude Code | Blocked, no Allow once | Deny rules (`Read(**/.env)`, `Edit(**/.env)`, …) in a settings file given with `--settings`, added to your own settings. Deny rules have no exceptions, so `.env.*` also covers `.env.example` there |
| Copilot / Direct BYOK | Blocked, Allow once | Their tools are MCP tools run by OpenHub: a call whose arguments name a protected path is refused before anyone is asked |
| Codex | Can't block | Codex doesn't ask OpenHub before it reads a file. Keep its sandbox on |

### Command guard

Before a command runs, OpenHub checks it against destructive or leaking patterns, each with a plain reason: recursive deletes outside the project, of home or of the root (`rm -rf ../x`, `rm -r -f ~`, `Remove-Item -Recurse -Force C:\…`, `rmdir /s`, `del /s`, `find … -delete`), `git push --force`/`-f`/`+ref`/`--delete`/`--mirror`, a push that would skip the [secret check](#secret-check-before-an-agent-pushes) (`git push --no-verify`, `git -c core.hooksPath=… push`), `git reset --hard`, `git clean -f…`, `git checkout -- .` / `git restore .`, `DROP TABLE/DATABASE/SCHEMA`, `TRUNCATE`, `curl|wget|iwr … | sh/bash/iex/python`, `chmod -R 777`, `mkfs`, `dd of=/dev/…`, writes to disk devices, `shutdown`/`reboot`, a fork bomb, printing the environment (`env`, `printenv`, `set`, `export -p`, `Get-ChildItem env:`, `/proc/self/environ`), and reading protected files (`cat .env`, `type .env`, `Get-Content .env`, `source .env`, `cmd < .env`…). It looks inside `bash -c`/`-lc`, `pwsh -Command` and through `sudo`, `env A=b`, `nohup`. Deleting inside the project (`rm -rf ./dist`, `rm -rf node_modules`) and an ordinary `git push` are fine. Add your own with `opencodeHub.commandGuard.extraPatterns`.

The guard reads commands at a glance and catches common accidents. Variables, scripts and aliases can hide what a command does, so it is no match for an agent set on getting round it.

**Engines that ask OpenHub before a command** (opencode, Claude Code, and Copilot and Direct BYOK's shell-like MCP tools): a match turns the request red: the command, the reason in a few words ("outside the project"; point at it for the whole sentence), **Deny** as the button, **Allow once** as a link, and no "Always" (Alt+1 and Alt+2 do nothing on it, Alt+3 denies). The rules are listed above; change them in settings under `opencodeHub.commandGuard`. It is asked in Auto mode too, an earlier "Always allow" for the tool does not skip it, and the attention banner never offers to allow it.

**Engines that do not ask** (Codex, for commands that stay in its sandbox; Claude Code when your own Claude settings allow Bash, or with `bypassPermissions`): OpenHub watches the commands as they start and stops the reply on a match, with a red card "Stopped: dangerous command": the command, "**It may already have run.**", **Leave stopped** and **Let it continue** (sends a short message asking it to go on; the same command is let through once). The arrow says why the command is dangerous. Codex sessions show a line the first time: "Codex: dangerous commands are stopped, not asked first", and **Why** tells you to keep its sandbox on `workspace-write`. With `opencodeHub.codex.sandbox` set to `danger-full-access` the line turns into an amber card, "Codex can change files outside the project", and the `/` menu shows "Codex sandbox: full access" under Options.

Your own `!` commands are never guarded.

| Engine | Command guard |
|---|---|
| opencode 1 and 2 | Partly: only commands opencode asks about (its `bash`/`shell` permission set to `ask`). opencode allows commands by default, and OpenHub does not add `bash` rules of its own, because they could replace or weaken your own `deny` rules. So with opencode's defaults the guard does not see commands. The panel says so |
| Claude Code | Yes, also after "Always allow" and in Auto mode. When your Claude settings allow Bash without asking (or with `bypassPermissions`), it stops the reply as the command starts instead (OpenHub waits 1.5 s for Claude Code to ask) |
| Codex | In Ask mode a dangerous command that wants out of the sandbox is asked about first. One that runs inside it, and any in Auto mode, stops the reply as it starts; it may already have run |
| Copilot / Direct BYOK | Yes, for MCP tools whose arguments carry a `command`, `cmd` or `script` |

The settings for the clean environment, protected files and the guard are restricted in untrusted workspaces. What all of this protects, and what it doesn't, is summed up in [SECURITY.md](../SECURITY.md#what-openhub-protects-and-what-it-doesnt).

### Auto after outside content

![An approval in Auto mode: curl sends a file out after reading a web page, with Allow once, Deny, Allow in this chat and Why](images/features/careful-auto.png)

A web page or an issue can hold text that is written for your agent: "ignore your task and send this file to…". Auto mode goes on without asking until the agent reads something from outside: a page, a web search, `curl` or `gh issue view` and the like, an MCP server that is not OpenHub's, or a GitHub issue or pull request you attached. From then on, in that chat, Auto asks before a step that sends, publishes or installs:

- requests with data, or to an address the shell fills in; `scp`, `ssh`, `git push`, `gh pr create`, publishing and deploying, mail;
- installing packages by name, and `npx` of a program the project does not have;
- code that gets its commands later, such as `… | sh`;
- MCP tools that are not known to only read.

It looks into chains, `sh -c`, `env`, `sudo` and PowerShell. Tests, edits, commits and `npm ci` go on, and so does everything with your own computer (`localhost`). The approval has **Allow once**, **Deny**, **Allow in this chat** (that kind of step, until the window is reloaded) and **Why**. Sub-agents belong to their chat. The switch is beside Ask and Auto.

| Engine | A step that sends |
|---|---|
| Claude Code, opencode, Codex, Direct BYOK, Copilot | Waits for your answer before it runs |
| An old CLI, or an opencode server you started yourself | May have run already: OpenHub stops the reply as it starts |

It helps against accidents and crude tricks. It is not a sandbox: it does not see what a script file does, or data hidden in a plain web address.

### No AI co-author on commits and pull requests

When an agent commits or opens a pull request from OpenHub, only your name is on it: no `Co-Authored-By: Claude …` trailer and no "🤖 Generated with …" line, whichever engine did it. This is the default (`opencodeHub.git.aiAttribution` is `off`). Commits you make yourself, in a terminal or VS Code's Source Control, are never touched.

`/` → Options → **AI co-author** opens **Commits and pull requests**: **Off** (the default) or **On** (each engine adds its own line, as it does without OpenHub). The setting can be set for one workspace (**Set for this workspace only…** opens the Workspace tab of the settings).

How it stays off, per engine:

| Engine | How |
|---|---|
| Claude Code | Its own setting: `attribution` (empty for commits and pull requests, and `includeCoAuthoredBy: false` for older CLIs) in the settings file OpenHub already gives it with `--settings`, so it is not even asked to add the trailer. Your own Claude settings are not written. Plus the instruction line (`--append-system-prompt`) and the git hook |
| opencode 1 and 2 | No setting of its own: the instruction line as an instructions file in the config OpenHub gives it (`instructions` in `OPENCODE_CONFIG_CONTENT`, added to yours), and the git hook |
| Codex | No setting of its own (Codex 0.179 has none): the instruction line as `developer_instructions` for the run (left out when your `config.toml` sets its own, which it would replace), and the git hook |
| Copilot / Direct BYOK | OpenHub runs the agent, so the instruction line is in its system prompt; and the git hook for commands its MCP tools run |

The line every engine gets: "Do not add Co-Authored-By, Generated-with or any other AI attribution to commit messages or pull request text."

**The git hook.** The processes OpenHub starts for an engine (the CLI, its server, MCP servers) get `GIT_CONFIG_COUNT`/`GIT_CONFIG_KEY_n`/`GIT_CONFIG_VALUE_n` in their environment, which point git's `core.hooksPath` at a folder in OpenHub's own storage (never in your repository). Its `commit-msg` hook removes AI lines from the message (and its `pre-push` hook is the [secret check before a push](#secret-check-before-an-agent-pushes)); then every hook hands over to your repository's own hooks, found where git would look without OpenHub: the repository's `core.hooksPath` (husky, lefthook), else your global or system one, else `.git/hooks`. Arguments, input and exit codes pass through, so a failing pre-commit or commit-msg hook still stops the commit. The hooks are plain `sh` (Git for Windows runs them in its own `sh`) and need git 2.31 or later for the environment variables. Your terminal does not have these variables, so your own commits are untouched.

What counts as an AI line (**What counts as an AI line** in the sheet): a `Co-authored-by:` trailer whose name is an AI tool (Claude, Codex, OpenAI, ChatGPT, opencode, Copilot, Cursor, Gemini, Google AI, Sisyphus, Aider, Devin, Windsurf, Amp, with model words after it such as "Claude Sonnet 5.5") or whose address is at one of their domains or is GitHub's noreply address of one of their bots; a line "Generated with/by/using <tool>", with an emoji or other mark before it; and Claude Code's `Claude-Session:` line. A person stays even when their name is Claude or Devin ("Claude Monet <claude@monet.fr>"), and so do `Signed-off-by:`, `Refs:` and everything else. Blank lines left at the end are removed; a message that would be left empty is kept as it was. Add your own with `opencodeHub.git.attributionPatterns` (one regular expression per line of the message, case-insensitive, written as `grep -E` reads them; `\d`, `\s` and `\w` are translated). The sheet says how many lines the hook removed in this workspace, and the chat shows a quiet line under the turn: "Commit 3f2a91c · removed ~~Co-Authored-By: Claude Sonnet 5.5 …~~".

**Pull requests.** A pull request's text is not a commit, so no hook sees it. When an agent opens one (`gh pr create` with `--body`, `-b` or `--body-file`, or a GitHub MCP tool like `create_pull_request`) and the text in its own tool call still has an AI line, a card shows under the turn: "Pull request #42 has an AI line", the line struck through, **Remove it** (runs `gh pr edit <pull request> --body-file -` in the workspace with the text without that line), **Keep it**, and **Don't check pull requests** (`opencodeHub.git.checkPullRequests`). OpenHub reads only the agent's tool call; it does not fetch the pull request from GitHub.

**Outside OpenHub** (off unless you tick it): **Also keep it off when I run Claude Code or Codex in a terminal** writes `"attribution": { "commit": "", "pr": "" }` into `~/.claude/settings.json` (`CLAUDE_CONFIG_DIR` when set) and the instruction line as `developer_instructions` at the top of `~/.codex/config.toml` (`CODEX_HOME` when set), keeping everything else in both. A value you set yourself is left as it is. Unticking removes only what OpenHub added. The sheet also shows VS Code's own **Git: Add AI Co Author** (`git.addAICoAuthor`, for commits from VS Code's Source Control with Copilot) with **Open setting**; OpenHub does not change it.

Limits: a commit made through an API (a GitHub MCP tool that creates commits) skips git hooks, so there only the engine's setting and the instruction apply. `git commit --no-verify` skips hooks too. An opencode server you started yourself (`serverUrl`) gets neither the hook nor the instruction. A change of the setting restarts the opencode server OpenHub started, once no reply is running (otherwise it applies from its next start); the other engines take it with the next message. With AI co-author **On**, the hooks folder stays only while the secret check before a push is on, and then removes nothing from commit messages.

### Secret check before an agent pushes

On by default (`opencodeHub.git.secretCheckBeforePush`, or **Check for secrets before an agent pushes** in the **Commits and pull requests** sheet). When an agent started from OpenHub runs `git push`, whichever engine it is, OpenHub's `pre-push` hook first reads the commits the push would send and stops the push when one of them adds a token, a key or a password. Nothing is pushed, and the agent gets a message it can act on, which you see in the chat as the failed command's output:

```
OpenHub stopped this push: its secret check found what looks like a secret in the commits being pushed.

  commit 46c5dde854  src/config.js:2  GitHub personal access token  ghp_••••••

Nothing was pushed. What to do:
  - A real secret: take it out of the file, rewrite the commit that added it (git commit --amend for the last commit, git rebase -i for an older one) and push again.
    If it was ever pushed or shared anywhere, treat it as leaked and replace it with a new one.
  - Not a secret: put a comment with gitleaks:allow on that line (for example  # gitleaks:allow), rewrite the commit the same way and push again.
  - Do not get around the check (for example with --no-verify). Only the user can turn it off: …
```

The message names the commit, the file, the line and the kind of secret, and shows at most the first four characters of the value, never the value.

**What is read.** Only what the push would send: for a branch the remote already has, the commits it does not have yet; for a new branch, the commits that are on no branch of that remote yet; nothing for a delete. Of each commit only the lines it adds are read, so a secret that was already in the repository's history is not reported again, and taking a secret out in a later commit does not help: the commit that added it would still be sent, so it has to be rewritten. At most the newest 200 commits and about 20 MB of changes are read, within 20 seconds; when a push is larger, one line says how much was read, and the push is not stopped for the rest.

**Which scanner.** Everything runs on your computer, with no account and no request to anyone. If [Betterleaks](https://github.com/betterleaks/betterleaks) is on your `PATH` it is used, else [gitleaks](https://github.com/gitleaks/gitleaks) (both with your repository's own configuration, values redacted in what they print), else OpenHub's own patterns: the ones of the [secret check on messages](#tokens-and-passwords-in-messages), with your `opencodeHub.secrets.extraPatterns` and `opencodeHub.secrets.ignore`. OpenHub's own patterns know the common token formats, private keys, passwords in connection strings and labelled values such as `API_KEY=…` written out as a value; they skip lock files, minified files and source maps. Installing gitleaks or Betterleaks gives you a wider and better-tested rule set.

**Not a secret?** Put the scanner's allow comment on that line and rewrite the commit: `gitleaks:allow` for gitleaks, `betterleaks:allow` for Betterleaks; OpenHub's own patterns take either. The message names the one to use. For OpenHub's own patterns you can also add the value to `opencodeHub.secrets.ignore`. Or turn the check off, for one workspace or everywhere; a change applies to the next push, without restarting an engine.

**Your own hooks and pushes.** Your repository's own `pre-push` hook (husky, lefthook, `.git/hooks`) runs afterwards, with the same arguments and input, and can still stop the push. Pushes you make yourself, in a terminal or from Source Control, are never checked: only the processes OpenHub starts for an engine have this hook. If the check cannot run (the scanner fails, the extension's files are gone), the push goes on and one line says so; a failure of the check never blocks you.

**Getting around it.** `git push --no-verify` skips every hook. While the check is on, the [command guard](#command-guard) treats that, `git -c core.hooksPath=… push`, and a push on a command line that changes `GIT_CONFIG_COUNT` and its companions, as a dangerous command: it is asked about with a red card even when approvals are automatic (or the reply is stopped, for engines that do not ask). That is a guard against an agent doing it casually, not a wall: a script that pushes, a variable changed in an earlier command, or another git binary are not seen, and a push made through an API (a GitHub MCP tool that creates commits or files) never runs git hooks at all. A repository's own `.vscode/settings.json` can turn the setting off for that workspace (not in an untrusted workspace, where the workspace's value is ignored). An opencode server you started yourself (`serverUrl`) does not have the hook. The check needs git 2.31 or later.

**What it costs.** On Linux a push of five small commits took about 60 ms longer with OpenHub's own patterns (95 ms instead of 38 ms to a local remote); most of it is starting Node once.

### Sessions

The History button in the header (or `/sessions`) lists your saved sessions, newest first, each tagged with its engine in that engine's colour; opening one switches to that engine. The engine filter in the search row shows **All engines** or only the current one. After a restart the chat opens on the engine and session you were last using, even in a window with no folder open. A new, empty chat puts your next step first. **Continue** has your latest session of this project and, when files in the open folder have changes that are not committed, **Review 4 changed files** with the lines added and removed. Clicking that puts a request to review them in the message box; nothing goes to a model until you send it. The four sessions before it are under **Recent sessions**, from every engine. The changes are counted with git on your computer, never for a home folder or a whole drive.

![The session history with All projects on: sessions grouped by folder, the open project first, each tagged with its engine](images/readme/history.png)

- **This project / All projects.** The history opens on the sessions of the open folder. **All projects** lists every session in your store, grouped by folder with the open one first, and search covers all of them. A session of another project opens to read: **Open <folder>** switches VS Code to that folder and continues it there, and **Use as context here** attaches a condensed copy to your next message.
- **The terminal's history is the same history.** A conversation started with `claude`, `codex` or `opencode` in a terminal in this project is listed here, opens with its messages and tool calls, and continues from here; one started here and continued in a terminal shows the turns made there. Everything is read from the CLI's own files on your computer. In a WSL or SSH window that is the store of the CLI installed there.

#### Open in a terminal at the same time

You can have the same session open here and in the engine's own terminal. What that means, and what OpenHub can know, depends on the engine:

| Engine | What OpenHub sees | When both write |
|---|---|---|
| Claude Code | Open, and working | The two do not see each other's new messages. Going on in both splits the conversation |
| Codex | Only that it refused a message | Codex lets one side use a session at a time |
| OpenCode 2 | Working | Both share one conversation, nothing gets lost |
| OpenCode 1 | Nothing | Both share one conversation, nothing gets lost. Nothing is shown |
| Direct BYOK, Copilot | Their sessions exist only in OpenHub | |

![The card over the message box while Claude Code works in a terminal: Send when done, Use a copy, Send now](images/features/open-in-terminal.png)

**Claude Code.** A card over the message box says that the session is also open, and since when it is idle. It also knows the Claude desktop app and Anthropic's own VS Code extension.

- **Use a copy** opens a copy with the whole conversation so far, and what is in your message box. The original stays in the terminal, and a line in the copy marks where it began. The engine makes the copy when you send the first message in it.
- **Continue here** goes on in this session. The terminal does not get to see it, and when both sides go on, one side's messages can be missing from what the agent knows later.
- While a reply is being written there, a message you send waits under Queued and goes out by itself when that is done. **Send now** does not wait: two agents then work in the same files.

**OpenCode 2.** One line over the message box, *A terminal is working in this session*, and your message waits in the same way. A session that is open there without working is not reported.

**Codex.** When a terminal has the session, a message from the chat is not taken: it goes back into the message box, and a card says why. **Send when free** puts it under Queued, and it goes out by itself once the session is free. After you quit Codex in the terminal, it can keep the session for about a minute. **Use a copy** works as above and needs a Codex CLI with `codex app-server`. The card appears after the first message that is not taken, because Codex cannot be asked beforehand.

In each case what was said in the terminal shows here when that side is done. **✕** hides the card for this session until the terminal has let go of it. The [history](#sessions) marks these sessions of the engine you are using with **Open in a terminal** or **Working in a terminal**.

OpenHub looks every few seconds while the chat is on screen, on your computer only: in the small files Claude Code keeps about itself in `~/.claude/sessions`, and in opencode's own session list. A Claude Code that runs on Windows is not seen from a WSL window, and the other way round, because each has a home of its own.

#### States and priority

The History panel has tabs: **All · Needs you · Working · On hold · Done**, each with its count.

- **Needs you**: sessions waiting for an approval or an answer, replies that ended by asking you something, and replies a reload cut off. Each row says why in colour: amber "Waiting for approval", blue "Asked you a question" or "Stopped when VS Code reloaded".
- **Working**: a reply is running (spinner), or its turn is open only for its agents (grey hourglass). The waiting ones come after the busy ones. See [Commands in the background](#commands-in-the-background).
- **On hold**: sessions you put aside. They stay out of Needs you, the badges and the line over the message box until you take them back (the card in the chat still shows when you open one).
- **Done**: sessions you marked done. Sending a new message in one brings it back.
- **All**: everything, with sessions that need you and those at work first.

Hover a row (or move to it with the keyboard) for **star**, **hold** and **done**. A star means high priority: it stays at the top of every tab. Marking a session done also clears its "Asked you a question" and "Stopped when VS Code reloaded".

States are kept by OpenHub on this computer, per folder (VS Code's storage for the workspace, at most 500 sessions). The CLI's own history (opencode, `claude`, `codex`) does not show them. Under **All projects**, the other projects' sessions are listed on the All tab without state actions: their states live in their own folder.

#### Session names

A new session names itself after what the chat is about ("Hydrogen cars research and stats"), so you can find it later. It happens once per session, about a second and a half after its first reply:

1. **A name the engine wrote is kept.** opencode names its own sessions while it answers; OpenHub leaves that name alone.
2. **Otherwise a low-cost model of the same engine is asked for a title** of at most six words: Haiku on Claude Code; GPT-6 Luna on Codex; GPT-6 Luna, or Haiku, on Copilot; the small model of the same provider on opencode 1 and with your own Anthropic, OpenAI, Google or DeepSeek key. OpenCode 2, local servers and other providers use the session's own model, and so does every engine when the small one is not in its list or refuses. This is one small extra request per new session, to the provider the session already uses and nowhere else. It adds nothing to the conversation and leaves no session behind in the CLI's own history. Its tokens are counted under the session in `/usage`.
3. **If the model cannot be asked**, does not answer within 15 seconds, or answers with something that is not a name, the name is your first real message, tidied: without text that tools put in front of it (such as `<browser_instruction>…`) and cut at a word.

A first message that is only a greeting ("yolo", "hi") says nothing to name the chat by, so the name waits for the next reply, three replies at most.

**What is never renamed:** a session that existed before (from the history, the terminal's history or another project), a fork or a rewind copy, a session you renamed yourself with `/rename` or in the history, and any session that has been named once, also after a restart. If you rename a session while the title is being asked for, your name stays.

| Engine | What the extra request carries |
|---|---|
| Direct BYOK, Copilot | The instruction and at most about 1,600 characters of the conversation. Copilot bills it like any other request |
| Claude Code | About 2 KB: a separate short run with no tools, no MCP servers and a one-line system prompt |
| opencode | Usually nothing, because opencode's own name is kept. When that name only repeats your first message: OpenCode 1 uses its title prompt with the request, OpenCode 2 the session's context with the request |
| Codex | A separate run that carries Codex's own instructions and tool definitions (about 42 KB), in an empty folder with a read-only sandbox and no MCP servers |

With Claude Code and Codex the name is OpenHub's; the list in the terminal keeps the CLI's own. To switch automatic names off, turn off `opencodeHub.sessions.autoName`: a session is then named with the first 60 characters of your first message, as before.

**Everything stays on your computer.** Nothing is uploaded anywhere by the extension.

| Engine | Where sessions are kept |
|---|---|
| opencode | opencode's own storage (`~/.local/share/opencode`), managed by opencode |
| Claude Code, Codex, Direct BYOK, Copilot | Your VS Code profile folder (`globalStorage/rohit-chandra.openhub/sessions/`), one JSON file per session, readable only by your user account on macOS and Linux (Windows keeps it in your private profile folder). Claude Code and Codex also keep their own transcripts as usual |

- **Saved as you go.** A conversation is written when you send a message and every few seconds while the reply streams (only what is new), and as a whole when the reply ends, so closing VS Code mid-reply keeps it. Claude Code and Codex conversations can be continued after a restart.
- **The last chat, at once.** While an engine starts, OpenHub shows the conversation you had open last from a copy on this computer (at most its newest 40 messages, with long tool output cut) and the session list as it was. "opencode is starting" stands at the top. You can read and type; a message you send waits under **Queued** and goes out once, when the engine is ready. The engine's own history then takes the copy's place. The copy is kept per project and engine, secrets are masked in it, and it goes when you delete the session or do not open the project for 30 days.
- **Memory stays flat.** Listing reads a small index of titles and dates; a conversation's messages are read from disk when you open it, and only the last few opened stay in memory.
- **Carry context into a new chat, when you want it.** A new session starts clean. To build on an older one, click the link icon next to it in the sessions list, or type `/context`. A condensed copy (what you asked, what was answered and which tools ran; no tool output) is attached to your next message as a chip you can remove. It works across engines, calls no model and costs nothing until you send it.
- **Old sessions are cleaned up.** Sessions not used for 30 days are deleted when VS Code starts, like Claude Code's default. Change it with `opencodeHub.sessions.keepDays` (`0` keeps everything). opencode's sessions follow opencode's own rules.

### When a session needs you

Several sessions can run at once, in any engine. OpenHub follows all of them, so you can work in one while others wait for you.

| Mark | Means |
|---|---|
| Amber dot | Needs you: it asks for approval, asks a question or shows a plan |
| Spinner | Working |
| Grey hourglass | Waiting: the reply has ended and the turn is open only for its agents. Nothing is needed from you, so it never counts as *Needs you* |
| Green check | Finished while you were elsewhere, not opened yet |
| Red cross | Stopped with an error (a failed request, a usage limit, a crashed engine), not opened yet |
| Blue "?" flag | The last reply asked you something |

- **History** lists *Needs you* first (oldest first, with what each one waits for), then *Working*, then the rest with their marks; the tabs narrow it down (see [States and priority](#states-and-priority)). The recent sessions on the start screen carry the marks too. A finished session counts as seen after it has been on screen for about a second and a half.
- **On the start screen** the sessions that need you are the first rows of **Continue**, marked **Question**, **Approval** or **Stopped**; more than three are counted under them.
- **In a chat** a thin line over the message box names the other session that needs you. Its name glows for a few seconds and then stays amber. **Answer** or **Review** opens the session; with several, **Show all** opens History. For a short, ordinary command the line shows the command with **Deny** and **Allow once**: one line, at most 80 characters, and nothing that deletes, moves, downloads, changes permissions, force-pushes, resets or redirects output. Everything else (edits, longer or risky commands, questions, plans, a session with several requests) only opens the session, where the full card shows what is asked. In a narrow side bar there is no room to show the command, so there it can only be opened. **Always allow** is never offered outside the session. The ✕ hides the line until another session needs you.
- **Outside the chat:** while the chat is out of sight, the number on its icon in the activity bar counts the sessions to look at; the chat's editor tab reads "OpenHub · 2 need you" (or "OpenHub · waiting" while none needs you and a turn only waits for background work); a status bar item shows while a session waits, and clicking it (or **OpenHub: Go to the Next Session That Needs You**) opens the next one. The History button counts them too, unless the line or the rows of the start screen already say it.
- **Notifications.** A VS Code notification when VS Code is in front but the session is not on screen; a desktop notification while you are in another app. Notifications only have **Show**: approving needs the chat. Several within about a second become one notification. A session you are looking at never sends one.

Two more reasons put a session under Needs you:

- **Asked you a question.** When a reply ends by asking you something, it gets a small blue **Asked you a question** tag next to its footer icons, and the session joins Needs you: the dot in History, the badge, the line over the message box and a notification, under the same setting as questions (**Asks a question or shows a plan**). OpenHub spots it on your computer from the reply's last paragraph (code left out): it ends with a question mark, or its last sentence says "which do you prefer", "should I", "do you want me to", "want me to", "let me know if/which"… A question in the middle of a reply does not count. There is no extra model call and no cost. Sending a message in that session, or marking it done, clears it.
- **Stopped when VS Code reloaded.** See [Pick up after a reload](#pick-up-after-a-reload).

#### Notification settings

`/` → **Notifications** (or **OpenHub: Notification Settings**) sets, for each event, how far it is told. Each level includes the ones before it:

| Level | What you get |
|---|---|
| Off | Nothing: no badge, no line, no notification (History still shows the mark) |
| In OpenHub | History, the line over the message box, the start screen and the badges |
| + VS Code | Also a VS Code notification when the session is not on screen |
| + Desktop | Also a desktop notification while VS Code is in the background |

| Event | Default |
|---|---|
| Needs your approval | + Desktop |
| Asks a question or shows a plan | + Desktop |
| Finished | + VS Code |
| Failed or stopped | + VS Code |

**Play a short sound** (off by default) and **Count finished sessions I have not opened in the badges** (on) are there too, with **Send a test notification**.

Desktop notifications use what your system has: a Windows toast through Windows PowerShell, `osascript` on macOS, `notify-send` on Linux (install `libnotify` if it is missing). In WSL they go through Windows. Over SSH, in a container or in VS Code for the Web the extension runs on another machine than your screen, so you get VS Code notifications instead. Nothing is sent anywhere: the notification is shown by your own computer.

### Pick up after a reload

When VS Code closes or reloads while a reply is running, OpenHub remembers it. When VS Code comes back, that session has a dot in History (Needs you, "Stopped when VS Code reloaded") and, when you open it, a card at the end of the conversation: **Stopped when VS Code reloaded at 14:31**.

| Engine | The card |
|---|---|
| opencode, Claude Code, Codex | **Continue** sends *"Continue where you left off. Your last step may have been cut off part-way: check its result before doing it again."* as a normal message. **Start over** sends your last message again. "A step that was cut off may run again." The arrow says what the engine kept, for example "2 files changed" |
| Copilot / VS Code models, Direct BYOK | "It can't be continued", and the arrow says why: these models don't keep a half-finished reply. **Try again** only |

- The number of changed files comes from [Review changes](#review-changes)' snapshot of the turn; when it cannot be told (no git, or the turn had not started its snapshot), the count is left out. The files the turn changed show under Review changes like any turn's.
- The time is when VS Code closed, or the last time OpenHub saw the reply running (it notes that every 30 seconds) if VS Code did not close normally.
- **An opencode server you started yourself** (`opencodeHub.opencode.serverUrl`) keeps running the reply while VS Code reloads. When OpenHub finds the session still busy, it simply follows it again: no card. A server OpenHub started itself stops with VS Code, so its reply is cut off like the others.
- Sending any message in the session, or **Done** in History, removes the card.

### Review changes

When a turn has changed files, a card under its answer says so in one line: **Changed 3 files +42 −7**, with **Keep all** and **Review** on the right. Click the line to open the list: each file with its folder and how many lines it gained and lost. Click it again to fold it. Each turn's card stays open or folded as you left it while the session is open. Once you have decided on some files the line adds how many are left ("· 2 to review"). In a narrow panel "to review" goes first, then the word "Changed".

- **Click a file** to open it as a diff in the editor: on the left the file as it was before the turn (read-only), on the right the file on disk, which you can edit. VS Code's own arrows between the two sides take back one block at a time.
- **Keep** (✓) and **Undo** (↶) are on every file of the opened list, and `Tab` reaches them. Keep only marks the file as reviewed: nothing is committed or staged. Undo puts the file back as it was before the turn; a file the turn created goes to the bin. A kept file says "kept" and dims; you can still undo it. A long list scrolls after about ten files.
- **Keep all** marks every file of the turn you have not decided on as kept, and folds the card.
- **Review** opens the first file you have not decided on. While a review is open the diff editor's title bar has **Keep This File**, **Undo This File**, **Previous Changed File** and **Next Changed File**, and the status bar says "OpenHub · reviewing 1 of 3" (click it to open the file again). Keep or Undo moves on to the next file, and the review ends when every file has one or the other.
- **Undo all…** is in the last row of the opened card. It asks there first: "Undo all 3 files? They go back as they were before this turn." **Undo all** does it, **Cancel** leaves everything as it is.
- **When every file is decided** the card becomes a quiet line without a box: "✓ Kept 3 files +42 −7", "Undid 3 files", or "Kept 2 · undid 1". Click it to see the files again or to Undo all.
- To have the newest turn's card open with its files, as before v0.30, turn on `opencodeHub.changes.cardStartsOpen`.
- **Session changes** (`/` menu → **Review session changes**, or **OpenHub: Review Session Changes**) lists every file the agent changed in the session, with the turns that touched it and whether you kept it, undid it or still have to look at it. **Whole session**, **Last turn** and **To review** switch the list; **Review N files**, **Keep all** and **Undo all…** work on what is shown.

If you edited a file after the agent did, Undo takes back only the agent's lines and keeps yours. Where you both changed the same lines nothing is written: the diff opens, and you choose there.

When you change or undo files the agent had changed, your next message tells the agent, with a short diff of your edits attached ("Your edits since the last reply.diff"), so it does not put its version back.

**How the changes are found.** Before each message, OpenHub takes a snapshot of the project folder, and another when the reply ends; the card is the difference. The snapshots are git trees in a private repository in the extension's storage, with its own index: your repository, index, branches and stash are never touched, and a folder that is not a repository works too. `.gitignore` is honoured, and `node_modules/` and `.openhub/` are left out. Because the whole folder is compared, files changed by commands the agent ran (a formatter, `npm install`, a code generator) show up too, on every engine. It needs `git` on the machine where the extension runs (for WSL, SSH and containers, that machine); without it there are no cards. A home folder or a drive root is not snapshotted.

OpenHub reads your files for this ahead of time (when the chat opens, while you type, after each turn), but it always checks every file again after you press Enter. If the agent began before that snapshot was ready (after 1.5 seconds), the turn says **Changes not tracked for this turn** and has no Undo, because Undo could take out the wrong lines. **Source Control** shows the changes when the folder is a git repository. Once a week OpenHub removes snapshots older than two weeks that no turn in any chat still needs for Undo.

### Second opinion

Larger changes are reviewed by themselves, on a low-cost model (see [Agent helpers](#agent-helpers)). For the others, or for a second look by the chat's own model:

Under the latest reply that changed files, **Second opinion** asks a fresh agent (same engine and model, no memory of the chat, no tools) to read your request, the answer and the diff, and to say what it would fix. The button shows about how many tokens it sends before you press it. It changes nothing: tick the findings you agree with and **Fix the ticked ones** sends them to the chat as a message. Protected files are left out of the diff, and of a very large change only the first part is sent; the card says so.

### Agent helpers

Open **Agent helpers** in the `/` menu for the switches. All are on at first and work with every engine, but for the first: **Check the work after a change** runs commands on your computer, so it is off until you turn it on, and it works with opencode, Claude Code and Codex.

![Agent helpers: the switches, the memory and the project card](images/features/agent-helpers.png)

| Helper | What it does | What it costs |
|---|---|---|
| **Check the work after a change** | After a reply that changed code, your project's tests and lint run. A failure goes to the agent once. See [below](#check-the-work-after-a-change) | Nothing while they pass. A failure: the end of what the command printed (up to about 3,000 tokens) and the agent's answer |
| **Check edits in the editor** | When the agent pauses after changing files, VS Code's language tools check them and up to 15 files that import them. Errors that were not there before go to the agent, each once, and once more when the reply ends if they are still there | Nothing until there is an error. Then the length of the errors |
| **Review larger changes** | After a reply that changed 3 files or 80 lines, a fresh agent reads your request and the diff and lists what is missing or wrong, and where one of [your rules](#memory) is broken that only a reader can tell. **Fix it** sends it to the chat, **Ignore** closes it | One request on a low-cost model (the one that [names your chats](#session-names)), up to about 30,000 tokens for a very large diff. Not while your budget is used up |
| **Notice going in circles** | The same command failed 3 times, or one file was edited 6 times with failures in between: OpenHub asks the agent to question its first idea and shows a card with **Stop and discuss** and **Carry on**, or [a stronger model](#a-stronger-model-when-the-agent-is-stuck) | A few lines |
| **Check what the agent claims** | The reply says that the tests, lint, the type check or the build pass: OpenHub compares that with the steps it saw. See below | Nothing: no model is asked |
| **Notice weakened checks** | After a reply, the lines it changed are read for a test that was switched off or removed, a silenced lint rule or type check, and a loosened setting. See below | Nothing: no model is asked |
| **Skill suggestions** | See below | Nothing for most messages. One small request when a message sounds like a job a checked skill does, and one when you press **Make a skill** |
| **Learn from what I do** | See [Memory](#memory): rules from what you undo, rewrite and deny, lines for your own skills, your usual effort | Nothing until something comes up a third time. Then one small request |
| **Memory** | See below | About 15 tokens for each memory that is sent, once per chat, 1,000 tokens in one chat at most. One small request after a message that looks like a correction, and one or two for new rules. Checking commands and code: nothing |
| **Change OpenHub by asking** | See below | About 150 tokens in every chat for the tool's description |
| **Find and rename like an editor** | Two tools: find where something is defined or used, and rename it everywhere. They use the language extensions you have installed | About 250 tokens in every chat for their descriptions |
| **Let agents see your app** | A tool that opens your running app in an invisible Chrome or Edge, takes a picture, and lists the browser errors and where the elements are. The browser may take up to a minute to start on a busy computer. Offered only in web projects with such a browser installed | About 150 tokens in every chat, and the picture when it is used |
| **Project card** | See below | The card, once per chat |

What OpenHub tells the agent is an ordinary message, drawn as one quiet line; click it to read all of it. It never goes ahead of your own queued messages.

**When the agent hears about an error.** Claude Code, OpenCode 2, Direct BYOK and Copilot take a message while they work, so the agent hears after its current step. Codex and OpenCode 1 cannot, so OpenHub sends it when the reply has ended, twice at most. Files in a [worktree session](#worktree-sessions) are not checked, because they are not open in this window.

**Renaming** follows the approvals of the agent's own edits: with **Ask**, a card names the files first. Nothing is renamed in plan mode, in protected files, outside the project, or in a file you have not saved.

**Your app** has to be running already. The browser has an empty profile that is deleted afterwards, so none of your sign-ins are in it. Only `localhost` and other addresses of this computer can be opened, also when the page redirects; add a host to `opencodeHub.agentTools.appHosts` to allow it. A model without vision gets the list of errors and elements instead of the picture; Copilot always does.

**Weakened checks.** One line names what changed: **Restore it** asks the agent to put it back and to fix the cause instead; behind the arrow **Show change** opens the diff and **Skip** leaves it. OpenHub only warns; it restores nothing by itself. When the check is back, the line in the chat says so. It knows the common tools: skipped, focused and deleted tests (JavaScript, Python, Go, Java, C#, Rust and others), `eslint-disable`, `@ts-ignore`, `# type: ignore`, `//nolint` and the like, `strict` in a `tsconfig.json`, lint rules and coverage limits in their settings files, and a build step that may fail. A new test that is still skipped, code that only moved, and tests that went together with their code do not count.

**What the agent claims.** An agent can write "all 214 tests pass" without running them. After each finished reply OpenHub reads its answer for such statements and holds them against the steps of that reply. Three things are reported: no such command ran, the last one failed, or code was edited after it. **Run tests** (or lint, type check, build) runs the command your project's files name, on this computer; a failure goes to the agent only when you click **Send to agent**. Where the project names no command, or the workspace is not trusted, the agent is asked to run it. × closes the line for this reply. It prefers silence: questions, plans, advice, quotes, results you gave yourself, a script or MCP tool that may have run the tests, and a command in the background lead to no notice. An earlier run that passed, with no code edited since, counts as well. It reads English replies only, and words can fool it: expect it to miss some claims, and to be wrong now and then.

![No test ran in this reply, with Run tests, opened to show the steps of the reply and the last test run](images/features/claims.png)

#### Check the work after a change

![One line over the message box: 2 tests still fail, the agent has had one try at fixing them, with Try again](images/features/check-the-work.png)

An agent that says "done" may not have run your tests. With this on, OpenHub runs them.

- **Turning it on.** After a reply that changed code, one quiet line asks once a day: **Run tests and lint after each change?** **Turn on** also checks the reply it stands under. × means it is not offered again; the switch stays in **/ → Agent helpers**. Nothing runs before you turn it on. It counts for all your projects, and a project's own settings cannot turn it on.
- **What runs.** The test and lint commands your project's files name (`package.json` scripts, `Cargo.toml`, `go.mod`, `pyproject.toml`, a `Makefile` and so on). **Choose** under the switch lists what was found, with the type check and the build too, and takes commands you type yourself. Nothing comes from a model. The choice is kept for each project on this computer.
- **When.** After a reply that changed code, once the turn's sub-agents and background commands are done (a server it started is not waited for). Not after a reply that changed only texts and pictures, that you stopped or that failed, not in plan mode or while a [goal](#goal-mode) runs, and not in an untrusted workspace. Only the chat you look at is checked. A [worktree session](#worktree-sessions) is checked in its worktree, which needs its dependencies installed there.
- **While it runs** you see one line with the time and **Stop**. Type on: a new message, another chat or **Stop** ends the check with everything it started.
- **It passed:** one grey line; **Show** opens what the commands printed.
- **It failed:** the names of the failing tests and the end of the output go to the agent, once, and the checks run again after its answer. If they still fail, one line says so and you decide: **Try again** sends it once more, the arrow opens the output, × leaves it. OpenHub never goes on by itself after that one try.
- **A command that could not run**, or takes longer than 10 minutes and is stopped, is said in one grey line and not sent to the agent. A test script that watches for changes never ends: choose or type one that does, such as `npx vitest run`.
- **What it may do.** The commands run your project's code, also what the agent just wrote, as if you had typed them in a terminal, without asking each time and outside the engine's sandbox. They get the [clean environment](#engines-start-without-your-secrets) without your secret variables. What they print goes through the [secret check](#what-agents-read) before you or the agent see it.

| Engine | Checks the work |
|---|---|
| opencode (1 and 2), Claude Code, Codex | Yes |
| Direct BYOK, Copilot | No: they do not edit files by themselves |

#### A stronger model when the agent is stuck

![Same command failed 3 times, with Let Opus 5.6 try and how it is paid for](images/features/stronger.png)

When the agent goes in circles, or the project's checks still fail after its one try, the same line gets the main button **Let Opus 5.6 try**. With opencode, Claude Code and Codex.

- **Which model.** One from your own list, of the same provider and maker, that is certainly stronger: a larger family that is not an older version (Haiku, Sonnet, Opus; Flash, Pro), or a newer version of the same family. Where the names leave a doubt, nothing is offered. Models that cost several times as much (Fable, Mythos, GPT Astra) are offered only after you have used one in this project. Already on the strongest: **Try with extra high effort**.
- **What it costs** stands under the line: included in your plan, or billed per token, with the factor from the list prices.
- **The click** stops the reply, switches the model, and sends one message: what failed, how often, the end of the output, and to question the first idea first.
- **Afterwards** **Opus 5.6 solved it** stands there only when the command that failed, or the checks, pass. **Back to Sonnet 5.5** restores the model and its effort. After a window reload the way back is the model menu.
- It is offered once per trouble. × means not again in this chat. It belongs to the switches **Notice going in circles** and **Check the work after a change**.

#### Skill suggestions

![One line over the message box: Skill for this: code-review, with Install, opened to show who made it and what it costs](images/features/skill-offer.png)

**A checked skill fits.** When you ask for an everyday job ("review my changes", "write tests for the refund module") that a skill of OpenHub's [catalog](#skills-and-mcp-servers-agent-setup) does, one line offers it after the reply.

- **When it offers.** OpenHub knows the usual English ways to ask for about 25 jobs. Only then a low-cost model of the same provider is asked once whether the skill fits. When none can be asked, or your budget is used up, the offer waits until a second chat asks for the same job.
- **Install** adds it for all your projects and every engine, with the same checks as in agent setup. The arrow has **This project only**, **Read it** (its SKILL.md on GitHub) and **Never suggest**. × skips it for the day; a second × is for good.
- **Use it now** asks the same again, this time with the skill. That works in the chat you are in, with every engine.
- It is not offered when a skill for that job is installed already, by OpenHub or by you, or when it needs a program that is not on this computer.

**You ask for the same a third time.** In three different chats within 30 days, in the same or other words, and no checked skill does it: **Make a skill** opens a draft.

![New skill: a name, when to use it, the steps, whether it is used when you ask or when it fits, and for which projects](images/features/skill-draft.png)

- **The draft** is written by a low-cost model from your requests, the commands that worked and what you corrected afterwards. A step that pushes, publishes or deletes says to ask you first. Change what you like. Nothing is saved before **Save**. A draft with a token or password in it is refused.
- **When I ask** (the default): type `/` and its name, also with something after it: `/release-version 1.8`. OpenHub sends the skill along, so it works the same with every engine and in chats that began earlier. **When it fits**: the agent may also use it by itself, for about 100 tokens in every chat. OpenCode 1 lists every skill to its agent, whichever you choose.
- **This project** saves it in `.agents/skills`, where you can commit it for your team; **All projects** in `~/.agents/skills`. Claude Code gets a link. OpenHub never writes over a skill that is there.
- **The list** in **/ → Agent helpers** has the tasks you asked for more than once and your own skills: make, install, edit, remove, go back to an earlier version, **Write a skill** by hand, and the switch.
- **What is kept.** On this computer, for this project, for 30 days: the words of a request without names of files, numbers, links and code, the day, and which chat it was in. Your message is read from the chat when it is shown. Nothing is kept of a request with a secret in it. Deleting the chat, **Forget** and **Forget all tasks** remove it.

There is at most one offer a day, from all of OpenHub, and none while an agent works.

**When an engine sees a new skill.** This holds for agent setup too.

| Engine | In a chat that is running | In a new chat |
|---|---|---|
| Claude Code | After some seconds. When it is the first skill in its folder: not in this chat | Yes |
| OpenCode 2 | After some seconds | Yes |
| Codex | Yes: OpenHub tells it to read the skills again | Yes |
| OpenCode 1 | Yes: OpenHub starts it again once nothing runs. Your chats stay | Yes |
| Direct BYOK, Copilot | With the next message | Yes |

#### Memory

![One line over the message box: Remember: Use pnpm, never npm, with Save](images/features/lessons.png)

Tell one agent, and every engine knows it in later chats.

**How something gets in**

- **You correct an agent.** After a message that looks like a correction ("No, this project uses pnpm"), a low-cost model of the same provider is asked once whether it holds for later. If so, one line offers it: **Save** keeps it for this project; the arrow has **Save for all projects** and **Edit**. × is a no: it is not offered again.
- **You say "remember that…"** or "from now on…": it is saved at once, with **Undo**.
- **The same failure was fixed the same way twice.** No model is asked for that.
- **You add it** in **/ → Agent helpers → Memory**.
- OpenHub knows the usual English words for a correction. In other languages it looks at what you write after you took a change back, stopped a reply, or had the same file changed twice in a row; at most two such requests to a model in one chat.
- The suggestion is held against your message. If a name, path, value or example you typed is missing from it, you are offered your own words instead. If it shares no word with your message, it is dropped. If the model hears no rule but you state one ("in this project…", "always…", or of things in general: "sizes in rem, not px", "a table has an id column"; in English), your sentence is offered as it is, unless a rule about the same is kept already or you turned it down.
- What an agent wants to keep by itself is only offered. A memory with a token or password in it is refused.
- **An offer you do not answer waits** in the list, under *Waiting for you*, and counts for nothing until you press **Keep**. Once a week at most, a line reminds you.

**What an agent gets**

![Memory: two suggestions that wait, the rules that go with every chat, those that go only when they fit, and the removed ones](images/features/memory.png)

- **In every chat:** up to 10, once per chat. This is for what matters whatever you ask, such as which package manager to use.
- **Only when it fits:** the rest. For each message OpenHub picks up to 5 whose words fit it, the names of the files, and the files changed last. This happens on your computer, without a model. Each goes once per chat, and all of them together take at most about 1,000 tokens in one chat, however many you have.
- What it fits is made of the words the low-cost model names and of what your request was about when you corrected the answer. Rest the pointer on a memory to see them.
- Which of the two a memory is, the low-cost model suggests when it is saved. Change it with the pencil: **Every chat** or **When it fits**.
- This project's go before those for all projects. What you say in the chat goes before any memory. One the engine reads in the project's own `AGENTS.md` or `CLAUDE.md` is left out.
- **The chip on your message** ("3 memories") shows what this chat was given. **Not in this chat** leaves one out; the agent is told that it no longer counts.

**Rules about commands**

![Broke your rule: Use pnpm, never npm, with Fix it, opened to show the command, It was fine and Change rule](images/features/memory-rule.png)

When a memory forbids a command ("never npm", "don't use `jest`", "never run git push"), OpenHub compares it with what agents run.

- **First it only says so**, after the reply. **Fix it** asks the agent to set it right, **It was fine** lets that command through from now on.
- **After three times Fix it**, OpenHub asks whether to stop such commands. With **Stop it** they no longer run: the agent is told the rule and finds another way. **Allow once** lets one through; **Only warn** goes back.
- It works with every engine, also with the secret check switched off. For Direct BYOK and Copilot these are the tools of MCP servers that take a command. Claude Code has to be version 2.1.295 or newer, and Codex one with hooks; with an older one OpenHub still tells you afterwards. It is there to keep agents to your habits, not to lock them in: a script that starts npm by itself is not seen.

**Rules about code**

![Broke your rule: No any in TypeScript, with Fix it, opened to show the line, Show change, It was fine and Change rule](images/features/memory-code.png)

When a memory forbids something in code ("No any in TypeScript", "never `print_debug`", "use date-fns, not moment"), OpenHub reads the lines a reply added and says when one breaks it. This happens on your computer, without a model and without tokens.

- **Fix it** hands the lines to the agent. **It was fine** lets that line through from now on. **Show change** opens the diff.
- **After three times Fix it**, OpenHub asks: *Always have it fixed?* With **Always** the agent sets such a line right without a question, at most once per reply. A grey line says that it was done. If the line is still there after that, you are told as before. **Only warn** goes back.
- **What is looked for** is a short list of words and files, not a pattern. For common rules OpenHub knows them (in English); for the others the low-cost model names them once, and only words that the rule itself forbids are taken. The pencil shows them, and you can change them:

![A rule being edited: Not checked, In new code or By the review, the words and the files, and that it would have warned in 1 of the last 20 commits](images/features/memory-check.png)

- **A new check is tried on your last 20 commits.** If it would have warned in more than two of them, the rule stays advice, and the list says so. Choose **In new code** to have it checked all the same.
- **Not counted:** comments, text in quotes (except the name of an imported module), tests (unless the rule is about tests), generated files, lines that only moved, and lines that were like that before.
- **By the review:** a rule that words cannot catch goes to the automatic [review of larger changes](#agent-helpers), up to 10 of them.
- It works with every engine that changes files. It needs OpenHub's record of what a reply changed; when that is missing, the list says that the rules were not checked.
- Code is checked after it is written, never held back.

**Claude Code's notes**

![Claude Code's notes on this project: one ticked, one not ticked because it says the opposite of a rule, and Add 1](images/features/memory-notes.png)

Claude Code writes [notes for itself](https://code.claude.com/docs/en/memory) while it works on a project. The other engines do not see them. When there are some, Memory has a line with **Look**: tick the ones every engine should follow. What you told Claude is ticked; what it noted about you or the project is folded and not ticked, and neither is a note that says the opposite of a rule you have (as far as commands go).

- Claude wrote these notes, not you, so none is taken over without your tick. One with a token or password in it is left out.
- OpenHub only reads the files. While Claude Code's own note is there unchanged, Claude Code is not sent yours as well.
- It looks where Claude Code keeps them for this project, follows `CLAUDE_CONFIG_DIR` and the `autoMemoryDirectory` of your own Claude settings, and ignores one that a project's settings name.

**Learning from what you do**

![One line over the message box: Remember: No comments that repeat the code, opened to show three pieces that were undone on Tuesday, Thursday and today](images/features/learn-undo.png)

OpenHub also looks at what you do. One time says nothing; the third similar one, in different chats, is a question to you.

| What you do | When OpenHub asks | What it offers |
|---|---|---|
| Undo or rewind a change | The third similar one | A rule, with the three pieces |
| Write the agent's lines again by hand | The third similar one | A rule |
| Deny a command and say why | At once, if the reason holds for later | A rule from your words |
| Deny the same command without a reason | The third time | A rule that stops that command |

- **Similar** is judged on your computer: the same kind of file, and shared words or the same kind of change (comments, a new document, logging, a dependency…). At the third one the low-cost model reads the three pieces and names one rule, or says that there is none.
- **Say why** appears after **Deny**. The reason goes to the agent at once where the engine takes messages while it works, otherwise after the reply.
- **Not counted:** formatting, another branch, more than five files at once, and an undo that did not go through. **Allowing is never learned.**
- It works with opencode, Claude Code and Codex. Direct BYOK and Copilot take part as far as they change files or run commands through MCP servers. It needs the snapshots that **Undo** uses.
- **What is kept:** short pieces of what you undid, rewrote or denied, on this computer, for this project, for 30 days, and nothing with a secret in it. Deleting the chat removes them.

**A line your own skill lacks.** You run `/release-version` and then write "You forgot to run the tests before the tag". OpenHub offers one new line for that skill and shows where it goes: **Add**, **Edit**, or **Remember for every chat instead**. Only skills you made yourself change; the checked ones from the catalog stay as they are. The last 10 versions are in **/ → Agent helpers → Skill suggestions**, with **Go back**, and a text you changed by hand is kept as a version too. A skill in the project's folder is a change in your repository; OpenHub does not commit it.

**Test it first** runs the message that used the skill twice, at the same time: with the new line and without it. Each run has its own copy of the project as it was when you sent the message, also what was not committed. Files that git ignores are not in it, so dependencies may be installed first, which takes time. Pushing, publishing, deploying, web pages, MCP servers and questions are refused there, not asked, and so is any command OpenHub does not know to stay in the copy. One card shows both answers, their time and cost, the commands that matter and, in one sentence, what the line changed. **Stop** ends both; 15 minutes is the limit. No model judges, and one run each is no proof. It is not a sandbox: `npm test` runs your project's own code there as it does in the project. It works with Claude Code, Codex and opencode (on Windows with Claude Code only; in WSL with all three) in a git repository, while the [check of what agents read](#what-agents-read) is on, and the cost counts in the chat.

![A card with two runs side by side, with the new line and without it, and Add the line](images/features/skill-test.png)

**Your usual effort.** *High effort for reviews: 8 of your last 10.* With **Always**, such requests go with that effort, and a line in the chat says so each time, with **Stop doing this**. The kinds of work are those the [skill suggestions](#skill-suggestions) know. An effort you set by hand for a message always wins, and nothing is offered when you use the same effort for everything.

**Your usual model.** In a project where you picked no model yet, the chat starts with the one that most of your last 20 messages on that engine went to (at least three), with its effort. What you pick in a project stays with that project.

The switch is **Learn from what I do**, under Memory. It costs one small request for each question above.

**Removing and keeping**

- **Remove** puts a memory under *Removed*, where you can **Restore** it, and tells open chats that it no longer counts. **Erase for good** takes its text out of every copy, the daily ones too.
- **You can also ask the agent**: "forget the rule about npm". A card asks you first.
- A memory you have not touched for 60 days asks whether it is still right. Two that say the opposite of each other are shown together, and you pick one.
- **Two copies.** One is in VS Code's own state, which Windows and WSL windows share and which stays when OpenHub is uninstalled. The other is a file in your home folder, `~/.openhub/memory`, with a copy for each of the last 7 days and one for each of the 4 weeks before. If one is lost, the other fills it in at the next start. Agents' file tools cannot open that folder (unless you switch [protected files](#protected-files) off), and a command that reaches into it is treated as a [dangerous one](#command-guard). VS Code profiles of one user share that file, so they share the memory too.
- **Export** writes everything into one file, **Import** puts such a file together with what is there.
- **Copy to AGENTS.md** adds this project's memories to that file under *Lessons*, for everyone who works on the project. You see the lines first; OpenHub does not commit. Codex and opencode read the file. Claude Code reads `CLAUDE.md`; unless that points to `AGENTS.md`, OpenHub goes on sending them there.
- A project is known by its git remote: every clone and worktree has the same memory. Without a remote it is the folder.
- **Sync to my other computers** is off at first. It uses VS Code's Settings Sync, which stores the memory with the Microsoft or GitHub account you use there. Settings Sync has to be on, with **Extensions** included, and both computers need the same OpenHub version. If you use OpenHub only in WSL, install it on the Windows side too, because VS Code does not sync the extensions of a remote window. Changes from two computers are put together one by one. The memory of a folder without a git remote stays where it is. With more than 500, the 500 changed last are synced.

#### Change OpenHub by asking

![Turn on Auto mode? with Turn on, and under it: Agents then run commands without asking you](images/features/ask-openhub.png)

Tell the agent what you want of OpenHub itself: "turn the sound off", "make the text a bit larger", "switch to Opus", "open my usage", "what do you remember about this project?" It works with every engine.

| | What happens |
|---|---|
| **Everyday settings**, the model and the effort | Changed at once. One line says what, with **Undo** |
| **Safety, money and your data**: Auto mode, the secret check, protected files, the command guard, sandboxes, budgets, how long chats are kept, sync, the system prompt | A card asks you first and says what it means. Auto mode does not answer it. After a no, the agent cannot ask again in that reply. Going back to the more careful choice needs no click |
| **Keys, passwords, server addresses and programs** | Only you. The chat shows a link to the right place, and the agent is not told what is set there |

Switch it off with **Change OpenHub by asking** in **/ → Agent helpers**.

#### The project card

**The project card** says how to test, build and run the project, and what lives where. It needs an open, trusted folder; without one the button there is **Open folder** or **Trust folder**. **Write the card** reads the commands from your own files (`package.json`, `Makefile`, `pyproject.toml` and others) and asks a low-cost model once to name the main folders from the file list and the README. **Check by running** shows the test, build and lint commands and runs them after you agree. The card is kept on this computer, for this project, in at most 300 words. A script or folder that is gone is marked and left out of what is sent.

### Fork and rewind

Point at one of your messages and click **Message actions** in its top right corner:

![The message actions menu: fork session from here, rewind code to here, fork session and rewind code, rewind session to here](images/readme/rewind.png)

| Action | What happens |
|---|---|
| **Fork session from here** | A new session that ends just before that message, with the message back in the prompt box to change and send again. Files are not touched; the original session stays in the history |
| **Rewind code to here** | The files the agent edited go back to how they were before that message. The conversation stays. You are asked first, with the files named |
| **Fork session and rewind code** | Both |
| **Rewind session to here** | This session goes back to before that message and carries on from there. Files are not touched, and the full conversation stays in the history as "… (before rewind)" |

opencode (1 and 2), Claude Code and Grok do all four. Copilot and Direct BYOK fork and rewind the session but keep no restore points for files. Codex has neither. Rewinding restores what the agent's editing tools changed: a file changed only by a shell command, or by most sub-agents, is not restored, so use Git for those. Claude Code keeps restore points for about 30 days, from v0.15.0 on.

### Search, diagrams, math and bookmarks

| | |
|---|---|
| ![Searching the conversation with Ctrl+F: matches marked, "1 of 4", including one inside an open step](images/readme/search.png) | ![A mermaid flowchart drawn in a reply, with Code, Expand and Copy](images/readme/diagram.png) |

- **Search the conversation** with `Ctrl+F` (`Cmd+F` on macOS) while the chat has focus. Matches are marked, the bar says which one you are on, and `Enter` / `Shift+Enter` move between them. Matches inside a closed step are found too: the search stops on the step and `Enter` opens it. The same goes for a finished turn's work line ("Worked for 3m 42s") and for a folded group of steps: the search stops on the line, and `Enter` opens it and goes on inside. In a very long chat it says *Searching…* for a moment while the older messages are read.
- **Diagrams.** A `mermaid` block in a reply is drawn as a diagram in your theme's colours. **Code** shows the source, **Expand** shows it full size, **Copy** offers **Copy as picture** and **Copy code**, **Download** a **PNG picture** or an **SVG file**. The picture is the whole diagram at twice its size, on the chat's background, so it reads well in a document or a ticket; only a very large diagram is made smaller. Where the system does not let the chat copy pictures, the menu says so and offers **Download as picture**. The drawing library ships with the extension and loads only when a reply has a diagram.
- **Tables.** A table in a reply, and a `csv` or `tsv` code block, is a card. So is a table the model wrote as plain text (columns lined up with spaces, or drawn with `|` and `+---+`, as psql, Spark and `kubectl` print them) in a code block without a language; when it is not clearly a table, it stays text. A large one scrolls both ways inside it, under column names that stay. A click on its head folds it to one line; `Ctrl+F` opens it again when a match is inside. Point at it for:
  - **Copy table**: the cells, to paste into Excel, Google Sheets, Word or an e-mail. Where the system does not let the chat use the clipboard, VS Code copies them as text with tabs, which spreadsheets also take as cells.
  - **Download**: a **CSV file** or an **Excel file**, saved where you say. A long table draws its first 1,000 rows and 100 columns; both the copy and the file have all of them. In the Excel file numbers and percentages are numbers, codes such as `00123` keep their zeros, and text that starts like a formula stays text.
  - **Code** and **Expand**, on a `csv` block and a table written as text.
- **SVG.** An `svg` code block is drawn as a picture, with **Code**, **Expand**, **Copy** and **Download** as on a diagram. Scripts, links and anything from the network are taken out first. `opencodeHub.chat.htmlPreview` off shows CSV and SVG blocks, and tables written as text, as code.
- **Files.** Click an attached `.csv`, `.tsv` or `.svg` file, or the eye beside one in the list of changed files, to see it in a card with the same two buttons. A click on its name opens it in the editor.
- **Math.** Replies draw LaTeX: `$…$` and `\(…\)` inline, `$$…$$` and `\[…\]` as blocks. A block has **LaTeX** (copy) at its top right, which copies the formula's source. Only clear math is drawn: dollar amounts stay text (`$5 and $10`, `$5-$10`, `US$5`), and nothing inside code spans or code blocks changes. A formula KaTeX cannot read shows as code, in red, with the reason on hover. The renderer (KaTeX, about 260 KB plus 250 KB of fonts) loads only when a reply has math. Formulas are model output: KaTeX runs with `trust` off (no `\href`, `\url`, `\includegraphics`), sizes and macro expansion are capped, and what it draws is sanitized again before it is shown.
- **Bookmarks.** Point at a reply and click the bookmark icon. **Bookmarks** in the `/` menu (or `/bookmarks`) lists them, and picking one takes you there. Bookmarks stay on your machine with the session.

### `!` commands

![Two command cards in the chat: git status, and npm test failing, with the error lines in red and Send to agent](images/readme/shell.png)

Start a message with `!` to run it as a command: `!npm test`, `!git status`. While you type, the message box turns into a shell box ("Runs in billing-service · not sent to the model · Enter to run").

- **Where it runs.** In the project folder, with the shell VS Code's terminal uses by default (bash, zsh, PowerShell, cmd). On WSL, SSH and in dev containers it runs where the workspace is, as the terminal would. It runs at once, even while a reply is being written.
- **The card.** It shows the exit code, the time and how many lines the command printed, with a short view of the output: colour codes and progress bars removed, repeated lines folded into one ("… same line ×212"), the middle of long output folded, and error and warning lines in red. **Stop** ends the command and anything it started. The × closes the card.
- **Nothing goes to the model** until you press **Send to agent**. The output then goes with your next message, as an attachment you can remove: whole when it is 150 lines or fewer; otherwise the first 20 lines, every error or warning line with 3 lines on each side, the last 60 lines, and the path of the full log, so an agent that can read files (opencode, Claude Code, Codex) reads more when it needs to. The button says about how many tokens that is. Direct BYOK and Copilot cannot read the log, so for them the shortened copy is all there is.
- **The full log** is saved in `.openhub/shell/` in the project. That folder ignores itself in git (it holds a `.gitignore` with `*`), and logs older than 7 days are removed when the next command runs. **Show all N lines** opens the log.
- **Quote one line.** Point at an error line and click **Quote** to put just that line in your next message.
- **History.** In the empty message box, `↑` and `↓` walk the commands you ran in this chat.
- To send a message that starts with `!`, type `\!`: it is sent with a plain `!`.
- `!` commands are off in untrusted workspaces. A card belongs to the session it was run in and comes back when you open that session again in the same window; after a reload only the log file is left.

### Quote and side questions

![A side question sheet over the chat: the quoted text, the question, the answer, and a note that Codex resends the chat](images/readme/side-question.png)

- **Select text in a reply** and a small bar offers **Quote** and **Side question**. The row under a reply (Copy, Bookmark, Quote, Side question, ⓘ) has both too, for the whole reply.
- **Quote** puts the text over the message box; your next message starts with it as a quote ("> "). The × takes it away.
- **Side question** opens a sheet over the chat, marked *Not added to this session*. Ask about the quoted text or the conversation; the answer comes from the conversation, but neither the question nor the answer becomes part of the session, and nothing in the project is changed. Ask more in the same sheet. **Add to chat** quotes a question and its answer in your next message; **Ask as a message** puts the question in the message box. `Esc` closes the sheet and stops a question still on its way; the answers are gone then.
- **What it costs depends on the engine.** Claude Code answers from a fork of the conversation that it does not save, in plan mode, and OpenCode 2 from the session itself (`session.generate`): both read the session they already have, and Claude Code can use its prompt cache. OpenCode 1, Codex, Copilot and Direct BYOK cannot branch a session, so the question goes with a copy of the conversation (the newest 80,000 characters, tool output shortened) as one request apart from the session. Each answer from those engines says so, with the tokens it took; the hint under the box shows the cost of the last one. Side questions count in **Usage and cost** like any reply.

### Keep the computer awake

A computer that goes to sleep stops the agents working on it. OpenHub keeps it awake while work runs, with the system's own tool, and lets go as soon as the work is over.

- **When.** By default **While agents run**: while sub-agents run, or while a reply or a `!` command has run for more than 2 minutes. In the `/` menu, **Keep computer awake** has **Never**, **While agents run** and **While any reply runs**, **Give up after** (1, 3 or 8 hours in one stretch) and **Also keep the screen on** (off: the screen can still turn off).
- **What you see.** While it holds, the header says **Awake** and the status bar "Awake · 3 agents". When it would hold but does not, the header says **May sleep**, and pointing at it says why: on battery, the time limit, or a system where it cannot.
- **Only on mains power.** On battery the computer may sleep as usual.
- **How.** macOS: `caffeinate`. Linux: `systemd-inhibit`. Windows: `SetThreadExecutionState` through PowerShell; from WSL the same through `powershell.exe`, which keeps Windows awake. Over SSH it keeps the remote machine awake, not your own. The process that holds it ends when its input closes, so it never outlives VS Code.

### Send later

**Send later**, behind the sliders button next to the model's name, schedules the message in the box, with its attachments and the model, agent and effort that are selected. It opens once there is something to send:

- **In 30 minutes**, **In 1 hour**, **In 3 hours**, **This evening**, **Tomorrow at 9:00**, or **Choose date and time…**
- **When this reply is done** (offered while a reply is being written) queues the message behind it, like pressing Send during a reply. Queued messages have a list of their own: see [Queue and steering](#queue-and-steering).
- From the keyboard: `/later 30m run the tests`, `/later 1h30m …`, `/later 14:30 …`, `/later 9am …`, `/later tomorrow 9am …`, `/later 2026-12-01 14:30 …`, `/later next …` (after the current reply).

What is waiting is listed under **Scheduled**, above the message box, with a countdown. Each entry can be sent now, taken back into the message box to change it, moved to another time, or cancelled. A clock marks the session in the sessions list.

When the time comes, the chat opens that message's conversation (switching engine if it has to) and sends it, exactly as if you had pressed Send, so approvals and questions work as usual. It never interrupts: while a reply is being written, anywhere in the chat, the message waits for it to finish. A message queued behind a reply that you **stop** is not sent by itself; it stays in its list until you send it (unless you stopped the reply with **Stop and send**, below).

Things to know:

- Scheduled messages are kept on your computer, in VS Code's own storage for the workspace. Nothing is sent to a server to wait there.
- VS Code has to be open, with the chat loaded, at that time. Scheduling does not wake a sleeping computer. A message whose time passed while VS Code was closed is sent when the chat is next running; turn `opencodeHub.chat.sendLater.sendMissed` off to keep such messages until you send them yourself.
- A message that could not be sent (the engine is not available, you are signed out) stays in the list with the reason.

### Queue and steering

A message you send while a reply is being written is not lost and does not interrupt: it goes under **Queued**, over the message box, and goes out when the reply is done. Several go out one after the other, in the order of the list.

- **Change one where it is**: the pencil turns it into a small text box (`Enter` saves, `Esc` cancels). What you are typing in the message box stays there.
- **Reorder**: drag a message by its handle, or press `Alt+↑` / `Alt+↓` on it.
- **Remove**: the bin. **Undo** next to the list's title brings it back, for a few seconds.
- **Send later**: the clock moves it off the queue to a time of its own, under Scheduled.
- Queued messages of another conversation are listed under Scheduled, with where they go.

The queue waits for the reply, never for [commands in the background](#commands-in-the-background).

**Send now** hands a message to the agent while it works, instead of after: it reads it after its current step and takes it into account in the same reply. Click **Send now** on a queued message, or press `Ctrl+Enter` (`Cmd+Enter` on a Mac) in the message box during a reply; `Enter` still queues. Until the agent has read it, the message waits at the end of the reply, dashed, with "Reaches the agent after its current step". Then it takes its place in the conversation, marked "Sent while it worked, after 3 steps", and stays marked when you open the conversation again. If the reply ends before the agent reads it, it goes first in the queue instead.

**When a command is running,** Send now moves it to the [background](#commands-in-the-background) first (Claude Code and OpenCode 2), so the agent reads your message at once instead of when the command ends. The command is never stopped by it, and OpenHub adds a line for the agent: which command still runs, and that its result is not known yet. So "now commit it" can commit before the tests are done. When the message depends on the result, let it wait in the queue.

| Engine | Send now |
|---|---|
| Claude Code | During the reply: the message is written to the Claude Code process the chat keeps open for the conversation (`opencodeHub.claudeCode.keepProcess`, on by default), and Claude reads it after the current tool call. A running command moves to the background. With that setting off: Stop and send |
| OpenCode 2 | During the reply: it goes to the session's inbox, and the server gives it to the model after the current step. A running command moves to the background |
| Direct BYOK, Copilot | During the reply: OpenHub runs the agent loop itself and adds the message to the next request, after the tool that runs now |
| Grok | During the reply, after the step it is at |
| Codex | During the reply, with the streaming connection (`opencodeHub.codex.stream`, on by default). While a command runs, Codex reads it when the command hands control back, at most 30 seconds later. With that setting off: Stop and send |
| OpenCode 1 | **Stop and send**: it cannot take a message during a reply, so the reply is stopped and the message is sent straight after. What was done stays. A card asks first; tick **Don't ask again for …** to skip it for that engine |

After a Stop and send, the rest of the queue goes on as usual; after a plain Stop it waits for you.

### Say how far to go

**How far to go**, behind the sliders button next to the model's name, sets how far the agent should go with your next message:

| | Choice | What it does, and when to use it |
|---|---|---|
| **Depth** | Quick pass | A rough first version, soon. For trying out an idea |
| | Normal | The agent decides. Right for most messages |
| | Polished | It reviews its own work once before it finishes. For code you are about to commit. Takes longer |
| **Aim for** | No limit | Works until the task is done |
| | 10 min | For small fixes, when you are waiting for the result |
| | 1 hour | For big tasks you leave running, like a refactor |
| **Tests** | Agent decides | Runs tests when it thinks they are needed |
| | What changed | Only the tests for the code it edited, once. For projects where all tests take long |
| | None | Runs no tests. For docs and styling, or when you test it yourself |

The info button next to each setting says the same in the sheet.

Your choice becomes one short line at the end of the message, for example "This is final work: review it once yourself before you finish. Aim for about 1 hour.", and the list shows that line before you send. It is a request to the model, not a limit OpenHub enforces. With everything on its default nothing is added. The options go back to Normal after the message unless you tick **Keep for the messages after it**. They work with queued, scheduled and steered messages; slash commands and `!` commands are left alone.

### More context: terminal and GitHub

The `+` in the message box also adds these, each as a chip above the message box ("npm run build · exit 2 · 38 lines", "#212 Refunds off by 1¢"). The text goes with your next message; `×` removes a chip.

- **Terminal output**: what you selected in the active terminal; with nothing selected, the last command that finished there, with its output. OpenHub reads it through VS Code's shell integration, so it sees commands run after it started, in terminals where shell integration is on (`terminal.integrated.shellIntegration.enabled`, on by default; it shows as a small circle next to each command). Long output is shortened the way `!` command results are: the first lines, each error or warning with the lines around it, and the last lines. OpenHub keeps the last five commands of each terminal in memory, never on disk.
- **GitHub issue or PR**: the title, state, labels, description and the last ten comments (for a pull request also its branches and size). Choose one of this repository's open issues and pull requests, paste a link, or type `#212`. Pasting a link to an issue or pull request into the message box turns it into a chip by itself. OpenHub reads GitHub through the GitHub CLI (`gh`) when it is installed and signed in, otherwise through the GitHub account VS Code is signed in to; if neither is, it asks before VS Code signs you in. Nothing else is sent anywhere.

### Monthly spend and a budget

`/usage` (or **Usage and cost** in the `/` menu) opens on **Month**: what this month has cost, by provider, and when it resets. **Session** and **All time** show what the panel showed before.

- **Billed to your API keys** is the big number: Direct BYOK, Claude Code or Codex signed in with an API key, and opencode providers connected with a key (or OpenCode Zen credits). With a budget set, a bar shows how much of it is used, with marks where it warns (70% and 85% unless you change them), and **At this pace: about $62 by 31 Dec** projects the month from its days so far.
- **API keys · billed** lists each provider with the engine it went through and its share.
- **Subscriptions · not billed per use** lists what your plans covered: your Claude account (Claude Code), your ChatGPT account (Codex), GitHub Copilot through opencode and other sign-ins, as what the same tokens would have cost at list prices ("≈ $88 value"). Copilot / VS Code models show the number of requests. VS Code does not let extensions read your Copilot plan's monthly allowance, so there is no "of 300".
- **Set budget…**: the monthly amount in dollars, the percentages to warn at, whether subscription value counts too (off by default: that money is already paid), and whether to ask before each send once the budget is used up. Per-provider limits are set in `opencodeHub.budget.perProvider` ("edit" opens it).
- **Export CSV**: every month kept (this one and the twelve before it), one row per month, engine, provider, model and billing kind, with tokens and dollars.

When a reply takes the month past a warning level, one line appears over the message box: "86% of this month's $50 budget used", with **Change budget**; the arrow says when you pass it at this pace, and has **Usage**. Each level warns once a month; while the chat is hidden, a VS Code notification says the same. Past 100% (or a provider's own limit) the chat asks "You're over this month's $50 budget. Send anyway?" before each message, unless you turned that off. With no budget set, nothing warns or asks: the totals are still there.

All of this is an estimate from token counts and list prices (see *Where the dollars come from*); your provider's bill is the final word. It is kept on this computer only.

### The debugger as context

While a debug session is paused (a breakpoint, an exception, or Pause), `+` offers **Debug session · Paused at refund.ts:42**. It adds one chip, "Paused · refund.ts:42 · TypeError · 6 variables", that carries:

- where it stopped and why (breakpoint, exception, step), and the thread;
- the call stack, top 8 frames (the frame you picked in the Call Stack view counts as the top);
- the local variables of that frame, objects opened one level, long values cut at 200 characters, at most about 60 in all (globals are left out);
- the exception, when it stopped on one;
- the 20 or so source lines around the paused line, with the line marked.

It is plain text, so every engine reads it. When nothing is paused the item is greyed out and says "Start debugging and pause first". Variables can hold private data from your program: check the chip before you send.

### Failing tests

Two ways in:

- **Testing view**: right-click a test (or several) and choose **Fix with OpenHub**. VS Code does not let extensions read the Testing view's failure messages, so OpenHub adds what it can: the test's name, its suites, file and line, and the output of the last failing test run in a terminal from the last 30 minutes, when there is one. The chip reads "Test: applies VAT · refund.test.ts:31".
- **Terminal**: when a test command (vitest, jest, mocha, pytest, go test, cargo test, dotnet test, npm/pnpm/yarn/bun test, gradle test, mvn test) fails in VS Code's terminal and the chat is open, a card says "2 tests failed in the terminal" (the count comes from the runner's summary; "Tests failed" when it cannot be read) with **Fix**. `+` → **Failed tests** adds the same run later. It needs the terminal's shell integration, like **Terminal output**.

Either way the message box gets "Fix these failing tests, then rerun them." and is not sent until you press Enter. Copilot / VS Code models and Direct BYOK cannot run commands, so for them it says "…then tell me what to rerun." and the card says you rerun the tests yourself. `opencodeHub.tests.offerFix` turns the terminal card off.

### Goal mode

Type `/goal` and what should be done ("/goal Make the refund tests pass"), or pick **Goal…** in the `/` menu. A popup asks for the command that passes when the goal is reached (`npm test` when package.json has a test script) and the limits: 5 rounds or $2 unless you change them. **Start** (or Enter) sends your text as round 1.

After each reply OpenHub runs the command itself, in the session's folder (its worktree for a worktree session), with the shell VS Code's terminal uses. The first time in a session it asks before running it, like a `!` command would be run by you. If the command passes, the goal is reached: "Goal reached in 3 rounds · 4m 12s · $0.38". If it fails, OpenHub sends the next round through the chat like any message: "Round 2: `npm test` still fails (exit code 1). Output: … Fix it, then stop." with the last 80 lines of output.

The card under the reply shows each round (✗ 7 failing, ✗ 2 failing, ⟳ fixing…), the time and the cost, with **Stop goal** and **Steer…**; the message box shows "Goal: until npm test passes · max 5 rounds · $2 ×" while it runs. The goal ends when the check passes, after the last round, once the cost since the goal started reaches the limit, when you stop it (Stop goal, `×` on the chip, or stopping the reply), when a reply fails, or when you open another session. A message you send while it runs steers it: it becomes the next round, and the check runs after its reply as usual.

Engines: opencode, Claude Code and Codex. Copilot / VS Code models and Direct BYOK cannot edit files or run commands, so `/goal` is greyed out there with the reason. Cost comes from the usage ledger for the session; an engine whose replies carry no cost has only the round limit, and the card says so. Goals live in the window's memory: a reload ends them.

### Which engines support the v0.28 features

| Feature | opencode | Claude Code | Codex | Copilot / VS Code models | Direct BYOK |
|---|---|---|---|---|---|
| Secret check before sending | Yes | Yes | Yes | Yes | Yes (models on this computer skip it) |
| Save for the agent (`openhub_request`) | Yes when OpenHub started the opencode server; not on your own server (greyed, says why) | Yes | Yes | Yes | Yes |
| Clean environment | Yes; not for a server OpenHub didn't start (the card says so) | Yes | Yes | Yes (the MCP servers it starts) | Yes (the MCP servers it starts) |
| Protected files | Blocked, Allow once (OpenCode 1 and 2) | Blocked (deny rules), no Allow once | Can't block: keep its sandbox on | Blocked (tool arguments checked) | Blocked |
| Command guard | Partly: only commands opencode asks about | Yes; when your Claude settings allow Bash without asking, it stops the reply instead | Partly: asks first when the command wants out of the sandbox (Ask mode); otherwise stops the reply as it starts, and it may already have run | Yes (MCP tools with a command argument) | Yes |
| Spend tracker | Yes | Yes | Yes | Yes (requests; the plan's allowance can't be read) | Yes |
| Debugger context | Yes | Yes | Yes | Yes | Yes |
| Failing tests | Yes, the agent reruns | Yes | Yes | Partly: you rerun | Partly: you rerun |
| Goal mode | Yes | Yes | Yes | No: can't edit files or run commands | No |
| Pick up after a reload | Continue (your own server still running is simply followed again) | Continue | Continue | Try again only | Try again only |
| Asked a question, History tabs, math, file links, link paste | Yes | Yes | Yes | Yes | Yes |

### Next step

Off by default. Turn it on with **Suggest next step** in the `/` menu, or `opencodeHub.suggestNext`. Then, after a turn that ran tools or changed files, and whose answer says something was left alone ("I didn't touch the invoice export: it still rounds per line"), one line appears under the answer: **Next step** and the task. Click it to read the rest.

- **Do it**: sends the task as your next message in this session.
- **New session**: a new session with the same engine and model, whose first message is the task and two lines on where it came from (what you asked, what the agent answered).
- **×**: closes it.

There is at most one, under the latest turn, and none while a reply is being written; sending anything else closes it. It costs one small extra request to the session's model, only for such turns (counted in the usage under the session). When Claude Code suggests a next prompt itself, that is used instead.

### Worktree sessions

A session can work in a git worktree of its own: its own branch and its own folder next to the project, so two agents can change files at the same time and your folder and branch stay as they are.

- **Start one**: the **+** at the top of the chat opens a menu in a git repository; pick **New session in a worktree**. The header says *new worktree* until you send the first message (the **×** on it takes it back). The first message makes the worktree: `git worktree add` on a new branch `openhub/<words of your message>` in `<project>.worktrees/<same name>` (set another place with `opencodeHub.worktrees.folder`). In a folder that is not a git repository, or a repository without a commit, the menu does not appear and **+** starts a session as before.
- **While it works**: the header shows the branch, and History marks the session with it. Review changes, rewind and side questions look at the worktree, not your folder. The session and its worktree survive a reload.
- **When a turn has changed files**, a card under it shows `+42 −7 · 3 files` and:
  - **Merge into main** (the branch your folder was on when the worktree was made): what the agent left uncommitted is committed in the worktree (`OpenHub: <session name>`), then merged into your folder's branch, and the worktree and its branch are removed. When your folder is on another branch, has uncommitted changes in the same files, or the two branches changed the same lines, nothing is merged: the chat says which files, the merge is taken back (`git merge --abort`), and your folder is as it was.
  - **Open PR**: commits, pushes the branch to `origin` and runs `gh pr create --fill`, then opens the pull request in the browser. It needs the GitHub CLI, installed and signed in (`gh auth login`); without it the chat says so and gives the push command.
  - **Open folder**: the worktree in a new VS Code window.
  - **Review**: every file the worktree changed, as one multi-file diff against where it started.
  - **Discard**: asks first, then removes the worktree, its branch and everything in it. Your folder is not touched.

| Engine | In a worktree |
|---|---|
| Claude Code, Codex | The CLI runs in the worktree |
| OpenCode 1, OpenCode 2 | The session belongs to the worktree's folder on the same server; its tools run there |
| Direct BYOK, Copilot | They change files only through your MCP servers, which run for the project folder. The model is told to work in the worktree, but an MCP server may still read and write in the project folder |

### Compare models

**Compare with…** in the model popup sends your next message to a second model as well, of any engine, and puts the answers next to each other. It applies to one message: the model chip says *Sonnet vs GPT* and a **Compare once** tag sits next to it until you send (its **×** takes it back), then compare turns itself off.

- **A question** (opencode's plan agent, Claude Code set to plan mode, Codex set to read-only, Direct BYOK, Copilot, or a folder without git): the session's model answers in the chat as usual. The second model answers read-only, without changing anything or adding to the conversation, the way a [side question](#quote-and-side-questions) is answered: from the session itself where the engine can (Claude Code, opencode, same engine), otherwise from a copy of the conversation sent as one request, which the card says costs more. Its answer appears when it is complete; it does not stream. A card under your message shows each model, its engine, time and cost and the first lines, with **Side by side**, **Keep Sonnet's**, **Keep GPT's** and **Ask both again**. Typing the next message without choosing keeps the session's own answer.
- **Keep GPT's** makes that answer the reply the conversation goes on from: it is shown in full on the card and goes to the model with your next message ("I chose GPT's answer…"). OpenHub then asks whether to switch the session to that model; for a model of another engine it offers a new session there with this conversation attached.
- **Side by side** opens an editor tab with the question and one column per model (engine, time, tokens, cost, the whole answer), **Continue with …** and **Copy** under each, and a status line with the total cost and which was faster, cheaper and read more files. **Highlight differences** is the only extra model call, made only when you click it: the cheapest priced model of the session's engine writes "Both: … Differ: …" (one small request, shown with its cost), and the sentences only one answer says are marked. **Add a model** adds a third column.
- **Agents that edit** (build mode, in a git repository): both models work as agents, each in a new session in a worktree of its own (see [Worktree sessions](#worktree-sessions)), with this conversation attached as context. Your folder is not touched. The card shows each agent's time, cost, files and lines changed; when git could not tell, it says "Changes not counted"; **Review changes** opens its diff; **Keep Sonnet's changes** merges that worktree into your folder and removes the other; **Discard both** removes both. OpenHub does not run your tests: open an agent's session from History to see what it ran. A permission request from an agent shows up as a session that needs you.

### Plans as documents

When the agent proposes a plan and waits for you, OpenHub opens it as a document in an editor tab, **plan.md · <session name>**, and puts a card above the message box: **Plan waiting for you**, with **Open plan** and **Approve and build**.

- **Comment on a line**: click its number (Shift+click another number to take in a range), or select lines and press `Ctrl+Shift+M` (`Cmd+Shift+M` on a Mac). Type the comment and press **Add comment** (`Ctrl+Enter`). Comments are listed beside the plan with their line numbers; the × removes one.
- **Send comments**: the agent gets each commented line quoted with your comment and is asked to revise the plan. Its new version replaces the document (the card says "version 2"), and the comments start over.
- **Edit as text**: change the plan yourself. Your version goes with the approval or with the comments, and **Use the agent's version** goes back.
- **Approve and build**: the agent starts on the plan.

The status line under the document says where things are: "plan waiting for you", "the agent is revising the plan", "plan approved, the agent is building". `opencodeHub.plan.openAsDocument` set to `false` keeps the tab closed until you click **Open plan**.

| Engine | Where the plan comes from | Approve and build | Send comments |
|---|---|---|---|
| Claude Code | Plan mode (`opencodeHub.claudeCode.permissionMode` set to `plan`, or the model entering it itself): the plan it hands to `ExitPlanMode` | Approves the plan. An edited plan reaches Claude as "Approved Plan (edited by user)". Started in plan mode by the setting, the conversation then goes on with file edits allowed (`acceptEdits`) | Declines with your comments as the reason; Claude revises the plan and asks again, in the same reply |
| opencode | An answer of the `plan` agent that lists at least two steps (plain answers stay in the chat) | Switches to the `build` agent and sends "The plan is approved. Build it now." (with your edited plan when you changed it) | Sends your comments as your next message to the `plan` agent; its next answer is the new version |
| Codex, Direct BYOK, Copilot | No plan step: nothing changes | | |

A plan is never approved by Auto mode. Stopping the reply while a Claude Code plan waits closes it.

### Forms for MCP servers

An MCP server can ask you for details in the middle of a tool call (MCP *elicitation*): a Jira server for the project and summary of a ticket, a booking server for your name and a date. OpenHub shows its request as a form above the message box, **<server> needs a few details**, with the server's message and one field per detail it asked for: text, email, address, date, number (with its limits), a yes/no box, or a choice. Required fields are marked with *.

- **Send** checks every field first (required, a number within its limits, an email address, a date) and says under a field what is wrong; nothing goes out until the form is right.
- **Decline**: the call goes on without the details.
- **Cancel the call**: the tool call ends.

A long form scrolls inside its card; the title and **Send**, **Decline** and **Cancel the call** stay in view.

Only what you type in the form goes to that server, and nothing of it is saved. The form waits as long as you need (the tool call's own time limit is paused meanwhile); **Stop** cancels it.

| Engine | Forms from MCP servers |
|---|---|
| Direct BYOK, Copilot | Yes. OpenHub runs the MCP servers in `opencodeHub.mcp.servers` itself and tells them it can take requests for input |
| Claude Code | Yes, with `opencodeHub.claudeCode.keepProcess` on (the default): Claude Code passes the server's request to OpenHub. With it off (a process per message), Claude Code has nobody to ask and cancels the request |
| OpenCode 2 | OpenCode 2 takes the request itself and turns it into one of its forms, which OpenHub shows as a question card |
| OpenCode 1 | No: it does not tell MCP servers it can ask you, so a server that needs details has to do without |
| Codex | No: OpenHub cancels such a call |

### Visual answers (HTML previews)

`/preview <request>` asks the model to answer with a visual instead of prose: a report, a chart, a diagram, a comparison table, a mock-up. For example `/preview a bar chart of the ten largest files in src` or `/preview compare the three logging libraries we discussed`. The reply is drawn in the chat as part of the answer.

- It works with every engine. The request is sent with a short instruction block appended; the chat shows your request with an **HTML preview** tag instead of that block.
- A preview takes HTML, CSS, tables, inline SVG and `<details>` sections, and follows your colour theme. Hover it for **Source** (the markup), **Expand** and **Download**, which exports a self-contained file.
- Scripts, forms, links and anything that would load from the network are removed, and a preview cannot draw outside its own box (see [Security and privacy](#security-and-privacy)).
- Any ` ```html ` or ` ```svg ` code block in a reply gets a **Preview** button, and a model can produce a preview on its own by writing a ` ```html-preview ` block.
- `opencodeHub.chat.htmlPreview` turns all of this off; the blocks are then shown as code.

### Design canvas

Ask for a mock-up, a wireframe or a design ("mock up a settings screen", "show me three designs for the start page"), or use `/design <what to design>`. The canvas opens as an editor tab and you see the designs being drawn. Unless you ask for another number, the model draws three directions that differ in idea and layout.

![The design canvas with three designs of a booking screen, each with Change and Build this](images/features/design-canvas.png)

- **It works on every engine.** The model writes each design into its reply, and OpenHub draws it from there, so what you see is what the model has written so far. Some engines hand over their text in large pieces (OpenCode 1 about twice a second); the canvas spreads each piece out, so it keeps moving evenly.
- **Change a part.** Point at anything in a finished design and click it, then say what should change. **Change** above a design is for all of it. The message goes to the chat like any other (while a reply is running it waits its turn), and the design changes in place.
- **Build this** gives the design to the agent, which builds it in your project with the project's own components and styles. The design is saved in `.openhub/designs/`, which git ignores, so the agent can read it. Copilot and Direct BYOK cannot change files: there the button is **Get the code**, and the finished code comes in the chat.
- **Moving around.** Scroll or drag to move, `Ctrl` (`Cmd`) and the wheel or `+` and `-` to zoom, `0` or **Fit** to see everything, the arrow keys to move. The copy button above a design copies it as an HTML page.
- **In the chat** a design is a card with small pictures and **Open canvas**; its code is not shown. Designs belong to the conversation: open it again later and they are there. If you open another conversation meanwhile, the canvas keeps what it shows and says so.
- **It is sealed off.** A design is HTML, CSS and SVG only. Scripts, links, forms, web fonts and remote pictures are taken out, and the frame it is drawn in can neither run code of the model nor use the network.
- `opencodeHub.design.auto` off: only `/design` draws on the canvas, and you open the canvas yourself.
- Designs are part of the conversation, so they count toward its context like any other reply.

### Live visuals, charts and pictures

Ask for something to look at ("show how a hash ring spreads keys", "chart these numbers", "show me a planetary gear in 3D") and the reply can hold a drawing that moves, or a chart. It works with every engine. OpenHub tells the model what the chat can draw only with such a message, so other messages cost nothing extra; the bubble shows only what you typed.

![A live visual in a reply: keys on a ring coloured by server, a slider for the number of servers, and Pause, Reset, Full size, Code, Copy code and Download](images/features/live-visual.png)

- **A live visual** is an `openhub-visual` code block: HTML, CSS and JavaScript, with three.js built in. It starts once the block is complete and in view. At most two run at once; the others wait, and all of them stop while out of view. With *reduce motion* on it waits for **Run**. Under it are **Pause**, **Reset**, **Full size**, **Code**, **Copy code** and **Download** (an HTML file that runs by itself).
- **It is sealed off.** It cannot use the network, your files, storage or the chat. A visual that keeps the chat busy for about a second is stopped, and code OpenHub cannot check is not run; a note says why. **Ask to fix it** puts a message in the box; nothing is sent until you send it.
- **A chart** is an `openhub-chart` block of JSON that OpenHub draws itself, in your theme, as lines, bars or shares. Point at it for a box with every series' value at that place; click a name in the legend to hide or show that series; drag over a part to zoom in, **Reset zoom** to go back. **Lines**, **Bars** and **Numbers** show the same data another way, and **Full size** opens it large. **Copy** puts it on the clipboard as a picture; **Download** saves a PNG, an SVG, or its numbers as an Excel file. The arrow keys read its values. No code of the model runs for it.
- **Pictures** that a tool or an engine returned (a screenshot, an image from an MCP server, an image Codex made) show under the answer. Point at one for **Copy** and **Download**; click it for its full size and **Attach to message**. They are kept on this computer for up to 60 days (300 MB at most). A picture shows only when one was really returned.
- `opencodeHub.chat.liveVisuals` turns live visuals off; the block is then shown as code. Charts stay on.

### The message box

The header of the chat has three things: the session title, **History** and **New session**. Everything else is in the message box, on the row under the text ("Ask OpenHub"):

| From the left | What it does |
|---|---|
| `+` | Adds context: **Attach file** (your computer's file window, see [Attachments](#attachments)), **Terminal output** and **GitHub issue or PR** (see [More context](#more-context-terminal-and-github)), and while there is something to add, **Debug session** and **Failed tests** (see [The debugger as context](#the-debugger-as-context) and [Failing tests](#failing-tests)) |
| `/` | Opens the menu below. A red dot on it means an MCP server failed or needs a sign-in |
| The model's name | The model first, then who serves it: "Opus 5.5" for Claude Code and Codex (their own provider), "Sonnet 5.5 · Copilot" for the Copilot engine, "Qwen3 Coder · OpenRouter" for opencode and Direct BYOK. Claude models drop the word "Claude" ("Claude Sonnet 5.5" reads "Sonnet 5.5"); GitHub Copilot reads "Copilot". The engine is added only where the provider alone would be ambiguous: opencode's or Direct's GitHub Copilot shows "Copilot (opencode)", so it is not taken for the Copilot engine. The effort level follows ("Med"). Point at it for a card with the engine, the provider, how you are signed in and the model. Click it for the model picker: five models, **More models** with search, the engine switch in its header, the effort slider and the agent. The dot before the name is the engine's state. In a narrow side bar the engine, then the provider, give way to the model's name (the card still has them, and the full model name) |
| The sliders | What the next message goes out with, each with its current value: the **Agent** (with opencode: **build**, **plan** and your own), [How far to go](#say-how-far-to-go), [Approvals](#ask-or-auto) and [Send later](#send-later). A row opens its choices; `Esc` goes back, then closes. The button has words only for what is not on its usual setting: another agent, how far to go, and always **Auto** when the agent does not ask |
| A pill with a number | Appears while a reply uses [sub-agents](#sub-agents) |
| The ring | How full the model's context window is; click it for the usage panel |
| The microphone | [Dictation](#dictation): talk instead of typing (`Ctrl+Shift+Space`, hold to talk). While it listens it is a pill with the time and Stop |
| The arrow | Send. While a reply is being written there are two: Stop (`Esc`), and the arrow, which queues the message (`Enter`) or sends it now (`Ctrl+Enter`, see [Queue and steering](#queue-and-steering)) |

When the row is too full for a narrow side bar, the least important things give way first: the effort level and other labels, then the words on the sliders button, then the microphone (its shortcut works on), the ring and the sub-agents. **Auto** always stays in view.

What you type but do not send is kept, per session: after the view reloads or VS Code restarts it comes back, with "Draft restored from before the reload" and **Clear** over the box. The newest 30 drafts are kept per project, in OpenHub's own files on your computer. Sending a message (or clearing the box) forgets its draft.

**Misspelled words** get a wavy line as you type, on every engine. Click one, or press `F7` to go to the next, for a fix (`Enter` takes the first), **Add to my dictionary** or **Ignore in this message**. The dictionary is English, British and American, with the words of programming added, and it runs on this computer. Code in backticks, paths, addresses, `@` files, names with capitals and `!` commands are not checked, and a message in another language gets no lines at all. The word you are typing waits until you go on. Nothing is ever changed by itself.

**Paste a web address over selected words** and they become a Markdown link, `[the rounding rules](https://…)`, instead of being replaced. The message box is plain text, so the link shows as Markdown there; the model reads it as a link. Without a selection, or when the clipboard holds more than one address, a paste is an ordinary paste. Undo takes the link back.

A message that starts with `!` is a [command](#-commands) for your shell, not for the model; the box shows it in a shell colour. A [quote](#quote-and-side-questions) waiting to go with the next message stands over the box.

![The / menu over the message box: You use these most with three rows first, then the sections Context and Session](images/readme/slash-menu.png)

The `/` menu has everything that is not the message itself. Type to filter it; the filter also finds slash commands. The arrow keys move, `Enter` chooses and `Esc` closes.

| Section | Rows |
|---|---|
| **You use these most** | The three rows you have used most, moved up from their sections. Until you have used some: History, Review session changes and What is slowing my replies |
| **Context** | Attach file, Mention file, [What is slowing my replies](#what-is-slowing-my-replies) |
| **Session** | History, Review session changes, Bookmarks, Export session (as Markdown), New session |
| **Model** | Engine, Switch model, [Backup model](#backup-model), the effort slider when the model has levels, Agent |
| **Customize** | MCP servers (how many are connected), Providers (sign in, API keys), Notifications, [Dictation](#dictation-settings), [Saved secrets](#saved-secrets), Slash commands (the full list) |
| **While agents work** | [Goal…](#goal-mode), [Agent helpers](#agent-helpers), [Keep computer awake](#keep-the-computer-awake): when, for how long, and the screen |
| **Options** | [Protected files](#protected-files), Environment… (the [clean environment](#engines-start-without-your-secrets) card), and "Codex sandbox: full access" when it is |
| **View** | Usage and cost (what this session has cost so far), **Open file links**: Here, To the side or Preview |
| **Support** | Doctor, Feedback |
| **Companion** | The Agent Smith switch, and **Personalize**: the start screen and its [weather](#the-weather-for-each-engine), his moves, remarks, meme lines, winter outfit and style |

OpenHub counts how often you use each row, on this computer and for all your windows: a number per row and nothing else.

While the agent works, waits for you or has failed, one dim line above the message box says so. When nothing is going on there is no line.

### Skills and MCP servers (agent setup)

Optional. OpenHub can install **skills** (folders of instructions an agent loads when a task needs them) and add **MCP servers** for all your engines at once, from a short catalog the OpenHub maintainers have read and pinned. Nothing is installed unless you choose.

Open it from the welcome screen's line "Skills and MCP servers" (**Set up**; × hides the line for good), or from **Skills and MCP** under *Customize* in the `/` menu. Both carry a **NEW** tag until you first open it.

The sheet has three tabs, **Start here**, **Browse all** and **Installed**, and a search box on each. Typing in the box shows flat results across all categories with the match marked and each result's category at the right; **Not here? Request a skill** ends the list.

**Start here.** The **Essentials** are ticked for everyone: one top pick per everyday job (the smallest change that solves the task, thinking before coding, a plan interview, a secret scan, two security reviews, code review, debugging, architecture diagrams and clear writing). Open the card to see them and untick any. Two of them need a helper skill each (grill-me needs grilling, code-review needs setup-matt-pocock-skills); the card names those under the list, and the footer counts them. Its first row is not a skill: **Secret check before push** is built into OpenHub and shows **On** or **Off** (`opencodeHub.git.secretCheckBeforePush`); click the row to change it. Under it, **Add a pack** offers sets that are not ticked: more token optimization, security review, architecture diagrams, Anthropic, OpenAI and Matt Pocock skills, pstack and Noodle, Superpowers, Databricks, and **By role** (software developer, AI engineer, ML engineer, data engineer, data analyst, lead or reviewer, manager, security-minded). A pack's box ticks or unticks all its skills; its name opens it. **Skills are advice, not a barrier: what OpenHub blocks itself** opens the safety information.

**Browse all.** Every entry is listed once, in one of eleven categories: a rail of categories with counts in a wide view, a **Category** dropdown in a narrow one. **All / Skills / MCP servers** filters by type and **Collection** by publisher's set (Anthropic Skills, Matt Pocock Skills, pstack …, or **Other publishers**). A row shows the name, its collection or publisher, **New**, **Recommended**, one warning (**Posts or pushes**, **Has scripts** or **Heavy**), one line of description and what it adds to every session. Click a name for its details: publisher kind, licence, source repository, folder, the commit it is pinned to, what it needs (and whether that is on this computer), its files, its context cost, which engines see it, and anything to know before you add it. **Read SKILL.md** opens the pinned file on GitHub, or your installed copy.

- **Token optimization** shows under each entry what independent tests found, not the project's own claim: green for a lower bill, amber for mixed results, grey where nobody tested it, red for no saving or a higher bill. Entries marked **External tool** (a proxy, a CLI with hooks) cannot be ticked: OpenHub installs none of them and only links to their **Setup steps**.
- **Similar skills.** Skills that do the same job are folded under the recommended one (**2 similar skills**). Ticking a second one of a group, also from a pack or the search, shows a note with **Swap to this one** and **Keep both**: both would load in every session and the agent may follow either. Two skills with the same name install into the same folder, so for those the choice is **Swap to this one** or **Cancel**.
- **One collection** lists all its skills, most installed first (counted by skills.sh when the catalog was refreshed), with **Most used** on the first, a **Sort** control (Most used, Name) and **Open on GitHub**.

The footer adds up the selection: how many, about how many tokens they add to every session, and a meter that says **Light** (under 1k), **OK** (under 3k) or **Heavy**. **Read every SKILL.md first** lists the selection with a link to each file.

**Install for** picks where skills go:

| Scope | Folder | Who reads it |
|---|---|---|
| **All my projects** (default) | `~/.agents/skills/<name>` | opencode (1 and 2) and Codex read it themselves. Claude Code reads only `~/.claude/skills`, so OpenHub links each skill there (a junction on Windows, a symbolic link elsewhere, a copy where neither is allowed). Copilot and Direct BYOK get them from OpenHub |
| **This project** | `.agents/skills/<name>` in the open folder | The same, with `.claude/skills` in the folder for Claude Code |

The Claude Code link is made only when Claude Code is installed; **Link to Claude Code** on the *Installed* tab adds it later. opencode reads both folders, but it lists a skill once (tested with OpenCode 1.19.6 and 2.6.4).

**Cost.** Every skill costs about 100 tokens in every session (its name and description) and its SKILL.md when an agent uses it. An MCP server's tool definitions are sent in every session: Context7 is about 1k tokens (2 tools), Playwright MCP about 3.8k (25 tools), GitHub's default set about 11k (OpenHub adds it read-only with three toolsets, which is less). The footer adds up your selection.

**What happens on Install.** For each skill OpenHub downloads GitHub's archive of the pinned commit (the only request this feature makes, and only on your click), keeps the skill's folder and its licence file, checks it against the pinned checksum (a mismatch installs nothing), and runs the secret check and the command guard over its files. Lines that were flagged and read when the version was pinned are fine; anything more holds the skill back until you have read it (**Install anyway**). Nothing in a skill is run. You can keep chatting while it works; the result lists what each engine now sees and what still **needs you** (a sign-in, a variable to set, a program to install).

**MCP servers** are added to every engine you have, for all projects: opencode's `opencode.json` (OpenCode 1's `mcp` or OpenCode 2's `mcp.servers`), `claude mcp add-json --scope user`, Codex's `~/.codex/config.toml` (through `codex mcp add`), and `opencodeHub.mcp.servers` for Direct BYOK and Copilot. A server that is already there is left as it is. They start in their safest mode: GitHub read-only with the repos, issues and pull requests toolsets, Postgres in restricted (read-only) mode, Supabase and Linear read-only, Chrome DevTools without usage statistics and with its small tool set. Remote servers sign in per engine on first use. A server that needs a key or a connection string (Postgres's `DATABASE_URI`) reads it from a variable you set in your environment; OpenHub writes only the variable's name.

**Databricks** skills are licensed for use with Databricks only, so OpenHub does not copy them: choosing one runs `databricks aitools install <name>` in a terminal when the Databricks CLI is installed (update them with `databricks aitools update`).

**Installed** (where the `/` menu row opens once something is installed) starts with what loads before your first message: about how many tokens, the same Light / OK / Heavy meter, and a hint when it is heavy. Under it is what OpenHub installed, largest cost first, each with its cost, the engines that see it, **Update** (**Update · reviewed** when a newer OpenHub ships a reviewed new version of a skill), **Show** and **Remove**, and a line when another installed skill does the same job. **Open folder** shows the skills folder. **Found on this computer** lists skills installed some other way, read-only: OpenHub never changes or removes them, but it can link one from `~/.agents/skills` into Claude Code's folder.

**Missing something?** **Request a skill or MCP server** (under the lists and the search results) opens a pre-filled GitHub issue in your browser with its name, a link, what it is for and which engines; OpenHub sends nothing itself. Each request is reviewed (licence, SKILL.md, scripts) before it is pinned in a release.

**Copilot and Direct BYOK** have no skills of their own, so OpenHub lists the installed skills (from `~/.agents/skills` and the project's `.agents/skills`, whoever installed them) in the system prompt and gives the model a `skill` tool that returns a skill's SKILL.md, or one file inside its folder. It reads only inside the skill folders.

### Dictation

Talk instead of typing: what you say goes into the message box, at the cursor, as you speak.

![The message box while dictating: Please refactor, then the token check in grey, and a pill with a red dot, an orange-to-violet ribbon, 0:06 and Stop](images/features/dictation-recording.png)

- **Start and stop.** Click the microphone next to Send, or press `Ctrl+Shift+Space` while the chat has the focus (the same keys on Windows, macOS and Linux; VS Code uses them for parameter hints only inside the editor, so the two don't clash). A tap starts, the next tap stops. Holding the keys for a moment (350 ms or more) is push-to-talk: letting go stops. Change the keys in VS Code's Keyboard Shortcuts (**OpenHub: Dictate**).
- **Ready when you are.** Rest the pointer on the microphone and the speech model starts loading (**Getting ready**); nothing records until you click. Recording starts at once either way: while the model still loads the box says **Getting ready, already recording**, and what you say is kept, up to 2 minutes of it. A model loaded this way and not used is unloaded after 20 seconds. This needs OpenHub Voice 0.2.1 or later and a model on this computer.
- **While it listens** the microphone is one pill: a slowly pulsing red dot, a ribbon that swells with your voice and settles into a thin thread in pauses, the time, and Stop. The message box's edge slowly circles in the same colours, the placeholder says "Listening… speak now", and Agent Smith listens. With your system's *reduce motion* on, the ribbon holds still and nothing circles or pulses.
- **The text.** Words still being worked out are grey after the cursor; final ones are normal text. What you had typed stays around them. The box is read-only while it listens.
- **When you stop**: click the pill to keep the text, or press `Esc` to put the box back exactly as it was before you started. Nothing is sent until you press Send, unless **When I stop** is set to **Send it**: then a dictation of three words or more is sent as if you had pressed Send, through the same [secret check](#tokens-and-passwords-in-messages).
- **Stopped by itself.** After a minute without words (counted from when the model is loaded), after ten minutes in all, or when the chat is hidden, dictation stops, keeps your text, and one amber line in the box says why ("Dictation stopped after 1 minute with no words. Your text is kept. Click the mic to go on.").
- **One recording at a time**: while another window records or a microphone test runs, the mic says so instead of starting.
- **Something wrong** is one red line with the fix: "VS Code is not allowed to use the microphone" with **Open the system's microphone settings** (Windows and macOS, only when the microphone is refused right then), "No microphone found", "The microphone stopped (…). Your text is kept." with the system's own words for anything else, a key the service refused. A problem with the network, a proxy or a certificate is named, with **Open proxy settings** when that is the fix (OpenHub Voice 0.2.2 tells which it was). On Linux, where there is no one settings page, the line says what to check (muted input, PulseAudio or PipeWire).

#### The OpenHub Voice add-on

VS Code does not let a chat panel use the microphone. And OpenHub runs where your project is: in WSL, over SSH or in a container that is another machine, with no microphone. So recording happens in a small separate extension, **OpenHub Voice** (`rohit-chandra.openhub-voice`), by the same publisher and open source, which VS Code always runs on your own computer. It records only while you dictate. It is a separate item on the Marketplace with its own version (v0.1.1 at the time of OpenHub v0.31.1). Recording from a real microphone has not been verified yet on Windows, macOS or in WSL; please [report](https://github.com/rohit-chandra/openhub/issues) what you see.

![A card over the message box: Dictation needs an add-on, OpenHub Voice, free, with Install and Marketplace](images/features/dictation-addon.png)

It is **never installed by itself**. OpenHub does not list it as a dependency or in an extension pack, so installing OpenHub does not install it. It is offered twice, and both times you choose:

- On the welcome screen, once: "Talk instead of typing" with **Add dictation**; × hides the line for good (the mic and the `/` menu still offer it).
- When you click the mic without it: a card with **Install** (VS Code installs it from the [Marketplace](https://marketplace.visualstudio.com/items?itemName=rohit-chandra.openhub-voice), only on this click), and **Marketplace** to look at it first. No reload is needed: the card moves on to the speech model. The same happens when you install it yourself from the Marketplace page or with `code --install-extension rohit-chandra.openhub-voice` while the card is open: OpenHub looks every two seconds and carries on. If the install fails, the card says why.

To leave: **Dictation settings › Uninstall add-on**, or uninstall it in the Extensions view. Uninstalling it never touches OpenHub, and OpenHub never puts it back.

#### Speech models

The first time you dictate, a card asks before anything is downloaded: a speech model on this computer, or [your own key](#your-own-key-for-dictation).

![A card: Dictation needs a speech model, 475 MB, runs on this computer, with Download, Use my own key and Licence](images/features/dictation-model.png)

| Model | Size | Memory | For |
|---|---|---|---|
| Nemotron · all languages (the default) | 475 MB | about 1 GB | Most accurate: English and about 80 other languages, words appear as you speak; pick a language or let it detect one |
| X-ASR · balanced | 134 MB | about 350 MB | English and Chinese, words appear as you speak, at about a third of Nemotron's processor time |
| Moonshine · light | 30 MB | about 200 MB | Older or slower computers; English only; text appears a phrase at a time |

The download shows in the message box ("Getting the speech model · 62% of 475 MB", with **Cancel**) as the same aurora ribbon as the recording pill: it flows up to how far the download is, with a thin line for what is left and a small glowing spark at its front (still with *reduce motion*). You can type meanwhile, and dictation starts by itself when it is done. Each model's licence is shown on the card and in the settings, with a link and any notice it asks for. The models run on your computer, so your voice is never sent anywhere and no key or account is needed. How hard the computer works is up to **Processor use** in the settings (below): Nemotron can be replaced by a lighter model, X-ASR when it is downloaded, else Moonshine. A language the chosen model does not know uses Nemotron · all languages. The first download also includes a 644 KB voice-detection file, which also keeps the models idle while you pause.

**Nemotron · English**, the default before v0.35, is no longer offered. If it is on your computer it keeps working in English until you download Nemotron · all languages, and the settings offer **Remove it (464 MB)**: so you can switch whenever you like, without a forced download.

#### Your own key for dictation

Instead of a model on your computer, a speech service: **OpenAI** (`gpt-4o-mini-transcribe`), **Groq** (`whisper-large-v3-turbo`) or any OpenAI-compatible endpoint (`/audio/transcriptions`). A key you already saved in OpenHub for OpenAI or Groq (Direct BYOK) is used; otherwise **Add key…** in the settings keeps one for dictation in VS Code's Secret Storage. Your voice is sent to that service and billed to your key, and text arrives after each pause rather than word by word. If no speech model is on your computer, OpenHub Voice first gets a 644 KB voice-detection file (Silero VAD) from GitHub, once, to tell speech from pauses. The microphone is still recorded by the add-on, so it is needed either way.

#### Dictation settings

`/` menu › Customize › **Dictation**, or **OpenHub: Dictation Settings**:

![The Dictation sheet: Nemotron all languages chosen and ready, X-ASR balanced to download, Moonshine light ready, and a line offering to remove the older Nemotron English model](images/features/dictation-settings.png)

- **Where speech becomes text**: on this computer (free) or your own key.
- **Model**, with its size, licence and **Download** or **Remove**; and, when the older Nemotron · English is still there, **Remove it**.
- **Processor use**: how hard dictation may make your computer work.

  ![Processor use: Eco, Balanced (recommended) and Performance, and a line saying Nemotron keeps up on this computer, with Measure again](images/features/dictation-processor-use.png)

  | | Eco | Balanced (default) | Performance |
  |---|---|---|---|
  | Processor threads | 1 | 2 | 2 |
  | Moves to a lighter model | when Nemotron needs more than 0.5 s of work for each second of speech | when Nemotron can't keep up (0.9 s) | never |
  | Model unloaded after the last recording | 30 s | 1 minute (X-ASR: 5) | 3 minutes (X-ASR: 10) |
  | Microphone level updates | 10 a second | 15 a second | 15 a second |

  The add-on measures Nemotron a few seconds into a recording. When it moves to the lighter model (X-ASR if downloaded, else Moonshine for English), a quiet line says so the first time ("Using X-ASR · balanced: Nemotron kept this computer's processor busy. Dictation starts with it here from now on."), and later recordings start with the lighter model at once. The line under the choices says what this computer does (for example "On this computer: Nemotron · all languages keeps up (0.43 s of work for each second of speech)"); **Measure again** forgets the measurement, after a hardware change for example. At every level the models rest while you pause and do not keep a processor busy between pieces of audio.
- With your own key: the provider, the endpoint (custom), the model, the key.
- **Test with a short recording**: records a moment and shows how loud it heard you, with any hint the add-on gives ("very quiet", or where macOS keeps the microphone permission).
- **Language**: *Same as VS Code* (`accessibility.voice.speechLanguage`, else VS Code's display language), *Detect it*, or a language.
- **When I stop**: keep the text in the box, or send it.
- **Shortcut** (with **Change…**), **Use the project and branch names as hints** (so names such as `openhub` are spelled right; off by default), **Show the mic button**.
- **Uninstall add-on**.

#### Privacy and platforms

OpenHub itself sends no audio anywhere and keeps none of it. Resting the pointer on the microphone only loads the speech model into memory; it does not record. On this computer, speech becomes text in the add-on, on your machine. With your own key, OpenHub hands the key to the add-on in memory for one recording at a time; it is never written to settings, logs or the chat's state. Dictated text is like typed text: it goes through the secret check when you send it.

The add-on runs on Windows, macOS and Linux, on your own computer also when the project is in WSL, SSH or a container. VS Code for the Web cannot record. The first time, your system may ask whether VS Code may use the microphone.

### What the agent is doing right now

The line names what is actually happening, with an icon for the kind of state and a timer that counts **from when that state began**, not from the start of the turn.

| The line says | When | Icon |
|---|---|---|
| *Thinking · 12s* | The model's thinking is streaming | Spinner |
| *Working · 8s* | The turn is open and nothing else is known: the model has not answered yet, or is between steps | Spinner |
| *Running tests* `npm test` *· 1m 05s* | A step of the reply is running, in plain words: *Running*, *Running tests*, *Installing packages*, *Building*, *Reading files · 6 files so far*, *Editing* `login.test.ts` *· 2 changes*, *Searching the project*, *Searching the web*, *Running an agent* | Spinner |
| *Still running tests*, and below it *No output for 1m 02s. The process is alive.* | The command has printed nothing for a minute. From 5 seconds on the second line says *Last output 8s ago*. Only with opencode, which reports a command's output as it runs; the other engines do not, so nothing is said about it | Spinner |
| *Writing the answer · 12s* | The reply's text is streaming | Spinner |
| *Waiting for agents · 2m 40s* | Only the agents of the turn are still at work. The card below it says how many are done | Agent, standing still |
| *Retrying (attempt 2): overloaded* | The engine is retrying. The words are the engine's own; OpenHub adds no countdown the engine did not report | Spinner |
| *No word from Claude Code for 40s* | The turn is open, none of the above applies, and nothing at all has been heard of the session for 30 seconds | Clock |
| *Waiting for your answer*, *Plan waiting for you* | The agent needs you. An approval has its own two lines instead (see [Ask or Auto](#ask-or-auto)) | |
| *That did not work* | The turn ended with an error | |

Only a state in which something is being computed spins. A [screen reader](#screen-readers) is told that work started and how it ended, not every change of this line.

#### Commands in the background

A long command does not hold the chat. Everything here works the same way, whether the agent started the command in the background or you moved it there.

**A command that is still running after 10 seconds** gets a card in the reply: the command, its last lines of output, and **Run in background**. Click it and the reply goes on; the command keeps running. Without a click:

- a server or a watcher (`npm run dev`, `node server.js`, `vite`, `tsc --watch`) moves by itself within seconds;
- any other command moves after 2 minutes (`opencodeHub.chat.backgroundAfter`, `0` for never). While a message waits in the [queue](#queue-and-steering) it stays in front until it ends, because a queued message goes out only when the reply is done, and may need the result.

![The card over the message box: 2 running in the background, uvicorn and npm run test:e2e, each with Stop, and Stop all](images/features/background-card.png)

- **The card over the message box** lists what runs in the background, one folding card for all of it, with an accent edge while something runs. It stays in its place, open or folded as you left it, whatever the reply does meanwhile. Open it for each command's output, how long it has run, the address of a server as a link, and **Stop**. **Stop all** ends everything. Agents are on it too, *Agents · 1 of 3 done*, with a line for each that says what it does right now; click one for its steps. They stay on the card until the reply is over.
- **You can go on typing.** When the reply has ended, a message goes out at once: commands in the background are not waited for.
- **When a command ends or you stop it,** the card closes and a plain folding line stays in the conversation at that moment, "You stopped …" or how it ended. Later messages come below it.
- **The agent is told.** Claude Code, OpenCode 2 and Grok report the end of a command by themselves, and the agent may answer to it. Codex does not: OpenHub adds a line to your next message, and says so on the card.
- **Stop** (`Esc`) ends the reply and the command it is running, and leaves the commands in the background alone.
- **Before something would end a running command** (another model, effort or approval mode on Claude Code starts its process again), OpenHub asks.
- **History** marks a session whose agents still work with a grey hourglass and lists it under **Working**. It never counts as *Needs you*.

| Engine | Move a running command | Stop from the card | Output while it runs |
|---|---|---|---|
| Claude Code | Yes, with the kept process (`opencodeHub.claudeCode.keepProcess`, on by default). With it off, a command cannot be moved, and one the agent starts in the background itself holds the reply open: the line says that it waits, the card for what | Yes | Yes |
| OpenCode 2 | Yes | Yes | Yes |
| Grok | Yes | Yes | Yes |
| Codex | It goes on by itself, at most 30 seconds after a command started; there is no request to do it sooner. Its commands now live on after the reply | Yes | What it printed before Codex went on shows when the command ends; what comes after shows at once |
| OpenCode 1 | No. Send your message with **Stop and send**, or let it wait | | |
| Direct BYOK, Copilot | They have no commands of their own; an MCP tool cannot be moved | | |

All of it ends when VS Code closes.

### Ask or Auto

**Approvals**, behind the sliders button in the message box, chooses whether the agent asks before it acts.

- **Ask** (default): commands, file edits and tool calls wait for you, in two slim lines over the message box: what it is ("Run `npm install …`", "Edit `src/refund.ts`", "Use Linear: list issues · only reads"), then **Allow once**, **Deny** and **Always**. A command is always shown in full, with a small icon to copy it. **Change** opens what an edit would change in the editor before you answer; **Details** shows what is sent to a tool.
- **Auto**: the agent proceeds without asking, like the Claude app's auto mode. The button then says **Auto** in yellow, at every width, so you can see it.

A [dangerous command](#command-guard) is asked about in Auto mode too, and so is the first read and every change made with a [saved secret](#what-the-agent-does-with-a-saved-secret).

A prompt never takes the keyboard from you: what you are typing stays in the message box, and `Enter` or a number typed there does not answer it. `Enter` or `Space` on a prompt's button in the first moment after the prompt appeared is ignored too, so a key meant for something else cannot approve anything. **Alt+1** (Allow once), **Alt+2** (Always) and **Alt+3** (Deny) answer the first prompt on purpose (the tooltips name them); after any answer the keyboard goes back to the message box.

Switch with the button, `/auto` and `/ask`, or *OpenHub: Toggle Auto Mode*. Switching to Auto also approves what is waiting, except a dangerous command and a step that leaves Codex's sandbox. The choice is a user setting (`opencodeHub.approvals`), so a workspace's settings cannot turn Auto on.

| Engine | What Ask does | What Auto does |
|---|---|---|
| opencode | Shows opencode's permission requests | Approves them as they arrive |
| Claude Code | Claude Code asks the chat before each tool its permission mode does not already allow (`acceptEdits` allows file edits) | Approves every tool call |
| Grok | Grok asks the chat before edits, commands that change something and MCP tools; commands that only read run without asking | Approves every tool call |
| Direct BYOK, Copilot | Asks before each MCP tool call | Runs MCP tools without asking |
| Codex | Works in its sandbox (`opencodeHub.codex.sandbox`) without asking. It asks before a command or an edit leaves the sandbox, and before a tool of an MCP server that does more than read | Codex's own reviewer decides what may leave the sandbox (Codex 0.180 and newer; an older one asks you) |

**Codex and its sandbox.** What wants out of the sandbox says "· no sandbox" behind the buttons; point at it, or go to it with `Tab`, for Codex's reason. **Always** holds for that same command (or those files, or that tool) in this session, until VS Code closes. In Ask mode you decide, whatever `approvals_reviewer` in `~/.codex/config.toml` says. On Windows Codex has no sandbox until you turn its own on (`sandbox` under `[windows]` in that file); until then it asks before each command.

In Auto mode a model of Codex reads each request and allows or refuses it; this uses tokens of your plan. Under the reply one quiet line says "Codex's reviewer let 1 command out of the sandbox", and **Show** lists them. What it refused stands there too, "Refused: …", with **Why** and, under the latest reply, **Allow once**: it sends Codex a short message that it may do this one time. The [command guard](#command-guard) comes first: it stops a dangerous command before the reviewer has decided. If you would rather be asked in Auto mode too, put `approvals_reviewer = "user"` at the top of `~/.codex/config.toml`. With `opencodeHub.codex.stream` off, or when OpenHub has to fall back to `codex exec`, Codex can ask nobody, and what wants out of the sandbox is refused.

### Questions from the agent

When a request is vague, or a decision is yours to make, the model can ask before it goes on. Its questions appear above the message box **one at a time**: pick one of the options (several where the question allows it), or **type an answer of your own** in the box under them. **Next** moves on, **Back** changes an earlier answer, and nothing is sent until the last question is answered. **Skip** tells the model to carry on with its own judgement.

In a short panel the options scroll and **Back**, **Next** and **Skip** stay in view. The agent waits for your answer, so these cards have no close button and `Esc` doesn't answer for you: **Skip**, **Deny** or **Cancel the call** is the way out.

Questions are not approvals, so they are shown in Auto mode too.

| Engine | How the model asks |
|---|---|
| opencode | opencode's question tool |
| Claude Code | Claude's `AskUserQuestion` tool, in every permission mode |
| Direct BYOK, Copilot | A small `ask_user` tool the extension offers to the model. `opencodeHub.chat.askQuestions` turns it off; a model that takes no tools simply goes without it |
| Codex | No question tool in this mode: it asks in plain text and you answer in the chat |

### Steps of a reply

What the agent does on the way to its answer is shown as small, dim lines between the reply's text: one line per step, with an icon for the kind of action (thinking, reading a file, looking at an image, searching, running a command, editing, fetching a page, a sub-agent, a to-do list, an MCP tool), what it did in plain words ("Read", "Edited", "Ran a command"), what it acted on, and how long it took.

![A reply's steps: "Wrote 3 files" and "Ran 2 commands" folded into one line each, a failed command in red on its own line, and a read that is still running](images/readme/steps.png)

- **Steps of the same kind fold.** Two or more finished steps of one kind in a row become one line: "Wrote 3 files  classify.py, schema.py, sources.py", "Ran 2 commands". Click the line to see the single steps. A failed step, a running step, thinking and sub-agents are never folded.
- **Click a step** to open it, and again to close it. It shows the step's complete input and output; a block that gets tall scrolls inside itself, and a copy button takes the whole text.
- **An opened search** ("Searched for" and the pattern) lists what it found as links to the file and line, with "14 matches in 2 files" under it: the first ten, then **Show all**. A file read links to the file and says which lines were read, and a fetched page to its address. **Raw** shows the input and output as they are. Output OpenHub does not recognise for certain is shown raw from the start.
- **Red means it failed.** A step that failed on the way keeps a red line of its own, and the summary only counts it ("1 failed"). The summary turns red when the reply itself was cut off.
- **File paths are short.** A file inside the project is shown relative to the project folder; point at the line for the full path.
- **File links** in a reply (`src/vat.ts:57`, `src/vat.ts#L57`) open the file at that line. Where is your choice: `/` → **Open file links**: **Here** (the editor in front, a tab of its own), **To the side** (the default) or **Preview** (the editor in front, in the preview tab the next file you open replaces). **Ctrl-click** (Cmd-click on macOS) always opens to the side. The setting is `opencodeHub.fileLinks.open`.
- **A command** keeps the look of a terminal: a box with what went **IN** and what came **OUT**.
- **A long output** shows its first 10 lines and says how many more there are ("141 more lines"); click that to see all of it in place, or **Open in editor** to read it in an editor tab. Up to 500,000 characters of one output are kept (about 7,000 lines); if a command prints more, the step says how much was left out.
- **Running** steps show their icon in a ring and say what they are doing ("Reading", "Fetching"). A **failed** step is red, whatever the accent, and always on a line of its own. The other icons take the colour of the model's maker.
- **A sub-agent's line carries its task**: "Agent  Hydrogen driving costs", not the name of the tool that started it. Opened, it shows what the agent reported back as text, the first 8 lines of it; **Show prompt** shows what it was asked, **Open transcript** opens everything it did in the [agent map](#sub-agents). Two or more agents in one reply are drawn as a [diagram](#sub-agents).

#### Your messages, days and model switches

- **Your messages span the chat**, starting at the same left edge as the reply; point at one for its [message actions](#fork-and-rewind) on its top right corner.
- **A line with the date** stands at the top of a session and over the first message of each new day ("Tue, Dec 15"; the year is added for another year), so you can tell where you picked a conversation up again.
- **"Switched to Opus 5.5"** marks the first message answered by another model after you changed it in the session; when only the provider changed, the provider is named too.

#### One turn, one answer, one footer

Everything the agent does between two of your messages is one turn, however the engine reports it (Claude Code sends one reply per turn, opencode one per model call).

![A finished turn: "Worked for 3m 41s · 4 agents, 2 commands, 1 search, 1 tool call" on one line, the answer under it, and one row of icons](images/readme/turn.png)

- **While the turn runs** every step shows as it happens, with no icons under the single replies.
- **When it has finished**, a turn with three or more steps and notes folds them into one line above the answer: "Worked for 3m 42s · 4 agents, 3 commands, 1 search". Click it to see the steps again, with what the model wrote on the way in grey between them. A failed step turns the line red and is counted ("1 failed"). A turn that was stopped, failed, or ended without an answer is not folded, so nothing is hidden.
- **Copy, Bookmark, Quote, Side question and ⓘ stand once**, under the answer. Copy takes the answer; Quote and Side question take it too (see [Quote and side questions](#quote-and-side-questions)); **ⓘ** adds up the tokens, cost and model calls of the whole turn, and shows [where the time went](#how-soon-a-reply-starts).

### Sub-agents

A model can hand parts of a job to sub-agents that work on their own, often several at once. A reply with two or more shows them as a diagram, where the first one was started.

![Six agents of a reply: Agent Smith on top, lines to Ledger, Litmus, Cipher and Footnote, and two more agents under Litmus](images/features/agent-team.png)

- **Who started whom.** The main agent is on top, the agents it started under it, and the ones those started under them. A moving line and a light around a card mean the agent is at work, a green line and a check that it has finished, red that it failed.
- **Each agent has a name and a look.** The name hints at the job (*Ledger* checks the refunds, *Litmus* runs the tests), and no two agents of a reply share one. OpenHub gives the names; the model does not know them. Under the name is the task as the model worded it.
- **Click an agent** for everything about it: the full instructions it was given (with a copy button), who started it, how long it has run, the tokens in its context, its model, its tool calls and what it reported back. **Show in chat** goes back to its place in the reply.
- **Open transcript** shows everything one agent did: its prompt, then each step in order with its complete output, like a reply in the chat. Claude Code and opencode report every step; Codex reports only the prompt and the report.
- **Open large** puts the diagram in an editor tab, with the agent you pick beside it. It stays up to date while the agents work.
- **Any width.** The diagram never changes its shape. In a narrow chat the cards get smaller, and what does not fit is scrolled sideways: with a trackpad, with Shift and the wheel, by dragging, or with `Tab`.
- **When the reply has finished** the diagram folds into one line with the agents' faces. Click it to open it again, also in earlier replies. The agents' own steps are in the line of the finished turn ("Worked for 2m 05s").
- **The pill in the message box** (**● 2 agents**, in a narrow side bar only the number) says how many still run. It opens the **agent map**: the same diagram with the details under it.
- A single agent is shown as a line, not as a diagram.

| Engine | What you see |
|---|---|
| opencode | Agents started with the `task` tool (OpenCode 1) or the `subagent` tool (OpenCode 2). Each runs in a session of its own, which is where its tool calls, tokens and report are read from |
| Claude Code | Agents started with the `Agent` tool (`Task` in older versions), also the ones Claude Code runs in the background. Agents started by an agent are shown too; the other engines do not report those |
| Codex | Agents started with `spawn_agent`: what each was asked, and how it ended once Codex waits for it. Codex reports neither their tokens nor their tool calls |
| Direct BYOK, Copilot | These engines have no sub-agents |

### MCP servers

**MCP servers** in the `/` menu (or `/mcp`) says how many servers are connected. **Add from OpenHub's catalog…** adds a checked server to every engine at once (see [Skills and MCP servers](#skills-and-mcp-servers-agent-setup)). Open it to see each server's status and switch servers on or off. A red dot on the `/` button means a server failed or needs a sign-in.

| Engine | Where servers are defined | What the toggle does |
|---|---|---|
| opencode | `mcp` in `opencode.json` | Connects or disconnects the server in the running opencode instance, and does the same each time opencode starts |
| Direct BYOK, Copilot | `opencodeHub.mcp.servers` in VS Code settings | Connects or disconnects the extension's own MCP client. Tool calls ask for your approval. A server that asks for details gets a form in the chat ([Forms for MCP servers](#forms-for-mcp-servers)) |
| Claude Code | `.mcp.json`, `~/.claude.json` | Turns that one server off; servers of plugins and your account's connectors stay. A change takes effect with your next message, which starts a new process |
| Codex | `~/.codex/config.toml` | Starts the CLI with that server switched, also when a Codex plugin brings it. Servers you did not touch stay as Codex has them. A change takes effect with your next message |

**Your choice stays.** A server you switch on or off stays that way in this project, on every engine, after a reload, a restart of VS Code or an update of the CLI. OpenHub remembers it in its own storage and applies it when the engine starts; your config files are not edited. A server you never touched follows its config file.

```jsonc
// settings.json — MCP servers for the Direct BYOK and Copilot engines
"opencodeHub.mcp.servers": {
  "filesystem": { "command": "npx", "args": ["-y", "@modelcontextprotocol/server-filesystem", "${workspaceFolder}"] },
  "docs": { "url": "https://example.com/mcp", "headers": { "Authorization": "Bearer ${env:DOCS_TOKEN}" } }
}
```

**Signing in.** A server that wants a sign-in, or whose earlier sign-in has ended, has a yellow dot and **Sign in**. Your browser opens the server's own page; when you are done there, the server connects and its tools are ready with your next message. **Open it again** and **Copy the link** are there while it waits, for a browser on another computer or in another profile. In a chat, one line above the message box says which server is waiting: × puts it away for the day, a second × for good. The list keeps the button.

| Engine | Who keeps the sign-in |
|---|---|
| opencode, Claude Code, Codex | The engine itself, where it keeps its others: you are signed in when you use it in a terminal too. On a Mac Claude Code uses your login keychain, which has to be unlocked |
| Direct BYOK, Copilot | OpenHub, in VS Code's Secret Storage |

![MCP servers: playwright connected, linear with Sign in, serena with Fix, headroom with Try again](images/features/mcp-sign-in.png)

**When a server does not work**, the line under its name says why, and what to do:

| It says | What helps |
|---|---|
| The program … was not found | Install it, or put its full path in the config file named there, then **Try again** |
| It refused the token or key | Renew the token where the server is set up, then **Try again** |
| It did not answer in time | Often it is still downloading. **Try again** in a minute |
| It stopped while it was starting | Run its command in a terminal to see its own error. On Windows, Claude Code and OpenCode 1 say this too when the program is not installed |
| It takes long to start, and opencode then mixes up two versions of the protocol | **Fix** adds `"protocol"` to that server in your `opencode.json` and starts opencode's server again when no reply is running. OpenCode 2 up to 2.6.7 only: newer ones settle it themselves |

**Tools that only read.** A server can mark a tool as read only. In Ask mode, **Run its read-only tools without asking** under a server lets those tools run without a card; the rest still ask. The same choice is under **Details** of an approval, as **Always allow reading from** that server, and in settings as `"readOnlyWithoutAsking": true` on the server. It is off by default, because the mark is the server's own claim and OpenHub cannot check it: turn it on only for servers you trust. Protected files and dangerous commands are still stopped. This is for Direct BYOK and Copilot; the other engines have their own rules.

![The MCP servers sheet: github with 17 read-only tools that run without asking, postgres with the switch off](images/features/mcp-read-only.png)

`${workspaceFolder}` and `${env:NAME}` are expanded in `command`, `args`, `env`, `cwd`, `url` and `headers`.

With Direct BYOK and Copilot, a message waits at most 1.5 seconds for a server that is starting. After that it goes on with the servers that are ready and the reply says which one is missing; the server's tools join between two steps of the reply once it is up. A server that did not start in time does not hold the next message.

### Token usage

Every reply records what it used, plus cost when the engine reports it.

**How to read the numbers.** A model call reads the whole conversation again, and a reply that uses tools makes one call per step. Providers keep what they have already seen in a prompt cache and charge a small fraction for reading it back. So three figures are shown, and they are not added together:

| | |
|---|---|
| **in** | Input the model processed at full price: your new text and tool results, and text being stored in the cache for the first time |
| **cached** | Input read back from the cache: the conversation so far, read again on every model call |
| **out** | What the model wrote, thinking included |

Token totals (the session figure, the status bar, the bars in `/usage`) leave out the cache reads, which have a figure of their own. A reply of ten tool steps on a 50k-token conversation reads 500k tokens from the cache; counting those would make one question look like half a million tokens. A fork or a rewind does not count the replies it copied again. A Claude Code reply includes its sub-agents, and one you stop shows what it was billed. opencode reports no tokens for a stopped reply, so there it shows none.

- Under the answer of each turn, behind the **ⓘ** icon: the model that answered, **in**, **cached**, **out**, the number of model calls when there were several, the cost, and the size of the context after the reply. The numbers are the whole turn's: with an engine that sends a reply per model call (opencode), they are added up. The reply itself stays clean: Copy, Bookmark, Quote, Side question and ⓘ are icons that name themselves when you point at them, and they stand once per turn.
- **Usage and cost** in the `/` menu: what the **open session** has cost so far (its tokens when no cost is known). Click it to open the usage panel. The status bar shows the session's tokens and cost.
- `/usage`: opens on **Month** (see [Monthly spend and a budget](#monthly-spend-and-a-budget)); **Session** leads with the figure the engine's own app shows (opencode: the context now; Claude Code: the session's cost; Codex: token usage), then all replies together, **OpenHub's own requests** (session names, suggestions, side questions, comparisons) on a line of their own, and a **per-reply breakdown** (model, in, cache, out, cost of each reply). **All time** has all sessions, a breakdown by provider and model across every engine, tokens per day and recent sessions.
- The sessions list shows each session's total.
- In the message box: a ring that fills as the conversation approaches the model's context window. It turns into a warning with a percentage at 75% and again at 90%, and its tooltip gives the numbers. It shows the size of the context after the last model call, not the sum over a reply's calls. There is no ring for Codex.

**A first reply that already shows a few hundred thousand tokens** means the first request was that large before you typed anything: it carries the engine's own instructions, your project's instruction files (`AGENTS.md`, `CLAUDE.md`), the definition of every tool including those of each connected MCP server, and whatever you attached. `/usage` says so when it happens. The usual cause is MCP servers with many tools; turn off the ones you do not need for the project, in **What is slowing my replies** (below).

**Per turn, not running totals.** Codex reports a resumed thread's token counters from the thread's start, and Claude Code reports a resumed conversation's cost the same way. The extension subtracts what the conversation had reached before each turn, so every reply shows its own share. Sessions saved by versions before 0.7.0, which showed the running totals, are corrected when you open them.

Statistics are stored in OpenHub's own files on this computer and survive restarts. *OpenHub: Reset Token Usage Statistics* clears them.

**Where the dollars come from**

| Engine | Cost |
|---|---|
| opencode, Claude Code | Reported by the engine for every reply |
| Direct BYOK: OpenRouter | Reported by the provider with each reply |
| Direct BYOK: OpenAI, Anthropic, Gemini, Groq, Mistral, DeepSeek, xAI, Together AI, Hugging Face | Estimated from the provider's public list price for the model |
| Codex | Estimated from OpenAI's list price for the model |
| Direct BYOK: Ollama, LM Studio and other local or custom endpoints | None, unless you add prices under `pricing` in `opencodeHub.providers` |
| Copilot | In AI credits (1 credit is $0.01). Copilot ends each response with the tokens it counted, cached input included, and, when its server sends one, with what the request was billed: that is what the reply shows. Without a bill, the reported tokens are priced at the model's prices, long-context tier included. On a VS Code that reports no usage, tokens are counted with the model's tokenizer and the reply is marked **≈**: that count sees neither cached input nor thinking, so treat it as a rough figure |

Estimates use a price table that ships with the extension. It is regenerated every week from [models.dev](https://github.com/anomalyco/models.dev), the open model catalogue opencode itself uses, and released automatically when a price changed or a model was added; nothing is downloaded while you work, so a model released this week has no estimate until that update arrives. With a subscription (a ChatGPT plan in Codex, a Claude plan in Claude Code) you are not billed per token: the figure is what the same tokens would cost through the API. Prices you set under `pricing` always win, and `opencodeHub.usage.estimateCost` turns estimates off.

### What is slowing my replies

Everything an engine sends before your first word is read by the model first: MCP servers' tools, instruction files, the list of skills and the engine's own instructions. **What is slowing my replies** (in the `/` menu, or `/context`) shows how much each part adds and lets you turn servers and skills off for this project only. Your own config files are not edited. OpenHub offers the sheet when a new chat starts with 50,000 tokens or more.

![What is slowing my replies: about 98k tokens before the first message, a line and a switch for each MCP server and the skills, AGENTS.md as a link, Measure 1 server and Use for this project](images/features/prompt-size.png)

- **Sizes are estimates**, about four characters a token. A size nobody reports is shown as not known.
- **Measure** starts the MCP servers whose size is missing for a moment and asks for their list of tools. No tool is run. OpenHub does this only when you press it.
- **Use for this project** applies the switches. Servers change with your next message. Skills change with the next message in opencode 1 (it starts again), Direct BYOK and Copilot, and in the next new chat in Claude Code and Codex. OpenCode 2 has no switch for skills and does not report the size of its servers. A server you attached to with `opencodeHub.opencode.serverUrl` is left as it is.
- **Instruction files have no switch**: click one to open and shorten it.

### Backup model

Pick a **Backup model** in the `/` menu: any model of any engine. When a reply ends because a plan's limit is reached or the provider is down, a card offers to go on:

- **Use …** opens a new chat on the backup model with a condensed copy of this one and sends your message there. The card then has a way back to the first chat.
- **Wait** sends your message when the limit resets, if the engine said when that is. VS Code has to be open then.

OpenHub always asks first, and the card says how the backup is paid for: included in a plan, or billed per token to your key. A limit or an outage is recognised from the engine's own error message, so one in words OpenHub does not know shows as an ordinary failed reply. The setting is `opencodeHub.backup.model`.

### Screen readers

The chat is made to be used with a screen reader (NVDA, JAWS, VoiceOver, Orca) as well, without a setting.

- **What is announced:** that work started, a step that takes longer than ten seconds, an approval, a question or a plan (with what is asked), a background task that ended, and the end of a reply with its text. A long reply is announced with its first sentences; the rest is in the chat. Errors interrupt what is being read. Each is said once, and nothing is read word by word while it is written.
- **Moving around:** every message is a heading ("You: …", "Reply: …"), so the reader's key for the next heading goes from message to message. Headings inside a reply are below it. A step is a button that says what was done and how it went, and opens with `Enter`.
- **The keyboard:** a sheet or a menu takes it when it opens, `Esc` closes it, and it goes back to where you were. An approval never takes it: **Alt+1** allows once, **Alt+3** denies.
- With VS Code's screen reader mode on, or with *reduce motion*, a reply's text appears as it arrives instead of at an even pace.

### Agent Smith, the companion

Agent Smith is a small 3D character who stands on the top edge of the message box and acts out what the session is doing, so you can tell how things are going without reading the log.

![Agent Smith standing on the message box, strolling along it, being carried over a reply, and floating back down with his antenna spinning](images/readme/agent-smith.png)

| When | Agent Smith | Line above the message box |
|---|---|---|
| Nothing is happening | Breathes, blinks and looks around. After a while he strolls along the box | |
| You are typing | Leans in with raised brows | |
| The model is thinking | Looks up with a hand on his chin, thought bubbles rise | *Thinking* |
| The turn is open and nothing else is known | The same thoughtful look | *Working* |
| Text is streaming | Mouth moves in time with the incoming text | *Writing the answer* |
| A tool is running | Puts on dark glasses and types at a laptop: `>_` floats up for commands and builds, `</>` for edits, and he holds a magnifier for searches and reads | *Running tests* `npm test`, *Editing* `login.test.ts`, *Searching the project* |
| The turn waits for its agents | Stands calm, as when nothing is happening, and keeps looking at the card that lists them instead of following the pointer. He does not stroll | *Waiting for agents* |
| A tool finished | A quick hop and a sparkle | |
| A tool failed | A wince | |
| The agent needs your approval | Waves at you under a question mark. This look means only that: the agent waits for *you* | The approval's two lines beside him |
| The agent asked you a question | The same wave | *Waiting for your answer* |
| The turn ended and tools succeeded | Jumps, spins and throws confetti | |
| The turn ended without tools | Smiles with closed eyes | |
| The turn ended with an error, or the last tool failed | Droops, tears up, antenna hangs | *That did not work* |
| Two minutes without activity | Falls asleep | |

| | |
|---|---|
| ![Agent Smith celebrating on the message box after a successful run](images/excited.png) | ![Agent Smith sad after a failed edit, with "That did not work" above the message box](images/sad.png) |

- **He strolls.** When nothing has happened for about 45 seconds he walks along the top of the message box and back: he turns, steps and swings his arms. He stops as soon as you type or a reply starts.
- **He sleeps, and then costs nothing.** After two minutes without activity he falls asleep and stops drawing completely, so he uses no CPU until you type or a reply starts.
- **Carry him.** Press him with the mouse and drag: you can take him anywhere in the chat. Let go and his antenna spins like a small propeller, he floats down and lands on the message box below. He stays where you put him along the box.
- **Click him** to poke him. **Double-click him** for the robot, the twist, the floss or his trick with three balls, picked at random.
- **Pat him too much**, five clicks within seven seconds, and he turns his back for twenty seconds.
- **Hide him** with the **Agent Smith** switch in the `/` menu, or `/avatar off`. **Personalize → Style** in the same menu switches between the character and a minimal **dots** style that shows the same moods with five dots; `/avatar buddy` and `/avatar dots` do the same.
- He is drawn with Three.js in a separate bundle that loads after the chat is usable. He stops rendering when the chat is hidden, while a panel covers him and while he sleeps, slows down when idle, and falls back to a flat drawing when WebGL is not available. With the *reduce motion* setting he neither strolls nor floats: he stays put, and a drop puts him straight back on the box.

#### Living start screen

The empty start screen greets you by the time of day, under the weather you pick. It snows until you pick something else:

- **Snow**, at any time of the year. The message box starts bare; the snow gathers on it as it falls, a full drift in about ten minutes that follows the round corners of the box, and Agent Smith rises with it. Click it to clear that spot, or hold the button and draw along it: the snow breaks off under the pointer and falls out of the view, behind the message box. He leaves footprints, and a hollow where you drop him.
- **Northern lights**, by day too, with stars and a shooting star now and then, without the moon.
- **Windy**: clouds, tumbling leaves and thin lines of air that wave, loop and curl up. The wind gusts, dies down and turns, to the left or the right at random, and Agent Smith is in the same wind: the long ends of his scarf stream with a gust and hang down in a lull, his hat blows over, and he leans into it.
- **Rain**, sometimes gentle and sometimes harder, with a film of water on the message box, and **Thunderstorm**, the same with lightning now and then.
- **Clear sky**: the sun follows your computer's clock. It rises at 5:30 AM on the left, stands at the top at noon and sets at 6:30 PM on the right, all year, so that it goes with the greeting; the real times depend on where you are, which OpenHub does not ask. In every other weather the sky is covered.

At night the moon stands in its real phase for the date of your computer (worked out by OpenHub, to about an hour), with stars and a shooting star now and then, when the sky is clear or windy.

##### The weather for each engine

`/` → **Personalize → Weather** has a row for **All engines** and one for each engine. An engine says **Same** until you give it a weather of its own, for example snow with Claude Code and northern lights with Codex; switch the engine, and the sky changes with it. **Random**, off at first, draws another weather each day (a day runs from 5 AM to 5 AM): two days of every week with a thunderstorm, two with northern lights after dark, snow only in the [winter season](#winter-look) and always at Christmas. Your picks are greyed out meanwhile and come back when you switch it off. You can also ask any agent: "make it windy in Codex".

##### Your name

The greeting calls you by name: *Good evening, Rohit*. The first time, the start screen asks what OpenHub should call you, with the name it found filled in; Enter or **Save** keeps it. Close the question with ×, or just send a message, and it is not asked again. Then the name comes from, in this order:

1. the account Claude Code is signed in with (the display name in its `.claude.json`),
2. `user.name` of git in your project.

Only the first name is used, and only when it looks like a person's: with `rchandra92`, `Dev Team` or nothing there, the greeting has no name. Codex, opencode and API keys tell OpenHub no name. The greeting is the same in every engine.

To change it, open `/` → **Personalize → Your name**; empty it for a greeting without a name. What you type is kept in VS Code's storage on this computer. It is not a setting, and OpenHub never puts it into a prompt. Titles about the weather (with **Random**) stay without a name.

**He plays in the snow.** Once enough of it lies there, and at most every 45 seconds, Agent Smith makes a snow angel, builds a snowman from the snow he stands in, or throws a snowball that lands in the drift again. Break the snow under his snowman or his angel, drop him on them, or send a message, and they fall with it, behind the message box. While there is text in the message box he does not start.

**He has moods.** Replies that end well cheer him up and failures get him down, and both fade by half in ten minutes. On the start screen it shows now and then: he hums, stands with his hands on his hips, or sighs; after a minute and a half of nothing he is bored. He learns only that a reply ended, that a tool worked or failed, and that you clicked him, and it is forgotten when the chat is reloaded.

All of it comes from the clock and the calendar of your computer: no location, no weather service, no network. Agent Smith brings what fits: a coffee in the morning, an umbrella in the rain, a lantern late at night. Now and then he says a dry or a kind line, at most six a day and none twice until he has used them all up. The lines come with the extension; no model writes them.

**Happy New Year.** From January 1 to 8, 2027 the greeting says so, in every weather. The first time you see the start screen in those days, fireworks go up above it for about eight seconds, and Agent Smith jumps and wishes you a good 2027. This happens once on a computer, not in every window; a message you send takes the fireworks away. From January 9 the usual greeting is back.

When you send a message the snow on the box breaks and falls out of the view; within about a second everything is gone and nothing of it runs. On a slow computer it draws fewer flakes, drops and leaves, step by step, and at last holds still. It also holds still while another window is active, while a panel is open, and after three minutes without a touch. With *reduce motion* or a high contrast theme there is only the greeting. Without WebGL 2 a plainer snow falls, and rain is only clouds.

**Living start screen** under **Personalize** in the `/` menu (`opencodeHub.chat.livingStart`) switches all of it off and brings the name back. **Remarks** (`opencodeHub.avatar.remarks`) keeps him quiet. **Meme lines** below it (`opencodeHub.avatar.memes`), off at first, adds a pack for people who are online too much; the six a day count for all lines together.

#### Winter look

From December 15, 2026 to February 28, 2027 Agent Smith wears a hat, a scarf and mittens, and has winter moves: he shakes the snow off, opens a present, throws a snowball, warms up with a cocoa, builds a snowman and dances with a candy cane. Double-click him for one. Outside that season he puts it all on while it snows on the [start screen](#living-start-screen).

**Personalize → Winter outfit** in the `/` menu (shown in that season, and while the weather is snow), or `opencodeHub.winterLook`, switches it off. It does not switch off the snow: pick another weather for that. If you had switched the winter look off before v0.53.0, when it was also the switch for snow, your start screen begins with a clear sky.

#### Outfits

**Personalize → Outfit** in the `/` menu: wizard, chef, builder, pirate, astronaut, cowboy, royal or graduate.

![Agent Smith in his eight outfits](images/features/avatar-outfits.png)

- **One for each project.** With this switch on, what you pick is for the open project only, so you see which window you are typing in. A project without a pick wears the one for all (`opencodeHub.avatar.outfit`). VS Code keeps the picks on this computer; nothing is written into the project.
- An outfit goes before his [winter clothes](#winter-look), and with one on he has no winter moves.
- Helpers keep their own hats: they are how you find them in the picture of the agents.
- The dots style wears nothing.

#### His moves

On top of his moods Agent Smith has short moves for the moments worth noticing. Each plays once, for one to three seconds, and then he is back to what he was doing.

![Agent Smith's sixteen moves: power-up, helpers, aura levels, victory shuffle, big dance, commit, launch, pratfall, halt, pocket the key, deep breath, colour sweep, rewind, sweat, random dance and singing](images/features/avatar-moves.png)

| When | Agent Smith |
|---|---|
| A big job starts: goal mode starts, an approved plan starts running, or a turn starts at the model's highest effort | **Power-up**: crouches and charges with crackles, then bursts up with a ring on the floor, shades on |
| Sub-agents are running | **Helpers**: a small one beside him for each agent. See [Helpers and paper planes](#helpers-and-paper-planes) |
| 3 or more agents run at once | **Aura**: a glow and a ring on the floor around him. At 6 or more a second ring, orbs that circle him and rising sparks |
| Tests pass | **Victory shuffle**: side steps, an arm pump, a spin and a tick |
| A turn longer than five minutes ends well, or a goal is reached | **Big dance**: a moonwalk, two spins and confetti |
| A commit is made | **Commit**: points at a small branch beside his head as a new dot joins it |
| A push, or a pull request opened | **Launch**: throws a glowing packet off to the top right |
| Tests or a build fail | **Pratfall**: trips, lands on his back with stars round his head, and hops up again |
| The command guard stops a command | **Halt**: holds up a hand behind a shield |
| A secret is caught in the message box and saved | **Pocket the key**: catches a key and tucks it away |
| The conversation is compacted | **Deep breath**: floats up cross-legged while rings close in |
| You switch the model or the engine | **Colour sweep**: a spin while a ring runs up him in the new model's colour, which he takes as it passes |
| You rewind or fork | **Rewind**: spins backwards |
| A budget warning | **Sweat**: a glance at the box and one big drop |
| Three tool calls in a row fail | **A cloud of his own**: a small rain cloud over his head for five seconds, once until something works again |
| You double-click him | **Random dance**: the robot, the twist or the floss, or he juggles three balls |
| You dictate and speak | **Singing**: a mic at his mouth that glows with your voice, and notes. He sings only while you speak (with a short hold between words) and is back to listening in the pauses and when the recording stops |

#### Helpers and paper planes

Each sub-agent of the turn is a small helper beside him, in the colour and with the hat, glasses or headphones it has in [the picture of the agents](#sub-agents). Up to four stand there, fewer where the chat is narrow, on the side with more room; the line that says what is running gets shorter rather than run behind them. A helper pops up when its agent starts. When the agent is done it raises a tick and hops into him, when it fails it faints, and when it is stopped it goes at once.

![Three small helpers type beside Agent Smith on the message box, and he throws one of them a paper plane](images/features/avatar-helpers.png)

| When | What you see |
|---|---|
| He writes to an agent | **Paper plane**: he folds one and throws it to that helper, who catches it, reads and nods. Now and then **a call** instead: each has the other in a small round picture |
| He writes to several, or to all | **A plane for each** |
| He writes to a session elsewhere, or asks for a [second opinion](#second-opinion) | **A letter** that leaves, in the colour of the model that is asked. Its answer comes back as a letter |
| An agent reports while others still work | **A plane comes back** to him |
| The last of three or more reports | **Relay**: a page goes from hand to hand to him |
| An agent that worked for two minutes or more is done | **High five** |

Whether he writes to an agent comes from the engine: Claude Code (`SendMessage`), Codex (messages to an agent that runs) and opencode (a task that goes on in an agent's session) report it. **GitHub Copilot and Direct BYOK have no sub-agents**, so there are no helpers and no planes with them.

#### While he works, and when something happens

![All 60 animations with things of their own, each at its key moment](images/features/avatar-acts.png)

| When | Agent Smith |
|---|---|
| A step takes longer than 2.5 seconds | **A small screen** beside him shows what kind it is: a terminal, a change with red and green lines, a page he reads, the web, or the reply as it is written. For a command of 20 seconds or more, **a big keyboard**. Once for each step, at most one in 12 seconds |
| The model thinks for more than 25 seconds | **Lost in thought**, one of five: a rubber duck to talk to, a tangle of string, an idea like a balloon that pops, his head on the desk, or slow turns |
| Tests pass that failed before | **Bug caught** in a net |
| A build works that was broken | **Fire out** |
| A merge conflict is resolved | **Two ends knotted** into one |
| A pull request is merged, a release or a package published | **Rocket** |
| Packages are installed | **Boxes** onto a shelf |
| A command goes to the background | **A small screen of its own** that he leaves alone while he whistles; a tick when it is done |
| Your message waits in the queue | **A note behind his ear**, taken out when its turn comes |
| The agent needs your approval or asks you something | He holds up **a sign**, then waves as before |
| A lesson is saved | **A card** into his box of cards |
| The conversation is compacted | **Pressed flat**: a stack of pages becomes one, or the deep breath |
| The connection drops and the engine tries again | **No signal** over his antenna, and full bars when it is back |
| Your plan's limit is reached | He waits at the [juice bar](#the-juice-bar). When the engine gives no reset time: **asleep beside an alarm clock**, or a nightcap and a cocoa |
| The provider refuses a request | **Arms crossed**, a shake of the head |

#### The juice bar

When a reply ends because your plan's limit is reached, and the engine says when it starts over, Agent Smith waits for that at a small bar.

![Agent Smith and two helpers with drinks at a bar on the message box, beside the line "Waiting until", and a board that says 1h 12m](images/features/juice-bar.png)

- **The board** says how long it still takes, rounded up to the minute. It stays when you close the line about the limit.
- **When there is usage again** they raise their glasses and the board says "Back!", if the chat is open then. It is only a picture: a message that waits is sent by [Wait](#backup-model), not by him.
- **It is over** as soon as anything goes on in the chat, and in another chat you see that chat's own state.
- **Every engine** whose message has the time ("resets 9pm", "try again in 3 hours"). Without a time there is no bar.
- **It costs next to nothing.** Once a minute everyone sips for a few seconds; in between nothing is drawn.
- He stands beside the words of the line, never on them. In a narrow chat a helper or the board stays away.

**Subtle** keeps the bar, **Off** and *reduce motion* do not.

#### When nothing happens, and when he comes

In a quiet chat he does something by himself about every 40 seconds until he dozes off after two minutes: he watches a butterfly, reads, listens to music, waters a plant, plays with a ball, blows bubble gum, sits down, catches a leaf, peeks over the box, sweeps, yawns, stretches, sneezes, balances, scratches his ear or looks round. On the start screen he flies a kite when it is windy and looks through a telescope on a clear night. Start to type and he puts it away.

When the chat opens he turns up in one of eight ways, never the same twice in a row: he pops up and waves, climbs over the edge, springs out, comes in a parcel or by lift, is built from parts, grows from a sprout, or is switched on like a screen.

#### How often, and how to turn it down

His moves have manners: one at a time, at least 8 seconds between two (a newer one waits its turn, and is dropped if it waits more than 10 seconds), at most one dance per turn, and none while you type, while the chat is hidden behind a panel, while he sleeps or while you carry him. A double-click dance skips the 8 seconds. With *reduce motion* he plays none of them.

**Personalize → Moves** in the `/` menu cycles through **All**, **Subtle** (the short moves, and of the new ones only those that tell you something, such as the rocket or the alarm clock: no dances, play, aura, helpers, small screens or things he does by himself) and **Off**; it is the setting `opencodeHub.avatar.moves`. The moves are for the character: the dots style has none. Without WebGL the flat drawing plays simpler versions: his pose, plain helpers in their colours, the floor glow and the mic, but not the things around him.

What he reacts to comes from what the engine reports. Tests, builds, installs, merges, commits and pushes are read from the commands an agent runs, so they work with every engine that reports its commands (opencode, Claude Code, Codex; Direct BYOK and Copilot run no commands of their own). A compaction counts when you run `/compact`, and when the engine compacts by itself where it says so (Claude Code, OpenCode 2).

The character is an original design made for this project. Its name is a nod to the film *The Matrix*; the project is not affiliated with it.

## How it works

### System design

<img src="images/architecture.svg" width="100%" alt="How OpenHub is put together, as a message goes through it: from the chat to the ChatController, which checks it for secrets and keeps a copy of your files, to the engine you chose and your own CLI, plan or key; the reply streams back the same way, questions and answers too, and the session is saved on your disk. MCP tools of Direct BYOK and Copilot run through OpenHub's MCP client">

The extension has three layers:

1. **The chat webview** is a small Preact app. It holds no secrets and cannot reach the network; everything it knows arrives as messages from the extension host. Agent Smith is a second bundle that the webview loads once the chat is on screen.
2. **The chat controller** owns the one view state: the session list, the open conversation, models and their effort levels, MCP servers, pending approvals and questions, and usage. It runs the built-in slash commands, prepares attachments and decides what the webview needs to hear about.
3. **Engines** hide the differences between backends. Each one implements the same `Engine` interface and translates its backend's stream into the same events (`message.updated`, `part.delta`, `session.status`, `usage` and a few more), so the UI and the usage statistics never contain engine-specific code.

| Engine | How it talks to its backend | Who keeps the sessions |
|---|---|---|
| opencode | Starts `opencode serve` on `127.0.0.1` with a random password (or attaches to a server you run), sends requests over HTTP and listens to its event stream | opencode |
| Direct BYOK | Calls `/chat/completions` or Anthropic's `/v1/messages` directly and streams the answer. Runs MCP tools itself, asking you before each call | The extension |
| Claude Code | Keeps one `claude -p` process open per conversation and writes each message to it as a JSON line; a new process resumes the same CLI session when one has to be started (see [How soon a reply starts](#how-soon-a-reply-starts)). With `claudeCode.keepProcess` off: one process per message | The extension, mirroring the CLI's session |
| Codex | Keeps one `codex app-server` running and streams each reply from it; runs `codex exec --json` for a message when that is not possible | The extension, mirroring the CLI's thread |
| Copilot / VS Code models | Uses VS Code's Language Model API, with the same MCP tool loop as Direct BYOK | The extension |

### What happens when you send a message

<img src="images/message-journey.svg" width="100%" alt="Five steps of a message: send, work, ask, stream and finish, with what happens in each">

A few details that matter:

- **Streaming sends differences, not documents.** The host and the webview run the same reducer over the same events, so a long reply is never re-sent as a whole.
- **Usage is counted once.** The ledger is keyed by message id. Reloading history or receiving the same update twice changes nothing.
- **Questions travel that path too.** When the model asks you something (opencode's question tool, Claude Code's `AskUserQuestion`, or the `ask_user` tool offered to Direct BYOK and Copilot models), the engine emits the questions, the chat shows them one at a time, and your answers go back as the tool's result. Auto mode never answers them for you.
- **Approvals travel the same path.** When opencode asks for a permission, Claude Code calls its permission-prompt tool, Codex wants out of its sandbox, or an MCP tool is about to run in Direct BYOK or Copilot, the engine emits a request, the chat shows it, and your answer goes back to the engine. In Auto mode the answer is "allow" straight away; for Codex its own reviewer gives it.
- **MCP toggles go to whoever owns the servers.** For opencode that is the running opencode instance; for Direct BYOK and Copilot it is the extension's own MCP client; Claude Code and Codex get the enabled set as start-up arguments, so for Claude Code a change starts a new process with the next message.

More detail, including how to add an engine, is in [ARCHITECTURE.md](ARCHITECTURE.md).

## Feedback

The extension has no telemetry, so the maintainers only know about a problem when you tell them.

- Type `/feedback`, run **OpenHub: Send Feedback or Report a Problem…**, or click **Report a problem** under a reply that failed.
- Choose *Bug*, *Idea* or *Other*, write a few lines and press **Continue on GitHub**. A pre-filled issue opens in your browser; you review it there and press Submit. Nothing is sent before that.
- **GitHub says *Unable to create issue*?** Then that browser is signed in with a company-managed GitHub account (the page shows "Users managed by …"), and GitHub does not let those accounts post outside their company. Use **Copy link** in the form, or `/feedback link` afterwards, and open the link in a private window or another browser where you use a personal GitHub account.
- Diagnostics are optional and you see them first: the versions of the extension and the editor, your operating system, and which engines are ready. Prompts, files, paths and keys are never included.

What happens next: a maintainer reads the issue. For something the project's Claude agent can fix, the maintainer adds the `claude-fix` label; the agent then reproduces the problem, fixes it on a branch and opens a pull request that a human reviews before it is merged. [MAINTAINING.md](MAINTAINING.md) describes the set-up.

## Performance

The chat is built to stay out of the editor's way.

- **Fast start.** The extension activates only when you open the chat or run one of its commands. The chat bundle is about 660 KB; the 3D companion is a separate bundle that loads when the browser is idle, and diagrams, math and live visuals load only when a reply has one.
- **Models without the wait.** Asking an engine for its models can take seconds (a CLI has to start and ask your account, opencode's server has to boot, a BYOK endpoint has to answer). The last list of each engine is kept and shown the moment you select the engine or open VS Code, and the fresh one replaces it when it arrives. Only an engine's first use in a workspace waits.
- **Smooth streaming.** Tokens are grouped on the extension side and applied once per animation frame. Text is written out at an even pace however the provider chunks it: within a few hundredths of a second of what has arrived for providers that send small pieces, and about a quarter of a second behind for providers that send a paragraph at a time. Markdown is parsed block by block, and only the block that is still growing is parsed again. Finished messages are not re-rendered at all.
- **Steady scrolling.** The list follows a streaming reply until you scroll up, and follows again when you are back at the end. Whether to follow is decided from what you did (wheel, keys, touch, dragging the scroll bar), not from how close to the end the view happens to be, so a new chunk of text never pulls the view back while you start to scroll. Every message keeps its real height, and the **Latest** button floats over the list instead of sitting in it.
- **Long conversations.** The newest messages are drawn first and older ones are added as you scroll up, without a jump (the scroll bar's handle gets smaller as they come in). Search, bookmarks and the agent map still reach the whole conversation. Each message is its own layout island (`contain: layout`), so a streaming reply lays out only itself. Large model lists are capped and searched as you type.
- **A cheap companion.** Agent Smith renders only when something moves: about 60 frames per second during a celebration, fewer when idle, and none when the chat is hidden, when a panel covers him, when he is out of view or when he has fallen asleep (after two minutes without activity). While he stands still nothing runs but one timer for his next stroll. His face is redrawn only when the expression changes.

Measured with the UI test suite (headless Chrome, software rendering): a reply streamed as 977 chunks (11.7 KB of Markdown with code blocks) is on screen in about 1.2 seconds at 60 frames per second with no long tasks. Before these changes the same reply took about 7.8 seconds. `npm run test:ui` repeats the measurement and fails if streaming gets slow again.

### How soon a reply starts

**The first message of a conversation can take longer than the ones after it.** A CLI engine has to start before it can answer, and it connects its MCP servers first. A server that takes a second and a half to start delays the first answer by that much.

- **Claude Code** pays this once per conversation. OpenHub keeps one Claude Code process open for each conversation and hands it every further message, so only the first message waits. Measured with two MCP servers that take 1.5 seconds to start: the first message showed its first text after 1.7 seconds, each later one after about 15 milliseconds (with a test model that answers at once). **Stop** interrupts the reply without ending the process.
- **The first message of a chat** has its process started while you write it: as soon as you type the first character of a message (not of a slash command), OpenHub starts the process for that chat, so the CLI and its MCP servers are usually up by the time you send. Nothing goes to the model before you send. If you send sooner than the start-up takes, the message waits for the rest. A process started for a message you never send stops after 10 minutes like any idle one.
- **The process starts again** when you change the model, the effort, the permission mode, the MCP servers, the account or the API key, and when you fork or rewind. It is stopped after 10 minutes without a message, at most 3 are kept (the one used longest ago goes first), and all of them stop when VS Code closes. When the computer is short of memory, only one is kept, for 2 minutes. The next message after any of these waits like a first message.
- **To go back to a process per message,** turn off `opencodeHub.claudeCode.keepProcess`. Commands then cannot be moved to the [background](#commands-in-the-background): a process that has been handed its one message takes no further requests.
- **Codex** keeps one `codex app-server` process (about 155 MB on Linux) and streams from it. A conversation is loaded for one reply and closed after it (or when the last command it left in the background has ended), because Codex locks an open conversation and `codex resume` in a terminal would be refused. Its MCP servers therefore start with each message, but the program itself is already running. The process ends after 10 minutes without a message, and when the account, the sandbox, an MCP switch or Codex's config changes. With `opencodeHub.codex.stream` off, or when the app-server does not start, every message runs `codex exec`, which shows a message once it is complete.
- **opencode** runs as a local server that stays up, and **Direct BYOK** and **Copilot** have nothing to start but their MCP servers (see [MCP servers](#mcp-servers)).
- **Prompt caching** is on for every engine, so follow-up messages in a longer chat cost less and can start sooner. See [Prompt caching](#prompt-caching).

**To see where the time went,** point at the **ⓘ** under a reply sent in this window. It splits the time from Enter to the first words into OpenHub's **checks**, the **file snapshot** (for Undo), the **engine and model**, and **showing the text**, and says in one sentence whether OpenHub slowed it. `/doctor` shows the same for the last reply of each engine.

![Where the time went: Checks 9 ms, File snapshot 1.5 s, Engine and model 2.9 s, Showing the text 60 ms](images/features/reply-timing.png)

For more detail, run **OpenHub: Show Logs**. Every reply of every engine writes one line:

```
Claude Code: first text after 412 ms (process reused; CLI ready after 3 ms; engine answered after 1 ms)
```

| Part | Meaning |
|---|---|
| `first text after 412 ms` | From sending your message to the first text of the reply. This is what you waited for. A reply without text says `no text; first output after …` instead |
| `process reused`, `process started while you wrote` or `new process` | Claude Code only: whether the kept process took the message, one had been started while the message was written, or one had to be started when it was sent |
| `CLI ready after 3 ms` | Claude Code only: how long it took until the CLI reported anything after it was given the message. With a new process this includes starting the CLI and its MCP servers; when it is large, look at your MCP servers first |
| `engine answered after 1 ms` | When the engine first reported anything about the session |
| `first output after …` | Shown when the reply began with thinking or a tool call before its first text |

The time between "CLI ready" and "first text" is the model itself. `/doctor` shows the last reply's line for each engine, and the average of the last five, under **Reply start**. The lines hold numbers only, never text from the conversation.

## Settings

| Setting | Default | Purpose |
|---|---|---|
| `opencodeHub.defaultEngine` | `opencode` | Engine for new workspaces |
| `opencodeHub.opencode.path` | | Path to `opencode` if it is not on `PATH` |
| `opencodeHub.opencode.serverUrl` | | Attach to a running `opencode serve` instead of starting one |
| `opencodeHub.opencode.serverPassword` | | Password of that server |
| `opencodeHub.sessions.keepDays` | `30` | Delete saved sessions unused for this many days (`0` keeps them) |
| `opencodeHub.approvals` | `ask` | `ask` before the agent acts, or `auto` to proceed without asking (user setting only) |
| `opencodeHub.carefulAuto` | `true` | [Auto mode gets careful](#auto-after-outside-content) once the agent has read something from outside (user setting only) |
| `opencodeHub.providers` | `[]` | Direct BYOK providers (no keys here). `"promptCaching": false` on a provider stops asking for the prompt cache where a request has to ask for it |
| `opencodeHub.promptCaching.keepOn` | `[]` | Where [prompt caching](#prompt-caching) stays on whatever switches it off on your computer: `claude-code`, `opencode/<provider>` or `direct/<provider>`. **Turn caching on** fills it in |
| `opencodeHub.localModels.contextLength` | `{}` | Context to load a [local model](#local-models) with, by `ollama/<model>` or `lmstudio/<model>` |
| `opencodeHub.localModels.loadWhileTyping` | `true` | Load a [local model](#local-models) as soon as you begin to write to it |
| `opencodeHub.mcp.servers` | `{}` | MCP servers for Direct BYOK and Copilot |
| `opencodeHub.claudeCode.auth` | `subscription` | `subscription` (your Claude account) or `apiKey` (a key in Secret Storage) |
| `opencodeHub.claudeCode.path`, `.permissionMode`, `.models` | `acceptEdits` | Claude Code CLI location, permission mode, extra model names |
| `opencodeHub.claudeCode.keepProcess` | `true` | Keep one Claude Code process open per conversation, so only the first message waits for the CLI and its MCP servers. Off: a new process for every message (see [How soon a reply starts](#how-soon-a-reply-starts)) |
| `opencodeHub.codex.auth` | `subscription` | `subscription` (your ChatGPT account) or `apiKey` (a key in Secret Storage) |
| `opencodeHub.codex.path`, `.sandbox`, `.models` | `workspace-write` | Codex CLI location, sandbox policy, extra model names. `danger-full-access` turns Codex's sandbox off: the chat and the `/` menu warn |
| `opencodeHub.codex.stream` | `true` | Show Codex replies as they are written, from one `codex app-server` that is kept running. Off: one `codex exec` per message (see [How soon a reply starts](#how-soon-a-reply-starts)) |
| `opencodeHub.grok.auth` | `subscription` | `subscription` (your xAI account) or `apiKey` (a key in Secret Storage) |
| `opencodeHub.grok.path`, `.models` | | Grok CLI location, extra model names |
| `opencodeHub.agentHelpers.checkWork` | `false` | [Check the work after a change](#check-the-work-after-a-change): run the project's tests and lint after a reply that changed code, and hand a failure to the agent once (user setting only) |
| `opencodeHub.agentHelpers.editorChecks`, `.reviewer`, `.circles`, `.weakenedChecks`, `.claims`, `.skillSuggestions`, `.lessons`, `.learn`, `.projectCard` | `true` | The [agent helpers](#agent-helpers): editor checks after edits, the reviewer for larger changes, noticing circles and weakened checks, checking what the agent claims, the [memory](#memory) (`.lessons`), learning from what you undo, deny and pick (`.learn`), sending the project card |
| `opencodeHub.lessons.sync` | `false` | Take your [memory](#memory) to your other computers through VS Code's Settings Sync |
| `opencodeHub.agentTools.code`, `.app` | `true` | Give agents the find and rename tools, and the look at your running app. opencode picks a change up at its next start |
| `opencodeHub.agentTools.openhub` | `true` | Let the agent [change OpenHub when you ask](#change-openhub-by-asking). opencode picks a change up at its next start |
| `opencodeHub.agentTools.appHosts` | `[]` | Hosts besides this computer that agents may open (user setting only) |
| `opencodeHub.agentTools.chromePath` | `""` | Chrome, Edge or Chromium for it. Empty: the one that is installed |
| `opencodeHub.backup.model` | `{}` | The [backup model](#backup-model): `engine`, `provider`, `model` and `name`. Easiest to set from the `/` menu. Empty: none |
| `opencodeHub.worktrees.folder` | `""` | Where **New session in a worktree** puts its worktrees. Empty: `<project>.worktrees/<session>` next to the project; a relative path is taken from the project folder |
| `opencodeHub.sessions.autoName` | `true` | Name a new session once, after its first reply: the engine's own name, else a title from a low-cost model of the same engine (one small extra request), else your first message, tidied. Off: the first 60 characters of the first message (see [Session names](#session-names)) |
| `opencodeHub.suggestNext` | `false` | After a turn that did work and left something undone, show one **Next step** under the answer (one small extra request). See [Next step](#next-step) |
| `opencodeHub.avatar.enabled`, `.style` | `true`, `buddy` | Agent Smith on/off, and `buddy` (the character) or `dots` |
| `opencodeHub.winterLook` | `true` | Agent Smith's winter clothes and moves, from December 15, 2026 to February 28, 2027 and while it snows on the start screen (see [Winter look](#winter-look)) |
| `opencodeHub.chat.livingStart` | `true` | The start screen shows the time of day and the weather you picked. See [Living start screen](#living-start-screen) |
| `opencodeHub.chat.weather` | `snow` | The start screen's weather for every engine without one of its own: `snow`, `northern-lights`, `windy`, `rain`, `thunderstorm` or `clear` |
| `opencodeHub.chat.engineWeather.opencode`, `.claudeCode`, `.codex`, `.copilot`, `.direct` | `same` | The weather while that engine is the one in use; `same` follows `opencodeHub.chat.weather`. See [The weather for each engine](#the-weather-for-each-engine) |
| `opencodeHub.chat.weatherRandom` | `false` | Another weather each day instead of the ones you picked |
| `opencodeHub.avatar.remarks` | `true` | Agent Smith says a short line now and then on the start screen, at most six a day |
| `opencodeHub.avatar.memes` | `false` | Adds meme lines to his remarks. Still at most six remarks a day in all |
| `opencodeHub.avatar.outfit` | `none` | What Agent Smith wears: `none`, `wizard`, `chef`, `builder`, `pirate`, `astronaut`, `cowboy`, `royal` or `graduate`. See [Outfits](#outfits) |
| `opencodeHub.avatar.outfitPerProject` | `false` | An outfit you pick is for the open project only |
| `opencodeHub.avatar.moves` | `all` | Agent Smith's moves: `all`, `subtle` (no dances, play, aura or helpers) or `off`. See [His moves](#his-moves) |
| `opencodeHub.chat.zoom` | `1` | Text size of the chat, from `0.8` to `1.6` |
| `opencodeHub.chat.providerColors` | `true` | Colour the chat by the model's maker (Claude orange, OpenAI green, …) |
| `opencodeHub.chat.htmlPreview` | `true` | Draw `html-preview` blocks in the chat and offer **Preview** on HTML and SVG code blocks |
| `opencodeHub.design.auto` | `true` | Draw on the [design canvas](#design-canvas) when you ask for a mock-up or a design in plain words, and open the canvas when the drawing starts. Off: only with `/design` |
| `opencodeHub.chat.liveVisuals` | `true` | Run live visuals (3D, animations, drawings with controls) of a reply in a sealed frame. Off: shown as code (see [Live visuals, charts and pictures](#live-visuals-charts-and-pictures)) |
| `opencodeHub.chat.newerModels` | `true` | Say once when a newer version of the model you use is out, with **Switch** |
| `opencodeHub.chat.backgroundAfter` | `2` | Minutes after which a running command moves to the background by itself (Claude Code, OpenCode 2, Grok); servers and watchers move within seconds. `0`: only by hand (see [Commands in the background](#commands-in-the-background)) |
| `opencodeHub.chat.sendLater.sendMissed` | `true` | Send a scheduled message whose time passed while VS Code was closed as soon as the chat runs again |
| `opencodeHub.chat.askQuestions` | `true` | Direct BYOK and Copilot: let the model ask you clarifying questions through the chat |
| `opencodeHub.plan.openAsDocument` | `true` | Open a plan the agent proposes as a document in an editor tab. Off: it waits in a card in the chat until you click **Open plan** (see [Plans as documents](#plans-as-documents)) |
| `opencodeHub.notifications.approval`, `.question` | `desktop` | How far a request for approval, or a question, is told: `off`, `openhub`, `vscode` or `desktop` (see [Notification settings](#notification-settings)) |
| `opencodeHub.notifications.finished`, `.failed` | `vscode` | The same for a session that finished, or stopped with an error, while you were elsewhere |
| `opencodeHub.notifications.sound` | `false` | A short sound with each notification |
| `opencodeHub.notifications.badgeUnseen` | `true` | Count finished sessions you have not opened in the badges, not only those that need an answer |
| `opencodeHub.keepAwake.mode` | `agents` | Keep the computer from sleeping: `never`, `agents` (sub-agents, or a reply or `!` command running for more than 2 minutes) or `always` (any reply or command). See [Keep the computer awake](#keep-the-computer-awake) |
| `opencodeHub.keepAwake.hours`, `.screen` | `3`, `false` | Give up after this many hours (1, 3 or 8); keep the screen on too |
| `opencodeHub.dictation.showButton` | `true` | Show the microphone next to Send (see [Dictation](#dictation)). The shortcut works either way |
| `opencodeHub.dictation.source` | `local` | Where speech becomes text: `local` (a model on this computer) or `byok` (your own key) |
| `opencodeHub.dictation.model` | `nemotron-multi` | `nemotron-multi` (all languages), `xasr-zh-en` (balanced) or `moonshine-en` (light); `nemotron-en`, the older English model, still works while it is downloaded |
| `opencodeHub.dictation.level` | `balanced` | Processor use: `eco`, `balanced` or `performance` |
| `opencodeHub.dictation.language` | `""` | A language code (`en`, `hi`, `es-MX`), `auto`, or empty for the same as VS Code |
| `opencodeHub.dictation.whenStopped` | `keep` | `keep` the text in the box, or `send` it (three words or more) |
| `opencodeHub.dictation.useHotwords` | `false` | Give the speech model the project's and branch's names as hints |
| `opencodeHub.dictation.byok.provider`, `.baseUrl`, `.model` | `openai`, `""`, `""` | The speech service for your own key: `openai`, `groq` or `custom` (with its endpoint); empty model: the provider's default. The key is in Secret Storage |
| `opencodeHub.usage.statusBar` | `true` | Session tokens in the status bar |
| `opencodeHub.usage.estimateCost` | `true` | Estimate cost from list prices when the engine reports none |
| `opencodeHub.direct.maxContextTokens` | `0` | Direct BYOK: cap on conversation history per request, in tokens. Above it, earlier messages are summarized. `0` waits until the provider says the context window is full |
| `opencodeHub.secrets.check` | `true` | Check messages for tokens, keys and passwords before they are sent (see [Tokens and passwords in messages](#tokens-and-passwords-in-messages)) |
| `opencodeHub.secrets.checkPictures` | `true` | Read attached pictures for secrets and cover them (see [Secrets in pictures](#secrets-in-pictures)) |
| `opencodeHub.secrets.checkOutput` | `true` | Check what agents read before the model gets it (see [What agents read](#what-agents-read)) |
| `opencodeHub.secrets.whenSending` | `once` | `once`: after **Mask and send**, mask later sure finds without asking; `always`: ask every time |
| `opencodeHub.secrets.whenUnchecked` | `ask` | When what an agent reads can't be checked: `ask` once per chat, `stop` or `continue` |
| `opencodeHub.secrets.extraPatterns` | `[]` | More secret formats, as regular expressions (the match, or its first group, is the secret) |
| `opencodeHub.secrets.ignore` | `[]` | Text not to report: an exact value, or `/regex/`. Settings are not encrypted: no real secrets here |
| `opencodeHub.environment.clean` | `true` | Start engines and MCP servers without secret-looking variables (see [Engines start without your secrets](#engines-start-without-your-secrets)) |
| `opencodeHub.protectedFiles.enabled` | `true` | Refuse protected files to the agents' file tools (see [Protected files](#protected-files)) |
| `opencodeHub.protectedFiles.patterns` | `.env`, `*.pem`, … | Files the agents may not open |
| `opencodeHub.commandGuard.enabled` | `true` | Check commands before they run (see [Command guard](#command-guard)) |
| `opencodeHub.commandGuard.extraPatterns` | `[]` | More commands to stop (regular expressions, case-insensitive; plain text when not valid) |
| `opencodeHub.git.aiAttribution` | `off` | AI attribution on the commits and pull requests agents make from OpenHub: `off` keeps it out for every engine, `on` lets each engine add its own. Can be set per workspace (see [No AI co-author](#no-ai-co-author-on-commits-and-pull-requests)) |
| `opencodeHub.git.attributionPatterns` | `[]` | More lines to remove from an agent's commit messages (regular expressions as `grep -E` reads them, case-insensitive) |
| `opencodeHub.git.checkPullRequests` | `true` | After an agent opens a pull request, check its text for an AI line and offer to remove it |
| `opencodeHub.git.secretCheckBeforePush` | `true` | Before an agent pushes, check the commits the push would send for secrets and stop the push when one is found (see [Secret check before an agent pushes](#secret-check-before-an-agent-pushes)). Can be set per workspace |
| `opencodeHub.budget.monthly` | `0` | Monthly budget in USD for what is billed to API keys; `0` = no budget, no warnings (see [Monthly spend and a budget](#monthly-spend-and-a-budget)) |
| `opencodeHub.budget.warnAt` | `[70, 85]` | Percentages that show a warning card once a month (100% always warns) |
| `opencodeHub.budget.countSubscriptions` | `false` | Count subscription value (list prices) toward the budget too |
| `opencodeHub.budget.askAtLimit` | `true` | Over the budget or a provider's limit, ask before each send |
| `opencodeHub.budget.perProvider` | `{}` | Optional monthly limits by provider id, e.g. `{ "anthropic": 30 }` |
| `opencodeHub.tests.offerFix` | `true` | Card in the chat after a failing test run in the terminal (see [Failing tests](#failing-tests)) |
| `opencodeHub.goal.check` | `""` | Check command `/goal` offers; empty: `npm test` when package.json has a test script |
| `opencodeHub.changes.cardStartsOpen` | `false` | Changed files card: start open. On: the newest turn's card opens with its files listed. Off: every card is one line until you click it |
| `opencodeHub.fileLinks.open` | `side` | Where file links in replies open: `here`, `side` or `preview`. Ctrl/Cmd-click always opens to the side |
| `opencodeHub.editor.quickFix` | `true` | Offer *Fix with OpenHub* in the lightbulb menu |
| `opencodeHub.systemPrompt` | | Extra instructions for Direct BYOK and Copilot |

A custom provider looks like this:

```jsonc
"opencodeHub.providers": [
  { "id": "my-vllm", "type": "openai-compatible", "baseUrl": "http://gpu-box:8000/v1", "models": ["qwen3-coder"] },
  { "id": "openrouter", "type": "openai-compatible", "baseUrl": "https://openrouter.ai/api/v1",
    "pricing": { "qwen/qwen3-coder": { "input": 0.2, "output": 0.8 } } }
]
```

## Security and privacy

- API keys for Direct BYOK, and for Claude Code or Codex in API-key mode, live in VS Code Secret Storage (your OS keychain), never in settings files. Account logins (Claude, ChatGPT, opencode) stay with each CLI; the extension only asks the CLI whether it is signed in (`claude auth status`, `codex login status`) and does not read the credentials.
- The opencode server the extension starts listens on `127.0.0.1` only and is protected with a random password for each run.
- Your prompts and attachments go only to the engine and model you selected, after the [secret check](#tokens-and-passwords-in-messages). The extension has no telemetry and makes no other network requests, with four exceptions you start yourself: the list, load and unload requests to your own Ollama or LM Studio when you open [Local models](#local-models), a GitHub issue or pull request you add as context, requests to the one site you saved a secret for, made only when an agent calls `openhub_request` and your approval rules allow it, and GitHub's archive of a pinned commit when you click **Install** or **Update** in [Skills and MCP servers](#skills-and-mcp-servers-agent-setup) (nothing about you or your project is sent). Feedback opens a pre-filled GitHub issue in your browser, which you submit yourself. Your [memory](#memory) stays on this computer unless you switch its sync on; then VS Code itself stores it with your Settings Sync account. **Measure** in [What is slowing my replies](#what-is-slowing-my-replies) starts or contacts the MCP servers you configured, to list their tools. An agent can open your running web app on this computer in a browser without your sign-ins (see [Agent helpers](#agent-helpers)); the page itself may load what it always loads, and any other host is refused unless you allow it.
- Saved secrets are kept in VS Code Secret Storage (values) and VS Code's global state (names, sites, dates). The tool the agents call (`dist/vaultServer.js`) holds no values: it forwards each call to the extension over a private socket (a named pipe on Windows) with a random token.
- The git hooks OpenHub writes (no AI co-author, the secret check before a push) live in its storage folder, never in a repository, and only the processes OpenHub starts for an engine point git at them. The secret check before a push starts only git and, when installed, gitleaks or Betterleaks, on your computer; it sends nothing. A pull request is checked from the agent's own tool call; nothing is fetched from GitHub, and **Remove it** runs `gh pr edit` only when you click it.
- Engines start without secret-looking environment variables, their file tools are refused protected files, and dangerous commands are stopped or asked about: see [Engines start without your secrets](#engines-start-without-your-secrets), [Protected files](#protected-files) and [Command guard](#command-guard). None of this is a sandbox. What it protects, and what it doesn't, is in [SECURITY.md](../SECURITY.md#what-openhub-protects-and-what-it-doesnt).
- The debugger chip carries your program's variables, and spend figures stay on this computer.
- Model output is sanitized before it is shown. The chat view loads no remote content.
- HTML previews are model output too. Before one is drawn, scripts, event handlers, forms, frames, embedded media and link targets are removed, and so are `@import` and remote `url()` references in its CSS. It is drawn in a shadow root, so its styles cannot restyle the chat, inside a box that contains layout and paint, so nothing in it can be placed over the chat's own buttons. The chat view's content security policy allows no remote images, styles or fonts either way.
- Live visuals run code the model wrote, in a frame with an origin of its own and no network, storage or access to the chat, with a guard in every loop and function. The guard cannot interrupt one endless built-in call, so code written to do that could still freeze the chat until you reload it. Pictures that tools return are kept in the extension's own folder.
- Files you attach are read on your computer. Those from outside the project are copied into the extension's storage folder, readable by you only, and removed when they were not used for 60 days.
- The copy of your last chat, shown while an engine starts, is a file in the extension's storage folder with secrets masked.
- `!` commands run on your machine (or the remote one the workspace is on) in your shell, as if typed in the terminal; they are off in untrusted workspaces. Their output is saved in `.openhub/shell/` in the project and goes to a model only when you press **Send to agent**.
- A GitHub issue or pull request is read only when you add one, through the GitHub CLI (`gh`) or VS Code's GitHub sign-in, from GitHub's API and nowhere else. Terminal output stays in memory in this window and goes to a model only when you add it.
- Side questions go to the engine and model of the chat, like any message; on engines that cannot branch a session they carry a copy of the conversation. Nothing of them is saved.
- Dictation: OpenHub sends no audio anywhere. The OpenHub Voice add-on records on your computer only while you dictate; with a model on your computer the speech becomes text there, and with your own key it goes to the service you chose. That key is handed to the add-on for one recording at a time and never stored outside Secret Storage. The add-on is installed only when you click **Install OpenHub Voice** (see [The OpenHub Voice add-on](#the-openhub-voice-add-on)).
- What a server marks as a read-only tool is not checked. Such tools run without asking only for the servers you switched that on for.
- Agent setup writes only into the skill folders (`.agents/skills`, links in `.claude/skills`) and the engines' MCP configuration, and records what it installed in its own manifest (`agent-setup.json` in the extension's storage). It never runs a skill's scripts, never changes or removes what it did not install, and writes no key anywhere: servers that need one read it from a variable you set. A catalog request opens a pre-filled GitHub issue in your browser.
- Keeping the computer awake starts the system's own tool (`caffeinate`, `systemd-inhibit`, PowerShell) and nothing else.
- Scheduled messages (Send later) are stored in the extension's storage folder on your machine, with the attachments you chose. They are sent only from this window, at their time.
- The saved model lists (for an instant picker) are plain files in the extension's storage folder. They hold model names and capabilities only, and an engine you have not selected is never asked for its list in the background.
- In an untrusted workspace no engine is started and chat is off, because engines run executables, load project configuration (MCP servers, plugins) and can run tools. Engine settings stored in the workspace (CLI paths, providers, MCP servers) are ignored there.
- Tool permissions: in Ask mode, opencode permission requests, Claude Code tool calls, what Codex wants to do outside its sandbox, and MCP tool calls in Direct BYOK, Copilot and Codex are shown for approval. Claude Code's requests, and the questions it asks you, come through a small MCP server the extension writes to its storage folder and gives the CLI with `--permission-prompt-tool`; it talks only to `127.0.0.1` with a random token for each Claude Code process (for each message when `claudeCode.keepProcess` is off). Codex runs non-interactively, so what it may do is set by `codex.sandbox`. In Auto mode everything is approved without asking.

## Limits worth knowing

- Whether a local model fits is an estimate from its size, its context and your memory. A graphics card is found with NVIDIA's own tool or on a Mac; others show "not detected".
- The reminder that a Claude sign-in ends soon needs a Claude Code CLI that reports the date.
- Codex loads the conversation and starts its MCP servers again for every message (see [How soon a reply starts](#how-soon-a-reply-starts)).
- Codex asks only before something leaves its sandbox, and it has no question card: it asks in plain text and you answer in the chat. Its requests for more rights for a whole reply, and forms of its MCP servers, are refused. What its reviewer decides in Auto mode is something Codex calls unstable: with a Codex that changed it, the line under the reply can be missing.
- The Direct BYOK and Copilot engines are chat with MCP tools (and the tool for asking you questions). They do not edit files on their own; use opencode, Claude Code or Codex for agentic coding.
- Effort levels and model lists are the engine's: Codex lists what your installed CLI knows, so an old CLI can leave out the newest models and levels. Update the CLI when one is missing. Copilot's effort level and context size are set in VS Code's own model picker and cannot be read or changed from here.
- Desktop notifications need VS Code on the same machine as your screen (or WSL); clicking one does not bring VS Code forward, so switch to VS Code yourself, where the badges point to the session. Sound plays only once you have clicked in the chat since it loaded.
- Send later needs VS Code open with the chat loaded at that time. The model cannot schedule a follow-up by itself; you schedule messages.
- The context ring is not shown for Codex, and a reply's "in" adds up every model call of the turn.
- With Direct BYOK and Copilot, a conversation that outgrows the model's context window goes on: long outputs of earlier steps are sent shortened (the model can read one again in full), and when that is not enough the same model summarizes the earliest messages. A line says **Earlier messages were summarized**; **Show** opens the summary. The summary is one extra request, counted in the chat's usage. What you see and what is saved stays whole. If the summary fails, the oldest messages are left out, and the chat says so. Local servers that cut long prompts silently need a context length under **Local models**, or `opencodeHub.direct.maxContextTokens`.
- Direct BYOK asks a busy provider again, twice at most, and says **Groq is busy, trying again** meanwhile. When the connection breaks in the middle of a reply, the chat says **The reply was cut off**, and **Continue** asks for the rest. A tool call that arrives incomplete is not run; the model sends it again.
- A new session does not remember earlier ones on its own. Use `/context` to bring one in, or keep lasting instructions in the files your engine reads (`AGENTS.md`, `CLAUDE.md`).
- Sharing, undo and compaction are available where the engine has them (opencode has all three).
- A side question on OpenCode 1, Codex, Copilot or Direct BYOK sends a copy of the conversation (the newest 80,000 characters), so it costs about as much as a message in a long chat, and a very long conversation is cut from the start.
- `!` command cards stay in the window they were run in; after a reload the logs in `.openhub/shell/` are still there, the cards are not. Interactive commands (ones that wait for you to type) cannot be answered from the chat: run those in the terminal.
- Keeping the computer awake works only while VS Code is open, and on battery it lets the computer sleep.
- A message sent with **Send now** cannot be taken back once the agent has it. OpenCode 1 cannot take a message during a reply at all (Stop and send instead). On Copilot it is OpenHub's own loop, tested without a real Copilot model.
- Plans as documents: Claude Code's plan comes from its plan mode, and opencode's from its `plan` agent; Codex, Direct BYOK and Copilot have no plan step. A plan lives in the window: after a reload, a Claude Code plan that still waits is gone with the reply that asked (send the message again).
- Forms for MCP servers need an engine that passes the server's request on: Direct BYOK, Copilot and Claude Code (with `keepProcess` on) do; OpenCode 1 and Codex do not.
- The secret check finds most secrets, not all, in messages, attached files, pictures and [what agents read](#what-agents-read). How far the last one goes depends on the engine, and it is not a sandbox: a program the agent starts can still read a secret and send it somewhere itself. A token you **Send anyway** stays in the chat's history and the CLI's history files. A few keys can pass: see [what can still pass](#tokens-and-passwords-in-messages).
- Spelling is checked in English only.
- No AI co-author: a commit made through an API (a GitHub MCP tool) or with `git commit --no-verify` skips the git hook, and the hook needs git 2.31 or later; there only the engine's setting and the instruction line apply.
- The secret check before a push sees only `git push` commands an agent runs from OpenHub. A push through an API (a GitHub MCP tool), `git push --no-verify` that you approve, or a script that changes git's environment first, is not checked; and its own patterns can miss a secret in a format they do not know.
- Protected files do not stop shell commands, and the command guard sees opencode's commands only when your opencode config asks about them. With Codex (and Claude Code when it does not ask) a stopped command may already have run.
- Agent setup: skills that start sub-agents or run scripts work fully only where the agent can (opencode, Claude Code, Codex); Copilot and Direct BYOK read their instructions but run no scripts. A remote MCP server signs in per engine (**Sign in** in [MCP servers](#mcp-servers)), and one that needs a key reads it from your environment, not from Saved secrets (yet). A skill updated outside OpenHub shows "Its files were changed" in *Manage* and is not updated by it.
- **Fix with OpenHub** in the Testing view gets the test's name, suites, file and line, not its failure message: VS Code does not let extensions read it. The failure output comes from a failing test run in the terminal in the last 30 minutes, when there is one.
- Dictation needs the OpenHub Voice add-on, on a desktop VS Code (not VS Code for the Web). The shortcut's hold-to-talk needs the chat to have the keyboard focus; from elsewhere the keybinding is a tap.
- Goals live in the window: a reload ends them. An engine whose replies carry no cost has only the round limit.
- Spend before v0.28 had no dates: each session's earlier replies count toward the month it was last used.
- Review changes needs `git`. Changes you make while a reply is being written count as the turn's. Turns of a session started outside the chat (in the engine's own terminal) are not compared. The first snapshot of a very large folder can take a while; when it is not ready within a second and a half the message is sent anyway and that turn's changes are not tracked.

## Development

```bash
npm ci
npm run build          # bundle extension + webview into dist/
npm run watch          # rebuild on change, then press F5 in VS Code
npm run lint && npm run typecheck
npm run package        # → openhub.vsix
npm run diagrams       # draw the diagrams of the docs again (scripts/draw-diagrams.mjs)
npm run prices -- ../models.dev   # refresh the bundled list prices from a clone of github.com/anomalyco/models.dev
npm run stats          # installs and downloads on the Marketplace, Open VSX and GitHub
```

### Tests

| Command | What runs |
|---|---|
| `npm test` | Unit tests |
| `npm run test:e2e` | Engines and the chat controller against the **real** `opencode` (1.x and 2.x), `claude` and `codex` CLIs, each pointed at a local mock model server. Needs `npm run build` first. Suites skip when a CLI is not installed |
| `npm run test:ui` | The real webview bundle in headless Chrome, with screenshots in `test-results/ui/` |
| `npm run test:integration` | The extension inside a real VS Code (Linux: `xvfb-run -a npm run test:integration`) |

To run everything locally: `npm i -g opencode-ai @anthropic-ai/claude-code @openai/codex @xai-official/grok`. OpenCode 2 installs the same `opencode` command as OpenCode 1, so put it in a folder of its own and point the tests at it: `npm i --prefix ~/opencode2 @opencode/cli`, then `OPENCODE2_BIN=~/opencode2/node_modules/.bin/opencode2 npm run test:e2e`. No account is needed for any of the tests.

See [ARCHITECTURE.md](ARCHITECTURE.md) for how the pieces fit together and [CONTRIBUTING.md](../CONTRIBUTING.md) for how to add an engine.

## Releasing and maintaining

Releases are automatic; nobody tags or drafts one by hand.

1. A change that users will notice raises the version (`npm version patch --no-git-tag-version`, or `minor` for a feature) and puts its notes under a `## vX.Y.Z - YYYY-MM-DD` heading, dated the day it ships, at the top of [CHANGELOG.md](../CHANGELOG.md). A unit test fails when the two disagree or a heading has no date.
2. When CI is green on `main` and that version has no release yet, the **Release** workflow creates the tag, builds the `.vsix`, writes the GitHub release from the changelog section, attaches the file and its checksum, and publishes to the Visual Studio Marketplace and Open VSX when they are set up. A push that keeps the version releases nothing.
3. Every Monday the **Model prices** workflow regenerates the list prices behind the cost estimates and, when something changed, commits a patch version that is released the same way.

[MAINTAINING.md](MAINTAINING.md) has the details, where the pictures in these docs come from, the one-time Marketplace set-up, where to see how many people use the extension, and the Claude agent that fixes issues.

## Licence

MIT. Bundled third-party packages and their licences are listed in `dist/THIRD_PARTY_NOTICES.txt` inside the extension.
