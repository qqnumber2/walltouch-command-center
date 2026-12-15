import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { vi } from "vitest";
import type { GoogleConnectionSnapshot } from "../../../shared/information";
import { GoogleConnectionTile, type GoogleConnectionActions } from "./GoogleConnectionTile";

function snapshot(overrides: Partial<GoogleConnectionSnapshot> = {}): GoogleConnectionSnapshot {
  return {
    account: { state: "disconnected", accountLabel: null, updatedAt: null },
    calendar: { state: "needs-action", updatedAt: null, reason: "oauth-client-required" },
    tasks: { state: "needs-action", updatedAt: null, reason: "oauth-client-required" },
    selectedCalendarIds: [],
    selectedTaskListIds: [],
    ...overrides
  };
}

function actions(): GoogleConnectionActions {
  return {
    openSetupPage: vi.fn(),
    configureClientId: vi.fn(),
    importCredentials: vi.fn(),
    connect: vi.fn(),
    cancel: vi.fn(),
    refresh: vi.fn(),
    disconnect: vi.fn(),
    setCalendarSelection: vi.fn(),
    setTaskListSelection: vi.fn()
  };
}

describe("GoogleConnectionTile", () => {
  it("refreshes task-list choices when opening the chooser without signing in again", async () => {
    const connectionActions = actions();
    render(<GoogleConnectionTile snapshot={snapshot({
      account: { state: "connected", accountLabel: "owner@example.com", updatedAt: null },
      tasks: { state: "live", updatedAt: null }, selectedTaskListIds: ["home"]
    })} actions={connectionActions} taskLists={[{ id: "home", title: "Home" }]} />);
    fireEvent.click(screen.getByRole("button", { name: /Choose calendars and task lists/ }));

    await waitFor(() => expect(connectionActions.refresh).toHaveBeenCalledExactlyOnceWith("tasks"));
    expect(connectionActions.connect).not.toHaveBeenCalled();
    expect(connectionActions.setTaskListSelection).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.getByRole("checkbox", { name: "Home" })).toBeEnabled());
    expect(screen.getByRole("checkbox", { name: "Home" })).toBeChecked();
  });

  it("keeps live health compact while calendar and task-list choices remain one tap away", async () => {
    const connectionActions = actions();
    const connected = snapshot({ account: { state: "connected", accountLabel: "owner@example.com", updatedAt: null }, calendar: { state: "live", updatedAt: null }, tasks: { state: "live", updatedAt: null }, selectedCalendarIds: ["family"], selectedTaskListIds: ["home"] });
    render(<GoogleConnectionTile snapshot={connected} actions={connectionActions} calendars={[{ id: "family", title: "Family calendar" }, { id: "work", title: "Work calendar" }]} taskLists={[{ id: "home", title: "Household tasks" }]} />);
    expect(screen.getByRole("button", { name: "Refresh Calendar" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Refresh Tasks" })).toBeVisible();
    expect(screen.queryByRole("checkbox", { name: "Family calendar" })).not.toBeInTheDocument();
    const chooser = screen.getByRole("button", { name: /Choose calendars and task lists/ });
    expect(chooser).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(chooser);
    expect(chooser).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("checkbox", { name: "Family calendar" })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: "Household tasks" })).toBeChecked();
    await waitFor(() => expect(screen.getByRole("checkbox", { name: "Work calendar" })).toBeEnabled());
    fireEvent.click(screen.getByRole("checkbox", { name: "Work calendar" }));
    await waitFor(() => expect(connectionActions.setCalendarSelection).toHaveBeenCalledWith(["family", "work"]));
    fireEvent.click(chooser);
    expect(screen.queryByRole("checkbox", { name: "Family calendar" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Refresh Calendar" })).toBeVisible();
    expect(connectionActions.connect).not.toHaveBeenCalled();
    expect(connectionActions.openSetupPage).not.toHaveBeenCalled();
  });
  it.each(["calendar", "tasks"] as const)("syncs an authorized but not-yet-refreshed %s provider without repeating sign-in", async (provider) => {
    const connectionActions = actions();
    render(<GoogleConnectionTile snapshot={snapshot({
      account: { state: "connected", accountLabel: "owner@example.com", updatedAt: null },
      [provider]: { state: "disconnected", updatedAt: null }
    })} actions={connectionActions} />);
    const label = provider === "calendar" ? "Calendar" : "Tasks";
    const row = within(screen.getByRole("group", { name: `Google ${label} connection` }));
    expect(row.getByText("Ready to sync")).toBeVisible();
    fireEvent.click(row.getByRole("button", { name: `Sync ${label}` }));
    await waitFor(() => expect(connectionActions.refresh).toHaveBeenCalledWith(provider));
    expect(connectionActions.connect).not.toHaveBeenCalled();
  });

  it("keeps explicit sign-in reachable after repairing credentials for the same client", async () => {
    const connectionActions = actions();
    render(<GoogleConnectionTile snapshot={snapshot({ account: { state: "needs-action", accountLabel: null, updatedAt: null, reason: "oauth-client-required" } })} actions={connectionActions} />);
    fireEvent.click(screen.getByRole("button", { name: "Review Google credentials" }));
    const help = screen.getByRole("region", { name: "Google setup help" });
    fireEvent.click(within(help).getByRole("button", { name: "Import / repair Google credentials" }));
    await waitFor(() => expect(connectionActions.importCredentials).toHaveBeenCalledTimes(1));
    expect(connectionActions.connect).not.toHaveBeenCalled();
    await waitFor(() => expect(within(help).getByRole("button", { name: "Connect Google — opens browser" })).toBeEnabled());
    fireEvent.click(within(help).getByRole("button", { name: "Connect Google — opens browser" }));
    await waitFor(() => expect(connectionActions.connect).toHaveBeenCalledTimes(1));
  });

  it("uses the latest bounded failure reason instead of exposing a thrown provider message", async () => {
    const connectionActions = { ...actions(), connect: vi.fn().mockRejectedValue(new Error("raw-token-secret")) };
    const view = render(<GoogleConnectionTile snapshot={snapshot()} actions={connectionActions} />);
    fireEvent.click(screen.getByRole("button", { name: "Connect Google — opens browser" }));
    expect(await screen.findByRole("alert")).not.toHaveTextContent("raw-token-secret");
    view.rerender(<GoogleConnectionTile snapshot={snapshot({ account: { state: "needs-action", accountLabel: null, updatedAt: null, reason: "oauth-client-required" } })} actions={connectionActions} />);
    expect(screen.getByRole("alert")).toHaveTextContent("A client ID alone is not enough");
  });
  it("guides disabled API setup in WallTouch and checks the provider without repeating OAuth", async () => {
    const connectionActions = actions();
    render(<GoogleConnectionTile snapshot={snapshot({
      account: { state: "connected", accountLabel: "owner@example.com", updatedAt: null },
      calendar: { state: "needs-action", updatedAt: null, reason: "api-not-enabled" }
    })} actions={connectionActions} />);
    fireEvent.click(within(screen.getByRole("group", { name: "Google Calendar connection" })).getByRole("button", { name: "Fix Calendar setup" }));
    const help = screen.getByRole("region", { name: "Google setup help" });
    expect(help).toHaveTextContent("Google Calendar API");
    expect(connectionActions.connect).not.toHaveBeenCalled();
    fireEvent.click(within(help).getByRole("button", { name: "Check Calendar again" }));
    await waitFor(() => expect(connectionActions.refresh).toHaveBeenCalledWith("calendar"));
    expect(connectionActions.connect).not.toHaveBeenCalled();
  });

  it("keeps advanced repair collapsed for a connected account", () => {
    render(<GoogleConnectionTile snapshot={snapshot({ account: { state: "connected", accountLabel: "owner@example.com", updatedAt: null } })} actions={actions()} />);
    expect(screen.queryByRole("button", { name: "Import / repair Google credentials" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Advanced Google setup" }));
    expect(screen.getByRole("button", { name: "Import / repair Google credentials" })).toBeVisible();
  });

  it("shows audience guidance before offering another account authorization", async () => {
    const connectionActions = actions();
    render(<GoogleConnectionTile snapshot={snapshot({ account: { state: "needs-action", accountLabel: null, updatedAt: null, reason: "account-not-allowed" } })} actions={connectionActions} />);
    fireEvent.click(screen.getByRole("button", { name: "Review Google account access" }));
    const help = screen.getByRole("region", { name: "Google setup help" });
    expect(help).toHaveTextContent("Test users");
    expect(connectionActions.connect).not.toHaveBeenCalled();
    fireEvent.click(within(help).getByRole("button", { name: "Try Google again — opens browser" }));
    await waitFor(() => expect(connectionActions.connect).toHaveBeenCalledTimes(1));
  });

  it("allows repair after a client ID has already been configured", async () => {
    const connectionActions = actions();
    render(<GoogleConnectionTile snapshot={snapshot()} actions={connectionActions} />);
    fireEvent.click(screen.getByRole("button", { name: "Import / repair Google credentials" }));
    await waitFor(() => expect(connectionActions.importCredentials).toHaveBeenCalledTimes(1));
    expect(connectionActions.connect).not.toHaveBeenCalled();
  });
  it("routes credential import only from the unconfigured setup action", async () => {
    const connectionActions = actions();
    render(<GoogleConnectionTile
      snapshot={snapshot({ account: { state: "unconfigured", accountLabel: null, updatedAt: null, reason: "oauth-client-required" } })}
      actions={connectionActions}
    />);

    expect(connectionActions.importCredentials).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Import downloaded credential JSON" }));

    await waitFor(() => expect(connectionActions.importCredentials).toHaveBeenCalledTimes(1));
  });

  it("routes Desktop client setup through the connection action", async () => {
    const connectionActions = actions();
    render(<GoogleConnectionTile
      snapshot={snapshot({ account: { state: "unconfigured", accountLabel: null, updatedAt: null, reason: "oauth-client-required" } })}
      actions={connectionActions}
    />);

    expect(screen.getByText("Google Cloud setup required")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Advanced: client ID only" }));
    fireEvent.change(screen.getByLabelText("Google Desktop client ID"), {
      target: { value: "123-example.apps.googleusercontent.com" }
    });
    fireEvent.click(screen.getByRole("button", { name: "Save client ID" }));

    await waitFor(() => expect(connectionActions.configureClientId).toHaveBeenCalledWith("123-example.apps.googleusercontent.com"));
  });

  it("makes the disconnected action itself disclose the system browser and adds no confirmation dialog", async () => {
    const connectionActions = actions();
    render(<GoogleConnectionTile snapshot={snapshot()} actions={connectionActions} />);

    fireEvent.click(screen.getByRole("button", { name: "Connect Google — opens browser" }));

    await waitFor(() => expect(connectionActions.connect).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("exposes cancellation while the connect action is pending and restores Connect after cancellation", async () => {
    let resolveConnect!: () => void;
    const connectionActions: GoogleConnectionActions = {
      ...actions(),
      connect: vi.fn(() => new Promise<void>((resolve) => { resolveConnect = resolve; })),
      cancel: vi.fn(async () => undefined)
    };
    render(<GoogleConnectionTile snapshot={snapshot()} actions={connectionActions} />);

    fireEvent.click(screen.getByRole("button", { name: "Connect Google — opens browser" }));

    expect(await screen.findByRole("status")).toHaveTextContent("Waiting for Google authorization");
    const cancel = screen.getByRole("button", { name: "Cancel" });
    expect(cancel).toBeEnabled();
    fireEvent.click(cancel);

    await waitFor(() => expect(connectionActions.cancel).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.getByRole("button", { name: "Connect Google — opens browser" })).toBeEnabled());

    resolveConnect();
  });

  it("shows authorization progress with only the cancel action", async () => {
    const connectionActions = actions();
    render(<GoogleConnectionTile
      snapshot={snapshot({ account: { state: "connecting", accountLabel: null, updatedAt: null } })}
      actions={connectionActions}
    />);

    expect(screen.getByRole("status")).toHaveTextContent("Waiting for Google authorization");
    expect(screen.queryByRole("button", { name: /Connect Google/ })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(connectionActions.cancel).toHaveBeenCalledTimes(1));
  });

  it("keeps shared identity and Calendar/Tasks health independent", async () => {
    const connectionActions = actions();
    render(<GoogleConnectionTile
      snapshot={snapshot({
        account: { state: "connected", accountLabel: "owner@example.com", updatedAt: "2026-09-02T18:00:00.000Z" },
        calendar: { state: "live", updatedAt: "2026-09-02T18:01:00.000Z" },
        tasks: { state: "needs-action", updatedAt: "2026-09-01T18:00:00.000Z", reason: "scope-required" }
      })}
      actions={connectionActions}
    />);

    expect(screen.getByText("owner@example.com")).toBeVisible();
    const calendar = screen.getByRole("group", { name: "Google Calendar connection" });
    const tasks = screen.getByRole("group", { name: "Google Tasks connection" });
    expect(within(calendar).getByText("Live")).toBeVisible();
    expect(within(tasks).getByText("Needs action")).toBeVisible();
    expect(within(tasks).getByText("Permission is missing for this Google service.")).toBeVisible();

    fireEvent.click(within(calendar).getByRole("button", { name: "Refresh Calendar" }));
    await waitFor(() => expect(connectionActions.refresh).toHaveBeenCalledWith("calendar"));
    await waitFor(() => expect(within(tasks).getByRole("button", { name: "Finish Tasks setup — opens browser" })).toBeEnabled());
    fireEvent.click(within(tasks).getByRole("button", { name: "Finish Tasks setup — opens browser" }));
    await waitFor(() => expect(connectionActions.connect).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.getByRole("button", { name: "Disconnect Google" })).toBeEnabled());
    fireEvent.click(screen.getByRole("button", { name: "Disconnect Google" }));

    await waitFor(() => expect(connectionActions.disconnect).toHaveBeenCalledTimes(1));
  });

  it("shows cached offline health and retries only the affected provider", async () => {
    const connectionActions = actions();
    render(<GoogleConnectionTile
      snapshot={snapshot({
        account: { state: "connected", accountLabel: "owner@example.com", updatedAt: "2026-09-02T18:00:00.000Z" },
        calendar: { state: "offline", updatedAt: "2026-09-02T17:45:00.000Z", reason: "offline" },
        tasks: { state: "live", updatedAt: "2026-09-02T17:44:00.000Z" }
      })}
      actions={connectionActions}
    />);

    const calendar = screen.getByRole("group", { name: "Google Calendar connection" });
    expect(within(calendar).getByText("Offline")).toBeVisible();
    expect(within(calendar).getByText("WallTouch is offline. Cached Google data remains available.")).toBeVisible();
    fireEvent.click(within(calendar).getByRole("button", { name: "Retry Calendar" }));
    await waitFor(() => expect(connectionActions.refresh).toHaveBeenCalledWith("calendar"));
  });

  it("explains seven-day Testing tokens and offers an explicit reconnect", async () => {
    const connectionActions = actions();
    render(<GoogleConnectionTile
      snapshot={snapshot({
        account: { state: "needs-action", accountLabel: "owner@example.com", updatedAt: "2026-08-26T18:00:00.000Z", reason: "authorization-expired" },
        calendar: { state: "needs-action", updatedAt: "2026-08-26T18:00:00.000Z", reason: "authorization-expired" },
        tasks: { state: "needs-action", updatedAt: "2026-08-26T18:00:00.000Z", reason: "authorization-expired" }
      })}
      actions={connectionActions}
    />);

    expect(screen.getByText(/External \/ Testing may require Reconnect Google every seven days/)).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Reconnect Google — opens browser" }));
    await waitFor(() => expect(connectionActions.connect).toHaveBeenCalledTimes(1));
  });

  it("offers persistent-access setup before expiry without reconnecting automatically", async () => {
    const connectionActions = actions();
    render(<GoogleConnectionTile snapshot={snapshot({
      account: { state: "connected", accountLabel: "owner@example.com", updatedAt: "2026-09-02T18:00:00.000Z" }
    })} actions={connectionActions} />);

    fireEvent.click(screen.getByText("Avoid weekly Google reconnects"));
    expect(screen.getByText(/Publishing status from Testing to In production/)).toBeVisible();
    expect(screen.getByText(/Reconnect Google once after publishing/)).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Open Google audience — opens browser" }));
    await waitFor(() => expect(connectionActions.openSetupPage).toHaveBeenCalledWith("audience"));
    expect(connectionActions.connect).not.toHaveBeenCalled();
  });

  it("turns provider errors into safe unavailable copy and a provider retry", async () => {
    const connectionActions = actions();
    render(<GoogleConnectionTile
      snapshot={snapshot({
        account: { state: "connected", accountLabel: "owner@example.com", updatedAt: "2026-09-02T18:00:00.000Z" },
        calendar: { state: "error", updatedAt: null, reason: "provider-unavailable" },
        tasks: { state: "live", updatedAt: "2026-09-02T18:00:00.000Z" }
      })}
      actions={connectionActions}
    />);

    const calendar = screen.getByRole("group", { name: "Google Calendar connection" });
    expect(within(calendar).getByText("Unavailable")).toBeVisible();
    expect(within(calendar).getByText("Google is temporarily unavailable.")).toBeVisible();
    fireEvent.click(within(calendar).getByRole("button", { name: "Retry Calendar" }));
    await waitFor(() => expect(connectionActions.refresh).toHaveBeenCalledWith("calendar"));
  });
});
