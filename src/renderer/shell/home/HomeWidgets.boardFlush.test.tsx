import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { defaultHomeWidgets } from "../../../shared/homeWidgets";
import { teardownPhysicalContactCoordinator } from "../../shared/interaction/physicalContactCoordinator";
import { todayProofNow, todayProofSnapshot } from "../today/TodayProofFixture";
import { buildTodayViewModel } from "../today/TodayViewModel";
import { HomeWidgets } from "./HomeWidgets";

const { flush } = vi.hoisted(() => ({ flush: vi.fn() }));
vi.mock("../today/compositions/concepts/StudioHomeBoard", () => ({ flushStudioHomeBoard: flush, StudioHomeBoard: () => <div>Drawing board</div> }));
afterEach(() => { cleanup(); teardownPhysicalContactCoordinator(); vi.resetAllMocks(); });

it.each(["studio", "playhouse", "regatta", "rainwild", "edition", "spellbound", "mixtape", "patchwork", "living-canopy", "living-canopy-cinematic"] as const)("%s flushes the writable board before entering customization and retains failed drawings", async theme => {
  const api = { getHomeWidgets: async () => structuredClone(defaultHomeWidgets), saveHomeWidgets: vi.fn(async () => defaultHomeWidgets) };
  const interactions = { openRoute: vi.fn(), selectCalendarItem: vi.fn(), selectTaskItem: vi.fn(), selectHeadline: vi.fn(), toggleTask: vi.fn() };
  flush.mockResolvedValue(false);
  render(<HomeWidgets api={api} visualTheme={theme} model={buildTodayViewModel({ now: todayProofNow, snapshot: todayProofSnapshot })} snapshot={todayProofSnapshot} interactions={interactions}><div>Saved drawing remains mounted</div></HomeWidgets>);
  await waitFor(() => expect(screen.getByRole("button", { name: "Edit Home" })).toBeEnabled());
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Edit Home" })); });
  expect(flush).toHaveBeenCalledTimes(1);
  expect(screen.queryByRole("region", { name: "Edit Home widgets" })).not.toBeInTheDocument();
  expect(screen.getByText("Saved drawing remains mounted")).toBeVisible();
  expect(api.saveHomeWidgets).not.toHaveBeenCalled();
  flush.mockResolvedValue(true);
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Edit Home" })); });
  expect(screen.getByRole("region", { name: "Edit Home widgets" })).toBeVisible();
  if (theme === "playhouse") expect(screen.getByText(/Your drawings remain available in Board/)).toBeVisible();
});
