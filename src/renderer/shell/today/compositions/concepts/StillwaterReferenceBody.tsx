import type { JSX } from "react";
import { Plus } from "lucide-react";
import { Pressable } from "../../../../shared/interaction/Pressable";
import { TaskList } from "../../modules/TodayModules";
import type { TodayCompositionProps } from "../TodayComposition";
import { ConceptLighting, ConceptMedia } from "./ConceptTodayComposition";
import { ReferenceCalendar } from "./ReferenceCalendar";
import "./stillwater-reference.css";

export function StillwaterReferenceBody(props: TodayCompositionProps): JSX.Element {
  const { model, interactions } = props;
  return <>
    <p className="purpose-motto stillwater-reference-motto">A calmer home<br />for brighter<br />tomorrows.</p>
    <ReferenceCalendar theme="stillwater" {...props} />
    <div className="purpose-task-slot stillwater-reference-tasks" data-purpose-widget="tasks">
      <TaskList tasks={model.tasks} interactions={interactions} variant="glass" />
      <Pressable className="stillwater-add-task" aria-label="Add task" onClick={() => interactions.openTasks ? interactions.openTasks("tasks") : interactions.openRoute("tasks")}><Plus /></Pressable>
    </div>
    <div className="purpose-lighting-slot stillwater-reference-atmosphere" data-purpose-widget="house"><ConceptLighting interactions={interactions} /></div>
    <div className="purpose-music-slot stillwater-reference-music" data-purpose-widget="spotify"><ConceptMedia theme="orbital" referenceInstrument="stillwater" interactions={interactions} /></div>
  </>;
}
