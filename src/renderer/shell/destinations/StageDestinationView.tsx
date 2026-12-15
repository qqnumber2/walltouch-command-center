import type { JSX } from "react";
import type { ConnectionSnapshot, MediaSnapshot, ModuleId } from "../../../shared/contracts";
import { Pressable } from "../../shared/interaction/Pressable";

type Navigate = (id: ModuleId) => void | Promise<void>;

interface StageDestinationViewProps {
  readonly destination: "media";
  readonly snapshot: MediaSnapshot;
  readonly connection: ConnectionSnapshot["spotify"];
  readonly onNavigate: Navigate;
}

export function StageDestinationView(props: StageDestinationViewProps): JSX.Element {
  const connected = props.connection.state === "live" || props.connection.state === "stale";
  return (
    <section className="stage-destination" aria-labelledby="media-destination-heading" data-stage-destination="media">
      <div className="stage-destination-heading">
        <span className="kicker">NATIVE PLAYBACK CONTROL</span>
        <h1 id="media-destination-heading">Media</h1>
      </div>
      <p className="stage-destination-status">{connected ? "Spotify is connected." : "Spotify is not connected yet."}</p>
      {connected && props.snapshot.currentItem
        ? <div className="media-current-item"><strong>{props.snapshot.currentItem.title}</strong><span>{props.snapshot.currentItem.subtitle}</span></div>
        : <p>No track or playback controls are shown until Spotify reports real playback.</p>}
      {!connected && <Pressable className="primary-button" onClick={() => void props.onNavigate("settings")}>Set up Media</Pressable>}
    </section>
  );
}
