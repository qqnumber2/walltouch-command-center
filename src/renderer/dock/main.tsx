import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { installWindowWakeGuard } from "../shared/interaction/WakeGuard";
import { Dock } from "./Dock";
import "./styles.css";

if (window.wallTouchDock) installWindowWakeGuard(window.wallTouchDock);

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Dock />
  </StrictMode>
);
