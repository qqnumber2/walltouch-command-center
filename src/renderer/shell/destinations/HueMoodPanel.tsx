import { MoonStar, Palette, Plus, Save, Trash2 } from "lucide-react";
import { useEffect, useRef, useState, type CSSProperties, type JSX } from "react";
import { z } from "zod";
import type { SmartHomeSnapshot } from "../../../shared/contracts";
import type { HueCommand } from "../../../shared/hue";
import { Pressable } from "../../shared/interaction/Pressable";
import "./hue-moods.css";

export interface HueMoodPanelProps {
  readonly snapshot: SmartHomeSnapshot;
  readonly available: boolean;
  readonly onCommand: (command: HueCommand) => Promise<void>;
  readonly onBusyChange: (busy: boolean) => void;
  readonly initialGroupId?: string;
  readonly selectedGroupId?: string;
  readonly onSelectGroup?: (id: string) => void;
}

const colors = {
  coral: { css: "#f28b73", xy: { x: .56, y: .38 } },
  amber: { css: "#ffc477", xy: { x: .51, y: .414 } },
  rose: { css: "#ee90b7", xy: { x: .45, y: .24 } },
  violet: { css: "#b299ed", xy: { x: .26, y: .13 } },
  sky: { css: "#78b7ff", xy: { x: .18, y: .18 } },
  mint: { css: "#8cdbbf", xy: { x: .21, y: .5 } }
} as const;
type ColorName = keyof typeof colors;
const moodSchema = z.strictObject({
  id: z.string().min(1).max(80), name: z.string().trim().min(1).max(40),
  brightness: z.number().int().min(1).max(100),
  temperature: z.number().int().min(153).max(500),
  groupId: z.string().min(1).max(100).optional(),
  colors: z.array(z.enum(["coral", "amber", "rose", "violet", "sky", "mint"])).max(3)
});
type Mood = z.infer<typeof moodSchema>;
const storageKey = "walltouch.hue-moods.v1";
const presets: readonly Mood[] = [
  { id: "relax", name: "Relax", brightness: 40, temperature: 450, colors: [] },
  { id: "sunset", name: "Sunset", brightness: 55, temperature: 450, colors: ["coral", "amber", "rose"] },
  { id: "ocean", name: "Ocean", brightness: 50, temperature: 300, colors: ["sky", "mint", "violet"] },
  { id: "focus", name: "Focus", brightness: 90, temperature: 250, colors: [] },
  { id: "night", name: "Night", brightness: 12, temperature: 500, colors: ["amber"] }
];

function readMoods(): Mood[] {
  try {
    return z.strictObject({ version: z.literal(1), moods: z.array(moodSchema).max(24) })
      .parse(JSON.parse(localStorage.getItem(storageKey) ?? "null")).moods;
  } catch { return []; }
}

function lightCommand(light: SmartHomeSnapshot["lights"][number], mood: Mood, index: number): Extract<HueCommand, { kind: "set-light" }> {
  const tint = mood.colors.length ? colors[mood.colors[index % mood.colors.length]!] : undefined;
  const minimum = light.minimumColorTemperatureMirek;
  const maximum = light.maximumColorTemperatureMirek;
  const color = tint && light.color ? { color: tint.xy } :
    minimum !== undefined && maximum !== undefined ? {
      colorTemperatureMirek: Math.max(Math.min(minimum, maximum), Math.min(Math.max(minimum, maximum), mood.temperature))
    } : light.color ? { color: { x: .46, y: .41 } } : {};
  return { kind: "set-light", lightId: light.id, on: true, brightnessPercent: mood.brightness, ...color };
}

export function HueMoodPanel({ snapshot, available, onCommand, onBusyChange, initialGroupId, selectedGroupId, onSelectGroup }: HueMoodPanelProps): JSX.Element {
  const [saved, setSaved] = useState(readMoods);
  const [mood, setMood] = useState<Mood>(presets[0]!);
  const [localGroupId, setLocalGroupId] = useState(initialGroupId ?? "");
  const groupId = selectedGroupId ?? localGroupId;
  const setGroupId = (id: string) => { setLocalGroupId(id); onSelectGroup?.(id); };
  const [customize, setCustomize] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const inFlight = useRef(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; onBusyChange(false); };
  }, [onBusyChange]);
  const groups = [...snapshot.rooms, ...snapshot.zones];
  const group = groups.find(candidate => candidate.id === groupId);
  const members = group ? snapshot.lights.filter(light => group.lightIds.includes(light.id)) : [];
  const reachable = members.filter(light => light.reachable);
  const skipped = members.length - reachable.length;
  let colorIndex = 0;
  const lightCommands = reachable.map(light => lightCommand(light, mood, light.color ? colorIndex++ : 0));
  const firstColor = lightCommands[0];
  const uniformColor = lightCommands.every(command =>
    command.colorTemperatureMirek === firstColor?.colorTemperatureMirek
    && command.color?.x === firstColor?.color?.x && command.color?.y === firstColor?.color?.y);
  const choose = (next: Mood): void => {
    setMood(next); setCustomize(saved.some(item => item.id === next.id)); setMessage(null); setError(null);
    if (next.groupId) {
      setGroupId(groups.some(item => item.id === next.groupId) ? next.groupId : "");
      if (!groups.some(item => item.id === next.groupId)) setMessage("This mood's room is no longer available. Choose a room before applying it.");
    }
  };
  const newMood = (): void => { setMood({ ...presets[0]!, id: "draft", name: "" }); setCustomize(true); setMessage(null); setError(null); };
  const persist = (next: Mood[]): boolean => {
    try {
      localStorage.setItem(storageKey, JSON.stringify({ version: 1, moods: next }));
      setSaved(next);
      return true;
    } catch { setError("This mood could not be saved. Your existing saved moods have not changed."); return false; }
  };
  const save = (asNew = false): boolean => {
    const parsed = moodSchema.safeParse({ ...mood, groupId: group?.id, id: !asNew && mood.id.startsWith("saved-") ? mood.id : `saved-${crypto.randomUUID()}` });
    if (!parsed.success) { setError("Give your mood a name (up to 40 characters)."); return false; }
    const existing = saved.some(item => item.id === parsed.data.id);
    if (saved.some(item => item.id !== parsed.data.id && item.name.toLocaleLowerCase() === parsed.data.name.toLocaleLowerCase())) { setError("A saved mood already has that name. Choose a different name."); return false; }
    if (!existing && saved.length >= 24) { setError("You have 24 saved moods. Remove one before saving another."); return false; }
    if (persist(existing ? saved.map(item => item.id === parsed.data.id ? parsed.data : item) : [...saved, parsed.data])) {
      setMood(parsed.data); setError(null); setMessage(`Saved ${parsed.data.name}. Your lights have not changed.`);
      return true;
    }
    return false;
  };
  const apply = async (): Promise<void> => {
    if (inFlight.current || !available || !group || !reachable.length) return;
    inFlight.current = true; setBusy(true); onBusyChange(true); setError(null);
    setMessage(`Applying ${mood.name} to ${group.name}…`);
    try {
      if (group.groupedLightId && uniformColor) {
        await onCommand({ kind: "set-group", groupId: group.id, on: true, brightnessPercent: mood.brightness,
          ...(firstColor?.color ? { color: firstColor.color } : {}),
          ...(firstColor?.colorTemperatureMirek !== undefined ? { colorTemperatureMirek: firstColor.colorTemperatureMirek } : {})
        });
      } else {
        await onCommand({ kind: "apply-mood", groupId: group.id, lights: lightCommands.map(command => ({
          lightId: command.lightId, on: command.on, brightnessPercent: command.brightnessPercent,
          ...(command.color ? { color: command.color } : {}),
          ...(command.colorTemperatureMirek !== undefined ? { colorTemperatureMirek: command.colorTemperatureMirek } : {})
        })) });
      }
      if (mounted.current) setMessage(`Applied ${mood.name} to ${reachable.length} lights in ${group.name}.`);
    } catch {
      if (mounted.current) {
        setMessage(null);
        setError(`Could not confirm the group change for ${group.name}. Some lights may already have changed. Refresh Hue before trying again.`);
      }
    } finally {
      inFlight.current = false;
      if (mounted.current) { setBusy(false); onBusyChange(false); }
    }
  };
  const preview = mood.colors.length ? mood.colors.map(color => colors[color].css) : ["#ffe1ad", "#fff2d5"];
  return <section className="hue-mood-panel" aria-labelledby="hue-mood-heading" aria-busy={busy}>
    <header className="hue-mood-heading"><MoonStar aria-hidden="true" /><div><span className="kicker">YOUR LIGHTING THEMES</span><h2 id="hue-mood-heading">Mood lighting</h2><p>Choose a look, select its room, then apply. Save your own looks here.</p></div><Pressable disabled={busy} onClick={newMood}><Plus aria-hidden="true" />New mood</Pressable></header>
    <div className="hue-mood-presets" aria-label="Mood presets">{[...presets, ...saved].map(item => <Pressable key={item.id} aria-label={item.name} aria-pressed={mood.id === item.id} disabled={busy} onClick={() => choose(item)} style={{ "--mood-colors": `linear-gradient(120deg, ${(item.colors.length ? item.colors.map(color => colors[color].css) : ["#ffe1ad", "#fff2d5"]).join(", ")}${item.colors.length === 1 ? `, ${colors[item.colors[0]!].css}` : ""})` } as CSSProperties}><span className="hue-mood-glow" aria-hidden="true" /><strong>{item.name}</strong><small>{item.brightness}%</small></Pressable>)}</div>
    <div className="hue-mood-controls">
      <label>Room or zone<select aria-label="Mood room or zone" value={group?.id ?? ""} disabled={busy} onChange={event => { setGroupId(event.target.value); setMessage(null); setError(null); }}><option value="">Choose a room or zone</option>{groups.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
      <label>Brightness <output>{mood.brightness}%</output><input type="range" aria-label="Mood brightness" min="1" max="100" value={mood.brightness} disabled={busy} onChange={event => setMood({ ...mood, brightness: Number(event.target.value) })} /></label>
      <Pressable className="primary-button" disabled={!available || busy || !reachable.length || !mood.name.trim()} onClick={() => void apply()}>{busy ? "Applying mood…" : "Apply mood"}</Pressable>
      <Pressable className="hue-mood-customize" disabled={busy} aria-expanded={customize} onClick={() => setCustomize(!customize)}><Palette aria-hidden="true" />Customize mood</Pressable>
    </div>
    {!groups.length && <p>Create a room or zone on your Hue bridge, then refresh Home controls to choose its lights.</p>}
    {groups.length > 0 && !group && <p className="hue-mood-note">Choose a room or zone to enable Apply. Selecting a palette does not change the lights.</p>}
    {group && <p className="hue-mood-note">{reachable.length} available lights{skipped ? ` · ${skipped} unreachable light${skipped === 1 ? "" : "s"}${group.groupedLightId && uniformColor ? "" : " skipped"}` : ""}. White-only bulbs use a matching white temperature when supported. This mood applies together as one room or zone change.</p>}
    {!available && !busy && <p className="hue-mood-note">{snapshot.bridges.length ? "Mood controls are paused until the bridge is live and other commands finish." : "Connect Hue to apply a mood."}</p>}
    {customize && <div className="hue-mood-editor">
      <label>Mood name<input aria-label="Mood name" type="text" maxLength={40} value={mood.name} disabled={busy} onChange={event => setMood({ ...mood, name: event.target.value })} /></label>
      <div className="hue-mood-palette" role="group" aria-label="Mood colors"><span>Pick up to 3 colors, spread across the room</span><div><Pressable disabled={busy} aria-pressed={mood.colors.length === 0 && mood.temperature === 450} onClick={() => setMood({ ...mood, temperature: 450, colors: [] })}>Warm white</Pressable>{(Object.keys(colors) as ColorName[]).map(color => <Pressable key={color} disabled={busy || (!mood.colors.includes(color) && mood.colors.length >= 3)} aria-label={`Mood color ${color}`} aria-pressed={mood.colors.includes(color)} onClick={() => setMood({ ...mood, colors: mood.colors.includes(color) ? mood.colors.filter(item => item !== color) : [...mood.colors, color] })}><span style={{ background: colors[color].css }} aria-hidden="true" />{color}</Pressable>)}</div></div>
      <div className="hue-mood-preview" aria-label="Mood palette preview" style={{ background: `linear-gradient(100deg, ${preview.join(", ")}${preview.length === 1 ? `, ${preview[0]}` : ""})`, opacity: .3 + mood.brightness / 150 }} />
      <div className="hue-mood-save-actions">
        <Pressable disabled={busy || !mood.name.trim()} onClick={() => save()}><Save aria-hidden="true" />Save mood</Pressable>
        <Pressable className="primary-button" disabled={busy || !available || !reachable.length || !mood.name.trim()} onClick={() => { if (save()) void apply(); }}>Save &amp; apply</Pressable>
        {saved.some(item => item.id === mood.id) && <><Pressable disabled={busy || !mood.name.trim()} onClick={() => save(true)}>Save as new</Pressable><Pressable disabled={busy} onClick={() => { if (persist(saved.filter(item => item.id !== mood.id))) choose(presets[0]!); }}><Trash2 aria-hidden="true" />Remove saved mood</Pressable></>}
      </div>
      <p>{saved.some(item => item.id === mood.id) ? "Save updates this mood. Give it a different name and choose Save as new to keep both." : "Save keeps this mood and its room on this WallTouch device."} Save &amp; apply also changes the lights. These saved moods are separate from scenes in the Hue app.</p>
    </div>}
    {message && <p role="status" className="hue-mood-result">{message}</p>}
    {error && <p role="alert" className="home-command-error">{error}</p>}
  </section>;
}
