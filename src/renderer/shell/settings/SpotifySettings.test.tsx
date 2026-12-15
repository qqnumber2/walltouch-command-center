import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { vi } from "vitest";
import type { SpotifyRuntimeSnapshot } from "../../../shared/spotify";
import { SpotifySettings, type SpotifySettingsActions } from "./SpotifySettings";

const confirmedAt = "2026-09-02T16:30:00.000Z";

function spotifySnapshot(connection: Partial<SpotifyRuntimeSnapshot["connection"]> = {}): SpotifyRuntimeSnapshot {
  return {
    connection: {
      state: "unconfigured",
      clientIdConfigured: false,
      account: null,
      authorizationExpiresAt: null,
      message: null,
      updatedAt: null,
      ...connection
    },
    media: {
      currentItem: null,
      playbackState: "stopped",
      progressSeconds: 0,
      volumePercent: 0,
      queuePreview: [],
      selectedDevice: null,
      savedContent: [],
      devices: [],
      shuffle: false,
      repeat: "off",
      restrictions: [],
      confirmedAt,
      stale: false
    },
    devices: [],
    playlists: [],
    search: null,
    commands: []
  };
}

function actions(overrides: Partial<SpotifySettingsActions> = {}): SpotifySettingsActions {
  return {
    configureClientId: vi.fn(async () => undefined),
    connect: vi.fn(async () => undefined),
    cancel: vi.fn(async () => undefined),
    refresh: vi.fn(async () => undefined),
    disconnect: vi.fn(async () => undefined),
    ...overrides
  };
}

describe("SpotifySettings", () => {
  it("lets the owner cancel while the original Connect request is still waiting for OAuth", async () => {
    let finishConnect!: () => void;
    const pendingConnect = new Promise<void>((resolve) => { finishConnect = resolve; });
    const spotifyActions = actions({ connect: () => pendingConnect });
    const user = userEvent.setup();
    render(<SpotifySettings snapshot={spotifySnapshot({ state: "needs-action", clientIdConfigured: true })} actions={spotifyActions} />);
    await user.click(screen.getByRole("button", { name: "Connect Spotify — opens browser" }));
    const cancel = screen.getByRole("button", { name: "Cancel Spotify connection" });
    expect(cancel).toBeEnabled();
    await user.click(cancel);
    expect(spotifyActions.cancel).toHaveBeenCalledTimes(1);
    await act(async () => { finishConnect(); });
  });

  it("allows correcting a saved client ID without launching sign-in", async () => {
    const spotifyActions = actions();
    const user = userEvent.setup();
    render(<SpotifySettings snapshot={spotifySnapshot({ state: "error", clientIdConfigured: true })} actions={spotifyActions} />);
    await user.click(screen.getByRole("button", { name: "Repair Spotify setup" }));
    await user.type(screen.getByRole("textbox", { name: "Spotify client ID" }), "0123456789abcdef0123456789abcdef");
    await user.click(screen.getByRole("button", { name: "Save client ID" }));
    await waitFor(() => expect(spotifyActions.configureClientId).toHaveBeenCalledWith("0123456789abcdef0123456789abcdef"));
    expect(spotifyActions.connect).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Reconnect Spotify — opens browser" })).toBeEnabled();
  });

  it("keeps setup guidance in-app until the developer dashboard is explicitly requested", async () => {
    const openDashboard = vi.fn(async () => undefined);
    const spotifyActions = actions({ openDashboard });
    const user = userEvent.setup();
    render(<SpotifySettings snapshot={spotifySnapshot()} actions={spotifyActions} />);
    await user.click(screen.getByRole("button", { name: "Guide me through Spotify setup" }));
    expect(screen.getByRole("region", { name: "Spotify setup guide" })).toBeInTheDocument();
    expect(openDashboard).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Open Spotify developer dashboard — opens browser" }));
    expect(openDashboard).toHaveBeenCalledTimes(1);
    expect(spotifyActions.connect).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Close Spotify setup guide" }));
    expect(screen.queryByRole("region", { name: "Spotify setup guide" })).not.toBeInTheDocument();
  });

  it("explains the loopback redirect and never launches authorization while rendering", () => {
    const spotifyActions = actions();
    const open = vi.spyOn(window, "open");

    render(<SpotifySettings snapshot={spotifySnapshot()} actions={spotifyActions} />);

    expect(screen.getByRole("heading", { name: "Spotify" })).toBeInTheDocument();
    expect(screen.getByText("http://127.0.0.1/spotify/callback")).toBeInTheDocument();
    expect(spotifyActions.connect).not.toHaveBeenCalled();
    expect(open).not.toHaveBeenCalled();
    expect(screen.queryByLabelText(/client secret/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/access token|refresh token/i)).not.toBeInTheDocument();
  });

  it("accepts only a strict 32-character client ID and keeps every action 72px tall", async () => {
    const spotifyActions = actions();
    const user = userEvent.setup();
    render(<SpotifySettings snapshot={spotifySnapshot()} actions={spotifyActions} />);

    const clientId = screen.getByRole("textbox", { name: "Spotify client ID" });
    const save = screen.getByRole("button", { name: "Save client ID" });
    await user.type(clientId, "not-a-client-id");
    await user.click(save);
    expect(await screen.findByRole("alert")).toHaveTextContent("32 letters or numbers");
    expect(spotifyActions.configureClientId).not.toHaveBeenCalled();

    const validClientId = "A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6";
    await user.clear(clientId);
    await user.type(clientId, validClientId);
    await user.click(save);
    await waitFor(() => expect(spotifyActions.configureClientId).toHaveBeenCalledWith(validClientId));

    expect(clientId).toHaveStyle({ minHeight: "72px" });
    expect(save).toHaveStyle({ minHeight: "72px" });
  });

  it("makes browser authorization explicit after configuration", async () => {
    const spotifyActions = actions();
    const user = userEvent.setup();
    render(<SpotifySettings snapshot={spotifySnapshot({ state: "needs-action", clientIdConfigured: true })} actions={spotifyActions} />);

    const connect = screen.getByRole("button", { name: "Connect Spotify — opens browser" });
    expect(connect).toHaveStyle({ minHeight: "72px" });
    expect(spotifyActions.connect).not.toHaveBeenCalled();
    await user.click(connect);
    expect(spotifyActions.connect).toHaveBeenCalledTimes(1);
  });

  it("shows in-place authorization progress and cancellation", async () => {
    const spotifyActions = actions();
    const user = userEvent.setup();
    render(<SpotifySettings snapshot={spotifySnapshot({
      state: "authorizing",
      clientIdConfigured: true,
      authorizationExpiresAt: "2026-09-02T16:32:00.000Z"
    })} actions={spotifyActions} />);

    expect(screen.getByRole("heading", { name: "Finish connecting in your browser" })).toBeInTheDocument();
    const cancel = screen.getByRole("button", { name: "Cancel Spotify connection" });
    expect(cancel).toHaveStyle({ minHeight: "72px" });
    await user.click(cancel);
    expect(spotifyActions.cancel).toHaveBeenCalledTimes(1);
  });

  it("gives actionable Premium and redirect-allowlist guidance", () => {
    const { rerender } = render(<SpotifySettings snapshot={spotifySnapshot({
      state: "premium-required",
      clientIdConfigured: true,
      message: "Playback control is unavailable for this account."
    })} actions={actions()} />);

    expect(screen.getByText(/Spotify Premium is required/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Reconnect Spotify — opens browser" })).toBeInTheDocument();

    rerender(<SpotifySettings snapshot={spotifySnapshot({
      state: "error",
      clientIdConfigured: true,
      message: "Spotify rejected the callback."
    })} actions={actions()} />);
    expect(screen.getByText(/allowlist exactly/i)).toHaveTextContent("http://127.0.0.1/spotify/callback");
  });

  it("lets denied API access be checked again without repeating browser authorization", async () => {
    const spotifyActions = actions();
    const user = userEvent.setup();
    render(<SpotifySettings snapshot={spotifySnapshot({
      state: "access-denied", clientIdConfigured: true,
      account: { id: "spotify-user", displayName: "Listener" },
      message: "Spotify denied API access. Check app Users Management and permissions, then retry."
    })} actions={spotifyActions} />);

    expect(screen.getByRole("heading", { name: "Check Spotify app access" })).toBeInTheDocument();
    expect(screen.queryByText(/Spotify Premium is required/)).not.toBeInTheDocument();
    const retry = screen.getByRole("button", { name: "Retry Spotify access" });
    expect(retry).toHaveStyle({ minHeight: "72px" });
    await user.click(retry);
    expect(spotifyActions.refresh).toHaveBeenCalledOnce();
    expect(spotifyActions.connect).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Repair Spotify setup" }));
    expect(screen.getByRole("region", { name: "Spotify setup guide" })).toBeInTheDocument();
  });

  it("summarizes the connected account and exposes refresh and disconnect", async () => {
    const spotifyActions = actions();
    const user = userEvent.setup();
    render(<SpotifySettings snapshot={spotifySnapshot({
      state: "connected",
      clientIdConfigured: true,
      account: { id: "spotify-user", displayName: "Quincy Listener" },
      updatedAt: confirmedAt
    })} actions={spotifyActions} />);

    expect(screen.getByText("Quincy Listener")).toBeInTheDocument();
    expect(screen.getByText("Connected")).toBeInTheDocument();
    const refresh = screen.getByRole("button", { name: "Refresh Spotify" });
    const disconnect = screen.getByRole("button", { name: "Disconnect Spotify" });
    expect(refresh).toHaveStyle({ minHeight: "72px" });
    expect(disconnect).toHaveStyle({ minHeight: "72px" });
    await user.click(refresh);
    await user.click(disconnect);
    expect(spotifyActions.refresh).toHaveBeenCalledTimes(1);
    expect(spotifyActions.disconnect).toHaveBeenCalledTimes(1);
  });
});
