import type { JSX } from "react";
import type { ConnectionSnapshot } from "../../../shared/contracts";

type ConnectionStatusValue = ConnectionSnapshot[keyof ConnectionSnapshot];

export interface ConnectionStatusProps {
  readonly label: string;
  readonly status: ConnectionStatusValue;
  readonly compact?: boolean;
}

const stateLabels: Record<ConnectionStatusValue["state"], string> = {
  disconnected: "not connected",
  connecting: "updating",
  live: "live",
  stale: "cached",
  offline: "unavailable",
  "needs-action": "not connected",
  error: "unavailable"
};

export function ConnectionStatus({ label, status, compact = false }: ConnectionStatusProps): JSX.Element | null {
  if (status.state === "live") return null;
  const updated = status.updatedAt
    ? ` · Updated ${new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" }).format(new Date(status.updatedAt))}`
    : "";
  return <p className={`today-connection-status today-connection-${status.state}${compact ? " today-connection-status-compact" : ""}`} aria-live="polite" style={{ backgroundColor: "var(--wt-surface)", color: "var(--wt-surfaceText)" }}>
    {label} {stateLabels[status.state]}{updated}
  </p>;
}
