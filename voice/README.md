# OpenHub Voice

Microphone and on-device speech-to-text for [OpenHub](https://marketplace.visualstudio.com/items?itemName=rohit-chandra.openhub)'s dictation. Installed only when you choose it in OpenHub.

OpenHub's chat view cannot use the microphone (VS Code webviews are not allowed to), and OpenHub itself may run in WSL, over SSH or in a container, where there is no microphone. OpenHub Voice is a small companion that always runs on your own computer, next to the microphone, and sends the text to OpenHub. It does nothing on its own: it has no buttons, no settings and no views. It starts with VS Code only to register its commands and tell OpenHub it is there; the microphone and the network are used only when you dictate or download a model, and the speech engine also when you rest the pointer on OpenHub's microphone button, to load the model early. OpenHub offers it when you first press the microphone button; OpenHub never installs it for you and does not depend on it.

## What it records, and when

- **Only while you dictate.** Recording starts when you press OpenHub's microphone button and stops when you press it again, cancel, send, or hide the chat. It also stops by itself after **60 seconds without a recognised word** and after **10 minutes** in total.
- **Pointing at the microphone button does not record.** It only loads the speech model into memory, so the first words appear sooner. A model loaded that way and not used is unloaded after 20 seconds. Needs an OpenHub version that asks for it.
- **No words are lost while the model loads.** Recording starts at once, and what you say is kept in memory (at most 2 minutes of it; then the recording stops and says so) until the model is ready and turns it into text.
- **Nothing is saved.** Audio stays in memory while it is turned into text and is then dropped. No recording, transcript or log of what you said is written to disk. (The storage folder holds the models you downloaded and `onnxruntime.conf`, two fixed lines of options for the speech engine.)
- The microphone test in OpenHub's settings records 3 seconds and reports only how loud it was.

## Where the audio goes

| You choose in OpenHub | Where the audio goes |
|---|---|
| A **local model** (the default) | **Nowhere.** Speech is recognised on your computer's CPU. No network request is made while you dictate. |
| **Your own key** (BYOK) | To the OpenAI-compatible endpoint you configured in OpenHub (`POST {baseUrl}/audio/transcriptions`), one request per stretch of speech between pauses, as 16 kHz mono WAV. The key is passed for that one recording, held only in memory, and never written or logged. |

The only other network requests OpenHub Voice makes are the model downloads you ask for, from the k2-fsa/sherpa-onnx release on GitHub (and the 644 KB pause detector, fetched with the first model, or before the first BYOK recording if you never downloaded one). No telemetry.

## Models and licences

Models are not part of this extension. You download the one you want from OpenHub's settings; it comes from the [`asr-models` release of k2-fsa/sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx/releases/tag/asr-models), is checked against its exact size and SHA-256, and is unpacked into VS Code's storage folder for this extension.

| Model | For | Download | Licence |
|---|---|---|---|
| Nemotron 3.5 ASR Streaming 0.6B (560 ms, int8) | **Nemotron · all languages**, the default: English and about 80 other languages, chosen in OpenHub or detected automatically. Punctuation and capitals, streams words as you speak. About 1 GB of memory while loaded. | 475 MB | [OpenMDW License Agreement 1.1](https://github.com/OpenMDW/openmdw) |
| X-ASR Streaming Zipformer, 480 ms (int8, with punctuation) | **X-ASR · balanced**: English and Chinese, punctuation and capitals, streams words as you speak at about a third of Nemotron's processor time. About 350 MB of memory. The lighter model Eco and Balanced move to when it is downloaded. | 134 MB | [Apache License 2.0](https://huggingface.co/GilgameshWind/X-ASR-zh-en) |
| Moonshine Tiny (quantised) | **Moonshine · light**: English on slow or low-memory computers (about 200 MB of memory); text a phrase at a time. The lighter model when X-ASR is not downloaded. | 30 MB | [MIT](https://github.com/moonshine-ai/moonshine/blob/main/LICENSE) (English models) |
| Nemotron Speech Streaming 0.6B (560 ms, int8) | **Nemotron · English**, the default of 0.1.x. No longer offered by OpenHub 0.35 and later; a copy already downloaded keeps working until you remove it. | 464 MB | [NVIDIA Open Model License](https://www.nvidia.com/en-us/agreements/enterprise-software/nvidia-open-model-license/). *Licensed by NVIDIA Corporation under the NVIDIA Open Model License.* |
| Silero VAD | Finding pauses: for Moonshine and BYOK, and so that Nemotron only works while you speak | 0.6 MB | [MIT](https://github.com/snakers4/silero-vad/blob/master/LICENSE) |

Recognition runs with [sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx) (Apache-2.0), which ships inside the extension with ONNX Runtime. See `THIRD_PARTY_NOTICES.txt`.

To remove every downloaded model: Command Palette → **OpenHub Voice: Remove all speech models**. Run it before uninstalling if you want the disk space back: the models live in VS Code's storage folder for this extension (`globalStorage/rohit-chandra.openhub-voice`).

## Platforms

One package per platform, each with only its own native libraries: Windows x64 and Arm64, macOS Intel and Apple silicon, Linux x64 and Arm64.

| Platform | Microphone capture |
|---|---|
| Windows x64, macOS, Linux | [node-cpal](https://github.com/saeta-eth/node-cpal) (WASAPI, CoreAudio, ALSA), shipped inside; nothing to install |
| Linux, when ALSA cannot open the microphone | `pw-record`, `parecord` or `arecord`, if one is installed |
| Windows Arm64 | Windows PowerShell and the waveIn API, both part of Windows |

On macOS the first recording asks for microphone permission for Visual Studio Code. If it was refused, allow it in System Settings → Privacy & Security → Microphone and restart VS Code.

> **Status of 0.1.1:** recognition, downloads and BYOK were tested end to end on Linux x64, with sound files instead of a microphone. Recording from a real microphone has not been tested on any system yet, and nothing has been run on Windows or macOS. Please report what happens: [issues](https://github.com/rohit-chandra/openhub/issues).

## For OpenHub: the contract

Commands work across the local and remote extension hosts; extension exports do not. Every command returns a JSON value and never throws; a failure is `{ ok: false, error: { code, message, cause? } }` (`cause`: what went wrong with the network, for example a proxy or a certificate) with `code` one of `bad_args`, `unknown_model`, `not_installed`, `language`, `busy`, `no_session`, `no_openhub`, `unsupported`, `mic`, `download`, `internal`. Types: `voice/src/contract.ts`.

| Command | Argument | Returns |
|---|---|---|
| `openhubVoice.status` | none | `{ version, platform, arch, supported, mic: 'unknown'\|'ok'\|'denied'\|'none', models: [{ id, name, languages, sizeBytes, installed, licence: { name, url, notice? }, legacy? }], speed?: [{ model, workPerSecond, threads, level, movedTo?, at }], warm?: true }` (`legacy`, `speed`: 0.2.0; `warm`: 0.2.1) |
| `openhubVoice.downloadModel` | `{ id }` | `{ ok }` at once; progress and the outcome arrive as `download` events. A broken download resumes when started again. |
| `openhubVoice.cancelDownload` | `{ id }` | `{ ok }` |
| `openhubVoice.removeModel` | `{ id }` | `{ ok }` |
| `openhubVoice.start` | `{ sessionId, source: 'local'\|'byok', model?, language?, hotwords?, useHotwords?, byok?: { baseUrl, model, apiKey, headers? }, level?: 'eco'\|'balanced'\|'performance', autoFallback? }` (`autoFallback` is read only without `level`) | `{ ok }` once the microphone is open. One recording at a time: another start gets `busy`. |
| `openhubVoice.warm` | the fields of `start` for a local recording, without `sessionId` | `{ ok, state: 'ready'\|'busy'\|'failed' }` once the model is loaded (0.2.1; there when `status().warm` is `true`). Never opens the microphone. `busy`: a recording is running or took over. `failed`: it could not be loaded; the next `start` tries again and says why. |
| `openhubVoice.stop` | `{ sessionId, cancel, reason?: 'user'\|'hidden' }` | `{ ok }` after the last `final` and the `stopped` event were sent. While the model is still loading it waits up to a minute for it, so nothing said is lost. A second stop waits for the same end; `cancel: true` ends it at once. |
| `openhubVoice.forgetSpeed` | — | `{ ok }`: forget what was measured on this computer (0.2.0). |
| `openhubVoice.test` | none | `{ ok, mic, peakLevel, message? }` after recording 3 s |

Model ids: `nemotron-multi`, `xasr-zh-en`, `moonshine-en`, and the older `nemotron-en` (status marks it `legacy: true`). Without `model`: Nemotron · all languages for any language, else for English the older English Nemotron, X-ASR or Moonshine, and for Chinese X-ASR, whichever is installed. A model asked for a language it does not know answers `language`.

Levels (`level`):

| | Eco | Balanced | Performance |
|---|---|---|---|
| Threads | 1 | 2 (1 on a one-core machine) | 2 |
| A Nemotron model moves to a lighter one above | 0.5 s of work per second of speech | 0.9 s | never |
| Engine process ends after the last recording | 30 s | 60 s | 3 min |
| The same when only X-ASR is loaded | 30 s | 5 min | 10 min |
| `level` events per second | 10 | 15 | 15 |

The lighter model is X-ASR when it is downloaded and knows the language, else Moonshine for English. The measurement (3 to 15 s into a recording, of the speech the model was given) is kept per model and thread count in `speed.json` in the storage folder and reported in `status().speed`; Eco and Balanced then start the next recording with the lighter model and send `fallback` with `remembered: true`. `openhubVoice.forgetSpeed` deletes it. Without `level` (OpenHub 0.31 to 0.34): `autoFallback` with the 0.9 s rule, Moonshine only, 15 levels a second, nothing remembered.

The add-on starts with VS Code (`onStartupFinished`, which is also right after an install without a reload) and by any of its commands, and sends `{ type: 'ready', version }` once OpenHub's command exists (a few tries over 25 s). OpenHub also finds it by running `openhubVoice.status`.

Events go to OpenHub's command `openhub.voiceEvent`, one object per call, in order. When that command does not exist, `start` fails with `no_openhub` and nothing is recorded.

| Event | Meaning |
|---|---|
| `{ sessionId, type: 'level', value }` | 0..1, RMS in dBFS from -60 to 0, quick to rise and slow to fall; at most 15 a second |
| `{ sessionId, type: 'model', state }` | `loading`: the microphone is open and the model is still loading; `ready`: it is there (0.2.1; not sent when the model was loaded already) |
| `{ sessionId, type: 'partial', text }` | The whole unfinished phrase so far; `''` when it became final |
| `{ sessionId, type: 'final', text }` | **All** finalised text since `start`. Each `final` repeats the previous one and adds to its end. |
| `{ sessionId, type: 'stopped', reason, message? }` | `user`, `cancel` (no final text is sent), `silence`, `limit`, `hidden`, `error`, `mic` |
| `{ type: 'download', id, received, total, done?, error? }` | Bytes so far of the model (and the pause detector, the first time). `done: true` once unpacked and checked. |
| `{ sessionId, type: 'fallback', from?, to, why, remembered? }` | A Nemotron model moved to a lighter one (see Levels), or, with `remembered`, the recording started with it because of an earlier measurement. Text already final stays. |

Hotwords (`useHotwords: true` with up to 100 `hotwords`, such as the project and branch names) switch Nemotron to beam search, about 15% slower, and can push similar-sounding words towards a hotword. Off by default.

## Development

From the repository root:

```bash
npm ci && npm ci --prefix voice
npm test                    # unit tests, OpenHub's and voice/test/unit
npm run build:voice         # voice/dist
VOICE_MODELS=/path/to/unpacked/models npm run test:voice:e2e
npm run package:voice -- --target linux-x64   # voice/out/openhub-voice-linux-x64-<version>.vsix
```

What dictation costs on a computer (processor seconds for each second of dictation, per model and thread count; add `--old` to compare with how 0.1.1 ran):

```bash
npm run build:voice && node voice/scripts/bench.mjs --models /path/to/unpacked/models
```

It plays a clip that is a little under half speech through the real recogniser thread at real-time pace. Real-time pace matters: the cost of threads that wait between pieces of audio does not show at full speed.

`VOICE_MODELS` is a folder holding the unpacked model folders (as named in the release) and `silero_vad.onnx`; each suite skips when its model is missing. The end-to-end tests run the real engine process with a WAV file played at real-time pace in place of the microphone (`OPENHUB_VOICE_TEST_WAV`, read only by the test capture source) and BYOK against a server on 127.0.0.1.

How it is built: `src/extension.ts` registers the commands; `src/voice.ts` runs a recording; `src/engine/main.ts` is a child process forked with VS Code's own runtime (`ELECTRON_RUN_AS_NODE=1`), which owns the microphone (`src/engine/capture.ts`) and a worker thread running sherpa-onnx (`src/engine/recognizer.ts`), so a crash in native code ends only that process. Audio goes to that thread in pieces of a tenth of a second (`Batcher`); while the model loads it waits in a `Backlog` in `main.ts`, in order and at most 2 minutes. In front of the streaming models a `SpeechGate` (`src/audio.ts`, Silero VAD) lets through only speech with 0.64 s before it and 2 s after it, because those models cost as much for silence as for speech; and onnxruntime runs on at most 2 threads without thread spinning (`ORT_CONFIG` in `src/models.ts`, handed to sherpa-onnx as `cpu:<file>`; `voice.ts` stops naming the file if the engine ever ends while loading with it). The engine process holds one model: `voice.ts` starts a fresh one when a recording needs another model or other hints, or after a switch to the light model, and `engineProcess.ts` ends it some time after the last recording (`idleAfter` in `src/models.ts`) or 20 s after a model was loaded ahead (`warm`) and not used. Downloads stream to disk in the extension host (so VS Code's proxy settings apply) and are unpacked in another child process.
