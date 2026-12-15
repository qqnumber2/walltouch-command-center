import { useEffect, useRef, useState, type JSX } from "react";
import type { TvShareRequest, TvShareSource, TvShareStatus, TvSharingApi } from "../../../shared/tvSharing";

export function TvSharingPanel({ api, active }: { api: TvSharingApi; active: boolean }): JSX.Element {
  const [sources, setSources] = useState<TvShareSource[]>([]);
  const [selected, setSelected] = useState("");
  const [fit, setFit] = useState<TvShareRequest["fit"]>("contain");
  const [status, setStatus] = useState<TvShareStatus>({ state: "idle" });
  const [error, setError] = useState("");
  const [stopping, setStopping] = useState(false);
  const busy = useRef(false);
  const action = useRef(0);
  useEffect(() => {
    if (!active) return;
    let disposed = false;
    void api.listSources().then(items => { if (!disposed) { setSources(items); setSelected(value => items.some(s => s.id === value) ? value : items[0]?.id ?? ""); } }).catch(() => { if (!disposed) setError("Could not list windows. Try Refresh windows."); });
    const refresh = (): void => { if (!busy.current) void api.getStatus().then(value => { if (!disposed && !busy.current) setStatus(value); }).catch(() => {}); };
    refresh();
    const timer = setInterval(refresh, 1500);
    return () => { disposed = true; clearInterval(timer); };
  }, [api, active]);
  const refresh = async (): Promise<void> => {
    try { const items = await api.listSources(); setSources(items); setSelected(value => items.some(s => s.id === value) ? value : items[0]?.id ?? ""); setError(""); }
    catch { setError("Could not list windows. Try again."); }
  };
  const start = async (): Promise<void> => {
    if (busy.current || !selected) return;
    busy.current = true;
    const generation = ++action.current;
    setError(""); setStatus({ state: "connecting" });
    try { const value = await api.start({ sourceId: selected, fit }); if (generation === action.current) setStatus(value); }
    catch (cause) { if (generation === action.current) { setStatus({ state: "error" }); setError(cause instanceof Error ? cause.message : "TV sharing could not start."); } }
    finally { if (generation === action.current) busy.current = false; }
  };
  const stop = async (): Promise<void> => {
    if (stopping) return;
    ++action.current;
    busy.current = true;
    setStopping(true);
    try { const value = await api.stop(); setStatus(value); setError(value.state === "error" ? value.message ?? "Could not disconnect the TV." : ""); }
    catch { setError("Could not stop sharing. Try Stop sharing again."); }
    finally { busy.current = false; setStopping(false); }
  };
  const sharing = status.state === "sharing" || status.state === "connecting";
  return <div className="tv-sharing-panel">
    <p>Your wall screen stays in portrait. Choose a landscape video window for a wide TV picture.</p>
    <label>Share<select aria-label="Share" value={selected} disabled={sharing} onChange={event => setSelected(event.target.value)}>{sources.map(source => <option key={source.id} value={source.id}>{source.name}</option>)}</select></label>
    <label>TV picture<select aria-label="TV picture" value={fit} disabled={sharing} onChange={event => setFit(event.target.value as TvShareRequest["fit"])}><option value="contain">Fit — show the whole picture</option><option value="cover">Fill TV — crop to fill</option></select></label>
    <p className="tv-remote-hint">{fit === "cover" ? "The edges may be cropped to fill the TV. Nothing is stretched." : "A landscape window can fill the TV. A portrait screen has bars to keep the whole picture visible."}</p>
    <div className="tv-sharing-actions"><button className="secondary-button" disabled={sharing} onClick={() => void refresh()}>Refresh windows</button>{sharing ? <button className="primary-button" disabled={stopping} onClick={() => void stop()}>{stopping ? "Disconnecting…" : "Stop sharing"}</button> : <button className="primary-button" disabled={!selected} onClick={() => void start()}>Share on TV</button>}</div>
    {status.state === "connecting" && <p role="status">Connecting to Samsung Q90… Allow this PC on the TV if asked.</p>}
    {status.state === "sharing" && <p role="status">Sharing {status.sourceName} on the TV. Use its app here to control playback.</p>}
    {(error || status.message && status.state === "error") && <p role="alert">{error || status.message}</p>}
    <p className="tv-remote-hint">Keep the shared window open. Some protected streaming services require their TV app.</p>
  </div>;
}
