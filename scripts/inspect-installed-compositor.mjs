import {chromium} from 'playwright-core';

// Read-only, bounded local diagnostic. Prints geometry and compositor reasons,
// never UI text, provider payloads, cookies or credentials. Navigate natively.
const browser = await chromium.connectOverCDP('http://127.0.0.1:9337',{timeout:10000});
let session;
try {
  const matches = browser.contexts().flatMap(context=>context.pages()).filter(page=>page.url().startsWith('file:')&&page.url().endsWith('/dist-release/renderer/shell.html'));
  if(matches.length!==1)throw new Error('Expected one installed WallTouch shell');
  const page = matches[0];session = await page.context().newCDPSession(page);
  const layers = new Map();let events = 0;
  session.on('LayerTree.layerTreeDidChange',event=>{events++;for(const layer of event.layers??[])layers.set(layer.layerId,layer);});
  await session.send('LayerTree.enable');
  console.log('Layer observer ready; observing for 35 seconds.');
  await new Promise(resolve=>setTimeout(resolve,35000));
  const result=[];
  for(const layer of layers.values()){
    let reasons,element;
    try {reasons=await session.send('LayerTree.compositingReasons',{layerId:layer.layerId});}catch{reasons={unavailable:true};}
    if(layer.backendNodeId)try{
      const {node}=await session.send('DOM.describeNode',{backendNodeId:layer.backendNodeId});
      const attrs=new Map();for(let i=0;i<(node.attributes?.length??0);i+=2)attrs.set(node.attributes[i],node.attributes[i+1]);
      element={tag:node.nodeName,class:attrs.get('class'),scene:attrs.get('data-scene-id'),themeLayer:attrs.get('data-theme-layer')};
    }catch{element={detached:true};}
    result.push({id:layer.layerId,parent:layer.parentLayerId,width:layer.width,height:layer.height,drawsContent:layer.drawsContent,paintCount:layer.paintCount,element,reasons});
  }
  // Historical union, not a simultaneous layer count. Reasons are queried at
  // the end, so layers detached during observation may no longer have reasons.
  console.log(JSON.stringify({events,historicalUnion:true,layers:result},null,2));
}finally{await session?.detach();await browser.close();}
