import type { JSX } from "react";
import { TaskList } from "../../modules/TodayModules";
import type { TodayCompositionProps } from "../TodayComposition";
import { ConceptMedia } from "./ConceptTodayComposition";
import { ReferenceCalendar } from "./ReferenceCalendar";
import "./playhouse-reference.css";

/** Live foreground arranged against the original 948 × 1659 Playhouse artwork. */
export function PlayhouseReferenceBody(props: TodayCompositionProps): JSX.Element {
  return <>
    <p className="purpose-motto playhouse-reference-motto">A<br />brighter<br />home<br />for what<br />matters<br />today.</p>
    <ReferenceCalendar theme="playhouse" {...props} />
    <div className="purpose-task-slot playhouse-reference-tasks" data-purpose-widget="tasks">
      <TaskList tasks={props.model.tasks} interactions={props.interactions} variant="glass" />
    </div>
    <div className="purpose-music-slot playhouse-reference-music" data-purpose-widget="spotify">
      <ConceptMedia theme="studio" referenceInstrument="playhouse" interactions={props.interactions} />
    </div>
  </>;
}
