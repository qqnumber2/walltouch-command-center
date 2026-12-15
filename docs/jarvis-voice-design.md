# JARVIS theme and local voice — September 21, 2026

The requested outcome is a WallTouch dashboard inspired by Iron Man's JARVIS, with useful spoken control of the user's existing connected home. Keep all existing widgets, settings access, saved themes, accounts and boards. Target the Intel N100 without continuous video or a large local language model.

Add a distinct cyan/amber instrument-panel theme with a central arc-style voice control and real weather, clock, Hue, Spotify, tasks, calendar, portfolio and drawing widgets. Use original vector geometry, not film assets. Keep static and reduced-motion modes functional.

Use Windows System.Speech through a fixed, packaged worker with JSON stdin/stdout. Detect installed speech support without recording. Explicit tap-to-talk starts one bounded capture. Optional wake listening is enabled per app session by a visible toggle, waits for “Hey Jarvis”, then captures one utterance. Stop cancels the worker; suspend/lock, renderer loss and app shutdown release the microphone. No audio recordings or transcript files are saved. Synthesis runs without recognition to avoid self-triggering. Windows default input selection supports USB microphones without app-specific drivers.

Bounded local commands dispatch existing app APIs and report success only after completion. Ambiguous names, unknown commands and low-confidence recognition cannot silently execute. General questions have an explicit Send to Ask AI action, using the existing configured key and conversation history; only the recognized text is sent. Cloud answers do not execute device commands.

Verify parser refusal cases, cancellation and worker failures, shell-only IPC, theme coverage, responsive layouts and isolated packaged startup. Do not use the owner's microphone or live connected devices for automated QA. The first real microphone test remains user initiated.

Hardware: Windows reports PX275h display and a Realtek capture endpoint; English US recognition is installed. Pixio's official specifications list audio output but no built-in microphone. A capture endpoint alone does not establish a usable physical microphone.

Implementation sequence: worker/contracts and cancellation; command routing and UI; theme registration and vector composition; focused tests, browser/native checks; package and install preserving owner data.
