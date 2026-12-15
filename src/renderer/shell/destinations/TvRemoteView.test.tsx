import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { TvRemoteView } from "./TvRemoteView";

afterEach(cleanup);
it("opens the Windows picker without requiring TV remote pairing", async () => {
  const mirror = vi.fn().mockResolvedValue(undefined);
  render(<TvRemoteView api={{ getTvStatus: vi.fn().mockRejectedValue(new Error("TV offline")), connectTvRemote: vi.fn(), sendTvKey: vi.fn(), mirrorDisplay: mirror }} />);
  fireEvent.click(screen.getByRole("button", { name: "Mirror this display" }));
  await waitFor(() => expect(mirror).toHaveBeenCalledOnce());
  expect(await screen.findByText(/Choose.*Samsung Q90.*Windows/)).toBeVisible();
});
it("reports picker failure without claiming the display is mirrored", async () => {
  render(<TvRemoteView api={{ getTvStatus: vi.fn().mockResolvedValue({ online: false, connected: false }), connectTvRemote: vi.fn(), sendTvKey: vi.fn(), mirrorDisplay: vi.fn().mockRejectedValue(new Error("unavailable")) }} />);
  fireEvent.click(screen.getByRole("button", { name: "Mirror this display" }));
  expect(await screen.findByRole("alert")).toHaveTextContent(/Windows.*K/);
});
it("disables remote commands until connected and surfaces a rejected connection", async () => {
  render(<TvRemoteView api={{ getTvStatus: vi.fn().mockResolvedValue({ online: true, connected: false }), connectTvRemote: vi.fn().mockRejectedValue(new Error("TV permission denied")), sendTvKey: vi.fn(), mirrorDisplay: vi.fn() }} />);
  expect(screen.getByRole("button", { name: "Volume up" })).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "Connect remote" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("TV permission denied");
});
it("explains native-only controls in the browser preview", () => {
  render(<TvRemoteView />);
  expect(screen.getByRole("button", { name: "Mirror this display" })).toBeDisabled();
  expect(screen.getByText(/Open the installed WallTouch app/)).toBeVisible();
});
