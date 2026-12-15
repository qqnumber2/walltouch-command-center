import { render, screen } from "@testing-library/react";
import { ConnectionStatus } from "./ConnectionStatus";

describe("ConnectionStatus", () => {
  it("stays absent while a connection is live", () => {
    render(<ConnectionStatus label="Calendar" status={{ state: "live", updatedAt: "2026-08-31T15:55:00.000Z" }} compact />);

    expect(screen.queryByText(/Calendar live/)).not.toBeInTheDocument();
  });

  it("uses stable local stale copy and never renders a provider status message", () => {
    render(<ConnectionStatus
      label="Calendar"
      status={{ state: "stale", updatedAt: "2026-08-31T15:55:00.000Z", message: "provider token_invalid" }}
      compact
    />);

    expect(screen.getByText(/Calendar cached · Updated/)).toBeVisible();
    expect(screen.queryByText(/provider|token_invalid/i)).not.toBeInTheDocument();
  });
});
