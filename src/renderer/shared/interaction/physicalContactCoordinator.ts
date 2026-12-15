export const physicalContactOwnerAttribute = "data-wt-contact-owner";

export interface PointerAdmissionToken {
  readonly epoch: number;
  readonly generation: number;
  readonly ownerId: string;
  readonly registrationId: number;
  readonly pointerId: number;
}

export type CoordinatedClickAdmission = "pointer" | "activation";

interface ContactCorrelation {
  readonly token: PointerAdmissionToken | null;
  readonly pointerId: number;
  readonly ownerId: string | null;
  readonly registrationId: number | null;
  clientX: number;
  clientY: number;
  directCommitConsumed: boolean;
  disposition: "suppress" | "authorize" | "consumed";
}

interface PointerAdmissionRecord {
  readonly token: PointerAdmissionToken;
  consumed: boolean;
}

interface ClickAdmissionRecord {
  readonly admission: CoordinatedClickAdmission;
  readonly ownerId: string;
  readonly registrationId: number;
  consumed: boolean;
}

interface OwnerRegistration {
  readonly id: number;
  readonly ownerId: string;
  readonly onRevoke: () => void;
  revoked: boolean;
}

const owners = new Map<string, OwnerRegistration>();
const physicalContactLimit = 32;
const activePointerIds = new Set<number>();
const correlations: ContactCorrelation[] = [];
let activeOwner: OwnerRegistration | null = null;
let clusterEpoch = 0;
let pointerGeneration = 0;
let clusterTainted = false;
let overflowed = false;
let nextOwnerId = 1;
let nextRegistrationId = 1;
let listenersInstalled = false;
let pointerAdmissions = new WeakMap<PointerEvent, PointerAdmissionRecord>();
let clickAdmissions = new WeakMap<MouseEvent, ClickAdmissionRecord>();

export function createPhysicalContactOwnerId(): string {
  return `wt-contact-owner-${nextOwnerId++}`;
}

export function registerPhysicalContactOwner(ownerId: string, onRevoke: () => void): () => void {
  const registration: OwnerRegistration = {
    id: nextRegistrationId++,
    ownerId,
    onRevoke,
    revoked: false
  };
  owners.set(ownerId, registration);
  installListeners();
  let unregistered = false;
  return () => {
    if (unregistered) return;
    unregistered = true;
    try {
      if (activeOwner === registration) taintCluster();
    }
    finally {
      if (owners.get(ownerId) === registration) owners.delete(ownerId);
    }
  };
}

export function consumePointerAdmission(event: PointerEvent, ownerId: string): PointerAdmissionToken | null {
  const record = pointerAdmissions.get(event);
  const registration = owners.get(ownerId);
  if (!record || record.consumed || record.token.ownerId !== ownerId || clusterTainted
    || registration?.id !== record.token.registrationId || activeOwner !== registration
    || record.token.epoch !== clusterEpoch || !activePointerIds.has(record.token.pointerId)) return null;
  record.consumed = true;
  return record.token;
}

export function authorizePointerClick(
  token: PointerAdmissionToken,
  event: Pick<PointerEvent, "pointerId" | "clientX" | "clientY">
): void {
  const registration = owners.get(token.ownerId);
  if (clusterTainted || token.pointerId !== event.pointerId || token.epoch !== clusterEpoch
    || registration?.id !== token.registrationId || activeOwner !== registration) return;
  const correlation = correlations.find((candidate) => candidate.token === token);
  if (!correlation || correlation.disposition !== "suppress") return;
  correlation.clientX = event.clientX;
  correlation.clientY = event.clientY;
  correlation.disposition = "authorize";
}

export function consumeDirectCommitAuthorization(
  token: PointerAdmissionToken,
  event: Pick<PointerEvent, "pointerId">,
  ownerId: string
): boolean {
  const registration = owners.get(ownerId);
  if (clusterTainted || token.ownerId !== ownerId || token.pointerId !== event.pointerId
    || token.epoch !== clusterEpoch || token.registrationId !== registration?.id
    || activeOwner !== registration) return false;
  const correlation = correlations.find((candidate) => candidate.token === token);
  if (!correlation || correlation.directCommitConsumed || correlation.disposition !== "suppress") return false;
  correlation.directCommitConsumed = true;
  correlation.disposition = "consumed";
  activeOwner = null;
  return true;
}

export function consumeClickAdmission(event: MouseEvent, ownerId: string): CoordinatedClickAdmission | null {
  const record = clickAdmissions.get(event);
  if (!record || record.consumed || record.ownerId !== ownerId
    || owners.get(ownerId)?.id !== record.registrationId) return null;
  record.consumed = true;
  return record.admission;
}

export function abandonPhysicalContactStream(): void {
  try {
    revokeActiveOwner();
  }
  finally {
    activePointerIds.clear();
    correlations.length = 0;
    activeOwner = null;
    clusterTainted = false;
    overflowed = false;
    pointerAdmissions = new WeakMap();
    clickAdmissions = new WeakMap();
  }
}

export function teardownPhysicalContactCoordinator(): void {
  try {
    abandonPhysicalContactStream();
  }
  finally {
    owners.clear();
    removeListeners();
  }
}

function installListeners(): void {
  if (listenersInstalled) return;
  listenersInstalled = true;
  window.addEventListener("pointerdown", onPointerDownCapture, true);
  window.addEventListener("pointerup", onPointerUpCapture, true);
  window.addEventListener("pointercancel", onPointerCancelCapture, true);
  window.addEventListener("click", onClickCapture, true);
  window.addEventListener("blur", onStreamAbandoned, true);
  window.addEventListener("pagehide", onRendererTeardown, true);
  document.addEventListener("visibilitychange", onVisibilityChange, true);
}

function removeListeners(): void {
  if (!listenersInstalled) return;
  listenersInstalled = false;
  window.removeEventListener("pointerdown", onPointerDownCapture, true);
  window.removeEventListener("pointerup", onPointerUpCapture, true);
  window.removeEventListener("pointercancel", onPointerCancelCapture, true);
  window.removeEventListener("click", onClickCapture, true);
  window.removeEventListener("blur", onStreamAbandoned, true);
  window.removeEventListener("pagehide", onRendererTeardown, true);
  document.removeEventListener("visibilitychange", onVisibilityChange, true);
}

function onPointerDownCapture(event: PointerEvent): void {
  const registration = findRegisteredOwner(event.target);
  const ownerId = registration?.ownerId ?? null;
  if (overflowed) {
    taintCluster();
    return;
  }
  if (activePointerIds.size === 0) {
    correlations.length = 0;
    clusterEpoch += 1;
    clusterTainted = false;
    activeOwner = null;
  }
  if (activePointerIds.size >= physicalContactLimit || correlations.length >= physicalContactLimit) {
    overflowed = true;
    taintCluster();
    return;
  }
  pointerGeneration += 1;
  const token: PointerAdmissionToken | null = activePointerIds.size === 0 && ownerId !== null
    ? Object.freeze({
      epoch: clusterEpoch,
      generation: pointerGeneration,
      ownerId,
      registrationId: registration!.id,
      pointerId: event.pointerId
    })
    : null;
  correlations.push({
    token,
    pointerId: event.pointerId,
    ownerId,
    registrationId: registration?.id ?? null,
    clientX: event.clientX,
    clientY: event.clientY,
    directCommitConsumed: false,
    disposition: "suppress"
  });
  if (activePointerIds.size > 0 || activePointerIds.has(event.pointerId)) {
    taintCluster();
  }
  activePointerIds.add(event.pointerId);
  if (token && !clusterTainted) {
    registration!.revoked = false;
    activeOwner = registration;
    pointerAdmissions.set(event, { token, consumed: false });
  }
}

function onPointerUpCapture(event: PointerEvent): void {
  activePointerIds.delete(event.pointerId);
  updateNewestCorrelation(event.pointerId, event.clientX, event.clientY);
}

function onPointerCancelCapture(event: PointerEvent): void {
  activePointerIds.delete(event.pointerId);
  updateNewestCorrelation(event.pointerId, event.clientX, event.clientY);
}

function onClickCapture(event: MouseEvent): void {
  const registration = findRegisteredOwner(event.target);
  if (registration === null) return;
  const ownerId = registration.ownerId;
  if (event.detail === 0) {
    if (activePointerIds.size > 0 || overflowed) denyClick(event);
    else {
      for (const correlation of correlations) correlation.disposition = "consumed";
      activeOwner = null;
      clickAdmissions.set(event, {
        admission: "activation",
        ownerId,
        registrationId: registration.id,
        consumed: false
      });
    }
    return;
  }
  const pointerId = (event as MouseEvent & { pointerId?: number }).pointerId;
  const candidates = correlations.filter((candidate) =>
    candidate.ownerId === ownerId
      && candidate.registrationId === registration.id
      && (Number.isFinite(pointerId)
        ? candidate.pointerId === pointerId
        : candidate.clientX === event.clientX && candidate.clientY === event.clientY)
  );
  const exact = candidates.filter((candidate) =>
    candidate.clientX === event.clientX && candidate.clientY === event.clientY
  );
  const correlation = (exact.length > 0 ? exact : candidates)
    .find((candidate) => candidate.disposition !== "consumed");
  if (!correlation || clusterTainted || correlation.disposition !== "authorize") {
    if (correlation) correlation.disposition = "consumed";
    denyClick(event);
    return;
  }
  correlation.disposition = "consumed";
  activeOwner = null;
  clickAdmissions.set(event, {
    admission: "pointer",
    ownerId,
    registrationId: registration.id,
    consumed: false
  });
}

function taintCluster(): void {
  clusterTainted = true;
  for (const correlation of correlations) correlation.disposition = "suppress";
  revokeActiveOwner();
}

function revokeActiveOwner(): void {
  const registration = activeOwner;
  activeOwner = null;
  if (!registration || registration.revoked) return;
  registration.revoked = true;
  registration.onRevoke();
}

function updateNewestCorrelation(pointerId: number, clientX: number, clientY: number): void {
  for (let index = correlations.length - 1; index >= 0; index -= 1) {
    if (correlations[index].pointerId === pointerId) {
      correlations[index].clientX = clientX;
      correlations[index].clientY = clientY;
      return;
    }
  }
}

function denyClick(event: MouseEvent): void {
  event.preventDefault();
  event.stopPropagation();
}

function findRegisteredOwner(target: EventTarget | null): OwnerRegistration | null {
  let element = target instanceof Element ? target : null;
  while (element) {
    const ownerId = element.getAttribute(physicalContactOwnerAttribute);
    const registration = ownerId ? owners.get(ownerId) : undefined;
    if (registration) return registration;
    element = element.parentElement;
  }
  return null;
}

function onStreamAbandoned(event: Event): void {
  // Capture sees element blur too: moving focus between controls must not
  // cancel the pointer that is activating the newly focused control.
  if (event.type === "blur" && event.target instanceof Element) return;
  abandonPhysicalContactStream();
}

function onVisibilityChange(): void {
  if (document.visibilityState === "hidden") abandonPhysicalContactStream();
}

function onRendererTeardown(): void {
  teardownPhysicalContactCoordinator();
}
