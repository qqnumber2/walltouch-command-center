import type { JSX } from "react";
import { Check, ChevronRight, Circle } from "lucide-react";
import { Pressable } from "../../../../shared/interaction/Pressable";
import { openScheduleEntry } from "../../TodayInteractions";
import type { TodayCompositionProps } from "../TodayComposition";

import "./club-widgets.css";

export function ClubDiary({ model: { schedule, tasks }, interactions }: Pick<TodayCompositionProps, "model" | "interactions">): JSX.Element {
  return <div className="nc-diary">
    <section>
      <h2><Pressable onClick={() => interactions.openRoute("calendar")}>Calendar<ChevronRight /></Pressable></h2>
      {schedule.entries.map(item => <Pressable className="nc-entry" key={item.kind + item.id} onClick={() => openScheduleEntry(item, interactions)}>
        <small>{item.meta}</small><span>{item.title}</span>
      </Pressable>)}
      {!schedule.entries.length && <Pressable className="nc-entry" onClick={() => interactions.openRoute(schedule.state.action ?? "calendar")}>{schedule.state.action ? "Connect calendar" : "No upcoming events"}</Pressable>}
    </section>
    <section>
      <h2><Pressable onClick={() => interactions.openRoute("tasks")}>Tasks<ChevronRight /></Pressable></h2>
      {tasks.entries.map(item => <div key={item.id} className="nc-task">
        <Pressable aria-label={`Mark ${item.title} ${item.completed ? "incomplete" : "complete"}`} aria-pressed={item.completed} onClick={() => interactions.toggleTask(item.id)}>{item.completed ? <Check /> : <Circle />}</Pressable>
        <Pressable onClick={() => interactions.selectTaskItem(item.id)}>{item.title}</Pressable>
      </div>)}
      {!tasks.entries.length && <Pressable className="nc-entry" onClick={() => interactions.openRoute(tasks.state.action ?? "tasks")}>{tasks.state.action ? "Connect tasks" : "No tasks due"}</Pressable>}
    </section>
  </div>;
}
