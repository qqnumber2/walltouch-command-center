import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { vi } from "vitest";
import type { RobinhoodConnectionSnapshot } from "../../../shared/robinhood";
import { RobinhoodSettings, type RobinhoodSettingsActions } from "./RobinhoodSettings";

function actions(): RobinhoodSettingsActions {
  return {
    connect: vi.fn(async () => undefined),
    refresh: vi.fn(async () => undefined),
    disconnect: vi.fn(async () => undefined)
  };
}

function snapshot(overrides: Partial<RobinhoodConnectionSnapshot> = {}): RobinhoodConnectionSnapshot {
  return { state: "needs-action", accountLabel: null, updatedAt: null, reason: "authorization-required", ...overrides };
}

describe("RobinhoodSettings", () => {
  it("explains read-only access and starts OAuth only after Connect is pressed", async () => {
    const user = userEvent.setup();
    const connectionActions = actions();
    render(<RobinhoodSettings snapshot={snapshot()} actions={connectionActions} />);

    expect(screen.getByText(/read-only in WallTouch/i)).toBeVisible();
    expect(screen.getByText(/Agentic onboarding may be required/i)).toBeVisible();
    expect(connectionActions.connect).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Connect Robinhood — opens browser" }));
    await waitFor(() => expect(connectionActions.connect).toHaveBeenCalledTimes(1));
  });

  it("offers only refresh and disconnect after connection", async () => {
    const user = userEvent.setup();
    const connectionActions = actions();
    render(<RobinhoodSettings snapshot={snapshot({
      state: "connected",
      accountLabel: "•••• 5678",
      updatedAt: "2026-09-03T16:00:00.000Z",
      reason: undefined
    })} actions={connectionActions} />);

    expect(screen.getByText("•••• 5678")).toBeVisible();
    expect(screen.queryByText(/buy|sell|order|trade/i)).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Refresh Robinhood" }));
    await user.click(screen.getByRole("button", { name: "Disconnect Robinhood" }));
    expect(connectionActions.refresh).toHaveBeenCalledTimes(1);
    expect(connectionActions.disconnect).toHaveBeenCalledTimes(1);
  });
});
