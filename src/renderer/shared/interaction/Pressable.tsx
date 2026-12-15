import { forwardRef, type ButtonHTMLAttributes } from "react";
import { minimumTargetCssPx } from "./definition";
import { usePointerSession } from "./usePointerSession";
import "./interaction.css";

export type PressableProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  feedback?: "commit" | "failure";
};

export const Pressable = forwardRef<HTMLButtonElement, PressableProps>(function Pressable(
  { feedback = "commit", className, disabled = false, onClick, style, ...props },
  ref
) {
  const session = usePointerSession({
    kind: "press",
    disabled,
    onCommit: (_effect, event) => {
      if ("nativeEvent" in event) onClick?.(event as React.MouseEvent<HTMLButtonElement>);
    }
  });
  return (
    <button
      {...props}
      {...session.bind}
      ref={ref}
      className={["wt-pressable", className].filter(Boolean).join(" ")}
      data-feedback={feedback}
      disabled={disabled}
      style={{ ...style, minHeight: minimumTargetCssPx, minWidth: minimumTargetCssPx }}
    />
  );
});
