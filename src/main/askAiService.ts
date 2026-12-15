import { randomUUID } from "node:crypto";
import { ASK_AI_MODEL, askAiErrorMessages, askAiSendRequestSchema, type AskAiDocument, type AskAiErrorCode, type AskAiSnapshot, type AskAiSendRequest } from "../shared/askAi";
import { AskAiClient, AskAiFailure } from "./askAiClient";
import type { AskAiKeyStore, AskAiStore } from "./askAiStore";

interface Options { store: AskAiStore; keys: AskAiKeyStore; client: AskAiClient }
export class AskAiService {
  private document: AskAiDocument | null = null;
  private loading: Promise<void> | null = null;
  private pendingConversationId: string | null = null;
  private busy = false;
  private error: AskAiSnapshot["error"] = null;
  constructor(private readonly options: Options) {}

  async getSnapshot(): Promise<AskAiSnapshot> {
    await this.initialize();
    return this.snapshot();
  }
  async configureKey(key: string | null): Promise<AskAiSnapshot> {
    if (this.busy) return this.failed("busy");
    await this.options.keys.configure(key);
    if (this.error?.code === "missing-key" || this.error?.code === "invalid-key") this.error = null;
    return this.getSnapshot();
  }
  async send(raw: AskAiSendRequest): Promise<AskAiSnapshot> {
    const request = askAiSendRequestSchema.parse(raw);
    if (this.busy) return this.failed("busy");
    this.busy = true;
    let messageId: string | null = null;
    try {
      await this.initialize();
      if (!this.document) return await this.failed("storage");
      const key = await this.options.keys.read();
      if (!key) return await this.failed("missing-key");
      const candidate = structuredClone(this.document);
      let conversation = request.conversationId ? candidate.conversations.find((chat) => chat.id === request.conversationId) : null;
      if (request.conversationId && !conversation) return await this.failed("not-found");
      const now = new Date().toISOString();
      if (!conversation) {
        if (request.retryMessageId) return await this.failed("not-found");
        if (candidate.conversations.length >= 40) return await this.failed("limit");
        conversation = { id: randomUUID(), title: request.text.slice(0, 80), updatedAt: now, messages: [] };
        candidate.conversations.unshift(conversation);
      }
      if (request.retryMessageId) {
        const last = conversation.messages.at(-1);
        if (!last || last.id !== request.retryMessageId || last.role !== "user" || last.status !== "failed" || last.text !== request.text) return await this.failed("not-found");
        last.status = "pending";
        messageId = last.id;
      } else {
        if (conversation.messages.length >= 99 || conversation.messages.reduce((total, message) => total + message.text.length, request.text.length) > 100_000) return await this.failed("limit");
        messageId = randomUUID();
        conversation.messages.push({ id: messageId, role: "user", text: request.text, createdAt: now, status: "pending" });
      }
      conversation.updatedAt = now;
      await this.options.store.write(candidate);
      this.document = candidate;
      this.pendingConversationId = conversation.id;
      this.error = null;
      const answer = await this.options.client.respond(key, conversation.messages);
      const completed = structuredClone(candidate);
      const finished = completed.conversations.find((chat) => chat.id === conversation.id)!;
      finished.messages.find((message) => message.id === messageId)!.status = "complete";
      finished.messages.push({ id: randomUUID(), role: "assistant", text: answer, createdAt: new Date().toISOString(), status: "complete" });
      finished.updatedAt = new Date().toISOString();
      await this.options.store.write(completed);
      this.document = completed;
      this.error = null;
    } catch (error) {
      const code = error instanceof AskAiFailure ? error.code : "storage";
      this.error = { code, message: askAiErrorMessages[code] };
      if (this.document && messageId) {
        const message = this.document.conversations.flatMap((chat) => chat.messages).find((entry) => entry.id === messageId);
        if (message) {
          message.status = "failed";
          try { await this.options.store.write(this.document); } catch { this.error = { code: "storage", message: askAiErrorMessages.storage }; }
        }
      }
    } finally { this.busy = false; this.pendingConversationId = null; }
    return this.snapshot();
  }

  private async initialize(): Promise<void> {
    if (this.document) return;
    if (!this.loading) this.loading = (async () => {
      try {
        const document = await this.options.store.read();
        // A process restart must never auto-resend a potentially billed request.
        let interrupted = false;
        for (const chat of document.conversations) for (const message of chat.messages) if (message.status === "pending") { message.status = "failed"; interrupted = true; }
        if (interrupted) await this.options.store.write(document);
        this.document = document;
        this.error = null;
      } catch { this.error = { code: "storage", message: askAiErrorMessages.storage }; }
    })().finally(() => { this.loading = null; });
    await this.loading;
  }
  private async failed(code: AskAiErrorCode): Promise<AskAiSnapshot> {
    return { ...await this.snapshot(), error: { code, message: askAiErrorMessages[code] } };
  }
  private async snapshot(): Promise<AskAiSnapshot> {
    return { configured: Boolean(await this.options.keys.read()), model: ASK_AI_MODEL, conversations: structuredClone(this.document?.conversations ?? []), pendingConversationId: this.pendingConversationId, error: this.error };
  }
}
