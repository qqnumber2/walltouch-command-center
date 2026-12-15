import { useEffect, useRef, useState } from "react";
import { Power, X } from "lucide-react";
import type { SmartHomeSnapshot } from "../../../shared/contracts";
import type { HueCommand } from "../../../shared/hue";
import { Pressable } from "../../shared/interaction/Pressable";
import { LightColorWheel } from "./LightColorWheel";

type Light = SmartHomeSnapshot["lights"][number];
type Changes = Omit<Extract<HueCommand, { kind: "set-light" }>, "kind" | "lightId">;

export function LightSettingsDialog({ light, room, available, onApply, onClose }: {
  light: Light; room: string; available: boolean;
  onApply: (command: HueCommand) => Promise<boolean>; onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [changes, setChanges] = useState<Changes>({});
  const [pending, setPending] = useState(false);
  const [result, setResult] = useState<"applied" | "error" | null>(null);
  const pendingRef = useRef(false);
  const [mode, setMode] = useState<"color" | "white">(light.colorTemperatureMirek !== undefined || !light.color ? "white" : "color");
  const hasWhite = light.minimumColorTemperatureMirek !== undefined && light.maximumColorTemperatureMirek !== undefined;
  const minimum = Math.min(light.minimumColorTemperatureMirek ?? 153, light.maximumColorTemperatureMirek ?? 500);
  const maximum = Math.max(light.minimumColorTemperatureMirek ?? 153, light.maximumColorTemperatureMirek ?? 500);
  const temperature = Math.min(maximum, Math.max(minimum, changes.colorTemperatureMirek ?? light.colorTemperatureMirek ?? Math.round((minimum + maximum) / 2)));
  const draft = { ...light, ...changes };
  const enabled = available && light.reachable && !pending;
  const dirty = Object.keys(changes).length > 0;
  useEffect(() => {
    const panel = dialog.current;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (panel) {
      if (typeof panel.showModal === "function") panel.showModal(); else panel.open = true;
      panel.querySelector<HTMLButtonElement>('[aria-label="Close light settings"]')?.focus();
    }
    return () => {
      if (panel?.open && typeof panel.close === "function") panel.close();
      if (previous?.isConnected) previous.focus({ preventScroll: true });
    };
  }, []);
  const change = (patch: Changes): void => {
    if (!enabled) return;
    setResult(null);
    setChanges(current => {
      const next = { ...current, ...patch };
      if (patch.color) delete next.colorTemperatureMirek;
      if (patch.colorTemperatureMirek !== undefined) delete next.color;
      return next;
    });
  };
  const apply = async (): Promise<void> => {
    if (!enabled || !dirty || pendingRef.current) return;
    pendingRef.current = true; setPending(true); setResult(null);
    try {
      if (await onApply({ kind: "set-light", lightId: light.id, ...changes })) {
        setChanges({}); setResult("applied");
      } else setResult("error");
    } catch { setResult("error"); }
    finally { pendingRef.current = false; setPending(false); }
  };
  return <dialog ref={dialog} className="light-settings-dialog" aria-label={`${light.name} settings`}
    onCancel={event => { event.preventDefault(); if (!pendingRef.current) onClose(); }}>
    <header><div><small>{room}</small><h2>{light.name}</h2></div><Pressable aria-label="Close light settings" disabled={pending} onClick={onClose}><X aria-hidden="true" /></Pressable></header>
    <div className="light-settings-body">
      {!light.reachable ? <p className="light-availability">This light is unreachable. Check its power and connection.</p>
        : !available && !pending ? <p className="light-availability">Controls are paused until the Hue bridge is live and ready.</p> : null}
      <div className="light-settings-basics">
        <div className="light-power"><span><Power aria-hidden="true" />Power</span><div role="group" aria-label="Light power">
          <Pressable disabled={!enabled} aria-pressed={draft.on} onClick={() => change({ on: true })}>On</Pressable>
          <Pressable disabled={!enabled} aria-pressed={!draft.on} onClick={() => change({ on: false })}>Off</Pressable></div></div>
        <label className="light-setting-range"><span>Brightness <output>{draft.brightnessPercent}%</output></span>
          <input type="range" aria-label="Brightness" min={1} max={100} value={Math.max(1, draft.brightnessPercent)} disabled={!enabled}
            onChange={event => change({ brightnessPercent: Number(event.target.value) })} /></label>
      </div>
      {(light.color || hasWhite) && <div className="light-color-settings">
        {light.color && hasWhite && <div className="light-mode-tabs" role="group" aria-label="Light appearance">
          <Pressable disabled={!enabled} aria-pressed={mode === "color"} onClick={() => { setMode("color"); change({ color: changes.color ?? light.color! }); }}>Color</Pressable>
          <Pressable disabled={!enabled} aria-pressed={mode === "white"} onClick={() => { setMode("white"); change({ colorTemperatureMirek: temperature }); }}>White</Pressable>
        </div>}
        {light.color && (!hasWhite || mode === "color") && <LightColorWheel color={draft.color!} disabled={!enabled} onChange={color => change({ color })} />}
        {hasWhite && (!light.color || mode === "white") && <div className="light-white-settings">
          <div className="light-white-preview" aria-hidden="true" style={{ background: `linear-gradient(110deg, #deefff, #ffe2b5, #ffb95a)` }} />
          <label className="light-setting-range"><span>White warmth</span><input type="range" aria-label="White warmth" min={minimum} max={maximum} value={temperature} disabled={!enabled}
            onChange={event => change({ colorTemperatureMirek: Number(event.target.value) })} /><span className="light-range-ends"><small>Cool daylight</small><small>Warm glow</small></span></label>
        </div>}
      </div>}
    </div>
    <footer><p>{result === "error" ? <span role="alert">Could not confirm the change. Your settings are still here; try again or refresh Hue.</span>
      : <span role="status">{pending ? "Sending to your light…" : result === "applied" ? "Applied" : dirty ? "Ready to apply" : "Adjust the settings, then tap Apply."}</span>}</p>
      <Pressable className="primary-button" disabled={!enabled || !dirty} onClick={() => void apply()}>{pending ? "Applying…" : "Apply changes"}</Pressable></footer>
  </dialog>;
}
