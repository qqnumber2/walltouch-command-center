import type { AudioEvent } from "../../../shared/audioContracts";
import type { RendererSettingsPatch } from "../../../shared/contracts";

export interface SemanticAudioApi {
  requestAudioFeedback(event: AudioEvent): Promise<void>;
}

export function emitSemanticAudio(api: SemanticAudioApi | undefined, event: AudioEvent): void {
  if (typeof api?.requestAudioFeedback !== "function") return;
  void api.requestAudioFeedback(event).catch(() => undefined);
}

export async function runConfirmedSemantic<T>(
  api: SemanticAudioApi | undefined,
  operation: () => Promise<T>,
  successEvent: Extract<AudioEvent, "commit" | "swipe"> = "commit",
  silent = false
): Promise<T> {
  try {
    const result = await operation();
    if (!silent) emitSemanticAudio(api, successEvent);
    return result;
  } catch (error) {
    if (!silent) emitSemanticAudio(api, "failure");
    throw error;
  }
}

export function commitSwipeIfChanged(
  api: SemanticAudioApi | undefined,
  currentIndex: number,
  nextIndex: number,
  commit: (index: number) => void
): boolean {
  if (currentIndex === nextIndex) return false;
  commit(nextIndex);
  emitSemanticAudio(api, "swipe");
  return true;
}

export function isSoundChoicePatch(patch: RendererSettingsPatch): boolean {
  return Object.hasOwn(patch, "soundFeedback");
}
