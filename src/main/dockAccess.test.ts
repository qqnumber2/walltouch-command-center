import { DockAccessController } from "./dockAccess";

describe("main-owned dock access", () => {
  it("starts enabled even while background setup is incomplete", () => {
    const access = new DockAccessController(false);

    expect(access.snapshot()).toEqual({ actionsEnabled: true });
    expect(access.snapshot()).toEqual({ actionsEnabled: true });
  });

  it("enables a ready Home and disables immediately on entry to Safe Home", () => {
    const access = new DockAccessController(false);

    expect(access.snapshot()).toEqual({ actionsEnabled: true });
    access.setSafeRecoveryActive(true);
    expect(access.snapshot()).toEqual({ actionsEnabled: false });
  });

  it("re-enables as soon as recovery is cleared regardless of provisioning", () => {
    const access = new DockAccessController(true);

    expect(access.snapshot()).toEqual({ actionsEnabled: false });
    access.setSafeRecoveryActive(false);
    expect(access.snapshot()).toEqual({ actionsEnabled: true });
  });
});
