import { useEffect, useRef, useState, type JSX } from "react";
import { Palette, X } from "lucide-react";
import type { SmartHomeSnapshot } from "../../../../../shared/contracts";
import type { HueCommand } from "../../../../../shared/hue";
import { Pressable } from "../../../../shared/interaction/Pressable";
import { HueMoodPanel } from "../../../destinations/HueMoodPanel";
import "./home-hue-choices.css";

export function HomeHueChoices({ snapshot, groupId, available, onCommand, onClose }: {
  snapshot: SmartHomeSnapshot; groupId?: string; available: boolean;
  onCommand: (command: HueCommand) => Promise<void>; onClose(): void;
}): JSX.Element {
  const dialog = useRef<HTMLDialogElement>(null);
  const inFlight = useRef(false);
  const [sceneBusy, setSceneBusy] = useState(false);
  const [moodBusy, setMoodBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const busy = sceneBusy || moodBusy;
  const group = snapshot.rooms.find(room => room.id === groupId);
  const scenes = snapshot.scenes.filter(scene => !group || scene.roomId === group.id || scene.groupId === group.id);
  useEffect(() => {
    const panel = dialog.current;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (panel) {
      if (typeof panel.showModal === "function") panel.showModal();
      else panel.open = true;
      panel.querySelector<HTMLElement>("button")?.focus();
    }
    return () => { if (panel?.open && typeof panel.close === "function") panel.close(); if (previous?.isConnected) previous.focus({ preventScroll: true }); };
  }, []);
  const activate = async (scene: SmartHomeSnapshot["scenes"][number]): Promise<void> => {
    if (!available || inFlight.current || moodBusy) return;
    inFlight.current = true; setSceneBusy(true); setMessage(""); setError("");
    try { await onCommand({ kind: "activate-scene", sceneId: scene.id }); setMessage(`Applied ${scene.name}.`); }
    catch { setError("Hue did not confirm the scene. Try again."); }
    finally { inFlight.current = false; setSceneBusy(false); }
  };
  return <dialog ref={dialog} className="home-hue-choices" aria-label="Lighting moods" aria-busy={busy} onCancel={event => { event.preventDefault(); if (!busy) onClose(); }}>
    <header className="home-hue-choices-header"><div><Palette aria-hidden="true" /><h2>Lighting moods</h2></div><Pressable aria-label="Close lighting moods" disabled={busy} onClick={onClose}><X aria-hidden="true" /></Pressable></header>
    <div className="home-hue-choices-body">
      <section className="home-hue-saved-scenes" aria-label="Saved Hue scenes"><h3>{group ? `${group.name} scenes` : "Saved Hue scenes"}</h3>
        <div>{scenes.map(scene => <Pressable key={scene.id} disabled={!available || busy} aria-label={`Use ${scene.name}`} onClick={() => void activate(scene)}><Palette aria-hidden="true" /><span>{scene.name}</span></Pressable>)}</div>
        {!scenes.length && <p>No saved scenes for this room yet. Try a mood below.</p>}
        {(message || sceneBusy) && <p role="status">{sceneBusy ? "Applying scene…" : message}</p>}
        {error && <p role="alert">{error}</p>}
      </section>
      <HueMoodPanel snapshot={snapshot} available={available && !sceneBusy} onCommand={onCommand} onBusyChange={setMoodBusy} initialGroupId={group?.id} />
    </div>
  </dialog>;
}
