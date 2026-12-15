import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { join, resolve } from 'node:path';
const root = resolve(import.meta.dirname, '..');
const directory = join(root,'resources','tv-cast');
const manifest = JSON.parse(await readFile(join(directory,'manifest.json'),'utf8'));
const sha = async path => createHash('sha256').update(await readFile(path)).digest('hex');
if (manifest.version!==1 || manifest.sourceSha256!==await sha(join(root,'native','tv-cast','WallTouch.TvCast.cs')) || manifest.executableSha256!==await sha(join(directory,'WallTouch.TvCast.exe'))) throw Error('Samsung Cast helper needs rebuilding: node scripts/build-tv-cast.mjs');
console.log('Samsung Cast source and executable verified.');
