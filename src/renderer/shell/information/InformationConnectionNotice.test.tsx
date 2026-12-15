import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { InformationConnectionNotice } from "./InformationConnectionNotice";

describe("InformationConnectionNotice", () => {
  it("is quiet while Google Tasks data is fresh", () => {
    const { container } = render(<InformationConnectionNotice connection={{ state: "live", updatedAt: "2026-09-02T17:50:00.000Z" }} now={new Date("2026-09-02T18:00:00.000Z")} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("keeps local work available while Google is disconnected", () => {
    const openSettings = vi.fn();
    render(<InformationConnectionNotice connection={{ state: "disconnected", updatedAt: null }} now={new Date("2026-09-02T18:00:00.000Z")} onOpenSettings={openSettings} />);

    expect(screen.getByText("Google is not connected")).toBeVisible();
    expect(screen.getByText("Local tasks, reminders, and lists are still available.")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Set up Google in Settings" }));
    expect(openSettings).toHaveBeenCalledOnce();
  });

  it("retains a retry action and visibly marks day-old cached data", () => {
    const retry = vi.fn();
    render(<InformationConnectionNotice connection={{ state: "stale", updatedAt: "2026-09-01T16:00:00.000Z", reason: "offline" }} now={new Date("2026-09-02T18:00:00.000Z")} onRetry={retry} />);

    expect(screen.getByRole("status")).toHaveAttribute("data-aged", "true");
    expect(screen.getByText("Cached data is over a day old")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Retry Google Tasks" }));
    expect(retry).toHaveBeenCalledOnce();
  });
});
