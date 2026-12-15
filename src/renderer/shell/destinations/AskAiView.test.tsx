import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { AskAiShellApi, AskAiSnapshot } from "../../../shared/askAi";
import { AskAiView } from "./AskAiView";

const empty: AskAiSnapshot = { configured: false, model: "gpt-4.1-mini", conversations: [], pendingConversationId: null, error: null };
function api(snapshot = empty): AskAiShellApi {
  return { getAskAi: vi.fn().mockResolvedValue(snapshot), configureAskAiKey: vi.fn().mockResolvedValue({ ...snapshot, configured: true }), openAskAiSetup: vi.fn().mockResolvedValue(undefined), sendAskAi: vi.fn().mockResolvedValue(snapshot) };
}
it("explains separate API billing and requires a key before sending", async () => {
  render(<AskAiView api={api()} />);
  expect(await screen.findByText(/billing is separate from ChatGPT/i)).toBeVisible();
  expect(screen.getByRole("button", { name: "Send message" })).toBeDisabled();
  expect(screen.getByLabelText("OpenAI API key")).toHaveAttribute("type", "password");
});
it("clears the password after configuring the key and enables chat", async () => {
  const client = api();
  const user = userEvent.setup();
  render(<AskAiView api={client} />);
  const key = await screen.findByLabelText("OpenAI API key");
  await user.type(key, "sk-private-test");
  await user.click(screen.getByRole("button", { name: "Save API key" }));
  await waitFor(() => expect(client.configureAskAiKey).toHaveBeenCalledWith("sk-private-test"));
  expect(screen.queryByDisplayValue("sk-private-test")).not.toBeInTheDocument();
  await user.type(screen.getByLabelText("Your message"), "Hello");
  expect(screen.getByRole("button", { name: "Send message" })).toBeEnabled();
});
it("restores a saved chat and sends a follow-up in the same conversation", async () => {
  const snapshot: AskAiSnapshot = { ...empty, configured: true, conversations: [{ id: "chat-1", title: "First question", updatedAt: "2026-09-11T12:00:00.000Z", messages: [{ id: "msg-1", role: "assistant", text: "Saved answer", status: "complete", createdAt: "2026-09-11T12:00:00.000Z" }] }] };
  const client = api(snapshot);
  const user = userEvent.setup();
  render(<AskAiView api={client} />);
  expect(await screen.findByText("Saved answer")).toBeVisible();
  await user.type(screen.getByLabelText("Your message"), "Tell me more");
  await user.click(screen.getByRole("button", { name: "Send message" }));
  await waitFor(() => expect(client.sendAskAi).toHaveBeenCalledWith({ conversationId: "chat-1", text: "Tell me more" }));
});
it("retains a draft when a request fails before it is saved", async () => {
  const client = api({ ...empty, configured: true });
  client.sendAskAi = vi.fn().mockRejectedValue(new Error("sensitive provider error"));
  const user = userEvent.setup();
  render(<AskAiView api={client} />);
  await screen.findByText(/Ask anything/i);
  await user.type(screen.getByLabelText("Your message"), "Keep this draft");
  await user.click(screen.getByRole("button", { name: "Send message" }));
  expect(await screen.findByRole("alert")).toHaveTextContent(/could not/i);
  expect(screen.getByLabelText("Your message")).toHaveValue("Keep this draft");
  expect(screen.queryByText("sensitive provider error")).not.toBeInTheDocument();
});

it.each(["storage", "limit"] as const)("preserves repeated text when %s prevents the new message from being saved", async (code) => {
  const snapshot: AskAiSnapshot = { ...empty, configured: true, conversations: [{ id: "chat-1", title: "Earlier conversation", updatedAt: "2026-09-11T12:00:00.000Z", messages: [{ id: "old-message", role: "user", text: "Explain more", status: "complete", createdAt: "2026-09-11T12:00:00.000Z" }] }] };
  const client = api(snapshot);
  client.sendAskAi = vi.fn().mockResolvedValue({ ...snapshot, error: { code, message: "This message could not be saved." } });
  const user = userEvent.setup();
  render(<AskAiView api={client} />);
  await screen.findByText("Explain more");
  await user.type(screen.getByLabelText("Your message"), "Explain more");
  await user.click(screen.getByRole("button", { name: "Send message" }));
  await screen.findByRole("alert");
  expect(screen.getByLabelText("Your message")).toHaveValue("Explain more");
});

it("clears repeated draft text only when a new user message is persisted", async () => {
  const message = { id: "old-message", role: "user" as const, text: "Explain more", status: "complete" as const, createdAt: "2026-09-11T12:00:00.000Z" };
  const chat = { id: "chat-1", title: "Earlier conversation", updatedAt: message.createdAt, messages: [message] };
  const client = api({ ...empty, configured: true, conversations: [chat] });
  client.sendAskAi = vi.fn().mockResolvedValue({ ...empty, configured: true, conversations: [{ ...chat, messages: [message, { ...message, id: "new-message", status: "failed" }] }], error: { code: "unavailable", message: "Answer unavailable." } });
  const user = userEvent.setup();
  render(<AskAiView api={client} />);
  await screen.findByText("Explain more");
  await user.type(screen.getByLabelText("Your message"), "Explain more");
  await user.click(screen.getByRole("button", { name: "Send message" }));
  await screen.findByRole("alert");
  expect(screen.getByLabelText("Your message")).toHaveValue("");
});
