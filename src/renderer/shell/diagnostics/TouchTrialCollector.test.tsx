import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useCallback, useState, type ComponentProps } from "react";
import { vi } from "vitest";
import { TouchTrialCollector } from "./TouchTrialCollector";
import type { TouchTrialRuntimeContext } from "../../../shared/touchTrialContracts";

function RuntimeBoundCollector(props: Omit<ComponentProps<typeof TouchTrialCollector>, "runtimeBinding">) {
  const [appliedContext, setAppliedContext] = useState<TouchTrialRuntimeContext>({ workflow: "intentional-swipe", layoutFixture: "canonical" });
  const applyContext = useCallback((context: TouchTrialRuntimeContext) => setAppliedContext(context), []);
  const acceptsTarget = useCallback(() => true, []);
  return <TouchTrialCollector {...props} runtimeBinding={{ appliedContext, applyContext, acceptsTarget }} />;
}

describe("TouchTrialCollector", () => {
  it("is unavailable outside the qualification profile", () => {
    const { container } = render(<TouchTrialCollector profile="release" />);
    expect(container).toBeEmptyDOMElement();
  });

  it("derives a one-use screen-half classification from the latest primary touch outside diagnostics", () => {
    const onEvidence = vi.fn();
    Object.defineProperty(window, "innerHeight", { configurable: true, value: 1000 });
    render(<><button type="button" aria-label="Routine control">Routine control</button><RuntimeBoundCollector profile="qualification" now={() => "2026-08-31T12:00:00.000Z"} onEvidence={onEvidence} /></>);
    fireEvent.click(screen.getByRole("button", { name: "Start Tester" }));
    fireEvent.change(screen.getByLabelText("Select Workflow"), { target: { value: "intentional-swipe" } });
    const success = screen.getByRole("button", { name: "Success" });
    expect(success).toBeDisabled();
    fireEvent.pointerDown(screen.getByRole("button", { name: "Routine control" }), { pointerType: "touch", isPrimary: true, clientY: 750 });
    expect(success).toBeEnabled();
    fireEvent.click(success);

    const evidence = onEvidence.mock.calls.at(-1)?.[0];
    expect(evidence.totals).toMatchObject({ attempts: 1, successes: 1, aboveMidpoint: 0, belowMidpoint: 1, rightHandAttempts: 1, leftHandAttempts: 0 });
    expect(success).toBeDisabled();
    expect(screen.queryByRole("radio", { name: /midpoint/i })).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/coordinate|path|target|content|provider|free text|identity/i)).not.toBeInTheDocument();
  });

  it("records against an explicit closed finite-layout fixture", () => {
    const onEvidence = vi.fn();
    render(<RuntimeBoundCollector profile="qualification" now={() => "2026-08-31T12:00:00.000Z"} onEvidence={onEvidence} />);
    fireEvent.click(screen.getByRole("button", { name: "Start Tester" }));
    fireEvent.change(screen.getByLabelText("Select Workflow"), { target: { value: "home" } });
    fireEvent.change(screen.getByLabelText("Select Layout Fixture"), { target: { value: "compact" } });
    fireEvent.pointerDown(document.body, { pointerType: "touch", isPrimary: true, clientY: 750 });
    fireEvent.click(screen.getByRole("button", { name: "Success" }));

    const evidence = onEvidence.mock.calls.at(-1)?.[0];
    expect(evidence.testers[0].workflows.find((record: { workflow: string; layoutFixture: string }) => record.workflow === "home" && record.layoutFixture === "compact")).toMatchObject({ attempts: 1, successes: 1 });
    expect(screen.getByLabelText("Select Layout Fixture")).toHaveValue("compact");
  });

  it("fails closed until the app applies the selected layout and accepts the real workflow target", async () => {
    const onEvidence = vi.fn();
    const applyContext = vi.fn();
    const acceptsTarget = vi.fn((target: Element, context: { workflow: string }) => target.getAttribute("data-real-workflow") === context.workflow);
    const initialContext = { workflow: "intentional-swipe" as const, layoutFixture: "canonical" as const };
    const view = render(<>
      <button type="button" data-real-workflow="home">Home target</button>
      <button type="button" data-real-workflow="photo">Photo target</button>
      <TouchTrialCollector
        profile="qualification"
        now={() => "2026-08-31T12:00:00.000Z"}
        onEvidence={onEvidence}
        runtimeBinding={{ appliedContext: null, applyContext, acceptsTarget }}
      />
    </>);

    await waitFor(() => expect(applyContext).toHaveBeenCalledWith(initialContext));
    expect(screen.getByRole("button", { name: "Start Tester" })).toBeDisabled();
    view.rerender(<>
      <button type="button" data-real-workflow="home">Home target</button>
      <button type="button" data-real-workflow="photo">Photo target</button>
      <TouchTrialCollector
        profile="qualification"
        now={() => "2026-08-31T12:00:00.000Z"}
        onEvidence={onEvidence}
        runtimeBinding={{ appliedContext: initialContext, applyContext, acceptsTarget }}
      />
    </>);
    fireEvent.click(screen.getByRole("button", { name: "Start Tester" }));
    fireEvent.change(screen.getByLabelText("Select Workflow"), { target: { value: "photo" } });
    fireEvent.change(screen.getByLabelText("Select Layout Fixture"), { target: { value: "compact" } });
    expect(screen.getByRole("button", { name: "Success" })).toBeDisabled();

    const appliedContext = { workflow: "photo" as const, layoutFixture: "compact" as const };
    view.rerender(<>
      <button type="button" data-real-workflow="home">Home target</button>
      <button type="button" data-real-workflow="photo">Photo target</button>
      <TouchTrialCollector
        profile="qualification"
        now={() => "2026-08-31T12:00:00.000Z"}
        onEvidence={onEvidence}
        runtimeBinding={{ appliedContext, applyContext, acceptsTarget }}
      />
    </>);
    fireEvent.pointerDown(screen.getByRole("button", { name: "Home target" }), { pointerType: "touch", isPrimary: true, clientY: 750 });
    expect(screen.getByRole("button", { name: "Success" })).toBeDisabled();
    fireEvent.pointerDown(screen.getByRole("button", { name: "Photo target" }), { pointerType: "touch", isPrimary: true, clientY: 750 });
    fireEvent.click(screen.getByRole("button", { name: "Success" }));

    const evidence = onEvidence.mock.calls.at(-1)?.[0];
    expect(evidence.testers[0].workflows.find((record: { workflow: string; layoutFixture: string }) => record.workflow === "photo" && record.layoutFixture === "compact")).toMatchObject({ attempts: 1, successes: 1 });
    expect(evidence.testers[0].workflows.find((record: { workflow: string; layoutFixture: string }) => record.workflow === "home" && record.layoutFixture === "compact")).toMatchObject({ attempts: 0 });
  });

  it("supports failure categories, palm and wake counters, and scoped resets", () => {
    const onEvidence = vi.fn();
    render(<RuntimeBoundCollector profile="qualification" now={() => "2026-08-31T12:00:00.000Z"} onEvidence={onEvidence} />);
    fireEvent.click(screen.getByRole("button", { name: "Start Tester" }));
    fireEvent.change(screen.getByLabelText("Failure Category"), { target: { value: "missed-contact" } });
    fireEvent.pointerDown(document.body, { pointerType: "touch", isPrimary: true, clientY: 750 });
    fireEvent.click(screen.getByRole("button", { name: "Record Failure" }));
    fireEvent.click(screen.getByRole("button", { name: "Palm Contact" }));
    fireEvent.click(screen.getByRole("button", { name: "Wake Contact" }));
    expect(onEvidence.mock.calls.at(-1)?.[0].totals).toMatchObject({ attempts: 1, palmContacts: 1, palmCommandCommits: 0, wakeContacts: 1, wakeCommandCommits: 0 });

    fireEvent.click(screen.getByRole("button", { name: "Reset Workflow" }));
    expect(onEvidence.mock.calls.at(-1)?.[0].totals.attempts).toBe(0);
    fireEvent.click(screen.getByRole("button", { name: "Reset Tester" }));
    expect(onEvidence.mock.calls.at(-1)?.[0].totals.attempts).toBe(0);
  });

  it("publishes aggregates through the distinct optional trials API in state order", async () => {
    let releaseFirst!: () => void;
    const first = new Promise<void>((resolve) => { releaseFirst = resolve; });
    const publishAggregate = vi.fn()
      .mockImplementationOnce(() => first)
      .mockResolvedValue(undefined);
    (window as unknown as { walltouchQualificationTrials?: { publishAggregate: typeof publishAggregate } }).walltouchQualificationTrials = { publishAggregate };
    try {
      render(<RuntimeBoundCollector profile="qualification" now={() => "2026-08-31T12:00:00.000Z"} />);
      await waitFor(() => expect(publishAggregate).toHaveBeenCalledTimes(1));
      fireEvent.click(screen.getByRole("button", { name: "Start Tester" }));
      fireEvent.pointerDown(document.body, { pointerType: "touch", isPrimary: true, clientY: 750 });
      fireEvent.click(screen.getByRole("button", { name: "Success" }));
      expect(publishAggregate).toHaveBeenCalledTimes(1);
      releaseFirst();
      await waitFor(() => expect(publishAggregate).toHaveBeenCalledTimes(3));
      expect(publishAggregate.mock.calls[2]?.[0].totals.attempts).toBe(1);
    } finally {
      delete (window as unknown as { walltouchQualificationTrials?: unknown }).walltouchQualificationTrials;
    }
  });

  it("never publishes trial evidence outside qualification", async () => {
    const publishAggregate = vi.fn();
    (window as unknown as { walltouchQualificationTrials?: { publishAggregate: typeof publishAggregate } }).walltouchQualificationTrials = { publishAggregate };
    try {
      render(<TouchTrialCollector profile="release" />);
      await Promise.resolve();
      expect(publishAggregate).not.toHaveBeenCalled();
    } finally {
      delete (window as unknown as { walltouchQualificationTrials?: unknown }).walltouchQualificationTrials;
    }
  });
});
