import { act, cleanup, createEvent, fireEvent, render } from "@testing-library/react";
import type { ShellApi } from "../../../shared/contracts";
import { ArrangeHandle } from "./ArrangeHandle";
import {
  abandonPhysicalContactStream,
  authorizePointerClick,
  consumeClickAdmission,
  consumeDirectCommitAuthorization,
  consumePointerAdmission,
  createPhysicalContactOwnerId,
  physicalContactOwnerAttribute,
  registerPhysicalContactOwner,
  teardownPhysicalContactCoordinator
} from "./physicalContactCoordinator";
import { Pressable } from "./Pressable";
import { SwipeSurface } from "./SwipeSurface";

const metrics = {
  displayId: 7,
  scaleFactor: 1.25,
  workArea: { x: 0, y: 0, width: 1440, height: 2520 },
  layoutVersion: 0
};

describe("renderer-window physical contact coordination", () => {
  beforeEach(() => {
    window.wallTouch = {
      getDisplayMetrics: () => Promise.resolve(metrics),
      onDisplayMetrics: () => () => undefined,
      onInteractionCancellation: () => () => undefined
    } as unknown as ShellApi;
    Object.defineProperty(window, "devicePixelRatio", { configurable: true, value: 1.25 });
    Object.defineProperty(HTMLElement.prototype, "setPointerCapture", { configurable: true, value: vi.fn() });
  });

  afterEach(() => {
    cleanup();
    teardownPhysicalContactCoordinator();
    delete window.wallTouch;
  });

  it("catches separating pen authority from the touch and mouse physical-contact cluster", async () => {
    const onClick = vi.fn();
    const button = render(<Pressable onClick={onClick}>Pen cluster</Pressable>)
      .getByRole("button", { name: "Pen cluster" });
    await act(async () => Promise.resolve());
    setBounds(button);

    fireEvent.pointerDown(button, pointer(51, "pen", true, 30));
    fireEvent.pointerDown(button, pointer(52, "touch", false, 50));
    fireEvent.pointerDown(button, pointer(2, "mouse", true, 70));
    fireEvent.pointerUp(button, pointer(2, "mouse", true, 70));
    compatibilityClick(button, 2, 70);
    expect(onClick).not.toHaveBeenCalled();

    fireEvent.pointerUp(button, pointer(51, "pen", true, 30));
    fireEvent.pointerCancel(button, pointer(52, "touch", false, 50));
    fireEvent.click(button, { detail: 0 });
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("catches independent Pressables admitting contacts from one renderer-window cluster", async () => {
    const firstClick = vi.fn();
    const secondClick = vi.fn();
    const view = render(<>
      <Pressable onClick={firstClick}>First owner</Pressable>
      <Pressable onClick={secondClick}>Second owner</Pressable>
    </>);
    await act(async () => Promise.resolve());
    const first = view.getByRole("button", { name: "First owner" });
    const second = view.getByRole("button", { name: "Second owner" });
    setBounds(first);
    setBounds(second);

    fireEvent.pointerDown(first, pointer(61, "touch", true, 30));
    expect(first).toHaveAttribute("data-pointer-state", "pressed");
    fireEvent.pointerDown(second, pointer(62, "touch", false, 50));
    expect(first).toHaveAttribute("data-pointer-state", "idle");
    fireEvent.pointerDown(second, pointer(3, "mouse", true, 70));
    fireEvent.pointerUp(second, pointer(3, "mouse", true, 70));
    compatibilityClick(first, 61, 30);
    compatibilityClick(second, 62, 50);
    compatibilityClick(second, 3, 70);
    expect(firstClick).not.toHaveBeenCalled();
    expect(secondClick).not.toHaveBeenCalled();

    fireEvent.pointerUp(first, pointer(61, "touch", true, 30));
    fireEvent.pointerCancel(second, pointer(62, "touch", false, 50));
    fireEvent.click(second, { detail: 0 });
    expect(secondClick).toHaveBeenCalledTimes(1);
  });

  it("catches a background second contact failing to revoke the active primitive owner", async () => {
    const onClick = vi.fn();
    const view = render(<div>
      <Pressable onClick={onClick}>Owned target</Pressable>
      <div data-testid="background">Background</div>
    </div>);
    await act(async () => Promise.resolve());
    const button = view.getByRole("button", { name: "Owned target" });
    const background = view.getByTestId("background");
    setBounds(button);

    fireEvent.pointerDown(button, pointer(71, "touch", true, 30));
    fireEvent.pointerDown(background, pointer(72, "touch", false, 50));
    expect(button).toHaveAttribute("data-pointer-state", "idle");
    fireEvent.pointerDown(button, pointer(4, "mouse", true, 70));
    fireEvent.pointerUp(button, pointer(4, "mouse", true, 70));
    compatibilityClick(button, 71, 30);
    compatibilityClick(button, 4, 70);
    expect(onClick).not.toHaveBeenCalled();

    fireEvent.pointerUp(button, pointer(71, "touch", true, 30));
    fireEvent.pointerCancel(background, pointer(72, "touch", false, 50));
    fireEvent.click(button, { detail: 0 });
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("catches treating lost pointer capture as physical contact end", async () => {
    const onClick = vi.fn();
    const button = render(<Pressable onClick={onClick}>Lost capture</Pressable>)
      .getByRole("button", { name: "Lost capture" });
    await act(async () => Promise.resolve());
    setBounds(button);

    fireEvent.pointerDown(button, pointer(81, "touch", true, 30));
    fireEvent.lostPointerCapture(button, pointer(81, "touch", true, 30));
    fireEvent.click(button, { detail: 0 });
    fireEvent.pointerDown(button, pointer(5, "mouse", true, 70));
    fireEvent.pointerUp(button, pointer(5, "mouse", true, 70));
    compatibilityClick(button, 5, 70);
    expect(onClick).not.toHaveBeenCalled();

    fireEvent.pointerUp(button, pointer(81, "touch", true, 30));
    fireEvent.click(button, { detail: 0 });
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("catches pointer-ID reuse inside a live cluster overwriting an earlier suppress-only generation", async () => {
    const onClick = vi.fn();
    const button = render(<Pressable onClick={onClick}>Live reuse</Pressable>)
      .getByRole("button", { name: "Live reuse" });
    await act(async () => Promise.resolve());
    setBounds(button);

    fireEvent.pointerDown(button, pointer(91, "touch", true, 30));
    fireEvent.pointerDown(button, pointer(92, "touch", false, 50));
    fireEvent.pointerDown(button, pointer(91, "pen", true, 70));
    fireEvent.pointerUp(button, pointer(91, "pen", true, 70));
    fireEvent.pointerCancel(button, pointer(92, "touch", false, 50));
    compatibilityClick(button, 91, 30);
    compatibilityClick(button, 91, 70);
    compatibilityClick(button, 92, 50);
    expect(onClick).not.toHaveBeenCalled();

    fireEvent.click(button, { detail: 0 });
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("catches a quiescent fresh cluster retaining stale suppression for reused IDs and coordinates", async () => {
    const clickEvents: React.MouseEvent<HTMLButtonElement>[] = [];
    const onSubmit = vi.fn((event: React.FormEvent<HTMLFormElement>) => event.preventDefault());
    const view = render(<form onSubmit={onSubmit}>
      <Pressable type="submit" onClick={(event) => clickEvents.push(event)}>Fresh reuse</Pressable>
    </form>);
    await act(async () => Promise.resolve());
    const button = view.getByRole("button", { name: "Fresh reuse" });
    setBounds(button);

    fireEvent.pointerDown(button, pointer(101, "touch", true, 40));
    fireEvent.pointerCancel(button, pointer(101, "touch", true, 40));
    compatibilityClick(button, 101, 40);
    expect(clickEvents).toHaveLength(0);

    fireEvent.pointerDown(button, pointer(101, "touch", true, 40));
    fireEvent.pointerUp(button, pointer(101, "touch", true, 40));
    compatibilityClick(button, 101, 40);
    expect(clickEvents).toHaveLength(1);
    expect(clickEvents[0].nativeEvent.type).toBe("click");
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });

  it("catches detail-zero activation running before physical quiescence or staying denied afterward", async () => {
    const onClick = vi.fn();
    const button = render(<Pressable onClick={onClick}>Activation order</Pressable>)
      .getByRole("button", { name: "Activation order" });
    await act(async () => Promise.resolve());
    setBounds(button);

    fireEvent.pointerDown(button, pointer(111, "touch", true, 40));
    fireEvent.click(button, { detail: 0 });
    expect(onClick).not.toHaveBeenCalled();
    fireEvent.pointerCancel(button, pointer(111, "touch", true, 40));
    fireEvent.click(button, { detail: 0 });
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("suppresses the old compatibility click after a separate detail-zero activation", async () => {
    const onClick = vi.fn();
    const button = render(<Pressable onClick={onClick}>Activation supersedes pointer</Pressable>)
      .getByRole("button", { name: "Activation supersedes pointer" });
    await act(async () => Promise.resolve());
    setBounds(button);

    fireEvent.pointerDown(button, pointer(116, "touch", true, 40));
    fireEvent.pointerUp(button, pointer(116, "touch", true, 40));
    expect(onClick).toHaveBeenCalledTimes(1);
    fireEvent.click(button, { detail: 0 });
    expect(onClick).toHaveBeenCalledTimes(2);
    compatibilityClick(button, 116, 40);
    expect(onClick).toHaveBeenCalledTimes(2);
  });

  it("catches a duplicate active pointer ID receiving a second admission or leaving the cluster stuck", async () => {
    const onClick = vi.fn();
    const button = render(<Pressable onClick={onClick}>Duplicate ID</Pressable>)
      .getByRole("button", { name: "Duplicate ID" });
    await act(async () => Promise.resolve());
    setBounds(button);

    fireEvent.pointerDown(button, pointer(121, "touch", true, 40));
    fireEvent.pointerDown(button, pointer(121, "pen", true, 40));
    fireEvent.pointerUp(button, pointer(121, "pen", true, 40));
    compatibilityClick(button, 121, 40);
    compatibilityClick(button, 121, 40);
    expect(onClick).not.toHaveBeenCalled();

    fireEvent.click(button, { detail: 0 });
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("catches unbounded contact retention or overflow reopening activation before teardown", async () => {
    const onClick = vi.fn();
    const view = render(<Pressable onClick={onClick}>Overflow owner</Pressable>);
    await act(async () => Promise.resolve());
    const button = view.getByRole("button", { name: "Overflow owner" });
    setBounds(button);

    for (let index = 0; index < 33; index += 1) {
      fireEvent.pointerDown(button, pointer(200 + index, "touch", index === 0, 40));
    }
    for (let index = 0; index < 33; index += 1) {
      fireEvent.pointerCancel(button, pointer(200 + index, "touch", index === 0, 40));
    }
    fireEvent.click(button, { detail: 0 });
    expect(onClick).not.toHaveBeenCalled();

    view.unmount();
    teardownPhysicalContactCoordinator();
    const freshClick = vi.fn();
    const fresh = render(<Pressable onClick={freshClick}>After teardown</Pressable>);
    fireEvent.click(fresh.getByRole("button", { name: "After teardown" }), { detail: 0 });
    expect(freshClick).toHaveBeenCalledTimes(1);
  });

  it("catches active Press unregister failing to revoke once and retain contact until physical terminal", async () => {
    const secondClick = vi.fn();
    const view = render(<>
      <Pressable key="first">Teardown first</Pressable>
      <Pressable key="second" onClick={secondClick}>Teardown second</Pressable>
    </>);
    await act(async () => Promise.resolve());
    const first = view.getByRole("button", { name: "Teardown first" });
    setBounds(first);
    fireEvent.pointerDown(first, pointer(241, "touch", true, 40));

    view.rerender(<Pressable key="second" onClick={secondClick}>Teardown second</Pressable>);
    const second = view.getByRole("button", { name: "Teardown second" });
    expect(first).toHaveAttribute("data-pointer-state", "idle");
    fireEvent.click(second, { detail: 0 });
    expect(secondClick).not.toHaveBeenCalled();
    fireEvent.pointerUp(second, pointer(241, "touch", true, 40));
    fireEvent.click(second, { detail: 0 });
    expect(secondClick).toHaveBeenCalledTimes(1);
  });

  it("catches active Swipe unregister leaving stale reducer and RAF authority or releasing the other owner early", async () => {
    const onCommit = vi.fn();
    const survivorClick = vi.fn();
    let staleFrame: FrameRequestCallback | undefined;
    const requestFrame = vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback) => {
      staleFrame = callback;
      return 91;
    });
    const active = <SwipeSurface
      key="active"
      itemCount={2}
      index={0}
      onCommit={onCommit}
      previousButton="Previous"
      nextButton="Next"
    >Unmounted page</SwipeSurface>;
    const survivor = <Pressable key="survivor" onClick={survivorClick}>Swipe survivor</Pressable>;
    const view = render(<>{active}{survivor}</>);
    await act(async () => Promise.resolve());
    const surface = view.getByTestId("swipe-surface");
    setBounds(surface);
    fireEvent.pointerDown(surface, pointer(242, "touch", true, 80));
    fireEvent.pointerMove(surface, pointer(242, "touch", true, 60));

    view.rerender(survivor);
    const survivorButton = view.getByRole("button", { name: "Swipe survivor" });
    expect(surface).toHaveAttribute("data-pointer-state", "idle");
    act(() => staleFrame?.(0));
    expect(surface.style.transform).toBe("");
    fireEvent.pointerUp(surface, pointer(242, "touch", true, 0));
    expect(onCommit).not.toHaveBeenCalled();
    fireEvent.click(survivorButton, { detail: 0 });
    expect(survivorClick).not.toHaveBeenCalled();
    fireEvent.pointerCancel(survivorButton, pointer(242, "touch", true, 0));
    fireEvent.click(survivorButton, { detail: 0 });
    expect(survivorClick).toHaveBeenCalledTimes(1);
    requestFrame.mockRestore();
  });

  it("catches active Arrange unregister leaving stale transform or releasing the other owner early", async () => {
    const onMove = vi.fn();
    const survivorClick = vi.fn();
    const active = <ArrangeHandle key="active" enabled label="Unmounted Arrange" onMove={onMove} />;
    const survivor = <Pressable key="survivor" onClick={survivorClick}>Arrange survivor</Pressable>;
    const view = render(<>{active}{survivor}</>);
    await act(async () => Promise.resolve());
    const handle = view.getByRole("button", { name: "Unmounted Arrange" });
    setBounds(handle);
    fireEvent.pointerDown(handle, pointer(243, "mouse", true, 40));
    fireEvent.pointerMove(handle, pointer(243, "mouse", true, 60));

    view.rerender(survivor);
    const survivorButton = view.getByRole("button", { name: "Arrange survivor" });
    expect(handle).toHaveAttribute("data-pointer-state", "idle");
    expect(handle.style.transform).toBe("");
    fireEvent.pointerUp(handle, pointer(243, "mouse", true, 70));
    expect(onMove).not.toHaveBeenCalled();
    fireEvent.click(survivorButton, { detail: 0 });
    expect(survivorClick).not.toHaveBeenCalled();
    fireEvent.pointerCancel(survivorButton, pointer(243, "mouse", true, 70));
    fireEvent.click(survivorButton, { detail: 0 });
    expect(survivorClick).toHaveBeenCalledTimes(1);
  });

  it("catches inactive sibling unregister erasing an active Press native click and form action", async () => {
    const clickEvents: React.MouseEvent<HTMLButtonElement>[] = [];
    const onSubmit = vi.fn((event: React.FormEvent<HTMLFormElement>) => event.preventDefault());
    const active = <Pressable key="active" type="submit" onClick={(event) => clickEvents.push(event)}>Active Press</Pressable>;
    const view = render(<form onSubmit={onSubmit}>
      {active}
      <Pressable key="inactive">Inactive Press sibling</Pressable>
    </form>);
    await act(async () => Promise.resolve());
    const button = view.getByRole("button", { name: "Active Press" });
    setBounds(button);

    fireEvent.pointerDown(button, pointer(251, "touch", true, 40));
    view.rerender(<form onSubmit={onSubmit}>{active}</form>);
    fireEvent.pointerUp(button, pointer(251, "touch", true, 40));
    compatibilityClick(button, 251, 40);

    expect(clickEvents).toHaveLength(1);
    expect(clickEvents[0].nativeEvent.type).toBe("click");
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });

  it("catches inactive sibling unregister preventing a valid Swipe direct commit", async () => {
    const onCommit = vi.fn();
    const active = <SwipeSurface
      key="active"
      itemCount={2}
      index={0}
      onCommit={onCommit}
      previousButton="Previous"
      nextButton="Next"
    >Page</SwipeSurface>;
    const view = render(<>
      {active}
      <Pressable key="inactive">Inactive Swipe sibling</Pressable>
    </>);
    await act(async () => Promise.resolve());
    const surface = view.getByTestId("swipe-surface");
    setBounds(surface);

    fireEvent.pointerDown(surface, pointer(252, "touch", true, 80));
    fireEvent.pointerMove(surface, pointer(252, "touch", true, 60));
    view.rerender(active);
    fireEvent.pointerUp(surface, pointer(252, "touch", true, 0));

    expect(onCommit).toHaveBeenCalledTimes(1);
    expect(onCommit).toHaveBeenCalledWith(1);
  });

  it("catches inactive sibling unregister preventing a valid Arrange direct commit", async () => {
    const onMove = vi.fn();
    const active = <ArrangeHandle key="active" enabled label="Active Arrange" onMove={onMove} />;
    const view = render(<>
      {active}
      <Pressable key="inactive">Inactive Arrange sibling</Pressable>
    </>);
    await act(async () => Promise.resolve());
    const handle = view.getByRole("button", { name: "Active Arrange" });
    setBounds(handle);

    fireEvent.pointerDown(handle, pointer(253, "pen", true, 40));
    fireEvent.pointerMove(handle, pointer(253, "pen", true, 60));
    view.rerender(active);
    fireEvent.pointerUp(handle, pointer(253, "pen", true, 70));

    expect(onMove).toHaveBeenCalledTimes(1);
    expect(onMove).toHaveBeenCalledWith({ x: 37.5, y: 0 });
  });

  it("catches inactive sibling unregister erasing Press second-contact detection", async () => {
    const view = render(<div>
      <Pressable key="active">Press detection</Pressable>
      <Pressable key="inactive">Inactive Press detection sibling</Pressable>
      <div key="background" data-testid="press-detection-background">Background</div>
    </div>);
    await act(async () => Promise.resolve());
    const button = view.getByRole("button", { name: "Press detection" });
    const background = view.getByTestId("press-detection-background");
    setBounds(button);
    fireEvent.pointerDown(button, pointer(254, "touch", true, 40));

    view.rerender(<div>
      <Pressable key="active">Press detection</Pressable>
      <div key="background" data-testid="press-detection-background">Background</div>
    </div>);
    fireEvent.pointerDown(background, pointer(255, "mouse", true, 60));
    expect(button).toHaveAttribute("data-pointer-state", "idle");
    fireEvent.pointerUp(button, pointer(254, "touch", true, 40));
    fireEvent.pointerCancel(background, pointer(255, "mouse", true, 60));
  });

  it("catches inactive sibling unregister erasing Swipe second-contact detection", async () => {
    const onCommit = vi.fn();
    const active = <SwipeSurface
      key="active"
      itemCount={2}
      index={0}
      onCommit={onCommit}
      previousButton="Previous"
      nextButton="Next"
    >Detection page</SwipeSurface>;
    const view = render(<div>
      {active}
      <Pressable key="inactive">Inactive Swipe detection sibling</Pressable>
      <div key="background" data-testid="swipe-detection-background">Background</div>
    </div>);
    await act(async () => Promise.resolve());
    const surface = view.getByTestId("swipe-surface");
    setBounds(surface);
    fireEvent.pointerDown(surface, pointer(256, "pen", true, 80));
    fireEvent.pointerMove(surface, pointer(256, "pen", true, 60));

    view.rerender(<div>
      {active}
      <div key="background" data-testid="swipe-detection-background">Background</div>
    </div>);
    const background = view.getByTestId("swipe-detection-background");
    fireEvent.pointerDown(background, pointer(257, "touch", false, 60));
    expect(surface).toHaveAttribute("data-pointer-state", "idle");
    fireEvent.pointerUp(surface, pointer(256, "pen", true, 0));
    fireEvent.pointerCancel(background, pointer(257, "touch", false, 60));
    expect(onCommit).not.toHaveBeenCalled();
  });

  it("catches inactive sibling unregister erasing Arrange second-contact detection", async () => {
    const onMove = vi.fn();
    const active = <ArrangeHandle key="active" enabled label="Arrange detection" onMove={onMove} />;
    const view = render(<div>
      {active}
      <Pressable key="inactive">Inactive Arrange detection sibling</Pressable>
      <div key="background" data-testid="arrange-detection-background">Background</div>
    </div>);
    await act(async () => Promise.resolve());
    const handle = view.getByRole("button", { name: "Arrange detection" });
    setBounds(handle);
    fireEvent.pointerDown(handle, pointer(258, "mouse", true, 40));
    fireEvent.pointerMove(handle, pointer(258, "mouse", true, 60));

    view.rerender(<div>
      {active}
      <div key="background" data-testid="arrange-detection-background">Background</div>
    </div>);
    const background = view.getByTestId("arrange-detection-background");
    fireEvent.pointerDown(background, pointer(259, "pen", false, 60));
    expect(handle).toHaveAttribute("data-pointer-state", "idle");
    fireEvent.pointerUp(handle, pointer(258, "mouse", true, 70));
    fireEvent.pointerCancel(background, pointer(259, "pen", false, 60));
    expect(onMove).not.toHaveBeenCalled();
  });

  it("catches active unregister skipping or repeating revocation and releasing physical authority", () => {
    const ownerId = createPhysicalContactOwnerId();
    const onRevoke = vi.fn();
    const unregister = registerPhysicalContactOwner(ownerId, onRevoke);
    const owner = document.createElement("button");
    owner.setAttribute(physicalContactOwnerAttribute, ownerId);
    document.body.append(owner);
    fireEvent.pointerDown(owner, pointer(261, "touch", true, 40));

    unregister();
    unregister();
    expect(onRevoke).toHaveBeenCalledTimes(1);

    const survivorId = createPhysicalContactOwnerId();
    const unregisterSurvivor = registerPhysicalContactOwner(survivorId, vi.fn());
    const survivor = document.createElement("button");
    survivor.setAttribute(physicalContactOwnerAttribute, survivorId);
    document.body.append(survivor);
    const blockedDown = createEvent.pointerDown(survivor, pointer(262, "mouse", true, 60)) as PointerEvent;
    fireEvent(survivor, blockedDown);
    expect(consumePointerAdmission(blockedDown, survivorId)).toBeNull();

    fireEvent.pointerCancel(survivor, pointer(261, "touch", true, 40));
    fireEvent.pointerCancel(survivor, pointer(262, "mouse", true, 60));
    unregisterSurvivor();
    owner.remove();
    survivor.remove();
  });

  it("catches inactive idempotent last-owner unregister acting as renderer teardown", () => {
    const ownerId = createPhysicalContactOwnerId();
    const onRevoke = vi.fn();
    const unregister = registerPhysicalContactOwner(ownerId, onRevoke);
    const background = document.createElement("div");
    document.body.append(background);
    fireEvent.pointerDown(background, pointer(263, "pen", true, 40));

    unregister();
    unregister();
    expect(onRevoke).not.toHaveBeenCalled();

    const survivorId = createPhysicalContactOwnerId();
    const unregisterSurvivor = registerPhysicalContactOwner(survivorId, vi.fn());
    const survivor = document.createElement("button");
    survivor.setAttribute(physicalContactOwnerAttribute, survivorId);
    document.body.append(survivor);
    const blockedDown = createEvent.pointerDown(survivor, pointer(264, "touch", true, 60)) as PointerEvent;
    fireEvent(survivor, blockedDown);
    expect(consumePointerAdmission(blockedDown, survivorId)).toBeNull();

    fireEvent.pointerCancel(background, pointer(263, "pen", true, 40));
    fireEvent.pointerCancel(survivor, pointer(264, "touch", true, 60));
    unregisterSurvivor();
    background.remove();
    survivor.remove();
  });

  it("catches Swipe or Arrange direct commit authority that is absent, reusable, or detached from registration", () => {
    const ownerId = createPhysicalContactOwnerId();
    const unregister = registerPhysicalContactOwner(ownerId, vi.fn());
    const owner = document.createElement("button");
    owner.setAttribute(physicalContactOwnerAttribute, ownerId);
    document.body.append(owner);
    const down = createEvent.pointerDown(owner, pointer(265, "pen", true, 40)) as PointerEvent;
    fireEvent(owner, down);
    const admission = consumePointerAdmission(down, ownerId);
    expect(admission).not.toBeNull();
    const up = createEvent.pointerUp(owner, pointer(265, "pen", true, 70)) as PointerEvent;
    fireEvent(owner, up);

    expect(consumeDirectCommitAuthorization(admission!, up, ownerId)).toBe(true);
    expect(consumeDirectCommitAuthorization(admission!, up, ownerId)).toBe(false);

    unregister();
    owner.remove();
  });

  it("catches stream abandonment revoking inactive owners, repeating callbacks, or deleting registrations", () => {
    const activeOwnerId = createPhysicalContactOwnerId();
    const activeRevoke = vi.fn();
    const unregisterActive = registerPhysicalContactOwner(activeOwnerId, activeRevoke);
    const inactiveOwnerId = createPhysicalContactOwnerId();
    const inactiveRevoke = vi.fn();
    const unregisterInactive = registerPhysicalContactOwner(inactiveOwnerId, inactiveRevoke);
    const activeOwner = document.createElement("button");
    activeOwner.setAttribute(physicalContactOwnerAttribute, activeOwnerId);
    document.body.append(activeOwner);
    fireEvent.pointerDown(activeOwner, pointer(266, "touch", true, 40));

    abandonPhysicalContactStream();
    abandonPhysicalContactStream();
    expect(activeRevoke).toHaveBeenCalledTimes(1);
    expect(inactiveRevoke).not.toHaveBeenCalled();

    const freshDown = createEvent.pointerDown(activeOwner, pointer(267, "pen", true, 60)) as PointerEvent;
    fireEvent(activeOwner, freshDown);
    expect(consumePointerAdmission(freshDown, activeOwnerId)).not.toBeNull();
    fireEvent.pointerCancel(activeOwner, pointer(267, "pen", true, 60));
    unregisterActive();
    unregisterInactive();
    activeOwner.remove();
  });

  it("catches renderer teardown retaining listeners, registrations, callbacks, or stale authority", () => {
    const ownerId = createPhysicalContactOwnerId();
    const activeRevoke = vi.fn();
    const unregisterActive = registerPhysicalContactOwner(ownerId, activeRevoke);
    const inactiveOwnerId = createPhysicalContactOwnerId();
    const inactiveRevoke = vi.fn();
    const unregisterInactive = registerPhysicalContactOwner(inactiveOwnerId, inactiveRevoke);
    const owner = document.createElement("button");
    owner.setAttribute(physicalContactOwnerAttribute, ownerId);
    document.body.append(owner);
    const oldDown = createEvent.pointerDown(owner, pointer(268, "mouse", true, 40)) as PointerEvent;
    fireEvent(owner, oldDown);
    const oldAdmission = consumePointerAdmission(oldDown, ownerId)!;

    teardownPhysicalContactCoordinator();
    teardownPhysicalContactCoordinator();
    expect(activeRevoke).toHaveBeenCalledTimes(1);
    expect(inactiveRevoke).not.toHaveBeenCalled();
    const afterTeardown = createEvent.pointerDown(owner, pointer(269, "touch", true, 50)) as PointerEvent;
    fireEvent(owner, afterTeardown);
    expect(consumePointerAdmission(afterTeardown, ownerId)).toBeNull();
    expect(consumeDirectCommitAuthorization(oldAdmission, afterTeardown, ownerId)).toBe(false);

    const newRevoke = vi.fn();
    const unregisterNew = registerPhysicalContactOwner(ownerId, newRevoke);
    const restarted = createEvent.pointerDown(owner, pointer(270, "touch", true, 60)) as PointerEvent;
    fireEvent(owner, restarted);
    expect(consumePointerAdmission(restarted, ownerId)).not.toBeNull();
    fireEvent.pointerCancel(owner, pointer(270, "touch", true, 60));
    unregisterActive();
    unregisterInactive();
    unregisterNew();
    owner.remove();
  });

  it("catches a primitive or valid primary-secondary type pair bypassing shared revocation and fresh follow-up", async () => {
    const cases = [
      ...(["touch", "pen", "mouse"] as const).flatMap((primaryType) =>
        (["touch", "pen", "mouse"] as const).map((secondaryType) => ({ primitive: "press" as const, primaryType, secondaryType }))
      ),
      ...(["touch", "pen"] as const).flatMap((primaryType) =>
        (["touch", "pen", "mouse"] as const).map((secondaryType) => ({ primitive: "swipe" as const, primaryType, secondaryType }))
      ),
      ...(["touch", "pen", "mouse"] as const).flatMap((primaryType) =>
        (["touch", "pen", "mouse"] as const).map((secondaryType) => ({ primitive: "arrange" as const, primaryType, secondaryType }))
      )
    ];
    const coveredBins = new Set<string>();

    for (const [index, testCase] of cases.entries()) {
      const onAction = vi.fn();
      const active = testCase.primitive === "press"
        ? <Pressable onClick={onAction}>Matrix active</Pressable>
        : testCase.primitive === "swipe"
          ? <SwipeSurface
            itemCount={2}
            index={0}
            onCommit={onAction}
            previousButton="Previous"
            nextButton="Next"
          >Matrix page</SwipeSurface>
          : <ArrangeHandle enabled label="Matrix active" onMove={onAction} />;
      const view = render(<>{active}<Pressable>Matrix second</Pressable></>);
      await act(async () => Promise.resolve());
      const activeElement = testCase.primitive === "swipe"
        ? view.getByTestId("swipe-surface")
        : view.getByRole("button", { name: "Matrix active" });
      const second = view.getByRole("button", { name: "Matrix second" });
      setBounds(activeElement);
      const primaryId = 500 + index * 2;
      const secondaryId = primaryId + 1;

      fireEvent.pointerDown(activeElement, pointer(primaryId, testCase.primaryType, true, 80));
      if (testCase.primitive !== "press") {
        fireEvent.pointerMove(activeElement, pointer(primaryId, testCase.primaryType, true, 60));
      }
      fireEvent.pointerDown(second, pointer(
        secondaryId,
        testCase.secondaryType,
        testCase.secondaryType === "mouse",
        50
      ));
      fireEvent.pointerUp(activeElement, pointer(primaryId, testCase.primaryType, true, 0));
      fireEvent.pointerCancel(second, pointer(
        secondaryId,
        testCase.secondaryType,
        testCase.secondaryType === "mouse",
        50
      ));
      expect(onAction).not.toHaveBeenCalled();

      fireEvent.pointerDown(activeElement, pointer(primaryId, testCase.primaryType, true, 80));
      if (testCase.primitive !== "press") {
        fireEvent.pointerMove(activeElement, pointer(primaryId, testCase.primaryType, true, 60));
      }
      const terminalX = testCase.primitive === "press" ? 80 : 0;
      fireEvent.pointerUp(activeElement, pointer(primaryId, testCase.primaryType, true, terminalX));
      if (testCase.primitive === "press") compatibilityClick(activeElement, primaryId, terminalX);
      expect(onAction.mock.calls.length, `${testCase.primitive}:${testCase.primaryType}:${testCase.secondaryType}`).toBe(1);
      coveredBins.add(`${testCase.primitive}:${testCase.primaryType}:${testCase.secondaryType}`);
      view.unmount();
      teardownPhysicalContactCoordinator();
    }

    expect(cases).toHaveLength(24);
    expect(coveredBins.size).toBe(24);
  });

  it("catches generated ownership lifecycles admitting stale or multiple actions or omitting named coverage bins", () => {
    const primitiveTypes = [
      ...(["touch", "pen", "mouse"] as const).flatMap((primaryType) =>
        (["touch", "pen", "mouse"] as const).map((secondaryType) => ({
          primitive: "press" as const, primaryType, secondaryType
        }))
      ),
      ...(["touch", "pen"] as const).flatMap((primaryType) =>
        (["touch", "pen", "mouse"] as const).map((secondaryType) => ({
          primitive: "swipe" as const, primaryType, secondaryType
        }))
      ),
      ...(["touch", "pen", "mouse"] as const).flatMap((primaryType) =>
        (["touch", "pen", "mouse"] as const).map((secondaryType) => ({
          primitive: "arrange" as const, primaryType, secondaryType
        }))
      )
    ];
    const ownerRoles = ["active", "inactive"] as const;
    const unmountPhases = ["before-secondary", "after-secondary", "after-terminal"] as const;
    const secondTargets = ["other-owner", "background"] as const;
    const terminalOrders = ["primary-first", "secondary-first"] as const;
    const idModes = ["distinct-new", "duplicate-active"] as const;
    const clickOrders = ["before-terminal", "after-terminal"] as const;
    const streamEvents = ["none", "abandon-after-secondary", "teardown-after-terminal"] as const;
    const freshFollowUps = ["pointer", "activation"] as const;
    const fullCoverage = new Set<string>();
    const pointerPairCoverage = new Set<string>();
    const ownerPhaseCoverage = new Set<string>();
    const targetTerminalCoverage = new Set<string>();
    const idClickCoverage = new Set<string>();
    const streamFreshCoverage = new Set<string>();
    let sequence = 0;

    for (const primitiveType of primitiveTypes)
      for (const ownerRole of ownerRoles)
        for (const unmountPhase of unmountPhases)
          for (const secondTarget of secondTargets)
            for (const terminalOrder of terminalOrders)
              for (const idMode of idModes)
                for (const clickOrder of clickOrders)
                  for (const streamEvent of streamEvents)
                    for (const freshFollowUp of freshFollowUps) {
                      teardownPhysicalContactCoordinator();
                      const activeOwnerId = `generated-active-${sequence}`;
                      const inactiveOwnerId = `generated-inactive-${sequence}`;
                      const active = document.createElement("button");
                      const inactive = document.createElement("button");
                      const background = document.createElement("div");
                      active.setAttribute(physicalContactOwnerAttribute, activeOwnerId);
                      inactive.setAttribute(physicalContactOwnerAttribute, inactiveOwnerId);
                      document.body.append(active, inactive, background);
                      const activeRevoke = vi.fn();
                      const inactiveRevoke = vi.fn();
                      const unregisterActive = registerPhysicalContactOwner(activeOwnerId, activeRevoke);
                      const unregisterInactive = registerPhysicalContactOwner(inactiveOwnerId, inactiveRevoke);
                      const unregisterSelected = ownerRole === "active" ? unregisterActive : unregisterInactive;
                      const primaryId = 10_000 + sequence * 2;
                      const secondaryId = idMode === "duplicate-active" ? primaryId : primaryId + 1;
                      const primaryDown = createEvent.pointerDown(active, pointer(
                        primaryId, primitiveType.primaryType, true, 30
                      )) as PointerEvent;
                      fireEvent(active, primaryDown);
                      const primaryToken = consumePointerAdmission(primaryDown, activeOwnerId);
                      expect(primaryToken).not.toBeNull();

                      if (unmountPhase === "before-secondary") unregisterSelected();
                      const secondaryElement = secondTarget === "other-owner" ? inactive : background;
                      const secondaryDown = createEvent.pointerDown(secondaryElement, pointer(
                        secondaryId,
                        primitiveType.secondaryType,
                        primitiveType.secondaryType === "mouse",
                        70
                      )) as PointerEvent;
                      fireEvent(secondaryElement, secondaryDown);
                      expect(consumePointerAdmission(secondaryDown, inactiveOwnerId)).toBeNull();
                      expect(consumeDirectCommitAuthorization(primaryToken!, primaryDown, activeOwnerId)).toBe(false);
                      if (unmountPhase === "after-secondary") unregisterSelected();

                      if (clickOrder === "before-terminal") {
                        assertGeneratedClickDenied(active, activeOwnerId, primaryId, true);
                      }
                      if (streamEvent === "abandon-after-secondary") abandonPhysicalContactStream();
                      if (terminalOrder === "primary-first") {
                        fireEvent.pointerUp(active, pointer(primaryId, primitiveType.primaryType, true, 30));
                        fireEvent.pointerCancel(secondaryElement, pointer(
                          secondaryId, primitiveType.secondaryType, false, 70
                        ));
                      }
                      else {
                        fireEvent.pointerCancel(secondaryElement, pointer(
                          secondaryId, primitiveType.secondaryType, false, 70
                        ));
                        fireEvent.pointerUp(active, pointer(primaryId, primitiveType.primaryType, true, 30));
                      }
                      if (unmountPhase === "after-terminal") unregisterSelected();
                      if (streamEvent === "teardown-after-terminal") teardownPhysicalContactCoordinator();
                      if (clickOrder === "after-terminal") {
                        assertGeneratedClickDenied(active, activeOwnerId, primaryId, false);
                      }

                      expect(activeRevoke).toHaveBeenCalledTimes(1);
                      expect(inactiveRevoke).not.toHaveBeenCalled();
                      unregisterActive();
                      unregisterInactive();
                      const freshOwnerId = idMode === "duplicate-active"
                        ? activeOwnerId
                        : `${activeOwnerId}-fresh`;
                      active.setAttribute(physicalContactOwnerAttribute, freshOwnerId);
                      const unregisterFresh = registerPhysicalContactOwner(freshOwnerId, vi.fn());
                      let actionCount = 0;
                      if (freshFollowUp === "pointer") {
                        const freshId = idMode === "duplicate-active" ? primaryId : primaryId + 2;
                        const freshDown = createEvent.pointerDown(active, pointer(
                          freshId, primitiveType.primaryType, true, 40
                        )) as PointerEvent;
                        fireEvent(active, freshDown);
                        const freshToken = consumePointerAdmission(freshDown, freshOwnerId);
                        expect(freshToken).not.toBeNull();
                        const freshUp = createEvent.pointerUp(active, pointer(
                          freshId, primitiveType.primaryType, true, 40
                        )) as PointerEvent;
                        fireEvent(active, freshUp);
                        if (primitiveType.primitive === "press") {
                          authorizePointerClick(freshToken!, freshUp);
                          const click = coordinatedClick(active, freshId, 40, 1);
                          if (consumeClickAdmission(click, freshOwnerId) === "pointer") actionCount += 1;
                        }
                        else if (consumeDirectCommitAuthorization(freshToken!, freshUp, freshOwnerId)) {
                          actionCount += 1;
                          expect(consumeDirectCommitAuthorization(freshToken!, freshUp, freshOwnerId)).toBe(false);
                        }
                      }
                      else {
                        const click = coordinatedClick(active, primaryId, 40, 0);
                        if (consumeClickAdmission(click, freshOwnerId) === "activation") actionCount += 1;
                      }
                      expect(actionCount).toBe(1);
                      expect(actionCount).toBeLessThanOrEqual(1);

                      const pointerPair = `${primitiveType.primitive}:${primitiveType.primaryType}:${primitiveType.secondaryType}`;
                      fullCoverage.add([
                        pointerPair, ownerRole, unmountPhase, secondTarget, terminalOrder,
                        idMode, clickOrder, streamEvent, freshFollowUp
                      ].join("|"));
                      pointerPairCoverage.add(pointerPair);
                      ownerPhaseCoverage.add(`${primitiveType.primitive}:${ownerRole}:${unmountPhase}`);
                      targetTerminalCoverage.add(`${primitiveType.primitive}:${secondTarget}:${terminalOrder}`);
                      idClickCoverage.add(`${primitiveType.primitive}:${idMode}:${clickOrder}`);
                      streamFreshCoverage.add(`${primitiveType.primitive}:${streamEvent}:${freshFollowUp}`);
                      unregisterFresh();
                      active.remove();
                      inactive.remove();
                      background.remove();
                      sequence += 1;
                    }

    expect(sequence).toBe(13_824);
    expect(fullCoverage.size).toBe(13_824);
    expect(pointerPairCoverage.size).toBe(24);
    expect(ownerPhaseCoverage.size).toBe(18);
    expect(targetTerminalCoverage.size).toBe(12);
    expect(idClickCoverage.size).toBe(12);
    expect(streamFreshCoverage.size).toBe(18);
  }, 30_000);
});

function pointer(pointerId: number, pointerType: "mouse" | "pen" | "touch", isPrimary: boolean, clientX: number) {
  return { pointerId, pointerType, isPrimary, button: 0, clientX, clientY: 50 };
}

function compatibilityClick(target: Element, pointerId: number, clientX: number): void {
  const event = createEvent.click(target, { detail: 1, clientX, clientY: 50 });
  Object.defineProperty(event, "pointerId", { value: pointerId });
  fireEvent(target, event);
}

function coordinatedClick(
  target: Element,
  pointerId: number,
  clientX: number,
  detail: number
): MouseEvent {
  const event = createEvent.click(target, { detail, clientX, clientY: 50 });
  Object.defineProperty(event, "pointerId", { value: pointerId });
  fireEvent(target, event);
  return event as MouseEvent;
}

function assertGeneratedClickDenied(
  target: Element,
  ownerId: string,
  pointerId: number,
  contactsStillActive: boolean
): void {
  const pointerClick = coordinatedClick(target, pointerId, 30, 1);
  expect(consumeClickAdmission(pointerClick, ownerId)).toBeNull();
  if (contactsStillActive) {
    const activationClick = coordinatedClick(target, pointerId, 30, 0);
    expect(consumeClickAdmission(activationClick, ownerId)).toBeNull();
  }
}

function setBounds(element: Element): void {
  vi.spyOn(element, "getBoundingClientRect").mockReturnValue({
    x: 0, y: 0, left: 0, top: 0, right: 100, bottom: 100, width: 100, height: 100, toJSON: () => ({})
  });
}
