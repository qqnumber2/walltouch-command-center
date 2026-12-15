const frostProperties = ["--gallery-frost-image", "--gallery-frost-size", "--gallery-frost-position", "--gallery-frost-tint"] as const;
const clear = (panel: HTMLElement): void => {
  panel.removeAttribute("data-gallery-frost");
  for (const property of frostProperties) panel.style.removeProperty(property);
};

// Gallery's 1440×2560 wallpaper is static. Cache a matching frosted crop in each
// card instead of re-filtering the animated backdrop every frame on the GPU.
export function attachGalleryGlass(root: HTMLElement): () => void {
  let disposed = false;
  let panels: HTMLElement[] = [];
  const update = (): void => {
    if (disposed) return;
    const r = root.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) return;
    const scale = Math.max(r.width / 1440, r.height / 2560);
    const width = 1440 * scale, height = 2560 * scale;
    const image = getComputedStyle(root).backgroundImage;
    // Read all geometry before writing styles; only card bounds are needed.
    const measured = panels.map(panel => ({ panel, rect: panel.getBoundingClientRect(), tint: getComputedStyle(panel).backgroundColor }));
    for (const { panel, rect, tint } of measured) {
      const values = [image, `${width}px ${height}px`, `${r.left - rect.left + (r.width - width) / 2 + 44 - panel.clientLeft}px ${r.top - rect.top + (r.height - height) / 2 + 44 - panel.clientTop}px`, tint];
      frostProperties.forEach((property, index) => {
        if (panel.style.getPropertyValue(property) !== values[index]) panel.style.setProperty(property, values[index]);
      });
      panel.setAttribute("data-gallery-frost", "ready");
    }
  };
  const resize = typeof ResizeObserver === "function" ? new ResizeObserver(update) : null;
  const discover = (): void => {
    if (disposed) return;
    const next = [...root.querySelectorAll<HTMLElement>(".gallery-panel,.gallery-house-dock")];
    for (const previous of panels) if (!next.includes(previous)) clear(previous);
    panels = next;
    resize?.disconnect();
    resize?.observe(root);
    for (const panel of panels) resize?.observe(panel);
    update();
  };
  const mutations = new MutationObserver(discover);
  mutations.observe(root, { subtree: true, childList: true });
  window.addEventListener("resize", update);
  discover();
  return () => {
    disposed = true;
    resize?.disconnect(); mutations.disconnect();
    window.removeEventListener("resize", update);
    panels.forEach(clear);
  };
}
