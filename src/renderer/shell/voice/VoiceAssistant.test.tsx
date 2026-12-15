import { StrictMode } from "react";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { initialVoiceState, type VoiceState } from "../../../shared/voice";
import { todayProofSnapshot } from "../today/TodayProofFixture";
import { VoiceAssistant, openVoiceAssistant } from "./VoiceAssistant";
import { initialJarvisChatState } from "../../../shared/jarvisChat";

afterEach(() => { cleanup(); localStorage.clear(); delete document.documentElement.dataset.walltouchBlackout; });
function setup(strict = false, alexaRoutines?: ReturnType<typeof vi.fn>) {
  const snapshot = structuredClone(todayProofSnapshot); snapshot.connections.hue.state = "live";
  let resolveListen: (value: VoiceState) => void = () => {};
  const voice = vi.fn(async (request: { action: string }) => request.action === "listen" || request.action === "wake" ? new Promise<VoiceState>(resolve => { resolveListen = resolve; }) : initialVoiceState);
  let onVoiceState: (state: VoiceState) => void = () => {};
  const subscribeVoice = (listener: (state: VoiceState) => void) => { onVoiceState = listener; return () => {}; };
  const onHue = vi.fn(), onSpotify = vi.fn(), onNavigate = vi.fn(); const sendAskAi = vi.fn();
  const jarvisChat = vi.fn(async (request: { action: string }) => request.action === "ask" ? { ...initialJarvisChatState, phase: "answer", answer: "Two plus two equals four." } : initialJarvisChatState);
  const component = <VoiceAssistant snapshot={snapshot} api={{ voice, sendAskAi, jarvisChat, alexaRoutines, onVoiceState: subscribeVoice } as never} onNavigate={onNavigate} onHue={onHue} onSpotify={onSpotify} onRefreshWeather={vi.fn()} />;
  const view = render(strict ? <StrictMode>{component}</StrictMode> : component);
  return { state: (value: VoiceState) => act(() => onVoiceState(value)), view, voice, onHue, onSpotify, onNavigate, sendAskAi, jarvisChat, heard: async (text: string, confidence = .95) => { await act(async () => resolveListen({ ...initialVoiceState, transcript: text, confidence })); } };
}
it("never opens a microphone on mount or when opening setup", () => {
  const f = setup(); expect(f.voice).not.toHaveBeenCalled(); act(openVoiceAssistant);
  expect(screen.getByRole("dialog")).toBeVisible(); expect(f.voice).not.toHaveBeenCalled();
});
it("requires review for low confidence, then executes only on explicit submit", async () => {
  const f = setup(); act(openVoiceAssistant); fireEvent.click(screen.getByText("Tap to talk"));
  await f.heard("Turn all lights off", .4); expect(f.onHue).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("Run heard command")); await waitFor(() => expect(f.onHue).toHaveBeenCalledWith({ kind: "all-off" }));
  expect(f.sendAskAi).not.toHaveBeenCalled();
});
it("discards a recognized action arriving after Stop", async () => {
  const f = setup(); act(openVoiceAssistant); fireEvent.click(screen.getByText("Tap to talk"));
  fireEvent.click(screen.getByRole("button", { name: "Stop" })); await f.heard("Turn all lights off"); expect(f.onHue).not.toHaveBeenCalled();
});
it("microphone test shows the transcript without executing it", async () => {
  const f = setup(); act(openVoiceAssistant); fireEvent.click(screen.getByText("Commands & microphone setup")); fireEvent.click(screen.getByText("Test microphone"));
  await f.heard("Turn all lights off"); expect(f.onHue).not.toHaveBeenCalled(); expect(screen.getByText(/No command was run/)).toBeVisible();
});
it("routes a typed command without sending anything to AI", async () => {
  const f = setup(); act(openVoiceAssistant);
  fireEvent.change(screen.getByLabelText("Voice command"), { target: { value: "Open calendar" } }); fireEvent.click(screen.getByText("Run command"));
  await waitFor(() => expect(f.onNavigate).toHaveBeenCalledWith("calendar")); expect(f.sendAskAi).not.toHaveBeenCalled();
});
it("automatically sends a general spoken question to ChatGPT and speaks its completed answer", async () => {
  const f = setup(); act(openVoiceAssistant); fireEvent.click(screen.getByText("Tap to talk"));
  await f.heard("What is two plus two?");
  expect(f.jarvisChat).toHaveBeenCalledWith({ action: "ask", text: "What is two plus two?" });
  expect(f.voice).toHaveBeenCalledWith({ action: "speak", text: "Two plus two equals four." });
  expect(f.sendAskAi).not.toHaveBeenCalled();
});
it("does not forward a malformed local command to ChatGPT", async () => {
  const f = setup(); act(openVoiceAssistant); fireEvent.click(screen.getByText("Tap to talk"));
  await f.heard("Set volume to 300");
  expect(f.jarvisChat).not.toHaveBeenCalledWith(expect.objectContaining({ action: "ask" }));
});
it("drops a ChatGPT answer that arrives after Stop", async () => {
  const f = setup(); let finish: (value: typeof initialJarvisChatState) => void = () => {};
  f.jarvisChat.mockImplementation(async request => request.action === "ask" ? new Promise(resolve => { finish = resolve; }) : initialJarvisChatState);
  act(openVoiceAssistant); fireEvent.click(screen.getByText("Tap to talk")); await f.heard("Why is the sky blue?");
  fireEvent.click(screen.getByRole("button", { name: "Stop" }));
  await act(async () => finish({ ...initialJarvisChatState, phase: "answer", answer: "An old answer." }));
  expect(f.voice).not.toHaveBeenCalledWith({ action: "speak", text: "An old answer." });
});
it("allows its browser handoff to hide WallTouch but still cancels for blackout", async () => {
  const f = setup(); let finish: (value: typeof initialJarvisChatState) => void = () => {};
  f.jarvisChat.mockImplementation(async request => request.action === "ask" ? new Promise(resolve => { finish = resolve; }) : initialJarvisChatState);
  act(openVoiceAssistant); fireEvent.click(screen.getByText("Tap to talk")); await f.heard("Why blue?");
  const old = Object.getOwnPropertyDescriptor(document, "hidden");
  Object.defineProperty(document, "hidden", { configurable: true, value: true });
  act(() => document.dispatchEvent(new Event("visibilitychange")));
  expect(f.jarvisChat).not.toHaveBeenCalledWith({ action: "cancel" });
  document.documentElement.dataset.walltouchBlackout = "true";
  act(() => window.dispatchEvent(new Event("walltouch:blackout")));
  expect(f.jarvisChat).toHaveBeenCalledWith({ action: "cancel" });
  delete document.documentElement.dataset.walltouchBlackout;
  if (old) Object.defineProperty(document, "hidden", old); else Reflect.deleteProperty(document, "hidden");
  await act(async () => finish({ ...initialJarvisChatState, phase: "answer", answer: "Late answer." }));
  expect(f.voice).not.toHaveBeenCalledWith({ action: "speak", text: "Late answer." });
});

it("transfers the retained question and disables capture while Voice is still starting", async () => {
  const f = setup();
  f.jarvisChat.mockResolvedValue({ ...initialJarvisChatState, phase: "voice-setup", message: "Complete Voice setup." });
  act(openVoiceAssistant);
  fireEvent.change(screen.getByLabelText("Voice command"), { target: { value: "Why is the sky blue?" } });
  fireEvent.click(screen.getByText("Start a conversation"));
  await waitFor(() => expect(f.jarvisChat).toHaveBeenCalledWith({ action: "conversation", text: "Why is the sky blue?" }));
  expect(screen.getByText("Tap to talk")).toBeDisabled();
  expect(await screen.findByText("End conversation / Return")).toBeVisible();
  expect(screen.getByRole("button", { name: "Stop" })).toBeEnabled();
});

it("remembers explicit hands-free opt-in and starts it once on StrictMode mount", async () => {
  const f = setup(); act(openVoiceAssistant);
  fireEvent.click(screen.getByLabelText(/Listen for/));
  expect(localStorage.getItem("walltouch.voice.handsFree")).toBe("true");
  f.view.unmount();
  const next = setup(true);
  await waitFor(() => expect(next.voice).toHaveBeenCalledWith({ action: "wake" }));
  expect(next.voice.mock.calls.filter(([request]) => request.action === "wake")).toHaveLength(1);
});
it("remembers muted spoken replies after remount", async () => {
  const f = setup(); act(openVoiceAssistant); fireEvent.click(screen.getByLabelText("Speak replies aloud"));
  f.view.unmount(); const next = setup(); act(openVoiceAssistant);
  expect(screen.getByLabelText("Speak replies aloud")).not.toBeChecked();
  fireEvent.click(screen.getByText("Tap to talk")); await next.heard("What time is it");
  expect(next.voice).not.toHaveBeenCalledWith(expect.objectContaining({ action: "speak" }));
});
it("asks for a spoken retry and rearms low-confidence hands-free input without executing it", async () => {
  const f = setup(); act(openVoiceAssistant); fireEvent.click(screen.getByLabelText(/Listen for/));
  await f.heard("Turn all lights off", .4);
  expect(f.onHue).not.toHaveBeenCalled();
  expect(f.voice).toHaveBeenCalledWith({ action: "speak", text: expect.stringMatching(/again/i) });
  expect(f.voice.mock.calls.at(-1)?.[0]).toEqual({ action: "listen" });
  expect(screen.getByText(/didn't quite catch that/)).toBeVisible();
  expect(screen.getByLabelText(/Listen for/)).toBeChecked();
});
it("keeps hands-free listening when the dialog is dismissed with Escape", async () => {
  const f = setup(); act(openVoiceAssistant); fireEvent.click(screen.getByLabelText(/Listen for/));
  fireEvent(screen.getByRole("dialog"), new Event("cancel", { cancelable: true }));
  expect(f.voice).not.toHaveBeenCalledWith({ action: "stop" });
  await f.heard("Open calendar");
  expect(f.onNavigate).toHaveBeenCalledWith("calendar");
  expect(f.voice.mock.calls.filter(([request]) => request.action === "wake")).toHaveLength(2);
});
it("Stop persists mute and discards a late hands-free command", async () => {
  const f = setup(); act(openVoiceAssistant); fireEvent.click(screen.getByLabelText(/Listen for/));
  fireEvent.click(screen.getByRole("button", { name: "Stop" }));
  await f.heard("Turn all lights off");
  expect(f.onHue).not.toHaveBeenCalled();
  expect(localStorage.getItem("walltouch.voice.handsFree")).toBe("false");
  f.view.unmount(); const next = setup();
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 20)); });
  expect(next.voice).not.toHaveBeenCalled();
});
it("releases the mic for blackout while remembering opt-in and requiring visible resume", async () => {
  const f = setup(); act(openVoiceAssistant); fireEvent.click(screen.getByLabelText(/Listen for/));
  document.documentElement.dataset.walltouchBlackout = "true";
  act(() => window.dispatchEvent(new Event("walltouch:blackout")));
  expect(f.voice).toHaveBeenCalledWith({ action: "stop" });
  expect(localStorage.getItem("walltouch.voice.handsFree")).toBe("true");
  expect(screen.getByRole("button", { name: "Resume listening" })).toBeDisabled();
  delete document.documentElement.dataset.walltouchBlackout;
  act(() => window.dispatchEvent(new Event("walltouch:blackout")));
  fireEvent.click(screen.getByRole("button", { name: "Resume listening" }));
  expect(f.voice.mock.calls.filter(([request]) => request.action === "wake")).toHaveLength(2);
});
it("shows a recoverable hands-free error without silently muting or looping", async () => {
  const f = setup();
  f.voice.mockImplementation(async request => request.action === "wake" ? { ...initialVoiceState, phase: "error", error: "Microphone disconnected." } : initialVoiceState);
  act(openVoiceAssistant); fireEvent.click(screen.getByLabelText(/Listen for/));
  await waitFor(() => expect(screen.getByText(/Microphone disconnected/)).toBeVisible());
  expect(screen.getByLabelText(/Listen for/)).toBeChecked();
  expect(f.voice.mock.calls.filter(([request]) => request.action === "wake")).toHaveLength(1);
  fireEvent.click(screen.getByRole("button", { name: "Resume listening" }));
  await waitFor(() => expect(f.voice.mock.calls.filter(([request]) => request.action === "wake")).toHaveLength(2));
});
it("previews the configured voice without opening microphone capture", async () => {
  const f = setup(); act(openVoiceAssistant); fireEvent.click(screen.getByRole("button", { name: "Preview voice" }));
  await waitFor(() => expect(f.voice).toHaveBeenCalledWith({ action: "speak", text: expect.stringMatching(/Jarvis/i) }));
  expect(f.voice).not.toHaveBeenCalledWith({ action: "listen" });
});

it("keeps opt-in after Windows locks and discards the cancelled command", async () => {
  const f = setup(); act(openVoiceAssistant); fireEvent.click(screen.getByLabelText(/Listen for/));
  f.state({ ...initialVoiceState, error: "Microphone stopped by Windows." });
  await f.heard("Turn all lights off");
  expect(f.onHue).not.toHaveBeenCalled();
  expect(localStorage.getItem("walltouch.voice.handsFree")).toBe("true");
  expect(screen.getByRole("button", { name: "Resume listening" })).toBeVisible();
});
it("shows live microphone activity while waiting for Hey Jarvis", () => {
  const f = setup(); act(openVoiceAssistant);
  f.state({ ...initialVoiceState, phase: "wake", inputLevel: .42 } as VoiceState);
  expect(screen.getByRole("meter", { name: "Microphone input level" })).toHaveAttribute("value", "0.42");
  expect(screen.getByText("Ready for Hey Jarvis")).toBeVisible();
  f.state({ ...initialVoiceState, phase: "transcribing" });
  expect(screen.getByText(/Understanding your words/)).toBeVisible();
  expect(screen.queryByRole("meter")).not.toBeInTheDocument();
});
it("ignores a late speaking failure after Stop and stays muted", async () => {
  const f = setup(); let finish: (value: VoiceState) => void = () => {};
  f.voice.mockImplementation(async request => request.action === "speak" ? new Promise(resolve => { finish = resolve; }) : initialVoiceState);
  act(openVoiceAssistant); fireEvent.click(screen.getByRole("button", { name: "Preview voice" }));
  fireEvent.click(screen.getByRole("button", { name: "Stop" }));
  await act(async () => finish({ ...initialVoiceState, phase: "error", error: "Old speech failure" }));
  expect(screen.queryByText("Old speech failure")).not.toBeInTheDocument();
  expect(screen.getByLabelText(/Listen for/)).not.toBeChecked();
  expect(screen.getByText("Microphone off")).toBeVisible();
});
it("quietly rearms an empty wake capture until explicitly stopped", async () => {
  const f = setup(); act(openVoiceAssistant); fireEvent.click(screen.getByLabelText(/Listen for/));
  await f.heard("", 0);
  expect(f.voice.mock.calls.at(-1)?.[0]).toEqual({ action: "listen" });
  await f.heard("", 0);
  expect(f.voice.mock.calls.filter(([request]) => request.action === "wake")).toHaveLength(2);
  expect(f.voice).not.toHaveBeenCalledWith(expect.objectContaining({ action: "speak" }));
  expect(screen.queryByRole("button", { name: "Resume listening" })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Stop" }));
  await f.heard("", 0);
  expect(f.voice.mock.calls.filter(([request]) => request.action === "wake")).toHaveLength(2);
  expect(screen.getByLabelText(/Listen for/)).not.toBeChecked();
  expect(localStorage.getItem("walltouch.voice.handsFree")).toBe("false");
});

it("listens for a follow-up in the same chat and forgets it after silence", async () => {
  const f = setup(); act(openVoiceAssistant); fireEvent.click(screen.getByLabelText(/Listen for/));
  await f.heard("Why is the sky blue?");
  expect(f.voice.mock.calls.at(-1)?.[0]).toEqual({ action: "listen" });
  await f.heard("And at sunset?");
  expect(f.jarvisChat).toHaveBeenCalledWith({ action: "ask", text: "And at sunset?", followUp: true });
  await f.heard("", 0);
  expect(f.voice.mock.calls.at(-1)?.[0]).toEqual({ action: "wake" });
  await f.heard("Who was Ada Lovelace?");
  expect(f.jarvisChat.mock.calls.at(-1)?.[0]).toEqual({ action: "ask", text: "Who was Ada Lovelace?" });
});
it("sends a Google request only to search and reads its result", async () => {
  const f = setup();
  f.jarvisChat.mockResolvedValue({ ...initialJarvisChatState, phase: "answer", answer: "From nasa.gov: Eclipse times." });
  act(openVoiceAssistant); fireEvent.click(screen.getByText("Tap to talk"));
  await f.heard("Hey Jarvis, Google the next eclipse in VA");
  expect(f.jarvisChat).toHaveBeenCalledWith({ action: "google", text: "the next eclipse in VA" });
  expect(f.voice).toHaveBeenCalledWith({ action: "speak", text: "From nasa.gov: Eclipse times." });
  expect(f.onHue).not.toHaveBeenCalled();
});

it("keeps a spoken general question on this PC when local answers are selected", async () => {
  const f = setup(); act(openVoiceAssistant);
  fireEvent.click(screen.getByLabelText("Answer general questions on this PC with Ollama"));
  f.jarvisChat.mockResolvedValueOnce({ ...initialJarvisChatState, phase: "answer", answer: "Because of scattering." });
  fireEvent.click(screen.getByText("Tap to talk"));
  await f.heard("Why is the sky blue?");
  expect(f.jarvisChat).toHaveBeenCalledWith({ action: "local", text: "Why is the sky blue?" });
  expect(f.voice).toHaveBeenCalledWith({ action: "speak", text: "Because of scattering." });
  expect(f.sendAskAi).not.toHaveBeenCalled();
});

it.each(["yes", "no"])("waits for a spoken %s before deciding whether to run a suggested routine", async confirmation => {
  const alexa = vi.fn(async () => ({ configured: true, routines: [], message: "Sent to Alexa." }));
  const f = setup(false, alexa); act(openVoiceAssistant);
  fireEvent.click(screen.getByLabelText("Answer general questions on this PC with Ollama"));
  f.jarvisChat.mockResolvedValueOnce({ ...initialJarvisChatState, phase: "answer", answer: "Movie time?", suggestedRoutine: "Movie time" } as never);
  fireEvent.click(screen.getByLabelText(/Listen for/)); await f.heard("Let's watch a film");
  expect(alexa).not.toHaveBeenCalledWith({ action: "run", name: "movie time" });
  expect(f.voice).toHaveBeenCalledWith({ action: "listen" });
  await f.heard(confirmation);
  if (confirmation === "yes") expect(alexa).toHaveBeenCalledWith({ action: "run", name: "movie time" });
  else expect(alexa).not.toHaveBeenCalledWith({ action: "run", name: "movie time" });
});

it("listens once for the command after hearing just the wake phrase", async () => {
  const f = setup(); act(openVoiceAssistant); fireEvent.click(screen.getByLabelText(/Listen for/));
  await f.heard("", 0);
  expect(f.voice.mock.calls.at(-1)?.[0]).toEqual({ action: "listen" });
  await f.heard("", 0);
  expect(f.voice.mock.calls.at(-1)?.[0]).toEqual({ action: "wake" });
  expect(f.onHue).not.toHaveBeenCalled();
});
it("previews the selected Kokoro speaker", async () => {
  const f = setup(); act(openVoiceAssistant);
  fireEvent.change(screen.getByLabelText("Speaking voice"), { target: { value: "heart" } });
  fireEvent.click(screen.getByText("Preview voice"));
  await waitFor(() => expect(f.voice).toHaveBeenCalledWith(expect.objectContaining({ action: "speak", voice: "heart" })));
});

it("tests the wake word without dispatching a command", async () => {
  const f = setup(); act(openVoiceAssistant);
  f.voice.mockResolvedValueOnce({ ...initialVoiceState, inputName: "EMEET", wakeMatched: true, transcript: "Turn all lights off" });
  fireEvent.click(screen.getByText("Test Hey Jarvis"));
  expect(await screen.findByText(/EMEET recognized/)).toBeVisible();
  expect(f.voice).toHaveBeenCalledWith({ action: "test-wake" });
  expect(f.onHue).not.toHaveBeenCalled(); expect(f.jarvisChat).not.toHaveBeenCalled();
});
it("honors muted replies for the wake chime", async () => {
  const f = setup(); act(openVoiceAssistant);
  fireEvent.click(screen.getByLabelText("Speak replies aloud"));
  fireEvent.click(screen.getByLabelText(/Listen for/));
  expect(f.voice).toHaveBeenCalledWith({ action: "wake", chime: false });
});
