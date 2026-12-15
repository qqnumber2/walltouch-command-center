import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { useState } from "react";
import { ReferenceDial } from "./ReferenceDial";

afterEach(cleanup);
it("commits keyboard-adjusted values and cancels an interrupted drag without committing", () => {
  const change = vi.fn(), commit = vi.fn(), cancel = vi.fn();
  function ControlledDial() {
    const [value, setValue] = useState(65);
    return <ReferenceDial variant="voltage" label="Room brightness" min={1} value={value} disabled={false} onChange={next => { setValue(next); change(next); }} onCommit={commit} onCancel={cancel} />;
  }
  render(<ControlledDial />);
  const control = screen.getByRole("slider", { name: "Room brightness" });
  fireEvent.change(control, { target: { value: "76" } });
  expect(change).toHaveBeenCalledWith(76);
  fireEvent.keyUp(control, { key: "ArrowRight" });
  expect(commit).toHaveBeenCalledWith(76);
  commit.mockClear();
  fireEvent.pointerCancel(control);
  expect(cancel).toHaveBeenCalled();
  expect(commit).not.toHaveBeenCalled();
});
