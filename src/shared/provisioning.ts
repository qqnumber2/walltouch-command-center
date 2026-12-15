import { z } from "zod";
import {
  createPendingOfficialApplicationStateMap,
  officialApplicationStateMapSchema
} from "./applications";

export const provisioningStepIds = [
  "preflight",
  "machine",
  "display",
  "defaults",
  "applications",
  "weather",
  "localFeatures",
  "startup"
] as const;

export type ProvisioningStepId = (typeof provisioningStepIds)[number];
export const provisioningStepIdSchema = z.enum(provisioningStepIds);

/** Active setup providers. Calendar and Tasks are native Google-connected routes, not browser-confirmed providers. */
export const providerOnboardingIds = ["photos", "robinhood", "chatgpt"] as const;
export type ProviderOnboardingId = (typeof providerOnboardingIds)[number];
export const providerOnboardingIdSchema = z.enum(providerOnboardingIds);

export const provisioningStatusSchema = z.enum([
  "pending",
  "running",
  "needsUser",
  "passed",
  "failed",
  "skippedNotApplicable"
]);
export type ProvisioningStatus = z.infer<typeof provisioningStatusSchema>;

export const provisioningStepInputSchema = z.strictObject({
  weatherQuery: z.string().trim().min(2).max(160).optional(),
  weatherSelectionId: z.number().int().positive().optional(),
  developmentDisplayOverride: z.boolean().optional(),
  repair: z.boolean().optional()
});
export type ProvisioningStepInput = z.infer<typeof provisioningStepInputSchema>;

export const provisioningCodeValues = [
  "preflight-ok",
  "preflight-failed",
  "machine-ok",
  "machine-failed",
  "machine-needs-repair",
  "display-ok",
  "display-mismatch",
  "display-development-override",
  "defaults-ok",
  "defaults-failed",
  "weather-ok",
  "weather-failed",
  "localFeatures-ok",
  "local-features-failed",
  "startup-ok",
  "missing-display",
  "display-unavailable",
  "weather-selection-required",
  "startup-failed",
  "provisioning-interrupted",
  "not-applicable",
  "unknown"
] as const;
export const provisioningCodeSchema = z.enum(provisioningCodeValues);

export const machineRecommendationCodes = [
  "never-sleep-on-ac",
  "standard-user",
  "real-time-protection",
  "firewall",
  "secure-boot",
  "device-encryption",
  "windows-hello"
] as const;
export const machineRecommendationCodeSchema = z.enum(machineRecommendationCodes);
export type MachineRecommendationCode = z.infer<typeof machineRecommendationCodeSchema>;

const provisioningEvidenceSchema = z.strictObject({
  code: provisioningCodeSchema
});

const timestampSchema = z.string().max(35).datetime({ offset: true });

const provisioningStepSchema = z.strictObject({
  status: provisioningStatusSchema,
  attempts: z.number().int().nonnegative(),
  updatedAt: timestampSchema,
  evidence: provisioningEvidenceSchema.optional(),
  errorCode: provisioningCodeSchema.optional(),
  recommendations: z.array(machineRecommendationCodeSchema).max(machineRecommendationCodes.length).optional()
});

const provisioningStepsSchema = z.strictObject(
  Object.fromEntries(provisioningStepIds.map((id) => [id, provisioningStepSchema])) as Record<
    ProvisioningStepId,
    typeof provisioningStepSchema
  >
);

const legacyProvisioningStepIds = [
  "preflight",
  "machine",
  "display",
  "defaults",
  "weather",
  "localFeatures",
  "startup"
] as const;

const legacyProvisioningStepsSchema = z.strictObject(
  Object.fromEntries(legacyProvisioningStepIds.map((id) => [id, provisioningStepSchema])) as Record<
    (typeof legacyProvisioningStepIds)[number],
    typeof provisioningStepSchema
  >
);

const providerStateSchema = z.strictObject({
  launchVerified: z.boolean(),
  ownerConfirmedSignedIn: z.boolean(),
  updatedAt: timestampSchema
});

const provisioningProvidersSchema = z.strictObject(
  Object.fromEntries(providerOnboardingIds.map((id) => [id, providerStateSchema])) as Record<
    ProviderOnboardingId,
    typeof providerStateSchema
  >
);
const legacyProvisioningProvidersSchema = z.strictObject({
  // V1 records without these keys predate browser confirmations; V1/V2 values are read solely to discard them.
  calendar: providerStateSchema.optional(),
  tasks: providerStateSchema.optional(),
  photos: providerStateSchema,
  robinhood: providerStateSchema,
  chatgpt: providerStateSchema
});

const provisioningStateVersionTwoSchema = z.strictObject({
  version: z.literal(2),
  appVersion: z.string().trim().min(1).max(40),
  createdAt: timestampSchema,
  steps: provisioningStepsSchema,
  providers: legacyProvisioningProvidersSchema,
  applications: officialApplicationStateMapSchema
});

export const provisioningStateVersionThreeSchema = z.strictObject({
  version: z.literal(3),
  appVersion: z.string().trim().min(1).max(40),
  createdAt: timestampSchema,
  steps: provisioningStepsSchema,
  providers: provisioningProvidersSchema,
  applications: officialApplicationStateMapSchema
});

const provisioningStateVersionOneSchema = z.strictObject({
  version: z.literal(1),
  appVersion: z.string().trim().min(1).max(40),
  createdAt: timestampSchema,
  steps: legacyProvisioningStepsSchema,
  providers: legacyProvisioningProvidersSchema
});

export const provisioningStateSchema = z
  .union([provisioningStateVersionThreeSchema, provisioningStateVersionTwoSchema, provisioningStateVersionOneSchema])
  .transform((state): ProvisioningState => {
    if (state.version === 3) return state;
    const providers = Object.fromEntries(providerOnboardingIds.map((id) => [id, state.providers[id]])) as ProvisioningState["providers"];
    if (state.version === 2) {
      return {
        version: 3,
        appVersion: state.appVersion,
        createdAt: state.createdAt,
        steps: state.steps,
        providers,
        applications: state.applications
      };
    }
    return {
      version: 3,
      appVersion: state.appVersion,
      createdAt: state.createdAt,
      steps: {
        ...state.steps,
        applications: { status: "pending", attempts: 0, updatedAt: state.createdAt }
      },
      providers,
      applications: createPendingOfficialApplicationStateMap(state.createdAt)
    };
  });
export type ProvisioningState = z.infer<typeof provisioningStateVersionThreeSchema>;

export const provisioningSnapshotSchema = z
  .union([
    provisioningStateVersionThreeSchema.extend({ resumeStepId: provisioningStepIdSchema.nullable(), ready: z.boolean() }),
    provisioningStateVersionTwoSchema.extend({ resumeStepId: provisioningStepIdSchema.nullable(), ready: z.boolean() }),
    provisioningStateVersionOneSchema.extend({ resumeStepId: z.enum(legacyProvisioningStepIds).nullable(), ready: z.boolean() })
  ])
  .transform((snapshot): ProvisioningSnapshot => {
    const { resumeStepId, ready, ...state } = snapshot;
    if (snapshot.version === 1) {
      return { ...provisioningStateSchema.parse(state), resumeStepId: "applications", ready: false };
    }
    return { ...provisioningStateSchema.parse(state), resumeStepId, ready };
  });
export type ProvisioningSnapshot = ProvisioningState & { resumeStepId: ProvisioningStepId | null; ready: boolean };

export function createProvisioningState(appVersion: string, now: string): ProvisioningState {
  const steps = Object.fromEntries(
    provisioningStepIds.map((id) => [id, { status: "pending" as const, attempts: 0, updatedAt: now }])
  ) as ProvisioningState["steps"];
  const providers = Object.fromEntries(
    providerOnboardingIds.map((id) => [id, { launchVerified: false, ownerConfirmedSignedIn: false, updatedAt: now }])
  ) as ProvisioningState["providers"];

  const applications = createPendingOfficialApplicationStateMap(now);
  return provisioningStateSchema.parse({ version: 3, appVersion, createdAt: now, steps, providers, applications });
}

function validateStateAndTimestamp(state: ProvisioningState, now: string): ProvisioningState {
  const validatedState = provisioningStateSchema.parse(state);
  timestampSchema.parse(now);
  return validatedState;
}

export function setStepStatus(
  state: ProvisioningState,
  id: ProvisioningStepId,
  status: ProvisioningStatus,
  now: string,
  evidence?: { code: string },
  errorCode?: string,
  recommendations?: readonly MachineRecommendationCode[]
): ProvisioningState {
  const validatedState = validateStateAndTimestamp(state, now);
  provisioningStepIdSchema.parse(id);
  const validatedStatus = provisioningStatusSchema.parse(status);
  const validatedEvidence = evidence === undefined ? undefined : provisioningEvidenceSchema.parse(evidence);
  const validatedErrorCode = errorCode === undefined ? undefined : provisioningCodeSchema.parse(errorCode);
  const validatedRecommendations = recommendations === undefined
    ? undefined
    : z.array(machineRecommendationCodeSchema).max(machineRecommendationCodes.length).parse(recommendations);
  if (validatedRecommendations !== undefined && id !== "machine") throw new Error("Recommendations are machine-only.");
  const previous = validatedState.steps[id];
  const step = {
    status: validatedStatus,
    attempts: previous.attempts + (validatedStatus === "running" ? 1 : 0),
    updatedAt: now,
    ...(validatedStatus === "running"
      ? {}
      : validatedEvidence
        ? { evidence: validatedEvidence }
        : validatedStatus !== "passed" && validatedStatus !== "skippedNotApplicable" && previous.evidence
          ? { evidence: previous.evidence }
          : {}),
    ...(validatedStatus === "running" || validatedStatus === "passed" || validatedStatus === "skippedNotApplicable"
      ? {}
      : validatedErrorCode
        ? { errorCode: validatedErrorCode }
        : previous.errorCode
          ? { errorCode: previous.errorCode }
          : {}),
    ...(validatedRecommendations && validatedRecommendations.length > 0
      ? { recommendations: validatedRecommendations }
      : {})
  };
  return provisioningStateSchema.parse({ ...validatedState, steps: { ...validatedState.steps, [id]: step } });
}

export function setProviderLaunchVerified(
  state: ProvisioningState,
  id: ProviderOnboardingId,
  now: string
): ProvisioningState {
  const validatedState = validateStateAndTimestamp(state, now);
  providerOnboardingIdSchema.parse(id);
  const result = {
    ...validatedState,
    providers: {
      ...validatedState.providers,
      [id]: { ...validatedState.providers[id], launchVerified: true, updatedAt: now }
    }
  };
  return provisioningStateSchema.parse(result);
}

export function setProviderOwnerConfirmation(
  state: ProvisioningState,
  id: ProviderOnboardingId,
  confirmed: boolean,
  now: string
): ProvisioningState {
  const validatedState = validateStateAndTimestamp(state, now);
  providerOnboardingIdSchema.parse(id);
  z.boolean().parse(confirmed);
  if (!validatedState.providers[id].launchVerified) {
    throw new Error("Provider launch must be verified before owner confirmation.");
  }
  return provisioningStateSchema.parse({
    ...validatedState,
    providers: {
      ...validatedState.providers,
      [id]: { ...validatedState.providers[id], ownerConfirmedSignedIn: confirmed, updatedAt: now }
    }
  });
}

export function isProvisioningReady(state: ProvisioningState): boolean {
  const validatedState = provisioningStateSchema.parse(state);
  return provisioningStepIds.every((id) => isProvisioningStepTerminal(validatedState.steps[id].status));
}

export function isProvisioningStepTerminal(status: ProvisioningStatus): boolean {
  return status === "passed" || status === "skippedNotApplicable";
}
