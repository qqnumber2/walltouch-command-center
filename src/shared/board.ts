import { z } from "zod";

const boardTimestampSchema = z.string().max(35).datetime({ offset: true });
const boardIdSchema = z.string().trim().min(1).max(120).regex(/^[A-Za-z0-9][A-Za-z0-9_-]*$/);
const boardLabelSchema = z.string().trim().min(1).max(160);
const boardTextSchema = z.string().trim().max(5_000);

export const boardCachedMediaIdSchema = z.string().regex(/^[a-f0-9]{64}$/);
export type BoardCachedMediaId = z.infer<typeof boardCachedMediaIdSchema>;

export const boardRectangleSchema = z.strictObject({
  x: z.number().finite().min(-100_000).max(100_000),
  y: z.number().finite().min(-100_000).max(100_000),
  width: z.number().finite().min(72).max(4_096),
  height: z.number().finite().min(72).max(4_096)
}).superRefine((rectangle, context) => {
  if (rectangle.x + rectangle.width > 100_000 || rectangle.y + rectangle.height > 100_000) {
    context.addIssue({ code: "custom", message: "Board rectangles must remain inside the bounded workspace." });
  }
});
export type BoardRectangle = z.infer<typeof boardRectangleSchema>;

export const boardPageSchema = z.strictObject({
  id: boardIdSchema,
  title: boardLabelSchema,
  createdAt: boardTimestampSchema,
  updatedAt: boardTimestampSchema
});
export type BoardPage = z.infer<typeof boardPageSchema>;

const boardItemBaseSchema = z.strictObject({
  id: boardIdSchema,
  pageId: boardIdSchema,
  rect: boardRectangleSchema,
  zIndex: z.number().int().min(0).max(10_000),
  createdAt: boardTimestampSchema,
  updatedAt: boardTimestampSchema
});

const checklistEntrySchema = z.strictObject({
  id: boardIdSchema,
  text: boardLabelSchema,
  completed: z.boolean()
});

const boardReferenceSchema = z.strictObject({
  kind: z.enum(["task", "reminder", "recipe", "hue-scene", "spotify-shortcut"]),
  id: boardIdSchema
});
export type BoardReference = z.infer<typeof boardReferenceSchema>;

const noteItemSchema = boardItemBaseSchema.extend({ kind: z.literal("note"), title: boardLabelSchema, body: boardTextSchema });
const checklistItemSchema = boardItemBaseSchema.extend({
  kind: z.literal("checklist"),
  title: boardLabelSchema,
  entries: z.array(checklistEntrySchema).max(512).superRefine((entries, context) => {
    const ids = new Set<string>();
    entries.forEach((entry, index) => {
      if (ids.has(entry.id)) context.addIssue({ code: "custom", path: [index, "id"], message: "Checklist entry IDs must be unique." });
      ids.add(entry.id);
    });
  })
});
const taskItemSchema = boardItemBaseSchema.extend({ kind: z.literal("task"), reference: boardReferenceSchema.extend({ kind: z.literal("task") }) });
const reminderItemSchema = boardItemBaseSchema.extend({ kind: z.literal("reminder"), reference: boardReferenceSchema.extend({ kind: z.literal("reminder") }) });
const recipeItemSchema = boardItemBaseSchema.extend({ kind: z.literal("recipe"), reference: boardReferenceSchema.extend({ kind: z.literal("recipe") }) });
const photoItemSchema = boardItemBaseSchema.extend({ kind: z.literal("photo"), mediaId: boardCachedMediaIdSchema });
const hueSceneItemSchema = boardItemBaseSchema.extend({ kind: z.literal("hue-scene"), reference: boardReferenceSchema.extend({ kind: z.literal("hue-scene") }) });
const spotifyShortcutItemSchema = boardItemBaseSchema.extend({ kind: z.literal("spotify-shortcut"), reference: boardReferenceSchema.extend({ kind: z.literal("spotify-shortcut") }) });
const drawingRegionItemSchema = boardItemBaseSchema.extend({ kind: z.literal("drawing-region"), sceneId: boardIdSchema });

export const boardItemSchema = z.discriminatedUnion("kind", [
  noteItemSchema,
  checklistItemSchema,
  taskItemSchema,
  reminderItemSchema,
  recipeItemSchema,
  photoItemSchema,
  hueSceneItemSchema,
  spotifyShortcutItemSchema,
  drawingRegionItemSchema
]);
export type BoardItem = z.infer<typeof boardItemSchema>;

export const boardDocumentV1Schema = z.strictObject({
  version: z.literal(1),
  pages: z.array(boardPageSchema).min(1).max(32),
  items: z.array(boardItemSchema).max(512)
}).superRefine((document, context) => {
  const pageIds = new Set<string>();
  document.pages.forEach((page, index) => {
    if (pageIds.has(page.id)) context.addIssue({ code: "custom", path: ["pages", index, "id"], message: "Board page IDs must be unique." });
    pageIds.add(page.id);
  });

  const itemIds = new Set<string>();
  const sceneIds = new Set<string>();
  document.items.forEach((item, index) => {
    if (itemIds.has(item.id)) context.addIssue({ code: "custom", path: ["items", index, "id"], message: "Board item IDs must be unique." });
    itemIds.add(item.id);
    if (!pageIds.has(item.pageId)) context.addIssue({ code: "custom", path: ["items", index, "pageId"], message: "Board items must belong to a Board page." });
    if (item.kind === "drawing-region") {
      if (sceneIds.has(item.sceneId)) context.addIssue({ code: "custom", path: ["items", index, "sceneId"], message: "Board scene IDs must be unique." });
      sceneIds.add(item.sceneId);
    }
  });
});
export type BoardDocumentV1 = z.infer<typeof boardDocumentV1Schema>;

const sceneCoordinateSchema = z.number().finite().min(-100_000).max(100_000);
// Excalidraw uses Nano IDs, whose first character may also be '_' or '-'.
// These are element references, not Board page/scene IDs used in file paths.
const sceneElementIdSchema = z.string().min(1).max(120).regex(/^[A-Za-z0-9_-]+$/);
const sceneDimensionSchema = z.number().finite().min(0).max(100_000);
const sceneColorSchema = z.union([z.literal("transparent"), z.string().regex(/^#[0-9a-fA-F]{6}$/)]);
// Drawing text is user-authored content, not a resource to fetch or a path to open.
// Preserve whitespace too: trimming it changes Excalidraw text layout on reload.
const sceneTextSchema = z.string().max(10_000);
const sceneBindingSchema = z.strictObject({
  elementId: sceneElementIdSchema,
  focus: z.number().finite().min(-1).max(1),
  gap: z.number().finite().min(-100_000).max(100_000),
  fixedPoint: z.tuple([z.number().finite().min(0).max(1), z.number().finite().min(0).max(1)]).nullable().optional()
});
const sceneArrowheadSchema = z.enum([
  "arrow", "bar", "dot", "circle", "circle_outline", "triangle", "triangle_outline",
  "diamond", "diamond_outline", "crowfoot_one", "crowfoot_many", "crowfoot_one_or_many"
]);
export const boardSceneFontFamilySchema = z.union([
  z.literal(1), z.literal(2), z.literal(3), z.literal(5),
  z.literal(6), z.literal(7), z.literal(8), z.literal(9)
]);
export type BoardSceneFontFamily = z.infer<typeof boardSceneFontFamilySchema>;
const sceneFixedSegmentSchema = z.strictObject({
  start: z.tuple([sceneCoordinateSchema, sceneCoordinateSchema]),
  end: z.tuple([sceneCoordinateSchema, sceneCoordinateSchema]),
  index: z.number().int().nonnegative().max(10_000)
});
const sceneElementSchema = z.strictObject({
  id: sceneElementIdSchema,
  type: z.enum(["rectangle", "diamond", "ellipse", "line", "arrow", "freedraw", "text", "image", "frame"]),
  x: sceneCoordinateSchema,
  y: sceneCoordinateSchema,
  width: sceneDimensionSchema,
  height: sceneDimensionSchema,
  angle: z.number().finite().min(-Math.PI * 2).max(Math.PI * 2),
  strokeColor: sceneColorSchema,
  backgroundColor: sceneColorSchema,
  fillStyle: z.enum(["hachure", "cross-hatch", "solid", "zigzag"]),
  strokeWidth: z.number().int().min(1).max(10),
  strokeStyle: z.enum(["solid", "dashed", "dotted"]),
  roughness: z.number().finite().min(0).max(3),
  opacity: z.number().int().min(0).max(100),
  groupIds: z.array(sceneElementIdSchema).max(128),
  frameId: sceneElementIdSchema.nullable(),
  seed: z.number().int().safe(),
  version: z.number().int().nonnegative().max(1_000_000),
  versionNonce: z.number().int().safe(),
  isDeleted: z.boolean(),
  boundElements: z.array(z.strictObject({ id: sceneElementIdSchema, type: z.enum(["arrow", "text"]) })).max(128).nullable(),
  updated: z.number().int().nonnegative().safe(),
  locked: z.boolean(),
  index: z.string().max(128).regex(/^[A-Za-z0-9]+$/).nullable().optional(),
  link: z.null().optional(),
  roundness: z.strictObject({ type: z.union([z.literal(1), z.literal(2), z.literal(3)]), value: z.number().finite().min(0).max(100_000).optional() }).nullable().optional(),
  points: z.array(z.tuple([sceneCoordinateSchema, sceneCoordinateSchema])).max(10_000).optional(),
  pressures: z.array(z.number().finite().min(0).max(1)).max(10_000).optional(),
  simulatePressure: z.boolean().optional(),
  lastCommittedPoint: z.tuple([sceneCoordinateSchema, sceneCoordinateSchema]).nullable().optional(),
  startBinding: sceneBindingSchema.nullable().optional(),
  endBinding: sceneBindingSchema.nullable().optional(),
  startArrowhead: sceneArrowheadSchema.nullable().optional(),
  endArrowhead: sceneArrowheadSchema.nullable().optional(),
  elbowed: z.boolean().optional(),
  fixedSegments: z.array(sceneFixedSegmentSchema).max(10_000).nullable().optional(),
  startIsSpecial: z.boolean().nullable().optional(),
  endIsSpecial: z.boolean().nullable().optional(),
  name: sceneTextSchema.nullable().optional(),
  text: sceneTextSchema.optional(),
  originalText: sceneTextSchema.optional(),
  fontSize: z.number().finite().min(8).max(240).optional(),
  fontFamily: boardSceneFontFamilySchema.optional(),
  textAlign: z.enum(["left", "center", "right"]).optional(),
  verticalAlign: z.enum(["top", "middle", "bottom"]).optional(),
  containerId: sceneElementIdSchema.nullable().optional(),
  autoResize: z.boolean().optional(),
  lineHeight: z.number().finite().min(0.5).max(4).optional(),
  fileId: boardCachedMediaIdSchema.optional(),
  status: z.enum(["pending", "saved", "error"]).optional(),
  scale: z.tuple([z.union([z.literal(-1), z.literal(1)]), z.union([z.literal(-1), z.literal(1)])]).optional(),
  crop: z.strictObject({
    x: z.number().finite().min(0).max(100_000),
    y: z.number().finite().min(0).max(100_000),
    width: sceneDimensionSchema,
    height: sceneDimensionSchema,
    naturalWidth: sceneDimensionSchema,
    naturalHeight: sceneDimensionSchema
  }).nullable().optional()
}).superRefine((element, context) => {
  if (element.x + element.width > 100_000 || element.y + element.height > 100_000) {
    context.addIssue({ code: "custom", message: "Scene elements must remain inside the bounded workspace." });
  }
  if (element.type === "image" && !element.fileId) context.addIssue({ code: "custom", path: ["fileId"], message: "Image elements require a Board media ID." });
  if (element.type !== "image" && element.fileId) context.addIssue({ code: "custom", path: ["fileId"], message: "Only image elements may reference Board media." });
  if (element.type === "freedraw" && (!element.pressures || element.simulatePressure === undefined)) {
    context.addIssue({ code: "custom", message: "Freehand elements require bounded pressure data." });
  }
});
export type BoardSceneElement = z.infer<typeof sceneElementSchema>;

const sceneAppStateSchema = z.strictObject({
  viewBackgroundColor: sceneColorSchema.optional(),
  scrollX: sceneCoordinateSchema.optional(),
  scrollY: sceneCoordinateSchema.optional(),
  zoom: z.number().finite().min(0.1).max(30).optional(),
  theme: z.enum(["light", "dark"]).optional(),
  gridSize: z.number().finite().min(0).max(256).optional(),
  selectedElementIds: z.record(sceneElementIdSchema, z.boolean()).optional(),
  editingTextElementId: sceneElementIdSchema.nullable().optional(),
  currentItemStrokeColor: sceneColorSchema.optional(),
  currentItemBackgroundColor: sceneColorSchema.optional(),
  currentItemFillStyle: z.enum(["hachure", "cross-hatch", "solid", "zigzag"]).optional(),
  currentItemStrokeWidth: z.number().int().min(1).max(10).optional(),
  currentItemStrokeStyle: z.enum(["solid", "dashed", "dotted"]).optional(),
  currentItemRoughness: z.number().finite().min(0).max(3).optional(),
  currentItemOpacity: z.number().int().min(0).max(100).optional(),
  currentItemFontFamily: boardSceneFontFamilySchema.optional(),
  currentItemFontSize: z.number().finite().min(8).max(240).optional(),
  currentItemTextAlign: z.enum(["left", "center", "right"]).optional(),
  currentItemStartArrowhead: sceneArrowheadSchema.nullable().optional(),
  currentItemEndArrowhead: sceneArrowheadSchema.nullable().optional(),
  activeTool: z.strictObject({ type: z.enum(["selection", "rectangle", "diamond", "ellipse", "line", "arrow", "freedraw", "text", "image", "frame", "hand"]), locked: z.boolean().optional(), lastActiveTool: z.enum(["selection", "rectangle", "diamond", "ellipse", "line", "arrow", "freedraw", "text", "image", "frame", "hand"]).optional() }).optional()
});
export type BoardSceneAppState = z.infer<typeof sceneAppStateSchema>;

export const boardSceneDocumentV1Schema = z.strictObject({
  version: z.literal(1),
  sceneId: boardIdSchema,
  elements: z.array(sceneElementSchema).max(20_000),
  appState: sceneAppStateSchema,
  imageFileIds: z.array(boardCachedMediaIdSchema).max(1_024),
  updatedAt: boardTimestampSchema
}).superRefine((scene, context) => {
  const identifiers = new Set<string>();
  scene.imageFileIds.forEach((id, index) => {
    if (identifiers.has(id)) context.addIssue({ code: "custom", path: ["imageFileIds", index], message: "Board image file IDs must be unique." });
    identifiers.add(id);
  });
  scene.elements.forEach((element, index) => {
    if (element.fileId && !identifiers.has(element.fileId)) {
      context.addIssue({ code: "custom", path: ["elements", index, "fileId"], message: "Scene image elements may reference only listed Board media." });
    }
  });
});
export type BoardSceneDocumentV1 = z.infer<typeof boardSceneDocumentV1Schema>;

export function createEmptyBoardSceneDocument(sceneId: string, now = new Date()): BoardSceneDocumentV1 {
  return boardSceneDocumentV1Schema.parse({
    version: 1,
    sceneId,
    elements: [],
    appState: {},
    imageFileIds: [],
    updatedAt: now.toISOString()
  });
}

export const boardRecoverySchema = z.enum(["none", "backup", "read-only", "error"]);
export type BoardRecovery = z.infer<typeof boardRecoverySchema>;

export const boardResolvedItemSummarySchema = z.strictObject({
  itemId: boardIdSchema,
  kind: z.enum(["task", "reminder", "recipe", "photo", "hue-scene", "spotify-shortcut"]),
  status: z.enum(["available", "unavailable"]),
  title: boardLabelSchema,
  detail: z.string().trim().max(320),
  completed: z.boolean().optional(),
  assetUrl: z.string().regex(/^walltouch-media:\/\/board\/[a-f0-9]{64}$/).optional()
});
export type BoardResolvedItemSummary = z.infer<typeof boardResolvedItemSummarySchema>;

export const boardSnapshotSchema = z.strictObject({
  document: boardDocumentV1Schema,
  dirty: z.boolean(),
  recovery: boardRecoverySchema,
  resolvedItems: z.array(boardResolvedItemSummarySchema).max(512).optional()
});
export type BoardSnapshot = z.infer<typeof boardSnapshotSchema>;

const pageCreateRequestSchema = z.strictObject({ kind: z.literal("page.create"), page: boardPageSchema });
const pageRenameRequestSchema = z.strictObject({ kind: z.literal("page.rename"), pageId: boardIdSchema, title: boardLabelSchema, updatedAt: boardTimestampSchema });
const pageDeleteRequestSchema = z.strictObject({ kind: z.literal("page.delete"), pageId: boardIdSchema });
const itemCreateRequestSchema = z.strictObject({ kind: z.literal("item.create"), item: boardItemSchema });
const itemUpdateRequestSchema = z.strictObject({ kind: z.literal("item.update"), item: boardItemSchema });
const itemDeleteRequestSchema = z.strictObject({ kind: z.literal("item.delete"), itemId: boardIdSchema });
const itemCompleteRequestSchema = z.strictObject({ kind: z.literal("item.complete"), itemId: boardIdSchema, completed: z.boolean() });

export const boardMutationRequestSchema = z.discriminatedUnion("kind", [
  pageCreateRequestSchema,
  pageRenameRequestSchema,
  pageDeleteRequestSchema,
  itemCreateRequestSchema,
  itemUpdateRequestSchema,
  itemDeleteRequestSchema,
  itemCompleteRequestSchema
]);
export type BoardMutationRequest = z.infer<typeof boardMutationRequestSchema>;

const boardPhotoPinItemSchema = boardItemBaseSchema.extend({ kind: z.literal("photo") });
export const boardPhotoPinRequestSchema = z.strictObject({
  kind: z.literal("photo.pin"),
  photoId: boardIdSchema,
  item: boardPhotoPinItemSchema
});
export const boardServiceMutationRequestSchema = z.union([boardMutationRequestSchema, boardPhotoPinRequestSchema]);
export type BoardServiceMutationRequest = z.infer<typeof boardServiceMutationRequestSchema>;

export const boardMutationResultSchema = z.union([
  z.strictObject({ status: z.literal("committed"), snapshot: boardSnapshotSchema }),
  z.strictObject({ status: z.literal("rejected"), reason: z.enum(["invalid-request", "not-found", "read-only", "write-failed"]), snapshot: boardSnapshotSchema })
]);
export type BoardMutationResult = z.infer<typeof boardMutationResultSchema>;

export const boardSceneLoadRequestSchema = z.strictObject({ sceneId: boardIdSchema });
export type BoardSceneLoadRequest = z.infer<typeof boardSceneLoadRequestSchema>;
export const boardSceneLoadResultSchema = z.union([
  z.strictObject({ status: z.literal("loaded"), scene: boardSceneDocumentV1Schema }),
  z.strictObject({ status: z.literal("rejected"), reason: z.enum(["not-found", "corrupt"]), sceneId: boardIdSchema })
]);
export type BoardSceneLoadResult = z.infer<typeof boardSceneLoadResultSchema>;

export const boardSceneSaveRequestSchema = z.strictObject({ scene: boardSceneDocumentV1Schema });
export type BoardSceneSaveRequest = z.infer<typeof boardSceneSaveRequestSchema>;
export const boardSceneSaveResultSchema = z.union([
  z.strictObject({ status: z.literal("saved"), snapshot: boardSnapshotSchema }),
  z.strictObject({ status: z.literal("rejected"), reason: z.enum(["invalid-request", "not-found", "read-only", "write-failed"]), snapshot: boardSnapshotSchema })
]);
export type BoardSceneSaveResult = z.infer<typeof boardSceneSaveResultSchema>;

export const boardFlushResultSchema = z.union([
  z.strictObject({ status: z.literal("flushed"), snapshot: boardSnapshotSchema }),
  z.strictObject({ status: z.literal("rejected"), reason: z.enum(["read-only", "write-failed"]), snapshot: boardSnapshotSchema })
]);
export type BoardFlushResult = z.infer<typeof boardFlushResultSchema>;

export const boardExportResultSchema = z.union([
  z.strictObject({ status: z.literal("canceled") }),
  z.strictObject({ status: z.literal("saved"), format: z.enum(["bundle", "png", "svg"]), filename: z.string().trim().min(1).max(255) }),
  z.strictObject({ status: z.literal("rejected"), reason: z.enum(["write-failed", "invalid-request", "content-unavailable"]) })
]);
export type BoardExportResult = z.infer<typeof boardExportResultSchema>;

export const boardExportBundleRequestSchema = z.strictObject({ document: boardDocumentV1Schema.optional() });
export type BoardExportBundleRequest = z.infer<typeof boardExportBundleRequestSchema>;

export const MAX_BOARD_IMAGE_BYTES = 20 * 1024 * 1024;
export const boardNoPayloadRequestSchema = z.strictObject({});
export const boardExportImageRequestSchema = z.strictObject({
  format: z.enum(["png", "svg"]),
  bytes: z.custom<Uint8Array>(
    (value) => ArrayBuffer.isView(value) && Object.prototype.toString.call(value) === "[object Uint8Array]"
  ).transform((bytes) => Uint8Array.from(bytes)).refine((bytes) => bytes.byteLength > 0 && bytes.byteLength <= MAX_BOARD_IMAGE_BYTES)
});
export type BoardExportImageRequest = z.infer<typeof boardExportImageRequestSchema>;

export function createDefaultBoardDocument(now: Date): BoardDocumentV1 {
  const timestamp = now.toISOString();
  return boardDocumentV1Schema.parse({
    version: 1,
    pages: [{ id: "page-default", title: "Board", createdAt: timestamp, updatedAt: timestamp }],
    items: []
  });
}
