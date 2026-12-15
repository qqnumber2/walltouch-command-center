import { afterEach, expect, it, vi } from "vitest";
import { attachGalleryGlass } from "./galleryGlass";

afterEach(() => { document.body.replaceChildren(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

function fixture() {
  const root = document.createElement("section");
  root.style.backgroundImage = 'url("/gallery.webp")';
  const panel = document.createElement("article");
  panel.className = "gallery-panel";
  panel.style.backgroundColor = "rgba(45, 39, 34, 0.36)";
  root.append(panel); document.body.append(root);
  const rect = (x: number, y: number, width: number, height: number) => ({ x, y, left: x, top: y, right: x + width, bottom: y + height, width, height, toJSON: () => ({}) });
  const rootRect = vi.spyOn(root, "getBoundingClientRect").mockReturnValue(rect(0, 50, 720, 1280));
  const panelRect = vi.spyOn(panel, "getBoundingClientRect").mockReturnValue(rect(40, 250, 300, 400));
  return { root, panel, rootRect, panelRect, rect };
}

it("aligns cached frost to the covered wallpaper and retains each panel's tint", () => {
  const { root, panel } = fixture();
  const dispose = attachGalleryGlass(root);
  expect(panel.style.getPropertyValue("--gallery-frost-size")).toBe("720px 1280px");
  expect(panel.style.getPropertyValue("--gallery-frost-position")).toBe("4px -156px");
  expect(panel.style.getPropertyValue("--gallery-frost-tint")).toBe("rgba(45, 39, 34, 0.36)");
  expect(panel).toHaveAttribute("data-gallery-frost", "ready");
  dispose();
  expect(panel).not.toHaveAttribute("data-gallery-frost");
});

it("repositions frost after resize without depending on page scroll", () => {
  const { root, panel, rootRect, panelRect, rect } = fixture();
  let resize = () => {};
  vi.stubGlobal("ResizeObserver", class {
    constructor(callback: () => void) { resize = callback; }
    observe() {} disconnect() {}
  });
  const dispose = attachGalleryGlass(root);
  rootRect.mockReturnValue(rect(0, -500, 720, 1600));
  panelRect.mockReturnValue(rect(40, -300, 300, 500));
  resize();
  expect(panel.style.getPropertyValue("--gallery-frost-size")).toBe("900px 1600px");
  expect(panel.style.getPropertyValue("--gallery-frost-position")).toBe("-86px -156px");
  dispose();
  resize();
  expect(panel).not.toHaveAttribute("data-gallery-frost");
});

it("initializes newly loaded cards without measuring text or interactive descendants", async () => {
  const { root, panel } = fixture();
  const dispose = attachGalleryGlass(root);
  const next = panel.cloneNode() as HTMLElement;
  const button = document.createElement("button"); next.append(button);
  const measureButton = vi.spyOn(button, "getBoundingClientRect");
  root.append(next);
  await new Promise(resolve => setTimeout(resolve, 0));
  expect(next).toHaveAttribute("data-gallery-frost", "ready");
  expect(measureButton).not.toHaveBeenCalled();
  dispose();
});
