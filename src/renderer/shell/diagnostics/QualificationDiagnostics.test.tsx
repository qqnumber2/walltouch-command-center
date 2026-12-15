import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { QualificationDiagnostics } from "./QualificationDiagnostics";

describe("QualificationDiagnostics", () => {
  it("mounts exactly the closed diagnostic selected by the qualification route", () => {
    const input = render(<QualificationDiagnostics profile="qualification" route="qualification-input" />);
    expect(screen.getByRole("region", { name: "Qualification input workload" })).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Touch qualification collector" })).not.toBeInTheDocument();
    input.unmount();

    const touch = render(<QualificationDiagnostics profile="qualification" route="qualification-touch" />);
    expect(screen.getByRole("region", { name: "Touch qualification collector" })).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Qualification input workload" })).not.toBeInTheDocument();
    touch.unmount();
  });

  it("mounts nothing outside the qualification profile or without a route", () => {
    const { container, rerender } = render(<QualificationDiagnostics profile="release" route="qualification-input" />);
    expect(container).toBeEmptyDOMElement();
    rerender(<QualificationDiagnostics profile="legacy" route="qualification-touch" />);
    expect(container).toBeEmptyDOMElement();
    rerender(<QualificationDiagnostics profile="qualification" route={null} />);
    expect(container).toBeEmptyDOMElement();
  });
});
