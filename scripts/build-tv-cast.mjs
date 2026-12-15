import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { join, resolve } from 'node:path';
const root = resolve(import.meta.dirname, '..');
const framework = join(process.env.SystemRoot ?? 'C:\\Windows', 'Microsoft.NET', 'Framework64', 'v4.0.30319');
const directory = join(root, 'resources', 'tv-cast');
await mkdir(directory, { recursive: true });
const source = join(root, 'native', 'tv-cast', 'WallTouch.TvCast.cs');
const executable = join(directory, 'WallTouch.TvCast.exe');
await promisify(execFile)(join(framework,'csc.exe'), ['/nologo','/target:exe','/optimize+','/platform:x64',
  ...['UIAutomationClient.dll','UIAutomationTypes.dll','WindowsBase.dll'].map(name=>`/r:${join(framework,'WPF',name)}`), `/out:${executable}`, source], { windowsHide:true });
const sha = async path => createHash('sha256').update(await readFile(path)).digest('hex');
await writeFile(join(directory,'manifest.json'), JSON.stringify({ version:1, sourceSha256:await sha(source), executableSha256:await sha(executable) },null,2)+'\n');
console.log('Samsung Cast helper compiled and fingerprinted.');
