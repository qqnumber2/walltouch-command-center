import { applicationCatalog } from "../../../shared/applications";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { AppsShelf } from "./AppsShelf";
import type { ApplicationCatalogSnapshot } from "../../../shared/contracts";

const catalog = { applications: [
  { id: "calendar", route: "calendar", name: "Calendar", kind: "native", availability: "available", pinned: false, canLaunch: true },
  { id: "tasks-lists", route: "tasks", name: "Tasks & Lists", kind: "native", availability: "available", pinned: false, canLaunch: true },
  { id: "google-calendar-web", route: null, name: "Google Calendar website", kind: "externalUrl", availability: "available", pinned: false, canLaunch: true },
  { id: "google-tasks-web", route: null, name: "Google Tasks website", kind: "externalUrl", availability: "available", pinned: false, canLaunch: true }
] } satisfies ApplicationCatalogSnapshot;

describe("AppsShelf", () => {
  it("gives every catalog app a local visual icon without changing its accessible name", () => {
    const { container } = render(<AppsShelf catalog={{ applications: [...applicationCatalog] }} onNavigate={vi.fn()} onLaunchApplication={vi.fn()} />);
    for (const app of applicationCatalog) {
      const button = screen.getByRole("button", { name: app.name });
      expect(button.querySelector(`[data-app-icon="${app.id}"]`)).toHaveAttribute("aria-hidden", "true");
    }
    expect(container.querySelector("img[src^='http']")).toBeNull();
  });
  it("opens DJ Studio from the real Apps catalog", () => {
    const navigate = vi.fn();
    render(<AppsShelf catalog={{ applications: [...applicationCatalog] }} onNavigate={navigate} onLaunchApplication={vi.fn()} />);
    fireEvent.change(screen.getByRole("searchbox", { name: "Search apps" }), { target: { value: "DJ" } });
    fireEvent.click(screen.getByRole("button", { name: "DJ Studio" }));
    expect(navigate).toHaveBeenCalledExactlyOnceWith("dj");
  });
  it("opens Fruit Ninja from the real Apps catalog", () => {
    const navigate = vi.fn();
    const launch = vi.fn();
    render(<AppsShelf catalog={{ applications: [...applicationCatalog] }} onNavigate={navigate} onLaunchApplication={launch} />);
    fireEvent.change(screen.getByRole("searchbox", { name: "Search apps" }), { target: { value: "fruit" } });
    fireEvent.click(screen.getByRole("button", { name: "Fruit Ninja" }));
    expect(navigate).toHaveBeenCalledExactlyOnceWith("fruitNinja");
    expect(launch).not.toHaveBeenCalled();
  });
  it("searches the catalog without navigating or launching", () => {
    const launch = vi.fn();
    const navigate = vi.fn();
    render(<AppsShelf catalog={catalog} onNavigate={navigate} onLaunchApplication={launch} />);
    fireEvent.change(screen.getByRole("searchbox", { name: "Search apps" }), { target: { value: "google tasks" } });
    expect(screen.getByRole("button", { name: "Google Tasks website" })).toBeVisible();
    expect(screen.queryByRole("button", { name: "Calendar" })).not.toBeInTheDocument();
    expect(launch).not.toHaveBeenCalled();
    expect(navigate).not.toHaveBeenCalled();
  });

  it("keeps cancelled selection and invalid websites in the add flow without launching", async () => {
    const add = vi.fn();
    const launch = vi.fn();
    render(<AppsShelf catalog={catalog} onNavigate={vi.fn()} onLaunchApplication={launch} onAddWebsite={add} onPickDesktop={async () => false} />);
    fireEvent.click(screen.getByRole("button", { name: "Add app" }));
    fireEvent.click(screen.getByRole("button", { name: "Choose Windows app" }));
    expect(await screen.findByRole("status")).toHaveTextContent("No Windows app selected");
    fireEvent.change(screen.getByLabelText("App name"), { target: { value: "Unsafe" } });
    fireEvent.change(screen.getByLabelText("Website URL"), { target: { value: "javascript:alert(1)" } });
    fireEvent.click(screen.getByRole("button", { name: "Save website" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("http or https");
    expect(add).not.toHaveBeenCalled();
    expect(launch).not.toHaveBeenCalled();
  });

  it("removes only custom shortcuts after confirmation and never launches during removal", async () => {
    const remove = vi.fn().mockResolvedValue(undefined);
    const launch = vi.fn();
    render(<AppsShelf catalog={{ applications: [...catalog.applications, { id: "custom-tool", name: "Owner tool", route: null, kind: "externalUrl", availability: "available", pinned: false, canLaunch: true, custom: true }] }} onNavigate={vi.fn()} onLaunchApplication={launch} onUpdatePreferences={async () => undefined} onRemoveCustom={remove} />);
    fireEvent.click(screen.getByRole("button", { name: "Customize apps" }));
    expect(screen.queryByRole("button", { name: "Remove Calendar" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Remove Owner tool" }));
    expect(remove).not.toHaveBeenCalled();
    expect(screen.getByText(/will not be uninstalled/)).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Keep app" }));
    expect(remove).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Remove Owner tool" }));
    fireEvent.click(screen.getByRole("button", { name: "Remove from shelf" }));
    await waitFor(() => expect(remove).toHaveBeenCalledExactlyOnceWith("custom-tool"));
    expect(launch).not.toHaveBeenCalled();
  });

  it("adds a website without opening it and keeps cancel local", async () => {
    const add = vi.fn().mockResolvedValue(undefined);
    const launch = vi.fn();
    render(<AppsShelf catalog={catalog} onNavigate={vi.fn()} onLaunchApplication={launch} onAddWebsite={add} onPickDesktop={async () => false} onRemoveCustom={async () => undefined} />);
    fireEvent.click(screen.getByRole("button", { name: "Add app" }));
    fireEvent.change(screen.getByLabelText("App name"), { target: { value: "My tool" } });
    fireEvent.change(screen.getByLabelText("Website URL"), { target: { value: "https://example.com/tool" } });
    fireEvent.click(screen.getByRole("button", { name: "Save website" }));
    await waitFor(() => expect(screen.queryByLabelText("Website URL")).not.toBeInTheDocument());
    expect(add).toHaveBeenCalledExactlyOnceWith({ name: "My tool", url: "https://example.com/tool" });
    expect(launch).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Add app" }));
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByLabelText("Website URL")).not.toBeInTheDocument();
    expect(add).toHaveBeenCalledTimes(1);
  });

  it("keeps hidden apps recoverable and favorites first without launching during customization", async () => {
    const launch = vi.fn();
    const navigate = vi.fn();
    function Harness() {
      const [preferences, setPreferences] = useState({ pinnedIds: ["google-calendar-web"], hiddenIds: ["tasks-lists"] });
      return <AppsShelf catalog={catalog} preferences={preferences} onUpdatePreferences={async next => { setPreferences(next); }} onNavigate={navigate} onLaunchApplication={launch} />;
    }
    render(<Harness />);
    expect(screen.queryByRole("button", { name: "Tasks & Lists" })).not.toBeInTheDocument();
    expect(document.querySelector(".apps-shelf-item")?.textContent).toContain("Google Calendar website");
    fireEvent.click(screen.getByRole("button", { name: "Customize apps" }));
    fireEvent.click(screen.getByRole("button", { name: "Show Tasks & Lists" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Hide Tasks & Lists" })).toBeEnabled());
    fireEvent.click(screen.getByRole("button", { name: "Hide Calendar" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Show Calendar" })).toBeEnabled());
    fireEvent.click(screen.getByRole("button", { name: "Pin Tasks & Lists" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Unpin Tasks & Lists" })).toBeEnabled());
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    expect(screen.queryByRole("button", { name: "Calendar" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Tasks & Lists" })).toBeEnabled();
    expect(launch).not.toHaveBeenCalled();
    expect(navigate).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Tasks & Lists" }));
    expect(navigate).toHaveBeenCalledWith("tasks");
  });

  it("preserves the saved shelf on failed saves and allows a retry", async () => {
    const save = vi.fn().mockRejectedValueOnce(new Error("private error")).mockResolvedValue(undefined);
    render(<AppsShelf catalog={catalog} preferences={{ pinnedIds: [], hiddenIds: [] }} onUpdatePreferences={save} onNavigate={vi.fn()} onLaunchApplication={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Customize apps" }));
    fireEvent.click(screen.getByRole("button", { name: "Hide Calendar" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Your apps could not be saved");
    expect(screen.queryByText("private error")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Hide Calendar" }));
    await waitFor(() => expect(save).toHaveBeenCalledTimes(2));
    expect(save).toHaveBeenLastCalledWith({ pinnedIds: [], hiddenIds: ["calendar"] });
  });

  it("keeps Customize available when every app is hidden and never invents retired apps", () => {
    render(<AppsShelf catalog={catalog} preferences={{ pinnedIds: ["retired-app"], hiddenIds: catalog.applications.map(item => item.id) }} onUpdatePreferences={async () => undefined} onNavigate={vi.fn()} onLaunchApplication={vi.fn()} />);
    expect(screen.getByRole("status")).toHaveTextContent("All apps are hidden");
    expect(document.querySelectorAll(".apps-shelf-item")).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: "Customize apps" }));
    expect(screen.getByRole("button", { name: "Show Calendar" })).toBeEnabled();
    expect(screen.queryByText("retired-app")).not.toBeInTheDocument();
  });

  it("does not invent a renderer fallback catalog", () => {
    const onNavigate = vi.fn();
    const onLaunchApplication = vi.fn();
    render(<AppsShelf catalog={{ applications: [] }} onNavigate={onNavigate} onLaunchApplication={onLaunchApplication} />);

    expect(screen.getByRole("heading", { name: "Apps" })).toBeVisible();
    expect(onNavigate).not.toHaveBeenCalled();
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Calendar" })).not.toBeInTheDocument();
    expect(onLaunchApplication).not.toHaveBeenCalled();
  });

  it("navigates native information routes and launches Google websites by distinct semantic id", () => {
    const onNavigate = vi.fn();
    const onLaunchApplication = vi.fn();
    render(<AppsShelf catalog={catalog} onNavigate={onNavigate} onLaunchApplication={onLaunchApplication} />);

    expect(screen.getAllByText("In WallTouch").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Opens browser").length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole("button", { name: "Calendar" }));
    expect(onNavigate).toHaveBeenCalledWith("calendar");
    fireEvent.click(screen.getByRole("button", { name: "Google Calendar website" }));
    expect(onLaunchApplication).toHaveBeenCalledWith("google-calendar-web");
  });

  it("names a failed direct launch and waits for an explicit retry", async () => {
    const onLaunchApplication = vi.fn()
      .mockRejectedValueOnce(new Error("private launch error"))
      .mockResolvedValue(undefined);
    render(<AppsShelf
      catalog={{ applications: [{ id: "spotify-desktop", route: null, name: "Spotify", kind: "desktopApplication", availability: "available", pinned: false, canLaunch: true }] }}
      onNavigate={vi.fn()}
      onLaunchApplication={onLaunchApplication}
    />);

    fireEvent.click(screen.getByRole("button", { name: "Spotify" }));

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Spotify could not be opened.");
    expect(screen.queryByText("private launch error")).not.toBeInTheDocument();
    expect(onLaunchApplication).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: "Tap to retry Spotify" }));

    await waitFor(() => expect(screen.queryByRole("alert")).not.toBeInTheDocument());
    expect(onLaunchApplication).toHaveBeenCalledTimes(2);
    expect(onLaunchApplication).toHaveBeenLastCalledWith("spotify-desktop");
  });

  it("uses a provided catalog entry without constructing a launch descriptor", () => {
    const onNavigate = vi.fn();
    render(<AppsShelf
      catalog={{ applications: [{ id: "local-tool", route: "recipes", name: "Local Tool", kind: "native", availability: "available", pinned: true, canLaunch: true }] }}
      onNavigate={onNavigate}
      onLaunchApplication={vi.fn()}
    />);

    fireEvent.click(screen.getByRole("button", { name: "Local Tool" }));
    expect(onNavigate).toHaveBeenCalledTimes(1);
    expect(onNavigate).toHaveBeenCalledWith("recipes");
  });
});
