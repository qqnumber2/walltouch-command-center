import assert from 'node:assert/strict';
import {mkdir, writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import react from '@vitejs/plugin-react';
import {createServer} from 'vite';
import {chromium} from 'playwright-core';
import sharp from 'sharp';

// Real route, palette, and decoded artwork; provider boundary is disconnected.
const width=Number(process.argv[2]??720);
assert([720,1440].includes(width),'Use a supported portrait width: 720 or 1440');
const root=resolve(import.meta.dirname,'..'), output=resolve(root,'artifacts/route-art-contrast',String(width));
const html=`<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="icon" href="data:,"></head><body><div id="root"></div><script type="module">
import React from 'react';import {createRoot} from 'react-dom/client';
import '/src/renderer/shared/interaction/interaction.css';import '/src/renderer/shell/styles.css';
import {PortraitShell} from '/src/renderer/shell/app/PortraitShell.tsx';
import {PortfolioRoute} from '/src/renderer/shell/destinations/PortfolioRoute.tsx';
import {todayProofSnapshot,todayProofNow} from '/src/renderer/shell/today/TodayProofFixture.ts';
import {createRuntimeThemeAssetLoader} from '/src/renderer/shell/design/runtimeThemeAssets.ts';
import {packageForTheme} from '/src/renderer/shell/design/runtimeThemeComposition.ts';
import composition from '/src/renderer/assets/themes/composition.json';
const query=new URLSearchParams(location.search),theme=query.get('theme'),scheme=query.get('scheme');
const snapshot=structuredClone(todayProofSnapshot);snapshot.settings.visualTheme=theme;snapshot.settings.colorScheme=scheme;snapshot.settings.motionLevel='still';
const handle=await createRuntimeThemeAssetLoader().load(theme);
createRoot(document.getElementById('root')).render(React.createElement(PortraitShell,{now:todayProofNow,snapshot,active:'robinhood',themeSurfaces:handle.surfaces,themeComposition:packageForTheme(composition,theme),news:{items:[],updatedAt:null},recipes:[],orientation:'portrait',qualificationDiagnosticsEnabled:false,onNavigate:async()=>{},moduleContent:React.createElement(PortfolioRoute,{portfolio:null,locale:'en-US',connection:{state:'disconnected',updatedAt:null},onConnect:async()=>{}})}));
</script></body></html>`;
const server=await createServer({root,configFile:false,plugins:[react()],server:{host:'127.0.0.1',port:0,watch:null,hmr:false},appType:'custom'});
server.middlewares.use(async(req,res,next)=>{if(!req.url?.startsWith('/__route-art'))return next();res.setHeader('Content-Type','text/html');res.end(await server.transformIndexHtml(req.url,html));});
const luminance=rgb=>rgb.map(v=>v/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4).reduce((sum,v,i)=>sum+v*[.2126,.7152,.0722][i],0);
const contrast=(a,b)=>{const x=luminance(a),y=luminance(b);return (Math.max(x,y)+.05)/(Math.min(x,y)+.05);};
let browser;const results=[],errors=[];
try {
 await mkdir(output,{recursive:true});await server.listen();const origin=new URL(server.resolvedUrls.local[0]).origin;
 browser=await chromium.launch({channel:'msedge',headless:true});const page=await browser.newPage({viewport:{width,height:Math.round(width*16/9)}});
 page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/*',route=>{const url=new URL(route.request().url());if(url.origin===origin||['data:','blob:'].includes(url.protocol))return route.continue();errors.push('External request: '+url.origin);return route.abort();});
 for(const theme of ['open-house','colorful','techno','deep-space','deep-sea','fantasy','nature','signal-lattice','bathysphere','moonlit-archive','living-canopy'])for(const scheme of ['day','night']){
  await page.goto(origin+'/__route-art?theme='+theme+'&scheme='+scheme,{waitUntil:'networkidle',timeout:60000});
  await page.getByRole('button',{name:'Connect Robinhood — opens browser'}).waitFor();await page.evaluate(()=>document.fonts.ready);
  if(theme==='open-house') assert(await page.locator('.scenery-gallery-room').evaluate(img=>img.complete&&img.naturalWidth>0),'Gallery room must be decoded');
  else assert(await page.locator('[data-decoded-theme-surface]').count()>0,'Artwork must be present; flat-palette fixtures miss this bug');
  await page.screenshot({path:resolve(output,theme+'-'+scheme+'.png')});
  const selector='.portfolio-route-heading h1, .portfolio-route-connection > p, .portfolio-route-empty p';
  const regions=await page.locator(selector).evaluateAll(elements=>elements.map(el=>{const r=el.getBoundingClientRect(),s=getComputedStyle(el);return {text:el.textContent,x:r.x,y:r.y,width:r.width,height:r.height,color:s.color.match(/[\d.]+/g).map(Number).slice(0,3),opacity:Number(s.opacity),threshold:el.tagName==='H1'?3:4.5};}));
  assert.equal(regions.length,3,'All three expected reading areas must be present');
  // Hide only glyph paint, retaining the actual layers underneath each text box.
  await page.addStyleTag({content:selector+' {color:transparent!important;text-shadow:none!important}'});
  const {data,info}=await sharp(await page.screenshot()).removeAlpha().raw().toBuffer({resolveWithObject:true});
  for(const region of regions){let minimum=Infinity,samples=0;for(let y=Math.max(0,Math.ceil(region.y+2));y<Math.min(info.height,region.y+region.height-2);y+=4)for(let x=Math.max(0,Math.ceil(region.x+2));x<Math.min(info.width,region.x+region.width-2);x+=4){const i=(y*info.width+x)*info.channels,bg=[data[i],data[i+1],data[i+2]],fg=region.color.map((v,j)=>v*region.opacity+bg[j]*(1-region.opacity));minimum=Math.min(minimum,contrast(fg,bg));samples++;}assert(samples>0&&Number.isFinite(minimum),'Each reading area must have visible sampled pixels');region.minimumContrast=Number(minimum.toFixed(2));}
  results.push({theme,scheme,regions});
 }
 assert.deepEqual(errors,[]);assert(results.every(r=>r.regions.every(p=>p.minimumContrast>=p.threshold)),'Text must remain readable over the actual artwork in both schemes; see results.json');
}finally{await writeFile(resolve(output,'results.json'),JSON.stringify({width,results,errors},null,2));console.log(JSON.stringify({width,cases:results.length,failures:results.filter(r=>r.regions.some(p=>p.minimumContrast<p.threshold)).map(r=>({theme:r.theme,scheme:r.scheme,contrast:r.regions.map(p=>p.minimumContrast)})),errors}));await browser?.close();await server.close();}
