import { useState, type JSX } from "react";
import type { RobinhoodConnectionSnapshot } from "../../../shared/robinhood";

type ActionResult = void | Promise<void>;
export interface RobinhoodSettingsActions {
  readonly connect: () => ActionResult;
  readonly refresh: () => ActionResult;
  readonly disconnect: () => ActionResult;
}

export interface RobinhoodSettingsProps {
  readonly snapshot: RobinhoodConnectionSnapshot;
  readonly actions: RobinhoodSettingsActions;
}

export function RobinhoodSettings({ snapshot, actions }: RobinhoodSettingsProps): JSX.Element {
  const [busy, setBusy] = useState<"connect" | "refresh" | "disconnect" | null>(null);
  const [error, setError] = useState(false);
  const run = (kind: NonNullable<typeof busy>, action: () => ActionResult): void => {
    setBusy(kind);
    setError(false);
    void Promise.resolve().then(action).catch(() => setError(true)).finally(() => setBusy(null));
  };
  const connected = snapshot.state === "connected" || snapshot.state === "stale";
  return (
    <section id="settings-portfolio" tabIndex={-1} className="settings-group robinhood-settings" aria-label="Robinhood connection" data-testid="robinhood-settings">
      <div><span className="kicker">PORTFOLIO</span><h2>Robinhood</h2><p>Authorization is read-only in WallTouch. WallTouch requests only account and portfolio summaries.</p></div>
      <div className="robinhood-settings-body">
        <p>Agentic onboarding may be required by Robinhood before the connection is available.</p>
        {snapshot.state === "authorizing" && <p role="status">Finish connecting in your browser…</p>}
        {!connected && snapshot.state !== "authorizing" && <button className="primary-button" type="button" disabled={busy !== null} onClick={() => run("connect", actions.connect)}>Connect Robinhood — opens browser</button>}
        {connected && <div className="robinhood-connected-summary">
          <div><strong>{snapshot.accountLabel ?? "Robinhood connected"}</strong><small>{snapshot.updatedAt ? `Updated ${new Date(snapshot.updatedAt).toLocaleString()}` : "Waiting for first refresh"}</small></div>
          <div className="robinhood-settings-actions">
            <button className="secondary-button" type="button" disabled={busy !== null} onClick={() => run("refresh", actions.refresh)}>Refresh Robinhood</button>
            <button className="secondary-button danger-button" type="button" disabled={busy !== null} onClick={() => run("disconnect", actions.disconnect)}>Disconnect Robinhood</button>
          </div>
        </div>}
        {error && <p className="field-error" role="alert">The Robinhood connection action could not be completed. Try again.</p>}
      </div>
    </section>
  );
}
