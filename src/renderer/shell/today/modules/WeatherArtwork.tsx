import { useId, type JSX } from "react";
import { Moon } from "lucide-react";

const cloudShape = "M29 88C17 88 11 81 11 71C11 61 18 54 28 53C31 38 42 30 56 33C65 35 72 41 74 51C77 49 81 48 86 48C98 48 106 57 105 68C114 71 118 77 114 83C112 87 108 88 101 88Z";

/** Local vector artwork; all color and motion remain under the active theme. */
export function WeatherArtwork({ label, isDay }: { readonly label: string; readonly isDay?: boolean | null }): JSX.Element {
  const id = useId();
  const condition = label.toLowerCase();
  const known = ["clear", "partly cloudy", "cloudy", "fog", "rain", "snow", "storm"].includes(condition);
  const celestial = condition === "clear" || condition === "partly cloudy";
  const sun = celestial && isDay !== false;
  return <svg className="today-weather-artwork" viewBox="0 0 128 128" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <defs>
      <radialGradient id={`${id}-sun`} cx="32%" cy="25%" r="80%">
        <stop stopColor="var(--weather-sun-highlight, #fff5cf)" />
        <stop offset="0.48" stopColor="currentColor" stopOpacity="0.85" />
        <stop offset="1" stopColor="currentColor" stopOpacity="0.55" />
      </radialGradient>
      <linearGradient id={`${id}-cloud`} x1="0" y1="0" x2="0.3" y2="1">
        <stop stopColor="var(--weather-cloud-highlight, #fff)" stopOpacity="0.96" />
        <stop offset="1" stopColor="currentColor" stopOpacity="0.42" />
      </linearGradient>
    </defs>
    {sun && <g transform={condition === "clear" ? undefined : "translate(35 -3) scale(.78)"}>
      <circle cx="64" cy="64" r="43" fill="currentColor" opacity="0.06" stroke="none" />
      <g data-weather-part="sun">
        <path d="M64 16V24M64 104V112M16 64H24M104 64H112M30 30L36 36M92 92L98 98M30 98L36 92M92 36L98 30" strokeWidth="3" opacity="0.75" />
        <circle cx="64" cy="64" r="29" fill={`url(#${id}-sun)`} strokeOpacity="0.55" />
        <path d="M45 51A24 24 0 0 1 61 41" stroke="white" strokeOpacity="0.7" strokeWidth="3" />
      </g>
    </g>}
    {celestial && isDay === false && <g transform={condition === "clear" ? undefined : "translate(35 -3) scale(.78)"}>
      <g data-weather-part="moon">
        <Moon x="28" y="28" width="72" height="72" style={{ width: 72, height: 72, color: "inherit", filter: "none" }} fill="currentColor" strokeWidth="1" aria-hidden="true" focusable="false" />
      </g>
    </g>}
    {known && condition !== "clear" && <>
      {condition === "cloudy" && <path d={cloudShape} transform="translate(31 5) scale(.7)" fill={`url(#${id}-cloud)`} opacity="0.4" />}
      <g data-weather-part="cloud">
        <path d={cloudShape} fill={`url(#${id}-cloud)`} strokeOpacity="0.5" />
        <path d="M31 54C34 43 43 38 53 39" stroke="white" strokeOpacity="0.55" strokeWidth="3" />
      </g>
    </>}
    {condition === "rain" && <g data-weather-part="rain" strokeWidth="4">
      <path d="M35 99L31 107M63 96L59 104M91 99L87 107" />
      <path d="M49 111L46 117M77 110L74 116" opacity="0.45" />
    </g>}
    {condition === "snow" && <g data-weather-part="snow" strokeWidth="2.5">
      <path d="M34 96V110M28 99L40 107M28 107L40 99M90 96V110M84 99L96 107M84 107L96 99M62 105V119M56 108L68 116M56 116L68 108" />
    </g>}
    {condition === "storm" && <path data-weather-part="bolt" d="M65 77L48 102H62L56 121L82 92H68L75 77Z" fill={`url(#${id}-sun)`} strokeWidth="2.5" />}
    {condition === "fog" && <g data-weather-part="fog" strokeWidth="4">
      <path d="M19 98H74M85 98H105M30 110H48M59 110H95" opacity="0.65" />
    </g>}
    {!known && <g data-weather-part="unknown">
      <circle cx="64" cy="64" r="37" strokeDasharray="3 7" opacity="0.5" />
      <path d="M52 54C52 38 79 38 79 54C79 65 64 62 64 73M64 85V86" strokeWidth="4" />
    </g>}
  </svg>;
}
