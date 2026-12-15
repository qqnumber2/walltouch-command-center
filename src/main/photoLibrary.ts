import { createHash } from "node:crypto";
import { lstat, open, readdir, realpath } from "node:fs/promises";
import { extname, isAbsolute, join, relative, resolve } from "node:path";
import type { PhotoItem } from "../shared/contracts";

const MAX_PHOTO_BYTES = 50 * 1024 * 1024;
const photoTypes = Object.freeze<Record<string, string>>({
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".bmp": "image/bmp"
});

interface FileFacts {
  readonly dev: number | bigint;
  readonly ino: number | bigint;
  readonly size: number;
  isFile(): boolean;
  isSymbolicLink(): boolean;
}

interface PhotoHandle {
  stat(): Promise<Pick<FileFacts, "dev" | "ino" | "size" | "isFile">>;
  readFile(): Promise<Buffer>;
  close(): Promise<void>;
}

export interface PhotoLibraryFileSystem {
  readdir(path: string): Promise<readonly { readonly name: string; isFile(): boolean }[]>;
  realpath(path: string): Promise<string>;
  lstat(path: string): Promise<FileFacts>;
  open(path: string): Promise<PhotoHandle>;
}

const defaultFileSystem: PhotoLibraryFileSystem = {
  readdir: (path) => readdir(path, { withFileTypes: true }),
  realpath,
  lstat,
  open: (path) => open(path, "r")
};

interface PhotoCapability {
  readonly root: string;
  readonly path: string;
  readonly extension: string;
  readonly dev: number | bigint;
  readonly ino: number | bigint;
}

export class PhotoLibrary {
  private readonly capabilities = new Map<string, PhotoCapability>();
  private listGeneration = 0;
  private publishedGeneration = 0;
  private publishedRoot: string | null = null;

  constructor(private readonly fileSystem: PhotoLibraryFileSystem = defaultFileSystem) {}

  async list(configuredRoot: string): Promise<PhotoItem[]> {
    const generation = ++this.listGeneration;
    const root = resolve(await this.fileSystem.realpath(resolve(configuredRoot)));
    if (!isAbsolute(root)) throw new Error("PHOTO_ROOT_INVALID");
    const entries = await this.fileSystem.readdir(root);
    const nextCapabilities = new Map<string, PhotoCapability>();
    const items: PhotoItem[] = [];

    for (const entry of entries) {
      // Index the whole folder; image bytes are loaded on demand by read().
      if (!entry.isFile()) continue;
      const extension = extname(entry.name).toLowerCase();
      if (!photoTypes[extension]) continue;
      const candidate = join(root, entry.name);
      const facts = await this.fileSystem.lstat(candidate);
      if (!facts.isFile() || facts.isSymbolicLink()) continue;
      const resolvedPath = resolve(await this.fileSystem.realpath(candidate));
      assertContained(root, resolvedPath);
      const token = createHash("sha1")
        .update(`${root}\0${resolvedPath}\0${String(facts.dev)}\0${String(facts.ino)}`)
        .digest("hex");
      nextCapabilities.set(token, { root, path: resolvedPath, extension, dev: facts.dev, ino: facts.ino });
      items.push({
        id: token.slice(0, 20),
        name: entry.name,
        url: `walltouch-media://photo/${token}`
      });
    }

    // A completed scan must be usable even while another scan is pending.
    // Only newer completed scans replace the root; late same-root scans may
    // add their valid handles, but a late old-root scan cannot evict new URLs.
    if (generation > this.publishedGeneration) {
      this.capabilities.clear();
      this.publishedGeneration = generation;
      this.publishedRoot = root;
    }
    if (root === this.publishedRoot) {
      for (const [token, capability] of nextCapabilities) this.capabilities.set(token, capability);
    }
    return items;
  }

  async read(configuredRoot: string, token: string): Promise<{ data: Buffer; contentType: string }> {
    if (!/^[a-f0-9]{40}$/.test(token)) throw new Error("PHOTO_TOKEN_INVALID");
    const capability = this.capabilities.get(token);
    if (!capability) throw new Error("PHOTO_TOKEN_INVALID");
    const root = resolve(await this.fileSystem.realpath(resolve(configuredRoot)));
    if (root !== capability.root) throw new Error("PHOTO_TOKEN_INVALID");
    const resolvedPath = resolve(await this.fileSystem.realpath(capability.path));
    assertContained(root, resolvedPath);
    if (resolvedPath !== capability.path) throw new Error("PHOTO_FILE_CHANGED");
    const pathFacts = await this.fileSystem.lstat(resolvedPath);
    if (!pathFacts.isFile() || pathFacts.isSymbolicLink()) throw new Error("PHOTO_FILE_CHANGED");
    if (!sameIdentity(pathFacts, capability)) throw new Error("PHOTO_FILE_CHANGED");

    const handle = await this.fileSystem.open(resolvedPath);
    try {
      const openedFacts = await handle.stat();
      if (!openedFacts.isFile() || !sameIdentity(openedFacts, capability)) throw new Error("PHOTO_FILE_CHANGED");
      if (!Number.isSafeInteger(openedFacts.size) || openedFacts.size < 0 || openedFacts.size > MAX_PHOTO_BYTES) {
        throw new Error("PHOTO_FILE_TOO_LARGE");
      }
      const data = await handle.readFile();
      if (data.byteLength !== openedFacts.size || data.byteLength > MAX_PHOTO_BYTES) throw new Error("PHOTO_FILE_CHANGED");
      return { data, contentType: photoTypes[capability.extension]! };
    } finally {
      await handle.close();
    }
  }
}

function assertContained(root: string, candidate: string): void {
  const child = relative(root, candidate);
  if (!child || child.startsWith("..") || isAbsolute(child)) throw new Error("PHOTO_PATH_FORBIDDEN");
}

function sameIdentity(
  left: Pick<FileFacts, "dev" | "ino">,
  right: Pick<FileFacts, "dev" | "ino">
): boolean {
  return String(left.dev) === String(right.dev) && String(left.ino) === String(right.ino);
}
