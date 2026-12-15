import { canonicalHomeLayout, homeLayoutSchema, type HomeLayoutV1 } from "../../../shared/homeLayout";
import {
  addToHome,
  availableAddModuleIds,
  dragTarget,
  legalDestinations,
  legalMoveDestinations,
  moveItem,
  moveToOrigin,
  removeItem,
  resetLayout,
  resizeItem
} from "./layoutEngine";

function item(moduleId: string) {
  const found = canonicalHomeLayout.activeItems.find((candidate) => candidate.moduleId === moduleId);
  if (!found) throw new Error(`missing ${moduleId}`);
  return found;
}

describe("home layout engine", () => {
  it("moves exactly one cell and rejects overlap without relocation", () => {
    const accepted = moveItem(canonicalHomeLayout, "photos", "down");
    expect(accepted).toEqual({
      status: "accepted",
      layout: expect.objectContaining({
        activeItems: expect.arrayContaining([expect.objectContaining({ moduleId: "photos", x: 0, y: 7 })])
      })
    });
    if (accepted.status === "accepted") expect(homeLayoutSchema.safeParse(accepted.layout).success).toBe(true);
    expect(moveItem(canonicalHomeLayout, "photos", "right")).toEqual({ status: "rejected", reason: "overlap" });
    expect(moveItem(canonicalHomeLayout, "today", "up")).toEqual({ status: "rejected", reason: "out-of-bounds" });
    expect(legalMoveDestinations(canonicalHomeLayout, "photos")).toContainEqual({ x: 0, y: 7 });
    expect(legalMoveDestinations(canonicalHomeLayout, "photos")).not.toContainEqual({ x: 0, y: 6 });
  });

  it("rounds drag deltas per axis with half-cell ties away from zero", () => {
    const origin = { x: item("photos").x, y: item("photos").y };
    expect(dragTarget(origin, { x: 50, y: -50 }, { width: 100, height: 100 })).toEqual({ x: 1, y: 5 });
    expect(dragTarget(origin, { x: -50, y: 50 }, { width: 100, height: 100 })).toEqual({ x: -1, y: 7 });
    expect(dragTarget(origin, { x: 49, y: -49 }, { width: 100, height: 100 })).toEqual(origin);
  });

  it("uses only the immediate next ordered span and never searches alternatives", () => {
    const reduced = resizeItem(canonicalHomeLayout, "photos");
    expect(reduced.status).toBe("accepted");
    if (reduced.status === "accepted") expect(reduced.layout.activeItems.find((candidate) => candidate.moduleId === "photos")).toMatchObject({ width: 2, height: 2 });

    const edgeLayout: HomeLayoutV1 = {
      ...canonicalHomeLayout,
      activeItems: [
        item("today"),
        item("news"),
        { ...item("photos"), x: 3, y: 10, width: 1, height: 2 },
      ]
    };
    expect(homeLayoutSchema.safeParse(edgeLayout).success).toBe(true);
    expect(resizeItem(edgeLayout, "photos")).toEqual({ status: "rejected", reason: "out-of-bounds" });
  });

  it("removes optional modules and adds only the explicit first legal destination", () => {
    const removed = removeItem(canonicalHomeLayout, "news");
    expect(removed.status).toBe("accepted");
    if (removed.status !== "accepted") throw new Error("expected remove to be accepted");
    expect(availableAddModuleIds(removed.layout)).toEqual(["news"]);
    expect(legalDestinations(removed.layout, "news")[0]).toEqual({ x: 0, y: 3 });
    const added = addToHome(removed.layout, "news", { x: 0, y: 3 });
    expect(added.status).toBe("accepted");
    expect(addToHome(removed.layout, "news", { x: 0, y: 0 })).toEqual({ status: "rejected", reason: "overlap" });
    expect(removeItem(canonicalHomeLayout, "today")).toEqual({ status: "rejected", reason: "not-optional" });
  });

  it("keeps hidden modules reserved, exposes the complete ordered add tray, and resets to canonical", () => {
    const hiddenRecipes: HomeLayoutV1 = {
      ...canonicalHomeLayout,
      activeItems: canonicalHomeLayout.activeItems.map((candidate) => candidate.moduleId === "recipes" ? { ...candidate, visible: false } : candidate)
    };
    expect(moveItem(hiddenRecipes, "photos", "right")).toEqual({ status: "rejected", reason: "overlap" });
    const todayOnly: HomeLayoutV1 = { ...canonicalHomeLayout, activeItems: [item("today")] };
    expect(availableAddModuleIds(todayOnly)).toEqual(["news", "photos", "recipes"]);
    expect(resetLayout(todayOnly)).toEqual({ status: "accepted", layout: canonicalHomeLayout });
    expect(resetLayout(canonicalHomeLayout)).toEqual({ status: "rejected", reason: "unchanged" });
  });

  it("preserves validator-valid layouts through repeated property-style move cycles", () => {
    let layout = canonicalHomeLayout;
    for (let iteration = 0; iteration < 1_000; iteration += 1) {
      const down = moveItem(layout, "photos", "down");
      expect(down.status).toBe("accepted");
      if (down.status !== "accepted") throw new Error("down move must be accepted");
      expect(homeLayoutSchema.safeParse(down.layout).success).toBe(true);
      const up = moveItem(down.layout, "photos", "up");
      expect(up.status).toBe("accepted");
      if (up.status !== "accepted") throw new Error("up move must be accepted");
      expect(homeLayoutSchema.safeParse(up.layout).success).toBe(true);
      layout = up.layout;
    }
  });

  it("never returns an invalid layout across generated valid and invalid origins", () => {
    for (let x = -2; x <= 5; x += 1) {
      for (let y = 4; y <= 12; y += 1) {
        const result = moveToOrigin(canonicalHomeLayout, "photos", { x, y });
        if (result.status === "accepted") {
          expect(homeLayoutSchema.safeParse(result.layout).success).toBe(true);
        } else {
          expect(Object.keys(result).sort()).toEqual(["reason", "status"]);
        }
      }
    }
  });
});
