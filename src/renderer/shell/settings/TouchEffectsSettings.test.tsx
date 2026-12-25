import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { defaultSettings } from "../../../shared/contracts";
import { TouchEffectsSettings } from "./TouchEffectsSettings";

it("defaults missing feedback to Off without saving and explains it is visual", () => {
  const updates: unknown[] = [];
  render(<TouchEffectsSettings settings={defaultSettings} onUpdate={async patch => { updates.push(patch); }} />);
  expect(screen.getByRole("radio", { name: "Off" })).toBeChecked();
  expect(screen.getByText(/visual feedback follows your finger or pen/i)).toBeVisible();
  expect(screen.getByRole("region", { name: "Touch effects preview" })).toBeVisible();
  expect(updates).toEqual([]);
});

it.each([["Quill Ink", "ink"], ["Silver Dust", "silver"]])("previews and saves %s", async (label, mode) => {
  const updates: unknown[] = [];
  render(<TouchEffectsSettings settings={defaultSettings} onUpdate={async patch => { updates.push(patch); }} />);
  const option = screen.getByRole("radio", { name: label });
  fireEvent.click(option);
  await waitFor(() => expect(option).toBeEnabled());
  expect(option).toBeChecked();
  expect(document.querySelector('[data-touch-effects-layer="preview"]')).toHaveAttribute("data-touch-effects-mode", mode);
  expect(updates).toEqual([{ touchEffects: mode }]);
});

it("disables pending controls and retries only the failed touch preference", async () => {
  const updates: unknown[] = [];
  let reject!: (error: Error) => void;
  const onUpdate = (patch: unknown): Promise<void> => {
    updates.push(patch);
    return updates.length === 1 ? new Promise((_resolve, fail) => { reject = fail; }) : Promise.resolve();
  };
  render(<TouchEffectsSettings settings={defaultSettings} onUpdate={onUpdate} />);
  fireEvent.click(screen.getByRole("radio", { name: "Lightning" }));
  expect(screen.getByRole("radio", { name: "Off" })).toBeDisabled();
  await act(async () => reject(new Error("disk unavailable")));
  expect(screen.getByRole("alert")).toHaveTextContent(/could not be saved/i);
  fireEvent.click(screen.getByRole("button", { name: "Retry touch effects" }));
  await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
  expect(updates).toEqual([{ touchEffects: "lightning" }, { touchEffects: "lightning" }]);
});

it("keeps selected effects independent of Still background motion", () => {
  const props = { settings: { ...defaultSettings, motionLevel: "still" as const }, onUpdate: async () => undefined };
  const view = render(<TouchEffectsSettings {...props} />);
  expect(screen.queryByText(/paused/i)).toBeNull();
  view.rerender(<TouchEffectsSettings {...props} settings={{ ...props.settings, touchEffects: "lightning" }} />);
  expect(screen.getByRole("radio", { name: "Lightning" })).toBeChecked();
  expect(document.querySelector('[data-touch-effects-layer="preview"]')).toHaveAttribute("data-touch-effects-paused", "false");
});
