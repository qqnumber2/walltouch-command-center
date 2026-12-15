import { createServer } from 'vite';
import react from '@vitejs/plugin-react';
import { chromium } from 'playwright-core';
import { resolve } from 'node:path';

// Isolated synthetic data only. Temporary CSS probes never alter saved settings
// or production styles. Compositor counts are not native-PC performance proof.
const root = resolve(import.meta.dirname, '..');
const html = `<!doctype html><html><head><style>*{box-sizing:border-box}html,body,#root{margin:0;height:100%;}button{font:inherit}</style></head><body><div id="root"></div><script type="module">
import React from 'react';
import {createRoot} from 'react-dom/client';
import '/src/renderer/shared/interaction/interaction.css';
import '/src/renderer/shell/design/portrait.css';
import {PrismTodayComposition} from '/src/renderer/shell/today/compositions/colorful/PrismTodayComposition.tsx';
import {buildTodayViewModel} from '/src/renderer/shell/today/TodayViewModel.ts';
import {todayProofNow,todayProofSnapshot} from '/src/renderer/shell/today/TodayProofFixture.ts';
import {todayMotionState} from '/src/renderer/shell/today/todayMotionState.ts';
const model=buildTodayViewModel({now:todayProofNow,snapshot:todayProofSnapshot});
const interactions={openRoute(){},selectCalendarItem(){},selectTaskItem(){},selectHeadline(){},toggleTask(){}};
const motion=todayMotionState({weather:'partly-cloudy',spotify:{hasCurrentItem:false,playbackState:'stopped'},refresh:'idle'});
createRoot(document.getElementById('root')).render(React.createElement(PrismTodayComposition,{model,interactions,motion}));
</script></body></html>`;
const server = await createServer({root,configFile:false,plugins:[react()],optimizeDeps:{include:['react','react-dom/client']},server:{host:'127.0.0.1',port:0,watch:null,hmr:false},appType:'custom'});
server.middlewares.use(async(request,response,next)=>{
  if(!request.url?.startsWith('/__prism-render-probe'))return next();
  response.setHeader('Content-Type','text/html');
  response.end(await server.transformIndexHtml(request.url,html));
});
let browser,session;
try {
  await server.listen();
  browser=await chromium.launch({channel:'msedge',headless:true});
  const page=await browser.newPage({viewport:{width:1440,height:2560},reducedMotion:'no-preference'});
  page.on('pageerror',error=>{throw error;});
  await page.goto(`${server.resolvedUrls.local[0]}__prism-render-probe`,{timeout:45000});
  await page.locator('.prism-light-violet').waitFor();
  await page.evaluate(()=>document.fonts.ready);
  session=await page.context().newCDPSession(page);
  let layers=[],paintEvents=0,paintArea=0;
  session.on('LayerTree.layerTreeDidChange',event=>{layers=event.layers??[];});
  session.on('LayerTree.layerPainted',event=>{paintEvents++;paintArea+=event.clip.width*event.clip.height;});
  await session.send('LayerTree.enable');
  for(const [name,css] of [
    ['baseline',''],
    ['no-card-blur','.prism-daybook *{backdrop-filter:none!important}'],
    ['lights-over-glass','.prism-daybook>.prism-light-effects{z-index:3}'],
    ['static-lights','.prism-light{animation-play-state:paused!important}']
  ]) {
    await page.evaluate(css=>{document.getElementById('probe-style')?.remove();const style=document.createElement('style');style.id='probe-style';style.textContent=css;document.head.append(style);},css);
    await page.waitForTimeout(500);
    paintEvents=0;paintArea=0;
    const sample=await page.evaluate(()=>new Promise(resolve=>{
      const started=performance.now();let count=0,last=started,maxGap=0;
      function frame(now){count++;maxGap=Math.max(maxGap,now-last);last=now;if(now-started<3000){requestAnimationFrame(frame);return;}resolve({callbacks:count,ms:now-started,maxGap,running:document.getAnimations().filter(a=>a.playState==='running').length});}
      requestAnimationFrame(frame);
    }));
    const summary=[];
    for(const layer of layers) {
      const reasons=await session.send('LayerTree.compositingReasons',{layerId:layer.layerId}).catch(()=>({compositingReasonIds:[]}));
      summary.push({width:layer.width,height:layer.height,drawsContent:layer.drawsContent,reasons:reasons.compositingReasonIds});
    }
    console.log(JSON.stringify({name,...sample,paintEvents,paintArea,layers:summary}));
  }
} finally {await session?.detach();await browser?.close();await server.close();}
