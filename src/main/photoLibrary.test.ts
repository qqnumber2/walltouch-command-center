import { lstat, mkdtemp, open, readdir, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PhotoLibrary } from "./photoLibrary";

describe("PhotoLibrary", () => {
  let directory = "";

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), "walltouch-photos-"));
  });

  afterEach(async () => {
    await rm(directory, { recursive: true, force: true });
  });

  it("lists an allowlisted file with an opaque token and reads it through a stable handle", async () => {
    await writeFile(join(directory, "family.jpg"), Buffer.from("photo-bytes"));
    const library = new PhotoLibrary();

    const items = await library.list(directory);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ name: "family.jpg" });
    expect(items[0]!.url).toMatch(/^walltouch-media:\/\/photo\/[a-f0-9]{40}$/);
    expect(items[0]!.url).not.toContain(Buffer.from(directory, "utf8").toString("base64url"));

    const token = new URL(items[0]!.url).pathname.slice(1);
    await expect(library.read(directory, token)).resolves.toEqual({
      data: Buffer.from("photo-bytes"),
      contentType: "image/jpeg"
    });
  });

  it("rejects a token after the configured root changes", async () => {
    const other = await mkdtemp(join(tmpdir(), "walltouch-other-photos-"));
    try {
      await writeFile(join(directory, "first.png"), Buffer.from("first"));
      const library = new PhotoLibrary();
      const [item] = await library.list(directory);
      const token = new URL(item!.url).pathname.slice(1);

      await expect(library.read(other, token)).rejects.toThrow("PHOTO_TOKEN_INVALID");
    } finally {
      await rm(other, { recursive: true, force: true });
    }
  });

  it("lists and serves the entire selected library beyond 2,000 photos", async () => {
    // A count cutoff must not silently omit the tail of a user's folder.
    for (let offset = 0; offset < 2503; offset += 100) {
      await Promise.all(Array.from({ length: Math.min(100, 2503 - offset) }, (_, index) => {
        const name = `photo-${String(offset + index).padStart(4, "0")}.jpg`;
        return writeFile(join(directory, name), Buffer.from(name));
      }));
    }
    await writeFile(join(directory, "metadata.json"), "{}");
    const library = new PhotoLibrary();

    const items = await library.list(directory);

    expect(items).toHaveLength(2503);
    expect(new Set(items.map((item) => item.id)).size).toBe(2503);
    const lastPhoto = items.find((item) => item.name === "photo-2502.jpg");
    expect(lastPhoto).toBeDefined();
    await expect(library.read(directory, new URL(lastPhoto!.url).pathname.slice(1))).resolves.toEqual({
      data: Buffer.from("photo-2502.jpg"), contentType: "image/jpeg"
    });
  }, 30000);

  it("keeps new folder URLs readable when an older folder scan finishes late", async () => {
    const other = await mkdtemp(join(tmpdir(), "walltouch-new-photos-"));
    try {
      await writeFile(join(directory, "old.jpg"), Buffer.from("old"));
      await writeFile(join(other, "new.jpg"), Buffer.from("new"));
      let releaseOld!: () => void;
      let oldStarted!: () => void;
      const started = new Promise<void>((resolve) => { oldStarted = resolve; });
      const delayed = new Promise<void>((resolve) => { releaseOld = resolve; });
      const library = new PhotoLibrary({
        realpath, lstat, open: (path) => open(path, "r"),
        readdir: async (path) => {
          if (path === await realpath(directory)) { oldStarted(); await delayed; }
          return readdir(path, { withFileTypes: true });
        }
      });
      const oldScan = library.list(directory);
      await started;
      const [newPhoto] = await library.list(other);
      releaseOld();
      await oldScan;
      const token = new URL(newPhoto!.url).pathname.slice(1);
      await expect(library.read(other, token)).resolves.toEqual({ data: Buffer.from("new"), contentType: "image/jpeg" });
    } finally {
      await rm(other, { recursive: true, force: true });
    }
  });

  it("makes completed scan URLs readable while a newer same-folder scan is pending", async () => {
    await writeFile(join(directory, "photo.jpg"), Buffer.from("photo"));
    const release: (() => void)[] = [];
    const started: (() => void)[] = [];
    const gates = [0, 1].map((i) => new Promise<void>((resolve) => { release[i] = resolve; }));
    const starts = [0, 1].map((i) => new Promise<void>((resolve) => { started[i] = resolve; }));
    let scan = 0;
    const library = new PhotoLibrary({
      realpath, lstat, open: (path) => open(path, "r"),
      readdir: async (path) => {
        const index = scan++;
        started[index]!();
        await gates[index];
        return readdir(path, { withFileTypes: true });
      }
    });
    const first = library.list(directory);
    await starts[0];
    const second = library.list(directory);
    await starts[1];
    release[0]!();
    const [item] = await first;
    try {
      await expect(library.read(directory, new URL(item!.url).pathname.slice(1))).resolves.toEqual({ data: Buffer.from("photo"), contentType: "image/jpeg" });
    } finally {
      release[1]!();
      await second;
    }
  });

  it("rejects a link-swap race when the opened handle no longer matches the path", async () => {
    const data = Buffer.from("outside");
    const handle = {
      stat: vi.fn(async () => ({ dev: 2, ino: 200, size: data.byteLength, isFile: () => true })),
      readFile: vi.fn(async () => data),
      close: vi.fn(async () => undefined)
    };
    const library = new PhotoLibrary({
      readdir: vi.fn(async () => [{ name: "safe.jpg", isFile: () => true }]),
      realpath: vi.fn(async (path) => path),
      lstat: vi.fn()
        .mockResolvedValueOnce({ dev: 1, ino: 100, size: data.byteLength, isFile: () => true, isSymbolicLink: () => false })
        .mockResolvedValueOnce({ dev: 1, ino: 100, size: data.byteLength, isFile: () => true, isSymbolicLink: () => false }),
      open: vi.fn(async () => handle)
    });
    const [item] = await library.list("C:\\Photos");
    const token = new URL(item!.url).pathname.slice(1);

    await expect(library.read("C:\\Photos", token)).rejects.toThrow("PHOTO_FILE_CHANGED");
    expect(handle.readFile).not.toHaveBeenCalled();
    expect(handle.close).toHaveBeenCalledTimes(1);
  });
});
