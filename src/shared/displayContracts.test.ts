import { describe, expect, it } from "vitest";
import {
  displayMetricsSnapshotSchema,
  interactionCancellationSchema
} from "./displayContracts";

describe("display and interaction cancellation contracts", () => {
  const valid = {
    displayId: 7,
    scaleFactor: 1.25,
    workArea: { x: -1440, y: 0, width: 1440, height: 2520 },
    layoutVersion: 0
  };

  it("catches a permissive snapshot parser that accepts Electron display data or unknown keys", () => {
    expect(displayMetricsSnapshotSchema.parse(valid)).toEqual(valid);
    expect(() => displayMetricsSnapshotSchema.parse({ ...valid, bounds: valid.workArea })).toThrow();
    expect(() => displayMetricsSnapshotSchema.parse({ ...valid, id: 7 })).toThrow();
  });

  it("catches non-finite IDs, non-positive scales, fractional DIP geometry, and invalid layout generations", () => {
    for (const candidate of [
      { ...valid, displayId: Number.NaN },
      { ...valid, scaleFactor: 0 },
      { ...valid, scaleFactor: Number.POSITIVE_INFINITY },
      { ...valid, workArea: { ...valid.workArea, x: 0.5 } },
      { ...valid, workArea: { ...valid.workArea, width: 0 } },
      { ...valid, layoutVersion: -1 },
      { ...valid, layoutVersion: 1.5 }
    ]) {
      expect(() => displayMetricsSnapshotSchema.parse(candidate)).toThrow();
    }
  });

  it("catches cancellation payloads that expose open-ended strings or extra data", () => {
    for (const reason of ["lock", "suspend", "display-invalidated"] as const) {
      expect(interactionCancellationSchema.parse({ reason })).toEqual({ reason });
    }
    expect(() => interactionCancellationSchema.parse({ reason: "blur" })).toThrow();
    expect(() => interactionCancellationSchema.parse({ reason: "lock", clientX: 12 })).toThrow();
  });
});
