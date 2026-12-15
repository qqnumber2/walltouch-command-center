import { describe, expect, it } from "vitest";
import {
  boardDocumentV1Schema,
  boardExportBundleRequestSchema,
  boardSceneDocumentV1Schema,
  createDefaultBoardDocument
} from "./board";

const timestamp = "2026-09-02T12:00:00.000Z";
const mediaId = "a".repeat(64);

function page(id = "page-1") {
  return { id, title: "Family", createdAt: timestamp, updatedAt: timestamp };
}

function rectangle() {
  return { x: 24, y: 36, width: 320, height: 192 };
}

function item(kind: string, overrides: Record<string, unknown> = {}) {
  const base = { id: `item-${kind}`, pageId: "page-1", rect: rectangle(), zIndex: 0, createdAt: timestamp, updatedAt: timestamp };
  const variants: Record<string, Record<string, unknown>> = {
    note: { kind, title: "Weekend", body: "Pack rain jackets." },
    checklist: { kind, title: "Shopping", entries: [{ id: "entry-1", text: "Milk", completed: false }] },
    task: { kind, reference: { kind: "task", id: "task-1" } },
    reminder: { kind, reference: { kind: "reminder", id: "reminder-1" } },
    recipe: { kind, reference: { kind: "recipe", id: "weekday-soup" } },
    photo: { kind, mediaId },
    "hue-scene": { kind, reference: { kind: "hue-scene", id: "scene-1" } },
    "spotify-shortcut": { kind, reference: { kind: "spotify-shortcut", id: "playlist-1" } },
    "drawing-region": { kind, sceneId: "scene-1" }
  };
  return { ...base, ...variants[kind], ...overrides };
}

describe("BoardDocumentV1", () => {
  it("creates a version-one document with one usable default page", () => {
    const document = createDefaultBoardDocument(new Date(timestamp));

    expect(document).toMatchObject({ version: 1, pages: [{ title: "Board" }], items: [] });
    expect(boardDocumentV1Schema.parse(document).pages).toHaveLength(1);
  });

  it("accepts only a bounded Board document in the optional recovery export envelope", () => {
    const document = { version: 1 as const, pages: [page()], items: [item("note")] };

    expect(boardExportBundleRequestSchema.parse({ document })).toEqual({ document });
    expect(boardExportBundleRequestSchema.safeParse({ document, path: "C:/private.json" }).success).toBe(false);
    expect(boardExportBundleRequestSchema.safeParse({ document: { ...document, providerPayload: { token: "secret" } } }).success).toBe(false);
  });

  it("bounds spatial rectangles and rejects duplicate page, item, and scene identities", () => {
    const valid = { version: 1, pages: [page()], items: [item("drawing-region")] };

    expect(boardDocumentV1Schema.safeParse(valid).success).toBe(true);
    expect(boardDocumentV1Schema.safeParse({ ...valid, items: [item("note", { rect: { ...rectangle(), width: 4_097 } })] }).success).toBe(false);
    expect(boardDocumentV1Schema.safeParse({ ...valid, pages: [page(), page()] }).success).toBe(false);
    expect(boardDocumentV1Schema.safeParse({ ...valid, items: [item("note"), item("note", { id: "item-note" })] }).success).toBe(false);
    expect(boardDocumentV1Schema.safeParse({ ...valid, items: [item("drawing-region"), item("drawing-region", { id: "item-drawing-2" })] }).success).toBe(false);
  });

  it("accepts every structured item variant while linked pins retain only closed opaque references", () => {
    const allItems = ["note", "checklist", "task", "reminder", "recipe", "photo", "hue-scene", "spotify-shortcut", "drawing-region"].map((kind) => item(kind));
    const document = { version: 1, pages: [page()], items: allItems };

    expect(boardDocumentV1Schema.safeParse(document).success).toBe(true);
    expect(boardDocumentV1Schema.safeParse({ ...document, items: [item("task", { reference: { kind: "calendar", id: "event-1" } })] }).success).toBe(false);
    expect(boardDocumentV1Schema.safeParse({ ...document, items: [item("task", { reference: { kind: "task", id: "https://provider.example/task" } })] }).success).toBe(false);
    expect(boardDocumentV1Schema.safeParse({ ...document, items: [item("task", { title: "Copied provider title" })] }).success).toBe(false);
    expect(boardDocumentV1Schema.safeParse({ ...document, items: [item("recipe", { reference: { kind: "recipe", id: "weekday-soup", url: "https://example.com" } })] }).success).toBe(false);
  });

  it("allows scene data to refer only to Board-owned cached image identifiers", () => {
    const valid = { version: 1, sceneId: "scene-1", elements: [], appState: {}, imageFileIds: [mediaId], updatedAt: timestamp };

    expect(boardSceneDocumentV1Schema.safeParse(valid).success).toBe(true);
    expect(boardSceneDocumentV1Schema.safeParse({ ...valid, imageFileIds: ["C:/Pictures/private.jpg"] }).success).toBe(false);
  });

  it("admits bounded Excalidraw drawing data while rejecting provider payloads, paths, and URLs", () => {
    const valid = {
      version: 1,
      sceneId: "scene-1",
      elements: [{ id: "shape-1", type: "rectangle", x: 12, y: 24, width: 180, height: 96, angle: 0, strokeColor: "#1f2937", backgroundColor: "transparent", fillStyle: "solid", strokeWidth: 2, strokeStyle: "solid", roughness: 1, opacity: 100, groupIds: [], frameId: null, seed: 1, version: 1, versionNonce: 2, isDeleted: false, boundElements: [], updated: 1, locked: false }],
      appState: { viewBackgroundColor: "#ffffff", scrollX: 0, scrollY: 0, zoom: 1, theme: "light", gridSize: 0 },
      imageFileIds: [],
      updatedAt: timestamp
    };

    expect(boardSceneDocumentV1Schema.safeParse(valid).success).toBe(true);
    expect(boardSceneDocumentV1Schema.safeParse({ ...valid, elements: [{ ...valid.elements[0], providerPayload: { token: "secret" } }] }).success).toBe(false);
    expect(boardSceneDocumentV1Schema.safeParse({ ...valid, appState: { ...valid.appState, sourcePath: "C:/Pictures/private.excalidraw" } }).success).toBe(false);
    expect(boardSceneDocumentV1Schema.safeParse({ ...valid, appState: { ...valid.appState, link: "https://provider.example/scene" } }).success).toBe(false);
  });

  it("admits exactly the font families implemented by Excalidraw 0.18.1", () => {
    const element = {
      id: "text-1", type: "text", x: 12, y: 24, width: 180, height: 96, angle: 0,
      strokeColor: "#1f2937", backgroundColor: "transparent", fillStyle: "solid", strokeWidth: 2,
      strokeStyle: "solid", roughness: 1, opacity: 100, groupIds: [], frameId: null, seed: 1,
      version: 1, versionNonce: 2, isDeleted: false, boundElements: null, updated: 1, locked: false,
      text: "Supported font", originalText: "Supported font", fontSize: 24, textAlign: "left",
      verticalAlign: "top", containerId: null, autoResize: true, lineHeight: 1.25
    };
    const document = (fontFamily: number) => ({
      version: 1,
      sceneId: "scene-1",
      elements: [{ ...element, fontFamily }],
      appState: { currentItemFontFamily: fontFamily },
      imageFileIds: [],
      updatedAt: timestamp
    });

    for (const fontFamily of [1, 2, 3, 5, 6, 7, 8, 9]) {
      expect(boardSceneDocumentV1Schema.safeParse(document(fontFamily)).success, `font ${fontFamily}`).toBe(true);
    }
    expect(boardSceneDocumentV1Schema.safeParse({
      ...document(1),
      elements: [{ ...element, fontFamily: 4 }]
    }).success).toBe(false);
    expect(boardSceneDocumentV1Schema.safeParse({
      ...document(1),
      appState: { currentItemFontFamily: 4 }
    }).success).toBe(false);
  });
});
