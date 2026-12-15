import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { TvSharingPanel } from "./TvSharingPanel";
afterEach(cleanup);
function api() { return { listSources: vi.fn(async () => [{ id: "window:1:0", name: "Video browser", kind: "window" as const }]), getStatus: vi.fn(async () => ({ state: "idle" as const })), start: vi.fn(async () => ({ state: "sharing" as const, sourceName: "Video browser" })), stop: vi.fn(async () => ({ state: "idle" as const })) }; }
it("shares the selected window with explicit Fit/Fill and offers Stop", async () => {
  const bridge = api(); render(<TvSharingPanel api={bridge} active />);
  await screen.findByRole("option", { name: "Video browser" });
  fireEvent.change(screen.getByLabelText("TV picture"), { target: { value: "cover" } });
  expect(screen.getByText(/cropped/)).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Share on TV" }));
  await waitFor(() => expect(bridge.start).toHaveBeenCalledExactlyOnceWith({ sourceId: "window:1:0", fit: "cover" }));
  fireEvent.click(await screen.findByRole("button", { name: "Stop sharing" }));
  await waitFor(() => expect(bridge.stop).toHaveBeenCalledOnce());
});
it("shows a failed connection without claiming that it is sharing", async () => {
  const bridge = api(); bridge.start.mockRejectedValue(new Error("TV not found"));
  render(<TvSharingPanel api={bridge} active />);
  await screen.findByRole("option", { name: "Video browser" });
  fireEvent.click(screen.getByRole("button", { name: "Share on TV" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("TV not found");
  expect(screen.queryByText(/Sharing Video browser/)).toBeNull();
});
