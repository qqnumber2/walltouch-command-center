import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { cleanup, render, screen } from "@testing-library/react";
import { PortraitDock } from "../app/PortraitDock";
import { Pressable } from "../../shared/interaction/Pressable";

const stylePaths = [
  "src/renderer/shared/interaction/interaction.css",
  "src/renderer/shell/design/route-surfaces.css",
  "src/renderer/shell/design/portrait.css",
  "src/renderer/shell/styles.css",
  "src/renderer/shell/today/today-shared.css"
];
let stylesheet: HTMLStyleElement;

beforeEach(() => {
  stylesheet = document.createElement("style");
  stylesheet.textContent = stylePaths.map((path) => readFileSync(resolve(process.cwd(), path), "utf8")).join("\n");
  document.head.append(stylesheet);
});
afterEach(() => { cleanup(); stylesheet.remove(); });

it("does not leak raised control shadows into flat Today content actions", () => {
  render(<div data-interface-version="2"><section className="today-composition">
    <Pressable className="today-dense-action">Read headline</Pressable>
  </section></div>);
  expect(getComputedStyle(screen.getByRole("button", { name: "Read headline" })).boxShadow).toBe("none");
});

it("keeps the dock's unselected actions flat inside a single rounded surface", () => {
  const { container } = render(<div data-interface-version="2"><PortraitDock active="today" onNavigate={() => undefined} /></div>);
  const button = screen.getByRole("button", { name: "Media" });
  expect(getComputedStyle(button).boxShadow).toBe("none");
  expect(getComputedStyle(button).borderTopColor).toBe("rgba(0, 0, 0, 0)");
  expect(getComputedStyle(container.querySelector(".portrait-dock-shell")!).borderRadius).not.toBe("");
  expect(button.style.minHeight).toBe("72px");
});
