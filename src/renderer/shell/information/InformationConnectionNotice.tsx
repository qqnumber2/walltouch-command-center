import type { JSX } from "react";
import type { ConnectionSnapshot } from "../../../shared/contracts";
import { Pressable } from "../../shared/interaction/Pressable";
import { informationConnectionPresentation, informationReasonText } from "./informationPresentation";

export interface InformationConnectionNoticeProps {
  readonly service?: "calendar" | "tasks";
  readonly connection: ConnectionSnapshot["tasks"];
  readonly now?: Date;
  readonly onOpenSettings?: () => void;
  readonly onRetry?: () => void;
}

export function InformationConnectionNotice({ connection, service = "tasks", now = new Date(), onOpenSettings, onRetry }: InformationConnectionNoticeProps): JSX.Element | null {
  const freshness = informationConnectionPresentation(connection, now);
  if (connection.state === "live" && freshness.label === null) return null;

  const providerLabel = service === "calendar" ? "Google Calendar" : "Google Tasks";
  const copy = noticeCopy(connection.state, service);
  const detail = informationReasonText(connection.reason, service) ?? copy.detail;
  const showSettings = (connection.state === "disconnected" || connection.state === "needs-action") && onOpenSettings;
  const showRetry = ["stale", "offline", "error"].includes(connection.state) && onRetry;
  return (
    <section className="information-connection-notice" role="status" aria-live="polite" data-state={connection.state} data-aged={String(freshness.aged)}>
      <div>
        <strong>{copy.title}</strong>
        <p>{detail}</p>
        {freshness.label && <small>{freshness.label}</small>}
      </div>
      {showSettings && <Pressable className="information-secondary-action" onClick={onOpenSettings}>Set up Google in Settings</Pressable>}
      {showRetry && <Pressable className="information-secondary-action" onClick={onRetry}>Retry {providerLabel}</Pressable>}
    </section>
  );
}

function noticeCopy(state: ConnectionSnapshot["tasks"]["state"], service: "calendar" | "tasks"): { title: string; detail: string } {
  const label = service === "calendar" ? "Google Calendar" : "Google Tasks";
  const localDetail = service === "calendar" ? "Your cached schedule remains available." : "Local items remain available.";
  switch (state) {
    case "disconnected": return { title: "Google is not connected", detail: service === "calendar" ? "Connect Google Calendar to show your schedule here." : "Local tasks, reminders, and lists are still available." };
    case "connecting": return { title: `${label} is connecting`, detail: service === "calendar" ? "Loading your calendar connection." : "Local items are ready while connection setup continues." };
    case "live": return { title: `${label} has not refreshed recently`, detail: localDetail };
    case "stale": return { title: `${label} is showing cached data`, detail: localDetail };
    case "offline": return { title: `${label} is offline`, detail: localDetail };
    case "needs-action": return { title: `${label} needs attention`, detail: `Open Settings to repair the connection. ${localDetail}` };
    case "error": return { title: `${label} could not refresh`, detail: localDetail };
  }
}
