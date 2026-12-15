import { useEffect, useLayoutEffect, useRef, useState, type JSX } from "react";
import { Mic, MicOff, X } from "lucide-react";
import { initialVoiceState, voiceCommandExamples, type VoiceState } from "../../../shared/voice";
import type { ShellApi, WallTouchSnapshot } from "../../../shared/contracts";
import type { ModuleId } from "../../../shared/navigation";
import type { HueCommand } from "../../../shared/hue";
import type { SpotifyCommand } from "../../../shared/spotify";
import { Pressable } from "../../shared/interaction/Pressable";
import { startBlackout } from "../app/screenControls";
import { executeVoiceCommand, parseVoiceCommand } from "./voiceCommands";
import { initialJarvisChatState, isExternalVoice, spokenJarvisAnswer, type JarvisChatState } from "../../../shared/jarvisChat";
import { AlexaSetup } from "./AlexaSetup";
import "./voice.css";

export const openVoiceAssistant = (): void => { window.dispatchEvent(new Event("walltouch:open-voice")); };
const preference = (name: string, fallback: boolean): boolean => {
  try { const value = localStorage.getItem(`walltouch.voice.${name}`); return value === null ? fallback : value === "true"; } catch { return fallback; }
};
const remember = (name: string, value: boolean): void => {
  try { localStorage.setItem(`walltouch.voice.${name}`, String(value)); } catch { /* Listening still works when storage is unavailable. */ }
};
const microphoneSuspended = (): boolean => document.hidden || document.documentElement.dataset.walltouchBlackout === "true";
type FollowUp = "chat" | "local" | { routine: string };
interface Props { snapshot: WallTouchSnapshot; onNavigate: (route: ModuleId) => void | Promise<void>; onHue: (command: HueCommand) => Promise<void>; onSpotify: (command: SpotifyCommand) => Promise<void>; onRefreshWeather: () => Promise<void>; api?: ShellApi }
export function VoiceAssistant(props: Props): JSX.Element | null {
  const api = props.api ?? window.wallTouch;
  const latest = useRef(props); useLayoutEffect(() => { latest.current = props; });
  const [open, setOpen] = useState(false);
  const [state, setState] = useState<VoiceState>(initialVoiceState);
  const [text, setText] = useState("");
  const [reply, setReply] = useState("");
  const [busy, setBusy] = useState(false);
  const [wakeEnabled, setWakeEnabled] = useState(() => preference("handsFree", false));
  const [spoken, setSpoken] = useState(() => preference("spoken", true));
  const [followUps, setFollowUps] = useState(() => preference("followUps", true));
  const followUpsRef = useRef(followUps); useLayoutEffect(() => { followUpsRef.current = followUps; });
  const [needsResume, setNeedsResume] = useState(false);
  const [suspended, setSuspended] = useState(microphoneSuspended);
  const optedIn = useRef(wakeEnabled);
  const [testingWake, setTestingWake] = useState(false);
  const [wakeReport, setWakeReport] = useState("");
  const [review, setReview] = useState(false);
  const generation = useRef(0);
  const wake = useRef(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const [chat, setChat] = useState<JarvisChatState>(initialJarvisChatState);
  const chatRef = useRef(chat); useLayoutEffect(() => { chatRef.current = chat; });
  const handoff = useRef(false);
  const resumeWake = useRef(false);
  const listenRef = useRef<(handsFree?: boolean) => Promise<void>>(async () => {});
  const busyRef = useRef(false);
  const [localAnswers, setLocalAnswers] = useState(() => preference("localAnswers", false));
  const localAnswersRef = useRef(localAnswers); useLayoutEffect(() => { localAnswersRef.current = localAnswers; });
  type VoiceChoice = "british" | "george" | "heart" | "alan" | "ryan";
  const [voiceChoice, setVoiceChoice] = useState<VoiceChoice>(() => {
    try {
      const saved = localStorage.getItem("walltouch.voice.speaker");
      if (saved === "george" || saved === "heart" || saved === "alan" || saved === "ryan") return saved;
    } catch { /* Use the default speaker. */ }
    return "british";
  });
  const speakerRef = useRef(voiceChoice); useLayoutEffect(() => { speakerRef.current = voiceChoice; });
  const spokenRef = useRef(spoken); useLayoutEffect(() => { spokenRef.current = spoken; });
  const stop = (mute = true): void => {
    setTestingWake(false);
    resumeWake.current = false; handoff.current = false;
    const token = ++generation.current; wake.current = false; setBusy(false); busyRef.current = false;
    if (mute) { optedIn.current = false; remember("handsFree", false); setWakeEnabled(false); setNeedsResume(false); }
    else { setNeedsResume(optedIn.current); setReply("Listening paused. Resume when you're ready."); }
    void api?.jarvisChat?.({ action: "cancel" }).then(setChat).catch(() => setReply("Close the ChatGPT Voice window to release its microphone."));
    void api?.voice?.({ action: "stop" }).then(value => { if (token === generation.current) setState(value); }).catch(() => { if (token === generation.current) setReply("Could not contact the microphone service. Close WallTouch to stop it."); });
  };
  const stopRef = useRef(stop); useLayoutEffect(() => { stopRef.current = stop; });
  useEffect(() => {
    const sessionGeneration = generation;
    const show = () => setOpen(true);
    const suspend = () => {
      setSuspended(microphoneSuspended());
      if (document.documentElement.dataset.walltouchBlackout === "true" || (document.hidden && !handoff.current && !isExternalVoice(chatRef.current))) stopRef.current(false);
    };
    // Deferring startup lets StrictMode discard its first effect without opening the microphone.
    const startupGeneration = generation.current;
    const startup = window.setTimeout(() => {
      if (optedIn.current && generation.current === startupGeneration) {
        if (microphoneSuspended()) setNeedsResume(true);
        else void listenRef.current(true);
      }
    }, 0);
    window.addEventListener("walltouch:open-voice", show);
    window.addEventListener("walltouch:blackout", suspend);
    document.addEventListener("visibilitychange", suspend);
    const unsubscribe = api?.onVoiceState?.(value => {
      setState(value);
      // Main-process cancellation also covers Windows sleep/lock.
      if (value.phase === "idle" && value.error === "Microphone stopped by Windows.") stopRef.current(false);
    });
    const unsubscribeChat = api?.onJarvisChatState?.(value => {
      const previous = chatRef.current; chatRef.current = value; setChat(value);
      if (isExternalVoice(previous) && value.phase === "idle") {
        handoff.current = false; busyRef.current = false; setBusy(false);
        if (resumeWake.current) { resumeWake.current = false; void listenRef.current(true); }
      }
    });
    return () => { window.clearTimeout(startup); sessionGeneration.current++; resumeWake.current = false; wake.current = false; busyRef.current = false; void api?.voice?.({ action: "stop" }).catch(() => undefined); void api?.jarvisChat?.({ action: "cancel" }).catch(() => undefined); unsubscribe?.(); unsubscribeChat?.(); window.removeEventListener("walltouch:open-voice", show); window.removeEventListener("walltouch:blackout", suspend); document.removeEventListener("visibilitychange", suspend); };
  }, [api]);
  useEffect(() => {
    if (!open) return;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const element = dialog.current;
    element?.showModal?.();
    if (element && !element.open) element.open = true;
    return () => { element?.close?.(); if (previous?.isConnected) previous.focus({ preventScroll: true }); };
  }, [open]);
  const say = async (answer: string, token: number): Promise<void> => {
    if (token !== generation.current) return;
    setReply(answer);
    if (spokenRef.current && api?.voice) {
      setState(value => ({ ...value, phase: "speaking" }));
      const result = await api.voice({ action: "speak", text: spokenJarvisAnswer(answer), ...(speakerRef.current === "british" ? {} : { voice: speakerRef.current }) });
      if (token !== generation.current) return;
      setState(result);
      if (result.error) setReply(`${answer} (Spoken reply unavailable.)`);
    }
  };
  const askChat = async (question: string, token: number, action: "ask" | "google" | "local" = localAnswersRef.current ? "local" : "ask", followUp = false): Promise<string | undefined> => {
    if (!api?.jarvisChat) throw new Error("ChatGPT browser integration is unavailable in this version.");
    handoff.current = action !== "local"; setReply(action === "google" ? "Searching Google." : action === "local" ? "Thinking on this PC." : "Asking ChatGPT.");
    try {
      const result = await api.jarvisChat({ action, text: question.trim(), ...(followUp && action !== "google" ? { followUp: true as const } : {}) });
      if (token !== generation.current) return;
      setChat(result);
      if (result.phase !== "answer") throw new Error(result.message || "No completed answer was returned. Check the ChatGPT window before retrying.");
      if (action === "local" && result.suggestedRoutine) {
        const name = result.suggestedRoutine;
        const prompt = wake.current && followUpsRef.current ? "Say yes to run it, or no to cancel." : 'To start it, say "Run my ' + name + ' routine."';
        await say(result.answer + " " + prompt, token);
        return name;
      }
      await say(result.answer, token);
    } finally { if (token === generation.current) handoff.current = false; }
  };
  const conversation = async (token: number, question?: string): Promise<void> => {
    if (!api?.jarvisChat) throw new Error("ChatGPT browser integration is unavailable.");
    resumeWake.current = wake.current; wake.current = false; setWakeEnabled(false); handoff.current = true;
    const result = await api.jarvisChat({ action: "conversation", ...(question ? { text: question } : {}) });
    if (token !== generation.current) return;
    setChat(result); setReply(result.message);
    if (!isExternalVoice(result)) { handoff.current = false; resumeWake.current = false; throw new Error(result.message); }
  };
  const perform = async (command: string, token: number, chatFollowUp = false): Promise<FollowUp | undefined> => {
    const current = latest.current;
    const intent = parseVoiceCommand(command, current.snapshot);
    if (intent.kind === "unknown") {
      const routine = await askChat(command, token, undefined, chatFollowUp);
      return routine ? { routine } : "chat";
    }
    if (intent.kind === "google") { await askChat(intent.query, token, "google"); return "local"; }
    if (intent.kind === "alexa") {
      if (!api?.alexaRoutines) throw new Error("Alexa routines are unavailable in this build.");
      const result = await api.alexaRoutines({ action: "run", name: intent.query });
      await say(result.message, token); return "local";
    }
    if (intent.kind === "conversation") { await conversation(token); return; }
    const answer = await executeVoiceCommand(command, { snapshot: current.snapshot, navigate: async route => { await current.onNavigate(route); setOpen(false); }, hue: current.onHue, spotify: current.onSpotify, refreshWeather: current.onRefreshWeather, blackout: () => { setOpen(false); startBlackout(); }, stop: () => stopRef.current() });
    if (token === generation.current) await say(answer, token);
    return intent.kind === "navigate" || intent.kind === "blackout" || intent.kind === "stop" ? undefined : "local";
  };
  const listen = async (handsFree = false, testOnly = false): Promise<void> => {
    if (!api?.voice || busyRef.current || isExternalVoice(chatRef.current) || microphoneSuspended()) return;
    const token = ++generation.current;
    wake.current = handsFree; setWakeEnabled(optedIn.current); busyRef.current = true; setBusy(true); setReview(false); setNeedsResume(false);
    setReply(handsFree ? "Say Hey Jarvis, then your command." : "Listening for your command…");
    let followUp: FollowUp | undefined;
    let retryHeard = false;
    let recoveringStream = false;
    let lightingTarget: string | undefined;
    try {
      do {
        setState(value => ({ ...value, phase: "starting", error: "" }));
        const awaitingWake: boolean = handsFree && !followUp && !retryHeard;
        const result = await api.voice(awaitingWake ? { action: "wake", ...(spokenRef.current ? {} : { chime: false }) } : { action: "listen" });
        if (token !== generation.current) return;
        setState(result);
        if (result.error) {
          if (handsFree && !recoveringStream && result.error.includes("Microphone audio was interrupted")) {
            recoveringStream = true;
            retryHeard = true;
            followUp = undefined;
            lightingTarget = undefined;
            await say("The audio dropped out. Please say the command again.", token);
            continue;
          }
          throw new Error(result.error);
        }
        recoveringStream = false;
        setText(result.transcript);
        const wasRetry: boolean = retryHeard;
        retryHeard = false;
        if (testOnly) {
          const level = result.signalQuality === "silent" ? "Very little sound reached the microphone. Check the EMEET mute button and Windows input volume."
            : result.signalQuality === "quiet" ? "Your voice was quiet. Move the EMEET closer or raise its Windows input volume."
            : result.signalQuality === "clipping" ? "Audio clipped. Lower the Windows input volume or move back slightly."
            : result.signalQuality === "good" ? "The input level looks good." : "";
          setReply(["Microphone test complete.", result.inputName, result.recognizer, level,
            result.transcript ? 'Heard “' + result.transcript + '” (' + Math.round(result.confidence * 100) + '% confidence).' : "No words recognized.", "No command was run."].filter(Boolean).join(" "));
        }
        else if (!result.transcript) {
          followUp = undefined;
          retryHeard = awaitingWake;
          if (handsFree) setReply(awaitingWake ? "I heard Hey Jarvis. Listening for your command." : "Ready when you are.");
          else await say("I didn't catch that. Please try again.", token);
        }
        else if (result.confidence < 0.75) {
          followUp = undefined;
          if (handsFree) {
            retryHeard = !wasRetry;
            await say(retryHeard ? "I didn't quite catch that. Could you say the command again?" : "I still didn't catch that. Say Hey Jarvis when you're ready.", token);
          }
          else { setReview(true); setReply("Please review what I heard, then tap Run heard command."); }
        }
        else if (typeof followUp === "object" && /^(?:yes(?: please)?|do it|go ahead|no(?: thanks)?|cancel)[.!?]*$/i.test(result.transcript.trim())) {
          const confirmed = /^(?:yes|do it|go ahead)/i.test(result.transcript.trim());
          const name = followUp.routine;
          followUp = undefined;
          if (confirmed) await perform("Run my " + name + " routine", token);
          else await say("Okay.", token);
        }
        else if (followUp && /^(?:thanks(?: jarvis)?|thank you(?: jarvis)?|that['’]?s all|never mind|nevermind)[.!?]*$/i.test(result.transcript.trim())) {
          followUp = undefined; setReply("Ready for Hey Jarvis.");
        } else {
          try {
            const request = followUp && lightingTarget
              ? result.transcript.replace(/\bmake (?:it|them)(?= (?:(?:a bit|a little|slightly) )?(?:brighter|darker|dimmer)[.!?]*$)/i, () => "make " + lightingTarget).replace(/^(\s*(?:(?:can|could|would) you )?(?:please )?(?:dim|brighten|set|turn(?: on| off)?) )(?:them|it)\b/i, (_, prefix: string) => prefix + lightingTarget)
              : result.transcript;
            const snapshot = latest.current.snapshot;
            const intent = parseVoiceCommand(request, snapshot);
            const next = await perform(request, token, followUp === "chat");
            lightingTarget = undefined;
            if (intent.kind === "hue") {
              const cmd = intent.command;
              if (cmd.kind === "set-light") lightingTarget = snapshot.smartHome.lights.find(light => light.id === cmd.lightId)?.name;
              if (cmd.kind === "set-group") lightingTarget = [...snapshot.smartHome.rooms, ...snapshot.smartHome.zones].find(group => group.id === cmd.groupId)?.name;
            }
            followUp = handsFree && followUpsRef.current ? next : undefined;
          } catch (error) {
            if (!handsFree || token !== generation.current) throw error;
            followUp = undefined;
            await say(error instanceof Error ? error.message : "I couldn't complete that request.", token);
          }
        }
      } while (handsFree && wake.current && token === generation.current);
    } catch (error) { if (token === generation.current) { setReply(error instanceof Error ? error.message : "Voice is unavailable. Check your microphone."); setNeedsResume(handsFree && optedIn.current); setState(value => ({ ...value, phase: "error" })); } }
    finally { if (token === generation.current) { wake.current = false; setBusy(false); busyRef.current = false; } }
  };
  useLayoutEffect(() => { listenRef.current = listen; });
  const submit = async (askAi: boolean): Promise<void> => {
    if (busyRef.current || !text.trim()) return;
    const token = ++generation.current; busyRef.current = true; setBusy(true); setReview(false);
    try {
      if (askAi) {
        await askChat(text, token, "ask");
      } else await perform(text, token);
    } catch (error) { if (token === generation.current) setReply(error instanceof Error ? error.message : "The command was not confirmed. Try again."); }
    finally { if (token === generation.current) { busyRef.current = false; setBusy(false); } }
  };
  const browserAction = async (action: "install-ollama" | "prepare-local" | "setup" | "check-login" | "conversation" | "return" | "show"): Promise<void> => {
    const pauseWake = (action === "setup" || action === "check-login") && wake.current && state.phase === "wake";
    if (!api?.jarvisChat || (busyRef.current && !pauseWake)) return;
    const token = ++generation.current; busyRef.current = true; setBusy(true); handoff.current = true;
    try {
      if (pauseWake) {
        wake.current = false; setNeedsResume(optedIn.current);
        await api.voice?.({ action: "stop" });
        if (token !== generation.current) return;
      }
      if (action === "conversation") await conversation(token, text.trim() && parseVoiceCommand(text, latest.current.snapshot).kind === "unknown" ? text.trim() : undefined);
      else { const result = await api.jarvisChat({ action }); if (token === generation.current) { setChat(result); setReply(result.message); if (action === "prepare-local" && result.phase === "idle") { setLocalAnswers(true); remember("localAnswers", true); } } }
    } catch (error) { if (token === generation.current) setReply(error instanceof Error ? error.message : "ChatGPT could not open."); }
    finally { if (token === generation.current) { busyRef.current = false; setBusy(false); if (action !== "conversation") handoff.current = false; } }
  };
  const testWake = async (): Promise<void> => {
    if (!api?.voice || testingWake || microphoneSuspended() || isExternalVoice(chatRef.current)) return;
    const resume = wake.current && state.phase === "wake";
    if (busyRef.current && !resume) return;
    const token = ++generation.current;
    wake.current = false; busyRef.current = true; setBusy(true); setTestingWake(true); setWakeReport("Preparing the microphone.");
    try {
      if (resume) await api.voice({ action: "stop" });
      if (token !== generation.current) return;
      setWakeReport('Say “Hey Jarvis” once from your usual spot when the microphone is ready.');
      const result = await api.voice({ action: "test-wake", ...(spokenRef.current ? {} : { chime: false }) });
      if (token !== generation.current) return;
      setState(result);
      const device = result.inputName || "The microphone";
      const message = result.wakeMatched ? device + ' recognized “Hey Jarvis”.'
        : result.signalQuality === "silent" ? device + " picked up almost no sound. Check the physical mute button and Windows input level."
        : result.signalQuality === "quiet" ? device + " heard a faint signal. Move closer or raise the Windows input level, then try again."
        : result.signalQuality === "clipping" ? device + " detected clipping. Lower the Windows input level and try again."
        : device + ' heard sound but did not confirm “Hey Jarvis”. Try once more at your normal speaking volume.';
      setWakeReport(result.error || message);
    } catch (error) {
      if (token === generation.current) setWakeReport(error instanceof Error ? error.message : "The wake-word test could not start.");
    } finally {
      if (token === generation.current) {
        busyRef.current = false; setBusy(false); setTestingWake(false);
        if (resume && optedIn.current && !microphoneSuspended()) void listenRef.current(true);
      }
    }
  };
  const checkMicrophone = async (): Promise<void> => {
    if (!api?.voice || busyRef.current) return;
    busyRef.current = true; setBusy(true);
    try {
      const result = await api.voice({ action: "detect" }); setState(result);
      setReply(result.error || (result.inputReady ? `${result.inputName || "Default microphone"} is ready. Use Test microphone to check what JARVIS hears.` : "Check your microphone in Windows Sound settings."));
    } catch { setReply("Microphone readiness could not be checked."); }
    finally { busyRef.current = false; setBusy(false); }
  };
  const installRuntime = async (): Promise<void> => {
    if (!api?.voice || busyRef.current) return;
    const token = ++generation.current; busyRef.current = true; setBusy(true);
    setReply("Downloading and verifying the local voice models. This can take several minutes.");
    try {
      const result = await api.voice({ action: "install" });
      if (token === generation.current) { setState(result); setReply(result.error || "Enhanced voice setup is complete. Try Preview voice, then Test microphone."); }
    } catch { if (token === generation.current) setReply("Voice setup could not finish. Check the internet connection and retry."); }
    finally { if (token === generation.current) { busyRef.current = false; setBusy(false); } }
  };
  const previewVoice = async (): Promise<void> => {
    if (!api?.voice || busyRef.current) return;
    const token = ++generation.current; busyRef.current = true; setBusy(true);
    setState(value => ({ ...value, phase: "speaking" }));
    try {
      const result = await api.voice({ action: "speak", text: "I'm Jarvis. Ready when you are. What can I help you with?", ...(speakerRef.current === "british" ? {} : { voice: speakerRef.current }) });
      if (token === generation.current) { setState(result); setReply(result.error || "Voice preview complete."); }
    } catch { if (token === generation.current) setReply("Voice preview unavailable. Check your speakers and voice installation."); }
    finally { if (token === generation.current) { busyRef.current = false; setBusy(false); } }
  };
  const enableWake = (): void => {
    optedIn.current = true; remember("handsFree", true); setWakeEnabled(true);
    void listen(true);
  };
  const listening = state.phase === "wake" || state.phase === "listening" || state.phase === "starting";
  const phaseLabel = testingWake && state.phase === "wake" ? "Wake test ready · say Hey Jarvis now" : needsResume ? "Listening paused — resume when ready" : state.phase === "error" ? "Voice needs attention" : state.phase === "transcribing" ? "Understanding your words…" : state.phase === "wake" ? "Ready for Hey Jarvis" : state.phase === "listening" ? "Listening — speak now" : state.phase === "speaking" ? "Speaking" : state.phase === "starting" ? "Preparing microphone…" : "Microphone off";
  const close = (): void => { if (!optedIn.current) stop(); setOpen(false); };
  return <>
    {!open && (wakeEnabled || listening) && <div className="voice-status"><Pressable onClick={() => setOpen(true)}><Mic />{phaseLabel}</Pressable><Pressable aria-label="Stop listening" onClick={() => stop()}><MicOff /></Pressable></div>}
    {open && <dialog ref={dialog} className="voice-dialog" aria-label="JARVIS voice assistant" onCancel={event => { event.preventDefault(); close(); }}>
      <header><div><small>WALLTOUCH / VOICE INTERFACE</small><h2>J.A.R.V.I.S.</h2></div><Pressable aria-label="Close voice assistant" onClick={close}><X /></Pressable></header>
      <p className="voice-phase" role="status" data-listening={listening}>{phaseLabel}</p>
      {listening && <div className="voice-input-level"><span>Microphone activity</span><meter aria-label="Microphone input level" min={0} max={1} value={state.inputLevel ?? 0} /></div>}
      <div className="voice-main-actions"><Pressable className="voice-talk" disabled={busy || suspended || !api?.voice || isExternalVoice(chat)} onClick={() => void listen()}><Mic /> Tap to talk</Pressable><Pressable disabled={!busy && !listening && !wakeEnabled && !isExternalVoice(chat)} onClick={() => stop()}><MicOff /> Stop</Pressable>{needsResume && <Pressable disabled={busy || suspended || !api?.voice || isExternalVoice(chat)} onClick={() => void listen(true)}>Resume listening</Pressable>}</div>
      <label className="voice-toggle"><input type="checkbox" checked={wakeEnabled} disabled={busy && !wakeEnabled || suspended && !wakeEnabled || !api?.voice || isExternalVoice(chat)} onChange={event => event.target.checked ? enableWake() : stop()} /> Listen for “Hey Jarvis”</label>
      <div className="voice-main-actions"><Pressable disabled={testingWake || suspended || !api?.voice || isExternalVoice(chat) || (busy && state.phase !== "wake")} onClick={() => void testWake()}>Test Hey Jarvis</Pressable></div>
      {wakeReport && <p role="status" className="voice-privacy">{wakeReport}</p>}
      <p className="voice-privacy">A short chime confirms that JARVIS heard the wake word when spoken replies are on. Remembered on this PC. When enabled, JARVIS listens at startup and between pages. Stop keeps the microphone muted until you enable it again. Sleep, lock, and blackout pause listening until you resume.</p>
      <label className="voice-toggle"><input type="checkbox" checked={followUps} onChange={event => { setFollowUps(event.target.checked); remember("followUps", event.target.checked); }} /> Allow a follow-up after replying</label>
      <p className="voice-privacy">In hands-free mode, ask again within five seconds. Silence or “thanks” returns to Hey Jarvis.</p>
      <label className="voice-toggle"><input type="checkbox" checked={spoken} onChange={event => { setSpoken(event.target.checked); remember("spoken", event.target.checked); }} /> Speak replies aloud</label>
      <label>Speaking voice <select value={voiceChoice} disabled={busy} onChange={event => {
        const value = event.target.value as VoiceChoice;
        setVoiceChoice(value); setState(current => ({ ...current, voiceName: undefined }));
        try { localStorage.setItem("walltouch.voice.speaker", value); } catch { /* Selection lasts for this session. */ }
      }}><option value="british">JARVIS British · lighter male voice</option><option value="george">Kokoro George · calm British male</option><option value="heart">Kokoro Heart · American female</option><option value="alan">Piper Alan · classic British male</option><option value="ryan">Piper Ryan · previously installed</option></select></label>
      <div className="voice-main-actions"><Pressable disabled={busy || !api?.voice || isExternalVoice(chat)} onClick={() => void installRuntime()}>Install enhanced voice and recognition</Pressable></div>
      <p className="voice-privacy">One download adds Kokoro speech and Whisper small.en recognition. Both run on this PC. The included base.en recognizer works before setup.</p>
      <div className="voice-main-actions"><Pressable disabled={busy || !api?.voice || isExternalVoice(chat)} onClick={() => void previewVoice()}>Preview voice</Pressable><span className="voice-privacy">{state.voiceName || "Preview to hear the active voice."}</span></div>
      <label className="voice-toggle"><input type="checkbox" checked={localAnswers} disabled={busy} onChange={event => { setLocalAnswers(event.target.checked); remember("localAnswers", event.target.checked); }} /> Answer general questions on this PC with Ollama</label>
      <p className="voice-privacy">{localAnswers ? "JARVIS uses the local Qwen model for conversation. Say Google followed by a question for current information." : "General questions go to your signed-in ChatGPT account as text. Speech recognition and replies run on this PC."} ChatGPT Voice opens a separate online microphone session.</p>
      <details><summary>Local conversation setup</summary><p>Install and start Ollama for Windows, then download Qwen (about 1 GB). Completing the download selects local answers. JARVIS can also suggest a saved Alexa routine and ask before running it.</p><Pressable disabled={busy || !api?.jarvisChat || isExternalVoice(chat)} onClick={() => void browserAction("install-ollama")}>Get Ollama for Windows</Pressable><Pressable disabled={busy || !api?.jarvisChat || isExternalVoice(chat)} onClick={() => void browserAction("prepare-local")}>Download local conversation model</Pressable></details>
      <div className="voice-main-actions"><Pressable disabled={(busy && state.phase !== "wake") || isExternalVoice(chat)} onClick={() => void browserAction("setup")}>Connect ChatGPT</Pressable><Pressable disabled={(busy && state.phase !== "wake") || isExternalVoice(chat)} onClick={() => void browserAction("check-login")}>Check ChatGPT connection</Pressable><Pressable disabled={busy || isExternalVoice(chat)} onClick={() => void browserAction("conversation")}>Start a conversation</Pressable>{isExternalVoice(chat) && <Pressable onClick={() => void browserAction("return")}>End conversation / Return</Pressable>}{(chat.chatUrl || !localAnswers && chat.phase === "error") && <Pressable disabled={busy} onClick={() => void browserAction("show")}>Open result</Pressable>}</div>
      {chat.message && <p className="voice-privacy" role="status">{chat.message}</p>}
      <form onSubmit={event => { event.preventDefault(); void submit(false); }}><label>Heard / type a command or question<input aria-label="Voice command" maxLength={2000} value={text} disabled={busy || isExternalVoice(chat)} onChange={event => setText(event.target.value)} placeholder="Try: What’s the weather?" /></label><div className="voice-main-actions"><Pressable type="submit" disabled={busy || !text.trim() || isExternalVoice(chat)}>{review ? "Run heard command" : "Run command"}</Pressable><Pressable type="button" disabled={busy || !text.trim() || isExternalVoice(chat)} onClick={() => void submit(true)}>Ask ChatGPT</Pressable></div></form>
      <p className="voice-reply" role="status">{reply || "Ready when you are."}</p>
      <div className="voice-main-actions"><Pressable disabled={busy || isExternalVoice(chat)} onClick={() => void checkMicrophone()}>Check microphone</Pressable>{state.inputName && <span className="voice-privacy">Input: {state.inputName}{state.recognizer ? " · " + state.recognizer : ""}{state.outputName ? ` · Output: ${state.outputName}` : ""}</span>}</div>
      {api?.alexaRoutines && <AlexaSetup run={api.alexaRoutines} />}
      <small>Say “Google” followed by a search to hear a result. An immediate follow-up remembers the question you just asked.</small>
      <details><summary>Commands & microphone setup</summary><p>Uses the connected EMEET speakerphone when available, then the Windows default device. Recognition is in English. Say Hey Jarvis followed by your request. You can speak in one sentence.</p><div className="voice-main-actions"><Pressable disabled={busy || !api?.voice || isExternalVoice(chat)} onClick={() => void listen(false, true)}>Test microphone</Pressable><Pressable disabled={busy || !api?.voice} onClick={() => { void api?.voice?.({ action: "settings" }).catch(() => setReply("Windows Sound settings could not open.")); }}>Choose microphone in Windows</Pressable></div><ul>{voiceCommandExamples.map(example => <li key={example}>{example}</li>)}<li>Turn [room name] on / off</li><li>Set [room name] brightness to 50 percent</li><li>Make it a little darker in [room name]</li><li>Activate scene [unique scene name]</li><li>Set music volume to 40 percent</li></ul></details>
    </dialog>}
  </>;
}
