import { todayProofSnapshot } from "../today/TodayProofFixture";
import { executeVoiceCommand, parseVoiceCommand } from "./voiceCommands";
const snapshot = structuredClone(todayProofSnapshot);
it.each([
  ["Hey Jarvis, open calendar!", { kind: "navigate", route: "calendar" }],
  ["Please pause music", { kind: "spotify", command: { kind: "pause" } }],
  ["Set music volume to 40 percent", { kind: "spotify", command: { kind: "volume", volumePercent: 40 } }],
  ["Turn all lights off", { kind: "hue", command: { kind: "all-off" } }],
  ["What's the weather?", { kind: "weather" }],
  ["Monitor blackout", { kind: "blackout" }],
  ["Don't turn all lights off", { kind: "clarify" }],
  ["Set volume to 300", { kind: "clarify" }],
  ["Buy 100 shares", { kind: "clarify" }],
  ["Open calendar and delete everything", { kind: "clarify" }]
])("routes or refuses %s", (text, expected) => expect(parseVoiceCommand(text as string, snapshot)).toMatchObject(expected));
it("refuses ambiguous scene names", () => {
  const next = structuredClone(snapshot); const scene = next.smartHome.scenes[0];
  next.smartHome.scenes = [{ ...scene, name: "Read" }, { ...scene, id: "another", name: "Read" }];
  expect(parseVoiceCommand("Activate scene Read", next).kind).toBe("clarify");
});
it("does not claim success when a connected device rejects the command", async () => {
  const next = structuredClone(snapshot); next.connections.hue.state = "live";
  await expect(executeVoiceCommand("Turn all lights off", { snapshot: next, navigate: vi.fn(), hue: vi.fn(async () => { throw new Error("Hue rejected"); }), spotify: vi.fn(), refreshWeather: vi.fn(), blackout: vi.fn(), stop: vi.fn() })).rejects.toThrow("Hue rejected");
});
it("makes no device call for an unknown command", async () => {
  const hue = vi.fn(), spotify = vi.fn();
  const response = await executeVoiceCommand("Why is the sky blue?", { snapshot, navigate: vi.fn(), hue, spotify, refreshWeather: vi.fn(), blackout: vi.fn(), stop: vi.fn() });
  expect(response).toContain("don't recognize"); expect(hue).not.toHaveBeenCalled(); expect(spotify).not.toHaveBeenCalled();
});
