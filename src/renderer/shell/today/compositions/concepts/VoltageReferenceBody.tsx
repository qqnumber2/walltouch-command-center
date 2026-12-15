import type { JSX } from "react";
import { TaskList } from "../../modules/TodayModules";
import type { TodayCompositionProps } from "../TodayComposition";
import { ConceptLighting, ConceptMedia } from "./ConceptTodayComposition";
import { ReferenceCalendar } from "./ReferenceCalendar";
import "./voltage-reference.css";

/** Live foreground arranged against the approved 948 × 1659 Voltage reference. */
export function VoltageReferenceBody(props: TodayCompositionProps): JSX.Element {
  return <>
    <p className="voltage-reference-motto">A<br />brighter<br />home<br />a<br />bolder<br />tomorrow</p>
    <section className="purpose-lighting-slot voltage-reference-lighting" data-purpose-widget="house" aria-label="Lighting">
      <h2><span>Lighting</span><small>Mood powers space</small></h2>
      <ConceptLighting interactions={props.interactions} referenceInstrument="voltage" />
    </section>
    <ReferenceCalendar theme="voltage" {...props} />
    <div className="purpose-task-slot voltage-reference-tasks" data-purpose-widget="tasks">
      <TaskList tasks={props.model.tasks} interactions={props.interactions} variant="glass" />
    </div>
    <div className="purpose-music-slot voltage-reference-music" data-purpose-widget="spotify">
      <ConceptMedia theme="orbital" referenceInstrument="voltage" interactions={props.interactions} />
    </div>
  </>;
}
