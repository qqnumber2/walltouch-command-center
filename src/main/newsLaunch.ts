import { z } from "zod";
import type { NewsSnapshot } from "../shared/contracts";

const newsItemIdSchema = z.string().regex(/^[a-f0-9]{20}$/);

export type NewsLaunchErrorCode = "NEWS_ITEM_INVALID" | "NEWS_ITEM_UNKNOWN" | "EXTERNAL_LAUNCH_BLOCKED";

export class NewsLaunchError extends Error {
  constructor(readonly code: NewsLaunchErrorCode) {
    super(code);
    Object.defineProperty(this, "name", { value: "NewsLaunchError", configurable: true });
  }
}

export interface NewsLaunchPorts {
  getNews(): Promise<NewsSnapshot>;
  isSafeMode(): boolean;
  hasRecentGesture(): boolean;
  openExternal(url: string): Promise<void>;
}

export async function openNewsItem(rawItemId: unknown, ports: NewsLaunchPorts): Promise<void> {
  const itemId = newsItemIdSchema.safeParse(rawItemId);
  if (!itemId.success) throw new NewsLaunchError("NEWS_ITEM_INVALID");
  if (ports.isSafeMode()) throw new NewsLaunchError("EXTERNAL_LAUNCH_BLOCKED");
  if (!ports.hasRecentGesture()) throw new NewsLaunchError("EXTERNAL_LAUNCH_BLOCKED");

  const item = (await ports.getNews()).items.find((candidate) => candidate.id === itemId.data);
  if (!item) throw new NewsLaunchError("NEWS_ITEM_UNKNOWN");

  let url: URL;
  try {
    url = new URL(item.url);
  } catch {
    throw new NewsLaunchError("NEWS_ITEM_INVALID");
  }
  if (url.protocol !== "https:" || url.username || url.password) throw new NewsLaunchError("NEWS_ITEM_INVALID");
  // A slow lookup must not open a browser after the user's activation expires.
  if (ports.isSafeMode() || !ports.hasRecentGesture()) throw new NewsLaunchError("EXTERNAL_LAUNCH_BLOCKED");
  await ports.openExternal(url.toString());
}
