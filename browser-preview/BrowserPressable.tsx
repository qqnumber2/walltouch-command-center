import { forwardRef, type ButtonHTMLAttributes } from "react";
import { minimumTargetCssPx } from "../src/renderer/shared/interaction/definition";
import "../src/renderer/shared/interaction/interaction.css";

export type PressableProps = ButtonHTMLAttributes<HTMLButtonElement> & { feedback?: "commit" | "failure" };

/** Ordinary browser buttons, selected only by vite.web.config.ts. No mock IPC. */
export const Pressable = forwardRef<HTMLButtonElement, PressableProps>(function BrowserPressable(
  { feedback = "commit", className, style, ...props }, ref
) {
  return <button {...props} ref={ref} className={["wt-pressable", className].filter(Boolean).join(" ")}
    data-feedback={feedback} style={{ ...style, minHeight: minimumTargetCssPx, minWidth: minimumTargetCssPx }} />;
});
