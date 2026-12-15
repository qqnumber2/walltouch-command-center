import { fireEvent, render, screen } from "@testing-library/react";
import { canonicalHomeLayout } from "../../../shared/homeLayout";
import { ArrangeHome, formatAddAnnouncement, formatAddedAnnouncement, formatConflictAnnouncement, formatMovedAnnouncement, formatRejectedAnnouncement, formatRemovedAnnouncement, formatResetAnnouncement, formatResizedAnnouncement, formatSavedAnnouncement, formatSelectedAnnouncement, formatWriteFailureAnnouncement } from "./ArrangeHome";

describe("ArrangeHome", () => {
  const callbacks = () => ({
    onMove: vi.fn(),
    onSelectMoveDestination: vi.fn(),
    onResize: vi.fn(),
    onRemove: vi.fn(),
    onReset: vi.fn(),
    onDone: vi.fn(),
    onCancel: vi.fn(),
    onRetry: vi.fn(),
    onKeepAuthoritative: vi.fn(),
    onRestoreConflict: vi.fn(),
    onSelectAdd: vi.fn(),
    onSelectDestination: vi.fn()
  });

  it("provides explicit move, resize, remove, reset, Done, and Cancel controls with exact keyboard mappings", () => {
    const events = callbacks();
    render(<ArrangeHome layout={canonicalHomeLayout} selectedModuleId="recipes" announcement="Selected Recipes, row 7, column 3." {...events} />);

    fireEvent.click(screen.getByRole("button", { name: "Move up" }));
    fireEvent.click(screen.getByRole("button", { name: "Move Recipes to row 8, column 3" }));
    fireEvent.click(screen.getByRole("button", { name: "Resize Recipes" }));
    fireEvent.click(screen.getByRole("button", { name: "Remove Recipes" }));
    fireEvent.click(screen.getByRole("button", { name: "Reset Home layout" }));
    fireEvent.click(screen.getByRole("button", { name: "Done arranging" }));
    expect(events.onMove).toHaveBeenCalledWith("up");
    expect(events.onSelectMoveDestination).toHaveBeenCalledWith({ x: 2, y: 7 });
    expect(events.onResize).toHaveBeenCalledTimes(1);
    expect(events.onRemove).toHaveBeenCalledTimes(1);
    expect(events.onReset).toHaveBeenCalledTimes(1);
    expect(events.onDone).toHaveBeenCalledTimes(1);

    const controls = screen.getByTestId("arrange-home-controls");
    fireEvent.keyDown(controls, { key: "ArrowRight" });
    fireEvent.keyDown(controls, { key: "r" });
    fireEvent.keyDown(controls, { key: "Backspace" });
    fireEvent.keyDown(controls, { key: "Escape" });
    expect(events.onMove).toHaveBeenLastCalledWith("right");
    expect(events.onResize).toHaveBeenCalledTimes(2);
    expect(events.onRemove).toHaveBeenCalledTimes(2);
    expect(events.onCancel).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("status")).toHaveTextContent("Selected Recipes, row 7, column 3.");
    expect(screen.getByRole("status")).toHaveAttribute("aria-live", "polite");
    expect(screen.getByRole("status")).toHaveAttribute("aria-atomic", "true");
  });

  it("does not run Arrange shortcuts from an editable target and never offers Remove for Today", () => {
    const events = callbacks();
    render(<><input aria-label="Rename" /><ArrangeHome layout={canonicalHomeLayout} selectedModuleId="today" announcement="" {...events} /></>);
    fireEvent.keyDown(screen.getByLabelText("Rename"), { key: "Delete", bubbles: true });
    expect(events.onRemove).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: /remove today/i })).not.toBeInTheDocument();
  });

  it("shows absent optional modules in registry order and requires an explicit legal destination", () => {
    const events = callbacks();
    const layout = { ...canonicalHomeLayout, activeItems: canonicalHomeLayout.activeItems.filter((item) => item.moduleId === "today") };
    render(<ArrangeHome layout={layout} selectedModuleId="today" addingModuleId="photos" legalAddDestinations={[{ x: 0, y: 6 }, { x: 2, y: 6 }]} announcement="" {...events} />);

    expect(screen.getAllByRole("button", { name: /^Add / }).map((button) => button.textContent)).toEqual(["Add News", "Add Photos", "Add Recipes"]);
    fireEvent.click(screen.getByRole("button", { name: "Add Photos" }));
    fireEvent.click(screen.getByRole("button", { name: "Place Photos at row 7, column 3" }));
    expect(events.onSelectAdd).toHaveBeenCalledWith("photos");
    expect(events.onSelectDestination).toHaveBeenCalledWith({ x: 2, y: 6 });
  });

  it("retains failure state with Retry and supports a read-only disabled surface", () => {
    const events = callbacks();
    const view = render(<ArrangeHome layout={canonicalHomeLayout} selectedModuleId="photos" announcement="Save failed." failure="write-failed" {...events} />);
    fireEvent.click(screen.getByRole("button", { name: "Retry save" }));
    expect(events.onRetry).toHaveBeenCalledTimes(1);

    view.rerender(<ArrangeHome layout={canonicalHomeLayout} selectedModuleId="photos" announcement="Read only." readOnly {...events} />);
    expect(screen.getByRole("button", { name: "Done arranging" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Move up" })).toBeDisabled();
  });

  it.each([
    { busy: true, conflictAvailable: false, failure: null },
    { busy: false, conflictAvailable: true, failure: "stale-version" as const }
  ])("blocks every mutation control while a save or reconciliation is pending", (state) => {
    const events = callbacks();
    render(<ArrangeHome layout={canonicalHomeLayout} selectedModuleId="recipes" announcement="Pending." {...state} {...events} />);
    const controls = screen.getByTestId("arrange-home-controls");
    fireEvent.keyDown(controls, { key: "ArrowRight" });
    fireEvent.keyDown(controls, { key: "r" });
    fireEvent.keyDown(controls, { key: "Delete" });
    expect(events.onMove).not.toHaveBeenCalled();
    expect(events.onResize).not.toHaveBeenCalled();
    expect(events.onRemove).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Move up" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Reset Home layout" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Done arranging" })).toBeDisabled();
  });

  it("formats the binding live-region messages with one-based positions", () => {
    expect(formatSelectedAnnouncement("photos", { x: 1, y: 6 })).toBe("Selected Photos, row 7, column 2.");
    expect(formatMovedAnnouncement("photos", { x: 1, y: 7 })).toBe("Photos moved to row 8, column 2. Draft not saved.");
    expect(formatRejectedAnnouncement("overlap")).toBe("Move rejected: overlap.");
    expect(formatSavedAnnouncement("photos", { x: 1, y: 7 })).toBe("Photos saved at row 8, column 2.");
    expect(formatAddAnnouncement("news", 2)).toBe("Choose a destination for News.");
    expect(formatAddAnnouncement("news", 0)).toBe("No legal destination is available for News.");
    expect(formatAddedAnnouncement("recipes", { x: 2, y: 8 })).toBe("Recipes added at row 9, column 3. Draft not saved.");
    expect(formatResizedAnnouncement("photos", 1, 2)).toBe("Photos resized to 1 by 2. Draft not saved.");
    expect(formatRemovedAnnouncement("recipes")).toBe("Recipes removed from Home. Draft not saved.");
    expect(formatResetAnnouncement()).toBe("Home layout reset. Draft not saved.");
    expect(formatConflictAnnouncement()).toBe("Home changed in another operation. Choose the current Home or restore your draft before saving.");
    expect(formatWriteFailureAnnouncement()).toBe("Save failed. The draft is still available.");
  });
});
