const model = "qwen2.5:1.5b";
const host = "http://127.0.0.1:11434/api";
export type ConversationTurn = { role: "user" | "assistant"; content: string };

async function post(endpoint: "chat" | "pull", payload: Record<string, unknown>, signal: AbortSignal): Promise<Response> {
  let response: Response;
  try {
    response = await fetch(host + "/" + endpoint, {
      method: "POST", redirect: "error", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model, stream: false, ...payload }), signal
    });
  } catch (error) {
    if (signal.aborted) throw error;
    throw new Error("Install and start Ollama for Windows, then choose Download local conversation model.", { cause: error });
  }
  if (endpoint === "chat" && response.status === 404) throw new Error("Choose Download local conversation model in JARVIS first.");
  if (!response.ok) throw new Error(endpoint === "pull" ? "Ollama could not download the model. Check the internet connection and free disk space." : "Ollama could not answer. Check that it is running on this PC.");
  return response;
}

export async function prepareLocalConversation(signal: AbortSignal): Promise<void> {
  const response = await post("pull", {}, signal);
  if ((await response.json())?.status !== "success") throw new Error("Ollama did not finish downloading the model. Try again.");
}

export async function askLocalConversation(text: string, history: ConversationTurn[], signal: AbortSignal, routines: string[]): Promise<{ answer: string; suggestedRoutine?: string }> {
  const routing = routines.length ? " For a request to start a household activity, choose a routine ONLY if its name clearly fits. For a question, negation, or uncertain match choose an empty routine. Return JSON containing routine and answer. Names you can suggest: " + JSON.stringify(routines) : "";
  const response = await post("chat", {
    ...(routines.length ? { format: { type: "object", properties: { routine: { type: "string", enum: ["", ...routines] }, answer: { type: "string" } }, required: ["routine", "answer"], additionalProperties: false } } : {}),
    messages: [{ role: "system", content: "You are JARVIS, a conversational voice assistant. Answer in plain English in one to three sentences. Ask a brief question if unclear. You have no live web access or device tools. Never claim to operate devices, search the web or know current events. For a live search suggest saying Google followed by the query." + routing }, ...history, { role: "user", content: text }],
    options: { num_ctx: 4096, num_predict: 180 }
  }, signal);
  const result = await response.json();
  if (result?.done !== true || result?.message?.role !== "assistant" || typeof result.message.content !== "string" || !result.message.content.trim()) throw new Error("The local model returned no completed answer. Try asking again.");
  const content = result.message.content.trim();
  if (!routines.length) return { answer: content.slice(0, 32000) };
  let choice;
  try { choice = JSON.parse(content); } catch { throw new Error("I didn't understand that. Could you rephrase it?"); }
  if (choice && routines.includes(choice.routine)) return { answer: "Did you mean your " + choice.routine + " routine?", suggestedRoutine: choice.routine };
  if (choice?.routine !== "" || typeof choice.answer !== "string" || !choice.answer.trim()) throw new Error("I didn't understand that. Could you rephrase it?");
  return { answer: choice.answer.trim().slice(0, 32000) };
}
