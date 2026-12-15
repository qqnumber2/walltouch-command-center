import { buildJarvisQuestion, initialJarvisChatState, isExternalVoice, jarvisChatRequestSchema, type JarvisChatRequest, type JarvisChatState } from "../shared/jarvisChat";
import type { ChatBrowserPort } from "./jarvisChatBrowser";
import { askLocalConversation, prepareLocalConversation, type ConversationTurn } from "./localConversation";
export class JarvisChatService {
  private state: JarvisChatState = { ...initialJarvisChatState };
  private localHistory: ConversationTurn[] = [];
  private controller: AbortController | null = null;
  private generation = 0;
  constructor(private readonly options: { browser: ChatBrowserPort; routineNames?: () => Promise<string[]>; publish: (state: JarvisChatState) => void; stopVoice: () => void; restore: () => void }) {}
  getSnapshot(): JarvisChatState { return { ...this.state }; }
  private set(patch: Partial<JarvisChatState>): JarvisChatState { this.state = { ...this.state, suggestedRoutine: undefined, ...patch }; this.options.publish(this.getSnapshot()); return this.getSnapshot(); }
  onVoiceEnd(): void {
    if (isExternalVoice(this.state)) { this.set({ phase: "idle", message: "ChatGPT Voice ended. Local listening can resume." }); this.options.restore(); }
  }
  onVoiceReady(): void {
    if (this.state.phase === "voice-setup") this.set({ phase: "conversation", message: "ChatGPT Voice is active. Return here to end the conversation." });
  }
  async run(raw: JarvisChatRequest): Promise<JarvisChatState> {
    const request = jarvisChatRequestSchema.parse(raw);
    if (request.action === "get") return this.getSnapshot();
    if (request.action === "cancel" || request.action === "return") {
      this.localHistory = [];
      this.generation++; this.controller?.abort(); this.controller = null; this.options.stopVoice();
      try { await this.options.browser.endConversation(); }
      catch { return this.set({ phase: "conversation", message: "Close Voice in ChatGPT first. Local listening remains paused." }); }
      this.options.restore(); return this.set({ ...initialJarvisChatState });
    }
    if (request.action === "show") { await this.options.browser.show(); return this.getSnapshot(); }
    if (this.controller || isExternalVoice(this.state)) throw new Error("JARVIS is busy. Stop or return from ChatGPT first.");
    const local = request.action === "local" || request.action === "prepare-local";
    if (request.action !== "local" || !request.followUp) this.localHistory = [];
    const controller = new AbortController(); this.controller = controller;
    const token = ++this.generation; this.options.stopVoice();
    this.set({ ...initialJarvisChatState, phase: "opening", message: local ? "Connecting to Ollama on this PC." : "Opening ChatGPT." });
    const timer = setTimeout(() => controller.abort(new DOMException("Request timed out", "TimeoutError")), request.action === "prepare-local" ? 20 * 60_000 : 120_000);
    try {
      if (request.action === "prepare-local") {
        this.set({ phase: "waiting", message: "Downloading the local conversation model (about 1 GB)." });
        await prepareLocalConversation(controller.signal);
        if (token === this.generation && !controller.signal.aborted) this.set({ phase: "idle", message: "The local conversation model is ready." });
      } else if (request.action === "local") {
        this.set({ phase: "waiting", message: "Thinking on this PC." });
        const routines = await this.options.routineNames?.().catch(() => []) ?? [];
        if (controller.signal.aborted) throw controller.signal.reason;
        const reply = await askLocalConversation(request.text, this.localHistory, controller.signal, routines);
        const answer = reply.answer;
        if (token === this.generation && !controller.signal.aborted) {
          this.localHistory.push({ role: "user", content: request.text }, { role: "assistant", content: answer.slice(0, 1200) });
          this.localHistory = this.localHistory.slice(-6);
          this.set({ phase: "answer", ...reply, chatUrl: "", message: "" });
        }
      } else if (request.action === "setup") {
        await this.options.browser.setup(controller.signal);
        if (token === this.generation) this.set({ phase: "needs-user", message: "Use your original sign-in method in the Edge window. Once your chats appear, close that window and select Check ChatGPT connection." });
      } else if (request.action === "check-login") {
        await this.options.browser.checkLogin(controller.signal);
        if (token === this.generation && !controller.signal.aborted) {
          this.set({ phase: "idle", message: "ChatGPT is signed in and ready for questions." });
          this.options.restore();
        }
      } else if (request.action === "conversation") {
        const result = await this.options.browser.conversation(controller.signal, request.text ? buildJarvisQuestion(request.text) : undefined);
        if (token === this.generation && !controller.signal.aborted) this.set({ phase: result.active ? "conversation" : "voice-setup", message: result.active ? "ChatGPT Voice is active. Return here to end the conversation." : "ChatGPT Voice is still starting. Complete microphone permission or Voice setup in its window. Local listening is paused." });
      } else if (request.action === "google") {
        this.set({ phase: "waiting", message: "Searching Google." });
        const result = await this.options.browser.searchGoogle(request.text, controller.signal);
        if (token === this.generation && !controller.signal.aborted) {
          this.set({ phase: "answer", answer: result.answer, chatUrl: result.chatUrl, message: "" });
          this.options.restore();
        }
      } else if (request.action === "ask") {
        this.set({ phase: "waiting", message: "Waiting for ChatGPT. Your question is sent once; please leave this chat open." });
        const answer = await this.options.browser.ask(buildJarvisQuestion(request.text), controller.signal, request.followUp);
        if (token === this.generation && !controller.signal.aborted) {
          if (!answer.answer.trim()) throw new Error("ChatGPT did not return an answer.");
          this.set({ phase: "answer", answer: answer.answer.slice(0, 32000), chatUrl: answer.chatUrl.slice(0, 2048), message: "" }); this.options.restore();
        }
      }
    } catch (error) {
      if (token === this.generation) {
        this.set({ phase: "error", message: controller.signal.aborted && local ? "Ollama timed out. Check that it is running and try again." : controller.signal.aborted ? "ChatGPT timed out. Check its chat before retrying; your question may already have been sent." : (error instanceof Error ? error.message : "ChatGPT is unavailable.").slice(0, 500) });
        this.options.restore();
      }
    } finally { clearTimeout(timer); if (this.controller === controller) this.controller = null; }
    return this.getSnapshot();
  }
  async dispose(): Promise<void> { this.localHistory = []; this.generation++; this.controller?.abort(); this.controller = null; this.state = { ...initialJarvisChatState }; await this.options.browser.dispose(); }
}
