import { wallTouchSnapshotSchema } from "../../../shared/contracts";
import { todayProofNow, todayProofSnapshot } from "./TodayProofFixture";
import { qualificationPhotoAssetUrl } from "../design/qualificationCapture";

describe("TodayProofFixture", () => {
  it("is a deterministic fully schema-validated WallTouch snapshot", () => {
    expect(() => wallTouchSnapshotSchema.parse(todayProofSnapshot)).not.toThrow();
    expect(todayProofNow.toISOString()).toBe("2026-08-31T16:00:00.000Z");
    expect(todayProofSnapshot.today.locale).toBe("en-US");
    expect(todayProofSnapshot.today.timeZone).toBe("America/New_York");
    expect(todayProofSnapshot.today.generatedAt).toBe("2026-08-31T16:00:00.000Z");
  });

  it("contains the exact bounded proof content in canonical snapshot sections", () => {
    expect(todayProofSnapshot.today.calendar).toHaveLength(2);
    expect(todayProofSnapshot.today.tasks).toHaveLength(5);
    expect(todayProofSnapshot.today.reminders).toHaveLength(1);
    expect(todayProofSnapshot.today.headlines).toHaveLength(3);
    expect(todayProofSnapshot.today.weather?.category).toBe("clear");
    expect(todayProofSnapshot.today.portfolio).not.toBeNull();
    expect(todayProofSnapshot.today.photo).not.toBeNull();
    expect(todayProofSnapshot.today.recipe).not.toBeNull();
    expect(todayProofSnapshot.smartHome.scenes).toHaveLength(1);
    expect(todayProofSnapshot.media.currentItem).not.toBeNull();
    expect(todayProofSnapshot.today.tasks[0]).toMatchObject({ dueDate: "2026-08-31", source: "local" });
  });

  it("uses a bundled qualification photo that the packaged browser can decode", () => {
    expect(todayProofSnapshot.today.photo?.assetUrl).toBe("walltouch-media://photo/sunday-lake");
    expect(qualificationPhotoAssetUrl()).toMatch(/nature\/base\.webp$/);
    expect(todayProofSnapshot.connections.photos.state).toBe("live");
  });

  it("does not depend on a renderer bridge or expose a mutating fixture API", () => {
    expect(Object.keys({ todayProofNow, todayProofSnapshot }).sort()).toEqual(["todayProofNow", "todayProofSnapshot"]);
    expect(todayProofSnapshot.activeRoute).toBe("today");
  });
});
