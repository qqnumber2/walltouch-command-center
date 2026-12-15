import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PhotoItem } from "../../../shared/contracts";
import { useHomePhotoCycle } from "./useHomePhotoCycle";

const photos: PhotoItem[] = [
  { id: "one", name: "C:\\Private\\One.jpg", url: `walltouch-media://photo/${"1".repeat(40)}` },
  { id: "two", name: "D:\\Family\\Two.jpg", url: `walltouch-media://photo/${"2".repeat(40)}` },
  { id: "three", name: "Three.jpg", url: `walltouch-media://photo/${"3".repeat(40)}` }
];

describe("useHomePhotoCycle", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("advances only while Home is active and visible", () => {
    const { result, rerender } = renderHook(({ active, suspended }) => useHomePhotoCycle({ photos, initialPhotoId: "two", intervalSeconds: 15, active, suspended, libraryKey: "folder-a" }), { initialProps: { active: true, suspended: false } });
    expect(result.current?.id).toBe("two");
    act(() => vi.advanceTimersByTime(15_000));
    expect(result.current?.id).toBe("three");
    rerender({ active: false, suspended: false });
    act(() => vi.advanceTimersByTime(30_000));
    expect(result.current?.id).toBe("three");
    rerender({ active: true, suspended: true });
    act(() => vi.advanceTimersByTime(30_000));
    expect(result.current?.id).toBe("three");
  });

  it("pauses while the document is hidden and resumes from the pictured item", () => {
    const { result } = renderHook(() => useHomePhotoCycle({ photos, initialPhotoId: null, intervalSeconds: 15, active: true, suspended: false, libraryKey: "folder-a" }));
    Object.defineProperty(document, "visibilityState", { configurable: true, value: "hidden" });
    act(() => document.dispatchEvent(new Event("visibilitychange")));
    act(() => vi.advanceTimersByTime(30_000));
    expect(result.current?.id).toBe("one");
    Object.defineProperty(document, "visibilityState", { configurable: true, value: "visible" });
    act(() => document.dispatchEvent(new Event("visibilitychange")));
    act(() => vi.advanceTimersByTime(15_000));
    expect(result.current?.id).toBe("two");
  });

  it("resets safely for a folder switch and preserves the current item across a list refresh", () => {
    const { result, rerender } = renderHook(({ items, libraryKey }) => useHomePhotoCycle({ photos: items, initialPhotoId: null, intervalSeconds: 15, active: true, suspended: false, libraryKey }), { initialProps: { items: photos, libraryKey: "folder-a" } });
    act(() => vi.advanceTimersByTime(15_000));
    expect(result.current?.id).toBe("two");
    rerender({ items: [photos[2]!, photos[1]!], libraryKey: "folder-a" });
    expect(result.current?.id).toBe("two");
    rerender({ items: [photos[2]!], libraryKey: "folder-b" });
    expect(result.current?.id).toBe("three");
  });

  it("does not schedule cycling for empty, single, or unsafe remote lists", () => {
    const unsafe: PhotoItem = { id: "remote", name: "https://user:secret@example.test/private.jpg", url: "https://user:secret@example.test/private.jpg" };
    const { result, rerender } = renderHook(({ items }) => useHomePhotoCycle({ photos: items, initialPhotoId: null, intervalSeconds: 15, active: true, suspended: false, libraryKey: "folder" }), { initialProps: { items: [] as PhotoItem[] } });
    expect(result.current).toBeNull();
    expect(vi.getTimerCount()).toBe(0);
    rerender({ items: [unsafe, photos[0]!] });
    expect(result.current?.id).toBe("one");
    expect(vi.getTimerCount()).toBe(0);
  });

  it("projects only the production photo capability URL shape", () => {
    const impostors: PhotoItem[] = [
      { id: "legacy", name: "Legacy.jpg", url: `walltouch-photo://library/${"a".repeat(40)}` },
      { id: "other-host", name: "Other.jpg", url: `walltouch-media://spotify/${"b".repeat(64)}` },
      { id: "short", name: "Short.jpg", url: "walltouch-media://photo/short" },
      { id: "port", name: "Port.jpg", url: `walltouch-media://photo:123/${"c".repeat(40)}` }
    ];
    const { result } = renderHook(() => useHomePhotoCycle({ photos: impostors, initialPhotoId: null, intervalSeconds: 15, active: true, suspended: false, libraryKey: "folder" }));
    expect(result.current).toBeNull();
    expect(vi.getTimerCount()).toBe(0);
  });
});
