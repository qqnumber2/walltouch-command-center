import { render, screen } from "@testing-library/react";
import { ThemeRouteSurface } from "./ThemeRouteSurface";

describe("ThemeRouteSurface", () => {
  it("exposes the route and its theme-owned material without requiring provider state", () => {
    render(<ThemeRouteSurface theme="techno" route="media" label="Media route"><p>Queue</p></ThemeRouteSurface>);

    const surface = screen.getByRole("region", { name: "Media route" });
    expect(surface).toHaveAttribute("data-route-surface", "media");
    expect(surface).toHaveAttribute("data-route-material", "forge-chrome");
    expect(surface).toHaveTextContent("Queue");
  });

  it("lets the Board workspace own two-axis touch scrolling", () => {
    render(<ThemeRouteSurface theme="techno" route="board" label="Board route"><p>Canvas</p></ThemeRouteSurface>);

    const surface = screen.getByRole("region", { name: "Board route" });
    expect(surface).not.toHaveAttribute("data-route-scroll-owner");
    expect(surface).not.toHaveAttribute("tabindex");
    expect(surface).toHaveStyle({ overflow: "hidden" });
  });

  it("scrolls Settings independently of the theme artwork", () => {
    render(<ThemeRouteSurface theme="open-house" route="settings" label="Settings"><button>Choose photo folder</button></ThemeRouteSurface>);
    const surface = screen.getByRole("region", { name: "Settings" });
    expect(surface).toHaveAttribute("data-route-scroll-owner", "true");
    expect(surface).toHaveAttribute("tabindex", "0");
    expect(surface).toHaveStyle({ overflowY: "auto", touchAction: "pan-y", blockSize: "100%" });
  });
});
