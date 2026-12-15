import { z } from "zod";
import { moduleIdSchema } from "./contracts";

export const providerTransitionGenerationSchema = z.number().int().safe().nonnegative();
export const providerTransitionPrepareSchema = z.strictObject({
  generation: providerTransitionGenerationSchema,
  kind: z.enum(["provider-launch", "provider-return"]),
  moduleId: moduleIdSchema,
  private: z.boolean()
});
export const providerTransitionAcknowledgementSchema = z.strictObject({
  generation: providerTransitionGenerationSchema
});

export type ProviderTransitionPrepare = z.infer<typeof providerTransitionPrepareSchema>;
export type ProviderTransitionAcknowledgement = z.infer<typeof providerTransitionAcknowledgementSchema>;
