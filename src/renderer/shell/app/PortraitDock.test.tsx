import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { primaryDestinationIds } from "../../../shared/navigation";
import { PortraitDock } from "./PortraitDock";

describe("PortraitDock", () => {
  afterEach(cleanup);

  it("forwards concept icons while preserving the disabled dock and secondary actions", () => {
    const onNavigate = vi.fn(), onRetryMotion = vi.fn();
    render(<PortraitDock active="today" conceptTheme="solstice" disabled onNavigate={onNavigate} onRetryMotion={onRetryMotion} />);
    expect(screen.getByRole("button", { name: "Home controls" }).querySelector("svg")).toHaveClass("lucide-sun");
    expect(screen.getByRole("button", { name: "Media" }).querySelector("svg")).toHaveClass("lucide-music");
    for (const button of screen.getAllByRole("button")) { expect(button).toBeDisabled(); fireEvent.click(button, { detail: 0 }); }
    expect(onNavigate).not.toHaveBeenCalled();
    expect(onRetryMotion).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Settings" }).querySelector("svg")).toHaveClass("lucide-settings");
    expect(screen.getByRole("button", { name: "Retry motion" }).querySelector("svg")).toHaveClass("lucide-rotate-cw");
  });

  it("keeps the six primary destinations together and exposes Settings as the compact secondary action", () => {
    render(<PortraitDock active="today" onNavigate={vi.fn()} />);

    expect(primaryDestinationIds).toEqual(["today", "home-control", "media", "remote", "board", "apps"]);
    expect(screen.getAllByRole("button").map((button) => button.getAttribute("aria-label"))).toEqual([
      "Home", "Media", "Remote", "Home controls", "Board", "Apps", "Settings"
    ]);
    expect(screen.getByRole("button", { name: "Home" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("button", { name: "Settings" })).not.toHaveAttribute("aria-current");
  });

  it("does not turn focused destinations into the selected route", () => {
    render(<PortraitDock active="today" onNavigate={vi.fn()} />);

    fireEvent.focus(screen.getByRole("button", { name: "Media" }));

    expect(screen.getByRole("button", { name: "Home" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("button", { name: "Media" })).not.toHaveAttribute("aria-current");
  });

  it("commits the secondary Settings action once", () => {
    const onNavigate = vi.fn();
    render(<PortraitDock active="today" onNavigate={onNavigate} />);

    fireEvent.click(screen.getByRole("button", { name: "Settings" }), { detail: 0 });

    expect(onNavigate).toHaveBeenCalledTimes(1);
    expect(onNavigate).toHaveBeenCalledWith("settings");
  });
});
