export const interfaceBuildProfiles = ["legacy", "qualification", "release"] as const;

export type InterfaceBuildProfile = (typeof interfaceBuildProfiles)[number];

declare const __WALLTOUCH_BUILD_PROFILE__: string | undefined;
declare const __WALLTOUCH_GIT_COMMIT__: string | undefined;
declare const __WALLTOUCH_DIRTY_PATCH_HASH__: string | undefined;
declare const __WALLTOUCH_COMMON_SOURCE_INPUT_HASH__: string | undefined;
declare const __WALLTOUCH_FULL_BUILD_INPUT_HASH__: string | undefined;

export interface EmbeddedBuildIdentity {
  readonly profile: InterfaceBuildProfile;
  readonly gitCommit: string;
  readonly dirtyPatchHash: string;
  readonly commonSourceInputHash: string;
  readonly fullBuildInputHash: string;
}

export function parseInterfaceBuildProfile(value: unknown): InterfaceBuildProfile {
  return typeof value === "string" && interfaceBuildProfiles.includes(value as InterfaceBuildProfile) ? value as InterfaceBuildProfile : "legacy";
}

function injectedValue(value: string | undefined, fallback: string): string {
  return typeof value === "string" ? value : fallback;
}

export const buildProfile = parseInterfaceBuildProfile(typeof __WALLTOUCH_BUILD_PROFILE__ === "string" ? __WALLTOUCH_BUILD_PROFILE__ : undefined);

export const buildIdentity: EmbeddedBuildIdentity = Object.freeze({
  profile: buildProfile,
  gitCommit: injectedValue(typeof __WALLTOUCH_GIT_COMMIT__ === "string" ? __WALLTOUCH_GIT_COMMIT__ : undefined, "unbuilt"),
  dirtyPatchHash: injectedValue(typeof __WALLTOUCH_DIRTY_PATCH_HASH__ === "string" ? __WALLTOUCH_DIRTY_PATCH_HASH__ : undefined, "unbuilt"),
  commonSourceInputHash: injectedValue(typeof __WALLTOUCH_COMMON_SOURCE_INPUT_HASH__ === "string" ? __WALLTOUCH_COMMON_SOURCE_INPUT_HASH__ : undefined, "unbuilt"),
  fullBuildInputHash: injectedValue(typeof __WALLTOUCH_FULL_BUILD_INPUT_HASH__ === "string" ? __WALLTOUCH_FULL_BUILD_INPUT_HASH__ : undefined, "unbuilt")
});
