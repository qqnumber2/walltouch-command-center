import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { StrictMode } from "react";
import type { OfficialApplicationCode, OfficialApplicationId, OfficialApplicationStatus } from "../../../shared/applications";
import { createProvisioningState, providerOnboardingIds, provisioningStepIds, setProviderLaunchVerified, setProviderOwnerConfirmation, setStepStatus, type ProviderOnboardingId, type ProvisioningSnapshot, type ProvisioningState, type ProvisioningStepId } from "../../../shared/provisioning";
import type { ShellApi } from "../../../shared/contracts";
import { ProvisioningView } from "./ProvisioningView";

const setupStyles = readFileSync(resolve(process.cwd(), "src", "renderer", "shell", "styles.css"), "utf8");

const now = "2026-08-30T12:00:00.000Z";

function snapshot(mutator?: (value: ProvisioningSnapshot) => ProvisioningSnapshot): ProvisioningSnapshot {
  const value = { ...createProvisioningState("0.2.0", now), resumeStepId: "preflight" as ProvisioningStepId | null, ready: false };
  return mutator ? mutator(value) : value;
}

function withStep(value: ProvisioningSnapshot, id: ProvisioningStepId, status: "passed" | "failed" | "needsUser", code?: string): ProvisioningSnapshot {
  const next = setStepStatus(persisted(value), id, status, now, undefined, status === "passed" ? undefined : code);
  return { ...next, resumeStepId: provisioningStepIds.find((stepId) => next.steps[stepId].status !== "passed") ?? null, ready: false };
}

function allStepsPassed(): ProvisioningSnapshot {
  let value = snapshot();
  for (const id of provisioningStepIds) value = withStep(value, id, "passed");
  return value;
}

function withApplication(
  value: ProvisioningSnapshot,
  id: OfficialApplicationId,
  status: OfficialApplicationStatus,
  code?: OfficialApplicationCode
): ProvisioningSnapshot {
  return {
    ...value,
    applications: {
      ...value.applications,
      [id]: { status, updatedAt: now, ...(code ? { code } : {}) }
    }
  };
}

function readySnapshot(exceptProvider?: ProviderOnboardingId): ProvisioningSnapshot {
  let value = allStepsPassed();
  for (const id of providerOnboardingIds) {
    value = { ...setProviderLaunchVerified(persisted(value), id, now), resumeStepId: null, ready: false };
    if (id !== exceptProvider) {
      value = { ...setProviderOwnerConfirmation(persisted(value), id, true, now), resumeStepId: null, ready: false };
    }
  }
  value = {
    ...value,
    applications: {
      microsoftEdge: { status: "verified", updatedAt: now, code: "microsoft-edge-verified" },
      chatgptDesktop: { status: "verified", updatedAt: now, code: "chatgpt-desktop-verified" },
      trafficResearchLab: { status: "verified", updatedAt: now, code: "traffic-research-lab-verified" }
    }
  };
  return { ...value, ready: exceptProvider === undefined };
}

function persisted(value: ProvisioningSnapshot): ProvisioningState {
  return { version: value.version, appVersion: value.appVersion, createdAt: value.createdAt, steps: value.steps, providers: value.providers, applications: value.applications };
}

function deferred<T>(): { promise: Promise<T>; resolve: (value: T) => void } {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((next) => { resolve = next; });
  return { promise, resolve };
}

type SetupApi = Pick<ShellApi,
  | "runProvisioningStep"
  | "retryProvisioningStep"
  | "repairProvisioning"
  | "searchWeatherLocations"
  | "openProvisioningSettings"
  | "exportProvisioningReport"
>;

function fakeApi(overrides: Partial<SetupApi> = {}): SetupApi {
  return {
    runProvisioningStep: vi.fn(async () => snapshot()),
    retryProvisioningStep: vi.fn(async () => snapshot()),
    repairProvisioning: vi.fn(async () => snapshot()),
    searchWeatherLocations: vi.fn(async () => []),
    openProvisioningSettings: vi.fn(async () => undefined),
    exportProvisioningReport: vi.fn(async () => ({ status: "canceled" as const })),
    ...overrides
  };
}

describe("ProvisioningView", () => {
  let styleElement: HTMLStyleElement;

  beforeAll(() => {
    styleElement = document.createElement("style");
    styleElement.textContent = setupStyles;
    document.head.append(styleElement);
  });

  afterAll(() => styleElement.remove());

  it.each([
    ["pending", "Waiting to check"],
    ["installing", "Installing automatically"],
    ["verified", "Verified"],
    ["needsUser", "Windows owner action needed"],
    ["failed", "Installation failed"]
  ] as const)("renders the %s application state as owner-facing copy", (status, label) => {
    const value = withApplication(allStepsPassed(), "chatgptDesktop", status as OfficialApplicationStatus);
    render(<ProvisioningView initialState={value} api={fakeApi()} mode="repair" onLaunch={vi.fn()} />);

    const applications = screen.getByRole("region", { name: "Optional companion applications" });
    const chatgpt = within(applications).getByRole("article", { name: "ChatGPT Desktop" });
    expect(within(chatgpt).getByText(label)).toBeVisible();
  });

  it("keeps optional connection setup out of first-run provider rows and hides application implementation details", () => {
    let value = withApplication(allStepsPassed(), "microsoftEdge", "needsUser");
    value = withApplication(value, "chatgptDesktop", "installing");
    value = withApplication(value, "trafficResearchLab", "failed");
    render(<ProvisioningView initialState={value} api={fakeApi()} mode="repair" onLaunch={vi.fn()} />);

    const applications = screen.getByRole("region", { name: "Optional companion applications" });
    expect(within(applications).getAllByRole("article").map((item) => item.getAttribute("aria-label"))).toEqual([
      "Microsoft Edge", "ChatGPT Desktop", "Traffic Research Lab"
    ]);
    expect(within(applications).queryByText("Robinhood")).not.toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Official provider sign-ins" })).not.toBeInTheDocument();
    expect(applications).not.toHaveTextContent(/App User Model|AUMID|package identifier|[A-Z]:\\|https?:\/\/|localhost|port \d/i);
    expect(within(applications).getByText(/unsigned development build cannot complete every Windows-owned installation/i)).toBeVisible();
    expect(screen.queryByText(/Safe code|numeric weather service ID/i)).not.toBeInTheDocument();
  });

  it("retries an interrupted application installation through the semantic setup step", async () => {
    const interrupted = withStep(
      withApplication(allStepsPassed(), "chatgptDesktop", "failed"),
      "applications",
      "needsUser",
      "provisioning-interrupted"
    );
    const retryProvisioningStep = vi.fn(async () => allStepsPassed());
    const user = userEvent.setup();
    render(<ProvisioningView initialState={interrupted} api={fakeApi({ retryProvisioningStep })} mode="repair" onLaunch={vi.fn()} />);

    await user.click(screen.getByRole("button", { name: "Check applications again" }));
    expect(retryProvisioningStep).toHaveBeenCalledWith("applications");
  });

  it("keeps applications and provider sign-ins optional once local checks are terminal", () => {
    const value = {
      ...withApplication(allStepsPassed(), "trafficResearchLab", "failed", "traffic-research-lab-failed"),
      ready: true
    };
    render(<ProvisioningView initialState={value} api={fakeApi()} mode="repair" onLaunch={vi.fn()} />);

    expect(screen.getByRole("heading", { name: "WallTouch Ready to test" })).toBeVisible();
    expect(screen.getByText(/applications, sign-ins, and improvements below are optional/i)).toBeVisible();
    expect(screen.getByRole("button", { name: "Launch WallTouch" })).toBeEnabled();
  });

  it("offers one Settings connection action on first run without provider website sign-in rows", async () => {
    const onOpenConnections = vi.fn();
    const api = fakeApi();
    const user = userEvent.setup();
    render(<ProvisioningView initialState={readySnapshot("photos")} api={api} mode="firstRun" onLaunch={vi.fn()} onOpenConnections={onOpenConnections} />);

    const local = screen.getByRole("region", { name: "Local installation steps" });
    expect(within(local).getAllByRole("heading", { level: 3 }).map((item) => item.textContent)).toEqual([
      "Preflight check", "Machine settings", "Display and touch", "WallTouch defaults", "Official applications", "Weather location", "Local features", "Start at sign-in"
    ]);
    expect(screen.queryByRole("region", { name: "Official provider sign-ins" })).not.toBeInTheDocument();
    const connections = screen.getByRole("region", { name: "Connections" });
    await user.click(within(connections).getByRole("button", { name: "Set up connections in Settings" }));
    expect(onOpenConnections).toHaveBeenCalledOnce();
    expect(api.openProvisioningSettings).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Launch WallTouch" })).toBeDisabled();
    expect(screen.queryByLabelText(/password/i)).not.toBeInTheDocument();
  });

  it("keeps the display-power option without showing removed account and security setup", async () => {
    const value = allStepsPassed();
    const withRecommendations = {
      ...value,
      steps: {
        ...value.steps,
        machine: {
          ...value.steps.machine,
          recommendations: ["never-sleep-on-ac", "windows-hello", "standard-user", "device-encryption", "real-time-protection", "firewall", "secure-boot"]
        }
      }
    } as ProvisioningSnapshot;
    const openProvisioningSettings = vi.fn(async () => undefined);
    const user = userEvent.setup();
    render(<ProvisioningView initialState={withRecommendations} api={fakeApi({ openProvisioningSettings })} mode="repair" onLaunch={vi.fn()} />);

    const machine = screen.getByRole("article", { name: "Machine settings" });
    expect(within(machine).getByText("Optional improvements")).toBeVisible();
    expect(within(machine).getByText(/optional and do not prevent WallTouch from working/i)).toBeVisible();
    expect(within(machine).getByRole("heading", { name: "Keep the wall display awake" })).toBeVisible();
    expect(machine).not.toHaveTextContent(/Windows Hello|private-app|standard daily|encryption|Defender|Firewall|Secure Boot|security/i);
    expect(within(machine).queryByRole("button", { name: /Check machine settings again/i })).not.toBeInTheDocument();

    await user.click(within(machine).getByRole("button", { name: "Open Power settings" }));
    expect(openProvisioningSettings).toHaveBeenCalledExactlyOnceWith("power");
  });

  it("does not leave an empty recommendation panel when only removed recommendations remain", () => {
    const value = allStepsPassed();
    value.steps.machine.recommendations = ["windows-hello", "standard-user", "device-encryption"];
    render(<ProvisioningView initialState={value} api={fakeApi()} mode="repair" onLaunch={vi.fn()} />);
    const machine = screen.getByRole("article", { name: "Machine settings" });
    expect(within(machine).queryByText("Optional improvements")).not.toBeInTheDocument();
    expect(within(machine).queryByRole("button")).not.toBeInTheDocument();
  });

  it("automatically runs every best-effort setup check, including weather", async () => {
    let current = snapshot();
    const run = vi.fn(async (id: ProvisioningStepId) => {
      current = withStep(current, id, "passed");
      if (id === "startup") current = { ...current, ready: true };
      return current;
    });
    render(<StrictMode><ProvisioningView initialState={current} api={fakeApi({ runProvisioningStep: run })} mode="firstRun" onLaunch={vi.fn()} /></StrictMode>);

    await waitFor(() => expect(run).toHaveBeenCalledTimes(8));
    expect(run.mock.calls.map(([id]) => id)).toEqual(provisioningStepIds);
    expect(screen.getByRole("heading", { name: "WallTouch Ready to test" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Launch WallTouch" })).toBeEnabled();
  });

  it("lets the owner recheck an ordinary application owner-action result", async () => {
    let value = withApplication(allStepsPassed(), "chatgptDesktop", "needsUser");
    value = withStep(value, "applications", "needsUser", "unknown");
    const retryProvisioningStep = vi.fn(async () => allStepsPassed());
    const user = userEvent.setup();
    render(<ProvisioningView initialState={value} api={fakeApi({ retryProvisioningStep })} mode="firstRun" onLaunch={vi.fn()} />);

    await user.click(screen.getByRole("button", { name: "Check applications again" }));

    expect(retryProvisioningStep).toHaveBeenCalledExactlyOnceWith("applications");
  });

  it.each([
    [
      "traffic-research-lab-port-in-use",
      "Another app is using Traffic Research Lab's fixed local port 47831. Close the conflicting app, then choose Check applications again."
    ],
    [
      "traffic-research-lab-resource-invalid",
      "Traffic Research Lab files did not match this WallTouch build. Run WallTouch installer repair, then choose Check applications again."
    ]
  ] as const)("shows closed actionable Traffic Lab guidance for %s", (code, explanation) => {
    let value = withApplication(allStepsPassed(), "trafficResearchLab", "needsUser", code);
    value = withStep(value, "applications", "needsUser", "unknown");

    render(<ProvisioningView initialState={value} api={fakeApi()} mode="repair" onLaunch={vi.fn()} />);

    const applications = screen.getByRole("region", { name: "Optional companion applications" });
    const trafficLab = within(applications).getByRole("article", { name: "Traffic Research Lab" });
    expect(within(trafficLab).getByText(explanation)).toBeVisible();
    expect(applications).not.toHaveTextContent(code);
    expect(within(applications).getByRole("button", { name: "Check applications again" })).toBeEnabled();
    expect(within(applications).queryByRole("button", { name: "Open Installed apps" })).not.toBeInTheDocument();
  });

  it("offers Installed apps only for a package owner-action state", () => {
    let value = withApplication(allStepsPassed(), "chatgptDesktop", "needsUser", "chatgpt-desktop-install-required");
    value = withStep(value, "applications", "needsUser", "unknown");

    render(<ProvisioningView initialState={value} api={fakeApi()} mode="repair" onLaunch={vi.fn()} />);

    const applications = screen.getByRole("region", { name: "Optional companion applications" });
    expect(within(applications).getByRole("button", { name: "Open Installed apps" })).toBeEnabled();
  });

  it("searches weather, presents radio choices, and configures by selected numeric ID", async () => {
    const api = fakeApi({
      searchWeatherLocations: vi.fn(async () => [
        { id: 4106841, displayLabel: "Atlanta, Georgia, United States" },
        { id: 4180439, displayLabel: "Atlanta, Texas, United States" }
      ]),
      runProvisioningStep: vi.fn(async () => allStepsPassed())
    });
    const user = userEvent.setup();
    render(<ProvisioningView initialState={withStep(allStepsPassed(), "weather", "needsUser", "weather-selection-required")} api={api} mode="firstRun" onLaunch={vi.fn()} />);

    await user.type(screen.getByRole("textbox", { name: "City or postal area" }), "Atlanta");
    await user.click(screen.getByRole("button", { name: "Search locations" }));
    await user.click(await screen.findByRole("radio", { name: "Atlanta, Georgia, United States" }));
    await user.click(screen.getByRole("button", { name: "Use selected location" }));
    expect(api.runProvisioningStep).toHaveBeenCalledWith("weather", { weatherQuery: "Atlanta", weatherSelectionId: 4106841 });
  });

  it("clears weather choices and refuses a stale selection as soon as the query changes", async () => {
    const api = fakeApi({ searchWeatherLocations: vi.fn(async () => [{ id: 4106841, displayLabel: "Atlanta, Georgia, United States" }]) });
    const user = userEvent.setup();
    render(<ProvisioningView initialState={withStep(allStepsPassed(), "weather", "needsUser", "weather-selection-required")} api={api} mode="repair" onLaunch={vi.fn()} />);

    const query = screen.getByRole("textbox", { name: "City or postal area" });
    await user.type(query, "Atlanta");
    await user.click(screen.getByRole("button", { name: "Search locations" }));
    await user.click(await screen.findByRole("radio", { name: "Atlanta, Georgia, United States" }));
    await user.clear(query);
    await user.type(query, "Boston");

    expect(screen.queryByRole("radio", { name: "Atlanta, Georgia, United States" })).not.toBeInTheDocument();
    const configure = screen.getByRole("button", { name: "Use selected location" });
    expect(configure).toBeDisabled();
    await user.click(configure);
    expect(api.runProvisioningStep).not.toHaveBeenCalled();
  });

  it("keeps only the newest weather search when completions arrive out of order", async () => {
    const atlanta = deferred<Array<{ id: number; displayLabel: string }>>();
    const boston = deferred<Array<{ id: number; displayLabel: string }>>();
    const searchWeatherLocations = vi.fn((query: string) => query === "Atlanta" ? atlanta.promise : boston.promise);
    const user = userEvent.setup();
    render(<ProvisioningView initialState={withStep(allStepsPassed(), "weather", "needsUser", "weather-selection-required")} api={fakeApi({ searchWeatherLocations })} mode="repair" onLaunch={vi.fn()} />);

    const query = screen.getByRole("textbox", { name: "City or postal area" });
    await user.type(query, "Atlanta");
    await user.click(screen.getByRole("button", { name: "Search locations" }));
    expect(query).toBeEnabled();
    await user.clear(query);
    await user.type(query, "Boston");
    await user.click(screen.getByRole("button", { name: "Search locations" }));
    await act(async () => boston.resolve([{ id: 4930956, displayLabel: "Boston, Massachusetts, United States" }]));
    expect(await screen.findByRole("radio", { name: "Boston, Massachusetts, United States" })).toBeVisible();
    await act(async () => atlanta.resolve([{ id: 4106841, displayLabel: "Atlanta, Georgia, United States" }]));
    expect(screen.queryByRole("radio", { name: "Atlanta, Georgia, United States" })).not.toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "Boston, Massachusetts, United States" })).toBeVisible();
  });

  it("clears a prior weather error when the owner edits the query", async () => {
    const api = fakeApi({ searchWeatherLocations: vi.fn(async () => { throw new Error("WEATHER_SEARCH_FAILED C:\\private\\raw.txt"); }) });
    const user = userEvent.setup();
    render(<ProvisioningView initialState={withStep(allStepsPassed(), "weather", "needsUser", "weather-selection-required")} api={api} mode="repair" onLaunch={vi.fn()} />);

    const query = screen.getByRole("textbox", { name: "City or postal area" });
    await user.type(query, "Atlanta");
    await user.click(screen.getByRole("button", { name: "Search locations" }));
    expect(await screen.findByRole("status")).toHaveTextContent("Weather locations could not be searched right now.");
    expect(screen.getByRole("status")).not.toHaveTextContent(/WEATHER_SEARCH_FAILED|private|raw\.txt|\\/i);
    await user.type(query, " area");
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });

  it("computes at least 64 CSS pixels for weather radio-label targets", async () => {
    const api = fakeApi({ searchWeatherLocations: vi.fn(async () => [{ id: 4106841, displayLabel: "Atlanta, Georgia, United States" }]) });
    const user = userEvent.setup();
    render(<ProvisioningView initialState={withStep(allStepsPassed(), "weather", "needsUser", "weather-selection-required")} api={api} mode="repair" onLaunch={vi.fn()} />);
    await user.type(screen.getByRole("textbox", { name: "City or postal area" }), "Atlanta");
    await user.click(screen.getByRole("button", { name: "Search locations" }));
    const radio = await screen.findByRole("radio", { name: "Atlanta, Georgia, United States" });
    const choice = radio.closest("label");
    expect(choice).not.toBeNull();
    expect(Number.parseFloat(getComputedStyle(choice!).minHeight)).toBeGreaterThanOrEqual(64);
  });

  it("offers the fixed display action without opening it automatically", async () => {
    let value = allStepsPassed();
    value = withStep(value, "display", "needsUser", "display-mismatch");
    const api = fakeApi();
    const user = userEvent.setup();
    render(<ProvisioningView initialState={value} api={api} mode="repair" onLaunch={vi.fn()} />);

    expect(api.openProvisioningSettings).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Open Display settings" }));
    expect(api.openProvisioningSettings).toHaveBeenCalledExactlyOnceWith("display");
  });

  it("labels the development display override as an optional test record", async () => {
    let value = withStep(allStepsPassed(), "display", "needsUser", "display-mismatch");
    const runProvisioningStep = vi.fn(async () => {
      const overridden = setStepStatus(persisted(value), "display", "skippedNotApplicable", now, {
        code: "display-development-override"
      });
      value = { ...overridden, resumeStepId: "display", ready: false };
      return value;
    });
    const user = userEvent.setup();
    render(<ProvisioningView initialState={value} api={fakeApi({ runProvisioningStep })} mode="repair" onLaunch={vi.fn()} />);

    await user.click(screen.getByRole("button", { name: "Use development display override" }));

    expect(runProvisioningStep).toHaveBeenCalledWith("display", { developmentDisplayOverride: true });
    expect(screen.getByRole("button", { name: "Launch WallTouch" })).toBeDisabled();
    expect(screen.getByText("Status: Optional for now")).toBeVisible();
  });

  it("maps a failed step to friendly text and an exact retry without exposing its code", async () => {
    const failed = withStep(allStepsPassed(), "defaults", "failed", "defaults-failed");
    const api = fakeApi({ retryProvisioningStep: vi.fn(async () => allStepsPassed()) });
    const user = userEvent.setup();
    render(<ProvisioningView initialState={failed} api={api} mode="repair" onLaunch={vi.fn()} />);

    expect(screen.getByText("WallTouch could not save its approved local defaults.")).toBeVisible();
    expect(screen.queryByText(/defaults-failed|Safe code/i)).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Retry WallTouch defaults" }));
    expect(api.retryProvisioningStep).toHaveBeenCalledWith("defaults");
  });

  it("reports saved and canceled export outcomes without displaying a path", async () => {
    const exportReport = vi.fn()
      .mockResolvedValueOnce({ status: "saved" as const, filename: "WallTouch-provisioning-report.json" as const })
      .mockResolvedValueOnce({ status: "canceled" as const });
    const user = userEvent.setup();
    render(<ProvisioningView initialState={allStepsPassed()} api={fakeApi({ exportProvisioningReport: exportReport })} mode="repair" onLaunch={vi.fn()} />);

    await user.click(screen.getByRole("button", { name: "Export support report" }));
    expect(await screen.findByRole("status")).toHaveTextContent("Support report saved.");
    expect(screen.queryByText(/\\|C:/)).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Export support report" }));
    expect(await screen.findByRole("status")).toHaveTextContent("Support report export canceled.");
  });

  it("does not publish a provisioning state when opening Settings connections", async () => {
    const onStateChange = vi.fn();
    const onOpenConnections = vi.fn();
    const user = userEvent.setup();
    render(<ProvisioningView initialState={readySnapshot("photos")} api={fakeApi()} mode="firstRun" onLaunch={vi.fn()} onStateChange={onStateChange} onOpenConnections={onOpenConnections} />);

    await user.click(screen.getByRole("button", { name: "Set up connections in Settings" }));
    expect(onOpenConnections).toHaveBeenCalledOnce();
    expect(onStateChange).not.toHaveBeenCalled();
  });

  it("delegates owner-started repair to the controller-owned orchestration", async () => {
    const repairProvisioning = vi.fn(async () => allStepsPassed());
    const api = fakeApi({ repairProvisioning });
    const user = userEvent.setup();
    render(<ProvisioningView initialState={allStepsPassed()} api={api} mode="repair" onLaunch={vi.fn()} />);

    expect(repairProvisioning).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Check again" }));
    await waitFor(() => expect(repairProvisioning).toHaveBeenCalledTimes(1));
    expect(api.runProvisioningStep).not.toHaveBeenCalled();
  });

  it("does not describe unsigned resources as signed", () => {
    render(<ProvisioningView initialState={snapshot()} api={fakeApi()} mode="repair" onLaunch={vi.fn()} />);

    expect(screen.getByText(/build-known SHA-256 resource manifest/i)).toBeVisible();
    expect(screen.queryByText(/signed local setup resources/i)).not.toBeInTheDocument();
  });

  it("launches the existing home only when the complete snapshot is ready", async () => {
    const onLaunch = vi.fn();
    const user = userEvent.setup();
    render(<ProvisioningView initialState={readySnapshot()} api={fakeApi()} mode="repair" onLaunch={onLaunch} />);

    expect(screen.getByRole("heading", { name: "WallTouch Ready to test" })).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Launch WallTouch" }));
    expect(onLaunch).toHaveBeenCalledTimes(1);
  });
});
