import type { Formula } from "./types";
import { contains, families, ingredients, select, requiredCount, type Result } from "./model";

export type Spot = {
  key: string;
  name: string;
  kind: "drink" | "hub" | "mixer" | "ingredient";
  x: number;
  y: number;
  color: string;
};

const spirits = ["Gin","Vodka","Tequila","Rum","Brandy","Whiskey","Bourbon","Rye Whiskey"];
const mixers = ["Dry Vermouth","Orange Juice","London Gin","Club Soda","Lime Juice",
  "Grenadine","Light Rum","Mint","Sugar","Cognac","Lemon Juice","Angostura Bitters",
  "Orange Bitters","Sweet Vermouth","Absinthe"];
const colors = ["#69e0d9","#91d0ff","#c4e985","#ff8668","#e7a0da","#d9aa77","#ffc15b","#f99c51"];
const tint = (key:string) => /Lime|Mint|Olive/.test(key) ? "#bae683" :
  /Rum|Cherry|Campari|Grenadine/.test(key) ? "#ff9074" :
  /Gin|Water|Soda|Tonic/.test(key) ? "#82dce5" :
  /Vermouth|Liqueur|Bitters|Wine/.test(key) ? "#e69dd9" : "#f9cc7e";

const orbit = (r:number, turns:number) => ({
  x:r*Math.sin(2*Math.PI*turns), y:-r*Math.cos(2*Math.PI*turns)
});

// Each cocktail has one primary path for the overview. Selecting it lights
// every actual recipe component, including the exact spirit and garnish.
function branch(d:Result) {
  const first=d.f.parts[0][0];
  if(first==="Absinthe") return "Rye Whiskey";
  if(first==="Amaretto") return "Bourbon";
  if(spirits.includes(first)) return first;
  return spirits.find(k=>families[k]?.includes(first)) ?? first;
}

export function routes(d:Result) {
  const primary=branch(d);
  const parts=new Set(d.f.parts.map(([k])=>k));
  const keys=new Set([...parts,...d.f.garnish.map(([k])=>k),primary]);
  for(const k of spirits) if(contains(d.f,k)) keys.add(k);
  return [...keys].map(key=>({
    key,primary:key===primary,exact:parts.has(key),garnish:!contains(d.f,key)
  }));
}

export const allDrinks=select({});
const rank=(d:Result)=>spirits.indexOf(branch(d));
const ordered=[...allDrinks].sort((a,b)=>rank(a)-rank(b)||a.name.localeCompare(b.name,"en"));

// Reserve one place per possible tier for each cocktail. Switching a version
// can move that drink to its other slot without relocating any neighbors.
export const rings=[
  {index:0,radius:.515,label:"2",position:"Inner",color:"#76e2d3"},
  {index:1,radius:.755,label:"3",position:"Middle",color:"#f5c677"},
  {index:2,radius:1,label:"4+",position:"Outer",color:"#ff997c"}
] as const;

export type Ring = typeof rings[number];

export function ringFor(f:Formula) {
  const count=requiredCount(f);
  return rings[count<=2?0:count===3?1:2];
}

const places=rings.map(ring=>{
  const group=ordered.filter(d=>d.versions.some(f=>ringFor(f)===ring));
  const gin=group.map((d,i)=>branch(d)==="Gin"?i:-1).filter(i=>i>=0);
  const center=gin.length?(gin[0]+gin[gin.length-1])/2:0;
  return new Map(group.map((d,i)=>{
    const turns=(i-center)/group.length+.026+(ring.index-1)*.009;
    const point:Spot={key:d.id,name:d.name,kind:"drink",color:colors[rank(d)]??"#e9addb",...orbit(ring.radius,turns)};
    return [d.id,point];
  }));
});

export function drinkSpot(d:Result):Spot {
  return places[ringFor(d.f).index].get(d.id)!;
}

function layout():Spot[] {
  const spots:Spot[]=[];
  const place=(key:string,kind:Spot["kind"],r:number,t:number,color=tint(key),name=key)=>{
    spots.push({key,name,kind,color,...orbit(r,t)});
  };
  spirits.forEach((k,i)=>place(k,"hub",.188,i/spirits.length+.026,colors[i]));
  place("Simple Syrup","mixer",0,0);
  mixers.forEach((k,i)=>place(k,"mixer",.357,i/mixers.length+.018));

  spots.push(...ordered.map(drinkSpot));

  // Assign minor ingredients to the nearest free socket between tracks.
  // Include all versions, so switching recipes never shifts a neighbor.
  const drinkSpots=new Map(spots.map(s=>[s.key,s]));
  const remaining=ingredients.filter(k=>!spots.some(s=>s.key===k));
  const sockets=[30,remaining.length-30].flatMap((count,row)=>
    Array.from({length:count},(_,i)=>orbit(row?.878:.635,(i+.5)/count))
  );
  const connected=remaining.map(key=>({
    key, drinks:ordered.flatMap(d=>d.versions.some(f=>
      [...f.parts,...f.garnish].some(([k])=>k===key)
    )?[drinkSpots.get(d.id)!]:[])
  })).sort((a,b)=>b.drinks.length-a.drinks.length);
  for(const {key,drinks} of connected){
    const distance=(p:{x:number;y:number})=>drinks.reduce((sum,d)=>sum+Math.hypot(p.x-d.x,p.y-d.y),0);
    sockets.sort((a,b)=>distance(a)-distance(b));
    spots.push({key,name:key,kind:"ingredient",color:tint(key),...sockets.shift()!});
  }
  return spots;
}

export const atlas=layout();
export const locations=new Map(atlas.map(n=>[n.key,n]));
