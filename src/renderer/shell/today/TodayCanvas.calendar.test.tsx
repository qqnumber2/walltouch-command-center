import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { defaultHomeWidgets } from "../../../shared/homeWidgets";
import { TodayCanvas } from "./TodayCanvas";
import { todayProofNow, todayProofSnapshot } from "./TodayProofFixture";

describe("TodayCanvas calendar targets", () => {
  it("forwards a displayed Home grid date and keeps route navigation as fallback", async () => {
    localStorage.setItem("walltouch-home-widgets", JSON.stringify({ ...defaultHomeWidgets, calendarMode: "week" }));
    const onOpenCalendar = vi.fn();
    const onNavigate = vi.fn();
    const view = render(<TodayCanvas visualTheme="colorful" now={todayProofNow} snapshot={todayProofSnapshot} onNavigate={onNavigate} onSelectHeadline={() => undefined} onOpenCalendar={onOpenCalendar} />);
    try {
      await waitFor(() => expect(screen.getByRole("button", { name: "7 days" })).toHaveAttribute("aria-pressed", "true"));
      fireEvent.click(screen.getByRole("button", { name: "Show calendar day 2026-08-31" }));
      expect(onOpenCalendar).not.toHaveBeenCalled();
      fireEvent.click(screen.getByRole("button", { name: "Open calendar" }));
      expect(onOpenCalendar).toHaveBeenCalledWith({ date: "2026-08-31" });
      expect(onNavigate).not.toHaveBeenCalled();
    } finally {
      view.unmount();
      localStorage.removeItem("walltouch-home-widgets");
    }
  });
});
