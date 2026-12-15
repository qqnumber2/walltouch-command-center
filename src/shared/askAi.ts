import { z } from "zod";

export const ASK_AI_MODEL = "gpt-4.1-mini";
export const ASK_AI_PROMPT_LIMIT = 8_000;
const id = z.string().min(1).max(100).regex(/^[a-zA-Z0-9_-]+$/);
export const askAiKeySchema = z.string().trim().min(8).max(4096).regex(/^[\x21-\x7e]+$/);
export const askAiNoPayloadSchema = z.strictObject({});
export const askAiConfigureKeySchema = z.strictObject({ key: askAiKeySchema.nullable() });
export const askAiSendRequestSchema = z.strictObject({
  conversationId: id.nullable(),
  text: z.string().trim().min(1).max(ASK_AI_PROMPT_LIMIT),
  retryMessageId: id.optional()
});
export type AskAiSendRequest = z.infer<typeof askAiSendRequestSchema>;
export const askAiMessageSchema = z.strictObject({
  id, role: z.enum(["user", "assistant"]), text: z.string().min(1).max(32_000),
  createdAt: z.string().datetime(), status: z.enum(["complete", "pending", "failed"])
});
export type AskAiMessage = z.infer<typeof askAiMessageSchema>;
export const askAiConversationSchema = z.strictObject({
  id, title: z.string().min(1).max(80), updatedAt: z.string().datetime(),
  messages: z.array(askAiMessageSchema).max(100)
});
export type AskAiConversation = z.infer<typeof askAiConversationSchema>;
export const askAiDocumentSchema = z.strictObject({ version: z.literal(1), conversations: z.array(askAiConversationSchema).max(40) });
export type AskAiDocument = z.infer<typeof askAiDocumentSchema>;
export const askAiErrorCodeSchema = z.enum(["missing-key", "invalid-key", "rate-limit", "unavailable", "timeout", "invalid-response", "storage", "busy", "limit", "not-found"]);
export type AskAiErrorCode = z.infer<typeof askAiErrorCodeSchema>;
export const askAiSnapshotSchema = z.strictObject({
  configured: z.boolean(), model: z.string().min(1).max(80), conversations: z.array(askAiConversationSchema).max(40),
  pendingConversationId: id.nullable(),
  error: z.strictObject({ code: askAiErrorCodeSchema, message: z.string().max(500) }).nullable()
});
export type AskAiSnapshot = z.infer<typeof askAiSnapshotSchema>;
export interface AskAiShellApi {
  getAskAi(): Promise<AskAiSnapshot>;
  sendAskAi(request: AskAiSendRequest): Promise<AskAiSnapshot>;
  configureAskAiKey(key: string | null): Promise<AskAiSnapshot>;
  openAskAiSetup(): Promise<void>;
}

export const askAiErrorMessages: Record<AskAiErrorCode, string> = {
  "missing-key": "Add an OpenAI API key to send a message. API billing is separate from ChatGPT.",
  "invalid-key": "OpenAI rejected this key or its permissions. Check your API key in connection settings.",
  "rate-limit": "OpenAI could not accept the request. Check API credits and limits, then retry when ready.",
  unavailable: "OpenAI is unavailable. Check your internet connection and retry when ready.",
  timeout: "The request timed out. No automatic retry was sent. You can retry when ready.",
  "invalid-response": "OpenAI did not return a complete text answer. You can retry when ready.",
  storage: "Chat history could not be read or saved. Check available disk space and file access before retrying.",
  busy: "An answer is already on the way. Wait for it before sending again.",
  limit: "This chat or saved history has reached its limit. Start a new chat if this conversation is full.",
  "not-found": "That conversation or failed message is no longer available. Open a saved chat or start a new one."
};
