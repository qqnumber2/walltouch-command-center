import { fireEvent, render, screen, within } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { vi } from "vitest";
import { createTodayInteractions } from "../../TodayInteractions";
import { todayMotionState } from "../../todayMotionState";
import { todayProofNow, todayProofSnapshot } from "../../TodayProofFixture";
import { buildTodayViewModel } from "../../TodayViewModel";
import { GalleryTodayComposition } from "./GalleryTodayComposition";

const recipeAssetUrl = `walltouch-media://recipe/${"f".repeat(64)}`;
const model = buildTodayViewModel({ now: todayProofNow, snapshot: todayProofSnapshot, photoAssetOverride: "/fixtures/gallery-family-photo.webp", recipeImage: { status: "ready", assetUrl: recipeAssetUrl } });
const openRoute = vi.fn();
const interactions = createTodayInteractions({ openRoute, selectCalendarItem: vi.fn(), selectTaskItem: vi.fn(), selectHeadline: vi.fn(), toggleTask: vi.fn() });
const motion = todayMotionState({ weather: "clear", spotify: { hasCurrentItem: false, playbackState: "paused" }, refresh: "idle", reducedMotion: true });
const css = ["open-house.css", "gallery-two.css"].map(file => readFileSync(resolve(process.cwd(), "src/renderer/shell/today/compositions/open-house", file), "utf8")).join("\n");

function withStyles(run: () => void): void {
  const style = document.createElement("style");
  style.textContent = css;
  document.head.append(style);
  try { run(); } finally { style.remove(); }
}

describe("Gallery content-aware layout", () => {
  it("keeps the redesigned Gallery 2 separate from the original composition", () => {
    const { rerender } = render(<GalleryTodayComposition model={model} interactions={interactions} motion={motion} variant="gallery-two" />);
    expect(screen.getByTestId("gallery-dashboard")).toHaveAttribute("data-composition", "gallery-two-dashboard");
    expect(screen.getByTestId("gallery-dashboard")).toHaveClass("gallery-two-dashboard");
    rerender(<GalleryTodayComposition model={model} interactions={interactions} motion={motion} />);
    expect(screen.getByTestId("gallery-dashboard")).toHaveAttribute("data-composition", "gallery-dashboard");
    expect(screen.getByTestId("gallery-dashboard")).not.toHaveClass("gallery-two-dashboard");
  });

  it("restores original typography while limiting the lighter clock to Gallery 2", () => {
    withStyles(() => {
      const view = render(<GalleryTodayComposition model={model} interactions={interactions} motion={motion} />);
      const clock = () => screen.getByTestId("gallery-hero").querySelector(".today-hero-clock time")!;
      expect(getComputedStyle(clock()).fontWeight).toBe("400");
      view.rerender(<GalleryTodayComposition model={model} interactions={interactions} motion={motion} variant="gallery-two" />);
      expect(getComputedStyle(clock()).fontWeight).toBe("200");
    });
  });

  it("keeps the Gallery hierarchy asymmetric around its major panels and living stack", () => {
    render(<GalleryTodayComposition model={model} interactions={interactions} motion={motion} />);
    expect(screen.getByTestId("gallery-dashboard")).toHaveAttribute("data-composition", "gallery-dashboard");
    expect(screen.getByTestId("gallery-calendar")).toHaveClass("gallery-panel-major");
    expect(screen.getByTestId("gallery-investments")).toHaveClass("gallery-panel-major");
    expect(screen.getByTestId("gallery-side-stack")).toContainElement(screen.getByTestId("gallery-recipe"));
  });

  it("renders the complete Gallery hero, task, living-stack, and house-strip anatomy", () => {
    render(<GalleryTodayComposition model={model} interactions={interactions} motion={motion} />);
    expect(screen.getByTestId("gallery-hero")).toContainElement(screen.getByTestId("gallery-hero-scrim"));
    expect(screen.getByTestId("gallery-tasks")).toHaveClass("gallery-tasks");
    const sideStack = screen.getByTestId("gallery-side-stack");
    expect(screen.getByTestId("gallery-briefing")).toBeVisible();
    expect(sideStack).toContainElement(screen.getByTestId("gallery-photo"));
    expect(screen.getByTestId("gallery-house-strip")).toHaveClass("gallery-house-dock");
  });

  it("uses the recipe-specific image and opens the native recipe view", () => {
    openRoute.mockClear();
    render(<GalleryTodayComposition model={model} interactions={interactions} motion={motion} />);
    const art = screen.getByTestId("gallery-recipe-art");
    expect(art).toHaveAttribute("src", recipeAssetUrl);
    expect(art.closest(".gallery-recipe-card")).not.toBeNull();
    fireEvent.click(within(screen.getByTestId("gallery-recipe")).getByRole("button", { name: `Open recipe ${model.living.recipe?.title}` }));
    expect(openRoute).toHaveBeenCalledWith("recipes");
  });

  it("routes the portfolio action to its semantic destination", () => {
    openRoute.mockClear();
    render(<GalleryTodayComposition model={model} interactions={interactions} motion={motion} />);
    fireEvent.click(within(screen.getByTestId("gallery-investments")).getByRole("button", { name: "Open portfolio" }));
    expect(openRoute).toHaveBeenCalledWith("robinhood");
  });

  it("renders the photo source supplied by the shared view model", () => {
    render(<GalleryTodayComposition model={model} interactions={interactions} motion={motion} />);
    expect(screen.getByRole("img", { name: model.living.photo?.title })).toHaveAttribute("src", "/fixtures/gallery-family-photo.webp");
  });

  it("does not render empty recipe cards or a vacant living section", () => {
    const { container } = render(<GalleryTodayComposition model={{ ...model, signals: { ...model.signals, headlines: [] }, living: { recipe: null, photo: null } }} interactions={interactions} motion={motion} />);
    expect(container.querySelector(".gallery-recipe-card")).not.toBeInTheDocument();
    expect(screen.queryByTestId("gallery-side-stack")).not.toBeInTheDocument();
    expect(screen.getByTestId("gallery-investments")).toBeVisible();
  });

  it("keeps portfolio recovery alongside briefing and recipes when its data is absent", () => {
    withStyles(() => {
      render(<GalleryTodayComposition model={{ ...model, signals: { ...model.signals, portfolio: null }, living: { ...model.living, photo: null } }} interactions={interactions} motion={motion} />);
      expect(within(screen.getByTestId("gallery-investments")).getByRole("button", { name: "Open portfolio" })).toBeVisible();
      expect(screen.getByTestId("gallery-briefing")).toBeVisible();
      expect(screen.getByTestId("gallery-recipe")).toBeVisible();
      expect(getComputedStyle(screen.getByTestId("gallery-dashboard")).alignContent).toBe("start");
      expect(getComputedStyle(screen.getByTestId("gallery-side-stack")).gridTemplateRows).not.toContain("fr");
    });
  });

  it("keeps house controls in content flow above dock-safe padding", () => {
    withStyles(() => {
      render(<GalleryTodayComposition model={model} interactions={interactions} motion={motion} />);
      expect(getComputedStyle(screen.getByTestId("gallery-house-strip")).position).toBe("static");
      expect(getComputedStyle(screen.getByTestId("gallery-dashboard")).paddingBottom).toBe("var(--gallery-dock-safe)");
    });
  });
});
