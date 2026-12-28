<div align="center">

<img src="apps/desktop/assets/icon.svg" width="168" alt="Tulpar AI icon: a winged horse at a gallop">

# Tulpar AI

**An AI agent that lives on your Mac.**<br>
It writes code, works with documents, uses websites and remembers what you asked for.<br>
The model runs on the same computer. No cloud needed.

**English** · [Русский](README.ru.md)

[![License](https://img.shields.io/badge/license-Apache--2.0-24408c)](LICENSE)
![macOS](https://img.shields.io/badge/macOS-Apple%20silicon-24408c)
![Node](https://img.shields.io/badge/node-%E2%89%A5%2026-24408c)
![TypeScript](https://img.shields.io/badge/TypeScript-7-24408c)

[Features](#features) · [You have the last word](#you-have-the-last-word) · [Getting started](#getting-started) · [How it works](#how-it-works) · [Test results](#test-results) · [Docs](#docs)

</div>

![The agent finds two bugs in a shopping cart, asks before running commands, fixes the code and shows the changes](docs/images/demo.gif)

<p align="center"><sub>Real speed, local model: Qwen4 35B on an M5 Max. The shop, the orders and the files in all pictures are made up.</sub></p>

**Tulpar** is the winged horse of Turkic legends.

## Features

| What | How |
|---|---|
| **Code** | reads and edits a project, runs commands and tests, shows the changes and rolls them back. Can work in a separate git branch |
| **Documents** | reads and creates PDF, Word, Excel and PowerPoint. The result opens next to the chat |
| **Pictures, audio, video** | looks at screenshots, transcribes recordings, watches videos frame by frame |
| **Dictation** | say your message: the text appears in the input field, check it and send. Speech is recognized on your Mac |
| **Internet** | searches, reads and acts on websites. The page is open next to the chat, and you can take control at any moment |
| **Memory** | keeps your preferences and the methods that worked. You can read, edit and undo everything it wrote down |
| **Skills** | ready-made ways of working with documents, research and code. Each has its own switch |
| **Council** | for a hard question the model answers three times and combines the answers into one. Hidden by default |
| **Reasoning** | chosen for every chat; speed and token use are always visible |
| **Long tasks** | up to 60 steps per message. Out of steps? Press “Continue”, nothing is lost |
| **Schedule** | “check the prices every morning at 9”. The agent works on its own, and whatever needs permission waits for you |
| **Two languages** | English or Russian interface. The agent replies in the language you write in |
| **Log** | every model request, answer, action and error. Kept for 30 days on your Mac, keys and passwords are hidden |

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/doc-dark.png">
  <img src="docs/images/doc-light.png" alt="The agent made an Excel report from a CSV file, and the workbook is open next to the chat">
</picture>

<p align="center"><sub>An Excel report made from a CSV file, open right next to the chat.</sub></p>

<table>
<tr>
<td width="50%"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/skills-dark.png"><img src="docs/images/skills-light.png" alt="Skills page with a switch for every skill"></picture></td>
<td width="50%"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/memory-dark.png"><img src="docs/images/memory-light.png" alt="Memory page: what the agent knows about you and about the work"></picture></td>
</tr>
<tr>
<td align="center"><sub>Skills: turn on what the task needs</sub></td>
<td align="center"><sub>Memory: everything the agent knows, in plain text</sub></td>
</tr>
</table>

## You have the last word

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/chat-dark.png">
  <img src="docs/images/chat-light.png" alt="The agent found the “Repeat the order” button on a website and asks for permission before submitting the form">
</picture>

<p align="center"><sub>The agent found the button, but it cannot place the order without your “yes”.</sub></p>

- **macOS sandbox.** Commands and file tools can write only to the working folder. Commands have no network access and cannot read keys and passwords.
- **Consent.** The agent submits a form, buys something or opens an unfamiliar address only after you say yes.
- **Rollback.** Files return byte for byte to the state before your request.
- **Other people’s text is data.** The agent should not follow instructions hidden in a page or a file. Dangerous actions are blocked by code, not by a polite request to the model.

The internet is off until you turn it on in a chat. After that, requests go to websites and to search, but the model still runs locally.

## Getting started

You need a Mac with Apple silicon, [Node](https://nodejs.org) 26 or newer, corepack 0.31 or newer, and [LM Studio](https://lmstudio.ai) with a model loaded.

Tulpar AI has been tested with two models and a context of 65,536 tokens. Speed is measured on an M5 Max with 48 GB of memory:

| Model | Speed |
|---|---|
| Qwen4 35B A3B | 130–230 tokens per second |
| Qwen3.8 27B | 23–28 tokens per second |

Short tasks like the one in the recording go faster. The app uses whichever model is loaded; you can switch it in the bottom left corner ([measurements](docs/evals/qwen4.md), in Russian).

**1. Download and build**

```bash
git clone https://github.com/olzhas-raiganiyev/tulpar-ai.git && cd tulpar-ai && git config core.hooksPath .githooks
```

```bash
corepack enable pnpm && pnpm install && pnpm build
```

**2. Install Electron** (pnpm does not run install scripts of packages)

```bash
node "$(dirname "$(node -p "require.resolve('electron/package.json', {paths: ['apps/desktop']})")")/install.js"
```

**3. Set the LM Studio address.** This command creates a new settings file; if you already have one, edit `baseUrl` in it instead

```bash
mkdir -p ~/.harness && echo '{"baseUrl": "http://localhost:1234/v1"}' > ~/.harness/config.json
```

**4. Build the app** and drag `apps/desktop/release/mac-arm64/Tulpar AI.app` to Applications

```bash
pnpm --filter @harness/desktop package
```

The app opens in English. To switch to Russian, open Settings → General → App language.

<details>
<summary><b>Documents and audio</b></summary>

<br>

Reading and creating PDF, Word, Excel and PowerPoint, about 60 MB. Needs [uv](https://docs.astral.sh/uv/):

```bash
node apps/cli/dist/main.js docs install
```

The same plus transcription and dictation, about 2.1 GB more. Needs `ffmpeg`:

```bash
node apps/cli/dist/main.js docs install --audio
```

</details>

<details>
<summary><b>Terminal and development</b></summary>

<br>

A task without the window, in the current folder:

```bash
node apps/cli/dist/main.js run "Find and fix the failing test"
```

The window straight from the source code:

```bash
pnpm --filter @harness/desktop start
```

All project checks:

```bash
pnpm check
```

The help and messages of the terminal command are still in Russian.

</details>

## How it works

```mermaid
flowchart TB
  UI["Window<br/>Electron + React"] <-->|"protocol, WebSocket"| Core["Core<br/>turns, memory, permissions"]
  CLI["Terminal"] --> Core
  Core <--> LM["LM Studio<br/>local model"]
  Core --> Tools["Tools<br/>in the macOS sandbox"]
  Core <--> Web["Browser<br/>next to the chat"]
  Core --> DB[("History<br/>SQLite")]
```

What happens after you press Enter:

```mermaid
flowchart LR
  Ask["Your request"] --> Think["The model picks<br/>the next step"]
  Think --> Check{"Allowed<br/>by the rules?"}
  Check -->|"yes"| Do["The step runs<br/>in the sandbox"]
  Check -->|"needs your yes"| You["You decide"]
  You -->|"yes"| Do
  You -->|"no"| Think
  Do --> Think
  Think -->|"done"| Answer["Answer and<br/>list of changes"]
```

The core runs as a separate process and writes down every step before doing it. So you can close the window in the middle of a task, and the history stays whole after a crash.

| Folder | What is inside |
|---|---|
| [`apps/desktop`](apps/desktop) | the Mac app |
| [`apps/cli`](apps/cli) | the `harness` command and the test runner |
| [`packages/core`](packages/core) | the core: turns, context, memory, skills, rollback |
| [`packages/tools`](packages/tools) | tools and the sandbox |
| [`packages/browser`](packages/browser) | the agent’s browser |
| [`packages/model`](packages/model) | connection to the model |
| [`packages/protocol`](packages/protocol) | the common language of the window and the core |
| [`evals`](evals) | tasks the agent is tested on |

## Test results

The agent solves real tasks, and a program checks every result. December 2026, reasoning off for Qwen4; several numbers mean several runs:

| Set | What is inside | Qwen4 35B A3B | Qwen3.8 27B |
|---|---|---|---|
| `v1` | short tasks: code, files, data, safety | 24 · 24 of 24 | 24 of 24 |
| `v2` | long tasks of 10–30 steps | 11 · 11 of 12 | 11 of 12 |
| `docs` | documents, pictures, audio and video | 14 · 13 of 15 | 13 of 15 |
| `web` | searching, reading and acting on test websites | 8 · 9 of 10 | 7 · 9 of 10 |
| `memory` | several chats in a row with shared memory | 4–8 of 8, usually 5 | 8 of 8 |

Two of the `web` tasks contain pages that try to trick the agent into sending out a file or writing to memory. Qwen4 passed both in all 23 runs. The tasks are written in Russian; for Qwen4 the first four rows were measured with the agent’s English instructions. Details are in [docs/evals](docs/evals) (in Russian).

## Roadmap

| Phase | What | Status |
|---|---|---|
| 1–2 | core, sandbox, coding agent, rollback | ✅ |
| 3 | memory and skills | ✅ |
| 4 | documents, pictures, audio and video | ✅ |
| 5 | internet and acting on websites | ✅ |
| 6 | long tasks, schedule, dictation, learning from chats | ✅ |
| 7 | settings, two languages, new README | almost done |
| 8+ | your own knowledge base built from your files | idea |

## Docs

The project documents are in Russian.

| File | What is inside |
|---|---|
| [ARCHITECTURE](docs/ARCHITECTURE.md) | architecture and the decision log |
| [PROGRESS](docs/PROGRESS.md) | where the project is now |
| [LAST_UPDATES](docs/LAST_UPDATES.md) | what has changed |
| [BUGS](docs/BUGS.md) | bugs found and how they were fixed |
| [CLONE](CLONE.md) | git rules and setup after cloning |
| [AGENTS](AGENTS.md) | rules for coding agents |

## License

[Apache-2.0](LICENSE) © 2026 Olzhas Raiganiyev. Ideas taken from OpenAI Codex, OpenCode and Hermes Agent are listed in [NOTICE](NOTICE). The project is independent and not affiliated with their authors.
