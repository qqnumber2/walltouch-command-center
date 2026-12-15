import { fireEvent, render, screen, within } from "@testing-library/react";
import { vi } from "vitest";
import { GoogleClientIdSetup } from "./GoogleClientIdSetup";

describe("GoogleClientIdSetup", () => {
  it("imports a downloaded Desktop credential only from the explicit button", () => {
    const onImport = vi.fn();
    render(<GoogleClientIdSetup onSave={vi.fn()} onImport={onImport} />);

    expect(onImport).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Import downloaded credential JSON" }));

    expect(onImport).toHaveBeenCalledTimes(1);
  });

  it("guides project, access, and credential steps without opening a page automatically", () => {
    const onOpenPage = vi.fn();
    const onImport = vi.fn();
    render(<GoogleClientIdSetup onSave={vi.fn()} onImport={onImport} onOpenPage={onOpenPage} />);
    expect(screen.queryByRole("region", { name: "Google setup guide" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Guide me through setup" }));
    const guide = screen.getByRole("region", { name: "Google setup guide" });
    expect(guide).toHaveTextContent("Step 1 of 3");
    expect(onOpenPage).not.toHaveBeenCalled();
    fireEvent.click(within(guide).getByRole("button", { name: "Open Google Cloud — opens browser" }));
    expect(onOpenPage).toHaveBeenCalledExactlyOnceWith("project");
    fireEvent.click(within(guide).getByRole("button", { name: "Next: allow your account" }));
    expect(guide).toHaveTextContent("Test users");
    fireEvent.click(within(guide).getByRole("button", { name: "Next: download credentials" }));
    expect(guide).toHaveTextContent("Desktop app");
    expect(guide).toHaveTextContent("Step 3 of 3");
    fireEvent.click(within(guide).getByRole("button", { name: "Back" }));
    expect(guide).toHaveTextContent("Step 2 of 3");
    expect(onImport).not.toHaveBeenCalled();
  });

  it("saves only the trimmed client ID through an explicitly expanded advanced control", () => {
    const onSave = vi.fn();
    render(<GoogleClientIdSetup onSave={onSave} onImport={vi.fn()} />);
    expect(screen.queryByLabelText("Google Desktop client ID")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Advanced: client ID only" }));

    fireEvent.change(screen.getByLabelText("Google Desktop client ID"), {
      target: { value: " 123-example.apps.googleusercontent.com " }
    });
    fireEvent.click(screen.getByRole("button", { name: "Save client ID" }));

    expect(onSave).toHaveBeenCalledWith("123-example.apps.googleusercontent.com");
  });

  it("keeps invalid client IDs local instead of invoking the connection boundary", () => {
    const onSave = vi.fn();
    render(<GoogleClientIdSetup onSave={onSave} onImport={vi.fn()} />);

    fireEvent.click(screen.getByRole("button", { name: "Advanced: client ID only" }));
    fireEvent.change(screen.getByLabelText("Google Desktop client ID"), {
      target: { value: "https://accounts.google.com" }
    });
    fireEvent.click(screen.getByRole("button", { name: "Save client ID" }));

    expect(screen.getByRole("alert")).toHaveTextContent("Desktop client ID ending in .apps.googleusercontent.com");
    expect(onSave).not.toHaveBeenCalled();
  });
});
