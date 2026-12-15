// @vitest-environment node
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { AskAiClient } from "./askAiClient";
import { AskAiStore, AskAiKeyStore } from "./askAiStore";
import { AskAiService } from "./askAiService";

let directory: string;
beforeEach(async () => { directory = await mkdtemp(join(tmpdir(), "walltouch-ask-ai-")); });
afterEach(async () => { await rm(directory, { recursive: true, force: true }); });
const encryption = {
  isAvailable: () => true,
  encrypt: async (value: string) => Buffer.from(value.split("").reverse().join("")),
  decrypt: async (value: Uint8Array) => Buffer.from(value).toString().split("").reverse().join("")
};
const answer = { status: "completed", output: [{ type: "message", role: "assistant", content: [{ type: "output_text", text: "A useful answer." }] }] };
function setup(fetcher = vi.fn().mockResolvedValue(new Response(JSON.stringify(answer)))) {
  const keys = new AskAiKeyStore({ filePath: join(directory, "key.json"), encryption });
  const store = new AskAiStore(join(directory, "chats.json"));
  return { keys, store, fetcher, service: new AskAiService({ store, keys, client: new AskAiClient(fetcher) }) };
}

it("does not contact the API when no key is configured", async () => {
  const { service, fetcher } = setup();
  const result = await service.send({ conversationId: null, text: "Hello" });
  expect(result.error?.code).toBe("missing-key");
  expect(result.conversations).toEqual([]);
  expect(fetcher).not.toHaveBeenCalled();
});

it("encrypts the saved key, omits it from public snapshots, and restores history across service restarts", async () => {
  const { service, keys, fetcher } = setup();
  await keys.configure("sk-private-key-for-test");
  expect(await readFile(join(directory, "key.json"), "utf8")).not.toContain("sk-private-key-for-test");
  const first = await service.send({ conversationId: null, text: "Hello" });
  expect(first.conversations[0].messages.map((m) => m.text)).toEqual(["Hello", "A useful answer."]);
  expect(JSON.stringify(first)).not.toContain("sk-private");
  const restarted = setup(fetcher);
  const restored = await restarted.service.getSnapshot();
  expect(restored.conversations).toEqual(first.conversations);
  await restarted.service.send({ conversationId: first.conversations[0].id, text: "Explain more" });
  const request = JSON.parse(fetcher.mock.calls[1][1].body);
  expect(request.input).toEqual([{ role: "user", content: "Hello" }, { role: "assistant", content: "A useful answer." }, { role: "user", content: "Explain more" }]);
  expect(request.store).toBe(false);
  expect(request.tools).toBeUndefined();
  expect(request).not.toHaveProperty("previous_response_id");
});

it("retains a failed prompt for explicit retry without duplicating it or leaking API errors", async () => {
  const fetcher = vi.fn().mockResolvedValueOnce(new Response('{"error":{"message":"sk-secret"}}', { status: 429 }))
    .mockResolvedValueOnce(new Response(JSON.stringify(answer)));
  const { service, keys } = setup(fetcher);
  await keys.configure("sk-private-test");
  const failed = await service.send({ conversationId: null, text: "Hello" });
  expect(failed.error?.code).toBe("rate-limit");
  expect(JSON.stringify(failed)).not.toContain("sk-secret");
  const chat = failed.conversations[0];
  expect(chat.messages[0].status).toBe("failed");
  const retried = await service.send({ conversationId: chat.id, text: "Hello", retryMessageId: chat.messages[0].id });
  expect(retried.conversations[0].messages.map((m) => m.role)).toEqual(["user", "assistant"]);
});

it("rejects extra context payloads before making a request", async () => {
  const { service, fetcher } = setup();
  await expect(service.send({ conversationId: null, text: "Hello", snapshot: { calendar: "private" } } as never)).rejects.toThrow();
  expect(fetcher).not.toHaveBeenCalled();
});

it("blocks duplicate sends while a response is pending", async () => {
  let finish!: (value: Response) => void;
  const fetcher = vi.fn(() => new Promise<Response>((resolve) => { finish = resolve; }));
  const { service, keys } = setup(fetcher);
  await keys.configure("sk-private-test");
  const pending = service.send({ conversationId: null, text: "Hello" });
  await vi.waitFor(() => expect(fetcher).toHaveBeenCalledTimes(1));
  expect((await service.getSnapshot()).pendingConversationId).not.toBeNull();
  expect((await service.send({ conversationId: null, text: "Again" })).error?.code).toBe("busy");
  finish(new Response(JSON.stringify(answer)));
  expect((await pending).pendingConversationId).toBeNull();
});

it("refuses to overwrite unreadable saved history", async () => {
  const { writeFile } = await import("node:fs/promises");
  await writeFile(join(directory, "chats.json"), "broken history");
  const { service, keys, fetcher } = setup();
  await keys.configure("sk-private-test");
  expect((await service.send({ conversationId: null, text: "Hello" })).error?.code).toBe("storage");
  expect(await readFile(join(directory, "chats.json"), "utf8")).toBe("broken history");
  expect(fetcher).not.toHaveBeenCalled();
});

it("does not save a plaintext key if device encryption is unavailable", async () => {
  const keys = new AskAiKeyStore({ filePath: join(directory, "unavailable.json"), encryption: { ...encryption, isAvailable: () => false } });
  await expect(keys.configure("sk-private-test")).rejects.toThrow(/saved/);
  await expect(readFile(join(directory, "unavailable.json"))).rejects.toThrow();
});

it("marks an interrupted saved request as retryable without automatically billing another request", async () => {
  const { store, service, fetcher } = setup();
  await store.write({ version: 1, conversations: [{ id: "chat-1", title: "Interrupted", updatedAt: "2026-09-11T12:00:00.000Z", messages: [{ id: "message-1", role: "user", text: "Explain this", status: "pending", createdAt: "2026-09-11T12:00:00.000Z" }] }] });
  const restored = await service.getSnapshot();
  expect(restored.conversations[0].messages[0].status).toBe("failed");
  expect(restored.pendingConversationId).toBeNull();
  expect(fetcher).not.toHaveBeenCalled();
});

it("rejects incomplete API output instead of saving it as a complete answer", async () => {
  const fetcher = vi.fn().mockResolvedValue(new Response(JSON.stringify({ ...answer, status: "incomplete" })));
  const { service, keys } = setup(fetcher);
  await keys.configure("sk-private-test");
  const result = await service.send({ conversationId: null, text: "Hello" });
  expect(result.error?.code).toBe("invalid-response");
  expect(result.conversations[0].messages.map((message) => message.status)).toEqual(["failed"]);
  expect(fetcher).toHaveBeenCalledTimes(1);
});

it("removes a saved key without removing the user's saved chats", async () => {
  const { service, keys, fetcher } = setup();
  await keys.configure("sk-private-test");
  await service.send({ conversationId: null, text: "Hello" });
  const disconnected = await service.configureKey(null);
  expect(disconnected.configured).toBe(false);
  expect(disconnected.conversations[0].messages).toHaveLength(2);
  expect(fetcher).toHaveBeenCalledTimes(1);
});
