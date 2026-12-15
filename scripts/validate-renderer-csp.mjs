import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";

const exactSharedDirectives = Object.freeze({
  "default-src": ["'none'"],
  "script-src": ["'self'"],
  "style-src": ["'self'", "'unsafe-inline'"],
  "connect-src": ["'self'"],
  "font-src": ["'self'"],
  "object-src": ["'none'"],
  "base-uri": ["'none'"],
  "frame-src": ["'none'"],
  "form-action": ["'none'"]
});

export async function validateBuiltRendererCsp(outputDirectory) {
  const rendererDirectory = resolve(outputDirectory, "renderer");
  const sharing = parsePolicy(await readFile(join(rendererDirectory, "tv-share.html"), "utf8"), "tv-share");
  const expectedSharing = { "default-src": ["'none'"], "script-src": ["'self'"], "style-src": ["'self'"], "media-src": ["blob:"], "object-src": ["'none'"], "base-uri": ["'none'"], "frame-src": ["'none'"], "form-action": ["'none'"] };
  if (sharing.size !== Object.keys(expectedSharing).length) throw new Error("TV sharing CSP has unreviewed directives");
  for (const [name, values] of Object.entries(expectedSharing)) requireExactDirective(sharing, "tv-share", name, values);
  for (const entry of ["shell", "dock", "audio"]) {
    const path = join(rendererDirectory, `${entry}.html`);
    const policy = parsePolicy(await readFile(path, "utf8"), entry);
    if ([...policy.values()].flat().includes("'unsafe-eval'")) throw new Error(`${entry} production CSP contains unsafe-eval`);
    if (policy.has("frame-ancestors")) throw new Error(`${entry} meta CSP contains ineffective frame-ancestors`);
    if (entry === "audio") {
      validateAudioPolicy(policy);
      continue;
    }
    const allowedDirectives = new Set([...Object.keys(exactSharedDirectives), "img-src", ...(entry === "shell" ? ["media-src"] : [])]);
    for (const directive of policy.keys()) {
      if (!allowedDirectives.has(directive)) throw new Error(`${entry} production CSP has an unreviewed ${directive} directive`);
    }
    for (const [directive, expectedSources] of Object.entries(exactSharedDirectives)) {
      requireExactDirective(policy, entry, directive, expectedSources);
    }
    if (entry === "shell") requireExactDirective(policy, entry, "media-src", ["'self'"]);
    requireExactDirective(
      policy,
      entry,
      "img-src",
      entry === "shell" ? ["'self'", "walltouch-media:", "data:"] : ["'self'", "data:"]
    );
  }
}

function validateAudioPolicy(policy) {
  const expected = {
    "default-src": ["'none'"],
    "script-src": ["'self'"],
    "connect-src": ["'self'"],
    "img-src": ["'none'"],
    "style-src": ["'none'"],
    "font-src": ["'none'"],
    "media-src": ["'self'"],
    "object-src": ["'none'"],
    "base-uri": ["'none'"],
    "frame-src": ["'none'"],
    "form-action": ["'none'"]
  };
  if (policy.size !== Object.keys(expected).length) throw new Error("audio production CSP has an unreviewed directive");
  for (const [directive, sources] of Object.entries(expected)) requireExactDirective(policy, "audio", directive, sources);
}

function parsePolicy(html, entry) {
  const metaTag = html.match(/<meta\b[^>]*>/gi)?.find((tag) => /http-equiv\s*=\s*(["'])Content-Security-Policy\1/i.test(tag));
  const content = metaTag?.match(/content\s*=\s*(["'])(.*?)\1/i)?.[2];
  if (!content) throw new Error(`${entry} production HTML has no Content Security Policy`);

  const policy = new Map();
  for (const directive of content.split(";").map((value) => value.trim()).filter(Boolean)) {
    const [rawName, ...sources] = directive.split(/\s+/);
    const name = rawName.toLowerCase();
    if (policy.has(name)) throw new Error(`${entry} production CSP has a duplicate ${name} directive`);
    policy.set(name, sources);
  }
  return policy;
}

function requireExactDirective(policy, entry, directive, expectedSources) {
  const actualSources = policy.get(directive);
  if (JSON.stringify(actualSources) !== JSON.stringify(expectedSources)) {
    throw new Error(`${entry} production CSP has an invalid ${directive} directive`);
  }
}
