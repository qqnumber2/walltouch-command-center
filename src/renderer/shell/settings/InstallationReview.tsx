import { useEffect, useRef, type JSX, type ReactNode } from "react";

export function InstallationReview({ children, onClose, recoveryActive, busy = false }: {
  readonly children: ReactNode;
  readonly onClose: () => void;
  readonly recoveryActive: boolean;
  readonly busy?: boolean;
}): JSX.Element {
  const review = useRef<HTMLElement>(null);
  useEffect(() => {
    const trigger = document.activeElement;
    review.current?.focus({ preventScroll: true });
    review.current?.scrollIntoView?.({ block: "start" });
    return () => {
      if (trigger instanceof HTMLElement && trigger.isConnected) trigger.focus();
    };
  }, []);
  return <section ref={review} className="installation-review" aria-label="Installation review" tabIndex={-1}>
    <button className="secondary-button" type="button" disabled={recoveryActive || busy} onClick={onClose}>Close installation check</button>
    {children}
  </section>;
}
