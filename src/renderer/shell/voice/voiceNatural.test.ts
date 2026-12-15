// @vitest-environment node
import { todayProofSnapshot } from "../today/TodayProofFixture";
import { parseVoiceCommand } from "./voiceCommands";
const snapshot = structuredClone(todayProofSnapshot);
it.each([
  ["Could you please pause the music?", "spotify"],
  ["Would you open my calendar please?", "navigate"],
  ["Start a conversation", "conversation"],
  ["Turn the bedroom lights sideways", "clarify"],
  ["Don't turn off the lights", "clarify"],
  ["Set volume to 300", "clarify"],
  ["Open calendar and delete everything", "clarify"],
  ["Why is the sky blue?", "unknown"]
])("classifies %s as %s", (text, kind) => expect(parseVoiceCommand(text, snapshot).kind).toBe(kind));
it("accepts natural room switch word order", () => {
  const room = { id: "bedroom", name: "Bedroom", groupedLightId: "group" } as typeof snapshot.smartHome.rooms[number];
  snapshot.smartHome.rooms = [room];
  expect(room).toBeDefined();
  expect(parseVoiceCommand(`Could you turn off the ${room.name} lights?`, snapshot)).toEqual({ kind: "hue", command: { kind: "set-group", groupId: room.id, on: false } });
});
it("clarifies duplicate scene names", () => {
  const next = structuredClone(snapshot); const scene = next.smartHome.scenes[0];
  next.smartHome.scenes = [{ ...scene, name: "Read" }, { ...scene, id: "other", name: "Read" }];
  expect(parseVoiceCommand("Activate scene Read", next).kind).toBe("clarify");
});
it("clarifies room-name and lights-suffix collisions instead of choosing a different room", () => {
  const next = structuredClone(snapshot);
  next.smartHome.rooms = [{ id: "a", name: "Bedroom", groupedLightId: "ga" }, { id: "b", name: "Bedroom Lights", groupedLightId: "gb" }] as typeof next.smartHome.rooms;
  expect(parseVoiceCommand("Turn off Bedroom Lights", next).kind).toBe("clarify");
});
it.each(["Dim the bedroom lights", "Increase the bedroom brightness", "Stop the lights", "Refresh the weather and turn the lights off"])("keeps unsupported local intent local: %s", text => {
  expect(parseVoiceCommand(text, snapshot).kind).toBe("clarify");
});

it("routes explicit Alexa routines locally and preserves search punctuation", () => {
  expect(parseVoiceCommand("Hey Jarvis, tell Alexa to movie time", snapshot)).toEqual({ kind: "alexa", query: "movie time" });
  expect(parseVoiceCommand("Run my movie night routine", snapshot)).toEqual({ kind: "alexa", query: "movie night" });
  expect(parseVoiceCommand("Please Google C++ and C#", snapshot)).toEqual({ kind: "google", query: "C++ and C#" });
  expect(parseVoiceCommand("Don't tell Alexa to movie time", snapshot).kind).toBe("clarify");
});
it("recognizes zones and individually named lights without widening the target", () => {
  const next = structuredClone(snapshot);
  next.smartHome.rooms = [];
  next.smartHome.zones = [{ id: "down", name: "Downstairs", lightIds: [], groupedLightId: "group" }];
  next.smartHome.lights = [{ id: "lamp", name: "Desk lamp", reachable: true, on: true, brightnessPercent: 80 }];
  expect(parseVoiceCommand("Dim the downstairs lights to 30 percent", next)).toEqual({ kind: "hue", command: { kind: "set-group", groupId: "down", brightnessPercent: 30 } });
  expect(parseVoiceCommand("Dim the downstairs lights to thirty five percent", next)).toEqual({ kind: "hue", command: { kind: "set-group", groupId: "down", brightnessPercent: 35 } });
  expect(parseVoiceCommand("Turn off the desk lamp", next)).toEqual({ kind: "hue", command: { kind: "set-light", lightId: "lamp", on: false } });
});

it.each([
  ["Could you make it a little darker downstairs?", 60],
  ["Make the downstairs lights slightly brighter", 80],
  ["It's too bright in the downstairs", 60],
  ["Dim the lights in the downstairs a bit", 60]
])("interprets natural lighting requests relative to reported brightness: %s", (phrase, level) => {
  const next = structuredClone(snapshot);
  next.smartHome.zones = [{ id: "down", name: "Downstairs", lightIds: [], groupedLightId: "group", brightnessPercent: 70 }];
  expect(parseVoiceCommand(phrase, next)).toEqual({ kind: "hue", command: { kind: "set-group", groupId: "down", brightnessPercent: level } });
});
it("never guesses a room or its brightness for a relative command", () => {
  const next = structuredClone(snapshot);
  next.smartHome.rooms = [{ id: "a", name: "Bedroom", lightIds: [], groupedLightId: "g" }];
  expect(parseVoiceCommand("Make the bedroom darker", next).kind).toBe("clarify");
  expect(parseVoiceCommand("Make it brighter", next).kind).toBe("clarify");
  next.smartHome.rooms[0].brightnessPercent = 4;
  expect(parseVoiceCommand("Dim the bedroom", next)).toMatchObject({ command: { brightnessPercent: 1 } });
  expect(parseVoiceCommand("Don't make the bedroom darker", next).kind).toBe("clarify");
  expect(parseVoiceCommand("Make the bedroom darker and the kitchen brighter", next).kind).toBe("clarify");
});
