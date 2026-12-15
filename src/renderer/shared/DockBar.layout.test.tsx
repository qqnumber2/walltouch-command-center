import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { DockBar } from "./DockBar";
import { dockModules } from "./moduleMeta";

describe("DockBar portrait layout", () => {
  it("renders exactly five destinations in one authoritative horizontal grid", () => {
    render(<DockBar active="today" onNavigate={vi.fn()} />);

    const dock = screen.getByRole("navigation", { name: "WallTouch apps" });
    expect(screen.getAllByRole("button")).toHaveLength(5);
    expect(dock).toHaveStyle({ gridTemplateColumns: "repeat(5, minmax(0, 1fr))" });
  });

  it("wraps all destinations into reachable 72px tracks in the single-column fallback", () => {
    render(<DockBar layout="wrapped" active="today" onNavigate={vi.fn()} />);

    expect(screen.getByRole("navigation", { name: "WallTouch apps" })).toHaveStyle({ gridTemplateColumns: "repeat(auto-fit, minmax(72px, 1fr))" });
  });

  it("uses a three-column two-row reflow before labels can break inside a word", () => {
    render(<DockBar layout="two-row" active="today" onNavigate={vi.fn()} />);

    const dock = screen.getByRole("navigation", { name: "WallTouch apps" });
    expect(dock).toHaveAttribute("data-dock-label-layout", "two-row");
    expect(dock).toHaveStyle({ gridTemplateColumns: "repeat(3, minmax(72px, 1fr))" });
    expect(screen.getAllByRole("button")).toHaveLength(5);
  });

  it.each([1, 1.25, 1.5])("keeps each standalone dock target at least 72 physical pixels at %sx display scale", (scaleFactor) => {
    render(<DockBar active="today" onNavigate={vi.fn()} />);
    const dock = screen.getByRole("navigation", { name: "WallTouch apps" });
    const readPixels = (name: string): number => Number.parseFloat(dock.style.getPropertyValue(name));
    const physicalDockHeight = readPixels("--wt-dock-physical-height");
    const minimumPhysicalTarget = readPixels("--wt-dock-min-physical-target");
    const horizontalPadding = readPixels("--wt-dock-padding-x");
    const verticalPadding = readPixels("--wt-dock-padding-y");
    const gap = readPixels("--wt-dock-gap");
    const controls = dockModules.length;
    const viewportCssWidth = 1440 / scaleFactor;
    const dockCssHeight = Math.max(80, Math.round(physicalDockHeight / scaleFactor));
    const targetPhysicalWidth = ((viewportCssWidth - (horizontalPadding * 2) - (gap * (controls - 1))) / controls) * scaleFactor;
    const targetPhysicalHeight = (dockCssHeight - (verticalPadding * 2)) * scaleFactor;

    expect(Number.isFinite(targetPhysicalWidth)).toBe(true);
    expect(Number.isFinite(targetPhysicalHeight)).toBe(true);
    expect(targetPhysicalWidth).toBeGreaterThanOrEqual(minimumPhysicalTarget);
    expect(targetPhysicalHeight).toBeGreaterThanOrEqual(minimumPhysicalTarget);
  });
});
