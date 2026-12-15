# WallTouch Command Center

WallTouch is a touch-first home control center and digital whiteboard for a wall-mounted Windows display. Available integrations show provider information inside WallTouch; the Apps shelf also exposes local tools and explicit external shortcuts. Signing into a provider website alone does not authorize its API connection. WallTouch does not ask you to enter provider passwords or one-time codes into its own controls.

## Development installer

The Windows deliverable is one per-user, one-click x64 NSIS installer named `WallTouch-Setup-<version>-UNSIGNED-DEV.exe`; the source version is in `package.json`. It creates desktop and Start Menu shortcuts and preserves user data and dedicated Edge profiles on default uninstall. Use the matching hardware verification record to check what was actually tested in a build; an installer is not proof that every integration or theme is complete.

Only an installer produced by the current `package:win` pipeline and accompanied by its current verification record should be transferred to the WallTouch mini PC. Any older EXE in the ignored release directory is superseded.

The development build is intentionally unsigned, so SmartScreen can warn. Do not disable SmartScreen, Microsoft Defender, or other Windows security controls. A checksum companion can be used for optional integrity verification, but the EXE alone preserves the one-double-click install contract.

The unsigned per-user app has no elevated helper. Machine remediation is not automatic. WallTouch runs a read-only local check, then routes incomplete account, power, security, or display requirements to fixed Windows-owned Settings pages. During the resumable applications step it verifies Edge and ChatGPT, attempts exact Windows Package Manager recovery when needed, and reports when Windows requires owner confirmation. WallTouch never accepts package IDs, paths, commands, or ports from the renderer.

## Target setup

The target is Windows 11 Pro using a standard daily account, a separate protected administrator account, and a wall-mounted 1440 by 2560 portrait touch display. Complete Windows OOBE and Windows Update before installation. Connect HDMI for video and audio, USB for touch, and display power. Confirm physical touch mapping, orientation, scaling, and audio on the target hardware.

For account connections, start in **Settings** and use the section shortcuts at the top:

- **Google:** use Connect Google and complete the authorization it opens. If configuration is missing, the in-app guide helps import the complete Desktop credentials JSON and resolve API/audience setup errors. Return to WallTouch and verify Calendar and Tasks each show LIVE with a recent sync, then choose the calendars/task lists to display. A successful browser sign-in is not the completion check.
- **Spotify:** choose Guide me through Spotify setup, configure the developer app as shown, save its Client ID, then connect. Media controls an available Spotify Connect device; it is not an audio player embedded in WallTouch.
- **Hue lights:** find the local bridge or enter its IP, then follow the physical bridge-button pairing instructions. This is separate from signing into Alexa or a Hue website.
- **Recipes:** configure the recipe-image search key through Set up recipe images. **Photos:** select a local folder when ready. Google Photos/OneDrive website shortcuts do not populate this local photo library.
- **Portfolio:** use the Robinhood connection and confirm that read-only data appears inside WallTouch. Website login alone is not proof of portfolio API access.

Provider sign-in and setup pages open only after the corresponding explicit action. Apps entries distinguish native integration, local embedded tools, Windows applications and website shortcuts. Pin or hide entries with Customize apps; hidden entries remain recoverable there. Alexa/Matter/local-hub control is not implemented yet and should not be treated as an available integration.

Traffic Research Lab and the Pokemon guide are cataloged as local embedded tools. Traffic Research Lab uses a verified bundled application at the fixed local origin `http://127.0.0.1:47831/`; a port conflict does not select a random port. Check installed behavior as well as catalog availability when verifying a release.

Use Settings → Check installation for local installation/repair checks. A readiness label or legacy provider confirmation does not prove that API data is synchronized: verify each connection in its own section. Default uninstall preserves WallTouch user data and dedicated Edge profiles.

## Build a fresh development installer

```powershell
npm install
npm run package:win
```

The unsigned-development pipeline runs the full source checks, builds the release-isolated x64 application, validates packaged resources and the ASAR, and writes the optional SHA-256 companion. Strict production promotion remains blocked on authenticated integrated visual evidence, Authenticode signing, and clean-machine acceptance.

See [Windows installation and provisioning](docs/INSTALL_WINDOWS.md), [product gate](docs/PRODUCT_GATE.md), and [architecture](docs/ARCHITECTURE.md).
