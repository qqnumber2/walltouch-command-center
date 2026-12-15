import { useEffect, useId, useRef, useState, type JSX } from "react";
import type { RecipeImageSettings as Settings, ShellApi } from "../../../shared/contracts";
import "./recipe-image-settings.css";

type RecipeImageApi = Pick<ShellApi, "getRecipeImageSettings" | "configureRecipeImageKey" | "openRecipeImageSetup">;

export function RecipeImageSettings({ api, onChanged }: {
  readonly api: RecipeImageApi | undefined;
  readonly onChanged: () => void;
}): JSX.Element {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputId = useId();
  const revision = useRef(0);
  const available = typeof api?.getRecipeImageSettings === "function";
  useEffect(() => {
    if (!available) return;
    let current = true;
    const startedAt = revision.current;
    void api!.getRecipeImageSettings().then(
      (next) => { if (current && startedAt === revision.current) setSettings(next); },
      () => { if (current && startedAt === revision.current) setError("Image settings could not be loaded. You can still save a replacement key below."); }
    );
    return () => { current = false; };
  }, [api, available]);

  const save = async (value: string | null): Promise<void> => {
    if (!api || busy) return;
    revision.current += 1;
    setBusy(true);
    setError(null);
    try {
      const next = await api.configureRecipeImageKey(value);
      setSettings(next);
      setKey("");
      onChanged();
    } catch {
      setError("The key could not be saved. Check the key and try again.");
    } finally {
      setBusy(false);
    }
  };
  const openSetup = async (): Promise<void> => {
    if (!api || busy) return;
    setBusy(true);
    setError(null);
    try { await api.openRecipeImageSetup(); }
    catch { setError("The setup page could not open. Visit serpapi.com/manage-api-key in your browser, then return here."); }
    finally { setBusy(false); }
  };

  return <section id="settings-recipes" tabIndex={-1} className="settings-group recipe-image-settings" aria-label="Recipe images">
    <header><div><span className="kicker">GOOGLE IMAGE RESULTS</span><h2>Recipe images</h2></div>
      <button type="button" className="secondary-button" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>{expanded ? "Hide recipe image setup" : settings?.configured ? "Manage recipe images" : "Set up recipe images"}</button>
    </header>
    <p role="status">{!available ? "Open the updated Windows app to configure recipe images." : settings?.source === "saved" ? "Key saved on this PC. The next image lookup will verify access." : settings?.source === "environment" ? "Using the key from your Windows environment." : settings ? "Add a SerpApi key once to find an image for each recipe title." : error ? "Image settings unavailable." : "Loading image settings…"}</p>
    {expanded && <div className="recipe-image-setup-body">
      <p>WallTouch uses SerpApi, a third-party Google Images search service—not your Google Calendar sign-in. It uses the first returned image, which may differ from your personalized Google results. Cached images remain available offline.</p>
      <ol><li>Open SerpApi and copy your API key. Check its plan and search allowance; WallTouch does not purchase a plan.</li><li>Paste the key here and save. Open a recipe to load its image—no restart needed.</li></ol>
      <button type="button" className="secondary-button" disabled={!available || busy} onClick={() => void openSetup()}>Get SerpApi key — opens browser</button>
      <form onSubmit={(event) => { event.preventDefault(); void save(key.trim()); }}>
        <label htmlFor={inputId}>SerpApi key</label>
        <input id={inputId} type="password" autoComplete="off" spellCheck={false} value={key} maxLength={4096} disabled={!available || busy} onChange={(event) => setKey(event.target.value)} />
        <div className="recipe-image-setup-actions"><button type="submit" className="primary-button" disabled={!available || busy || !key.trim()}>Save recipe image key</button>
          {settings?.source === "saved" && <button type="button" className="secondary-button" disabled={busy} onClick={() => void save(null)}>Remove saved key</button>}</div>
      </form>
      {settings?.source === "saved" && <p>Removing this key leaves cached pictures intact. A Windows environment key, if present, becomes active again.</p>}
    </div>}
    {error && <p className="field-error" role="alert">{error}</p>}
  </section>;
}
