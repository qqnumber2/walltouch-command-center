import type { CSSProperties, JSX } from "react";
import { AudioLines, Martini, Bot, CalendarDays, Camera, ChartNoAxesCombined, CheckCheck, Cherry, Cloud, Globe2, ListTodo, Mail, Monitor, Newspaper, Sparkles, TrafficCone, Utensils, type LucideIcon } from "lucide-react";
import type { ApplicationCatalogSnapshot } from "../../../shared/contracts";

type App = ApplicationCatalogSnapshot["applications"][number];
type IconDesign = { icon: LucideIcon; color: string; ink?: string };
const designs: Record<string, IconDesign> = {
  "dj-studio": { icon: AudioLines, color: "#713ee7" },
  "fruit-ninja": { icon: Cherry, color: "#bd342f" },
  "traffic-research-lab": { icon: TrafficCone, color: "#a94709" },
  chatgpt: { icon: Sparkles, color: "#087968" },
  "chatgpt-desktop": { icon: Bot, color: "#245e52" },
  "microsoft-edge": { icon: Globe2, color: "#0876a5" },
  cocktails: { icon: Martini, color: "#162d40", ink: "#ffd688" },
  recipes: { icon: Utensils, color: "#a74b28" },
  photos: { icon: Camera, color: "#9552b5" },
  "onedrive-web": { icon: Cloud, color: "#096ac5" },
  news: { icon: Newspaper, color: "#47678f" },
  calendar: { icon: CalendarDays, color: "#bd3c4b" },
  "tasks-lists": { icon: ListTodo, color: "#157e7e" },
  "google-calendar-web": { icon: CalendarDays, color: "#2869cf" },
  "google-tasks-web": { icon: CheckCheck, color: "#2869cf" },
  "outlook-calendar-web": { icon: Mail, color: "#086cb7" },
  "microsoft-todo-web": { icon: CheckCheck, color: "#3e5fba" },
  "todoist-web": { icon: ListTodo, color: "#ba3c35" },
  portfolio: { icon: ChartNoAxesCombined, color: "#27723c" },
  "robinhood-web": { icon: ChartNoAxesCombined, color: "#b2df43", ink: "#163519" }
};

/** Decorative local artwork: app names remain the accessible launch labels. */
export function AppIcon({ app }: { readonly app: App }): JSX.Element {
  const design = designs[app.id];
  const Icon = design?.icon ?? (app.kind === "desktopApplication" ? Monitor : Globe2);
  const special = ["spotify-desktop", "pokemon", "google-photos-web"].includes(app.id);
  const color = app.id === "spotify-desktop" ? "#1ed760" : special ? "#f6f7fa" : design?.color ?? "#566579";
  return <span className="app-visual-icon" data-app-icon={app.id} aria-hidden="true" style={{ "--app-icon-color": color, "--app-icon-ink": design?.ink ?? "#fff" } as CSSProperties}>
    {app.id === "spotify-desktop" ? <svg viewBox="0 0 48 48" fill="none"><circle cx="24" cy="24" r="21" fill="#10251a" /><g stroke="#1ed760" strokeWidth="3.2" strokeLinecap="round"><path d="M12 19c9-4 19-3 25 1"/><path d="M14 25c7-3 15-2 21 1"/><path d="M16 31c6-2 12-1 17 1"/></g></svg>
      : app.id === "pokemon" ? <svg viewBox="0 0 48 48"><circle cx="24" cy="24" r="20" fill="#fff"/><path d="M4 24a20 20 0 0 1 40 0Z" fill="#e94046"/><circle cx="24" cy="24" r="20" fill="none" stroke="#263344" strokeWidth="3"/><path d="M4 24h40" stroke="#263344" strokeWidth="4"/><circle cx="24" cy="24" r="7" fill="#fff" stroke="#263344" strokeWidth="4"/></svg>
      : app.id === "google-photos-web" ? <svg viewBox="0 0 48 48"><path d="M24 24V4a10 10 0 0 1 0 20" fill="#ea4335"/><path d="M24 24h20a10 10 0 0 1-20 0" fill="#4285f4"/><path d="M24 24v20a10 10 0 0 1 0-20" fill="#34a853"/><path d="M24 24H4a10 10 0 0 1 20 0" fill="#fbbc04"/></svg>
      : <Icon strokeWidth={1.8} />}
    {!design && !special && <small>{app.name.trim().slice(0, 1).toLocaleUpperCase()}</small>}
  </span>;
}
