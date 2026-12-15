# Windows installation and first setup

WallTouch 0.4.2 is an unsigned development build for a Windows 11 Home or Pro portrait wall display. It installs for the current Windows user only. Use only the current artifact named below after its package verification record is complete. Any older EXE is superseded.

## Prepare the target hardware

1. Complete Windows 11 Home or Pro OOBE and finish Windows Update when convenient.
2. A standard daily Windows account and a separate administrator account are optional security improvements. WallTouch works from an administrator account and does not create, convert, or demote accounts.
3. Connect HDMI for video and audio, USB for touch, and display power. A keyboard and mouse can help during initial setup.
4. Before mounting the display, verify touch and audio in Windows.
5. Set the intended target to 1440 by 2560 portrait and choose 100, 125, or 150 percent scaling as appropriate for the panel.

Physical orientation, touch mapping, and audio routing remain owner-run target gates.

## Copy the installer

Only this file is required to install WallTouch:

- `WallTouch-Setup-0.4.2-UNSIGNED-DEV.exe`

Copy it from the fresh project release to the target computer. `SHA256SUMS.txt` is an optional integrity companion, not an installation dependency. The owner can compare its SHA-256 value if desired, but installation never requires PowerShell, a terminal, or a second file.

Because the development installer is unsigned, Windows SmartScreen can warn. Continue only when the EXE came from the owner-controlled project release. Do not disable SmartScreen, Microsoft Defender, or another Windows security feature.

## Install

1. Double-click `WallTouch-Setup-0.4.2-UNSIGNED-DEV.exe`.
2. The one-click per-user installer creates desktop and Start Menu shortcuts and launches WallTouch when file installation finishes.
3. Complete the visible installation check inside WallTouch.

The unsigned development build has no elevated helper and never requests UAC for WallTouch machine repair. Its bundled PowerShell helper runs in read-only `Check` mode under the signed-in account. WallTouch performs safe per-user steps on a best-effort basis, including application recovery through Windows Package Manager, local defaults, startup registration, and first-party content setup.

Windows 11 Home and Pro are supported. Standard-user operation, Windows Hello, Microsoft Defender, Windows Firewall, Secure Boot, Device Encryption or BitLocker, plugged-in sleep behavior, and the planned display arrangement are optional recommendations. They never prevent WallTouch from reaching the dashboard, and WallTouch never changes them.

When an improvement is available, WallTouch explains the benefit and can open the relevant Windows-owned Settings page. You may ignore it, configure it later, or return to **Settings** > **Check installation**. Windows itself may request administrator approval for a Windows-owned action. WallTouch never receives or stores those credentials.

WallTouch checks an installed Microsoft Edge binary and its Microsoft Authenticode signature before opening an Edge provider process. During the applications step, WallTouch can ask the verified Windows Package Manager to install the exact `Microsoft.Edge` package. It does not scrape a download page or execute a downloaded installer. If Edge, ChatGPT Desktop, or Traffic Research Lab needs attention, WallTouch records that status without blocking the MVP dashboard. The affected integration can remain unavailable until it is repaired.

The installer and setup do not restart Windows automatically. If Windows recommends a restart, the owner performs it explicitly, signs back into the daily account, and reopens WallTouch.

## First-run provisioning

1. Let the local best-effort checks run in their displayed order. Any noncritical failure is recorded as **Optional for now** and setup continues.
2. Weather is optional. To configure it now, enter a city or postal area, search, choose one returned location, then select **Use selected location**.
3. **Companion applications** are optional for MVP testing. WallTouch checks Microsoft Edge, ChatGPT Desktop, and the bundled Traffic Research Lab. Missing Edge or ChatGPT causes one exact automatic Windows Package Manager attempt. An interrupted or failed attempt can be retried later. Traffic Research Lab is bundled and is never installed from the network.
4. Provider sign-ins are optional during installation. To configure one now, select **Open official sign-in**, complete sign-in in its dedicated Edge profile, return to WallTouch, and select **I am signed in**:

   - Google Calendar
   - Google Tasks
   - Google Photos
   - Robinhood
   - ChatGPT web fallback

5. Robinhood always opens at the exact official origin in a dedicated Edge profile. WallTouch does not automate sign-in, multi-factor authentication, trading, or account actions. Robinhood credentials, cookies, balances, and page content remain in Edge and are never returned to WallTouch.
6. Confirm the ChatGPT web fallback separately from the ChatGPT Desktop application check. Desktop verification proves the supported native package identity; the owner-controlled web sign-in prepares the dedicated Edge fallback. One does not satisfy the other. ChatGPT Desktop verification prefers the build-known identity of the current unified application. If it is absent, recovery uses OpenAI's official Store product identity. Windows may identify that Store package as ChatGPT Classic during the current desktop migration. WallTouch accepts only the verified supported identity and never receives ChatGPT credentials or chat content.
7. Traffic Research Lab opens through a dedicated Edge profile at the fixed origin `http://127.0.0.1:47831/`. That stable origin preserves IndexedDB scenario data across WallTouch restarts and upgrades. If port 47831 is unavailable, setup fails closed rather than changing to a random origin.
8. WallTouch never asks for or reads provider credentials, cookies, page content, balances, events, tasks, photos, or chats.
9. Google Photos remains the complete official Google Photos site. WallTouch does not import photos or create a slideshow.
10. The Pokemon guide is bundled offline and needs no external server or user-selected path.

The final MVP state is **WallTouch Ready to test**. Local checks may pass or be recorded as optional. Companion applications, weather, provider sign-ins, machine improvements, and physical display tuning do not block Home. An affected integration can still report unavailable until configured or repaired.

## Repair, Safe Home, upgrade, and uninstall

- Rerunning the same fresh installer repairs application files and opens the resumable installation check. Interrupted Edge or ChatGPT recovery is not recorded as success and can be retried.
- **Settings** > **Check installation** revalidates every local step in order, records noncritical problems as optional, continues through the remaining checks, and preserves provider confirmations.
- Installing a new app version invalidates prior version-specific local evidence and rechecks it. Provider confirmations remain preserved.
- Safe Home keeps providers blocked. It clears only after all local repair checks pass and the first-party renderer remains stable for the recovery interval.
- Uninstall through Windows Settings. The per-user installer preserves WallTouch settings, local module data, Traffic Research Lab browser storage, and dedicated Edge profiles by default. The owner can remove those preserved profile and data directories separately after uninstall if desired.

## Optional integrity check

If the fresh release includes `SHA256SUMS.txt`, an owner who wants an additional integrity check can compare it in PowerShell:

```powershell
$installer = ".\WallTouch-Setup-0.4.2-UNSIGNED-DEV.exe"
$expected = ((Get-Content -LiteralPath ".\SHA256SUMS.txt" -Raw).Trim() -split "\s+")[0]
$actual = (Get-FileHash -Algorithm SHA256 -LiteralPath $installer).Hash.ToLowerInvariant()
if ($actual -ne $expected) { throw "Installer checksum does not match. Do not run it." }
```

This check is optional and does not change the one-double-click install contract.

## Build a fresh development release

On the development machine:

```powershell
npm install
npm run package:win
```

The packaging pipeline runs lint, tests, resource validation, a release-isolated unsigned-development build, x64 NSIS packaging, packaged-resource verification, and checksum creation. Do not treat an older ignored `release` directory as current after source changes.

## Pending validation gates

Automated package verification is not a substitute for these development-machine checks:

- Normal double-click install and expected unsigned warning.
- Official provider launches using Microsoft-verified Edge.
- Repair preservation of settings and provider profiles.
- Default uninstall preservation of user data and profiles.

The removed UAC-cancel gate is not applicable because this unsigned build exposes no WallTouch elevation path.

The fresh package then needs these clean-machine and target checks:

- Clean Windows 11 Home or Pro x64 VM installation without Node.js or developer tools.
- Target mini PC installation.
- Physical USB touch mapping, portrait orientation, scaling, and HDMI audio.
- Provider sign-in and Edge-profile persistence.
- Startup after a real reboot.
- Installed Safe Home recovery, repair, and uninstall behavior.
