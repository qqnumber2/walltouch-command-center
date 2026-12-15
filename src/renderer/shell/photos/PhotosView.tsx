import { useCallback, useEffect, useRef, useState, type JSX } from "react";
import type { PhotoItem } from "../../../shared/contracts";
import "./photos.css";

export interface PhotosViewProps {
  photos: PhotoItem[];
  folder: string | null;
  loading: boolean;
  loadError: boolean;
  pickerBusy: boolean;
  onRefresh: () => void;
  onChooseFolder: () => Promise<void>;
  onHome: () => void;
  intervalSeconds: number;
  onIntervalChange: (seconds: number) => void;
  suspended?: boolean;
  initialPhotoId?: string | null;
}

const photoKey = (photo: PhotoItem): string => `${photo.id}\n${photo.url}`;

export function PhotosView(props: PhotosViewProps): JSX.Element {
  return <PhotoFrame key={props.folder ?? "no-folder"} {...props} />;
}

function PhotoFrame({ photos, folder, loading, loadError, pickerBusy, onRefresh, onChooseFolder, onHome,
  intervalSeconds, onIntervalChange, suspended = false, initialPhotoId = null }: PhotosViewProps): JSX.Element {
  const [selectedId, setSelectedId] = useState<string | null>(initialPhotoId);
  const [playing, setPlaying] = useState(true);
  const [shuffle, setShuffle] = useState(false);
  const [controlsVisible, setControlsVisible] = useState(true);
  const [controlsFocused, setControlsFocused] = useState(false);
  const [activity, setActivity] = useState(0);
  const [visible, setVisible] = useState(() => document.visibilityState !== "hidden");
  const [loadedKey, setLoadedKey] = useState<string | null>(null);
  const [failedKeys, setFailedKeys] = useState<Set<string>>(() => new Set());
  const [consecutiveFailures, setConsecutiveFailures] = useState(0);
  const [halted, setHalted] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [pickerError, setPickerError] = useState(false);
  const controlsRef = useRef<HTMLDivElement>(null);
  const gesture = useRef<{ x: number; y: number; id: number } | null>(null);
  const swiped = useRef(false);
  const index = Math.max(0, photos.findIndex(photo => photo.id === selectedId));
  const current = photos[index];
  const currentKey = current ? photoKey(current) : null;
  const imageKey = `${currentKey}:${attempt}`;
  const ready = Boolean(current && !halted && loadedKey === imageKey);
  const active = visible && !suspended && !loading;
  const showControls = controlsVisible || !current || halted;
  const duration = Number.isFinite(intervalSeconds) ? Math.min(600, Math.max(15, intervalSeconds)) : 45;

  const neighbor = useCallback((direction: number, excluded: Set<string> = failedKeys): PhotoItem | undefined => {
    for (let distance = 1; distance <= photos.length; distance++) {
      const photo = photos[(index + direction * distance + photos.length) % photos.length];
      if (photo && !excluded.has(photoKey(photo))) return photo;
    }
    return undefined;
  }, [failedKeys, index, photos]);

  const move = useCallback((direction: number): void => {
    const next = neighbor(direction);
    if (next) { setSelectedId(next.id); setActivity(value => value + 1); }
  }, [neighbor]);

  const advancePhoto = useCallback((): void => {
    if (!shuffle) { move(1); return; }
    const eligible = photos.filter(photo => photo.id !== current?.id && !failedKeys.has(photoKey(photo)));
    const next = eligible[Math.floor(Math.random() * eligible.length)];
    if (next) setSelectedId(next.id);
  }, [shuffle, move, photos, current?.id, failedKeys]);

  const failCurrent = useCallback((): void => {
    if (!currentKey || halted) return;
    const excluded = new Set(failedKeys).add(currentKey);
    const next = neighbor(1, excluded);
    setFailedKeys(excluded);
    setConsecutiveFailures(value => value + 1);
    setLoadedKey(null);
    // A disconnected drive must not turn a 2,503-photo library into an endless
    // request loop. Recovery is explicit after ten consecutive failures.
    if (!next || consecutiveFailures + 1 >= 10) { setHalted(true); setControlsVisible(true); }
    else setSelectedId(next.id);
  }, [consecutiveFailures, currentKey, failedKeys, halted, neighbor]);

  useEffect(() => {
    const update = (): void => setVisible(document.visibilityState !== "hidden");
    document.addEventListener("visibilitychange", update);
    return () => document.removeEventListener("visibilitychange", update);
  }, []);

  useEffect(() => {
    if (!current || ready || halted || !active) return;
    const timer = window.setTimeout(failCurrent, 12000);
    return () => window.clearTimeout(timer);
  }, [current, imageKey, ready, halted, active, failCurrent]);

  useEffect(() => {
    if (!playing || !active || !ready || photos.length < 2) return;
    const timer = window.setTimeout(advancePhoto, duration * 1000);
    return () => window.clearTimeout(timer);
  }, [playing, active, ready, photos.length, duration, advancePhoto, imageKey]);

  useEffect(() => {
    if (!ready || !active || photos.length < 2) return;
    const next = neighbor(1);
    if (!next || next.id === current?.id) return;
    const preload = new Image();
    preload.decoding = "async";
    preload.src = next.url;
    return () => { preload.removeAttribute("src"); };
  }, [ready, active, photos.length, current?.id, neighbor]);

  useEffect(() => {
    if (!showControls || !playing || !active || !ready || controlsFocused) return;
    const timer = window.setTimeout(() => {
      const focused = document.activeElement;
      if (!(controlsRef.current?.contains(focused) && focused?.matches(":focus-visible"))) setControlsVisible(false);
    }, 5000);
    return () => window.clearTimeout(timer);
  }, [showControls, playing, active, ready, controlsFocused, activity]);

  const refresh = (): void => {
    setFailedKeys(new Set()); setConsecutiveFailures(0); setHalted(false); setLoadedKey(null);
    setAttempt(value => value + 1); setSelectedId(photos[0]?.id ?? null); onRefresh();
  };
  const chooseFolder = async (): Promise<void> => {
    setPickerError(false);
    try { await onChooseFolder(); } catch { setPickerError(true); }
  };
  const stateTitle = loading ? "Loading photos…" : loadError ? "Photo folder unavailable" : !folder ? "Choose your photo folder" : "No photos in this folder yet";
  return <section className="photos-page digital-photo-frame" aria-label="Digital photo frame" data-photo-ready={ready} data-controls-visible={showControls} data-slideshow-playing={playing && active && ready}>
    <div className="photo-frame">
      {ready && current && <div className="photo-frame-backdrop" aria-hidden="true" style={{ backgroundImage: `url(${JSON.stringify(current.url)})` }} />}
      {current && !halted && <img key={imageKey} className="photo-frame-image" src={current.url} alt="Curated library item" draggable={false} decoding="async"
        onLoad={() => { setLoadedKey(imageKey); setConsecutiveFailures(0); }} onError={failCurrent} />}
    </div>
    <button type="button" className="photo-frame-tap" aria-label={showControls ? "Hide slideshow controls" : "Show slideshow controls"}
      onPointerDown={event => {
        if (event.isPrimary === false || event.button !== 0) return;
        gesture.current = { x: event.clientX, y: event.clientY, id: event.pointerId }; swiped.current = false;
      }}
      onPointerCancel={() => { gesture.current = null; swiped.current = false; }}
      onPointerUp={event => {
        const start = gesture.current;
        if (!start || event.pointerId !== start.id || event.isPrimary === false) return;
        gesture.current = null;
        const dx = event.clientX - start.x, dy = event.clientY - start.y;
        if (Math.abs(dx) >= 64 && Math.abs(dx) > Math.abs(dy) * 1.2) { move(dx < 0 ? 1 : -1); swiped.current = true; }
      }}
      onClick={() => { if (swiped.current) { swiped.current = false; return; } setControlsVisible(value => !value); setActivity(value => value + 1); }}
      onKeyDown={event => { if (event.key === "ArrowLeft" || event.key === "ArrowRight") { event.preventDefault(); move(event.key === "ArrowLeft" ? -1 : 1); } }} />
    <h1 className="photo-frame-title">Photos</h1>
    {halted ? <div className="photo-frame-message" role="status"><h2>Could not display these photos</h2><p>Check that the photo folder is available, then refresh or choose another folder.</p></div>
      : !current ? <div className="photo-frame-message" role="status"><h2>{stateTitle}</h2><p>{loadError ? "Reconnect the drive or choose another folder, then refresh." : loading ? "Your local library is being prepared." : "Choose a folder containing JPG, PNG, WebP, GIF or BMP photos."}</p></div>
      : !ready ? <div className="photo-frame-message" role="status">Loading photo…</div> : null}
    <div className="photo-frame-controls" ref={controlsRef} hidden={!showControls}
      onFocusCapture={event => setControlsFocused(event.target.matches(":focus-visible"))}
      onBlurCapture={event => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setControlsFocused(false); }}
      onKeyDownCapture={() => setControlsFocused(true)}
      onPointerDown={() => { setControlsFocused(false); setActivity(value => value + 1); }}>
      <button type="button" onClick={onHome}>Back to Home</button>
      <button type="button" disabled={!current || halted} onClick={() => { setPlaying(value => !value); setControlsVisible(true); }}>{playing ? "Pause slideshow" : "Play slideshow"}</button>
      <button type="button" disabled={photos.length < 2 || halted} onClick={() => move(-1)}>Previous photo</button>
      <button type="button" disabled={photos.length < 2 || halted} onClick={() => move(1)}>Next photo</button>
      <button type="button" disabled={photos.length < 2 || halted} aria-pressed={shuffle} onClick={() => setShuffle(value => !value)}>Shuffle photos</button>
      <label>Photo duration <select aria-label="Photo duration" value={duration} onChange={event => onIntervalChange(Number(event.target.value))}>
        {[15, 30, 45, 60, ...(![15, 30, 45, 60].includes(duration) ? [duration] : [])].map(seconds => <option key={seconds} value={seconds}>{seconds} seconds</option>)}
      </select></label>
      <button type="button" disabled={loading || pickerBusy} onClick={refresh}>Refresh photos</button>
      <button type="button" disabled={pickerBusy} onClick={() => void chooseFolder()}>{pickerBusy ? "Choosing folder…" : "Choose folder"}</button>
      <div className="photo-frame-info"><span className="photo-counter">{current ? index + 1 : 0} / {photos.length}</span><span className="photo-frame-name">{current?.name}</span></div>
      {pickerError && <p role="status">The folder picker could not open. Try again.</p>}
      {loadError && current && <p role="status">Photo folder unavailable. Showing the last listed photos.</p>}
    </div>
  </section>;
}
