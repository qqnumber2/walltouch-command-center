import { useRef, useState, type JSX } from "react";
import { ArrowUpRight, Eye, EyeOff, Pin, PinOff, SlidersHorizontal } from "lucide-react";
import { AppIcon } from "./AppIcon";
import type { ApplicationCatalogSnapshot, AppsShelfPreferences, ModuleId } from "../../../shared/contracts";
import { customWebsiteApplicationRequestSchema, type CustomWebsiteApplicationRequest } from "../../../shared/applications";
import { Pressable } from "../../shared/interaction/Pressable";
import "./apps-shelf.css";

const presentationLabels = {
  native: "In WallTouch",
  embeddedLocal: "Inside WallTouch",
  desktopApplication: "Desktop application",
  externalUrl: "Opens browser"
} as const;


export function AppsShelf({ catalog, preferences, onUpdatePreferences, onNavigate, onLaunchApplication, onAddWebsite, onPickDesktop, onRemoveCustom }: {
  readonly catalog: ApplicationCatalogSnapshot;
  readonly preferences?: AppsShelfPreferences;
  readonly onUpdatePreferences?: (preferences: AppsShelfPreferences) => Promise<void>;
  readonly onNavigate: (id: ModuleId) => void | Promise<void>;
  readonly onLaunchApplication: (id: string) => void | Promise<void>;
  readonly onAddWebsite?: (input: CustomWebsiteApplicationRequest) => Promise<void>;
  readonly onPickDesktop?: () => Promise<boolean>;
  readonly onRemoveCustom?: (id: string) => Promise<void>;
}): JSX.Element {
  const [query, setQuery] = useState("");
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [url, setUrl] = useState("");
  const [addError, setAddError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [launchError, setLaunchError] = useState<{ id: string; name: string } | null>(null);
  const saving = useRef(false);
  const current = preferences ?? { pinnedIds: catalog.applications.filter(item => item.pinned).map(item => item.id), hiddenIds: [] };
  const visible = editing ? catalog.applications : catalog.applications
    .filter(item => !current.hiddenIds.includes(item.id))
    .slice().sort((a, b) => Number(current.pinnedIds.includes(b.id)) - Number(current.pinnedIds.includes(a.id)));
  const items = visible.filter(item => item.name.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()));

  const changeCustom = async (action: () => Promise<void>, message: string): Promise<void> => {
    if (saving.current) return;
    saving.current = true;
    setBusy(true);
    setAddError(null);
    try { await action(); if (message) setNotice(message); setRemoving(null); }
    catch { setAddError("Your app could not be saved. Try again."); }
    finally { saving.current = false; setBusy(false); }
  };

  const save = async (next: AppsShelfPreferences): Promise<void> => {
    if (!onUpdatePreferences || saving.current) return;
    saving.current = true;
    setBusy(true);
    setError(null);
    try { await onUpdatePreferences(next); }
    catch { setError("Your apps could not be saved. Try again."); }
    finally { saving.current = false; setBusy(false); }
  };
  const toggle = (key: "pinnedIds" | "hiddenIds", id: string): void => {
    const ids = current[key];
    void save({ ...current, [key]: ids.includes(id) ? ids.filter(value => value !== id) : [...ids, id] });
  };
  const launch = async (id: string, name: string): Promise<void> => {
    setLaunchError(null);
    try { await onLaunchApplication(id); }
    catch { setLaunchError({ id, name }); }
  };
  return (
    <section className="apps-shelf" aria-labelledby="apps-shelf-heading" data-stage-destination="apps" data-editing={editing}>
      <div className="apps-shelf-toolbar">
      <div className="stage-destination-heading">
        <span className="kicker">YOUR EVERYDAY TOOLS</span>
        <h1 id="apps-shelf-heading">Apps</h1>
      </div>
      {onUpdatePreferences && <Pressable className="secondary-button" disabled={busy} aria-expanded={editing} onClick={() => { setEditing(!editing); setError(null); }}><SlidersHorizontal aria-hidden="true" />{editing ? "Done" : "Customize apps"}</Pressable>}
      {onAddWebsite && onPickDesktop && <Pressable className="secondary-button" disabled={busy} aria-expanded={adding} onClick={() => { setAdding(true); setAddError(null); setNotice(null); }}>Add app</Pressable>}
      </div>
      <label className="apps-shelf-search">Search apps<input type="search" value={query} onChange={event => setQuery(event.target.value)} placeholder="Find a tool" /></label>
      <p className="apps-shelf-hint">{editing ? "Pin favorites to the top. Hide apps you rarely use; you can always show them again here." : "Everything in reach. Favorites first; other apps open only when you tap."}</p>
      {adding && <div className="apps-shelf-add" role="group" aria-label="Add app">
        <p className="apps-shelf-hint">Add a website or choose an installed Windows app. Saving never opens it.</p>
        <label>App name<input value={name} maxLength={100} disabled={busy} onChange={event => setName(event.target.value)} /></label>
        <label>Website URL<input type="url" value={url} maxLength={2048} placeholder="https://example.com" disabled={busy} onChange={event => setUrl(event.target.value)} /></label>
        <div className="apps-shelf-edit-actions">
          <Pressable disabled={busy} onClick={() => {
            const parsed = customWebsiteApplicationRequestSchema.safeParse({ name, url });
            if (!parsed.success) { setAddError("Enter an app name and an http or https website URL without credentials."); return; }
            void changeCustom(async () => { await onAddWebsite?.(parsed.data); setAdding(false); setName(""); setUrl(""); }, "App added. Tap its tile to open it.");
          }}>Save website</Pressable>
          <Pressable disabled={busy} onClick={() => void changeCustom(async () => {
            const added = await onPickDesktop?.();
            if (added) { setAdding(false); setName(""); setUrl(""); setNotice("App added. Tap its tile to open it."); }
            else setNotice("No Windows app selected.");
          }, "")}>Choose Windows app</Pressable>
          <Pressable disabled={busy} onClick={() => { setAdding(false); setAddError(null); setName(""); setUrl(""); }}>Cancel</Pressable>
        </div>
      </div>}
      {addError && <p role="alert">{addError}</p>}
      {notice && <p role="status">{notice}</p>}
      {error && <p role="alert">{error}</p>}
      {launchError && <p role="alert" className="apps-shelf-hint">{launchError.name} could not be opened. <Pressable className="secondary-button" aria-label={`Tap to retry ${launchError.name}`} onClick={() => void launch(launchError.id, launchError.name)}>Tap to retry</Pressable></p>}
      {items.length === 0 && <p role="status">{query.trim() ? "No apps match your search." : catalog.applications.length ? "All apps are hidden. Choose Customize apps to bring them back." : "Your app catalog is not available yet."}</p>}
      <div className="apps-shelf-grid">
        {items.map((item) => {
          const enabled = item.canLaunch && item.availability !== "unavailable";
          const pinned = current.pinnedIds.includes(item.id);
          const hidden = current.hiddenIds.includes(item.id);
          return (
            <article key={item.id} className="apps-shelf-item" data-application-kind={item.kind} data-application-pinned={pinned} data-application-hidden={hidden}>
              {editing ? <div className="apps-shelf-name"><AppIcon app={item} /><span>{item.name}</span></div> : <Pressable className="apps-shelf-launch" disabled={!enabled} onClick={() => {
                if (!enabled) return;
                if (item.route) void onNavigate(item.route);
                else void launch(item.id, item.name);
              }}><AppIcon app={item} /><span>{item.name}</span>{pinned && <Pin aria-hidden="true" className="apps-shelf-pin" />}{item.kind === "externalUrl" && <ArrowUpRight aria-hidden="true" className="apps-shelf-external" />}</Pressable>}
              <span className="application-kind">{presentationLabels[item.kind]}{pinned ? " · Favorite" : ""}{hidden ? " · Hidden" : ""}</span>
              {editing && <div className="apps-shelf-edit-actions">
                <Pressable disabled={busy} aria-label={`${pinned ? "Unpin" : "Pin"} ${item.name}`} aria-pressed={pinned} onClick={() => toggle("pinnedIds", item.id)}>{pinned ? <PinOff aria-hidden="true" /> : <Pin aria-hidden="true" />}{pinned ? "Unpin" : "Pin"}</Pressable>
                <Pressable disabled={busy} aria-label={`${hidden ? "Show" : "Hide"} ${item.name}`} aria-pressed={!hidden} onClick={() => toggle("hiddenIds", item.id)}>{hidden ? <Eye aria-hidden="true" /> : <EyeOff aria-hidden="true" />}{hidden ? "Show" : "Hide"}</Pressable>
                {item.custom && onRemoveCustom && <Pressable disabled={busy} aria-label={`Remove ${item.name}`} onClick={() => setRemoving(item.id)}>Remove</Pressable>}
              </div>}
              {removing === item.id && <div className="apps-shelf-remove" role="group" aria-label={`Remove ${item.name} from shelf`}><p>Remove this shortcut from Apps? The app itself will not be uninstalled.</p><Pressable disabled={busy} onClick={() => void changeCustom(() => onRemoveCustom!(item.id), "App removed from shelf.")}>Remove from shelf</Pressable><Pressable disabled={busy} onClick={() => setRemoving(null)}>Keep app</Pressable></div>}
              {item.availability !== "available" && <small>{item.availability === "needs-action" ? "Setup required" : "Unavailable"}</small>}
            </article>
          );
        })}
      </div>
    </section>
  );
}
