# Changelog

OpenHub Voice versions are released on their own, as `voice-vX.Y.Z`. OpenHub's own changes are in the [main changelog](https://github.com/rohit-chandra/openhub/blob/main/CHANGELOG.md).

## v0.2.2 - 2026-12-22

### Fixed
- **A network problem is named.** When a download or your own speech service cannot be reached, the message says whether it was the connection, the address, a proxy or a certificate, instead of "fetch failed". The error also carries a `cause`, which OpenHub 0.38 uses to offer the right fix.
- What was measured about a model's speed is used by the very next recording, and stays forgotten after **Measure again**, also on a slow disk.

## v0.2.1 - 2026-12-22

### Added
- **The speech model can load before you click.** With an OpenHub version that supports it, resting the pointer on the microphone button loads the model, so the first words appear sooner. That never opens the microphone, and a model that is then not used is unloaded after 20 seconds. New command `openhubVoice.warm`; `status().warm` says it is there.
- **OpenHub can say when the model is still loading**: a new `model` event (`loading`, then `ready`) while the microphone already records.

### Changed
- **X-ASR stays loaded longer**: 5 minutes after a recording in Balanced (was 1) and 10 in Performance (was 3), because it needs about a third of Nemotron's memory. Nemotron's times and Eco's 30 seconds are unchanged.
- What you say while the model loads is kept in a buffer with a limit of 2 minutes. If the model is still not there by then, the recording stops and says so.
- The 60 seconds without words after which a recording stops now count from when the model is loaded.

### Fixed
- Stopping while the model was still loading could lose the words when loading took more than 15 seconds. The recording now waits up to a minute for the model, and says so if it never loads.
- Stopping twice in a row could end the recording before its last words arrived.
- Stopping right after starting, before the microphone was open, could leave the microphone open until the next recording. It is now closed, or never opened.
- Changing Processor use between recordings could keep two copies of the same model in memory.

## v0.2.0 - 2026-12-19

### Added
- **Levels**, chosen in OpenHub 0.35 as Processor use: Eco (one processor thread, moves to a lighter model above 0.5 s of work per second of speech, unloads after 30 s, 10 level updates a second), Balanced (two threads, moves when Nemotron can't keep up, unloads after a minute) and Performance (never moves, stays loaded 3 minutes).
- **X-ASR Streaming Zipformer** (480 ms, int8, punctuation; English and Chinese; 134 MB, Apache 2.0) from sherpa-onnx's release, checked by size and SHA-256. Streams words like Nemotron at about a third of its processor time (0.18 s per second of speech on one thread of an i7-7700HQ, against 0.59 s). It is the lighter model a Nemotron moves to when it is downloaded; Moonshine otherwise.
- **The move to a lighter model is remembered** on this computer (`speed.json` in the add-on's storage folder: the model, seconds of work per second of speech, threads, level), so the next recording starts with it at once. `status().speed` reports it; the new command `openhubVoice.forgetSpeed` ("Measure again") forgets it.
- `status()` marks Nemotron · English as `legacy`: OpenHub 0.35 no longer offers it. A copy already downloaded keeps working, and OpenHub before 0.35 can still download it.
- `node voice/scripts/bench.mjs --models <folder>` (for contributors): what dictation costs on this computer, per model and thread count, with load time and memory; `--old` adds how 0.1.1 ran it, `--nemotron` and `--moonshine` pick other model folders. Each run gets a process of its own.

### Changed
- Dictation asks much less of the computer. Measured with `voice/scripts/bench.mjs` on a recording that is a little under half speech, on the four-core laptop (Intel i7-7700HQ) where the fan sped up whenever the microphone was on: Nemotron went from 1.15 s to 0.34–0.50 s of processor time for each second of dictation (4 threads before, 2 now), and Moonshine Tiny from 0.70 s to 0.30 s, with the same words recognised.
  - **Pauses cost next to nothing.** Nemotron worked as hard on silence as on speech. The pause detector (Silero VAD, already downloaded with the model) now listens first, and the model gets only speech: from 0.64 s before a voice is heard, so the first word stays whole, until 2 s after it stops.
  - **Processor threads rest between pieces of audio.** onnxruntime's threads kept their cores busy while waiting for the next piece ("spinning"). That is now off, through an options file (`onnxruntime.conf`, two lines, no data of yours) in the add-on's storage folder. If the engine cannot start with it, the next recording goes without.
  - **Ten messages a second instead of about a hundred** between the microphone and the recogniser: audio is passed on in pieces of a tenth of a second.
  - **At most 2 processor threads** instead of up to 4. On that laptop 4 threads were no faster than 2 and used about half as much processor time again.
  - **The microphone level goes to OpenHub 15 times a second** instead of 30.
- Memory:
  - **One speech model in memory at a time.** Dictating with hints turned on loaded another copy of Nemotron (about 1 GB) for every branch you dictated on, and after a switch to the light model both stayed loaded. A recording that needs a different model now starts a fresh speech engine, which costs about 4 s of loading while the microphone already records.
  - **The model is unloaded one minute after the last recording**, instead of three.
- Whether Nemotron can keep up is now judged against the speech it was given, not against the pauses it skipped.

## v0.1.1 - 2026-12-19

### Fixed
- OpenHub 0.31.0 kept asking to install OpenHub Voice after it was installed. 0.1.0 started only when OpenHub called one of its commands, and OpenHub looked for those commands before calling them, which VS Code lists only once the add-on has started.

- A recording no longer ends, and OpenHub no longer says the microphone is not allowed, when the system reports a hiccup on the microphone: a dropped buffer (`XRUN`, `INPUT_OVERFLOW`), a switch to another input device it already followed, no real-time priority for the audio thread, or an error while the microphone is being closed. Seen on Windows right after a dictation had worked. Real failures still end it, with the system's own words in the message.

### Changed
- Starts with VS Code (and right after an install, without a reload) and tells OpenHub it is there. Starting only registers its commands: the microphone, the speech engine and the network are still used only when you dictate or download a model.

## v0.1.0 - 2026-12-18

### Added
- First version: microphone capture and on-device speech-to-text for OpenHub's dictation, installed only when you choose it in OpenHub.
- Three downloadable models, each checked by size and SHA-256: Nemotron Speech Streaming (English, default), Nemotron 3.5 ASR Streaming (about 80 languages) and Moonshine Tiny (light English fallback). Downloads resume after a break and can be cancelled.
- Dictation with your own key: one request per stretch of speech to the OpenAI-compatible endpoint you set in OpenHub.
- Optional hotwords (project and branch names), automatic switch to the light model when the computer is too slow, and stops by itself after 60 seconds without words or 10 minutes in total.
- One package per platform: Windows x64 and Arm64, macOS Intel and Apple silicon, Linux x64 and Arm64.
- Command **OpenHub Voice: Remove all speech models**.

### Not tested yet
- Recording from a real microphone, on any system; anything on Windows or macOS. Recognition, downloads and BYOK were tested on Linux x64 with sound files in place of a microphone.
