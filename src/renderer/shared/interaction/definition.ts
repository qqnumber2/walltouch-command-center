export interface InteractionDefinition {
  tapSlopPhysicalPx: 10;
  releaseHitSlopPhysicalPx: 6;
  axisLockPhysicalPx: 14;
  horizontalDominanceRatio: 1.35;
  swipeTravelRatio: 0.22;
  swipeVelocityPhysicalPxPerMs: 0.55;
  velocityCommitMinTravelPhysicalPx: 32;
  edgeResistanceRangePhysicalPx: 96;
  pressDepthPhysicalPx: 3;
  pressedScale: 0.995;
  pressResponseMs: 33;
  releaseSettleMs: 120;
  routeTransitionMs: 180;
  sheetTransitionMs: 220;
  focusRingPhysicalPx: 4;
  asyncSuccessHoldMs: 650;
  failureAnnouncementDebounceMs: 500;
}

export const interactionDefinition: Readonly<InteractionDefinition> = Object.freeze({
  tapSlopPhysicalPx: 10,
  releaseHitSlopPhysicalPx: 6,
  axisLockPhysicalPx: 14,
  horizontalDominanceRatio: 1.35,
  swipeTravelRatio: 0.22,
  swipeVelocityPhysicalPxPerMs: 0.55,
  velocityCommitMinTravelPhysicalPx: 32,
  edgeResistanceRangePhysicalPx: 96,
  pressDepthPhysicalPx: 3,
  pressedScale: 0.995,
  pressResponseMs: 33,
  releaseSettleMs: 120,
  routeTransitionMs: 180,
  sheetTransitionMs: 220,
  focusRingPhysicalPx: 4,
  asyncSuccessHoldMs: 650,
  failureAnnouncementDebounceMs: 500
});

export const minimumTargetCssPx = 72;
export const supportedDevicePixelRatios = Object.freeze([1, 1.25, 1.5] as const);
