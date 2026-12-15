// @vitest-environment node
import { buildJarvisQuestion, jarvisChatRequestSchema, spokenJarvisAnswer } from "./jarvisChat";
it("preserves question text inside a concise spoken-answer prompt", () => {
  expect(buildJarvisQuestion('Why is "blue" blue?\nExplain simply.')).toContain('Question: Why is "blue" blue?\nExplain simply.');
  expect(buildJarvisQuestion("hello")).toContain("two or three concise sentences");
});
it("rejects empty, oversized and privileged request fields", () => {
  expect(jarvisChatRequestSchema.safeParse({ action: "ask", text: " " }).success).toBe(false);
  expect(jarvisChatRequestSchema.safeParse({ action: "ask", text: "a".repeat(2001) }).success).toBe(false);
  expect(jarvisChatRequestSchema.safeParse({ action: "setup", url: "https://bad.example" }).success).toBe(false);
});
it("keeps short answers intact and announces long-answer truncation", () => {
  expect(spokenJarvisAnswer("Four.")).toBe("Four.");
  const spoken = spokenJarvisAnswer("A sentence. ".repeat(300));
  expect(spoken.length).toBeLessThanOrEqual(1200);
  expect(spoken).toContain("rest of the answer");
});
