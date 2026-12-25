import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { TodayCanvas } from "../../TodayCanvas";
import { todayProofNow, todayProofSnapshot } from "../../TodayProofFixture";

afterEach(cleanup);

it("routes the lounge controls to live services and respects still mode", () => {
  const onNavigate = vi.fn();
  const onOpenSpotify = vi.fn();
  const onToggleTask = vi.fn();
  const props = { now: todayProofNow, snapshot: todayProofSnapshot, onNavigate, onOpenSpotify, onToggleTask, onSelectHeadline: vi.fn() };
  const view = render(<TodayCanvas {...props} visualTheme="nightcap" motionLevel="cinematic" />);
  expect(view.container.querySelector(".nc-effects")).toBeInTheDocument();
  const click = (name: string): void => { fireEvent.click(screen.getByRole("button", { name })); };
  click("My playlists");
  expect(onOpenSpotify).toHaveBeenCalledWith("library");
  click("Mark Order groceries complete");
  expect(onToggleTask).toHaveBeenCalledWith("proof-task");
  click("Lighting presets");
  expect(screen.getByRole("button", { name: "More lighting moods" })).toBeVisible();
  click("Close lighting presets");
  expect(screen.queryByRole("button", { name: "More lighting moods" })).toBeNull();
  click("House lights");
  expect(onNavigate).toHaveBeenCalledWith("home-control");
  click("Open Robinhood portfolio");
  expect(onNavigate).toHaveBeenCalledWith("robinhood");
  view.rerender(<TodayCanvas {...props} visualTheme="nightcap" motionLevel="still" />);
  expect(view.container.querySelector(".nc-effects")).toBeNull();
  expect(screen.getByRole("button", { name: "Open Weather widget" })).toBeVisible();
});

