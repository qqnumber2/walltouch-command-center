import { AlertTriangle, CheckCircle2, Circle, Download, LoaderCircle, MapPin, RotateCw } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type JSX } from "react";
import type { ShellApi } from "../../../shared/contracts";
import {
  officialApplicationIds,
  type OfficialApplicationCode,
  type OfficialApplicationId,
  type OfficialApplicationStatus
} from "../../../shared/applications";
import {
  isProvisioningReady,
  isProvisioningStepTerminal,
  provisioningStepIds,
  type ProvisioningSnapshot,
  type ProvisioningStatus,
  type ProvisioningStepId,
  type ProvisioningStepInput
} from "../../../shared/provisioning";
import type { WeatherLocationChoice } from "../../../shared/weather";

type SetupApi = Pick<ShellApi,
  | "runProvisioningStep"
  | "repairProvisioning"
  | "retryProvisioningStep"
  | "searchWeatherLocations"
  | "openProvisioningSettings"
  | "exportProvisioningReport"
>;

interface ProvisioningViewProps {
  initialState: ProvisioningSnapshot;
  api: SetupApi;
  mode: "firstRun" | "repair";
  safeRecoveryActive?: boolean;
  onLaunch: () => void;
  onOpenConnections?: () => void;
  onStateChange?: (state: ProvisioningSnapshot) => void;
  onBusyChange?: (busy: boolean) => void;
}

const stepDetails: Record<ProvisioningStepId, { title: string; explanation: string }> = {
  preflight: { title: "Preflight check", explanation: "Supports Windows 11 Home or Pro x64 and checks connectivity, free space, and the build-known SHA-256 resource manifest." },
  machine: { title: "Machine settings", explanation: "Checks optional wall-display improvements without blocking setup." },
  display: { title: "Display and touch", explanation: "Checks for the planned 1440 by 2560 portrait display and reported touch support." },
  defaults: { title: "WallTouch defaults", explanation: "Applies the approved local providers, news source, and guide address." },
  applications: { title: "Official applications", explanation: "Checks Microsoft Edge, ChatGPT, and Traffic Research Lab when available. Missing apps do not block WallTouch." },
  weather: { title: "Weather location", explanation: "Optionally stores one selected public location without showing service details." },
  localFeatures: { title: "Local features", explanation: "Checks news, recipes, and the local strategy guide without retaining test content." },
  startup: { title: "Start at sign-in", explanation: "Checks that WallTouch starts after the daily Windows account signs in." }
};

const applicationDetails: Record<OfficialApplicationId, { title: string; explanation: string }> = {
  microsoftEdge: {
    title: "Microsoft Edge",
    explanation: "WallTouch checks the Windows-owned browser and its verified publisher. You can continue if this check needs attention."
  },
  chatgptDesktop: {
    title: "ChatGPT Desktop",
    explanation: "WallTouch installs when Windows permits it, then verifies the official desktop application. This remains optional for MVP testing."
  },
  trafficResearchLab: {
    title: "Traffic Research Lab",
    explanation: "WallTouch verifies the bundled local application and its protected launch service. A problem is reported without blocking the dashboard."
  }
};

const applicationCodeExplanations: Record<OfficialApplicationCode, string> = {
  "microsoft-edge-verified": "Microsoft Edge and its publisher are verified.",
  "microsoft-edge-install-required": "Microsoft Edge is not ready yet. Review Installed apps if Windows needs owner action, then choose Check applications again.",
  "microsoft-edge-owner-action-required": "Windows needs owner action before Microsoft Edge can finish installing. Review Installed apps, then choose Check applications again.",
  "microsoft-edge-timeout": "Microsoft Edge installation timed out. Check the Windows connection, then choose Check applications again.",
  "microsoft-edge-failed": "Microsoft Edge could not be installed or verified. Choose Check applications again after reviewing Windows app installation.",
  "microsoft-edge-publisher-invalid": "The installed Microsoft Edge publisher could not be verified. Repair or reinstall Edge before checking again.",
  "chatgpt-desktop-verified": "ChatGPT Desktop and its official Store identity are verified.",
  "chatgpt-desktop-install-required": "ChatGPT Desktop is not ready yet. Review Installed apps if Windows needs owner action, then choose Check applications again.",
  "chatgpt-desktop-owner-action-required": "Windows needs owner action before ChatGPT Desktop can finish installing. Review Installed apps, then choose Check applications again.",
  "chatgpt-desktop-timeout": "ChatGPT Desktop installation timed out. Check the Windows connection, then choose Check applications again.",
  "chatgpt-desktop-failed": "ChatGPT Desktop could not be installed or verified. Choose Check applications again after reviewing Windows app installation.",
  "chatgpt-desktop-publisher-invalid": "The installed ChatGPT publisher could not be verified. Repair or reinstall the official Store app before checking again.",
  "chatgpt-desktop-identity-invalid": "The installed ChatGPT app does not match WallTouch's official Store identity. Repair or reinstall the official app before checking again.",
  "traffic-research-lab-verified": "Traffic Research Lab files and its fixed local service are verified.",
  "traffic-research-lab-install-required": "Traffic Research Lab is missing from this WallTouch installation. Run WallTouch installer repair, then choose Check applications again.",
  "traffic-research-lab-owner-action-required": "Traffic Research Lab needs WallTouch installer repair before it can start. Repair WallTouch, then choose Check applications again.",
  "traffic-research-lab-timeout": "Traffic Research Lab did not start in time. Close WallTouch, restart it, then choose Check applications again.",
  "traffic-research-lab-failed": "Traffic Research Lab could not be verified. Run WallTouch installer repair, then choose Check applications again.",
  "traffic-research-lab-resource-invalid": "Traffic Research Lab files did not match this WallTouch build. Run WallTouch installer repair, then choose Check applications again.",
  "traffic-research-lab-server-unavailable": "Traffic Research Lab's fixed local service could not start. Restart WallTouch, then choose Check applications again.",
  "traffic-research-lab-port-in-use": "Another app is using Traffic Research Lab's fixed local port 47831. Close the conflicting app, then choose Check applications again."
};

const installedAppsRelevantCodes = new Set<OfficialApplicationCode>([
  "microsoft-edge-install-required",
  "microsoft-edge-owner-action-required",
  "chatgpt-desktop-install-required",
  "chatgpt-desktop-owner-action-required"
]);

const applicationStatusLabels: Record<OfficialApplicationStatus, string> = {
  pending: "Waiting to check",
  installing: "Installing automatically",
  verified: "Verified",
  needsUser: "Windows owner action needed",
  failed: "Installation failed"
};

const statusLabels: Record<ProvisioningStatus, string> = {
  pending: "Pending",
  running: "Checking",
  needsUser: "Owner action needed",
  passed: "Passed",
  failed: "Needs attention",
  skippedNotApplicable: "Optional for now"
};

const codeExplanations: Record<string, string> = {
  "preflight-failed": "One or more basic checks could not be confirmed. This is recorded for later review and does not block MVP testing.",
  "machine-failed": "WallTouch could not complete the optional Windows machine check. Setup continues.",
  "machine-needs-repair": "Optional wall-display improvements are available.",
  "display-mismatch": "The current display or touch report does not match the planned wall configuration.",
  "display-development-override": "A development-only display exception was recorded for later physical-hardware review.",
  "missing-display": "Windows did not report the required display.",
  "display-unavailable": "WallTouch could not read a complete display and touch report.",
  "defaults-failed": "WallTouch could not save its approved local defaults.",
  "weather-failed": "The selected weather location could not be configured.",
  "weather-selection-required": "Weather is not configured yet. You can choose a location now or later.",
  "local-features-failed": "One or more local WallTouch features did not pass their checks.",
  "startup-failed": "WallTouch could not verify its start-at-sign-in setting.",
  "provisioning-interrupted": "A previous check was interrupted. It is safe to retry it.",
  unknown: "This optional integration needs another safe check when you are ready."
};

const closedRequestCodes = [
  "PROVISIONING_STORAGE_FAILED", "PROVISIONING_ORDER_INVALID", "PROVISIONING_REQUEST_INVALID",
  "PROVISIONING_REQUEST_FAILED", "PROVISIONING_NOT_INITIALIZED", "STEP_NOT_RETRYABLE",
  "PROVIDER_LAUNCH_FAILED", "PROVIDER_LAUNCH_REQUIRED", "WEATHER_SEARCH_FAILED",
  "SETTINGS_OPEN_FAILED", "REPORT_EXPORT_FAILED", "ENCRYPTION_UNAVAILABLE", "INVALID_QUERY",
  "STORAGE_INVALID", "NETWORK_FAILURE", "API_INVALID", "LOCATION_UNAVAILABLE", "SELECTION_INVALID",
  "SAFE_RECOVERY_REQUIRED"
] as const;

const automaticStepIds = new Set<ProvisioningStepId>(provisioningStepIds);

export function ProvisioningView({ initialState, api, mode, safeRecoveryActive = false, onLaunch, onOpenConnections = () => undefined, onStateChange, onBusyChange }: ProvisioningViewProps): JSX.Element {
  const [state, setState] = useState(initialState);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    onBusyChange?.(busy);
    return () => onBusyChange?.(false);
  }, [busy, onBusyChange]);
  const [message, setMessage] = useState<string | null>(null);
  const [weatherQuery, setWeatherQuery] = useState("");
  const [weatherChoices, setWeatherChoices] = useState<WeatherLocationChoice[]>([]);
  const [weatherSelectionId, setWeatherSelectionId] = useState<number | null>(null);
  const [weatherSearched, setWeatherSearched] = useState(false);
  const [weatherChoiceQuery, setWeatherChoiceQuery] = useState<string | null>(null);
  const [weatherSearchBusy, setWeatherSearchBusy] = useState(false);
  const stateRef = useRef(initialState);
  const busyRef = useRef(false);
  const mountedRef = useRef(true);
  const operationGeneration = useRef(0);
  const weatherSearchGeneration = useRef(0);
  const lastAutomaticRun = useRef<string | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  const storeState = useCallback((next: ProvisioningSnapshot): ProvisioningSnapshot => {
    stateRef.current = next;
    setState(next);
    onStateChange?.(next);
    return next;
  }, [onStateChange]);

  const runExclusive = useCallback(async (operation: (isCurrent: () => boolean) => Promise<ProvisioningSnapshot | void>): Promise<void> => {
    if (busyRef.current) return;
    const generation = ++operationGeneration.current;
    const isCurrent = (): boolean => mountedRef.current && operationGeneration.current === generation;
    busyRef.current = true;
    setBusy(true);
    setMessage(null);
    try {
      const next = await operation(isCurrent);
      if (next && isCurrent()) storeState(next);
    } catch (error) {
      if (!isCurrent()) return;
      const code = closedCodeFrom(error);
      setMessage(code ? requestExplanation(code) : "That request could not be completed safely. No diagnostic details were displayed.");
    } finally {
      if (operationGeneration.current === generation) {
        busyRef.current = false;
        if (mountedRef.current) setBusy(false);
      }
    }
  }, [storeState]);

  const runStep = useCallback((id: ProvisioningStepId, input?: ProvisioningStepInput): Promise<void> => {
    return runExclusive(() => api.runProvisioningStep(id, input));
  }, [api, runExclusive]);

  useEffect(() => {
    if (mode !== "firstRun" || busyRef.current) return;
    const id = provisioningStepIds.find((stepId) => !isProvisioningStepTerminal(state.steps[stepId].status));
    if (!id || !automaticStepIds.has(id) || state.steps[id].status !== "pending") return;
    const signature = `${id}:${state.steps[id].attempts}:${state.steps[id].updatedAt}`;
    if (lastAutomaticRun.current === signature) return;
    lastAutomaticRun.current = signature;
    void runStep(id);
  }, [mode, runStep, state]);

  const clearWeatherSearch = (): void => {
    weatherSearchGeneration.current += 1;
    setWeatherChoices([]);
    setWeatherSelectionId(null);
    setWeatherChoiceQuery(null);
    setWeatherSearched(false);
    setWeatherSearchBusy(false);
    setMessage(null);
  };

  const changeWeatherQuery = (value: string): void => {
    setWeatherQuery(value);
    clearWeatherSearch();
  };

  const searchWeather = async (): Promise<void> => {
    const query = weatherQuery.trim();
    const generation = ++weatherSearchGeneration.current;
    const isCurrent = (): boolean => mountedRef.current && weatherSearchGeneration.current === generation;
    setWeatherChoices([]);
    setWeatherSelectionId(null);
    setWeatherChoiceQuery(null);
    setWeatherSearched(false);
    setMessage(null);
    if (query.length < 2) {
      setMessage("Enter at least two characters for a city or postal area.");
      return;
    }
    setWeatherSearchBusy(true);
    try {
      const choices = await api.searchWeatherLocations(query);
      if (!isCurrent()) return;
      setWeatherChoices(choices.slice(0, 5));
      setWeatherChoiceQuery(query);
      setWeatherSearched(true);
    } catch (error) {
      if (!isCurrent()) return;
      const code = closedCodeFrom(error);
      setMessage(code ? requestExplanation(code) : "Weather locations could not be searched safely. No diagnostic details were displayed.");
    } finally {
      if (isCurrent()) setWeatherSearchBusy(false);
    }
  };

  const configureWeather = (): Promise<void> => {
    const query = weatherQuery.trim();
    const matchesCurrentResults = weatherChoiceQuery === query && weatherSelectionId !== null && weatherChoices.some((choice) => choice.id === weatherSelectionId);
    if (!matchesCurrentResults) {
      setMessage("Search this exact city or postal area and select one current result first.");
      return Promise.resolve();
    }
    return runStep("weather", { weatherQuery: query, weatherSelectionId });
  };

  const checkAgain = (): Promise<void> => runExclusive(() => api.repairProvisioning());

  const exportReport = (): Promise<void> => runExclusive(async (isCurrent) => {
    const result = await api.exportProvisioningReport();
    if (isCurrent()) setMessage(result.status === "saved" ? "Support report saved." : "Support report export canceled.");
  });

  const ready = state.ready && isProvisioningReady({ version: state.version, appVersion: state.appVersion, createdAt: state.createdAt, steps: state.steps, providers: state.providers, applications: state.applications });
  const reviewPending = mode === "repair" && !ready && !busy;

  return (
    <main className="shell provisioning-shell" data-theme="night">
      <div className="structural-grid" aria-hidden="true" />
      <div className="provisioning-page">
        <header className="provisioning-header">
          <div>
            <span className="kicker">WALLTOUCH // SAFE LOCAL SETUP</span>
            <h1>{mode === "repair" ? "Installation check" : "First-run setup"}</h1>
            <p>{mode === "repair" ? "Review current results or run a fresh check. Recommendations never block MVP testing." : "WallTouch checks this computer in order. Problems are recorded as optional follow-up so you can reach the dashboard."}</p>
          </div>
          <div className="provisioning-header-actions">
            {mode === "repair" && <button className="secondary-button" disabled={busy} onClick={() => void checkAgain()}><RotateCw /> Check again</button>}
            <button className="secondary-button" disabled={busy} onClick={() => void exportReport()}><Download /> Export support report</button>
          </div>
        </header>

        {message && <div className="provisioning-message" role="status" aria-live="polite">{message}</div>}

        <section className="provisioning-section" aria-label="Local installation steps">
          <div className="provisioning-section-heading"><div><span className="kicker">01 // THIS COMPUTER</span><h2>Local installation steps</h2></div><p>Eight best-effort checks run in order. A failed recommendation is recorded and skipped, never used as an installation blocker.</p></div>
          <div className="step-list">
            {provisioningStepIds.map((id, index) => {
              const step = state.steps[id];
              const code = step.errorCode ?? step.evidence?.code;
              return (
                <article aria-label={stepDetails[id].title} className={`provisioning-row status-${step.status}`} key={id}>
                  <div className="step-index" aria-hidden="true">{String(index + 1).padStart(2, "0")}</div>
                  <div className="step-copy">
                    <div className="step-title"><StatusIcon status={step.status} /><h3>{stepDetails[id].title}</h3></div>
                    <p>{code && codeExplanations[code] ? codeExplanations[code] : stepDetails[id].explanation}</p>
                    <div className="step-meta"><span>Status: {statusLabels[step.status]}</span><span>Attempts: {step.attempts}</span></div>
                  </div>
                  <div className="step-actions">
                    {id === "weather" && step.status !== "passed" && (
                      <div className="weather-control">
                        <label htmlFor="weather-query">City or postal area</label>
                        <div className="weather-search"><input id="weather-query" value={weatherQuery} disabled={busy} onChange={(event) => changeWeatherQuery(event.target.value)} /><button disabled={busy || weatherSearchBusy} onClick={() => void searchWeather()}><MapPin /> Search locations</button></div>
                        {weatherSearched && weatherChoices.length === 0 && <p className="weather-feedback">No matching locations were found. Try a nearby city or a broader postal area.</p>}
                        {weatherChoices.length > 0 && <fieldset><legend>Choose one location</legend>{weatherChoices.map((choice) => <label className="weather-choice" key={choice.id}><input type="radio" name="weather-location" value={choice.id} checked={weatherSelectionId === choice.id} disabled={busy} onChange={() => setWeatherSelectionId(choice.id)} /><span>{choice.displayLabel}</span></label>)}</fieldset>}
                        <button className="primary-button" disabled={busy || weatherSearchBusy || weatherChoiceQuery !== weatherQuery.trim() || weatherSelectionId === null || !weatherChoices.some((choice) => choice.id === weatherSelectionId)} onClick={() => void configureWeather()}>Use selected location</button>
                      </div>
                    )}
                    {id === "machine" && step.recommendations?.includes("never-sleep-on-ac") && (
                      <div className="machine-recommendations">
                        <div className="machine-recommendation-intro">
                          <strong>Optional improvements</strong>
                          <p>These recommendations are optional and do not prevent WallTouch from working.</p>
                        </div>
                        <div className="machine-recommendation">
                          <div><h4>Keep the wall display awake</h4><p>Setting plugged-in sleep to Never keeps the dashboard available throughout the day. You can leave your current power setting unchanged.</p></div>
                          <button disabled={busy} onClick={() => void runExclusive(() => api.openProvisioningSettings("power"))}>Open Power settings</button>
                        </div>
                      </div>
                    )}
                    {id === "display" && step.status === "needsUser" && <><button disabled={busy} onClick={() => void runExclusive(() => api.openProvisioningSettings("display"))}>Open Display settings</button><button disabled={busy} onClick={() => void runExclusive(() => api.retryProvisioningStep("display"))}>Check again</button>{!import.meta.env.PROD && <button disabled={busy} onClick={() => void runStep("display", { developmentDisplayOverride: true })}>Use development display override</button>}</>}
                    {step.status === "failed" && <button disabled={busy} onClick={() => void runExclusive(() => api.retryProvisioningStep(id))}>Retry {stepDetails[id].title}</button>}
                  </div>
                </article>
              );
            })}
          </div>
        </section>

        <section className="provisioning-section application-section" aria-label="Optional companion applications">
          <div className="provisioning-section-heading">
            <div><span className="kicker">02 // APPLICATIONS</span><h2>Optional companion applications</h2></div>
            <p>These checks help integrations work, but none prevents you from launching and testing WallTouch.</p>
          </div>
          <p className="application-limit">This unsigned development build cannot complete every Windows-owned installation automatically. WallTouch shows a closed recovery action for each verified condition.</p>
          <div className="application-list">
            {officialApplicationIds.map((id) => {
              const application = state.applications[id];
              const details = applicationDetails[id];
              const explanation = application.code ? applicationCodeExplanations[application.code] : details.explanation;
              return (
                <article className={`application-row application-${application.status}`} aria-label={details.title} key={id}>
                  <ApplicationStatusIcon status={application.status} />
                  <div><h3>{details.title}</h3><p>{explanation}</p></div>
                  <span className="application-status">{applicationStatusLabels[application.status]}</span>
                </article>
              );
            })}
          </div>
          <div className="application-actions">
            {officialApplicationIds.some((id) => {
              const application = state.applications[id];
              return application.status === "needsUser" && application.code !== undefined && installedAppsRelevantCodes.has(application.code);
            }) && (
              <button disabled={busy || safeRecoveryActive} onClick={() => void runExclusive(() => api.openProvisioningSettings("apps"))}>Open Installed apps</button>
            )}
            {(officialApplicationIds.some((id) => state.applications[id].status === "failed" || state.applications[id].status === "needsUser") ||
              state.steps.applications.status === "needsUser") && (
              <button className="primary-button" disabled={busy || safeRecoveryActive} onClick={() => void runExclusive(() => api.retryProvisioningStep("applications"))}><RotateCw /> Check applications again</button>
            )}
          </div>
        </section>

        {mode === "firstRun" && <section className="provisioning-section" aria-label="Connections">
          <div className="provisioning-section-heading"><div><span className="kicker">03 // OPTIONAL CONNECTIONS</span><h2>Set up connections later</h2></div><p>WallTouch keeps Google connection setup in Settings. No website or sign-in window opens during first-run setup.</p></div>
          <button disabled={safeRecoveryActive} onClick={onOpenConnections}>Set up connections in Settings</button>
        </section>}

        <section className={`provisioning-ready ${ready && !safeRecoveryActive ? "is-ready" : ""}`} aria-labelledby="ready-title">
          <CheckCircle2 aria-hidden="true" />
          <div><h2 id="ready-title">{safeRecoveryActive ? "Safe Recovery in progress" : ready ? "WallTouch Ready to test" : reviewPending ? "Installation checks pending" : "Finishing best-effort checks"}</h2><p>{safeRecoveryActive ? "WallTouch Home remains unavailable only while the app repairs an actual startup stability problem." : ready ? "Applications, sign-ins, and improvements below are optional. You can configure or repair them later." : reviewPending ? "Choose Check again to run the optional checks. You can close this review and keep using WallTouch." : "WallTouch is recording the remaining checks. Any noncritical problem will be skipped automatically."}</p></div>
          <button className="primary-button" disabled={!ready || busy || safeRecoveryActive} onClick={onLaunch}>Launch WallTouch</button>
        </section>
      </div>
    </main>
  );
}

function StatusIcon({ status }: { status: ProvisioningStatus }): JSX.Element {
  if (status === "passed") return <CheckCircle2 aria-hidden="true" />;
  if (status === "running") return <LoaderCircle className="spin" aria-hidden="true" />;
  if (status === "failed" || status === "needsUser") return <AlertTriangle aria-hidden="true" />;
  return <Circle aria-hidden="true" />;
}

function ApplicationStatusIcon({ status }: { status: OfficialApplicationStatus }): JSX.Element {
  if (status === "verified") return <CheckCircle2 aria-hidden="true" />;
  if (status === "installing") return <LoaderCircle className="spin" aria-hidden="true" />;
  if (status === "failed" || status === "needsUser") return <AlertTriangle aria-hidden="true" />;
  return <Circle aria-hidden="true" />;
}

function closedCodeFrom(error: unknown): string | null {
  const message = error instanceof Error ? error.message : typeof error === "string" ? error : "";
  return closedRequestCodes.find((code) => message.includes(code)) ?? null;
}

function requestExplanation(code: string): string {
  if (code === "PROVIDER_LAUNCH_FAILED") return "The official sign-in window could not be opened.";
  if (code === "WEATHER_SEARCH_FAILED") return "Weather locations could not be searched right now.";
  if (code === "SETTINGS_OPEN_FAILED") return "Windows Settings could not be opened.";
  if (code === "REPORT_EXPORT_FAILED") return "The support report could not be exported.";
  if (code === "PROVISIONING_STORAGE_FAILED") return "WallTouch could not safely read or save setup progress.";
  if (code === "SAFE_RECOVERY_REQUIRED") return "Provider windows stay blocked until Safe Home repair and a stable renderer check both complete.";
  return "The setup request could not be completed.";
}
