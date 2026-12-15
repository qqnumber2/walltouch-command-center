import { useSyncExternalStore } from "react";

const subscribe = (listener: () => void): (() => void) => {
  window.addEventListener("walltouch:blackout", listener);
  return () => window.removeEventListener("walltouch:blackout", listener);
};
const read = (): boolean => document.documentElement.dataset.walltouchBlackout === "true";
export function useBlackout(): boolean {
  return useSyncExternalStore(subscribe, read, () => false);
}
