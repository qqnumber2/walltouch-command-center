import type { ModuleId } from "../../../shared/navigation";
import type { WallTouchSnapshot } from "../../../shared/contracts";
import type { HueCommand } from "../../../shared/hue";
import type { SpotifyCommand } from "../../../shared/spotify";

export type VoiceIntent = { kind: "google" | "alexa"; query: string } | { kind: "navigate"; route: ModuleId } | { kind: "time" | "weather" | "refresh-weather" | "blackout" | "stop" | "unknown" | "conversation" } | { kind: "clarify"; message: string } | { kind: "hue"; command: HueCommand } | { kind: "spotify"; command: SpotifyCommand };
const normalize = (text: string) => text.toLowerCase().replace(/[’]/g, "").replace(/[’']/g, "").replace(/[.,!?]/g, "").trim().replace(/\s+/g, " ");
const routes: Record<string, ModuleId> = { home: "today", spotify: "media", music: "media", calendar: "calendar", tasks: "tasks", "to do list": "tasks", "todo list": "tasks", board: "board", "drawing board": "board", settings: "settings", lights: "home-control", hue: "home-control", robinhood: "robinhood", portfolio: "robinhood", photos: "photos", news: "news", recipes: "recipes", "ask ai": "chatgpt" };
function relativeBrightness(text: string): { target: string; change: number } | undefined {
  // All forms capture the full target so a partial room name never selects a device.
  const location = text.match(/^make it (?:(?:a little|a bit|slightly) )?(brighter|darker|dimmer) (?:in )?(?:the )?(.+)$/);
  if (location) return { target: location[2], change: location[1] === "brighter" ? 10 : -10 };
  const complaint = text.match(/^(?:its|it is) too (bright|dark|dim) (?:in )?(?:the )?(.+)$/);
  if (complaint) return { target: complaint[2], change: complaint[1] === "bright" ? -10 : 10 };
  const targetFirst = text.match(/^make (?:the )?(.+?) (?:(?:a little|a bit|slightly) )?(brighter|darker|dimmer)$/);
  if (targetFirst) return { target: targetFirst[1], change: targetFirst[2] === "brighter" ? 10 : -10 };
  const adjust = text.match(/^(dim|brighten) (?:the )?(.+?)(?: a little| a bit| slightly)?$/);
  if (adjust) return { target: adjust[2], change: adjust[1] === "brighten" ? 10 : -10 };
}

export function parseVoiceCommand(raw: string, snapshot: WallTouchSnapshot): VoiceIntent {
  let text = normalize(raw).replace(/^(hey )?jarvis\s+/, "").replace(/^(?:can|could|would|will) you (?:please )?/, "").replace(/^please /, "").replace(/ please$/, "");
  // Keep punctuation, capitalization and numbers significant in an explicit search.
  const search = raw.trim().replace(/^(?:(?:hey|hi)\s+)?jarvis\b[\s,.:;!?-]*/i, "").replace(/^(?:(?:can|could|would|will) you\s+)?(?:please\s+)?/i, "").match(/^(?:google(?: search)?(?: for)?|search (?:google|the web)(?: for)?|look up)\s+(.+)$/i);
  if (search) return { kind: "google", query: search[1].trim() };
  const clarify: VoiceIntent = { kind: "clarify", message: "Please give me one clear command for lights, music, weather or a WallTouch page. You can also ask a general question." };
  if (/^(?:dont|do not|never)\b/.test(text) || /^(?:turn|set|open|show|play|pause|activate|switch)\b.*\b(?:and|then)\b/.test(text)) return clarify;
  const alexa = text.match(/^(?:ask alexa to |tell alexa to |run (?:the )?alexa routine )(.+)$/)?.[1];
  const namedRoutine = text.match(/^(?:start|run|trigger) (?:my |the )?(.+?) (?:alexa )?routine$/)?.[1];
  const routine = alexa ?? namedRoutine;
  if (routine) return { kind: "alexa", query: routine };
  if (/^(?:start|open) (?:a |the )?(?:conversation|voice conversation|chatgpt voice)$/.test(text) || /^(?:talk|speak) (?:to|with) chatgpt$/.test(text)) return { kind: "conversation" };
  text = text.replace(/^switch /, "turn ").replace(/^turn (on|off) (?:the )?(.+)$/, "turn $2 $1").replace(/^turn the /, "turn ");
  if (/^(stop listening|microphone off|stop)$/.test(text)) return { kind: "stop" };
  if (/^(what time is it|whats the time|tell me the time)$/.test(text)) return { kind: "time" };
  if (/^(whats the weather|what is the weather|hows the weather|weather|weather report)$/.test(text)) return { kind: "weather" };
  if (/^(refresh|update) (the )?weather$/.test(text)) return { kind: "refresh-weather" };
  if (/^(monitor blackout|screen blackout|black out the screen)$/.test(text)) return { kind: "blackout" };
  if (/^(go home|home)$/.test(text)) return { kind: "navigate", route: "today" };
  const open = text.match(/^(?:open|show me|show|go to|take me to)(?: the| my)? (.+)$/)?.[1];
  if (open && routes[open]) return { kind: "navigate", route: routes[open] };
  if (/^(play|resume) (the )?music$/.test(text)) return { kind: "spotify", command: { kind: "play" } };
  if (/^(pause|stop) (the )?music$/.test(text)) return { kind: "spotify", command: { kind: "pause" } };
  if (/^(next song|next track|skip song|skip this song|skip this track|skip the song)$/.test(text)) return { kind: "spotify", command: { kind: "next" } };
  if (/^(previous song|previous track)$/.test(text)) return { kind: "spotify", command: { kind: "previous" } };
  const volume = text.match(/^(?:set )?(?:music )?volume(?: to)? (\d{1,3})(?: percent|%)?$/);
  if (volume && Number(volume[1]) <= 100) return { kind: "spotify", command: { kind: "volume", volumePercent: Number(volume[1]) } };
  if (/^(turn (all |the )?lights off|turn off (all |the )?lights|all lights off|turn all off)$/.test(text)) return { kind: "hue", command: { kind: "all-off" } };
  const sceneName = text.match(/^(?:activate|set|use) (?:the )?scene (.+)$/)?.[1];
  const scenes = snapshot.smartHome.scenes.filter(scene => normalize(scene.name) === sceneName);
  if (scenes.length === 1) return { kind: "hue", command: { kind: "activate-scene", sceneId: scenes[0].id } };
  if (sceneName) return { kind: "clarify", message: scenes.length > 1 ? "More than one scene has that name. Choose the scene in Lights." : "I couldn't find that scene. Use a scene name from Lights." };
  const tens: Record<string, number> = { twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };
  const units = "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split(" ");
  text = text.replace(/\b(one hundred|[a-z]+(?:[- ][a-z]+)?) (percent)$/, (original, numeral: string) => {
    const direct = (value: string): number | undefined => value === "one hundred" ? 100 : tens[value] ?? (units.includes(value) ? units.indexOf(value) : undefined);
    const [first, second] = numeral.split(/[- ]/);
    if (second && tens[first] !== undefined && units.indexOf(second) > 0 && units.indexOf(second) < 10) return `${tens[first] + units.indexOf(second)} percent`;
    if (direct(numeral) !== undefined) return `${direct(numeral)} percent`;
    if (second && direct(second) !== undefined) return `${first} ${direct(second)} percent`;
    return original;
  });
  const roomSwitch = text.match(/^turn (.+) (on|off)$/);
  const brightness = text.match(/^(?:set )?(.+?) brightness(?: to)? (\d{1,3})(?: percent|%)?$/);
  const target = roomSwitch?.[1] ?? brightness?.[1];
  const dim = !brightness && text.match(/^(?:dim|set|brighten) (?:the )?(.+?) to (\d{1,3})(?: percent|%)?$/);
  const relative = !roomSwitch && !brightness && !dim ? relativeBrightness(text) : undefined;
  const requested = (target ?? (dim ? dim[1] : relative?.target) ?? "").replace(/^the /, "").replace(/^lights? in (?:the )?/, "");
  const matches = (name: string) => normalize(name) === requested || normalize(name) === requested?.replace(/ lights?$/, "");
  const rooms = [...snapshot.smartHome.rooms, ...snapshot.smartHome.zones].filter(room => matches(room.name));
  const lights = snapshot.smartHome.lights.filter(light => matches(light.name));
  let percent = brightness ? Number(brightness[2]) : dim ? Number(dim[2]) : undefined;
  if (requested && rooms.length + lights.length > 1) return { kind: "clarify", message: "That name matches more than one Hue light or area. Try its full name." };
  if (relative) {
    const device = lights[0] ?? rooms[0];
    if (!device) return { kind: "clarify", message: "Which room or light? Say its name as it appears in Lights." };
    if (device.brightnessPercent === undefined) return { kind: "clarify", message: "I don't have its current brightness. What percentage would you like?" };
    percent = Math.max(1, Math.min(100, device.brightnessPercent + relative.change));
  }
  if (lights.length === 1) {
    if (roomSwitch) return { kind: "hue", command: { kind: "set-light", lightId: lights[0].id, on: roomSwitch[2] === "on" } };
    if (percent !== undefined && percent >= 1 && percent <= 100) return { kind: "hue", command: { kind: "set-light", lightId: lights[0].id, brightnessPercent: percent } };
  }
  if (rooms.length === 1 && rooms[0].groupedLightId) {
    if (roomSwitch) return { kind: "hue", command: { kind: "set-group", groupId: rooms[0].id, on: roomSwitch[2] === "on" } };
    if (percent !== undefined && percent >= 1 && percent <= 100) return { kind: "hue", command: { kind: "set-group", groupId: rooms[0].id, brightnessPercent: percent } };
  }
  if (relative) return clarify;
  if (/^(?:turn|set|open|show|go to|take me to|activate|play|pause|resume|skip|delete|buy|sell|volume|stop|dim|brighten|increase|decrease|refresh|update|use)\b/.test(text)) return clarify;
  return { kind: "unknown" };
}

export async function executeVoiceCommand(text: string, options: { snapshot: WallTouchSnapshot; navigate: (route: ModuleId) => void | Promise<void>; hue: (command: HueCommand) => Promise<void>; spotify: (command: SpotifyCommand) => Promise<void>; refreshWeather: () => Promise<void>; blackout: () => void; stop: () => void }): Promise<string> {
  const intent = parseVoiceCommand(text, options.snapshot);
  switch (intent.kind) {
    case "google": case "alexa": throw new Error("This command needs the connected JARVIS service.");
    case "clarify": return intent.message;
    case "conversation": return "Opening ChatGPT Voice.";
    case "navigate": await options.navigate(intent.route); return `Opened ${intent.route === "today" ? "Home" : intent.route === "media" ? "Spotify" : intent.route === "home-control" ? "Lights" : intent.route}.`;
    case "time": return `It is ${new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", timeZone: options.snapshot.today.timeZone }).format(new Date())}.`;
    case "weather": {
      const weather = options.snapshot.today.weather;
      if (!weather) return "Weather is unavailable. Choose your location in Weather.";
      return `${weather.stale ? "The cached forecast says" : "The weather is"} ${Math.round(weather.temperatureF)} degrees Fahrenheit in ${weather.locationLabel}.${weather.uvIndexMax == null ? "" : ` Today's peak UV index is ${weather.uvIndexMax.toFixed(1)}.`}`;
    }
    case "refresh-weather": await options.refreshWeather(); return "Weather updated.";
    case "hue": {
      if (options.snapshot.connections.hue.state !== "live") throw new Error("Connect Hue in Settings first.");
      const command = intent.command;
      await options.hue(command);
      if (command.kind === "all-off") return "The lights are off.";
      if (command.kind === "set-group" || command.kind === "set-light") {
        const target = command.kind === "set-light" ? options.snapshot.smartHome.lights.find(light => light.id === command.lightId)
          : [...options.snapshot.smartHome.rooms, ...options.snapshot.smartHome.zones].find(group => group.id === command.groupId);
        const name = target?.name ?? "The lights";
        return command.brightnessPercent === undefined ? `${name} is ${command.on ? "on" : "off"}.` : `I've set ${name} to ${command.brightnessPercent} percent.`;
      }
      const scene = command.kind === "activate-scene" && options.snapshot.smartHome.scenes.find(item => item.id === command.sceneId);
      return scene ? `${scene.name} is on.` : "Done.";
    }
    case "spotify": if (options.snapshot.connections.spotify.state !== "live") throw new Error("Connect Spotify and select a playback device first."); await options.spotify(intent.command); return "Spotify confirmed the music command.";
    case "blackout": options.stop(); options.blackout(); return "Screen blacked out. Touch to wake.";
    case "stop": options.stop(); return "Microphone off.";
    case "unknown": return "I don't recognize that command yet. Try an example below, or send your question to Ask AI.";
  }
}
