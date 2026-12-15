/** Keep steps intact; an oversized step gets a page with its own scroll area. */
export function paginateCookingSteps(heights: readonly number[], availableHeight: number, gap: number): number[][] {
  const pages: number[][] = [];
  let used = 0;
  heights.forEach((height, index) => {
    const page = pages.at(-1);
    if (!page || used + gap + height > availableHeight) {
      pages.push([index]);
      used = height;
    } else {
      page.push(index);
      used += gap + height;
    }
  });
  return pages;
}
