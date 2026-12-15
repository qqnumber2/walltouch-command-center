import { describe, expect, it } from "vitest";
import {
  inputWorkloadAcknowledgeRequestSchema,
  inputWorkloadArmedRequestSchema,
  inputWorkloadElectronMarksSchema,
  inputWorkloadInvalidationSchema,
  inputWorkloadRegisterRequestSchema,
  inputWorkloadRegisterResultSchema,
  inputWorkloadStateSchema
} from "./inputWorkloadContracts";

const registration = {
  cssRect: { x: 24.5, y: 40, width: 720, height: 960 },
  viewportCssSize: { width: 1440, height: 2560 },
  displayId: 7,
  scaleFactor: 1.25,
  devicePixelRatio: 1.25,
  layoutVersion: 4
};

describe("input workload contracts", () => {
  it("accepts only strict finite registration geometry and authority", () => {
    expect(inputWorkloadRegisterRequestSchema.parse(registration)).toEqual(registration);
    for (const candidate of [
      { ...registration, cssRect: { ...registration.cssRect, width: 0 } },
      { ...registration, cssRect: { ...registration.cssRect, x: -1 } },
      { ...registration, viewportCssSize: { width: Number.POSITIVE_INFINITY, height: 2560 } },
      { ...registration, displayId: 7.5 },
      { ...registration, scaleFactor: 1.2 },
      { ...registration, devicePixelRatio: 0 },
      { ...registration, layoutVersion: -1 },
      { ...registration, clientX: 12 }
    ]) expect(() => inputWorkloadRegisterRequestSchema.parse(candidate)).toThrow();
  });

  it("keeps lease results and acknowledgements coordinate-free and bounded", () => {
    const result = { leaseId: "123e4567-e89b-42d3-a456-426614174000", expiresAtMs: 12345 };
    expect(inputWorkloadRegisterResultSchema.parse(result)).toEqual(result);
    expect(() => inputWorkloadRegisterResultSchema.parse({ ...result, left: 10 })).toThrow();

    const acknowledgement = {
      leaseId: result.leaseId,
      sequenceId: 1,
      rendererEventTimestampMs: 251.5,
      visualStateVersion: 1
    };
    expect(inputWorkloadAcknowledgeRequestSchema.parse(acknowledgement)).toEqual(acknowledgement);
    expect(() => inputWorkloadAcknowledgeRequestSchema.parse({ ...acknowledgement, sequenceId: 0 })).toThrow();
    expect(() => inputWorkloadAcknowledgeRequestSchema.parse({ ...acknowledgement, screenX: 100 })).toThrow();
  });

  it("defines strict one-use armed messages and canonical QPC marks without lease authority or geometry", () => {
    const leaseId = "123e4567-e89b-42d3-a456-426614174000";
    expect(inputWorkloadArmedRequestSchema.parse({ leaseId, sequenceId: 1 })).toEqual({ leaseId, sequenceId: 1 });
    expect(() => inputWorkloadArmedRequestSchema.parse({ leaseId, sequenceId: 1, action: "tap" })).toThrow();
    const marks = {
      schemaVersion: 2,
      qualificationPid: 4242,
      clock: { domain: "qpc", frequencyHz: 10_000_000, traceSessionId: "01234567-89ab-4cde-8fab-0123456789ab" },
      correlation: { maxPointerToAcknowledgementMs: 40, maxAcknowledgementToPresentMs: 40 },
      acknowledgements: [{ sequenceId: 1, acknowledgementIdSha256: "a".repeat(64), acknowledgedQpcTicks: 12_345_678, visualStateVersion: 1 }]
    } as const;
    expect(inputWorkloadElectronMarksSchema.parse(marks)).toEqual(marks);
    for (const forbidden of [
      { ...marks, runNonce: leaseId },
      { ...marks, leaseId },
      { ...marks, acknowledgements: [{ ...marks.acknowledgements[0], clientX: 4 }] },
      { ...marks, clock: { ...marks.clock, domain: "performance-now" } },
      { ...marks, acknowledgements: [{ ...marks.acknowledgements[0], acknowledgementIdSha256: "not-a-hash" }] }
    ]) expect(() => inputWorkloadElectronMarksSchema.parse(forbidden)).toThrow();
  });

  it("uses a closed workload-state and invalidation vocabulary", () => {
    const leaseId = "123e4567-e89b-42d3-a456-426614174000";
    expect(inputWorkloadStateSchema.parse({ status: "ready", leaseId, expiresAtMs: 1000 })).toEqual({ status: "ready", leaseId, expiresAtMs: 1000 });
    expect(inputWorkloadStateSchema.parse({ status: "action", leaseId, sequenceId: 2, action: "swipe-left" })).toEqual({ status: "action", leaseId, sequenceId: 2, action: "swipe-left" });
    expect(inputWorkloadInvalidationSchema.parse({ status: "invalidated", reason: "renderer-teardown" })).toEqual({ status: "invalidated", reason: "renderer-teardown" });
    expect(() => inputWorkloadStateSchema.parse({ status: "action", leaseId, sequenceId: 2, action: "double-click" })).toThrow();
    expect(() => inputWorkloadInvalidationSchema.parse({ status: "invalidated", reason: "anything", x: 1 })).toThrow();
  });
});
