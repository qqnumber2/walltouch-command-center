import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { TodayCanvas } from "../../TodayCanvas";
import { todayProofNow, todayProofSnapshot } from "../../TodayProofFixture";

afterEach(() => { cleanup(); localStorage.clear(); vi.restoreAllMocks(); });

it("keeps the Playhouse week, tasks and sculptural music controls live", async () => {
  const onOpenCalendar = vi.fn(), onToggleTask = vi.fn(), onNavigate = vi.fn();
  const onSpotifyCommand = vi.fn(async () => {});
  const view = render(<TodayCanvas visualTheme="playhouse" now={todayProofNow} snapshot={todayProofSnapshot}
    onNavigate={onNavigate} onOpenCalendar={onOpenCalendar} onToggleTask={onToggleTask}
    onSelectHeadline={vi.fn()} onSpotifyCommand={onSpotifyCommand} />);
  await waitFor(() => expect(screen.getByRole("button", { name: "Edit Home" })).toBeEnabled());
  expect(screen.getAllByRole("button", { name: /calendar for 2026-/ })).toHaveLength(7);
  fireEvent.click(screen.getByRole("button", { name: "Add to today" }));
  expect(onOpenCalendar).toHaveBeenCalledWith({ date: "2026-08-31", create: true });
  fireEvent.click(screen.getByRole("button", { name: "Mark Order groceries complete" }));
  expect(onToggleTask).toHaveBeenCalledWith("proof-task");
  fireEvent.click(screen.getByRole("button", { name: "Pause Spotify" }));
  await waitFor(() => expect(onSpotifyCommand).toHaveBeenCalledWith({ kind: "pause" }));
  const volume = screen.getByRole("slider", { name: "Spotify volume" });
  await waitFor(() => expect(volume).toBeEnabled());
  fireEvent.change(volume, { target: { value: "37" } });
  fireEvent.keyUp(volume, { key: "ArrowRight" });
  await waitFor(() => expect(onSpotifyCommand).toHaveBeenCalledWith({ kind: "volume", volumePercent: 37 }));
  expect(screen.getByRole("progressbar", { name: "Playback progress" })).toBeInTheDocument();
  expect(view.container.querySelector(".studio-home-board")).toBeNull();
});
