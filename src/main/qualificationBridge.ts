import { createServer as createNetServer, type Server, type Socket } from "node:net";
import { z } from "zod";
import { touchTrialEvidenceSchema, type TouchTrialEvidence } from "../shared/touchTrialContracts";

export const qualificationPipePath = String.raw`\\.\pipe\walltouch-qualification`;
const maximumRequestBytes = 1_024;
const exportRequestSchema = z.strictObject({ schemaVersion: z.literal(1), type: z.literal("export") });

export interface QualificationBridge {
  start(): Promise<void>;
  close(): Promise<void>;
}

interface QualificationBridgeOptions {
  profile: "qualification" | "release" | "legacy";
  getEvidence: () => TouchTrialEvidence;
  createServer?: (handler: (socket: Socket) => void) => Server;
}

export function createQualificationBridge(options: QualificationBridgeOptions): QualificationBridge {
  const sockets = new Set<Socket>();
  let server: Server | null = null;
  let activeSocket: Socket | null = null;
  let closed = false;

  const handle = (socket: Socket) => {
    if (closed || options.profile !== "qualification" || activeSocket) {
      socket.destroy();
      return;
    }
    activeSocket = socket;
    sockets.add(socket);
    let bytes = 0;
    let request = "";
    let handled = false;
    const dispose = () => {
      sockets.delete(socket);
      if (activeSocket === socket) activeSocket = null;
    };
    socket.once("close", dispose);
    socket.once("error", () => socket.destroy());
    socket.on("data", (chunk: Buffer) => {
      if (handled) {
        socket.destroy();
        return;
      }
      bytes += chunk.byteLength;
      if (bytes > maximumRequestBytes) {
        socket.destroy();
        return;
      }
      request += chunk.toString("utf8");
      const newline = request.indexOf("\n");
      if (newline === -1) return;
      handled = true;
      try {
        if (request.slice(newline + 1) !== "") throw new Error("Expected one request record");
        const parsed = exportRequestSchema.parse(JSON.parse(request.slice(0, newline)));
        if (parsed.type !== "export") throw new Error("Unsupported request");
        const evidence = touchTrialEvidenceSchema.parse(options.getEvidence());
        socket.end(`${JSON.stringify(evidence)}\n`);
      } catch {
        socket.destroy();
      }
    });
  };

  return {
    async start() {
      if (options.profile !== "qualification") throw new Error("Qualification bridge requires the qualification profile");
      if (closed) throw new Error("Qualification bridge is closed");
      if (server) throw new Error("Qualification bridge is already started");
      server = (options.createServer ?? createNetServer)(handle);
      server.maxConnections = 1;
      await new Promise<void>((resolve, reject) => {
        server!.once("error", reject);
        server!.listen({ path: qualificationPipePath, readableAll: false, writableAll: false }, () => {
          server!.removeListener("error", reject);
          resolve();
        });
      });
    },
    async close() {
      closed = true;
      for (const socket of sockets) socket.destroy();
      sockets.clear();
      if (!server) return;
      const current = server;
      server = null;
      await new Promise<void>((resolve, reject) => current.close((error) => error ? reject(error) : resolve()));
    }
  };
}
