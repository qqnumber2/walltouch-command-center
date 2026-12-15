import { createHash } from "node:crypto";
import {
  expectedResourceManifestBytes,
  expectedResourceManifestSha256
} from "./resourceManifest.generated";

export const provisioningResourceManifest = Object.freeze({
  "provisioning/walltouch-provision.ps1": "b69c2bde5a7b65eb5701af3c433b436460323d521d7e6e9d715f9d96ed77a88e",
  "pokemon-guide/source/index.html": "748dc6a8a1b306e39f1e75a1a78ebe08764960dd861b112f46efb1d2cc35c120",
  "pokemon-guide/guide-assets/basculegion-m.png": "52d42b194bb8421c4a14f4cbcdae5ab323380d2374f60844ffc2838a9d5e73cb",
  "pokemon-guide/guide-assets/garchomp.png": "c9122fe26666487f152bc299ce73257141d5e762d486ac49867c97b19342980f",
  "pokemon-guide/guide-assets/kingambit.png": "6b5ba19f7c1c880ecb95bf692444949bc93af0d5128be80932ef9a9043f10455",
  "pokemon-guide/guide-assets/mega-charizard-y.png": "c22b1f5d692e7ce241a2784ab4816ad362140e266173968c4facc7d310e84d13",
  "pokemon-guide/guide-assets/sneasler.png": "5668b45d33b097e8caef5f6bd53dec924486095d63a8f63f349c2b86bc39cf84",
  "pokemon-guide/guide-assets/whimsicott.png": "1d6c01ad624a6e7ca2095331d49280e1eb0facbb5228513da08101d3de98f3e0"
} as const satisfies Readonly<Record<string, string>>);

export interface ResourceManifestFile {
  readonly path: string;
  readonly bytes: number;
  readonly mediaType: string;
  readonly sha256: string;
}

export interface ResourceManifest {
  readonly version: 1;
  readonly files: readonly ResourceManifestFile[];
}

const sha256Pattern = /^[a-f0-9]{64}$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasExactKeys(value: Record<string, unknown>, keys: string[]): boolean {
  return Object.keys(value).sort().join("\0") === [...keys].sort().join("\0");
}

function isSafeRelativePath(path: string): boolean {
  const segments = path.split("/");
  return Boolean(path) &&
    !path.includes("\\") &&
    !path.includes(":") &&
    !path.startsWith("/") &&
    segments.every((segment) => Boolean(segment) && segment !== "." && segment !== "..");
}

function parseManifest(bytes: Buffer): ResourceManifest {
  if (bytes.byteLength !== expectedResourceManifestBytes) throw new Error("RESOURCE_MANIFEST_BYTES_MISMATCH");
  if (createHash("sha256").update(bytes).digest("hex") !== expectedResourceManifestSha256) {
    throw new Error("RESOURCE_MANIFEST_DIGEST_MISMATCH");
  }
  const text = bytes.toString("utf8");
  if (!text.endsWith("\n") || text.endsWith("\n\n") || text.includes("\r")) throw new Error("RESOURCE_MANIFEST_FORMAT_INVALID");
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error("RESOURCE_MANIFEST_JSON_INVALID");
  }
  if (!isRecord(raw) || !hasExactKeys(raw, ["version", "files"]) || raw.version !== 1 || !Array.isArray(raw.files)) {
    throw new Error("RESOURCE_MANIFEST_SCHEMA_INVALID");
  }
  if (JSON.stringify(raw, null, 2) + "\n" !== text) throw new Error("RESOURCE_MANIFEST_FORMAT_INVALID");
  const files: ResourceManifestFile[] = raw.files.map((candidate) => {
    if (!isRecord(candidate) || !hasExactKeys(candidate, ["path", "bytes", "mediaType", "sha256"])) {
      throw new Error("RESOURCE_MANIFEST_ENTRY_INVALID");
    }
    if (
      typeof candidate.path !== "string" ||
      !isSafeRelativePath(candidate.path) ||
      candidate.path === "RESOURCE-MANIFEST.json" ||
      typeof candidate.bytes !== "number" ||
      !Number.isSafeInteger(candidate.bytes) ||
      candidate.bytes < 0 ||
      typeof candidate.mediaType !== "string" ||
      candidate.mediaType.length === 0 ||
      typeof candidate.sha256 !== "string" ||
      !sha256Pattern.test(candidate.sha256)
    ) throw new Error("RESOURCE_MANIFEST_ENTRY_INVALID");
    return Object.freeze({
      path: candidate.path,
      bytes: candidate.bytes,
      mediaType: candidate.mediaType,
      sha256: candidate.sha256
    });
  });
  const paths = files.map((file) => file.path);
  if (paths.join("\0") !== [...paths].sort().join("\0")) throw new Error("RESOURCE_MANIFEST_ORDER_INVALID");
  if (new Set(paths.map((path) => path.normalize("NFC").toLowerCase())).size !== paths.length) {
    throw new Error("RESOURCE_MANIFEST_DUPLICATE_PATH");
  }
  return Object.freeze({ version: 1, files: Object.freeze(files) });
}

export async function loadVerifiedResourceManifest(
  readResource: (relativePath: string) => Promise<Buffer | Uint8Array>
): Promise<ResourceManifest> {
  const manifest = parseManifest(Buffer.from(await readResource("RESOURCE-MANIFEST.json")));
  for (const file of manifest.files) {
    const bytes = Buffer.from(await readResource(file.path));
    if (bytes.byteLength !== file.bytes || createHash("sha256").update(bytes).digest("hex") !== file.sha256) {
      throw new Error(`RESOURCE_DIGEST_MISMATCH:${file.path}`);
    }
  }
  return manifest;
}
