import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { DisplayIdleSettings } from "./DisplayIdleSettings";

describe("DisplayIdleSettings", () => {
  it("saves Never as zero and shows it selected after reopening", async () => {
    const updates: number[] = [];
    const onUpdate = async (patch: { displayOffMinutes: number }) => { updates.push(patch.displayOffMinutes); };
    const view = render(<DisplayIdleSettings value={15} onUpdate={onUpdate} />);
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Turn off display after inactivity" }), "0");
    await waitFor(() => expect(updates).toEqual([0]));
    view.rerender(<DisplayIdleSettings value={0} onUpdate={onUpdate} />);
    expect(screen.getByRole("combobox")).toHaveValue("0");
  });
  it("retains custom timed values and lets the owner re-enable the timeout", async () => {
    const updates: number[] = [];
    const view = render(<DisplayIdleSettings value={47} onUpdate={async patch => { updates.push(patch.displayOffMinutes); }} />);
    expect(screen.getByRole("combobox")).toHaveValue("47");
    view.rerender(<DisplayIdleSettings value={0} onUpdate={async patch => { updates.push(patch.displayOffMinutes); }} />);
    await userEvent.selectOptions(screen.getByRole("combobox"), "30");
    await waitFor(() => expect(updates).toEqual([30]));
  });
  it("reports a failed save and keeps the last persisted value selected", async () => {
    render(<DisplayIdleSettings value={15} onUpdate={async () => { throw new Error("disk unavailable"); }} />);
    await userEvent.selectOptions(screen.getByRole("combobox"), "0");
    expect(await screen.findByRole("alert")).toHaveTextContent("could not be saved");
    expect(screen.getByRole("combobox")).toHaveValue("15");
  });
});
