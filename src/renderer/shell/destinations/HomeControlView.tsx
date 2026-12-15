import { House, LampDesk, Lightbulb, Power } from "lucide-react";
import { useMemo, useRef, useState, type FormEvent, type JSX, type KeyboardEvent, type PointerEvent } from "react";
import type { ConnectionSnapshot, SmartHomeSnapshot } from "../../../shared/contracts";
import type { HueCommand } from "../../../shared/hue";
import { Pressable } from "../../shared/interaction/Pressable";
import { HueMoodPanel } from "./HueMoodPanel";
import { LightSettingsDialog } from "./LightSettingsDialog";
import { xyToCss } from "./lightColor";
import { HueScenePreview } from "./HueScenePreview";
import "./home-controls.css";

type SmartHomeGroup = SmartHomeSnapshot["rooms"][number];
type SmartHomeLight = SmartHomeSnapshot["lights"][number];

export interface HomeControlViewProps {
  readonly snapshot: SmartHomeSnapshot;
  readonly connection: ConnectionSnapshot["hue"];
  readonly onNavigate: (id: "settings") => void | Promise<void>;
  readonly onCommand: (command: HueCommand) => Promise<void>;
  readonly onRefresh?: () => Promise<void>;
}

type PendingEntry = Readonly<{ token: number; command: HueCommand }>;

const frequentControlStyle = { minHeight: 72, minWidth: 72 } as const;
function commandKey(command: HueCommand): string {
  switch (command.kind) {
    case "set-light": return `light:${command.lightId}`;
    case "set-group": return `group:${command.groupId}`;
    case "apply-mood": return `mood:${command.groupId}`;
    case "activate-scene": return `scene:${command.sceneId}`;
    case "all-off": return "all-off";
  }
}

function groupState(group: SmartHomeGroup, lights: readonly SmartHomeLight[]): { reachable: boolean; on: boolean; brightnessPercent: number } {
  const members = group.lightIds.flatMap((id) => {
    const light = lights.find((candidate) => candidate.id === id);
    return light ? [light] : [];
  });
  const reachable = group.reachable ?? members.some((light) => light.reachable);
  const on = group.on ?? members.some((light) => light.on);
  const brightnessPercent = group.brightnessPercent ?? (members.length === 0
    ? 0
    : Math.round(members.reduce((sum, light) => sum + light.brightnessPercent, 0) / members.length));
  return { reachable, on, brightnessPercent };
}

function pendingLight(light: SmartHomeLight, pending: readonly HueCommand[], allOffPending: boolean): SmartHomeLight {
  const mutation = [...pending].reverse().find((command): command is Extract<HueCommand, { kind: "set-light" }> => command.kind === "set-light" && command.lightId === light.id);
  if (!mutation && !allOffPending) return light;
  return {
    ...light,
    on: allOffPending ? false : mutation?.on ?? light.on,
    brightnessPercent: mutation?.brightnessPercent ?? light.brightnessPercent,
    colorTemperatureMirek: mutation?.colorTemperatureMirek ?? light.colorTemperatureMirek,
    color: mutation?.color ?? light.color
  };
}

function pendingGroup(group: SmartHomeGroup, pending: readonly HueCommand[], allOffPending: boolean): SmartHomeGroup {
  const mutation = [...pending].reverse().find((command): command is Extract<HueCommand, { kind: "set-group" }> => command.kind === "set-group" && command.groupId === group.id);
  if (!mutation && !allOffPending) return group;
  return {
    ...group,
    on: allOffPending ? false : mutation?.on ?? group.on,
    brightnessPercent: mutation?.brightnessPercent ?? group.brightnessPercent
  };
}

function failureCopy(command: HueCommand): string {
  if (command.kind === "set-light") return "Could not confirm the light change. Refresh Hue to check its current state.";
  if (command.kind === "activate-scene") return "Could not confirm the scene. Refresh Hue to check its current state.";
  return "Could not confirm the home change. Refresh Hue to check its current state.";
}

function statusForLight(light: SmartHomeLight, pending: boolean): string {
  const reachability = light.reachable ? "" : "Unreachable · ";
  return `${reachability}${light.on ? "On" : "Off"} · ${light.brightnessPercent}%${pending ? " · Sending…" : ""}`;
}

export function HomeControlView({ snapshot, connection, onNavigate, onCommand, onRefresh }: HomeControlViewProps): JSX.Element {
  const hasInventory = snapshot.bridges.length + snapshot.rooms.length + snapshot.zones.length + snapshot.lights.length + snapshot.scenes.length > 0;
  const showSetup = !hasInventory && (connection.state === "disconnected" || connection.state === "needs-action");
  const [moodBusy, setMoodBusy] = useState(false);
  const [section, setSection] = useState<"Lights" | "Rooms" | "Moods" | "Scenes">("Lights");
  const [selectedLightId, setSelectedLightId] = useState<string | null>(null);
  const pendingKeys = useRef(new Set<string>());
  const [groupFilter, setGroupFilter] = useState("");
  const [lightSearch, setLightSearch] = useState("");
  const selectGroup = (id: string): void => { setGroupFilter(id); setLightSearch(""); };
  const [refreshing, setRefreshing] = useState(false);
  const refreshPending = useRef(false);
  const canControl = connection.state === "live" && !moodBusy && !refreshing;
  const [pending, setPending] = useState<Record<string, PendingEntry>>({});
  const [brightnessDrafts, setBrightnessDrafts] = useState<Record<string, number>>({});
  const [error, setError] = useState<string | null>(null);
  const commandToken = useRef(0);
  const gestureCommits = useRef(new Map<string, number>());
  const dirtyGestures = useRef(new Set<string>());
  const pendingCommands = useMemo(() => Object.values(pending).map(({ command }) => command), [pending]);
  const allOffPending = pending["all-off"] !== undefined;
  const optimisticLights = useMemo(
    () => snapshot.lights.map((light) => pendingLight(light, pendingCommands, allOffPending)),
    [allOffPending, pendingCommands, snapshot.lights]
  );
  const optimisticRooms = useMemo(
    () => snapshot.rooms.map((group) => pendingGroup(group, pendingCommands, allOffPending)),
    [allOffPending, pendingCommands, snapshot.rooms]
  );
  const optimisticZones = useMemo(
    () => snapshot.zones.map((group) => pendingGroup(group, pendingCommands, allOffPending)),
    [allOffPending, pendingCommands, snapshot.zones]
  );
  const selectedGroup = [...snapshot.rooms, ...snapshot.zones].find(group => group.id === groupFilter);
  const visibleLights = optimisticLights.filter(light => (!selectedGroup || selectedGroup.lightIds.includes(light.id)) && light.name.toLocaleLowerCase().includes(lightSearch.trim().toLocaleLowerCase()))
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base", numeric: true }) || a.id.localeCompare(b.id));
  const visibleScenes = snapshot.scenes.filter(scene => !selectedGroup || (scene.groupId ?? scene.roomId) === selectedGroup.id);

  const clearSettledDraft = (command: HueCommand): void => {
    if (command.kind === "set-group" && command.brightnessPercent !== undefined) {
      setBrightnessDrafts((current) => withoutKey(current, `group-brightness:${command.groupId}`));
    }
  };

  const send = async (command: HueCommand): Promise<boolean> => {
    const key = commandKey(command);
    if (!canControl || pendingKeys.current.has(key)) return false;
    pendingKeys.current.add(key);
    const token = ++commandToken.current;
    setError(null);
    setPending(current => ({ ...current, [key]: { token, command } }));
    try {
      await onCommand(command);
      return true;
    } catch {
      setError(failureCopy(command));
      return false;
    } finally {
      clearSettledDraft(command);
      pendingKeys.current.delete(key);
      setPending(current => {
        if (current[key]?.token !== token) return current;
        const next = { ...current }; delete next[key]; return next;
      });
    }
  };

  const refresh = async (): Promise<void> => {
    if (!onRefresh || refreshPending.current) return;
    refreshPending.current = true;
    setRefreshing(true);
    setError(null);
    try { await onRefresh(); }
    catch { setError("Hue could not be refreshed. Check that the bridge is powered on and on the same network, then try again."); }
    finally { refreshPending.current = false; setRefreshing(false); }
  };

  const updateDraft = (key: string, event: FormEvent<HTMLInputElement>): void => {
    const value = Number(event.currentTarget.value);
    dirtyGestures.current.add(key);
    setBrightnessDrafts((current) => ({ ...current, [key]: value }));
  };

  const commitRange = (gestureKey: string, value: number, command: HueCommand): void => {
    if (!dirtyGestures.current.has(gestureKey)) return;
    if (gestureCommits.current.get(gestureKey) === value) return;
    dirtyGestures.current.delete(gestureKey);
    gestureCommits.current.set(gestureKey, value);
    send(command);
  };

  const clearGesture = (gestureKey: string): void => {
    dirtyGestures.current.delete(gestureKey);
    gestureCommits.current.delete(gestureKey);
  };

  const cancelRange = (gestureKey: string): void => {
    clearGesture(gestureKey);
    setBrightnessDrafts((current) => withoutKey(current, gestureKey));
  };

  if (showSetup) {
    return <section className="stage-destination home-control-view home-control-disconnected" aria-labelledby="home-destination-heading" data-stage-destination="home-control">
      <div className="stage-destination-heading">
        <span className="kicker">HOUSEHOLD CONTROL</span>
        <h1 id="home-destination-heading">Home controls</h1>
      </div>
      <div className="home-control-empty-art" aria-hidden="true"><House /></div>
      <p className="stage-destination-status">Philips Hue is not connected yet.</p>
      <div className="stage-destination-metrics" aria-label="Home inventory"><span>{`${snapshot.rooms.length} rooms`}</span><span>{`${snapshot.scenes.length} scenes`}</span></div>
      <p>Connect a bridge in WallTouch Settings to bring rooms, lights, and scenes onto this screen.</p>
      <Pressable className="primary-button" onClick={() => void onNavigate("settings")}>Set up Home controls</Pressable>
    </section>;
  }

  const renderGroup = (group: SmartHomeGroup, kind: "room" | "zone") => {
    const state = groupState(group, optimisticLights);
    const pendingKey = `group:${group.id}`;
    const busy = pending[pendingKey] !== undefined || allOffPending;
    const hasGroupEndpoint = group.groupedLightId !== undefined;
    const brightnessKey = `group-brightness:${group.id}`;
    const draft = brightnessDrafts[brightnessKey] ?? state.brightnessPercent;
    const label = kind === "room" ? "Room" : "Zone";
    return <article className="home-group-tile" data-group-kind={kind} data-reachable={state.reachable} key={group.id}>
      <Pressable
        className="home-group-toggle"
        aria-label={`Turn ${group.name} ${state.on ? "off" : "on"}`}
        aria-pressed={state.on}
        disabled={!canControl || !state.reachable || !hasGroupEndpoint || busy}
        onClick={() => send({ kind: "set-group", groupId: group.id, on: !state.on })}
      >
        <span className="home-control-icon" aria-hidden="true">{kind === "room" ? <House /> : <LampDesk />}</span>
        <span className="home-control-copy"><small>{label}</small><strong>{group.name}</strong><span>{state.reachable ? `${state.on ? "On" : "Off"} · ${state.brightnessPercent}% · ${group.lightIds.length} lights${hasGroupEndpoint ? "" : " · Group control unavailable"}` : "Unreachable"}{busy ? " · Sending…" : ""}</span></span>
        <Power aria-hidden="true" />
      </Pressable>
      <label className="home-range-row">
        <span>{group.name} brightness <output>{draft}%</output></span>
        <input
          aria-label={`${group.name} brightness`}
          type="range"
          min="1"
          max="100"
          value={draft}
          disabled={!canControl || !state.reachable || !hasGroupEndpoint || busy}
          style={frequentControlStyle}
          onPointerDown={() => clearGesture(brightnessKey)}
          onPointerCancel={() => cancelRange(brightnessKey)}
          onKeyDown={() => clearGesture(brightnessKey)}
          onInput={(event) => updateDraft(brightnessKey, event)}
          onPointerUp={(event: PointerEvent<HTMLInputElement>) => commitRange(brightnessKey, Number(event.currentTarget.value), { kind: "set-group", groupId: group.id, brightnessPercent: Number(event.currentTarget.value) })}
          onKeyUp={(event: KeyboardEvent<HTMLInputElement>) => commitRange(brightnessKey, Number(event.currentTarget.value), { kind: "set-group", groupId: group.id, brightnessPercent: Number(event.currentTarget.value) })}
          onBlur={(event) => commitRange(brightnessKey, Number(event.currentTarget.value), { kind: "set-group", groupId: group.id, brightnessPercent: Number(event.currentTarget.value) })}
        />
      </label>
    </article>;
  };

  const selectedLight = snapshot.lights.find(light => light.id === selectedLightId);
  const roomName = (light: SmartHomeLight): string => snapshot.rooms.find(room => room.lightIds.includes(light.id))?.name ?? "Ungrouped light";
  return <section className="stage-destination home-control-view home-control-compact" aria-labelledby="home-destination-heading" data-stage-destination="home-control">
    <header className="home-compact-heading">
      <div><h1 id="home-destination-heading">Home controls</h1><p>{snapshot.lights.length} lights · {homeConnectionLabel(connection.state)}</p></div>
      <div className="home-compact-actions">{onRefresh && <Pressable disabled={refreshing || moodBusy || pendingCommands.length > 0} onClick={() => void refresh()}>{refreshing ? "Refreshing Hue…" : "Refresh Hue"}</Pressable>}
        <Pressable className="home-all-off" disabled={!canControl || pendingCommands.length > 0} onClick={() => void send({ kind: "all-off" })} aria-label="Turn all lights off"><Power aria-hidden="true" />All off</Pressable></div>
    </header>
    {connection.state !== "live" && connection.message && <p role="status" className="home-compact-message">{connection.message}</p>}
    {error && <p className="home-command-error" role="alert">{error}</p>}
    <nav className="home-control-tabs" aria-label="Controls sections">{(["Lights", "Rooms", "Moods", "Scenes"] as const).map(name => <Pressable key={name}
      aria-pressed={section === name} disabled={moodBusy || pendingCommands.length > 0} onClick={() => setSection(name)}>{name}</Pressable>)}</nav>
    <div className="home-compact-filters">
      <label>Room or zone<select aria-label="Control room or zone" value={selectedGroup?.id ?? ""} disabled={moodBusy || pendingCommands.length > 0} onChange={event => selectGroup(event.target.value)}><option value="">All rooms and zones</option>{snapshot.rooms.map(group => <option key={group.id} value={group.id}>{group.name} · Room</option>)}{snapshot.zones.map(group => <option key={group.id} value={group.id}>{group.name} · Zone</option>)}</select></label>
      {section === "Lights" && <label>Find a light<input type="search" aria-label="Find a light" placeholder="Search lights" value={lightSearch} onChange={event => setLightSearch(event.target.value)} /></label>}
    </div>
    {section === "Lights" && <section aria-label="Lights" className="home-light-section">
      <p className="home-grid-hint">Tap a light to adjust it. All off turns off the entire home.</p>
      {visibleLights.length === 0 && <p className="home-control-empty">{lightSearch ? "No lights match that name in this selection." : "No lights in this room or zone yet."}</p>}
      <div className="home-lights-grid">{visibleLights.map(light => <Pressable key={light.id} className="home-light-tile" aria-label={`Edit ${light.name}`} aria-haspopup="dialog" data-on={light.on} data-reachable={light.reachable}
        onClick={() => setSelectedLightId(light.id)}><span className="home-light-tile-icon" style={{ color: light.on && light.color ? xyToCss(light.color) : undefined }}><Lightbulb aria-hidden="true" /></span>
        <strong>{light.name}</strong><small>{roomName(light)}</small><span className="home-light-tile-state">{statusForLight(light, pending[`light:${light.id}`] !== undefined || allOffPending)}</span></Pressable>)}</div>
    </section>}
    {section === "Rooms" && <section id="home-rooms" className="home-group-field" role="region" aria-label="Rooms and zones">
      {[...optimisticRooms.filter(group => !selectedGroup || group.id === selectedGroup.id).map(group => renderGroup(group, "room")), ...optimisticZones.filter(group => !selectedGroup || group.id === selectedGroup.id).map(group => renderGroup(group, "zone"))]}
    </section>}
    {section === "Moods" && <HueMoodPanel snapshot={snapshot} selectedGroupId={selectedGroup?.id ?? ""} onSelectGroup={selectGroup} available={connection.state === "live" && pendingCommands.length === 0 && !refreshing} onCommand={onCommand} onBusyChange={setMoodBusy} />}
    {section === "Scenes" && <section aria-label="Hue scenes">
      {visibleScenes.length === 0 && <p>No Hue scenes in this selection. Create a WallTouch mood, or create scenes in the Hue app.</p>}
      <div className="home-scene-list">{visibleScenes.map(scene => {
        const owner = [...snapshot.rooms, ...snapshot.zones].find(group => group.id === (scene.groupId ?? scene.roomId));
        const ownerReachable = owner ? groupState(owner, optimisticLights).reachable : true;
        const busy = pending[`scene:${scene.id}`] !== undefined;
        return <Pressable className="home-scene-action" key={scene.id} disabled={!canControl || !ownerReachable || busy} aria-label={`Activate ${scene.name}`} onClick={() => void send({ kind: "activate-scene", sceneId: scene.id })}><HueScenePreview scene={scene} /><span><strong>{scene.name}</strong><small>{owner?.name ?? "Whole home"}{busy ? " · Activating…" : ""}</small></span></Pressable>;
      })}</div>
    </section>}
    {selectedLight && <LightSettingsDialog key={selectedLight.id} light={selectedLight} room={roomName(selectedLight)} available={canControl && pendingCommands.length === 0} onApply={send} onClose={() => setSelectedLightId(null)} />}
  </section>;
}

function withoutKey(values: Record<string, number>, key: string): Record<string, number> {
  if (!(key in values)) return values;
  const next = { ...values };
  delete next[key];
  return next;
}

function homeConnectionLabel(state: ConnectionSnapshot["hue"]["state"]): string {
  switch (state) {
    case "live": return "Bridge live";
    case "stale": return "Cached · stale";
    case "offline": return "Cached · bridge offline";
    case "disconnected": return "Cached · bridge disconnected";
    case "connecting": return "Connecting · controls paused";
    case "needs-action": return "Needs attention · controls paused";
    case "error": return "Unavailable · controls paused";
  }
}
