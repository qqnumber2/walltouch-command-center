import type { JSX } from "react";

export function SpotifySetupGuide({ disabled, onOpenDashboard, onClose }: {
  readonly disabled: boolean;
  readonly onOpenDashboard?: () => void;
  readonly onClose: () => void;
}): JSX.Element {
  return <section className="spotify-setup-guide" aria-label="Spotify setup guide">
    <header><span className="kicker">ONE-TIME SETUP</span><h3>Bring Spotify into WallTouch</h3></header>
    <ol>
      <li><strong>Create or choose your developer app</strong><p>Sign in at developer.spotify.com/dashboard and create an app for WallTouch, or select your existing app. Spotify requires the owner of a Development Mode app to have Premium. Review Spotify’s terms when creating it.</p></li>
      <li><strong>Set the return address and account access</strong><p>In app Settings, save the exact Redirect URI shown below, without a port number. WallTouch adds a temporary local port when you connect. Do not replace 127.0.0.1 with localhost.</p><p>Under Users Management, add the Spotify account you will connect to the app’s allowlist. Signing in can succeed while API access still fails if that account is not allowed.</p></li>
      <li><strong>Save the client ID, then connect</strong><p>Copy the app’s Client ID into the field below and save it. WallTouch uses PKCE and does not need your Spotify password or client secret here. Choose Connect Spotify and approve access.</p><p>When connected, open Spotify on your PC, phone, or speaker and start a song. Return to WallTouch → Media to choose that Spotify Connect device and control it here. WallTouch is a remote control; it does not play Spotify audio itself.</p></li>
    </ol>
    <div className="spotify-setup-guide-actions">
      {onOpenDashboard && <button type="button" className="primary-button spotify-touch-control" disabled={disabled} onClick={onOpenDashboard}>Open Spotify developer dashboard — opens browser</button>}
      <button type="button" className="secondary-button spotify-touch-control" onClick={onClose}>Close Spotify setup guide</button>
    </div>
  </section>;
}
