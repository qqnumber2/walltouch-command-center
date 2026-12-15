import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import compositionJson from "../../assets/themes/composition.json";
import manifestJson from "../../assets/themes/manifest.json";
import { themeCatalog } from "../../../shared/themeContracts";
import { themeManifestSchema } from "../../../shared/themeManifest";
import { packageForTheme, parseRuntimeThemeComposition } from "../design/runtimeThemeComposition";
import type { ThemeAssetHandle, ThemeAssetSurface } from "../design/themeAssetLoader";
import type { ReadyThemePreviewPackage } from "./ThemePreview";
import { ThemePicker, type CandidateState } from "./ThemePicker";

const persisted = { visualTheme: "open-house", colorScheme: "auto", motionLevel: "ambient" } as const;
const ready = (theme = "open-house", generation = 1): CandidateState => ({ status: "ready", theme: theme as CandidateState["theme"], generation });
const runtimeManifest = themeManifestSchema.parse(manifestJson);
const runtimeComposition = parseRuntimeThemeComposition(compositionJson, runtimeManifest.assets);

function readyPreview(theme = "open-house", generation = 1): ReadyThemePreviewPackage {
  const composition = packageForTheme(runtimeComposition, theme as ReadyThemePreviewPackage["theme"]);
  if (!composition) throw new Error("Missing fixture composition");
  const surfaces: readonly ThemeAssetSurface[] = runtimeManifest.assets.filter((asset) => asset.themeId === theme && asset.role !== "fallback").map((asset) => Object.freeze({ id: asset.id, role: asset.role, sha256: asset.sha256, width: asset.width, height: asset.height, kind: "image" as const, image: Object.assign(new Image(), { src: "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==" }) }));
  const handle: ThemeAssetHandle = { theme: theme as ReadyThemePreviewPackage["theme"], decodedBytes: surfaces.reduce((total, surface) => total + surface.width * surface.height * 4, 0), sources: Object.freeze([]), surfaces, released: false, release: () => undefined };
  return { theme: theme as ReadyThemePreviewPackage["theme"], generation, composition, handle };
}

describe("ThemePicker", () => {
  it.each(["voltage", "stillwater", "playhouse"] as const)("selects and applies %s only with its own decoded preview", theme => {
    const onApply = vi.fn();
    render(<ThemePicker persisted={persisted} candidateState={ready(theme, 3)} previewPackage={readyPreview(theme, 3)} onRequestCandidate={vi.fn()} onApply={onApply} onCancel={vi.fn()} onRetry={vi.fn()} />);
    const label = themeCatalog.find(entry => entry.id === theme)!.label;
    fireEvent.click(screen.getByRole("button", { name: label }));
    expect(screen.getByRole("button", { name: "Apply theme" })).toBeEnabled();
    fireEvent.click(screen.getByRole("button", { name: "Apply theme" }));
    expect(onApply).toHaveBeenCalledWith({ ...persisted, visualTheme: theme });
  });
  it("forwards display suspension to the cinematic preview and resumes afterward", () => {
    const play = vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
    const pause = vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => undefined);
    const props = { persisted: { ...persisted, visualTheme: "living-canopy-cinematic" as const }, candidateState: ready("living-canopy-cinematic"), previewPackage: readyPreview("living-canopy-cinematic"), onRequestCandidate: vi.fn(), onApply: vi.fn(), onCancel: vi.fn(), onRetry: vi.fn() };
    const view = render(<ThemePicker {...props} suspended />);
    expect(play).not.toHaveBeenCalled();
    expect(screen.getByTestId("theme-preview")).toHaveAttribute("data-preview-suppressed", "true");
    view.rerender(<ThemePicker {...props} suspended={false} />);
    expect(play).toHaveBeenCalledTimes(1);
    view.unmount();
    play.mockRestore();
    pause.mockRestore();
  });
  it("applies Cinematic Canopy independently with a matching ready preview and preserves original Canopy", () => {
    const play = vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
    const pause = vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => undefined);
    const onApply = vi.fn();
    const original = { ...persisted, visualTheme: "living-canopy" as const };
    const view = render(<ThemePicker persisted={original} candidateState={ready("living-canopy-cinematic", 3)} previewPackage={readyPreview("living-canopy-cinematic", 3)} onRequestCandidate={vi.fn()} onApply={onApply} onCancel={vi.fn()} onRetry={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Living Canopy Cinematic" }));
    expect(screen.getByRole("button", { name: "Living Canopy" })).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Apply theme" }));
    expect(onApply).toHaveBeenCalledWith({ ...original, visualTheme: "living-canopy-cinematic" });
    view.unmount();
    play.mockRestore();
    pause.mockRestore();
  });
  it("renders no art while its candidate is loading, then binds only the matching ready package", () => {
    const previewPackage = readyPreview();
    const props: Parameters<typeof ThemePicker>[0] = { persisted, candidateState: { status: "loading", theme: "open-house", generation: 2 }, previewPackage, onRequestCandidate: vi.fn(), onApply: vi.fn(), onCancel: vi.fn(), onRetry: vi.fn() };
    const view = render(<ThemePicker {...props} />);
    expect(screen.getByTestId("theme-preview")).toHaveAttribute("data-preview-status", "unavailable");
    expect(screen.getByTestId("theme-preview").querySelectorAll("[data-decoded-theme-surface]")).toHaveLength(0);
    expect(screen.getByTestId("theme-preview").querySelector(".scenery-gallery-room")).not.toBeInTheDocument();
    view.rerender(<ThemePicker {...{ ...props, candidateState: ready() }} />);
    expect(screen.getByTestId("theme-preview")).toHaveAttribute("data-preview-status", "ready");
    expect(screen.getByTestId("theme-preview").querySelector(".scenery-gallery-room")).toHaveAttribute("src", expect.stringContaining("gallery-environment.webp"));
  });

  it("renders the exact three catalog collections and every registered theme name", () => {
    render(<ThemePicker persisted={persisted} candidateState={ready()} onRequestCandidate={vi.fn()} onApply={vi.fn()} onCancel={vi.fn()} onRetry={vi.fn()} />);
    for (const collection of ["Anchor", "Cinematic", "Illustrated"]) {
      const disclosure = screen.getByRole("button", { name: collection });
      expect(disclosure).toHaveAttribute("aria-expanded", "true");
      expect(document.getElementById(disclosure.getAttribute("aria-controls")!)).toBeInTheDocument();
    }
    for (const theme of themeCatalog) expect(screen.getByRole("button", { name: theme.label })).toBeVisible();
  });

  it("routes theme disclosures, choices, and actions through the shared tactile press kernel", () => {
    render(<ThemePicker persisted={persisted} candidateState={ready()} onRequestCandidate={vi.fn()} onApply={vi.fn()} onCancel={vi.fn()} onRetry={vi.fn()} />);
    for (const name of ["Anchor", "Gallery", "Apply theme", "Cancel"]) {
      expect(screen.getByRole("button", { name })).toHaveClass("wt-pressable");
    }
  });

  it("keeps the selected theme visible when its collection collapses", () => {
    render(<ThemePicker persisted={persisted} candidateState={ready()} onRequestCandidate={vi.fn()} onApply={vi.fn()} onCancel={vi.fn()} onRetry={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Anchor" }));
    expect(screen.getByRole("button", { name: "Anchor" })).toHaveAttribute("aria-expanded", "false");
    expect(screen.getByRole("button", { name: "Gallery" })).toBeVisible();
    expect(screen.queryByRole("button", { name: "Prism" })).not.toBeInTheDocument();
  });

  it("acknowledges loading immediately and refuses stale readiness", () => {
    const onApply = vi.fn();
    const onRequestCandidate = vi.fn();
    const view = render(<ThemePicker persisted={persisted} candidateState={{ status: "loading", theme: "techno", generation: 2 }} onRequestCandidate={onRequestCandidate} onApply={onApply} onCancel={vi.fn()} onRetry={vi.fn()} />);
    expect(screen.getByRole("status")).toHaveTextContent("Loading Neon Forge preview");
    expect(screen.getByRole("button", { name: "Apply theme" })).toBeDisabled();
    view.rerender(<ThemePicker persisted={persisted} candidateState={ready("open-house", 1)} onRequestCandidate={onRequestCandidate} onApply={onApply} onCancel={vi.fn()} onRetry={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Neon Forge" }));
    expect(onRequestCandidate).toHaveBeenCalledWith("techno");
    expect(screen.getByRole("button", { name: "Apply theme" })).toBeDisabled();
  });

  it.each([
    ["missing", null],
    ["wrong theme", readyPreview("colorful", 3)],
    ["wrong generation", readyPreview("techno", 2)]
  ])("blocks Apply when the ready candidate has a %s preview package", (_case, previewPackage) => {
    const onApply = vi.fn();
    render(<ThemePicker persisted={persisted} candidateState={ready("techno", 3)} previewPackage={previewPackage} onRequestCandidate={vi.fn()} onApply={onApply} onCancel={vi.fn()} onRetry={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Neon Forge" }));

    const apply = screen.getByRole("button", { name: "Apply theme" });
    expect(apply).toBeDisabled();
    fireEvent.click(apply);
    expect(onApply).not.toHaveBeenCalled();
  });

  it("blocks changes while current artwork loads but permits another theme or Retry after failure", () => {
    const onRetry = vi.fn();
    const view = render(<ThemePicker persisted={persisted} candidateState={{ status: "loading", theme: "open-house", generation: 2 }} onRequestCandidate={vi.fn()} onApply={vi.fn()} onCancel={vi.fn()} onRetry={onRetry} />);
    expect(screen.getByRole("button", { name: "Gallery" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Prism" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Cancel" })).toBeDisabled();
    view.rerender(<ThemePicker persisted={persisted} candidateState={{ status: "failed", theme: "open-house", generation: 2, failure: "current" }} onRequestCandidate={vi.fn()} onApply={vi.fn()} onCancel={vi.fn()} onRetry={onRetry} />);
    expect(screen.getByRole("status")).toHaveTextContent("Current theme package could not be loaded");
    expect(screen.getByRole("button", { name: "Prism" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Apply theme" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it("keeps one three-field draft and applies only its exact ready theme", () => {
    const play = vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
    const pause = vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => undefined);
    const onApply = vi.fn();
    const previewPackage = readyPreview("techno", 3);
    const view = render(<ThemePicker persisted={persisted} candidateState={ready("techno", 3)} previewPackage={previewPackage} onRequestCandidate={vi.fn()} onApply={onApply} onCancel={vi.fn()} onRetry={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Neon Forge" }));
    fireEvent.click(within(screen.getByRole("radiogroup", { name: "Color scheme" })).getByRole("radio", { name: "Night" }));
    fireEvent.click(within(screen.getByRole("radiogroup", { name: "Motion level" })).getByRole("radio", { name: "Cinematic" }));
    view.rerender(<ThemePicker persisted={persisted} candidateState={ready("techno", 3)} previewPackage={previewPackage} onRequestCandidate={vi.fn()} onApply={onApply} onCancel={vi.fn()} onRetry={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Apply theme" }));
    expect(onApply).toHaveBeenCalledWith({ visualTheme: "techno", colorScheme: "night", motionLevel: "cinematic" });
    view.unmount();
    play.mockRestore();
    pause.mockRestore();
  });

  it("disables Apply and Cancel once persistence starts and exposes recoverable failure", () => {
    const onRetry = vi.fn();
    const view = render(<ThemePicker persisted={persisted} candidateState={{ status: "persisting", theme: "open-house", generation: 4 }} onRequestCandidate={vi.fn()} onApply={vi.fn()} onCancel={vi.fn()} onRetry={onRetry} />);
    expect(screen.getByRole("button", { name: "Apply theme" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Cancel" })).toBeDisabled();
    view.rerender(<ThemePicker persisted={persisted} candidateState={{ status: "failed", theme: "open-house", generation: 4, failure: "persist" }} onRequestCandidate={vi.fn()} onApply={vi.fn()} onCancel={vi.fn()} onRetry={onRetry} />);
    expect(screen.getByRole("status")).toHaveTextContent("could not be saved");
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(onRetry).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: "Apply theme" })).toBeDisabled();
  });

  it("Cancel sends no apply, resets from the latest persisted appearance, and restores focus", async () => {
    vi.useFakeTimers();
    const onApply = vi.fn();
    const onCancel = vi.fn();
    const view = render(<ThemePicker persisted={persisted} candidateState={ready("techno")} onRequestCandidate={vi.fn()} onApply={onApply} onCancel={onCancel} onRetry={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Neon Forge" }));
    view.rerender(<ThemePicker persisted={{ visualTheme: "colorful", colorScheme: "day", motionLevel: "still" }} candidateState={ready("techno")} onRequestCandidate={vi.fn()} onApply={onApply} onCancel={onCancel} onRetry={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    vi.runOnlyPendingTimers();
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onApply).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Prism" })).toHaveFocus();
    expect(screen.getByRole("button", { name: "Prism" })).toHaveAttribute("aria-pressed", "true");
    vi.useRealTimers();
  });
});
