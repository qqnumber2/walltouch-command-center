import { useEffect, useRef, useState, type JSX } from "react";
import { Airplay, ArrowDown, ArrowLeft, ArrowRight, ArrowUp, CornerUpLeft, House, Pause, Play, Power, Tv, Volume1, Volume2, VolumeX } from "lucide-react";
import { Pressable } from "../../shared/interaction/Pressable";
import type { TvRemoteApi, TvKey } from "../../../shared/tvRemote";
import "./tv-remote.css";
import { TvSharingPanel } from "./TvSharingPanel";

export function TvRemoteView({ api, active = true }: { api?: TvRemoteApi; active?: boolean }): JSX.Element {
  const [connected, setConnected] = useState(false);
  const [status, setStatus] = useState("Connect the remote to use the TV controls.");
  const [busy, setBusy] = useState(false);
  const [mirrorBusy, setMirrorBusy] = useState(false);
  const [mirrorNotice, setMirrorNotice] = useState("");
  const [error, setError] = useState("");
  const commandBusy = useRef(false);
  useEffect(() => {
    if (!api || !active) return;
    let disposed = false;
    void api.getTvStatus().then(result => {
      if (disposed) return;
      setConnected(result.connected);
      setStatus(result.connected ? "Remote connected" : result.online ? "TV found · Connect remote to get started" : "TV not responding · Turn it on, then connect");
    }).catch(() => { if (!disposed) setStatus("TV status unavailable · You can still open screen mirroring"); });
    return () => { disposed = true; };
  }, [api, active]);

  const connect = async (): Promise<void> => {
    if (!api || commandBusy.current) return;
    commandBusy.current = true;
    setBusy(true); setError(""); setStatus("Select Allow on your TV for WallTouch Remote…");
    try {
      const result = await api.connectTvRemote();
      setConnected(result.connected);
      setStatus(result.connected ? "Remote connected" : "Connection not completed · Try again");
    } catch (cause) {
      setConnected(false); setStatus("Remote not connected");
      setError(cause instanceof Error ? cause.message : "Unable to connect. Check your TV and retry.");
    } finally { commandBusy.current = false; setBusy(false); }
  };
  const send = async (key: TvKey): Promise<void> => {
    if (!api || commandBusy.current) return;
    commandBusy.current = true;
    setBusy(true); setError("");
    try { await api.sendTvKey(key); }
    catch (cause) {
      setConnected(false);
      setStatus("Reconnect the remote to continue");
      setError(cause instanceof Error ? cause.message : "The TV command failed.");
    } finally { commandBusy.current = false; setBusy(false); }
  };
  const mirror = async (): Promise<void> => {
    if (!api || mirrorBusy) return;
    setMirrorBusy(true); setError(""); setMirrorNotice("");
    try {
      await api.mirrorDisplay();
      setMirrorNotice(api.sharing ? "Choose [TV] Samsung Q90 Series (85) in Windows Cast. Keep Extend mode, then use Share on TV here." : "Choose [TV] Samsung Q90 Series (85) in the Windows Cast panel, then accept on the TV. If Windows extends the screen, press Windows + P and choose Duplicate.");
    } catch {
      setError("Windows Cast could not open. Press Windows + K to connect to your TV.");
    } finally { setMirrorBusy(false); }
  };
  const keyButton = (key: TvKey, label: string, icon: JSX.Element, className = ""): JSX.Element =>
    <Pressable className={className} aria-label={label} disabled={!api || !connected || busy} onClick={() => void send(key)}>{icon}<span>{label}</span></Pressable>;

  return <section className="tv-remote-page" aria-label="TV remote">
    <header className="tv-remote-heading"><Tv aria-hidden="true" /><div><p>YOUR LIVING ROOM</p><h1>Remote</h1><p>Samsung Q90 · 85-inch</p></div></header>
    <section className="tv-mirror-card" aria-labelledby="tv-mirror-title">
      <div><h2 id="tv-mirror-title">From this screen to the big screen</h2><p>Open a video here, connect your TV, and watch it there.</p></div>
      {api?.sharing ? <><TvSharingPanel api={api.sharing} active={active} /><button className="secondary-button" disabled={mirrorBusy} onClick={() => void mirror()}>Open Windows Cast</button><p className="tv-remote-hint">For manual connection, select your Samsung TV and choose Extend to keep the wall screen in portrait.</p></> : <>
      <Pressable className="primary-button tv-mirror-button" aria-label="Mirror this display" disabled={!api || mirrorBusy} onClick={() => void mirror()}><Airplay aria-hidden="true" /><span>{mirrorBusy ? "Opening Windows Cast…" : "Mirror this display"}</span></Pressable>
      <p>Select your Samsung TV in Windows Cast and accept the connection on the TV. Choose <strong>Duplicate</strong> if asked for a display mode.</p>
      <p className="tv-remote-hint">To stop sharing, open this button again and choose Disconnect. Some streaming services require their TV app.</p>
      </>}
      {mirrorNotice && <p role="status">{mirrorNotice}</p>}
    </section>
    {!api && <p className="tv-remote-hint">Open the installed WallTouch app to mirror this display or control your TV. This browser preview cannot connect.</p>}
    <section className="tv-remote-card" aria-labelledby="tv-controls-title">
      <div className="tv-remote-connect"><div><h2 id="tv-controls-title">TV controls</h2><p role="status">{status}</p></div><Pressable className="secondary-button" disabled={!api || busy} onClick={() => void connect()}>{busy && !connected ? "Waiting for TV…" : connected ? "Reconnect remote" : "Connect remote"}</Pressable></div>
      <div className="tv-remote-controls">
        <div className="tv-direction-pad">
          {keyButton("KEY_UP", "Up", <ArrowUp aria-hidden="true" />, "tv-up")}
          {keyButton("KEY_LEFT", "Left", <ArrowLeft aria-hidden="true" />, "tv-left")}
          {keyButton("KEY_ENTER", "OK", <span aria-hidden="true">OK</span>, "tv-ok")}
          {keyButton("KEY_RIGHT", "Right", <ArrowRight aria-hidden="true" />, "tv-right")}
          {keyButton("KEY_DOWN", "Down", <ArrowDown aria-hidden="true" />, "tv-down")}
        </div>
        <div className="tv-key-grid">
          {keyButton("KEY_VOLUP", "Volume up", <Volume2 aria-hidden="true" />)}
          {keyButton("KEY_VOLDOWN", "Volume down", <Volume1 aria-hidden="true" />)}
          {keyButton("KEY_MUTE", "Mute", <VolumeX aria-hidden="true" />)}
          {keyButton("KEY_HOME", "TV Home", <House aria-hidden="true" />)}
          {keyButton("KEY_RETURN", "Back", <CornerUpLeft aria-hidden="true" />)}
          {keyButton("KEY_SOURCE", "Input", <Tv aria-hidden="true" />)}
          {keyButton("KEY_PLAY", "Play", <Play aria-hidden="true" />)}
          {keyButton("KEY_PAUSE", "Pause", <Pause aria-hidden="true" />)}
          {keyButton("KEY_POWEROFF", "TV off", <Power aria-hidden="true" />)}
        </div>
      </div>
      <p className="tv-remote-hint">TV controls operate the television. For a mirrored browser video, use this PC's video player to play, pause, or seek.</p>
    </section>
    {error && <p className="tv-remote-error" role="alert">{error}</p>}
  </section>;
}
