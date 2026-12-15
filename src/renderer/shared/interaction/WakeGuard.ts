import { wakeGenerationSchema, type WakeGeneration } from "../../../shared/wakeGuardContracts";

interface BlockedPointer {
  pointerId: number;
  clientX: number;
  clientY: number;
}

export class WakeGuard {
  private state: WakeGeneration = wakeGenerationSchema.parse({ generation: 0, mode: "block" });
  private consumedGeneration = -1;
  private readonly activeBlocked = new Set<number>();
  private readonly blockedPointers: BlockedPointer[] = [];

  update(raw: unknown): void {
    const next = wakeGenerationSchema.parse(raw);
    if (next.generation < this.state.generation) return;
    this.state = next;
  }

  pointerDown(pointerId: number, clientX: number, clientY: number): boolean {
    const block = this.state.mode === "block"
      || this.activeBlocked.size > 0
      || (this.state.mode === "consume-next" && this.consumedGeneration !== this.state.generation);
    if (!block) return true;
    if (this.state.mode === "consume-next") this.consumedGeneration = this.state.generation;
    this.activeBlocked.add(pointerId);
    if (this.blockedPointers.length >= 32) this.blockedPointers.shift();
    this.blockedPointers.push({ pointerId, clientX, clientY });
    return false;
  }

  pointerEnd(pointerId: number, clientX: number, clientY: number): boolean {
    if (!this.activeBlocked.delete(pointerId)) return false;
    for (let index = this.blockedPointers.length - 1; index >= 0; index -= 1) {
      if (this.blockedPointers[index].pointerId === pointerId) {
        this.blockedPointers[index].clientX = clientX;
        this.blockedPointers[index].clientY = clientY;
        break;
      }
    }
    return true;
  }

  suppressClick(event: Pick<MouseEvent, "detail" | "clientX" | "clientY"> & { pointerId?: number }): boolean {
    if (event.detail === 0) return false;
    const index = this.blockedPointers.findIndex((pointer) =>
      (Number.isFinite(event.pointerId) && pointer.pointerId === event.pointerId)
      || (pointer.clientX === event.clientX && pointer.clientY === event.clientY)
    );
    if (index < 0) return false;
    this.blockedPointers.splice(index, 1);
    return true;
  }
}

interface WakeGenerationApi {
  onWakeGeneration(callback: (generation: WakeGeneration) => void): () => void;
}

export function installWindowWakeGuard(api: WakeGenerationApi): () => void {
  const guard = new WakeGuard();
  const onPointerDown = (event: PointerEvent): void => {
    if (guard.pointerDown(event.pointerId, event.clientX, event.clientY)) return;
    deny(event);
    notifyGuardedPointer(event);
  };
  const onPointerEnd = (event: PointerEvent): void => {
    if (guard.pointerEnd(event.pointerId, event.clientX, event.clientY)) {
      deny(event);
      notifyGuardedPointer(event);
    }
  };
  const onClick = (event: MouseEvent): void => {
    if (guard.suppressClick(event)) deny(event);
  };
  window.addEventListener("pointerdown", onPointerDown, true);
  window.addEventListener("pointerup", onPointerEnd, true);
  window.addEventListener("pointercancel", onPointerEnd, true);
  window.addEventListener("click", onClick, true);
  const unsubscribe = api.onWakeGeneration((value) => guard.update(value));
  return () => {
    unsubscribe();
    window.removeEventListener("pointerdown", onPointerDown, true);
    window.removeEventListener("pointerup", onPointerEnd, true);
    window.removeEventListener("pointercancel", onPointerEnd, true);
    window.removeEventListener("click", onClick, true);
  };
}

function deny(event: Event): void {
  event.preventDefault();
  event.stopImmediatePropagation();
}

/** Blackout must see a physical wake contact even when this earlier window
 * capture listener consumes it. The original event remains denied. */
function notifyGuardedPointer(event: PointerEvent): void {
  window.dispatchEvent(new CustomEvent("walltouch:guarded-pointer", { detail: event }));
}
