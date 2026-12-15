import { fireEvent, render, screen } from "@testing-library/react";
import { HomeSpotifyDialog } from "./HomeSpotifyDialog";
import { todayProofSnapshot } from "./TodayProofFixture";

it("closes only for a true outside-geometry backdrop tap", () => {
  const onClose = vi.fn();
  render(<HomeSpotifyDialog media={todayProofSnapshot.media} connection={todayProofSnapshot.connections.spotify} onOpen={vi.fn()} onClose={onClose} />);
  const dialog = screen.getByRole("dialog", { name: "Spotify player" });
  vi.spyOn(dialog, "getBoundingClientRect").mockReturnValue({ x: 100, y: 100, left: 100, top: 100, right: 700, bottom: 700, width: 600, height: 600, toJSON: () => ({}) });

  fireEvent.click(dialog, { clientX: 120, clientY: 120 });
  expect(onClose).not.toHaveBeenCalled();

  fireEvent.click(dialog, { clientX: 40, clientY: 40 });
  expect(onClose).toHaveBeenCalledOnce();
});
