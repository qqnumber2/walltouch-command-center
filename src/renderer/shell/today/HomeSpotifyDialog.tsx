import { useEffect, useRef, type JSX } from "react";
import { X } from "lucide-react";
import type { ConnectionSnapshot, MediaSnapshot } from "../../../shared/contracts";
import type { SpotifyCommand } from "../../../shared/spotify";
import { Pressable } from "../../shared/interaction/Pressable";
import { HomeSpotifyWidget, type SpotifyWidgetSection } from "../home/HomeSpotifyWidget";
import "./home-spotify-dialog.css";

export interface HomeSpotifyDialogProps {
  readonly media: MediaSnapshot;
  readonly connection: ConnectionSnapshot["spotify"];
  readonly onCommand?: (command: SpotifyCommand) => Promise<void>;
  readonly onRefresh?: () => Promise<void>;
  readonly onOpen: (section?: SpotifyWidgetSection) => void;
  readonly onClose: () => void;
  readonly reducedMotion?: boolean;
  readonly suspended?: boolean;
}

export function HomeSpotifyDialog({ media, connection, onCommand, onRefresh, onOpen, onClose, reducedMotion = false, suspended = false }: HomeSpotifyDialogProps): JSX.Element {
  const dialog = useRef<HTMLDialogElement>(null);
  const restoreFocus = useRef(true);
  useEffect(() => {
    const panel = dialog.current;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (panel) {
      if (typeof panel.showModal === "function") panel.showModal();
      else panel.open = true;
      panel.querySelector<HTMLElement>('[aria-label="Close Spotify player"]')?.focus();
    }
    return () => {
      if (panel?.open && typeof panel.close === "function") panel.close();
      if (restoreFocus.current && previous?.isConnected) previous.focus({ preventScroll: true });
    };
  }, []);
  useEffect(() => {
    if (!suspended) return;
    restoreFocus.current = false;
    onClose();
  }, [onClose, suspended]);
  const open = (section?: SpotifyWidgetSection): void => {
    restoreFocus.current = false;
    onClose();
    onOpen(section);
  };
  return <dialog ref={dialog} className="home-spotify-dialog" aria-label="Spotify player" onCancel={event => { event.preventDefault(); onClose(); }} onClick={event => {
    if (event.target !== event.currentTarget) return;
    const bounds = event.currentTarget.getBoundingClientRect();
    if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) onClose();
  }}>
    <header><div><span className="kicker">MUSIC AT HOME</span><h1>Spotify</h1></div><Pressable aria-label="Close Spotify player" onClick={onClose}><X aria-hidden="true" /></Pressable></header>
    <div className="home-spotify-dialog-body"><HomeSpotifyWidget media={media} connection={connection} onOpen={open} onCommand={onCommand} onRefresh={onRefresh} reducedMotion={reducedMotion} suspended={suspended} /></div>
  </dialog>;
}
