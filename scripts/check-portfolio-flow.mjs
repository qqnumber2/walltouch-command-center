import assert from 'node:assert/strict';
import {mkdir, writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import react from '@vitejs/plugin-react';
import {createServer} from 'vite';
import {chromium} from 'playwright-core';

const root=resolve(import.meta.dirname,'..'), output=resolve(root,'artifacts/portfolio-flow');
const html=`<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="icon" href="data:,"></head><body><div id="root"></div><script type="module">
import React from 'react';import {createRoot} from 'react-dom/client';
import '/src/renderer/shared/interaction/interaction.css';import '/src/renderer/shell/styles.css';
import {PortraitShell} from '/src/renderer/shell/app/PortraitShell.tsx';
import {PortfolioRoute} from '/src/renderer/shell/destinations/PortfolioRoute.tsx';
import {todayProofSnapshot,todayProofNow} from '/src/renderer/shell/today/TodayProofFixture.ts';
const query=new URLSearchParams(location.search),theme=query.get('theme');
window.portfolioProbe={connects:0,refreshes:0};
function App(){const [connected,setConnected]=React.useState(false);
 const snapshot=structuredClone(todayProofSnapshot);snapshot.settings.visualTheme=theme;snapshot.settings.colorScheme=theme==='deep-space'?'night':'day';
 const portfolio=connected?{value:12500,buyingPower:1250,assetClassValues:[{assetClass:'Stocks',value:12500}],change:null,changePercent:null,currency:'USD',asOf:'2026-09-09T12:00:00.000Z'}:null;
 return React.createElement(PortraitShell,{now:todayProofNow,snapshot,active:'robinhood',news:{items:[],updatedAt:null},recipes:[],orientation:'portrait',qualificationDiagnosticsEnabled:false,onNavigate:async()=>{},moduleContent:React.createElement(PortfolioRoute,{portfolio,locale:'en-US',connection:{state:connected?'live':'disconnected',updatedAt:null},accountLabel:connected?'•••• 0000':null,onConnect:async()=>{window.portfolioProbe.connects++;setConnected(true)},onRefresh:async()=>{window.portfolioProbe.refreshes++}})});
}createRoot(document.getElementById('root')).render(React.createElement(App));
</script></body></html>`;
const server=await createServer({root,configFile:false,plugins:[react()],optimizeDeps:{include:['react','react-dom/client']},server:{host:'127.0.0.1',port:0,watch:null,hmr:false},appType:'custom'});
server.middlewares.use(async(req,res,next)=>{if(!req.url?.startsWith('/__portfolio-flow'))return next();res.setHeader('Content-Type','text/html');res.end(await server.transformIndexHtml(req.url,html));});
let browser,verdict='FAIL';const results=[],errors=[],external=[];
try {
 await mkdir(output,{recursive:true});await server.listen();const origin=new URL(server.resolvedUrls.local[0]).origin;
 browser=await chromium.launch({channel:'msedge',headless:true});const context=await browser.newContext({serviceWorkers:'block'});
 await context.route('**/*',async route=>{const url=new URL(route.request().url());if(url.origin===origin||url.protocol==='data:')return route.continue();external.push(url.origin+url.pathname);await route.abort();});
 const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));
 for(const theme of ['open-house','colorful','deep-space'])for(const width of [720,1440]){
  await page.setViewportSize({width,height:width*16/9});await page.goto(origin+'/__portfolio-flow?theme='+theme,{waitUntil:'domcontentloaded',timeout:60000});
  const connect=page.getByRole('button',{name:'Connect Robinhood — opens browser'});await connect.waitFor();
  assert.equal(await page.evaluate(()=>window.portfolioProbe.connects),0,'Mount must not authorize');
  const bounds=await connect.boundingBox();assert(bounds&&bounds.height>=56&&bounds.x>=0&&bounds.x+bounds.width<=width,'Connect must be touch-sized and fit');
  const colors=await connect.evaluate(button=>{const swatch=document.createElement('span');swatch.style.color='var(--wt-onPrimary)';button.append(swatch);const expected=getComputedStyle(swatch).color;swatch.remove();return {actual:getComputedStyle(button).color,expected};});
  assert.equal(colors.actual,colors.expected,'Connect text must use the selected theme primary foreground');
  await page.screenshot({path:resolve(output,theme+'-'+width+'-connect.png')});await connect.click();
  await page.getByText('$12,500.00',{exact:true}).first().waitFor();const refresh=page.getByRole('button',{name:'Refresh portfolio'});await refresh.click();
  assert(await page.locator('.today-portfolio-copy strong').evaluate(el=>parseFloat(getComputedStyle(el).fontSize))>=32,'Portfolio total must be a readable headline, not body text');
  assert.deepEqual(await page.evaluate(()=>window.portfolioProbe),{connects:1,refreshes:1});
  await page.screenshot({path:resolve(output,theme+'-'+width+'-connected.png')});results.push({theme,width,bounds});
 }
 assert.deepEqual(errors,[]);assert.deepEqual(external,[]);verdict='PASS';
}finally{await writeFile(resolve(output,'results.json'),JSON.stringify({verdict,results,errors,external},null,2));console.log(JSON.stringify({verdict,cases:results.length,errors,external}));await browser?.close();await server.close();}
