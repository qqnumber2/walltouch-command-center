import "./style.css";
const video = document.querySelector("video")!;
const parameters = new URLSearchParams(location.search);
video.style.objectFit = parameters.get("fit") === "cover" ? "cover" : "contain";
let correction: number | undefined;
function orient(): void {
  const expected = Number(parameters.get("width")) / Number(parameters.get("height"));
  const actual = video.videoWidth / video.videoHeight;
  const rotation = Number(parameters.get("rotation"));
  if (correction === undefined && video.videoWidth > 100 && video.videoHeight > 100) {
    correction = (rotation === 90 || rotation === 270) && Math.abs(actual - expected) > .05 && Math.abs(1 / actual - expected) < .05 ? 360 - rotation : 0;
  }
  const swapped = correction === 90 || correction === 270;
  video.style.width = swapped ? `${innerHeight}px` : "100%";
  video.style.height = swapped ? `${innerWidth}px` : "100%";
  video.style.transform = swapped ? `translate(-50%, -50%) rotate(${correction}deg)` : "translate(-50%, -50%)";
  video.dataset.rotation = String(correction ?? 0);
}
video.addEventListener("resize", orient);
window.addEventListener("resize", orient);
let capture: MediaStream | undefined;
const stop = (): void => { capture?.getTracks().forEach(track => track.stop()); capture = undefined; video.srcObject = null; };
window.addEventListener("beforeunload", stop);
(window as typeof window & { startWallTouchSharing(): Promise<boolean> }).startWallTouchSharing = async () => {
  if (capture) return true;
  try {
    capture = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 30 }, audio: false });
    capture.getVideoTracks()[0].addEventListener("ended", () => { stop(); console.info("walltouch:share-ended"); });
    video.srcObject = capture;
    await video.play();
    orient();
    return true;
  } catch (error) { stop(); throw new Error(error instanceof Error ? `Screen capture failed: ${error.message}` : "Screen capture failed.", { cause: error }); }
};
