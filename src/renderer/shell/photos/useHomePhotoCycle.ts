import { useEffect, useMemo, useRef, useState } from "react";
import type { PhotoItem } from "../../../shared/contracts";

interface HomePhotoCycleOptions {
  photos: readonly PhotoItem[];
  initialPhotoId: string | null | undefined;
  intervalSeconds: number;
  active: boolean;
  suspended: boolean;
  libraryKey: string | null;
}

function isSafeLocalPhoto(photo: PhotoItem): boolean {
  try {
    const url = new URL(photo.url);
    return url.protocol === "walltouch-media:"
      && url.hostname === "photo"
      && /^\/[a-f0-9]{40}$/.test(url.pathname)
      && !url.username && !url.password && !url.port && !url.search && !url.hash;
  } catch {
    return false;
  }
}

export function useHomePhotoCycle({ photos, initialPhotoId, intervalSeconds, active, suspended, libraryKey }: HomePhotoCycleOptions): PhotoItem | null {
  const safePhotos = useMemo(() => photos.filter(isSafeLocalPhoto), [photos]);
  const firstId = safePhotos.find(photo => photo.id === initialPhotoId)?.id ?? safePhotos[0]?.id ?? null;
  const [selectedId, setSelectedId] = useState<string | null>(firstId);
  const [visible, setVisible] = useState(() => document.visibilityState !== "hidden");
  const previousLibraryKey = useRef(libraryKey);

  useEffect(() => {
    const update = (): void => setVisible(document.visibilityState !== "hidden");
    document.addEventListener("visibilitychange", update);
    return () => document.removeEventListener("visibilitychange", update);
  }, []);

  useEffect(() => {
    const folderChanged = previousLibraryKey.current !== libraryKey;
    previousLibraryKey.current = libraryKey;
    setSelectedId(current => {
      if (!folderChanged && safePhotos.some(photo => photo.id === current)) return current;
      return safePhotos.find(photo => photo.id === initialPhotoId)?.id ?? safePhotos[0]?.id ?? null;
    });
  }, [initialPhotoId, libraryKey, safePhotos]);

  const currentIndex = safePhotos.findIndex(photo => photo.id === selectedId);
  const current = currentIndex >= 0 ? safePhotos[currentIndex]! : safePhotos[0] ?? null;
  const duration = Number.isFinite(intervalSeconds) ? Math.min(600, Math.max(15, intervalSeconds)) : 45;

  useEffect(() => {
    if (!active || suspended || !visible || safePhotos.length < 2 || !current) return;
    const timer = window.setTimeout(() => {
      setSelectedId(safePhotos[(currentIndex + 1) % safePhotos.length]!.id);
    }, duration * 1000);
    return () => window.clearTimeout(timer);
  }, [active, current, currentIndex, duration, safePhotos, suspended, visible]);

  return current;
}
