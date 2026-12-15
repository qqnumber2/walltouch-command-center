import { ASK_AI_MODEL, type AskAiErrorCode, type AskAiMessage } from "../shared/askAi";

export class AskAiFailure extends Error {
  constructor(readonly code: AskAiErrorCode) { super(code); }
}

/** Only explicitly submitted chat messages cross this boundary. No app snapshot or tools. */
export class AskAiClient {
  constructor(private readonly fetcher: typeof fetch = fetch) {}

  async respond(key: string, messages: readonly AskAiMessage[]): Promise<string> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 60_000);
    try {
      const response = await this.fetcher("https://api.openai.com/v1/responses", {
        method: "POST", redirect: "error", signal: controller.signal,
        headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          model: ASK_AI_MODEL, store: false, max_output_tokens: 2_048,
          instructions: "You are a helpful assistant inside WallTouch. Be clear and concise. You can only read this conversation; you have no access to calendars, tasks, lights, account data, live web information, or device controls. Never claim to have performed actions. Use plain text that is easy to read on a touchscreen.",
          input: messages.filter((message) => message.status !== "failed").map(({ role, text }) => ({ role, content: text }))
        })
      });
      if (!response.ok) throw new AskAiFailure(response.status === 401 || response.status === 403 ? "invalid-key" : response.status === 429 ? "rate-limit" : "unavailable");
      const payload = await response.json() as { status?: unknown; output?: unknown };
      if (payload.status !== "completed" || !Array.isArray(payload.output)) throw new AskAiFailure("invalid-response");
      const parts: string[] = [];
      for (const item of payload.output) {
        if (item?.type !== "message" || item.role !== "assistant" || !Array.isArray(item.content)) continue;
        for (const part of item.content) {
          if (part?.type === "output_text" && typeof part.text === "string") parts.push(part.text);
          if (part?.type === "refusal" && typeof part.refusal === "string") parts.push(part.refusal);
        }
      }
      const answer = parts.join("\n").trim();
      if (!answer || answer.length > 32_000) throw new AskAiFailure("invalid-response");
      return answer;
    } catch (error) {
      if (error instanceof AskAiFailure) throw error;
      throw new AskAiFailure(controller.signal.aborted ? "timeout" : "unavailable");
    } finally { clearTimeout(timeout); }
  }
}
