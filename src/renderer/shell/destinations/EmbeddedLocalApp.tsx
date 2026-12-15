import { useLayoutEffect, useSyncExternalStore, type JSX } from "react";
import { ArrowLeft, RefreshCw } from "lucide-react";
import type { ModuleId, ShellApi } from "../../../shared/contracts";
import type { EmbeddedLocalAppId, EmbeddedLocalAppStatus } from "../../../shared/embeddedLocalApps";
import { Pressable } from "../../shared/interaction/Pressable";
import { useBlackout } from "../../shared/interaction/useBlackout";
import "./embedded-local-app.css";

interface EmbeddedLocalAppProps {
  readonly moduleId: EmbeddedLocalAppId;
  readonly status: EmbeddedLocalAppStatus["state"];
  readonly api: Pick<ShellApi, "setEmbeddedLocalViewport"> | undefined;
  readonly onNavigate: (id: ModuleId) => void | Promise<void>;
}

const labels: Record<EmbeddedLocalAppId, string> = {
  trafficLab: "Traffic Research Lab",
  pokemon: "Pokemon Guide"
};

const subscribeWakeInput = (listener: () => void) => {
  window.addEventListener("walltouch:wake-input", listener);
  window.addEventListener("walltouch:quick-settings", listener);
  return () => {
    window.removeEventListener("walltouch:wake-input", listener);
    window.removeEventListener("walltouch:quick-settings", listener);
  };
};
const readWakeInput = () => document.documentElement.dataset.walltouchWakeInput === "true"
  || document.documentElement.dataset.walltouchQuickSettings === "true";

export function EmbeddedLocalApp({ moduleId, status, api, onNavigate }: EmbeddedLocalAppProps): JSX.Element {
  const label = labels[moduleId];
  const blackout = useBlackout();
  const wakeInput = useSyncExternalStore(subscribeWakeInput, readWakeInput, () => false);
  useLayoutEffect(() => {
    const viewport = document.querySelector<HTMLElement>(`[data-embedded-local-viewport="${moduleId}"]`);
    if (!viewport || !api) return;
    let dockTop = window.innerHeight;
    const report = (): void => {
      const rectangle = viewport.getBoundingClientRect();
      const dock = document.querySelector<HTMLElement>("[data-portrait-dock]");
      const dockRectangle = dock?.getBoundingClientRect();
      dockTop = dockRectangle?.top ?? window.innerHeight;
      const bounds = !blackout && !wakeInput && rectangle.width > 0 && rectangle.height > 0
        ? { x: rectangle.x, y: rectangle.y, width: rectangle.width, height: rectangle.height }
        : null;
      void api.setEmbeddedLocalViewport({ moduleId, bounds, dockTop }).catch(() => undefined);
    };
    report();
    const dock = document.querySelector<HTMLElement>("[data-portrait-dock]");
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(report);
    observer?.observe(viewport);
    if (dock) observer?.observe(dock);
    window.addEventListener("resize", report);
    window.addEventListener("scroll", report, true);
    document.addEventListener("transitionend", report);
    let settleFrame = window.requestAnimationFrame(() => {
      settleFrame = window.requestAnimationFrame(report);
    });
    return () => {
      observer?.disconnect();
      window.cancelAnimationFrame(settleFrame);
      window.removeEventListener("resize", report);
      window.removeEventListener("scroll", report, true);
      document.removeEventListener("transitionend", report);
      void api.setEmbeddedLocalViewport({ moduleId, bounds: null, dockTop }).catch(() => undefined);
    };
  }, [api, moduleId, blackout, wakeInput]);

  return <section className="embedded-local-app" aria-label={label}>
    <header className="embedded-local-toolbar">
      <div><span className="kicker">LOCAL TOOL</span><h1>{label}</h1></div>
      <Pressable onClick={() => void onNavigate("apps")}><ArrowLeft aria-hidden="true" />Back to Apps</Pressable>
    </header>
    <div className="embedded-local-viewport" data-testid="embedded-local-viewport" data-embedded-local-viewport={moduleId}>
      {status === "loading" && <div className="embedded-local-state" role="status" aria-live="polite"><RefreshCw aria-hidden="true" /><p>Loading {label}…</p></div>}
      {status === "error" && <div className="embedded-local-state" role="alert"><p>{label} could not be loaded. WallTouch navigation is still available.</p><Pressable onClick={() => void onNavigate(moduleId)}><RefreshCw aria-hidden="true" />Retry {label}</Pressable></div>}
    </div>
  </section>;
}
