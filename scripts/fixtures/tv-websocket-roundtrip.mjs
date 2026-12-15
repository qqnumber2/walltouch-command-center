import assert from "node:assert/strict";
import { once } from "node:events";
import { pathToFileURL } from "node:url";
import { WebSocketServer } from "ws";

// Run outside Vite's test transform so the built dependency is tested unchanged.
const { default: WebSocket } = await import(pathToFileURL(process.argv[2]).href);
const server = new WebSocketServer({ host: "127.0.0.1", port: 0, perMessageDeflate: false });
await once(server, "listening");
const connection = once(server, "connection");
const client = new WebSocket(`ws://127.0.0.1:${server.address().port}`, { perMessageDeflate: false });
const deadline = setTimeout(() => { console.error("WebSocket round trip timed out"); process.exit(1); }, 5000);
try {
  const [peer] = await connection;
  if (client.readyState !== WebSocket.OPEN) await once(client, "open");
  for (const key of ["KEY_VOLUP", "KEY_VOLDOWN", "KEY_MUTE", "KEY_UP", "KEY_DOWN", "KEY_LEFT", "KEY_RIGHT", "KEY_ENTER", "KEY_RETURN", "KEY_HOME", "KEY_SOURCE", "KEY_PLAY", "KEY_PAUSE", "KEY_POWEROFF"]) {
    const payload = JSON.stringify({ method: "ms.remote.control", params: { Cmd: "Click", DataOfCmd: key, Option: "false", TypeOfRemote: "SendRemoteKey" } });
    assert(Buffer.byteLength(payload) >= 48, "Exercise ws's optional native masking threshold");
    const received = once(peer, "message");
    await new Promise((resolve, reject) => client.send(payload, error => error ? reject(error) : resolve()));
    assert.equal((await received)[0].toString(), payload);
    const echoed = once(client, "message");
    peer.send(payload);
    assert.equal((await echoed)[0].toString(), payload);
  }
  console.log("PASS: all 14 TV keys sent and received through bundled WebSocket transport");
} finally {
  clearTimeout(deadline);
  client.terminate();
  for (const peer of server.clients) peer.terminate();
  await new Promise(resolve => server.close(resolve));
}
