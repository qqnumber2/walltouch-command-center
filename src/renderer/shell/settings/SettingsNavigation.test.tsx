import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { SettingsNavigation } from "./SettingsNavigation";

describe("SettingsNavigation requested section", () => {
  it("finishes a tapped provider shortcut when its loading panel becomes ready", async () => {
    const view = render(<div className="settings-scroll-stack"><SettingsNavigation /><section id="settings-spotify" aria-busy="true" tabIndex={-1}>Loading Spotify</section></div>);
    fireEvent.click(screen.getByRole("button", { name: "Spotify" }));
    expect(screen.getByText("Loading Spotify")).not.toHaveFocus();
    view.rerender(<div className="settings-scroll-stack"><SettingsNavigation /><section id="settings-spotify" tabIndex={-1}>Spotify setup</section></div>);
    await waitFor(() => expect(screen.getByText("Spotify setup")).toHaveFocus());
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });

  it("does not let an earlier pending shortcut steal focus from the latest choice", async () => {
    const view = render(<div className="settings-scroll-stack"><SettingsNavigation /><section id="settings-spotify" aria-busy="true" tabIndex={-1}>Loading Spotify</section><section id="settings-hue" aria-busy="true" tabIndex={-1}>Loading Hue</section></div>);
    fireEvent.click(screen.getByRole("button", { name: "Spotify" }));
    fireEvent.click(screen.getByRole("button", { name: "Hue lights" }));
    view.rerender(<div className="settings-scroll-stack"><SettingsNavigation /><section id="settings-spotify" tabIndex={-1}>Spotify setup</section><section id="settings-hue" tabIndex={-1}>Hue setup</section></div>);
    await waitFor(() => expect(screen.getByText("Hue setup")).toHaveFocus());
    await act(async () => Promise.resolve());
    expect(screen.getByText("Spotify setup")).not.toHaveFocus();
  });

  it("cancels a pending provider when a ready section is selected", async () => {
    const view = render(<div className="settings-scroll-stack"><SettingsNavigation /><section id="settings-spotify" aria-busy="true" tabIndex={-1}>Loading Spotify</section><section id="settings-theme" tabIndex={-1}>Themes setup</section></div>);
    const theme = screen.getByText("Themes setup");
    const scroll = vi.fn();
    theme.scrollIntoView = scroll;
    fireEvent.click(screen.getByRole("button", { name: "Spotify" }));
    fireEvent.click(screen.getByRole("button", { name: "Themes" }));
    expect(theme).toHaveFocus();
    expect(scroll).toHaveBeenCalledWith({ block: "start", behavior: "instant" });
    view.rerender(<div className="settings-scroll-stack"><SettingsNavigation /><section id="settings-spotify" tabIndex={-1}>Spotify setup</section><section id="settings-theme" tabIndex={-1}>Themes setup</section></div>);
    await act(async () => Promise.resolve());
    expect(screen.getByText("Themes setup")).toHaveFocus();
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });

  it("waits through the loading placeholder and focuses the ready panel", async () => {
    const completed = vi.fn();
    const view = render(<div className="settings-scroll-stack"><SettingsNavigation initialSection="settings-hue" onSectionFocused={completed} /><section key="loading" id="settings-hue" aria-busy="true" tabIndex={-1}>Loading Hue connection</section></div>);
    expect(completed).not.toHaveBeenCalled();
    view.rerender(<div className="settings-scroll-stack"><SettingsNavigation initialSection="settings-hue" onSectionFocused={completed} /><section key="ready" id="settings-hue" tabIndex={-1}>Hue setup</section></div>);
    await waitFor(() => expect(screen.getByText("Hue setup")).toHaveFocus());
    expect(completed).toHaveBeenCalledOnce();
  });

  it("focuses the requested connection after its asynchronous section mounts", async () => {
    const completed = vi.fn();
    const view = render(<div className="settings-scroll-stack"><SettingsNavigation initialSection="settings-hue" onSectionFocused={completed} /></div>);
    expect(completed).not.toHaveBeenCalled();
    view.rerender(<div className="settings-scroll-stack"><SettingsNavigation initialSection="settings-hue" onSectionFocused={completed} /><section id="settings-hue" tabIndex={-1}>Hue setup</section></div>);
    await waitFor(() => expect(screen.getByText("Hue setup")).toHaveFocus());
    expect(completed).toHaveBeenCalledOnce();
  });

  it("leaves ordinary Settings entry alone without a requested connection", () => {
    render(<div className="settings-scroll-stack"><SettingsNavigation /><section id="settings-hue" tabIndex={-1}>Hue setup</section></div>);
    expect(screen.getByText("Hue setup")).not.toHaveFocus();
  });
});
