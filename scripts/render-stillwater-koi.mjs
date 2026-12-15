import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { mkdir, readFile, writeFile, rename } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { spawn, execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { chromium } from 'playwright-core';
import sharp from 'sharp';
import { ADDITIONAL_CINEMATIC_SOURCES as sources } from './theme-cinematic-sources.mjs';

const root=resolve(import.meta.dirname,'..');
const project=join(root,'docs/theme-art/motion/stillwater-koi');
const output=join(root,'artifacts/stillwater-animation-20260921/loops');
const args=process.argv.slice(2);
assert(args.every(arg=>arg==='--render'||arg.startsWith('--theme=')), 'Usage: node scripts/render-stillwater-koi.mjs [--render] [--theme=stillwater]');
const selected=args.find(arg=>arg.startsWith('--theme='))?.slice(8);
assert(!selected||Object.hasOwn(sources,selected),'Unknown theme');
assert(!selected||selected==='stillwater','Only Stillwater belongs to this composition');
const themes=['stillwater'];
const sha256=bytes=>createHash('sha256').update(bytes).digest('hex');
await mkdir(output,{recursive:true});
const assets=new Map();
for(const theme of themes){
 const bytes=await readFile(join(root,'src/renderer/assets/themes',sources[theme].sourceRelativePath));
 assert.equal(sha256(bytes),sources[theme].sourceSha256,'Original source must remain unchanged: '+theme);
 assets.set('/source/'+theme,bytes);
}
const koiAtlas=await readFile(join(project,'koi-atlas.png'));
assert.equal(sha256(koiAtlas),'8069bf8f909d615579faa76aa3214e7d41d956ba83c08d40002c6bed2d7ec3a3','Generated koi source must retain its reviewed identity');
assets.set('/koi-atlas.png',koiAtlas);
const html=await readFile(join(project,'index.html'));
const gsap=await readFile(join(root,'docs/theme-art/motion/aurora-falls-cinematic/gsap.min.js'));
const server=createServer((request,response)=>{
 const path=new URL(request.url,'http://127.0.0.1').pathname;
 if(path==='/'){response.writeHead(200,{'Content-Type':'text/html'}).end(html);return;}
 if(path==='/gsap.min.js'){response.writeHead(200,{'Content-Type':'text/javascript'}).end(gsap);return;}
 if(assets.has(path)){response.writeHead(200,{'Content-Type':path.endsWith('.png')?'image/png':'image/webp'}).end(assets.get(path));return;}
 response.writeHead(404).end();
});
server.listen(0,'127.0.0.1');await once(server,'listening');
const browser=await chromium.launch({executablePath:'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',headless:true,timeout:30000});
let encoder;
const results=[];
const difference=(a,b)=>{assert.equal(a.length,b.length);let sum=0;for(let i=0;i<a.length;i++)sum+=Math.abs(a[i]-b[i]);return sum/a.length;};
try{
 const page=await browser.newPage({viewport:{width:900,height:1600},deviceScaleFactor:1});
 const errors=[];page.on('pageerror',error=>errors.push(error.message));
 for(const theme of themes){
  const authority=sources[theme],folder=join(output,theme);await mkdir(folder,{recursive:true});
  await page.goto(`http://127.0.0.1:${server.address().port}/?theme=${theme}`);
  await page.waitForFunction(()=>document.documentElement.dataset.artReady==='true');
  const pixels=[];
  for(const [name,seconds] of [['start',0],['one-second',1],['middle',3],['seam',12],['late',9],['last',287/24]]){
   const buffer=Buffer.from(await page.evaluate(at=>{window.__timelines['theme-world'].time(at,false);return document.querySelector('canvas').toDataURL('image/png').split(',')[1];},seconds),'base64');
   await writeFile(join(folder,name+'.png'),buffer);
   pixels.push(await sharp(buffer).removeAlpha().raw().toBuffer());
  }
  const oneSecondMovement=difference(pixels[0],pixels[1]);
  const movement=difference(pixels[0],pixels[2]),seam=difference(pixels[0],pixels[3]);
  assert(movement>0.2,`Visible source motion is required for ${theme}: ${movement}`);
  assert(seam<0.05,`Exact 12-second loop phase must return for ${theme}: ${seam}`);
  assert.deepEqual(errors,[]);
  const evidence={theme,verdict:'PASS',meanMovement:movement,oneSecondMovement,exactPhaseSeam:seam,errors:[]};
  await writeFile(join(folder,'composition-check.json'),JSON.stringify(evidence,null,2));
  console.log('Composition '+theme+': '+JSON.stringify(evidence));
  if(args.includes('--render')){
   const tools=join(root,'.tmp/canopy-cinema-tools/node_modules');
   const ffmpeg=join(tools,'ffmpeg-static/ffmpeg.exe'),ffprobe=join(tools,'ffprobe-static/bin/win32/x64/ffprobe.exe');
   const pendingVideo=join(folder,'rendering.mp4');
   encoder=spawn(ffmpeg,['-y','-v','error','-f','image2pipe','-framerate','24','-vcodec','png','-i','pipe:0','-an','-c:v','libx264','-preset','medium','-crf','10','-g','288','-keyint_min','288','-sc_threshold','0','-threads','2','-pix_fmt','yuv420p','-movflags','+faststart',pendingVideo],{windowsHide:true,stdio:['pipe','ignore','pipe']});
   let encoderErrors='';encoder.stderr.on('data',chunk=>{encoderErrors+=chunk;});
   let pipeError=null;encoder.stdin.on('error',error=>{pipeError=error;});
   const encoded=once(encoder,'close');
   for(let frame=0;frame<288;frame+=8){
    const batch=await page.evaluate(start=>{const canvas=document.querySelector('canvas');const frames=[];for(let index=start;index<Math.min(288,start+8);index++){window.__timelines['theme-world'].time(index/24,false);frames.push(canvas.toDataURL('image/png').split(',')[1]);}return frames;},frame);
    for(const buffer of batch){
     if(pipeError)throw pipeError;
     if(!encoder.stdin.write(Buffer.from(buffer,'base64')))await Promise.race([once(encoder.stdin,'drain'),encoded.then(()=>{throw new Error('Encoder exited before all frames: '+encoderErrors);})]);
    }
    if(frame%72===0)console.log(theme+': '+frame+'/288 frames');
   }
   encoder.stdin.end();const [exitCode]=await encoded;assert.equal(exitCode,0,encoderErrors);encoder=undefined;
   const metadata=JSON.parse(execFileSync(ffprobe,['-v','error','-show_streams','-show_format','-of','json',pendingVideo],{encoding:'utf8',windowsHide:true}));
   assert.equal(metadata.streams.length,1);assert.equal(metadata.streams[0].codec_name,'h264');assert.equal(metadata.streams[0].avg_frame_rate,'24/1');assert.equal(metadata.streams[0].width,900);assert.equal(metadata.streams[0].height,1600);assert.equal(Number(metadata.format.duration),12);
   const bytes=await readFile(pendingVideo);
   const record={version:1,themeId:theme,relativePath:authority.loopPath,sha256:sha256(bytes),bytes:bytes.length,width:900,height:1600,durationSeconds:12,fps:24,codec:'h264',audio:false,sourceRelativePath:authority.sourceRelativePath,sourceSha256:authority.sourceSha256,generationMethod:authority.generationMethod};
   await writeFile(join(root,'artifacts/stillwater-animation-20260921/Stillwater-koi-loop.mp4'),bytes);
   await rename(pendingVideo,join(root,'src/renderer/assets/themes',authority.loopPath));
   await writeFile(join(root,authority.renderRecordPath),JSON.stringify(record,null,2)+'\n');
   evidence.video=record;
   console.log('Encoded '+theme+': '+bytes.length+' bytes');
  }
  results.push(evidence);
  await writeFile(join(output,selected?`result-${selected}.json`:'result.json'),JSON.stringify(results,null,2));
 }
}finally{
 if(encoder&&encoder.exitCode===null)encoder.kill();
 await browser.close();server.closeAllConnections();await new Promise(done=>server.close(done));
}
console.log('PASS: '+results.length+' cinematic compositions'+(args.includes('--render')?' and videos':'')+'.');
