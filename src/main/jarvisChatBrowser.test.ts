// @vitest-environment node
import { JarvisChatBrowser, completedChatAnswer, closeChatOnAbort } from "./jarvisChatBrowser";
it("does not read a stale, streaming or unacknowledged answer", () => {
  const good = { userText: "question", answer: "Four.", streaming: false, complete: true };
  expect(completedChatAnswer(good, "question")).toBe("Four.");
  expect(completedChatAnswer({ ...good, userText: "old" }, "question")).toBeNull();
  expect(completedChatAnswer({ ...good, streaming: true }, "question")).toBeNull();
  expect(completedChatAnswer({ ...good, complete: false }, "question")).toBeNull();
  expect(completedChatAnswer({ ...good, answer: "" }, "question")).toBeNull();
});
it("keeps a timed-out submission inspectable but closes explicitly cancelled tabs", () => {
  expect(closeChatOnAbort(new DOMException("Timed out", "TimeoutError"))).toBe(false);
  expect(closeChatOnAbort(new DOMException("Stopped", "AbortError"))).toBe(true);
});

it("uses a normal Edge window for sign-in and reopens the same profile only after it closes", async () => {
  const child = { exitCode: null as number | null, signalCode: null };
  const launchSignIn = vi.fn().mockResolvedValue(child);
  const composer = { isVisible: vi.fn().mockResolvedValue(true) };
  const profile = { first: () => ({ waitFor: vi.fn().mockResolvedValue(undefined) }) };
  const page = { goto: vi.fn(), bringToFront: vi.fn(), url: () => "https://chatgpt.com/",
    getByRole: () => ({ first: () => ({ isVisible: async () => false }) }),
    locator: (name: string) => name === "#prompt-textarea" ? composer : profile };
  const context = { setDefaultTimeout: vi.fn(), on: vi.fn(), newPage: vi.fn().mockResolvedValue(page) };
  const launchPersistentContext = vi.fn().mockResolvedValue(context);
  const chromium = vi.fn().mockReturnValue({ launchPersistentContext });
  const b = new JarvisChatBrowser({ chromium, profilePath: "JARVIS profile", executablePath: "verified-edge", verify: async () => true, onVoiceEnd: vi.fn(), launchSignIn });
  const signal = new AbortController().signal;
  await b.setup(signal);
  expect(launchSignIn).toHaveBeenCalledWith("verified-edge", "JARVIS profile");
  await expect(b.checkLogin(signal)).rejects.toThrow(/Close the JARVIS Edge/);
  expect(chromium).not.toHaveBeenCalled();
  child.exitCode = 0;
  await b.checkLogin(signal);
  expect(launchPersistentContext).toHaveBeenCalledWith("JARVIS profile", expect.objectContaining({ executablePath: "verified-edge" }));
});
