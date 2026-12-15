import { fireEvent, render, screen } from "@testing-library/react";
import { StageDestinationView } from "./StageDestinationView";

const disconnected = { state: "disconnected" as const, updatedAt: null };

describe("StageDestinationView", () => {
  it("renders an honest disconnected Media destination without fake playback UI", () => {
    const onNavigate = vi.fn();
    render(<StageDestinationView
      destination="media"
      snapshot={{ currentItem: null, playbackState: "stopped", progressSeconds: 0, volumePercent: 0, queuePreview: [], selectedDevice: null, savedContent: [] }}
      connection={disconnected}
      onNavigate={onNavigate}
    />);

    expect(screen.getByRole("heading", { name: "Media" })).toBeVisible();
    expect(screen.getByText("Spotify is not connected yet.")).toBeVisible();
    expect(screen.queryByRole("img")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /play|pause|next|previous/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Set up Media" }));
    expect(onNavigate).toHaveBeenCalledTimes(1);
    expect(onNavigate).toHaveBeenCalledWith("settings");
  });
});
