import { spawn, type ChildProcess } from "node:child_process";
import type { BrowserContext, Page, BrowserType, ChromiumBrowser } from "playwright-core";

export interface ChatBrowserPort {
  setup(signal: AbortSignal): Promise<void>;
  checkLogin(signal: AbortSignal): Promise<void>;
  show(): Promise<void>;
  searchGoogle(query: string, signal: AbortSignal): Promise<{ answer: string; chatUrl: string }>;
  ask(prompt: string, signal: AbortSignal, followUp?: boolean): Promise<{ answer: string; chatUrl: string }>;
  conversation(signal: AbortSignal, prompt?: string): Promise<{ active: boolean }>;
  endConversation(): Promise<void>;
  dispose(): Promise<void>;
}
export interface ChatObservation { userTurns?: number; userText: string; answer: string; streaming: boolean; complete: boolean }
export function completedChatAnswer(state: ChatObservation, prompt: string): string | null {
  return state.userText.trim() === prompt.trim() && !state.streaming && state.complete && state.answer.trim()
    ? state.answer.trim().slice(0, 32000) : null;
}
export const closeChatOnAbort = (reason: unknown): boolean => !(reason instanceof Error && reason.name === "TimeoutError");
const abort = (signal: AbortSignal) => signal.throwIfAborted();
const wait = (ms: number, signal: AbortSignal) => new Promise<void>((resolve, reject) => {
  abort(signal);
  const cancel = () => { clearTimeout(timer); reject(new Error("Cancelled")); };
  const timer = setTimeout(() => { signal.removeEventListener("abort", cancel); resolve(); }, ms);
  signal.addEventListener("abort", cancel, { once: true });
});
export function launchChatSignIn(executable: string, profile: string): Promise<ChildProcess> {
  // The identity provider owns the interaction. Edge persists it in the same
  // dedicated profile that JARVIS opens after the user closes this window.
  const child = spawn(executable, [
    "--new-window", "--no-first-run", "--disable-background-mode",
    "--user-data-dir=" + profile, "https://chatgpt.com/auth/login"
  ], { stdio: "ignore", shell: false });
  return new Promise((resolve, reject) => {
    child.once("error", reject);
    child.once("spawn", () => { child.unref(); resolve(child); });
  });
}

export class JarvisChatBrowser implements ChatBrowserPort {
  private context: BrowserContext | null = null;
  private launching: Promise<BrowserContext> | null = null;
  private page: Page | null = null;
  private voicePage: Page | null = null;
  private signInWindow: ChildProcess | null = null;
  private lastPrompt = "";
  private lastChatUrl = "";
  private voiceWatch: ReturnType<typeof setInterval> | null = null;
  constructor(private readonly options: {
    chromium: () => BrowserType<ChromiumBrowser>; profilePath: string;
    executablePath: string; verify: (path: string) => Promise<boolean>;
    launchSignIn?: typeof launchChatSignIn;
    onVoiceEnd: () => void; onVoiceReady?: () => void;
  }) {}
  private signInOpen(): boolean {
    return this.signInWindow !== null && this.signInWindow.exitCode === null && this.signInWindow.signalCode === null;
  }
  private async openContext(): Promise<BrowserContext> {
    if (this.signInOpen()) throw new Error("Close the JARVIS Edge sign-in window after signing in, then select Check ChatGPT connection.");
    if (this.context) return this.context;
    if (this.launching) return this.launching;
    this.launching = (async () => {
      if (!await this.options.verify(this.options.executablePath)) throw new Error("Microsoft Edge could not be verified. Open browser setup in Settings.");
      const context = await this.options.chromium().launchPersistentContext(this.options.profilePath, {
        executablePath: this.options.executablePath, headless: false, viewport: null,
        timeout: 30000, args: ["--no-first-run", "--disable-background-mode", "--start-maximized"]
      }).catch((error: unknown) => {
        if (error instanceof Error && /profile.*in use|user data directory.*in use|ProcessSingleton/i.test(error.message))
          throw new Error("Close the JARVIS Edge sign-in window, then select Check ChatGPT connection.");
        throw error;
      });
      context.setDefaultTimeout(8000);
      context.on("close", () => { this.context = null; this.page = null; this.voiceEnded(); });
      this.context = context;
      return context;
    })();
    try { return await this.launching; } finally { this.launching = null; }
  }
  private async freshPage(signal: AbortSignal): Promise<Page> {
    const context = await this.openContext(); abort(signal);
    const previous = this.page;
    const page = await context.newPage();
    this.page = page; this.lastPrompt = "";
    if (previous && !previous.isClosed() && previous !== this.voicePage) await previous.close();
    await page.goto("https://chatgpt.com/", { waitUntil: "domcontentloaded", timeout: 30000 });
    abort(signal); await page.bringToFront();
    return page;
  }
  private assertOrigin(page: Page): void {
    if (new URL(page.url()).origin !== "https://chatgpt.com") throw new Error("Finish signing in to ChatGPT in the browser, then try again.");
  }
  private async ready(page: Page, signal: AbortSignal): Promise<void> {
    for (let i = 0; i < 30; i++) {
      abort(signal); this.assertOrigin(page);
      if (await page.getByRole("button", { name: /^(Log in|Sign up)$/i }).first().isVisible()) throw new Error("Choose Connect ChatGPT in JARVIS, sign in in the Edge window, then close it and check the connection.");
      if (await page.locator("#prompt-textarea").isVisible()) return;
      await wait(500, signal);
    }
    throw new Error("ChatGPT is not ready. Complete any sign-in or verification in its window, then retry.");
  }
  async setup(signal: AbortSignal): Promise<void> {
    abort(signal);
    if (this.signInOpen()) throw new Error("Your JARVIS sign-in window is already open. Finish signing in there and close that window.");
    if (!await this.options.verify(this.options.executablePath)) throw new Error("Microsoft Edge could not be verified. Open browser setup in Settings.");
    if (this.context) await this.context.close();
    abort(signal);
    this.lastPrompt = ""; this.lastChatUrl = "";
    this.signInWindow = await (this.options.launchSignIn ?? launchChatSignIn)(this.options.executablePath, this.options.profilePath);
  }
  async checkLogin(signal: AbortSignal): Promise<void> {
    const page = await this.freshPage(signal);
    await this.ready(page, signal);
    const profile = page.locator('[data-testid="profile-button"], [data-testid="accounts-profile-button"], button[aria-label*="profile" i], button[aria-label*="account menu" i]').first();
    try { await profile.waitFor({ state: "visible", timeout: 8000 }); }
    catch { throw new Error("JARVIS could not confirm a signed-in ChatGPT profile. Choose Connect ChatGPT and use the sign-in method for your account."); }
    abort(signal); this.assertOrigin(page);
  }
  async show(): Promise<void> {
    if (!this.page || this.page.isClosed()) throw new Error("Open Connect ChatGPT to bring up the browser.");
    await this.page.bringToFront();
  }
  async searchGoogle(query: string, signal: AbortSignal): Promise<{ answer: string; chatUrl: string }> {
    const context = await this.openContext(); abort(signal);
    const url = new URL("https://www.google.com/search");
    url.searchParams.set("q", query);
    const previous = this.page;
    const page = await context.newPage();
    const cancel = () => { void page.close().catch(() => undefined); };
    signal.addEventListener("abort", cancel, { once: true });
    try {
      abort(signal);
      this.page = page;
      this.lastPrompt = ""; this.lastChatUrl = "";
      if (previous && !previous.isClosed() && previous !== this.voicePage) await previous.close();
      await page.goto(url.href, { waitUntil: "domcontentloaded", timeout: 20000 });
      abort(signal);
      if (new URL(page.url()).origin === url.origin) {
        await page.locator("#search h3, #rso h3").first().waitFor({ state: "attached", timeout: 5000 }).catch(() => undefined);
      }
      abort(signal);
      const result = await page.evaluate(() => {
        if (location.origin !== "https://www.google.com" || location.pathname !== "/search") return null;
        for (const heading of document.querySelectorAll<HTMLElement>("#search h3, #rso h3")) {
          const link = heading.closest("a");
          if (!link || !heading.innerText.trim() || heading.closest("#tads, #tadsb, [data-text-ad]")) continue;
          const target = new URL(link.href);
          if (!["http:", "https:"].includes(target.protocol) || target.hostname === location.hostname) continue;
          const snippet = heading.closest(".MjjYud, .g, .Ww4FFb")?.querySelector<HTMLElement>("[data-sncf], .VwiC3b")?.innerText.trim();
          return { title: heading.innerText.trim().slice(0, 180), source: target.hostname.replace(/^www\./, ""), snippet: snippet?.slice(0, 420) };
        }
        return null;
      });
      abort(signal);
      const answer = result
        ? `From ${result.source}: ${result.title}. ${result.snippet ?? ""}`.trim()
        : "I opened the Google results. I couldn't read a result aloud this time. You can open the results on screen.";
      return { answer, chatUrl: url.href };
    } finally {
      signal.removeEventListener("abort", cancel);
      if (signal.aborted) await page.close().catch(() => undefined);
    }
  }

  async ask(prompt: string, signal: AbortSignal, followUp = false): Promise<{ answer: string; chatUrl: string }> {
    if (followUp && (!this.lastPrompt || !this.page || this.page.isClosed() || this.page.url() !== this.lastChatUrl))
      throw new Error("The previous chat is no longer available. Ask the full question again.");
    const page = followUp ? this.page! : await this.freshPage(signal);
    const cancel = () => { if (closeChatOnAbort(signal.reason)) void page.close().catch(() => undefined); };
    signal.addEventListener("abort", cancel, { once: true });
    try {
      await this.ready(page, signal); this.assertOrigin(page);
      if (!followUp && await page.locator('[data-message-author-role="user"]').count()) throw new Error("ChatGPT did not open a new chat. Your question was not sent.");
      const userTurnsBefore = await page.locator('[data-message-author-role="user"]').count();
      await page.locator("#prompt-textarea").fill(prompt); abort(signal); this.assertOrigin(page);
      await page.getByRole("button", { name: "Send prompt", exact: true }).click();
      let previous = "", stable = 0;
      for (let i = 0; i < 220; i++) {
        abort(signal); this.assertOrigin(page);
        const state = await readChatObservation(page);
        const answer = state.userTurns === userTurnsBefore + 1 ? completedChatAnswer(state, prompt) : null;
        if (answer && answer === previous) stable++; else stable = 0;
        previous = answer ?? "";
        if (answer && stable >= 2) { this.lastPrompt = prompt; this.lastChatUrl = page.url(); return { answer, chatUrl: this.lastChatUrl }; }
        await wait(500, signal);
      }
      throw new Error("ChatGPT has not finished. Check its window before retrying; your question may already have been sent.");
    } finally { signal.removeEventListener("abort", cancel); }
  }
  private async voiceActive(page: Page): Promise<boolean> {
    if (await page.getByRole("button", { name: "Cancel loading", exact: true }).isVisible()) return false;
    const end = page.getByRole("button", { name: /^(?:End|Exit|Close) (?:voice|conversation|call)(?: mode)?$/i }).first();
    if (await end.isVisible() && await end.isEnabled()) return true;
    const mic = page.getByRole("button", { name: /^(?:Turn on|Turn off|Mute|Unmute) microphone$/i }).first();
    return await mic.isVisible() && await mic.isEnabled() && await page.getByRole("button", { name: "Voice settings", exact: true }).isVisible();
  }
  async conversation(signal: AbortSignal, prompt?: string): Promise<{ active: boolean }> {
    // Reuse the completed question's chat so Voice receives its context without
    // duplicating the submission. A newly retained question is submitted once.
    if (prompt && (this.lastPrompt !== prompt || !this.page || this.page.isClosed())) await this.ask(prompt, signal);
    const page = this.page && !this.page.isClosed() && this.lastPrompt ? this.page : await this.freshPage(signal);
    this.voicePage = page;
    const cancel = () => { void page.close().catch(() => undefined); };
    signal.addEventListener("abort", cancel, { once: true });
    try {
      await this.ready(page, signal); this.assertOrigin(page); abort(signal);
      await page.bringToFront();
      await page.getByRole("button", { name: "Start Voice", exact: true }).click();
      abort(signal);
      page.once("close", () => this.voiceEnded());
      let sawActiveControls = await this.voiceActive(page);
      const active = sawActiveControls;
      this.voiceWatch = setInterval(() => {
        if (page.isClosed()) { this.voiceEnded(); return; }
        void (async () => {
          const nowActive = await this.voiceActive(page);
          if (this.voicePage !== page) return;
          if (nowActive && !sawActiveControls) { sawActiveControls = true; this.options.onVoiceReady?.(); }
          if (sawActiveControls && await page.getByRole("button", { name: "Start Voice", exact: true }).isVisible() && this.voicePage === page) this.voiceEnded();
        })().catch(() => undefined);
      }, 2500);
      return { active };
    } catch (error) { await page.close().catch(() => undefined); this.voiceEnded(); throw error; }
    finally { signal.removeEventListener("abort", cancel); }
  }
  private voiceEnded(): void {
    if (this.voiceWatch) clearInterval(this.voiceWatch);
    this.voiceWatch = null;
    if (!this.voicePage) return;
    this.voicePage = null; this.options.onVoiceEnd();
  }
  async endConversation(): Promise<void> {
    // Closing only our Voice tab reliably releases its WebRTC microphone,
    // including first-use/permission dialogs and changed exit-button labels.
    if (this.voicePage && !this.voicePage.isClosed()) await this.voicePage.close();
    this.voiceEnded();
  }
  async dispose(): Promise<void> {
    await this.endConversation();
    if (this.context) await this.context.close();
    this.context = null;
  }
}
export async function readChatObservation(page: Page): Promise<ChatObservation> {
  return page.evaluate(() => {
    const users = Array.from(document.querySelectorAll<HTMLElement>('[data-message-author-role="user"]'));
    const answers = Array.from(document.querySelectorAll<HTMLElement>('[data-message-author-role="assistant"]'));
    const user = users.at(-1), answer = answers.at(-1);
    const follows = !!(user && answer && (user.compareDocumentPosition(answer) & Node.DOCUMENT_POSITION_FOLLOWING));
    const turn = answer?.closest('[data-turn="assistant"]');
    return {
      userTurns: users.length, userText: user?.innerText ?? "", answer: follows ? answer!.innerText : "",
      streaming: !!document.querySelector('[aria-label="Stop answering"], [aria-label="Stop generating"]'),
      complete: !!turn?.querySelector('[aria-label="Copy response"]')
    };
  });
}
