import {useEffect,useMemo,useRef,useState} from "react";
import {ArrowLeft,Check,ChevronRight,ChevronDown,ChevronUp,List,Network,Search,SlidersHorizontal,Undo2,Wine,X,Plus,Minus,BookOpen} from "lucide-react";
import {ringFor,type Ring} from "./atlas";
import {Art} from "./Art";
import {home,MatrixMap,type Camera} from "./MatrixMap";
import {barKey,families,encodeBar,ingredients,library,matches,measure,missing,requiredCount,readBar,select,stocked,type Bar,type Result,type Filter} from "./model";
import "./cocktails.css";

type Screen="map"|"list"|"bar"|"filters"|"search"|"recipe";
interface View {screen:Screen;cam:Camera;stockOnly?:boolean;ring?:Ring;focus?:string;id?:string;query:string}
const initial:View={screen:"map",cam:home,query:""};
function load(){
 try{return readBar(localStorage.getItem(barKey))}catch{return readBar(null)}
}
export function CocktailMatrix({still=false}:{still?:boolean}){
 const [view,set]=useState(initial), history=useRef<View[]>([]);
 const [bar,update]=useState(load),[undo,saveUndo]=useState<Bar>(),[problem,setProblem]=useState(false);
 const [pins,pin]=useState<string[]>([]),[available,availability]=useState<Filter["availability"]>("all"),[garnishes,include]=useState(false);
 const [preferred,prefer]=useState<Record<string,number>>({});
 const [term,find]=useState(""),[collapsed,collapse]=useState(false);
 const {screen,focus,id,query,cam,ring}=view;
 const filter={pins,mode:bar.mode,query,stock:bar.stock,availability:available,garnishes,focus,preferred};
 const results=useMemo(()=>{
   const found=select({pins,mode:bar.mode,query,stock:bar.stock,availability:available,garnishes,focus,preferred});
   if(bar.initialized)found.sort((a,b)=>a.missing.length-b.missing.length);
   return found;
 },[pins,bar,query,available,garnishes,focus,preferred]);
 const shown=ring?results.filter(d=>ringFor(d.f)===ring):results;
 function chooseRing(next:Ring){
  set({...view,ring:ring===next?undefined:next,focus:undefined,id:undefined});
 }
 const active=results.find(d=>d.id===id)??(id?select({preferred,stock:bar.stock}).find(d=>d.id===id):undefined);
 const map=screen==="map", list=screen==="list", recipe=screen==="recipe", stock=screen==="bar", search=screen==="search";
 function go(next:View){
  history.current=[...history.current.slice(-25),view];set(next);collapse(false);find("");
 }
 function back(){set(history.current.pop()??initial);find("");collapse(false)}
 function clear(){history.current=[];set(initial);pin([]);availability("all");include(false);find("");collapse(false)}
 function commit(next:Bar){
  update(next);try{localStorage.setItem(barKey,encodeBar(next));setProblem(false)}catch{setProblem(true)}
 }
 function toggle(k:string){
  saveUndo(bar);commit({...bar,initialized:true,stock:bar.stock.includes(k)?bar.stock.filter(i=>i!==k):[...bar.stock,k]});
 }
 function selectPin(k:string){pin(pins.includes(k)?pins.filter(i=>i!==k):[...pins,k])}
 function explore(k:string){
  if(map&&focus===k&&!id){back();return}
  go({...initial,focus:k,cam:map?cam:home});
 }
 function open(d:Result){
  prefer({...preferred,[d.id]:d.versions.indexOf(d.f)});
  const related=results.some(item=>item.id===d.id);
  go({...view,ring:undefined,focus:related&&!search?focus:undefined,query:search?term:query,screen:id===d.id||list?"recipe":"map",id:d.id,cam:map?cam:home});
 }
 function panel(next:Screen){
  go({...view,screen:next,stockOnly:next==="bar"&&bar.stock.length>0});
 }
 function showStock(only:boolean){
  set({...view,stockOnly:only});
  find("");
 }
 useEffect(()=>{
  function key(e:KeyboardEvent){if(e.key==="Escape"&&!e.defaultPrevented)back()}
  window.addEventListener("keydown",key);return ()=>window.removeEventListener("keydown",key);
 },[]);
 const issue=problem&&<p role="alert">My Bar changes are only saved for this session.</p>;
 const chosen=active?.f;
 const clusters=[...Object.keys(families),"Absinthe","Tequila","Vodka"];
 const stockOnly=stock&&view.stockOnly;
 const inventory=stockOnly?[...bar.stock].sort((a,b)=>a.localeCompare(b)):ingredients;
 const removed=stockOnly&&undo?.stock.find(k=>!bar.stock.includes(k));
 const choices=(stock?inventory:library).filter(k=>matches(k,term)||(stock&&families[term]?.includes(k)));
 const showHeader=map||list;
 const resetNeeded=!!(pins.length||focus||query||id||available!=="all");
 const title=stock?"My Bar":search?"Explore":recipe?active?.name:"Ingredient filters";
 const stockButton=(k:string)=><button className="cm-stock" aria-label={(bar.stock.includes(k)?"Remove from bar: ":"Add to bar: ")+k} aria-pressed={bar.stock.includes(k)} onClick={()=>toggle(k)}>{bar.stock.includes(k)?<Check/>:<Plus/>}</button>;
 const undoButton=undo&&<button aria-label="Undo stock change" onClick={()=>{commit({...bar,initialized:undo.initialized,stock:undo.stock});saveUndo(undefined);if(!undo.initialized)availability("all")}}><Undo2/>Undo</button>;
 const versions=active&&active.versions.length>1&&<div className="cm-row cm-versions">{active.versions.map((f,i)=><button key={i} aria-pressed={chosen===f} onClick={()=>{prefer({...preferred,[active.id]:i});if(!results.some(d=>d.id===active.id&&d.versions.includes(f))||select({...filter,preferred:{...preferred,[active.id]:i}}).find(d=>d.id===active.id)?.f!==f){pin([]);availability("all");set({...view,query:"",focus:undefined})}}}>{f.version??"Classic"}</button>)}</div>;
 const matchStatus=(d:Result)=>bar.initialized?(d.missing.length?d.missing.length+" needed":"Ready now"):requiredCount(d.f)+" ingredients";
 const row=(d:Result)=><button key={d.id} className="cm-row cm-result" onClick={()=>open(d)}><Art drink={d} name={d.name}/><span><strong>{d.name}</strong><small>{d.f.parts.map(p=>p[0]).join(" · ")}</small>{(query&&matches(d.f.glass,query))&&<small>Glass · {d.f.glass}</small>}{d.f.garnish.some(([k])=>(query&&matches(k,query))||pins.includes(k)||focus===k)&&<small>Garnish · {d.f.garnish.map(p=>p[0]).join(", ")}</small>}</span><em>{matchStatus(d)}</em><ChevronRight/></button>;
 const empty=<div className="cm-empty"><h2>No drinks match</h2><button onClick={clear}>Clear filters</button></div>;
 return <section className="cm" aria-label="Cocktail Matrix" data-still={still} data-touch-effects-exclude>
 {showHeader?<header>
 <div className="cm-title"><i/><h1>Cocktail Matrix</h1><i/></div>
 <div className="cm-row cm-tools">
 <button className="cm-find" onClick={()=>panel("search")} aria-label="Search drinks or ingredients"><Search/><span>{query||"Search drinks or ingredients"}</span></button>
 <button aria-label="Ingredient filters" aria-pressed={pins.length>0||available!=="all"} onClick={()=>panel("filters")}><SlidersHorizontal/>{pins.length||null}</button>
 <button onClick={()=>panel("bar")}><Wine/>My Bar</button>
 <button aria-label={map?"List":"Map"} onClick={()=>set({...view,screen:map?"list":"map"})}>{map?<List/>:<Network/>}{map?"List":"Map"}</button>
 </div>
 {(resetNeeded||list)&&<div className="cm-row cm-crumb">{(id||focus||list)&&<button aria-label="Back" onClick={back}><ArrowLeft/></button>}<strong>{[focus,active?.name,ring&&ring.label+" ingredients",query,...pins,available!=="all"?available==="one"?"Missing one":"Ready now":""].filter(Boolean).join(" › ")||"All cocktails"}</strong><button onClick={()=>set({...view,screen:list?"map":"list"})}>{shown.length} drinks</button>{(resetNeeded||ring)&&<button onClick={clear}>Clear</button>}</div>}
 </header>:<header className="cm-row cm-pagehead"><button aria-label="Back" onClick={back}><ArrowLeft/></button><h1>{title}</h1>{(stock||recipe)&&undoButton}{recipe&&<button onClick={()=>commit({...bar,metric:!bar.metric})}>{bar.metric?"ml":"oz"}</button>}</header>}
 {issue}
 {map&&<div className="cm-body">
 {results.length||active?<MatrixMap results={results} ring={ring} chooseRing={chooseRing} active={active} focus={focus} bar={bar} cam={cam} move={c=>set(v=>({...v,cam:c}))} explore={explore} open={open}/>:empty}
 {active&&chosen?<aside className="cm-summary">
 <div className="cm-row"><Art name={active.name} drink={active}/><div><h2>{active.name}</h2><small>{chosen.glass} · {bar.initialized&&`${requiredCount(chosen)-active.missing.length} of ${requiredCount(chosen)} · `}{matchStatus(active)}</small></div><button className="cm-gold" onClick={()=>panel("recipe")}>View recipe<ChevronRight/></button><button aria-label="Toggle details" onClick={()=>collapse(!collapsed)}>{collapsed?<ChevronUp/>:<ChevronDown/>}</button></div>
 {!collapsed&&<div className="cm-row cm-parts">{chosen.parts.map(([k,a])=><button key={k} className={bar.initialized&&stocked(k,bar.stock)?"have":""} onClick={()=>toggle(k)}>{stocked(k,bar.stock)?<Check/>:<Plus/>}{measure(a,bar.metric)} {k}</button>)}{undoButton}</div>}
 </aside>:focus?<aside className="cm-summary cm-row"><Art name={focus}/><h2>{focus}</h2><button onClick={()=>{selectPin(focus);set(initial)}}>{pins.includes(focus)?"Unpin":"Add filter"}</button><button onClick={()=>{go({...view,screen:"bar",stockOnly:false});find(focus)}}>My Bar</button></aside>:<aside className="cm-intro"><strong aria-live="polite">{shown.length} cocktails</strong><span>{ring?"Tap the same ring again to clear":"Tap to trace a path · Pinch to zoom"}</span><button onClick={()=>panel("search")}>Families<Network/></button></aside>}
 </div>}
 {list&&<div className="cm-scroll" key="list">{shown.length?shown.map(row):empty}</div>}
 {recipe&&active&&chosen&&<article className="cm-scroll cm-recipe" key={id}>
 <div className="cm-row"><Art name={active.name} drink={active}/><div><h2>{chosen.glass} · 1 drink</h2><p>{bar.initialized?missing(chosen,bar.stock).length?"Needed · "+missing(chosen,bar.stock).join(", "):"Ready now":"Use + to mark ingredients in My Bar"}</p></div></div>
 {versions}
 {[chosen.parts,chosen.garnish].map((parts,i)=>parts.length?<div key={i}><h3>{i?"Garnish":"Ingredients"}</h3>{parts.map(([k,a])=><div key={k} className="cm-row cm-component">{stockButton(k)}<button onClick={()=>explore(k)}><Art name={k}/>{k}</button><b>{measure(a,bar.metric)}</b></div>)}</div>:null)}
 <h3>Method</h3><ol>{chosen.steps.map((s,i)=><li key={i}>{s}</li>)}</ol>
 <div className="cm-row"><button onClick={()=>go({...initial,id:active.id,focus,query})}><Network/>Show on map</button><button onClick={()=>panel("bar")}><Wine/>My Bar</button></div>
 <details><summary>Recipe source · {chosen.version??new URL(chosen.source).hostname.replace("www.","")}</summary><p>{chosen.source}</p><p>Collection preview · Recipes are adapted from named sources. Exact matches to the printed chart are still under review.</p></details>
 </article>}
 {(!showHeader&&!recipe)&&<>
 <div className="cm-row cm-search"><Search/><input type="search" aria-label="Search" placeholder={search?"Drink, ingredient or glass":"Find an ingredient"} value={term} onChange={e=>find(e.target.value)}/>{term&&<button aria-label="Clear search" onClick={()=>find("")}><X/></button>}</div>
 {stock&&<>
   <div role="group" aria-label="Bar inventory" className="cm-row cm-options">
     <button aria-pressed={!!stockOnly} onClick={()=>showStock(true)}>In My Bar ({bar.stock.length})</button>
     <button aria-pressed={!stockOnly} onClick={()=>showStock(false)}>All ingredients</button>
   </div>
   <p className="cm-note" role="status">{removed?`${removed} removed. Tap Undo to restore it.`:stockOnly?"Out of something? Tap Remove.":"Tap an ingredient to add it to your bar or remove it."}</p>
 </>}
 {screen==="filters"&&<>
 <div className="cm-row cm-options">{(["all","any"] as const).map(m=><button key={m} aria-pressed={bar.mode===m} onClick={()=>commit({...bar,mode:m})}>Match {m}</button>)}<button aria-pressed={garnishes} onClick={()=>include(!garnishes)}>Include garnishes</button></div>
 <div className="cm-row cm-options">{(["all","ready","one"] as const).map((a,i)=><button key={a} disabled={!bar.initialized&&i>0} aria-pressed={a===available} onClick={()=>availability(a)}>{["All drinks","Ready now","Missing one"][i]}</button>)}</div>
 {!bar.initialized&&<p className="cm-note">Set up My Bar to filter by availability.</p>}
 </>}
 <div className="cm-scroll" key={screen+":"+!!stockOnly+":"+term}>
 {search&&!term&&<><h3>Families &amp; spirits</h3><div className="cm-groups">{clusters.map(k=><button key={k} onClick={()=>explore(k)}>{k} · {select({...filter,focus:k,query:""}).length}</button>)}</div><h3>All ingredients</h3></>}
 {search&&term&&<><h3>Drinks</h3>{select({...filter,focus:undefined,query:term}).map(row)}<h3>Ingredients</h3></>}
 {stockOnly?choices.map(k=><div className="cm-row cm-option cm-on-hand" key={k}>
   <Art name={k}/><span>{k}</span>
   <button aria-label={"Remove from bar: "+k} onClick={()=>toggle(k)}><Minus/>Remove</button>
 </div>):choices.map(k=><button key={k} className="cm-row cm-option" aria-pressed={search?undefined:stock?bar.stock.includes(k):pins.includes(k)} onClick={()=>stock?toggle(k):search?explore(k):selectPin(k)}><Art name={k}/><span>{k}</span>{search?<ChevronRight/>:(stock?bar.stock:pins).includes(k)?<Check/>:<Plus/>}</button>)}
 {!choices.length&&(stockOnly?<div className="cm-empty">
   <p>{bar.stock.length?"Nothing in your bar matches this search.":"Your bar is empty."}</p>
   <button onClick={()=>showStock(false)}>Browse all ingredients</button>
 </div>:<p className="cm-note">No matching ingredients</p>)}
 </div>
 <div className="cm-row cm-actions">{!stock&&<button onClick={clear}>Clear all</button>}{stock?<button className="cm-gold" onClick={back}>Done</button>:<button className="cm-gold" onClick={()=>{set({...initial,screen:"list",query:search?term:query});find("")}}>Show {select({...filter,focus:undefined,query:search?term:query}).length} drinks</button>}</div>
 </>}
 {screen==="recipe"&&!active&&<div role="alert"><BookOpen/>Recipe unavailable</div>}
 </section>;
}
