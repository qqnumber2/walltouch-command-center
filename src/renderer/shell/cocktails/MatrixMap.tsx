import {memo,useLayoutEffect,useRef,useState,type CSSProperties,type PointerEvent} from "react";
import {Plus,Minus,Maximize,Check} from "lucide-react";
import {Art} from "./Art";
import {allDrinks,atlas,locations,routes,drinkSpot,rings,ringFor,type Ring,type Spot} from "./atlas";
import {families,measure,stocked,type Result,type Bar} from "./model";

type Point={x:number;y:number};
export type Camera=Point & {z:number};
export const home:Camera={x:0,y:0,z:1};

export function zoomAt(c:Camera,p:Point,scale:number){
 const z=Math.min(8,Math.max(1,c.z*scale));
 return {z,x:p.x-(p.x-c.x)*z/c.z,y:p.y-(p.y-c.y)*z/c.z};
}

interface Props {
 results:Result[];
 ring?:Ring;
 chooseRing:(r:Ring)=>void;
 active?:Result;
 focus?:string;
 bar:Bar;
 cam:Camera;
 move:(c:Camera)=>void;
 explore:(name:string)=>void;
 open:(d:Result)=>void;
}

function connection(a:Spot,b:Spot,rx:number,ry:number) {
 const dx=b.x-a.x,dy=b.y-a.y;
 const k=(a.x*b.y-a.y*b.x>0?1:-1)*.12;
 return `M${a.x*rx} ${a.y*ry} Q${(a.x+dx/2+dy*k)*rx} ${(a.y+dy/2-dx*k)*ry} ${b.x*rx} ${b.y*ry}`;
}

const lineKey={
 required:{label:"Required",color:"#ffdb78",dash:undefined},
 garnish:{label:"Optional garnish",color:"#dccfa7",dash:"2 8"},
 stocked:{label:"In My Bar",color:"#91fba6",dash:undefined},
 missing:{label:"Missing",color:"#ffb749",dash:"10 7"}
};

type TreeProps=Pick<Props,"results"|"ring"|"active"|"focus"|"bar">&{rx:number;ry:number};

// Panning translates this entire layer. Its paths and labels are recalculated
// only for zoom, inventory, selection or a different set of matches.
const Tree=memo(function Tree({results,ring,active,focus,bar,rx,ry}:TreeProps){
 const matches=new Map(results.map(d=>[d.id,d]));
 const drinks=allDrinks.map(d=>active?.id===d.id?active:matches.get(d.id)??d);
 const visibleDrinks=new Map(drinks.map(d=>[d.id,d]));
 const selected=active?.id??focus;
 const filtered=!!ring||!!selected||results.length<allDrinks.length;
 const linked=new Set<string>();
 const used=new Set<string>();
 const paths=[];
 const lit=[];
 const size=Math.min(rx,ry);
 const unit=Math.max(54,72/window.devicePixelRatio);
 const clamp=(value:number,lo:number,hi:number)=>Math.max(lo,Math.min(hi,value));

 for(const drink of drinks){
   const end=drinkSpot(drink);
   const match=matches.has(drink.id);
   for(const {key,primary,exact,garnish} of routes(drink)){
     const start=locations.get(key);
     if(!start)continue;
     const focusPath=focus&&(key===focus||(!locations.has(focus)&&families[focus]?.includes(key)&&(exact||garnish)));
     const relevant=!ring&&(active?active.id===drink.id&&(exact||garnish)
       :focus?match&&focusPath:filtered&&match&&primary);
     if(match)used.add(key);
     if(relevant){linked.add(key);linked.add(drink.id)}
     if(!relevant&&!primary&&!exact&&!garnish)continue;
     const known=active&&exact&&bar.initialized;
     const style=garnish?lineKey.garnish:!known?lineKey.required:stocked(key,bar.stock)?lineKey.stocked:lineKey.missing;
     const line=connection(start,end,rx,ry);
     const width=relevant?clamp(size*.0048,2.6,4.5):primary?clamp(size*.003,1.45,2.7):1.1;
     const id=drink.id+"/"+key;
     if(relevant)lit.push(<g key={id} data-link={key} data-drink={drink.id}>
       <path d={line} stroke="#06111d" strokeWidth={width+4}/>
       <path d={line} className="lit" stroke={style.color} strokeWidth={width}
         strokeDasharray={style.dash}/>
     </g>);
     else paths.push(<path key={id} d={line} stroke={start.color} strokeWidth={width}
       strokeDasharray={garnish?style.dash:undefined}
       opacity={ring ? .06 : filtered?(primary?.22:.05):primary?.85:.25}/>);
   }
 }
 const emphasized=ring??(active&&ringFor(active.f));
 // Keep the entire map mounted when the legend changes.
 return <>
 <svg className="cm-network" width="1" height="1" aria-hidden="true" fill="none" strokeLinecap="round">
   <g stroke="#83a3b7" opacity=".28">
     {[.12,.188,.255,.357,.432,.566,.635,.7,.815,.878,.936,1.08,1.2,1.35].map((r,i)=>
       <ellipse key={r} rx={rx*r} ry={ry*r} strokeDasharray={i%2?"":"1 6"} strokeWidth={i%2?1:2}/>)}
     {Array.from({length:32},(_,i)=>{
       const a=i*Math.PI/16;
       return <line key={i} x1={rx*.11*Math.sin(a)} y1={ry*.11*Math.cos(a)}
         x2={rx*1.45*Math.sin(a)} y2={ry*1.45*Math.cos(a)} opacity=".5"/>;
     })}
   </g>
   {rings.map(r=><ellipse key={r.index} rx={rx*r.radius} ry={ry*r.radius} stroke={r.color}
      opacity={emphasized?(emphasized===r ? .9 : .13):filtered ? .27 : .55} strokeWidth={emphasized===r?2.8:1.8}/>)}
   {paths}{lit}
 </svg>
 {atlas.map(base=>{
   const d=visibleDrinks.get(base.key);
   const n=d?drinkSpot(d):base;
   const hub=n.kind==="hub",minor=n.kind==="ingredient";
   const chosen=selected===n.key;
   const connected=ring?!!d&&matches.has(d.id)&&ringFor(d.f)===ring:linked.has(n.key);
   const highlight=chosen||connected;
   const dim=filtered&&!highlight&&(!!ring||!!selected||!used.has(n.key));
   const required=active?.f.parts.find(([key])=>key===n.key);
   const garnish=!d&&active&&connected&&!required;
   const known=!!required&&bar.initialized;
   const have=known&&stocked(n.key,bar.stock);
   const color=known?(have?"#98f9a7":"#ffbe54"):highlight?(ring?.color??"#ffda79"):n.color;
   const compact=size<410;
   const s=clamp(size*(hub?.125:d?.094:minor?.065:.085),highlight?(compact?34:43):hub?26:14,hub?130:d?104:86);
   const label=!d||highlight||(!dim&&size>=490);
   const fs=clamp(size*(hub?.024:minor?.019:.021),highlight?(compact?10:13):size<265?6:7,hub?22:19);
   const width=clamp(size*(minor?.123:.141),highlight?(compact?54:84):38,148);
   const status=garnish?"Garnish":required?measure(required[1],bar.metric):undefined;
   const title=[n.name,status,known?(have?"In My Bar":"Needed"):null].filter(Boolean).join(" · ");
   const target=Math.max(s,Math.min(unit,size*(hub?.17:d?.14:.105)));
   return <button key={n.key} type="button" aria-label={n.name} title={title} aria-pressed={chosen}
     data-key={n.key} data-ring={d?ringFor(d.f).label:undefined} data-connected={connected} data-label={label}
     className={["cm-node",n.kind,highlight?"chosen":"",dim?"faded":""].join(" ")}
     style={{left:n.x*rx,top:n.y*ry,width:target,height:target,"--icon":s+"px","--tone":color,
       "--fs":fs+"px","--lw":width+"px"} as CSSProperties}>
     <span className="cm-medal">
       <Art name={n.name} drink={d}/>
       <span className="cm-nlabel">{n.name}{status&&<small>{status}</small>}</span>
       {known&&<b>{have?<Check/>:<Plus/>}</b>}
     </span>
   </button>;
 })}
 </>;
});

export function MatrixMap({results,ring,chooseRing,active,focus,bar,cam:saved,move,explore,open}:Props){
 const root=useRef<HTMLDivElement>(null);
 const [size,setSize]=useState({w:800,h:900});
 const points=useRef(new Map<number,Point>()), start=useRef<Point|null>(null);
 const current=useRef(saved);
 const {w,h}=size;
 const inset=Math.max(38,Math.min(85,Math.min(w,h)*.066));
 const rx=Math.max(100,Math.min(w/2-inset,(h/2-inset)*1.48));
 const ry=Math.max(100,Math.min(h/2-inset,rx*1.48));
 // Store offsets in map units so opening the recipe panel or rotating the
 // display keeps the same world point at the center, including at 800%.
 const cam={x:saved.x*rx,y:saved.y*ry,z:saved.z};
 useLayoutEffect(()=>{current.current=cam});
 const locate=(key:string)=>{
   const d=active?.id===key?active:results.find(item=>item.id===key);
   return d?drinkSpot(d):locations.get(key);
 };
 const anchor=locate(active?.id??focus??"");
 const pivot=anchor?{x:anchor.x*rx*cam.z+cam.x,y:anchor.y*ry*cam.z+cam.y}:{x:0,y:0};
 if(Math.abs(pivot.x)>w/2||Math.abs(pivot.y)>h/2){pivot.x=0;pivot.y=0}
 const constrain=(c:Camera)=>{
   const cap=(v:number,r:number)=>Math.max(-r*c.z,Math.min(r*c.z,v));
   const next=c.z<=1.00001?home:{z:c.z,x:cap(c.x,rx),y:cap(c.y,ry)};
   current.current=next;
   move({x:next.x/rx,y:next.y/ry,z:next.z});
 };
 const wheel=useRef((e:WheelEvent)=>{void e});
 useLayoutEffect(()=>{
   wheel.current=e=>{
     e.preventDefault();
     const b=root.current!.getBoundingClientRect();
     constrain(zoomAt(current.current,{x:e.clientX-b.left-w/2,y:e.clientY-b.top-h/2},Math.exp(-e.deltaY*.002)));
   };
 });
 useLayoutEffect(()=>{
   const el=root.current!;
   const observer=new ResizeObserver(()=>setSize({w:el.clientWidth,h:el.clientHeight}));
   const onWheel=(e:WheelEvent)=>wheel.current(e);
   observer.observe(el);el.addEventListener("wheel",onWheel,{passive:false});
   return ()=>{observer.disconnect();el.removeEventListener("wheel",onWheel)};
 },[]);
 function pos(e:PointerEvent){
   const b=root.current!.getBoundingClientRect();
   return {x:e.clientX-b.left-w/2,y:e.clientY-b.top-h/2};
 }
 function drag(e:PointerEvent){
   const prev=points.current.get(e.pointerId);if(!prev)return;
   const p=pos(e),other=[...points.current.entries()].find(([k])=>k!==e.pointerId)?.[1];
   if(!other&&start.current&&Math.hypot(p.x-start.current.x,p.y-start.current.y)<7)return;
   start.current=null;
   points.current.set(e.pointerId,p);
   let c=current.current;
   if(other){
     const dist=(a:Point)=>Math.hypot(other.x-a.x,other.y-a.y);
     c=zoomAt(c,{x:(other.x+prev.x)/2,y:(other.y+prev.y)/2},dist(p)/Math.max(1,dist(prev)));
   }
   constrain({...c,x:c.x+(p.x-prev.x)/(other?2:1),y:c.y+(p.y-prev.y)/(other?2:1)});
 }
 return <div className="cm-scene">
 <div ref={root} role="group" aria-label="Cocktail map" className="cm-map" tabIndex={0}
 onKeyDown={e=>{
   const d=({ArrowLeft:[65,0],ArrowRight:[-65,0],ArrowDown:[0,65],ArrowUp:[0,-65]} as Record<string,number[]>)[e.key];
   if(d){e.preventDefault();constrain({...cam,x:cam.x+d[0],y:cam.y+d[1]})}
 }}
 onPointerDown={e=>{
   if(e.button!==0)return;
   const p=pos(e);points.current.set(e.pointerId,p);start.current=points.current.size===1?p:null;
   (e.target as Element).setPointerCapture(e.pointerId);
 }}
 onPointerMove={drag} onPointerUp={e=>{points.current.delete(e.pointerId)}}
 onPointerCancel={e=>{start.current=null;points.current.delete(e.pointerId)}}
 onFocus={e=>{
   if(!e.target.matches(":focus-visible"))return;
   const n=locate(e.target.dataset.key??"");if(!n)return;
   if(Math.abs(n.x*rx*cam.z+cam.x)>w/2-55||Math.abs(n.y*ry*cam.z+cam.y)>h/2-65)
     constrain({...cam,x:-n.x*rx*cam.z,y:-n.y*ry*cam.z});
 }}
 onClick={e=>{
   if(e.detail&&!start.current)return;
   const k=(e.target as Element).closest("button")?.dataset.key;
   if(!k)return;
   const d=results.find(item=>item.id===k)??allDrinks.find(item=>item.id===k);
   if(d)open(d);else explore(k);
 }}>
   <div className="cm-world" style={{transform:`translate3d(${cam.x}px,${cam.y}px,0)`}}>
    <Tree results={results} ring={ring} active={active} focus={focus} bar={bar} rx={rx*cam.z} ry={ry*cam.z}/>
   </div>
 </div>
 <div className="cm-ring-key" role="group" aria-label="Required ingredients per cocktail">
   {rings.map(r=><button type="button" key={r.index} data-current={!!active&&ringFor(active.f)===r}
     aria-pressed={ring===r} onClick={()=>chooseRing(r)} aria-label={r.label+" ingredients"}
     style={{"--ring":r.color} as CSSProperties}>
     <svg width="26" height="26" viewBox="0 0 28 28" fill="none" aria-hidden="true">
       {rings.map(k=><circle key={k.index} cx="14" cy="14" r={4+k.index*4} stroke={k===r?r.color:"#627480"} strokeWidth={k===r?2.7:1}/>)}
     </svg>
     <span><b>{r.label}</b> ingredients</span>
   </button>)}
 </div>
 <div className="cm-line-key" role="group" aria-label="Connection lines">
   {Object.values(lineKey).map(({label,color,dash})=><span key={label}>
     <svg width="36" height="8" aria-hidden="true"><path d="M2 4H34" strokeLinecap="round"
       stroke={color} strokeWidth="3" strokeDasharray={dash}/></svg>{label}
   </span>)}
 </div>
 <div className="cm-zoom">
   <button aria-label="Zoom in" onClick={()=>constrain(zoomAt(cam,pivot,1.3))}><Plus/></button>
   <button aria-label="Zoom out" onClick={()=>constrain(zoomAt(cam,pivot,1/1.3))}><Minus/></button>
   <button aria-label="Fit map" onClick={()=>constrain(home)}><Maximize/></button>
   <output aria-label="Zoom">{Math.round(cam.z*100)}%</output>
 </div>
 </div>;
}
