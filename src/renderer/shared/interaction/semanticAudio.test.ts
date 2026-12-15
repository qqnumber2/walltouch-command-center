import { commitSwipeIfChanged, isSoundChoicePatch, runConfirmedSemantic } from "./semanticAudio";

describe("semantic audio ownership", () => {
  it("emits exactly once only after a confirmed async outcome", async () => {
    let resolve!: () => void;
    const operation = new Promise<void>((done) => { resolve = done; });
    const api = { requestAudioFeedback: vi.fn(async () => undefined) };
    const pending = runConfirmedSemantic(api, () => operation);
    expect(api.requestAudioFeedback).not.toHaveBeenCalled();
    resolve();
    await pending;
    expect(api.requestAudioFeedback).toHaveBeenCalledTimes(1);
    expect(api.requestAudioFeedback).toHaveBeenCalledWith("commit");
  });

  it("emits one failure only after rejection", async () => {
    const api = { requestAudioFeedback: vi.fn(async () => undefined) };
    await expect(runConfirmedSemantic(api, async () => { throw new Error("failed"); })).rejects.toThrow("failed");
    expect(api.requestAudioFeedback).toHaveBeenCalledTimes(1);
    expect(api.requestAudioFeedback).toHaveBeenCalledWith("failure");
  });

  it("emits swipe only after a changed index and never at a boundary", () => {
    const api = { requestAudioFeedback: vi.fn(async () => undefined) };
    const commit = vi.fn();
    expect(commitSwipeIfChanged(api, 1, 1, commit)).toBe(false);
    expect(api.requestAudioFeedback).not.toHaveBeenCalled();
    expect(commitSwipeIfChanged(api, 1, 2, commit)).toBe(true);
    expect(commit).toHaveBeenCalledWith(2);
    expect(api.requestAudioFeedback).toHaveBeenCalledTimes(1);
    expect(api.requestAudioFeedback).toHaveBeenCalledWith("swipe");
  });

  it("recognizes only the compact Sound setting patch so its own commit remains silent", async () => {
    expect(isSoundChoicePatch({ soundFeedback: "subtle" })).toBe(true);
    expect(isSoundChoicePatch({})).toBe(false);
    expect(isSoundChoicePatch({ colorScheme: "night" })).toBe(false);
    const api = { requestAudioFeedback: vi.fn(async () => undefined) };
    await runConfirmedSemantic(api, async () => undefined, "commit", true);
    expect(api.requestAudioFeedback).not.toHaveBeenCalled();
  });
});
