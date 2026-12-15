import { useState } from "react";

export function DisplayIdleSettings({ value, onUpdate }: { value: number; onUpdate: (patch: { displayOffMinutes: number }) => Promise<void> }) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const minutes = [...new Set([0, 10, 15, 30, 45, 60, 90, 120, value])].sort((a, b) => a - b);
  const save = async (displayOffMinutes: number): Promise<void> => {
    setPending(true);
    setError(null);
    try {
      await onUpdate({ displayOffMinutes });
    } catch {
      setError("Display setting could not be saved. Try again.");
    } finally {
      setPending(false);
    }
  };
  return <div className="settings-control">
    <label>Turn off display after inactivity
      <select value={value} disabled={pending} style={{ minHeight: 72 }} onChange={event => void save(Number(event.target.value))}>
        {minutes.map(minutes => <option key={minutes} value={minutes}>{minutes === 0 ? "Never" : `${minutes} minutes`}</option>)}
      </select>
    </label>
    <p>Never keeps WallTouch from automatically turning off the display. Windows power settings and manual screen-off controls are unchanged.</p>
    {pending && <p role="status">Saving display setting…</p>}
    {error && <p role="alert">{error}</p>}
  </div>;
}
