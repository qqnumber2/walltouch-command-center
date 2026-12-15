import { useId, useRef, useState, type JSX } from "react";
import type { GoogleConnectionSnapshot, GoogleProviderHealthState, InformationReason } from "../../../shared/information";
import { GoogleClientIdSetup } from "./GoogleClientIdSetup";
import type { GoogleSetupPage } from "../../../shared/contracts";
import { GoogleSetupHelp, type GoogleSetupIssue } from "./GoogleSetupHelp";
import { GoogleSelections, type GoogleSelectionOption } from "./GoogleSelections";

type GoogleProviderId = "calendar" | "tasks";
type GoogleActionResult = void | Promise<void>;

export interface GoogleConnectionActions {
  readonly openSetupPage?: (page: GoogleSetupPage) => GoogleActionResult;
  readonly configureClientId: (clientId: string) => GoogleActionResult;
  readonly importCredentials: () => GoogleActionResult;
  readonly connect: () => GoogleActionResult;
  readonly cancel: () => GoogleActionResult;
  readonly refresh: (connection: GoogleProviderId) => GoogleActionResult;
  readonly disconnect: () => GoogleActionResult;
  readonly setCalendarSelection: (ids: readonly string[]) => GoogleActionResult;
  readonly setTaskListSelection: (ids: readonly string[]) => GoogleActionResult;
}

export interface GoogleConnectionTileProps {
  readonly snapshot: GoogleConnectionSnapshot;
  readonly actions: GoogleConnectionActions;
  readonly calendars?: readonly GoogleSelectionOption[] | null;
  readonly taskLists?: readonly GoogleSelectionOption[] | null;
}

type BusyAction = "configure" | "import" | "connect" | "cancel" | "calendar" | "tasks" | "disconnect" | "calendar-selection" | "tasks-selection" | "setup-page";

const providerLabels: Record<GoogleProviderId, string> = { calendar: "Calendar", tasks: "Tasks" };

const stateLabels: Record<GoogleProviderHealthState, string> = {
  disconnected: "Disconnected",
  connecting: "Refreshing",
  live: "Live",
  stale: "Cached",
  offline: "Offline",
  "needs-action": "Needs action",
  error: "Unavailable"
};

function reasonCopy(reason: InformationReason | undefined): string | null {
  switch (reason) {
    case "oauth-client-required": return "Import your downloaded Google Desktop credential JSON below, then connect again. A client ID alone is not enough.";
    case "authorization-expired": return "Google authorization has expired.";
    case "scope-required": return "Permission is missing for this Google service.";
    case "api-not-enabled": return "Enable this service API in the connected Google Cloud project.";
    case "account-not-allowed": return "Add this account as a test user or update the OAuth audience.";
    case "rate-limited": return "Google asked WallTouch to wait before trying again.";
    case "offline": return "WallTouch is offline. Cached Google data remains available.";
    case "calendar-resync-required": return "Calendar needs a complete resynchronization.";
    case "provider-unavailable": return "Google is temporarily unavailable.";
    case "result-limited": return "The displayed collection reached its safe size limit.";
    default: return null;
  }
}

function lastSyncCopy(updatedAt: string | null): string {
  if (!updatedAt) return "Not synchronized yet";
  return `Last sync ${new Date(updatedAt).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}`;
}

interface ProviderRowProps {
  readonly accountConnected: boolean;
  readonly id: GoogleProviderId;
  readonly status: GoogleConnectionSnapshot[GoogleProviderId];
  readonly disabled: boolean;
  readonly run: (key: BusyAction, action: () => GoogleActionResult) => void;
  readonly actions: GoogleConnectionActions;
  readonly onSetup: (provider: GoogleProviderId, issue: GoogleSetupIssue) => void;
}

function ProviderRow({ id, status, accountConnected, disabled, run, actions, onSetup }: ProviderRowProps): JSX.Element {
  const label = providerLabels[id];
  const reason = reasonCopy(status.reason);
  const readyToSync = accountConnected && status.state === "disconnected" && status.reason === undefined;
  const action = (() => {
    if (readyToSync) {
      return <button className="secondary-button" type="button" disabled={disabled} onClick={() => run(id, () => actions.refresh(id))}>Sync {label}</button>;
    }
    if (status.state === "live") {
      return <button className="secondary-button" type="button" disabled={disabled} onClick={() => run(id, () => actions.refresh(id))}>Refresh {label}</button>;
    }
    if (status.state === "stale" || status.state === "offline" || status.state === "error") {
      return <button className="secondary-button" type="button" disabled={disabled} onClick={() => run(id, () => actions.refresh(id))}>Retry {label}</button>;
    }
    if (status.state === "needs-action" || status.state === "disconnected") {
      const issue = status.reason;
      if (issue === "api-not-enabled" || issue === "account-not-allowed" || issue === "oauth-client-required") {
        return <button className="secondary-button" type="button" disabled={disabled} onClick={() => onSetup(id, issue)}>Fix {label} setup</button>;
      }
      const finishSetup = status.reason === "scope-required";
      return <button className="secondary-button" type="button" disabled={disabled} onClick={() => run("connect", actions.connect)}>{finishSetup ? `Finish ${label} setup — opens browser` : `Reconnect ${label} — opens browser`}</button>;
    }
    return null;
  })();

  return (
    <div className="google-provider-row" role="group" aria-label={`Google ${label} connection`}>
      <div className="google-provider-name"><strong>{label}</strong><span className={`google-health-state google-health-${status.state}`}>{readyToSync ? "Ready to sync" : stateLabels[status.state]}</span></div>
      <div className="google-provider-detail"><small>{lastSyncCopy(status.updatedAt)}</small>{reason && <p>{reason}</p>}</div>
      <div className="google-provider-action">{action}</div>
    </div>
  );
}

export function GoogleConnectionTile({ snapshot, actions, calendars = null, taskLists = null }: GoogleConnectionTileProps): JSX.Element {
  const [busy, setBusy] = useState<BusyAction | null>(null);
  const [failedAction, setFailedAction] = useState<BusyAction | null>(null);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [selectionsOpen, setSelectionsOpen] = useState(false);
  const [persistentAccessHelpOpen, setPersistentAccessHelpOpen] = useState(false);
  const selectionsId = useId();
  const [help, setHelp] = useState<{ provider: GoogleProviderId | null; issue: GoogleSetupIssue } | null>(null);
  const actionGeneration = useRef(0);
  const run = (key: BusyAction, action: () => GoogleActionResult): void => {
    const generation = ++actionGeneration.current;
    setBusy(key);
    setFailedAction(null);
    void Promise.resolve().then(action).catch(() => {
      if (generation === actionGeneration.current) setFailedAction(key);
    }).finally(() => {
      if (generation === actionGeneration.current) setBusy(null);
    });
  };
  const account = snapshot.account;
  const connectedEnoughForHealth = account.state === "connected" || account.state === "needs-action";
  const authorizationPending = account.state === "connecting" || busy === "connect" || busy === "cancel";
  const authorizationExpired = account.reason === "authorization-expired";
  const activeHelp = help && (help.provider ? snapshot[help.provider].reason : account.reason) === help.issue ? help : null;
  const onSetup = (provider: GoogleProviderId, issue: GoogleSetupIssue): void => setHelp({ provider, issue });
  const onOpenPage = actions.openSetupPage ? (page: GoogleSetupPage): void => run("setup-page", () => actions.openSetupPage!(page)) : undefined;
  const failureReason = failedAction === "calendar" || failedAction === "tasks" ? snapshot[failedAction].reason : account.reason;
  const error = failedAction === null ? null
    : failedAction === "setup-page" ? "The Google setup page could not open. You can use the steps here in Google Cloud Console and return to WallTouch."
      : failedAction === "import" ? "The credential file could not be imported. Select the downloaded Desktop app JSON, not a Web app credential file, and try again."
        : reasonCopy(failureReason) ?? "This Google action did not finish. Review the connection status here before trying again.";

  return (
    <section id="settings-google" tabIndex={-1} className="settings-group google-connection-tile" aria-label="Google connection" data-testid="google-connection-tile">
      <header className="google-connection-heading">
        <div><span className="kicker">CALENDAR + TASKS</span><h2>Google</h2></div>
        {account.accountLabel && <strong className="google-account-label">{account.accountLabel}</strong>}
      </header>
      <div className="google-connection-body">
        {account.state === "unconfigured" && !authorizationPending && <GoogleClientIdSetup disabled={busy !== null} onSave={(clientId) => run("configure", () => actions.configureClientId(clientId))} onImport={() => run("import", actions.importCredentials)} onOpenPage={onOpenPage} />}
        {account.state === "disconnected" && !authorizationPending && <div className="google-account-state"><div><h3>Not connected</h3><p>Connect one Google account for native Calendar and Tasks synchronization.</p></div><button className="primary-button" type="button" disabled={busy !== null} onClick={() => run("connect", actions.connect)}>Connect Google — opens browser</button></div>}
        {authorizationPending && <div className="google-account-state"><p role="status">Waiting for Google authorization in the system browser…</p><button className="secondary-button" type="button" disabled={busy === "cancel"} onClick={() => run("cancel", actions.cancel)}>Cancel</button></div>}
        {account.state !== "unconfigured" && !authorizationPending && <div className="google-advanced-setup">
          {account.state === "connected" && <button className="secondary-button" type="button" aria-expanded={advancedOpen} onClick={() => setAdvancedOpen(!advancedOpen)}>Advanced Google setup</button>}
          {(account.state !== "connected" || advancedOpen) && <div className="google-client-import"><p>Import the downloaded Desktop credential JSON to add or repair the complete sign-in configuration.</p><button className="secondary-button" type="button" disabled={busy !== null} onClick={() => run("import", actions.importCredentials)}>Import / repair Google credentials</button></div>}
        </div>}
        {account.state === "needs-action" && !authorizationPending && <div className="google-account-state google-account-needs-action"><div><h3>Google needs attention</h3><p>{reasonCopy(account.reason) ?? "Google needs account attention."}</p>{authorizationExpired && <p>Apps left in External / Testing may require Reconnect Google every seven days.</p>}</div>
          {account.reason === "account-not-allowed" || account.reason === "oauth-client-required"
            ? <button className="primary-button" type="button" disabled={busy !== null} onClick={() => setHelp({ provider: null, issue: account.reason as GoogleSetupIssue })}>{account.reason === "account-not-allowed" ? "Review Google account access" : "Review Google credentials"}</button>
            : <button className="primary-button" type="button" disabled={busy !== null} onClick={() => run("connect", actions.connect)}>Reconnect Google — opens browser</button>}
        </div>}
        {connectedEnoughForHealth && !authorizationPending && <div className="google-advanced-setup">
          <button type="button" className="secondary-button" aria-expanded={persistentAccessHelpOpen} onClick={() => setPersistentAccessHelpOpen(!persistentAccessHelpOpen)}>Avoid weekly Google reconnects</button>
          {persistentAccessHelpOpen && <section className="google-setup-help" aria-label="Keep Google connected">
            <p>WallTouch renews access automatically while Google authorization remains valid. An External / Testing Google Cloud project limits Calendar and Tasks authorization to seven days.</p>
            <ol>
              <li>Select the Google Cloud project that owns WallTouch’s Desktop credentials.</li>
              <li>Open Google Auth Platform → Audience and change Publishing status from Testing to In production using Publish app. Complete any setup Google requests.</li>
              <li>Reconnect Google once after publishing to receive a new authorization. The existing seven-day authorization keeps its original expiry.</li>
            </ol>
            <p>Google can still require sign-in if access is revoked or an account policy requires it.</p>
            {actions.openSetupPage && <button type="button" className="secondary-button" disabled={busy !== null} onClick={() => run("setup-page", () => actions.openSetupPage!("audience"))}>Open Google audience — opens browser</button>}
          </section>}
        </div>}
        {connectedEnoughForHealth && !authorizationPending && <div className="google-provider-list">
          <ProviderRow id="calendar" status={snapshot.calendar} accountConnected={account.state === "connected"} disabled={busy !== null} run={run} actions={actions} onSetup={onSetup} />
          <ProviderRow id="tasks" status={snapshot.tasks} accountConnected={account.state === "connected"} disabled={busy !== null} run={run} actions={actions} onSetup={onSetup} />
        </div>}
        {activeHelp && !authorizationPending && <GoogleSetupHelp issue={activeHelp.issue} provider={activeHelp.provider} disabled={busy !== null} onOpenPage={onOpenPage}
          onCheck={() => activeHelp.issue === "api-not-enabled" && activeHelp.provider ? run(activeHelp.provider, () => actions.refresh(activeHelp.provider!)) : run("connect", actions.connect)}
          onImport={() => run("import", actions.importCredentials)} onClose={() => setHelp(null)} />}
        {account.state === "connected" && !authorizationPending && (calendars !== null || taskLists !== null) && <div className="google-selection-disclosure">
          <button type="button" className="secondary-button google-selection-toggle" aria-expanded={selectionsOpen} aria-controls={selectionsId} onClick={() => {
            setSelectionsOpen(!selectionsOpen);
            if (!selectionsOpen && busy === null) run("tasks", () => actions.refresh("tasks"));
          }}>
            <span>Choose calendars and task lists</span>
            <small>{snapshot.selectedCalendarIds.length} calendar{snapshot.selectedCalendarIds.length === 1 ? "" : "s"} · {snapshot.selectedTaskListIds.length} task list{snapshot.selectedTaskListIds.length === 1 ? "" : "s"} selected</small>
          </button>
          <div id={selectionsId} hidden={!selectionsOpen}>{selectionsOpen && <GoogleSelections
          calendars={calendars}
          taskLists={taskLists}
          selectedCalendarIds={snapshot.selectedCalendarIds}
          selectedTaskListIds={snapshot.selectedTaskListIds}
          disabled={busy !== null}
          onCalendarSelectionChange={(ids) => run("calendar-selection", () => actions.setCalendarSelection(ids))}
          onTaskListSelectionChange={(ids) => run("tasks-selection", () => actions.setTaskListSelection(ids))}
          />}</div>
        </div>}
        {connectedEnoughForHealth && !authorizationPending && <div className="google-connection-footer"><button className="secondary-button danger-button" type="button" disabled={busy !== null} onClick={() => run("disconnect", actions.disconnect)}>Disconnect Google</button></div>}
        {error && <p className="field-error" role="alert">{error}</p>}
      </div>
    </section>
  );
}
