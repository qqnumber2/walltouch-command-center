import { z } from "zod";

export const jarvisChatRequestSchema = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("local"), text: z.string().trim().min(1).max(2000), followUp: z.literal(true).optional() }),
  z.strictObject({ action: z.literal("google"), text: z.string().trim().min(1).max(2000) }),
  z.strictObject({ action: z.literal("ask"), text: z.string().trim().min(1).max(2000), followUp: z.literal(true).optional() }),
  z.strictObject({ action: z.literal("conversation"), text: z.string().trim().min(1).max(2000).optional() }),
  z.strictObject({ action: z.enum(["get", "setup", "check-login", "cancel", "return", "show", "prepare-local", "install-ollama"]) })
]);
export type JarvisChatRequest = z.infer<typeof jarvisChatRequestSchema>;
export const jarvisChatStateSchema = z.strictObject({
  phase: z.enum(["idle", "opening", "needs-user", "waiting", "answer", "voice-setup", "conversation", "error"]),
  suggestedRoutine: z.string().min(1).max(80).optional(),
  answer: z.string().max(32000), message: z.string().max(500), chatUrl: z.string().max(2048)
});
export type JarvisChatState = z.infer<typeof jarvisChatStateSchema>;
export const isExternalVoice = (state: JarvisChatState): boolean => state.phase === "conversation" || state.phase === "voice-setup";
export const initialJarvisChatState: JarvisChatState = { phase: "idle", answer: "", message: "", chatUrl: "" };
export interface JarvisChatApi {
  jarvisChat?: (request: JarvisChatRequest) => Promise<JarvisChatState>;
  onJarvisChatState?: (listener: (state: JarvisChatState) => void) => () => void;
}
export function buildJarvisQuestion(text: string): string {
  const request = jarvisChatRequestSchema.parse({ action: "ask", text });
  if (request.action !== "ask") throw new Error("Question required");
  return "Answer the following spoken question in two or three concise sentences suitable for reading aloud. Use plain language and avoid Markdown formatting unless essential. If the question is unclear, ask one brief clarifying question.\n\nQuestion: " + request.text;
}
export function spokenJarvisAnswer(text: string): string {
  const plain = text.replace(/https?:\/\/\S+/g, "the linked source").replace(/[*#`]/g, "").trim();
  if (plain.length <= 1200) return plain;
  const sample = plain.slice(0, 1080);
  const end = Math.max(sample.lastIndexOf(". "), sample.lastIndexOf("? "), sample.lastIndexOf("! "));
  return `${sample.slice(0, end > 0 ? end + 1 : sample.lastIndexOf(" "))} You can read the rest of the answer on screen.`;
}
