import { z } from "zod";
import { tvShareRequestSchema, type TvSharingApi } from "../shared/tvSharing";
const empty = z.strictObject({});
interface Registrar { handle(name: string, handler: (event: { sender: { id: number; mainFrame?: unknown }; senderFrame?: unknown }, ...args: unknown[]) => unknown): void }
export function registerTvSharingIpc(ipc: Registrar, shellId: () => number | undefined, api: TvSharingApi): void {
  for (const command of ["sources", "status", "start", "stop"]) {
    ipc.handle(`tv:share:${command}`, (event, ...args) => {
      if (shellId() === undefined || event.sender.id !== shellId() || event.senderFrame !== event.sender.mainFrame) throw new Error("Untrusted sharing IPC sender");
      if (args.length !== 1) throw new Error("Exactly one envelope is required");
      if (command === "start") return api.start(tvShareRequestSchema.parse(args[0]));
      empty.parse(args[0]);
      if (command === "sources") return api.listSources();
      if (command === "stop") return api.stop();
      return api.getStatus();
    });
  }
}
