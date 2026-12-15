import { fireEvent, render, screen, within } from "@testing-library/react";
import { primaryDestinationIds } from "../../shared/navigation";
import { DockBar } from "./DockBar";
import { dockModules, moduleMeta } from "./moduleMeta";

describe("DockBar", () => {
  it.each([
    ["solstice", "sun", "clipboard-list"],
    ["orbital", "sliders-horizontal", "clipboard-list"],
    ["studio", "sliders-horizontal", "clipboard"]
  ] as const)("uses the %s reference icons without changing labels, routes or selection", (conceptTheme, controls, board) => {
    const onNavigate = vi.fn();
    render(<DockBar active="board" conceptTheme={conceptTheme} onNavigate={onNavigate} />);
    const icons = { today: "house", remote: "tv", media: "music", "home-control": controls, board, apps: "layout-grid" };
    for (const id of dockModules) {
      const button = screen.getByRole("button", { name: moduleMeta[id].label });
      expect(button.querySelector("svg")).toHaveClass(`lucide-${icons[id]}`);
      expect(button.querySelector("svg")).toHaveAttribute("aria-hidden", "true");
      expect(button).toHaveTextContent(moduleMeta[id].shortLabel);
      if (id === "board") expect(button).toHaveAttribute("aria-current", "page");
      else expect(button).not.toHaveAttribute("aria-current");
      fireEvent.click(button, { detail: 0 });
      expect(onNavigate).toHaveBeenLastCalledWith(id);
    }
    expect(onNavigate).toHaveBeenCalledTimes(6);
    expect(screen.getByRole("button", { name: "Apps" }).querySelectorAll("svg rect")).toHaveLength(4);
  });

  it("keeps all pre-concept dock icons unchanged when no override is passed", () => {
    render(<DockBar active="today" onNavigate={vi.fn()} />);
    for (const [label, icon] of [["Home", "house"], ["Media", "music-2"], ["Home controls", "sliders-horizontal"], ["Board", "pen-tool"], ["Apps", "grid-3x3"]]) {
      expect(screen.getByRole("button", { name: label }).querySelector("svg")).toHaveClass(`lucide-${icon}`);
    }
  });

  it("presents the dashboard as Home while keeping the saved destination IDs", () => {
    render(<DockBar active="today" onNavigate={vi.fn()} />);

    const dock = screen.getByRole("navigation", { name: "WallTouch apps" });
    expect(primaryDestinationIds).toEqual(["today", "home-control", "media", "remote", "board", "apps"]);
    expect(within(dock).getAllByRole("button").map((button) => button.textContent)).toEqual([
      "Home",
      "Media",
      "Remote",
      "Controls",
      "Board",
      "Apps"
    ]);
    expect(within(dock).getByRole("button", { name: "Home" })).toHaveAttribute("data-primary-return", "true");
    expect(within(dock).queryByRole("button", { name: "Settings" })).not.toBeInTheDocument();
  });

  it("opens the dashboard from Home and the lighting tools from Controls", () => {
    const onNavigate = vi.fn();
    render(<DockBar active="today" onNavigate={onNavigate} />);

    fireEvent.click(screen.getByRole("button", { name: "Home" }), { detail: 0 });
    expect(onNavigate).toHaveBeenLastCalledWith("today");
    fireEvent.click(screen.getByRole("button", { name: "Home controls" }), { detail: 0 });
    expect(onNavigate).toHaveBeenLastCalledWith("home-control");
    expect(onNavigate).toHaveBeenCalledTimes(2);
  });

  it.each(dockModules)("commits enabled %s navigation exactly once with the same module id", (moduleId) => {
    const onNavigate = vi.fn();
    render(<DockBar active="today" actionsEnabled onNavigate={onNavigate} />);

    fireEvent.click(screen.getByRole("button", { name: moduleMeta[moduleId].label }), { detail: 0 });
    expect(onNavigate).toHaveBeenCalledTimes(1);
    expect(onNavigate).toHaveBeenCalledWith(moduleId);
  });

  it("contains no owner, privacy, or Settings control", () => {
    render(<DockBar active="today" onNavigate={vi.fn()} />);

    const dock = screen.getByRole("navigation", { name: "WallTouch apps" });
    expect(dock).not.toHaveTextContent(/settings|shield|lock|privacy|owner/i);
  });
});
