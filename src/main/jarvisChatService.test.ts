// @vitest-environment node
import { JarvisChatService } from "./jarvisChatService";
function fixture(routineNames?: () => Promise<string[]>) {
  let finish: (v: { answer: string; chatUrl: string }) => void = () => {};
  const browser = { searchGoogle: vi.fn(), setup: vi.fn(), checkLogin: vi.fn(), show: vi.fn(), ask: vi.fn<(prompt: string, signal: AbortSignal) => Promise<{answer:string;chatUrl:string}>>(() => new Promise(r => { finish = r; })), conversation: vi.fn().mockResolvedValue({ active: true }), endConversation: vi.fn(), dispose: vi.fn() };
  const publish = vi.fn(), stopVoice = vi.fn(), restore = vi.fn();
  const service = new JarvisChatService({ browser, publish, stopVoice, restore, routineNames });
  return { service, browser, publish, stopVoice, restore, finish: (answer: string) => finish({ answer, chatUrl: "https://chatgpt.com/c/test" }) };
}
it("sends a concise prompt once and publishes only its completed answer", async () => {
  const f = fixture(); const pending = f.service.run({ action: "ask", text: "Why blue?" });
  await vi.waitFor(() => expect(f.browser.ask).toHaveBeenCalledTimes(1));
  expect(f.browser.ask.mock.calls[0][0]).toContain("two or three concise sentences");
  f.finish("A completed answer.");
  expect(await pending).toMatchObject({ phase: "answer", answer: "A completed answer." });
  expect(f.stopVoice).toHaveBeenCalled(); expect(f.restore).toHaveBeenCalled();
});
it("cancellation drops a late result and never resubmits", async () => {
  const f = fixture(); const pending = f.service.run({ action: "ask", text: "Why?" });
  await vi.waitFor(() => expect(f.browser.ask).toHaveBeenCalled());
  await f.service.run({ action: "cancel" }); f.finish("Old answer"); await pending;
  expect(f.publish.mock.calls.some(([s]) => s.phase === "answer")).toBe(false);
  expect(f.browser.ask).toHaveBeenCalledTimes(1);
});
it("rejects overlapping questions", async () => {
  const f = fixture(); const pending = f.service.run({ action: "ask", text: "First?" });
  await expect(f.service.run({ action: "ask", text: "Second?" })).rejects.toThrow("busy");
  await vi.waitFor(() => expect(f.browser.ask).toHaveBeenCalled()); f.finish("First."); await pending;
});
it("keeps external voice ownership until its end is confirmed", async () => {
  const f = fixture(); await f.service.run({ action: "conversation" });
  expect(f.service.getSnapshot().phase).toBe("conversation");
  f.browser.endConversation.mockRejectedValueOnce(new Error("Close Voice in ChatGPT first."));
  await f.service.run({ action: "return" });
  expect(f.service.getSnapshot().phase).toBe("conversation");
  await f.service.run({ action: "return" }); expect(f.service.getSnapshot().phase).toBe("idle");
});
it("reports Voice setup honestly and transfers the retained question", async () => {
  const f = fixture(); f.browser.conversation.mockResolvedValue({ active: false });
  const state = await f.service.run({ action: "conversation", text: "Why is the sky blue?" });
  expect(state.phase).toBe("voice-setup");
  expect(state.message).not.toContain("has the microphone");
  expect(f.browser.conversation).toHaveBeenCalledWith(expect.any(AbortSignal), expect.stringContaining("Why is the sky blue?"));
});

describe("local conversation", () => {
  afterEach(() => { vi.unstubAllGlobals(); });
  const answer = (content: string) => Response.json({ done: true, message: { role: "assistant", content } });
  it("uses only loopback and includes previous turns only on a spoken follow-up", async () => {
    const http = vi.fn<typeof fetch>().mockImplementation(async () => answer("About 93 million miles."));
    vi.stubGlobal("fetch", http);
    const f = fixture();
    expect(await f.service.run({ action: "local", text: "How far away is the sun?" })).toMatchObject({ phase: "answer", chatUrl: "" });
    await f.service.run({ action: "local", text: "And in kilometers?", followUp: true });
    const [url, options] = http.mock.calls[1];
    expect(url).toBe("http://127.0.0.1:11434/api/chat");
    expect(options?.redirect).toBe("error");
    expect(JSON.parse(String(options?.body))).toMatchObject({ model: "qwen2.5:1.5b", stream: false, messages: [
      { role: "system" }, { role: "user", content: "How far away is the sun?" }, { role: "assistant", content: "About 93 million miles." }, { role: "user", content: "And in kilometers?" }
    ] });
    await f.service.run({ action: "cancel" });
    await f.service.run({ action: "local", text: "Hello", followUp: true });
    expect(JSON.parse(String(http.mock.calls[2][1]?.body)).messages).toHaveLength(2);
    expect(f.browser.ask).not.toHaveBeenCalled();
  });
  it("explains missing Ollama and model setup without forwarding the question", async () => {
    const http = vi.fn<typeof fetch>().mockRejectedValueOnce(new Error("unreachable"))
      .mockResolvedValueOnce(new Response(null, { status: 404 })).mockResolvedValueOnce(Response.json({ status: "success" }));
    vi.stubGlobal("fetch", http);
    const f = fixture();
    expect((await f.service.run({ action: "local", text: "Hello" })).message).toContain("Install and start Ollama");
    expect((await f.service.run({ action: "local", text: "Hello" })).message).toContain("Download local conversation model");
    expect(await f.service.run({ action: "prepare-local" })).toMatchObject({ phase: "idle" });
    expect(http.mock.calls[2][0]).toBe("http://127.0.0.1:11434/api/pull");
    expect(f.browser.ask).not.toHaveBeenCalled();
  });
  it("allows only a configured routine name as a suggestion and never executes model output", async () => {
    const http = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(answer(JSON.stringify({ routine: "Movie night", answer: "Done" })))
      .mockResolvedValueOnce(answer(JSON.stringify({ routine: "Invented device", answer: "Done" })));
    vi.stubGlobal("fetch", http);
    const f = fixture(async () => ["Movie night"]);
    const result = await f.service.run({ action: "local", text: "Let's watch a film" });
    expect(result).toMatchObject({ phase: "answer", suggestedRoutine: "Movie night", answer: "Did you mean your Movie night routine?" });
    expect(JSON.parse(String(http.mock.calls[0][1]?.body)).format.properties.routine.enum).toEqual(["", "Movie night"]);
    expect(await f.service.run({ action: "local", text: "Another one" })).toMatchObject({ phase: "error" });
    expect(f.service.getSnapshot().suggestedRoutine).toBeUndefined();
    expect(f.browser.ask).not.toHaveBeenCalled();
  });
  it("discards a local reply arriving after the microphone is stopped", async () => {
    let finish!: (value: Response) => void;
    vi.stubGlobal("fetch", vi.fn(() => new Promise<Response>(resolve => { finish = resolve; })));
    const f = fixture();
    const pending = f.service.run({ action: "local", text: "Hello" });
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
    await f.service.run({ action: "cancel" });
    finish(answer("Late reply"));
    expect(await pending).toMatchObject({ phase: "idle", answer: "" });
  });
});

it("distinguishes opening the sign-in window from verifying the account", async () => {
  const f = fixture();
  expect((await f.service.run({ action: "setup" })).phase).toBe("needs-user");
  f.browser.checkLogin.mockRejectedValueOnce(new Error("Sign in first"));
  expect((await f.service.run({ action: "check-login" })).phase).toBe("error");
  expect(await f.service.run({ action: "check-login" })).toMatchObject({ phase: "idle", message: expect.stringContaining("signed in") });
  expect(f.browser.ask).not.toHaveBeenCalled();
});
