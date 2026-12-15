import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { StrictMode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SpotifyRuntimeSnapshot } from "../../../shared/spotify";
import type { DeckId, MixerSnapshot } from "./audioEngine";
import { DJStudio } from "./DJStudio";

const observed = vi.hoisted(() => ({ play: vi.fn(), pause: vi.fn(), dispose: vi.fn(), setRate: vi.fn(), setLoop: vi.fn(), resume: null as null | (() => Promise<void>), snapshots: [] as MixerSnapshot[] }));
vi.mock("./SpotifyDjPanel", () => ({ SpotifyDjPanel: () => <section>Spotify planner</section> }));
vi.mock("./audioEngine", async importOriginal => {
  const actual = await importOriginal<typeof import("./audioEngine")>();
  return { ...actual, DjAudioEngine: class {
    state = new actual.DjAudioEngine().getSnapshot();
    versions = { A: 0, B: 0 };
    constructor() { observed.snapshots.push(this.state); }
    getSnapshot() { return structuredClone(this.state); }
    async loadPractice(id: DeckId) { Object.assign(this.state[id], { title: "Practice " + id, duration: 32, bpm: id === "A" ? 120 : 126, peaks: [.2, .8, .4] }); }
    async play(id: DeckId) { observed.play(id); const version = ++this.versions[id]; await observed.resume?.(); if (version === this.versions[id]) this.state[id].playing = true; }
    pause(id: DeckId) { this.versions[id]++; observed.pause(id); this.state[id].playing = false; }
    stopAll() { this.pause("A"); this.pause("B"); }
    dispose() { observed.dispose(); this.stopAll(); }
    setCrossfader(value: number) { this.state.crossfader = value; }
    setMaster(value: number) { this.state.master = value; }
    setVolume(id: DeckId, value: number) { this.state[id].volume = value; }
    setRate(id: DeckId, value: number) { observed.setRate(id, value); this.state[id].rate = value; }
    setLoop(id: DeckId, beats: number | null) { observed.setLoop(id, beats); this.state[id].loop = beats ? { start: 0, end: beats / 2, beats } : null; }
    seek(id: DeckId, position: number) { this.state[id].position = position; }
    setCue(id: DeckId, index: number) { this.state[id].cues[index] = this.state[id].position; }
    jumpCue(id: DeckId, index: number) { this.state[id].position = this.state[id].cues[index] ?? 0; }
  } };
});
const remote = (playing: boolean): SpotifyRuntimeSnapshot => ({
  connection: { state: "connected", account: { id: "test", displayName: "Test" }, clientIdConfigured: true, authorizationExpiresAt: null, message: null, updatedAt: null },
  media: { currentItem: null, playbackState: playing ? "playing" : "paused", progressSeconds: 0, volumePercent: 50, queuePreview: [], selectedDevice: null, savedContent: [], devices: [], shuffle: false, repeat: "off", restrictions: [], confirmedAt: new Date().toISOString(), stale: false },
  devices: [], playlists: [], commands: [], search: null
});
const spotify = (onCommand: () => Promise<SpotifyRuntimeSnapshot>) => ({ runtime: remote(true), onCommand, onOpenSettings: vi.fn(), onSearch: async () => remote(false), onLoadPlaylists: async () => remote(false) });
async function load(id: DeckId) {
  fireEvent.click(screen.getByRole("button", { name: "Load practice Deck " + id }));
  await screen.findByRole("heading", { name: "Practice " + id });
}
beforeEach(() => { localStorage.clear(); vi.clearAllMocks(); observed.resume = null; observed.snapshots.length = 0; });

describe("DJ Studio controls and lifecycle", () => {
  it("ignores the pending Spotify-pause snapshot and starts on the original Play gesture", async () => {
    let finish!: (value: SpotifyRuntimeSnapshot) => void;
    const props = spotify(() => new Promise(resolve => { finish = resolve; }));
    const view = render(<DJStudio onExit={vi.fn()} spotifyProps={props} />);
    await load("A");
    fireEvent.click(screen.getByRole("button", { name: "Play Deck A" }));
    view.rerender(<DJStudio onExit={vi.fn()} spotifyProps={{ ...props, runtime: remote(true) }} />);
    await act(async () => { finish(remote(false)); });
    await screen.findByRole("button", { name: "Pause Deck A" });
    expect(observed.play).toHaveBeenCalledOnce();
  });
  it("cancels an audio resume when Spotify starts before the deck is audible", async () => {
    let resume!: () => void;
    observed.resume = () => new Promise(resolve => { resume = resolve; });
    const props = { ...spotify(async () => remote(false)), runtime: remote(false) };
    const view = render(<DJStudio onExit={vi.fn()} spotifyProps={props} />);
    await load("A");
    fireEvent.click(screen.getByRole("button", { name: "Play Deck A" }));
    await waitFor(() => expect(observed.play).toHaveBeenCalledOnce());
    view.rerender(<DJStudio onExit={vi.fn()} spotifyProps={{ ...props, runtime: remote(true) }} />);
    await act(async () => { resume(); });
    expect(observed.snapshots.at(-1)?.A.playing).toBe(false);
  });
  it("an obsolete start cannot pause a newer play request", async () => {
    const resumes: (() => void)[] = [];
    observed.resume = () => new Promise(resolve => { resumes.push(resolve); });
    render(<DJStudio onExit={vi.fn()} />);
    await load("A");
    fireEvent.click(screen.getByRole("button", { name: "Play Deck A" }));
    fireEvent.click(screen.getByRole("button", { name: "Stop both" }));
    fireEvent.click(screen.getByRole("button", { name: "Play Deck A" }));
    await act(async () => { resumes[1](); });
    await screen.findByRole("button", { name: "Pause Deck A" });
    await act(async () => { resumes[0](); });
    expect(observed.snapshots.at(-1)?.A.playing).toBe(true);
  });
  it("loads silently, starts on demand, reveals advanced controls, and releases audio on exit", async () => {
    const exit = vi.fn();
    const view = render(<StrictMode><DJStudio onExit={exit} /></StrictMode>);
    expect(screen.getByRole("button", { name: "Beginner" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.queryByRole("slider", { name: "Deck A tempo" })).not.toBeInTheDocument();
    await load("A");
    expect(observed.play).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Play Deck A" }));
    await screen.findByRole("button", { name: "Pause Deck A" });
    fireEvent.click(screen.getByRole("button", { name: "Advanced" }));
    expect(screen.getByRole("slider", { name: "Deck A tempo" })).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(exit).toHaveBeenCalledOnce();
    expect(observed.snapshots.at(-1)?.A.playing).toBe(false);
    view.unmount();
    expect(observed.dispose).toHaveBeenCalledTimes(2);
  });

  it("a source change cancels playback waiting for Spotify, and neither deck starts later", async () => {
    let finish!: (value: SpotifyRuntimeSnapshot) => void;
    const send = vi.fn(() => new Promise<SpotifyRuntimeSnapshot>(resolve => { finish = resolve; }));
    render(<DJStudio onExit={vi.fn()} spotifyProps={spotify(send)} />);
    await load("A");
    fireEvent.click(screen.getByRole("button", { name: "Play Deck A" }));
    expect(send).toHaveBeenCalledWith({ kind: "pause" });
    fireEvent.click(screen.getByRole("button", { name: "Spotify set" }));
    await act(async () => { finish(remote(false)); });
    expect(observed.play).not.toHaveBeenCalled();
    expect(screen.getByText("Spotify planner")).toBeVisible();
  });

  it("keeps audio silent when Spotify refuses to pause", async () => {
    render(<DJStudio onExit={vi.fn()} spotifyProps={spotify(async () => remote(true))} />);
    await load("A");
    fireEvent.click(screen.getByRole("button", { name: "Play Deck A" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("did not confirm a pause");
    expect(observed.play).not.toHaveBeenCalled();
  });

  it("manual crossfader changes cancel a pending automatic fade", async () => {
    let finish!: (value: SpotifyRuntimeSnapshot) => void;
    render(<DJStudio onExit={vi.fn()} spotifyProps={spotify(() => new Promise(resolve => { finish = resolve; }))} />);
    await load("B");
    fireEvent.click(screen.getByRole("button", { name: "Fade to B" }));
    fireEvent.change(screen.getByRole("slider", { name: "Crossfader" }), { target: { value: "0.3" } });
    await act(async () => { finish(remote(false)); });
    expect(screen.getByRole("slider", { name: "Crossfader" })).toHaveValue("0.3");
    expect(screen.queryByRole("button", { name: "Hold this blend" })).not.toBeInTheDocument();
  });

  it("matches the other deck's tempo and keeps independent cue and loop controls", async () => {
    render(<DJStudio onExit={vi.fn()} />);
    await load("A"); await load("B");
    fireEvent.click(screen.getByRole("button", { name: "Advanced" }));
    const deck = screen.getByRole("region", { name: "Deck A" });
    fireEvent.click(within(deck).getByRole("button", { name: "Match tempo" }));
    expect(observed.setRate).toHaveBeenCalledWith("A", 1.05);
    fireEvent.change(screen.getByRole("slider", { name: "Seek Deck A" }), { target: { value: "5" } });
    fireEvent.click(screen.getByRole("button", { name: "Deck A cue 1" }));
    fireEvent.change(screen.getByRole("slider", { name: "Seek Deck A" }), { target: { value: "12" } });
    fireEvent.click(screen.getByRole("button", { name: "Deck A cue 1" }));
    expect(screen.getByRole("slider", { name: "Seek Deck A" })).toHaveValue("5");
    fireEvent.click(screen.getByRole("button", { name: "Deck A loop 4 beats" }));
    expect(observed.setLoop).toHaveBeenCalledWith("A", 4);
    expect(observed.snapshots.at(-1)?.B.loop).toBe(null);
  });

  it("stops local playback when a fresh Spotify snapshot starts playing", async () => {
    const props = spotify(async () => remote(false));
    const view = render(<DJStudio onExit={vi.fn()} spotifyProps={{ ...props, runtime: remote(false) }} />);
    await load("A");
    fireEvent.click(screen.getByRole("button", { name: "Play Deck A" }));
    await screen.findByRole("button", { name: "Pause Deck A" });
    view.rerender(<DJStudio onExit={vi.fn()} spotifyProps={{ ...props, runtime: remote(true) }} />);
    await waitFor(() => expect(observed.snapshots.at(-1)?.A.playing).toBe(false));
  });
});
