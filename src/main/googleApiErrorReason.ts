export type GoogleApiErrorReason = "api-not-enabled" | "scope-required" | "rate-limited" | "provider-unavailable";

/** Main-only: retain allowlisted reason codes, never Google's messages or metadata. */
export async function googleApiErrorReason(response: Response): Promise<GoogleApiErrorReason> {
  if (response.status !== 403) return "provider-unavailable";
  try {
    const body: unknown = await response.json();
    if (!isRecord(body) || !isRecord(body.error)) return "provider-unavailable";
    const error = body.error;
    const reasons = new Set<string>();
    if (Array.isArray(error.errors)) {
      for (const item of error.errors) {
        if (isRecord(item) && typeof item.reason === "string") reasons.add(item.reason);
      }
    }
    // https://github.com/googleapis/googleapis/blob/master/google/api/error_reason.proto
    if (Array.isArray(error.details)) {
      for (const item of error.details) {
        if (isRecord(item) && item["@type"] === "type.googleapis.com/google.rpc.ErrorInfo"
          && item.domain === "googleapis.com" && typeof item.reason === "string") reasons.add(item.reason);
      }
    }
    if (reasons.has("accessNotConfigured") || reasons.has("SERVICE_DISABLED")) return "api-not-enabled";
    // https://developers.google.com/workspace/calendar/api/guides/errors
    if (reasons.has("rateLimitExceeded") || reasons.has("userRateLimitExceeded") || reasons.has("RATE_LIMIT_EXCEEDED")) return "rate-limited";
    if (reasons.has("insufficientPermissions") || reasons.has("ACCESS_TOKEN_SCOPE_INSUFFICIENT")) return "scope-required";
  } catch {
    // A malformed or unreadable error body must not turn an HTTP failure into "offline".
  }
  return "provider-unavailable";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
