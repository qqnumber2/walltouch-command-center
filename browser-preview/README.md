# Current-source browser preview

Run `npm run dev:web` from this checkout, then open http://127.0.0.1:5174/shell.html.
The preview uses the real current shell, Home, Apps catalog, theme manifest,
composition and verified theme asset loader. Voltage is the initial theme.
Hot reload reflects renderer edits without a release build or installation.

The small preview label identifies public synthetic sample data. This entry
imports the checked-in Today fixture and code-owned application catalog; it
never reads or copies the installed owner's profile. Settings are temporary.
Native Windows services, external launches, integrations and physical-touch
qualification are unavailable. The web-only Vite alias renders ordinary
browser buttons; production contact admission and Electron configuration are
unchanged. This preview is for layout/navigation/game review, not hardware
touch certification. Drag/gesture controls requiring native admission remain
outside this preview's scope.

The server binds only to loopback and fails if port 5174 is occupied. Stop the
old preview before restarting. `/shell.html` is the entry point. Browser-only
files are outside the production renderer entry and no mock IPC is installed.
