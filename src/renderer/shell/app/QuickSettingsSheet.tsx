import { openVoiceAssistant } from "../voice/VoiceAssistant";
import { ScreenSettings } from "./ScreenSettings";
import { MonitorOff } from "lucide-react";
import { startBlackout } from "./screenControls";
import { useEffect, useRef, useState, type JSX } from "react";
import type { ConnectionSnapshot, MediaSnapshot, ModuleId } from "../../../shared/contracts";
import type { SpotifyCommand } from "../../../shared/spotify";
import { Pressable } from "../../shared/interaction/Pressable";
import { TodaySpotifyMiniPlayer } from "../today/TodaySpotifyMiniPlayer";
import "./quick-settings-content.css";

type QuickSoundFeedback = "off" | "subtle";

export interface QuickSettingsSheetProps {
  readonly soundFeedback: string;
  readonly onClose: () => void;
  readonly onNavigate: (id: ModuleId) => void | Promise<void>;
  readonly onOpenConnections?: () => void | Promise<void>;
  readonly onSoundFeedbackChange?: (soundFeedback: QuickSoundFeedback) => Promise<void>;
  readonly media?: MediaSnapshot;
  readonly spotifyConnection?: ConnectionSnapshot["spotify"];
  readonly onSpotifyCommand?: (command: SpotifyCommand) => Promise<void>;
  readonly reducedMotion?: boolean;
  readonly suspended?: boolean;
}

export function QuickSettingsSheet({ soundFeedback, onClose, onNavigate, onOpenConnections, onSoundFeedbackChange, media, spotifyConnection, onSpotifyCommand, reducedMotion, suspended }: QuickSettingsSheetProps): JSX.Element {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [draft, setDraft] = useState(soundFeedback);
  const [observedSound, setObservedSound] = useState(soundFeedback);
  const [pendingSound, setPendingSound] = useState(false);
  const [failedSound, setFailedSound] = useState<QuickSoundFeedback | null>(null);
  const [destinationPending, setDestinationPending] = useState(false);
  const [destinationError, setDestinationError] = useState(false);

  useEffect(() => {
    const dialog = dialogRef.current;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    document.documentElement.dataset.walltouchQuickSettings = "true";
    window.dispatchEvent(new Event("walltouch:quick-settings"));
    if (dialog) {
      if (typeof dialog.showModal === "function") dialog.showModal();
      else dialog.open = true;
      dialog.querySelector<HTMLElement>("button")?.focus({ preventScroll: true });
    }
    return () => {
      if (dialog?.open && typeof dialog.close === "function") dialog.close();
      document.documentElement.dataset.walltouchQuickSettings = "false";
      window.dispatchEvent(new Event("walltouch:quick-settings"));
      if (previous?.isConnected) previous.focus({ preventScroll: true });
    };
  }, []);

  if (observedSound !== soundFeedback) {
    setObservedSound(soundFeedback);
    setDraft(soundFeedback);
  }

  const openDestination = (action: () => void | Promise<void>): void => {
    if (destinationPending) return;
    setDestinationPending(true);
    setDestinationError(false);
    void Promise.resolve().then(action).then(onClose, () => {
      setDestinationPending(false);
      setDestinationError(true);
    });
  };
  const selectSound = (next: QuickSoundFeedback): void => {
    if (!onSoundFeedbackChange || pendingSound) return;
    setDraft(next);
    setFailedSound(null);
    setPendingSound(true);
    void onSoundFeedbackChange(next).then(
      () => setPendingSound(false),
      () => {
        setPendingSound(false);
        setFailedSound(next);
      }
    );
  };
  const supportedSetting = soundFeedback === "off" || soundFeedback === "subtle";
  return <dialog
    ref={dialogRef}
    className="quick-settings-sheet"
    aria-label="Quick settings"
    data-modal-sheet
    onCancel={(event) => { event.preventDefault(); onClose(); }}
  >
    <header><div><span className="kicker">WALLTOUCH</span><h2>Quick settings</h2></div><Pressable type="button" aria-label="Close quick settings" onClick={onClose}>Close</Pressable></header>
    <Pressable type="button" className="quick-monitor-blackout" aria-label="Monitor blackout" onClick={() => { onClose(); startBlackout(); }}>
      <MonitorOff aria-hidden="true" /><span><strong>Monitor blackout</strong><small>Touch anywhere to wake</small></span>
    </Pressable>
    <nav aria-label="Quick destinations">
      <Pressable type="button" onClick={() => { onClose(); openVoiceAssistant(); }}>JARVIS / Microphone</Pressable>
      <Pressable type="button" disabled={destinationPending} onClick={() => openDestination(() => onNavigate("settings"))}>All settings</Pressable>
      <Pressable type="button" disabled={destinationPending} onClick={() => openDestination(() => onOpenConnections ? onOpenConnections() : onNavigate("settings"))}>Connections</Pressable>
      <Pressable type="button" disabled={destinationPending} onClick={() => openDestination(() => onNavigate("photos"))}>Photos</Pressable>
      <Pressable type="button" disabled={destinationPending} onClick={() => openDestination(() => onNavigate("media"))}>Media</Pressable>
      <Pressable type="button" disabled={destinationPending} onClick={() => openDestination(() => onNavigate("home-control"))}>Lights</Pressable>
    </nav>
    {destinationError && <p role="alert">That destination could not be opened. Try again.</p>}
    <ScreenSettings />
    <section className="quick-settings-media" aria-labelledby="quick-media-heading">
      <h3 id="quick-media-heading">Now playing</h3>
      {media?.currentItem && spotifyConnection
        ? <TodaySpotifyMiniPlayer media={media} connection={spotifyConnection} onOpen={() => openDestination(() => onNavigate("media"))} onCommand={onSpotifyCommand} reducedMotion={reducedMotion} suspended={suspended} />
        : <p>{spotifyConnection?.state === "live" ? "Nothing is playing. Open Media to choose music and a speaker." : "Open Media to connect Spotify or check its connection."}</p>}
    </section>
    <section aria-labelledby="quick-sound-heading">
      <h3 id="quick-sound-heading">Sound feedback</h3>
      {!supportedSetting && <p>Current setting: {soundFeedback}. Choose Off or Subtle to replace it.</p>}
      <div role="radiogroup" aria-label="Sound feedback">
        {(["off", "subtle"] as const).map((option) => <Pressable
          key={option}
          type="button"
          role="radio"
          aria-checked={draft === option}
          className="quick-sound-option"
          disabled={pendingSound || !onSoundFeedbackChange}
          onClick={() => selectSound(option)}
        >
          {option === "off" ? "Off" : "Subtle"}
        </Pressable>)}
      </div>
      {pendingSound && <p role="status">Saving sound setting…</p>}
      {failedSound && <><p role="alert">The sound setting could not be saved. Try your choice again.</p><Pressable type="button" onClick={() => selectSound(failedSound)}>Retry sound setting</Pressable></>}
    </section>
  </dialog>;
}
