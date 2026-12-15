import { z } from "zod";

const finiteNonnegativeNumberSchema = z.number().finite().nonnegative();
const positiveSafeIntegerSchema = z.number().int().positive().safe();
const nonnegativeSafeIntegerSchema = z.number().int().nonnegative().safe();

export const inputWorkloadCssRectSchema = z.strictObject({
  x: finiteNonnegativeNumberSchema,
  y: finiteNonnegativeNumberSchema,
  width: z.number().finite().positive(),
  height: z.number().finite().positive()
});
export type InputWorkloadCssRect = z.infer<typeof inputWorkloadCssRectSchema>;

export const inputWorkloadViewportCssSizeSchema = z.strictObject({
  width: z.number().finite().positive(),
  height: z.number().finite().positive()
});
export type InputWorkloadViewportCssSize = z.infer<typeof inputWorkloadViewportCssSizeSchema>;

export const inputWorkloadScaleFactorSchema = z.union([z.literal(1), z.literal(1.25), z.literal(1.5)]);
export const inputWorkloadLeaseIdSchema = z.uuid();
export const inputWorkloadSequenceIdSchema = positiveSafeIntegerSchema;
export const inputWorkloadRendererEventTimestampSchema = finiteNonnegativeNumberSchema;
export const inputWorkloadVisualStateVersionSchema = positiveSafeIntegerSchema;

export const inputWorkloadRegisterRequestSchema = z.strictObject({
  cssRect: inputWorkloadCssRectSchema,
  viewportCssSize: inputWorkloadViewportCssSizeSchema,
  displayId: z.number().int().safe(),
  scaleFactor: inputWorkloadScaleFactorSchema,
  devicePixelRatio: z.number().finite().positive(),
  layoutVersion: nonnegativeSafeIntegerSchema
});
export type InputWorkloadRegisterRequest = z.infer<typeof inputWorkloadRegisterRequestSchema>;

export const inputWorkloadRegisterResultSchema = z.strictObject({
  leaseId: inputWorkloadLeaseIdSchema,
  expiresAtMs: finiteNonnegativeNumberSchema
});
export type InputWorkloadRegisterResult = z.infer<typeof inputWorkloadRegisterResultSchema>;

export const inputWorkloadAcknowledgeRequestSchema = z.strictObject({
  leaseId: inputWorkloadLeaseIdSchema,
  sequenceId: inputWorkloadSequenceIdSchema,
  rendererEventTimestampMs: inputWorkloadRendererEventTimestampSchema,
  visualStateVersion: inputWorkloadVisualStateVersionSchema
});
export type InputWorkloadAcknowledgeRequest = z.infer<typeof inputWorkloadAcknowledgeRequestSchema>;

export const inputWorkloadAcknowledgeResultSchema = z.strictObject({});

export const inputWorkloadArmedRequestSchema = z.strictObject({
  leaseId: inputWorkloadLeaseIdSchema,
  sequenceId: inputWorkloadSequenceIdSchema
});
export type InputWorkloadArmedRequest = z.infer<typeof inputWorkloadArmedRequestSchema>;

const inputWorkloadElectronAcknowledgementSchema = z.strictObject({
  sequenceId: inputWorkloadSequenceIdSchema,
  acknowledgementIdSha256: z.string().regex(/^[a-f0-9]{64}$/),
  acknowledgedQpcTicks: positiveSafeIntegerSchema,
  visualStateVersion: inputWorkloadVisualStateVersionSchema
});

export const inputWorkloadElectronMarksSchema = z.strictObject({
  schemaVersion: z.literal(2),
  qualificationPid: positiveSafeIntegerSchema,
  clock: z.strictObject({
    domain: z.literal("qpc"),
    frequencyHz: positiveSafeIntegerSchema,
    traceSessionId: z.uuid()
  }),
  correlation: z.strictObject({
    maxPointerToAcknowledgementMs: positiveSafeIntegerSchema,
    maxAcknowledgementToPresentMs: positiveSafeIntegerSchema
  }),
  acknowledgements: z.array(inputWorkloadElectronAcknowledgementSchema).min(1).max(1024)
}).superRefine((marks, context) => {
  let previousSequenceId = 0;
  let previousQpcTicks = 0;
  let previousVisualStateVersion = 0;
  for (const acknowledgement of marks.acknowledgements) {
    if (acknowledgement.sequenceId <= previousSequenceId
      || acknowledgement.acknowledgedQpcTicks <= previousQpcTicks
      || acknowledgement.visualStateVersion <= previousVisualStateVersion) {
      context.addIssue({ code: "custom", message: "Electron acknowledgement marks must be strictly monotonic" });
      return;
    }
    previousSequenceId = acknowledgement.sequenceId;
    previousQpcTicks = acknowledgement.acknowledgedQpcTicks;
    previousVisualStateVersion = acknowledgement.visualStateVersion;
  }
});
export type InputWorkloadElectronMarks = z.infer<typeof inputWorkloadElectronMarksSchema>;

export const inputWorkloadActionSchema = z.enum(["tap", "swipe-left", "swipe-right"]);
export type InputWorkloadAction = z.infer<typeof inputWorkloadActionSchema>;

export const inputWorkloadInvalidationReasonSchema = z.enum([
  "completed",
  "replaced",
  "unsubscribe",
  "layout-change",
  "display-change",
  "dpi-change",
  "viewport-change",
  "navigation",
  "blur",
  "visibility-loss",
  "lock",
  "suspend",
  "renderer-teardown",
  "pipe-disconnect",
  "snapshot-mismatch",
  "protocol-error",
  "expired"
]);
export type InputWorkloadInvalidationReason = z.infer<typeof inputWorkloadInvalidationReasonSchema>;

export const inputWorkloadReadyStateSchema = z.strictObject({
  status: z.literal("ready"),
  leaseId: inputWorkloadLeaseIdSchema,
  expiresAtMs: finiteNonnegativeNumberSchema
});
export const inputWorkloadActionStateSchema = z.strictObject({
  status: z.literal("action"),
  leaseId: inputWorkloadLeaseIdSchema,
  sequenceId: inputWorkloadSequenceIdSchema,
  action: inputWorkloadActionSchema
});
export type InputWorkloadActionState = z.infer<typeof inputWorkloadActionStateSchema>;
export const inputWorkloadInvalidationSchema = z.strictObject({
  status: z.literal("invalidated"),
  reason: inputWorkloadInvalidationReasonSchema
});
export const inputWorkloadStateSchema = z.discriminatedUnion("status", [
  inputWorkloadReadyStateSchema,
  inputWorkloadActionStateSchema,
  inputWorkloadInvalidationSchema
]);
export type InputWorkloadState = z.infer<typeof inputWorkloadStateSchema>;

export interface QualificationInputApi {
  registerTarget(request: InputWorkloadRegisterRequest): Promise<InputWorkloadRegisterResult>;
  acknowledge(request: InputWorkloadAcknowledgeRequest): Promise<void>;
  onWorkloadState(callback: (state: InputWorkloadState) => void): () => void;
}
