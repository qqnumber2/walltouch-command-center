import { useEffect, useState } from "react";
import type { RoutineRequest, RoutineState } from "../../../shared/alexaRoutines";
import { Pressable } from "../../shared/interaction/Pressable";

export function AlexaSetup({ run }: { run: (request: RoutineRequest) => Promise<RoutineState> }) {
  const [configured, setConfigured] = useState(false);
  const [token, setToken] = useState("");
  const [mappings, setMappings] = useState("");
  const [message, setMessage] = useState("");
  const [pending, setPending] = useState(true);
  const display = (state: RoutineState) => {
    setConfigured(state.configured);
    setMappings(state.routines.map(row => row.name + " = " + row.device).join("\n"));
    setMessage(state.message);
  };
  useEffect(() => {
    let active = true;
    void run({ action: "get" }).then(result => { if (active) display(result); })
      .catch(() => { if (active) setMessage("Alexa settings could not be read."); })
      .finally(() => { if (active) setPending(false); });
    return () => { active = false; };
  }, [run]);
  const save = async (forget: boolean) => {
    setPending(true);
    try {
      const routines = (forget ? "" : mappings).split(/\r?\n/).map(line => line.trim()).filter(Boolean).map(line => {
        const parts = line.split("=").map(part => part.trim());
        if (parts.length !== 2 || !parts[0] || !parts[1]) throw new Error("Use one spoken name = trigger ID per line.");
        return { name: parts[0], device: parts[1] };
      });
      const request: RoutineRequest = forget ? { action: "forget" } : { action: "save", routines, ...(token.trim() ? { token: token.trim() } : {}) };
      display(await run(request)); setToken("");
    } catch { setMessage("Could not update Alexa. Check the token and use one unique spoken name = trigger ID per line."); }
    finally { setPending(false); }
  };
  return <details><summary>Alexa routines{configured ? " · connected" : ""}</summary>
    <p>Enable the Voice Monkey Alexa skill, create a Routine Trigger, and select it under When in your Alexa routine. Add its trigger ID here, then say “Hey Jarvis, run my movie time routine.”</p>
    <label>Voice Monkey token<input type="password" autoComplete="off" value={token} placeholder={configured ? "Saved token" : "Paste API token"} onChange={e => setToken(e.target.value)} /></label>
    <label>Spoken names and trigger IDs<textarea rows={3} value={mappings} placeholder="movie time = your-trigger-id" onChange={e => setMappings(e.target.value)} /></label>
    <div className="voice-main-actions"><Pressable disabled={pending || !mappings.trim()} onClick={() => void save(false)}>Save routines</Pressable><Pressable disabled={pending} onClick={() => void save(true)}>Disconnect Alexa</Pressable></div>
    {message && <p role="status">{message}</p>}
  </details>;
}
