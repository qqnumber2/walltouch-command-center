import { buildShellQuery, createShellLaunchPolicy, hasRepairFlag } from "./launchPolicy";

describe("main-owned provisioning launch policy", () => {
  it("recognizes only the exact repair argument and emits a trusted renderer query", () => {
    expect(hasRepairFlag(["WallTouch.exe", "--walltouch-repair"])).toBe(true);
    expect(hasRepairFlag(["WallTouch.exe", "--updated"])).toBe(true);
    expect(hasRepairFlag(["WallTouch.exe", "--walltouch-repair=1"])).toBe(false);
    expect(buildShellQuery(false, true)).toBe("?repair=1");
    expect(buildShellQuery(true, true)).toBe("?safe=1&repair=1");
  });

  it("preserves initial and second-instance repair state through every renderer reload", () => {
    const initialRepair = createShellLaunchPolicy(["WallTouch.exe", "--walltouch-repair"]);
    expect(initialRepair.query(false)).toBe("?repair=1");
    expect(initialRepair.query(false)).toBe("?repair=1");
    expect(initialRepair.query(true)).toBe("?safe=1&repair=1");

    const secondInstanceRepair = createShellLaunchPolicy(["WallTouch.exe"]);
    expect(secondInstanceRepair.query(false)).toBe("");
    expect(secondInstanceRepair.acceptSecondInstance(["WallTouch.exe", "--walltouch-repair"])).toBe(true);
    expect(secondInstanceRepair.query(false)).toBe("?repair=1");
    expect(secondInstanceRepair.query(true)).toBe("?safe=1&repair=1");

    const installerUpdate = createShellLaunchPolicy(["WallTouch.exe", "--updated"]);
    expect(installerUpdate.query(false)).toBe("?repair=1");
  });

});
