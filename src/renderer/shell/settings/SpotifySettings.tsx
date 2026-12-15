import { AlertTriangle, CircleCheck, ExternalLink, Music2, RefreshCw, Save, Unplug, X } from "lucide-react";
import { useRef, useState, type FormEvent, type JSX } from "react";
import { spotifyClientIdSchema, type SpotifyRuntimeSnapshot } from "../../../shared/spotify";
import { SpotifySetupGuide } from "./SpotifySetupGuide";

const spotifyRedirectUri = "http://127.0.0.1/spotify/callback";
const minimumTouchTarget = 72;

type SpotifyActionResult = void | Promise<void>;
type BusyAction = "configure" | "connect" | "cancel" | "refresh" | "disconnect" | "dashboard";

export interface SpotifySettingsActions {
  readonly openDashboard?: () => SpotifyActionResult;
  readonly configureClientId: (clientId: string) => SpotifyActionResult;
  readonly connect: () => SpotifyActionResult;
  readonly cancel: () => SpotifyActionResult;
  readonly refresh: () => SpotifyActionResult;
  readonly disconnect: () => SpotifyActionResult;
}

export interface SpotifySettingsProps {
  readonly snapshot: SpotifyRuntimeSnapshot;
  readonly actions: SpotifySettingsActions;
}

function targetStyle(): { readonly minHeight: number } {
  return { minHeight: minimumTouchTarget };
}

function stateLabel(state: SpotifyRuntimeSnapshot["connection"]["state"]): string {
  switch (state) {
    case "connected": return "Connected";
    case "offline": return "Offline";
    case "premium-required": return "Premium required";
    case "access-denied": return "API access denied";
    case "error": return "Needs attention";
    default: return "Ready to connect";
  }
}

export function SpotifySettings({ snapshot, actions }: SpotifySettingsProps): JSX.Element {
  const { connection } = snapshot;
  const [clientId, setClientId] = useState("");
  const [busy, setBusy] = useState<BusyAction | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [setupOpen, setSetupOpen] = useState(false);
  const actionGeneration = useRef(0);

  const run = (key: BusyAction, action: () => SpotifyActionResult, failureMessage: string): void => {
    if (busy !== null && !(key === "cancel" && busy === "connect")) return;
    const generation = ++actionGeneration.current;
    setBusy(key);
    setActionError(null);
    let result: SpotifyActionResult;
    try {
      result = action();
    } catch {
      setActionError(failureMessage);
      setBusy(null);
      return;
    }
    void Promise.resolve(result).catch(() => {
      if (generation === actionGeneration.current) setActionError(failureMessage);
    }).finally(() => {
      if (generation === actionGeneration.current) setBusy(null);
    });
  };

  const saveClientId = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    const parsed = spotifyClientIdSchema.safeParse(clientId);
    if (!parsed.success) {
      setActionError("Enter the 32 letters or numbers from your Spotify app client ID.");
      return;
    }
    run("configure", () => actions.configureClientId(parsed.data), "The Spotify client ID could not be saved. Try again.");
  };

  const connectedOrOffline = connection.state === "connected" || connection.state === "offline";
  const reconnect = connection.state === "premium-required" || connection.state === "error" || connection.account !== null;
  const authorizationPending = connection.state === "authorizing" || busy === "connect" || busy === "cancel";

  return (
    <section id="settings-spotify" tabIndex={-1} className={`settings-group spotify-settings spotify-settings-${connection.state}`} aria-label="Spotify connection" data-testid="spotify-settings">
      <header className="spotify-settings-heading">
        <div className="spotify-heading-mark"><Music2 aria-hidden="true" /></div>
        <div>
          <span className="kicker">MUSIC + CONNECT</span>
          <h2>Spotify</h2>
          <p>{connectedOrOffline ? "Native Spotify Connect control" : "Connect once, then keep playback inside WallTouch."}</p>
        </div>
      </header>

      <div className="spotify-settings-body">
        {!authorizationPending && <>
          <button type="button" className="secondary-button spotify-touch-control" style={targetStyle()} aria-expanded={setupOpen} disabled={busy !== null} onClick={() => setSetupOpen(!setupOpen)}>
            {connection.state === "unconfigured" ? "Guide me through Spotify setup" : "Repair Spotify setup"}
          </button>
          {setupOpen && <SpotifySetupGuide disabled={busy !== null}
            onOpenDashboard={actions.openDashboard ? () => run("dashboard", actions.openDashboard!, "The Spotify dashboard could not open. Open developer.spotify.com/dashboard yourself and follow the steps here.") : undefined}
            onClose={() => setSetupOpen(false)} />}
        </>}
        {!authorizationPending && (connection.state === "unconfigured" || setupOpen) && (
          <div className="spotify-client-setup">
            <div className="spotify-setup-copy">
              <h3>Add your Spotify app</h3>
              <p>Create an app in the Spotify developer dashboard. Add this exact Redirect URI:</p>
              <code>{spotifyRedirectUri}</code>
              {connection.clientIdConfigured && <p>Saving a different client ID disconnects this Spotify account. Connect again after saving. Leaving this panel does not change your setup.</p>}
            </div>
            <form className="spotify-client-form" onSubmit={saveClientId}>
              <label htmlFor="spotify-client-id">Spotify client ID</label>
              <div>
                <input
                  id="spotify-client-id"
                  name="spotify-client-id"
                  type="text"
                  autoComplete="off"
                  autoCapitalize="none"
                  spellCheck="false"
                  maxLength={32}
                  value={clientId}
                  style={targetStyle()}
                  disabled={busy !== null}
                  onChange={(event) => { setClientId(event.target.value); setActionError(null); }}
                />
                <button className="primary-button spotify-touch-control" type="submit" style={targetStyle()} disabled={busy !== null}>
                  <Save aria-hidden="true" />{busy === "configure" ? "Saving…" : "Save client ID"}
                </button>
              </div>
            </form>
          </div>
        )}
        {connection.state === "unconfigured" ? null : authorizationPending ? (
          <div className="spotify-authorizing" role="status">
            <div className="spotify-state-icon"><ExternalLink aria-hidden="true" /></div>
            <div>
              <span className="spotify-state-label">SIGN-IN IN PROGRESS</span>
              <h3>Finish connecting in your browser</h3>
              <p>Approve WallTouch in Spotify. This screen updates when you return.</p>
              {connection.authorizationExpiresAt && <small>Authorization window closes {new Date(connection.authorizationExpiresAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}.</small>}
            </div>
            <button className="secondary-button spotify-touch-control" type="button" style={targetStyle()} disabled={busy !== null && busy !== "connect"} onClick={() => run("cancel", actions.cancel, "Spotify authorization could not be canceled. Try again.")}>
              <X aria-hidden="true" />{busy === "cancel" ? "Canceling…" : "Cancel Spotify connection"}
            </button>
          </div>
        ) : connectedOrOffline ? (
          <>
            <div className="spotify-connected-summary">
              <div className={`spotify-state-icon spotify-state-icon-${connection.state}`}><CircleCheck aria-hidden="true" /></div>
              <div>
                <span className={`spotify-state-label spotify-state-label-${connection.state}`}>{stateLabel(connection.state)}</span>
                <h3>{connection.account?.displayName ?? "Spotify account"}</h3>
                <p>{connection.state === "offline" ? (connection.message ?? "WallTouch will refresh when Spotify is reachable.") : "Your account is ready for Media and Today controls."}</p>
              </div>
            </div>
            <div className="spotify-settings-actions">
              <button className="secondary-button spotify-touch-control" type="button" style={targetStyle()} disabled={busy !== null} onClick={() => run("refresh", actions.refresh, "Spotify could not be refreshed. Try again.")}>
                <RefreshCw aria-hidden="true" className={busy === "refresh" ? "spin" : undefined} />{busy === "refresh" ? "Refreshing…" : "Refresh Spotify"}
              </button>
              <button className="secondary-button danger-button spotify-touch-control" type="button" style={targetStyle()} disabled={busy !== null} onClick={() => run("disconnect", actions.disconnect, "Spotify could not be disconnected. Try again.")}>
                <Unplug aria-hidden="true" />{busy === "disconnect" ? "Disconnecting…" : "Disconnect Spotify"}
              </button>
            </div>
          </>
        ) : (
          <div className="spotify-connect-step">
            <div className="spotify-state-icon"><AlertTriangle aria-hidden="true" /></div>
            <div>
              <span className={`spotify-state-label spotify-state-label-${connection.state}`}>{stateLabel(connection.state)}</span>
              <h3>{connection.state === "access-denied" ? "Check Spotify app access" : connection.state === "premium-required" ? "Playback control needs Premium" : reconnect ? "Reconnect Spotify" : "Connect Spotify"}</h3>
              {connection.message && <p>{connection.message}</p>}
              {connection.state === "premium-required" && <p>Spotify Premium is required to control playback from WallTouch.</p>}
              {connection.state === "access-denied" && <p>This response does not identify a single cause. Use Repair Spotify setup to check account access and permissions. A playback action may also be restricted by the device or content.</p>}
              {(connection.state === "needs-action" || connection.state === "error") && <p>In the Spotify developer dashboard, allowlist exactly {spotifyRedirectUri}.</p>}
            </div>
            {connection.state === "access-denied" ? <div className="spotify-access-actions">
              <button className="primary-button spotify-touch-control" type="button" style={targetStyle()} disabled={busy !== null} onClick={() => run("refresh", actions.refresh, "Spotify access could not be checked. Try again.")}><RefreshCw aria-hidden="true" />{busy === "refresh" ? "Checking access…" : "Retry Spotify access"}</button>
              <button className="secondary-button spotify-touch-control" type="button" style={targetStyle()} disabled={busy !== null} onClick={() => run("connect", actions.connect, "Spotify could not start authorization. Try again.")}><ExternalLink aria-hidden="true" />Reconnect Spotify — opens browser</button>
            </div> : <button className="primary-button spotify-touch-control" type="button" style={targetStyle()} disabled={busy !== null} onClick={() => run("connect", actions.connect, "Spotify could not start authorization. Try again.")}>
              <ExternalLink aria-hidden="true" />{reconnect ? "Reconnect Spotify — opens browser" : "Connect Spotify — opens browser"}
            </button>}
          </div>
        )}

        {actionError && <p className="field-error spotify-action-error" role="alert">{actionError}</p>}
      </div>
    </section>
  );
}
