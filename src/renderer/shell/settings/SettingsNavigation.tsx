import { useLayoutEffect, useRef, useState } from "react";
import { Pressable } from "../../shared/interaction/Pressable";

const sections = [
  ["settings-google", "Google"],
  ["settings-spotify", "Spotify"],
  ["settings-hue", "Hue lights"],
  ["settings-portfolio", "Portfolio"],
  ["settings-recipes", "Recipes"],
  ["settings-theme", "Themes"],
  ["settings-touch-effects", "Touch effects"],
  ["settings-device", "Device"]
] as const;

export type SettingsSectionId = typeof sections[number][0];

function focusSection(origin: HTMLElement, id: string): boolean {
  const target = origin.closest(".settings-scroll-stack")?.querySelector<HTMLElement>(`#${id}`);
  if (!target || target.getAttribute("aria-busy") === "true") return false;
  target.focus({ preventScroll: true });
  target.scrollIntoView?.({ block: "start", behavior: "instant" });
  return true;
}

export function GoogleSettingsShortcut({ onOpen }: { onOpen: () => void }) {
  return <Pressable type="button" className="secondary-button" aria-controls="settings-google" onClick={onOpen}>Manage Google Calendar &amp; Tasks</Pressable>;
}

export function SettingsNavigation({ initialSection = null, onSectionFocused }: { initialSection?: SettingsSectionId | null; onSectionFocused?: () => void }) {
  const [notice, setNotice] = useState<string | null>(null);
  const [requestedSection, setRequestedSection] = useState<SettingsSectionId | null>(null);
  const originRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const origin = originRef.current;
    const stack = origin?.closest(".settings-scroll-stack");
    const pendingSection = initialSection ?? requestedSection;
    if (!origin || !stack || !pendingSection) return;
    let observer: MutationObserver | undefined;
    const tryFocus = (): boolean => {
      if (!focusSection(origin, pendingSection)) return false;
      observer?.disconnect();
      setRequestedSection(null);
      setNotice(null);
      onSectionFocused?.();
      return true;
    };
    if (!tryFocus()) {
      // Connection panels arrive asynchronously after the route mounts.
      observer = new MutationObserver(() => { tryFocus(); });
      observer.observe(stack, { childList: true, subtree: true, attributes: true, attributeFilter: ["aria-busy"] });
    }
    return () => observer?.disconnect();
  }, [initialSection, requestedSection, onSectionFocused]);
  return <div ref={originRef} className="settings-navigation">
    <nav className="settings-jump-links" aria-label="Settings sections">
      {sections.map(([id, label]) => <Pressable key={id} type="button" className="secondary-button" aria-controls={id} onClick={(event) => {
        onSectionFocused?.();
        const ready = focusSection(event.currentTarget, id);
        setRequestedSection(ready ? null : id);
        setNotice(ready ? null : `${label} settings are loading. This section will open when ready.`);
      }}>{label}</Pressable>)}
    </nav>
    {notice && <p role="status">{notice}</p>}
  </div>;
}
