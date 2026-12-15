import { createHmac } from "node:crypto";
import { spawnSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  qualificationControlRequestAuthenticationInput,
  qualificationControlResponseAuthenticationInput
} from "../../src/main/qualificationControlBridge";

const script = resolve("scripts/perf/qualification-control.ps1");
const secret = "11".repeat(32);
const inputSecret = "22".repeat(32);
const traceSessionId = "12345678-1234-4234-8234-123456789abc";
const rootProcessId = 321;
const qualificationRequestCommand = [
  ". $env:WALLTOUCH_CONTROL_SCRIPT",
  "$request = [ordered]@{ type = 'ready' }",
  "New-WallTouchQualificationControlRequest -Request $request -PipeName $env:PIPE_NAME -ControlSecretHex $env:CONTROL_SECRET -InputAuthenticationSecretHex $env:INPUT_SECRET -TraceSessionId $env:TRACE_SESSION -RootProcessId 321 -RequestNonce $env:REQUEST_NONCE"
].join("; ");

function powershell(command, environment = {}) {
  return spawnSync("powershell.exe", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", command], {
    encoding: "utf8",
    timeout: 15_000,
    env: { ...process.env, WALLTOUCH_CONTROL_SCRIPT: script, ...environment }
  });
}

describe("qualification control PowerShell client", () => {
  it("constructs the exact request HMAC shared with the TypeScript server", () => {
    const requestNonce = "33".repeat(32);
    const result = powershell([
      ". $env:WALLTOUCH_CONTROL_SCRIPT",
      "$request = [ordered]@{ type = 'set-scene'; themeId = 'living-canopy'; motionLevel = 'cinematic' }",
      "$value = New-WallTouchQualificationControlRequest -Request $request -PipeName ('walltouch-qualification-control-' + ('a' * 32)) -ControlSecretHex $env:CONTROL_SECRET -InputAuthenticationSecretHex $env:INPUT_SECRET -TraceSessionId $env:TRACE_SESSION -RootProcessId 321 -RequestNonce $env:REQUEST_NONCE",
      "$value | ConvertTo-Json -Compress -Depth 8"
    ].join("; "), { CONTROL_SECRET: secret, INPUT_SECRET: inputSecret, TRACE_SESSION: traceSessionId, REQUEST_NONCE: requestNonce });
    expect(result.status, result.stderr).toBe(0);
    const envelope = JSON.parse(result.stdout);
    expect(envelope).toEqual({
      schemaVersion: 2,
      type: "set-scene",
      traceSessionId,
      rootProcessId,
      requestNonce,
      themeId: "living-canopy",
      motionLevel: "cinematic",
      hmacSha256: createHmac("sha256", Buffer.from(secret, "hex")).update(qualificationControlRequestAuthenticationInput({
        schemaVersion: 2,
        type: "set-scene",
        traceSessionId,
        rootProcessId,
        requestNonce,
        themeId: "living-canopy",
        motionLevel: "cinematic"
      })).digest("hex")
    });
  });

  it("verifies a response HMAC bound to hardware, nonce, session, and root PID", () => {
    const unsigned = {
      schemaVersion: 2,
      type: "ready",
      traceSessionId,
      rootProcessId,
      requestNonce: "44".repeat(32),
      profile: "qualification",
      interfaceVersion: 2,
      route: "qualification-input",
      qualificationHardware: {
        id: "n100-wall",
        cpuModel: "Intel(R) N100",
        logicalProcessorCount: 4,
        osBuild: "Windows 11 26100",
        nativeResolution: { width: 1440, height: 2560 },
        windowsScalePercent: 100
      }
    };
    const response = {
      ...unsigned,
      hmacSha256: createHmac("sha256", Buffer.from(secret, "hex")).update(qualificationControlResponseAuthenticationInput(unsigned)).digest("hex")
    };
    const result = powershell([
      ". $env:WALLTOUCH_CONTROL_SCRIPT",
      "$response = $env:CONTROL_RESPONSE | ConvertFrom-Json",
      "$value = Confirm-WallTouchQualificationControlResponse -Response $response -ControlSecretHex $env:CONTROL_SECRET -TraceSessionId $env:TRACE_SESSION -RootProcessId 321 -ExpectedRequestNonce $env:REQUEST_NONCE",
      "$value | ConvertTo-Json -Compress -Depth 8"
    ].join("; "), { CONTROL_SECRET: secret, TRACE_SESSION: traceSessionId, REQUEST_NONCE: unsigned.requestNonce, CONTROL_RESPONSE: JSON.stringify(response) });
    expect(result.status, result.stderr).toBe(0);
    expect(JSON.parse(result.stdout)).toMatchObject({ type: "ready", qualificationHardware: unsigned.qualificationHardware });

    const tampered = powershell([
      ". $env:WALLTOUCH_CONTROL_SCRIPT",
      "$response = $env:CONTROL_RESPONSE | ConvertFrom-Json",
      "$response.qualificationHardware.windowsScalePercent = 125",
      "Confirm-WallTouchQualificationControlResponse -Response $response -ControlSecretHex $env:CONTROL_SECRET -TraceSessionId $env:TRACE_SESSION -RootProcessId 321 -ExpectedRequestNonce $env:REQUEST_NONCE"
    ].join("; "), { CONTROL_SECRET: secret, TRACE_SESSION: traceSessionId, REQUEST_NONCE: unsigned.requestNonce, CONTROL_RESPONSE: JSON.stringify(response) });
    expect(tampered.status).not.toBe(0);
  });

  it.each([
    ["reused input authority", { CONTROL_SECRET: secret, INPUT_SECRET: secret, PIPE_NAME: `walltouch-qualification-control-${"a".repeat(32)}`, TRACE_SESSION: traceSessionId, REQUEST_NONCE: "55".repeat(32) }],
    ["malformed pipe name", { CONTROL_SECRET: secret, INPUT_SECRET: inputSecret, PIPE_NAME: "walltouch-qualification-control", TRACE_SESSION: traceSessionId, REQUEST_NONCE: "55".repeat(32) }],
    ["malformed trace session", { CONTROL_SECRET: secret, INPUT_SECRET: inputSecret, PIPE_NAME: `walltouch-qualification-control-${"a".repeat(32)}`, TRACE_SESSION: "bad", REQUEST_NONCE: "55".repeat(32) }],
    ["malformed request nonce", { CONTROL_SECRET: secret, INPUT_SECRET: inputSecret, PIPE_NAME: `walltouch-qualification-control-${"a".repeat(32)}`, TRACE_SESSION: traceSessionId, REQUEST_NONCE: "short" }]
  ])("rejects %s", (_label, environment) => {
    expect(powershell(qualificationRequestCommand, environment).status).not.toBe(0);
  });

  it("rejects unknown request fields", () => {
    const unknown = powershell(qualificationRequestCommand.replace("type = 'ready'", "type = 'ready'; coordinate = 10"), {
      CONTROL_SECRET: secret, INPUT_SECRET: inputSecret, PIPE_NAME: `walltouch-qualification-control-${"a".repeat(32)}`, TRACE_SESSION: traceSessionId, REQUEST_NONCE: "55".repeat(32)
    });
    expect(unknown.status).not.toBe(0);
  });

  it("implements bounded incremental strict UTF-8 reads and clears secret byte arrays", async () => {
    const source = await readFile(script, "utf8");
    expect(source).toMatch(/Read-WallTouchBoundedUtf8Record/);
    expect(source).toMatch(/UTF8Encoding\]::new\(\$false,\s*\$true\)/i);
    expect(source).toMatch(/ReadTimeout/);
    expect(source).toMatch(/WriteTimeout/);
    expect(source).toMatch(/Array\]::Clear/);
    expect(source).not.toMatch(/ReadLine\s*\(/);
    expect(source).not.toMatch(/walltouch-qualification-control["']/);
  });
});
