import coverage from "../../../../docs/superpowers/specs/cocktail-matrix/coverage.json";
import {left} from "./left";
import {right} from "./right";
import {extra} from "./extra";
import type {Formula} from "./types";

export const normalize = (s:string)=>s.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/['’]/g,"").replace(/[^a-z0-9]+/g," ").trim();
export const catalog = [...extra,...right,...left];
export const drinks = [...coverage.drinks,...coverage.additionalDrinks].map(({id,name})=>({
 id,name,versions:catalog.filter(f=>f.id===id && f.parts.length && f.steps.length && f.parts.every(([k,v])=>k&&v))
}));
export const ingredients = [...new Set(catalog.flatMap(f=>[...f.parts,...f.garnish].map(p=>p[0])))].sort();
export const families:Record<string,string[]> = {
 Rum:["Light Rum","Dark Rum","Aged Rum","Martinique Rum","Rum"],
 Gin:["Gin","Plymouth Gin","London Gin","Sloe Gin"],
 Whiskey:["Whiskey","Bourbon","Rye Whiskey","Scotch Whiskey","Apple Whiskey"],
 Brandy:["Brandy","Cognac","Apricot Brandy","Apple Brandy","Calvados","Applejack"],
 "Orange Liqueur":["Triple Sec","Cointreau","Curaçao"],
 Vermouth:["Dry Vermouth","Sweet Vermouth"],
 Wine:["Prosecco","Champagne","Lillet Blanc","Dry Vermouth","Sweet Vermouth","Sherry"],
 "Fortified Wine":["Lillet Blanc","Dry Vermouth","Sweet Vermouth","Sherry"],
 Liqueurs:["Cointreau","Curaçao","Triple Sec","Amaretto","Coffee Liqueur","Creme de Cacao","Green Chartreuse","Benedictine","Drambuie","Licor 43","Maraschino Liqueur","Sloe Gin","Apricot Brandy","Campari","Aperol"],
 Mixers:[...coverage.groups.filter(g=>g.section==="mixer").flatMap(g=>g.entries.map(e=>e.name)),"Ginger Beer","Grapefruit Soda","Espresso","Agave Nectar","Demerara Syrup","Cream of Coconut","Orgeat","Rich Simple Syrup","Water"],
 Bitters:ingredients.filter(i=>i.includes("Bitters")),
};
export const library=[...new Set([...Object.keys(families),...ingredients])].sort();
const aliases:Record<string,string>={
 "Light Rum":"white rum blanco rum","Club Soda":"soda water sparkling water","Tonic":"tonic water","Coffee Liqueur":"kahlua","Bourbon":"bourbon whiskey whisky","Rye Whiskey":"rye whisky","Scotch Whiskey":"scotch whisky","Simple Syrup":"sugar syrup","Triple Sec":"orange liqueur","Sweet Vermouth":"red vermouth","Licor 43":"licor cuarenta y tres","Curaçao":"orange curacao", "Gin and Tonic":"g t gin tonic"
};
export function matches(name:string,q:string){
 const n=normalize(q);
 return !n||normalize(name+" "+(aliases[name]??"")).includes(n);
}
export function stocked(name:string,stock:string[]){
 return stock.includes(name)||!!families[name]?.some(x=>x!=="Sloe Gin"&&x!=="Apricot Brandy"&&stock.includes(x));
}
function requiredIngredients(f:Formula) {
 return [...new Set(f.parts.map(([name])=>name))];
}
export const requiredCount=(f:Formula)=>requiredIngredients(f).length;
export function missing(f:Formula,stock:string[]){
 return requiredIngredients(f).filter(n=>!stocked(n,stock));
}
export function contains(f:Formula,item:string,garnishes=false){
 const keys=f.parts.map(p=>p[0]);
 if(garnishes)keys.push(...f.garnish.map(p=>p[0]));
 return keys.some(k=>item===k||families[item]?.includes(k));
}
export type Filter={pins?:string[];mode?:"any"|"all";query?:string;stock?:string[];availability?:"all"|"ready"|"one";garnishes?:boolean;focus?:string;preferred?:Record<string,number>};
export function select({pins=[],mode="all",query="",stock=[],availability="all",garnishes=false,focus,preferred={}}:Filter){
 const family=query&&Object.keys(families).find(k=>normalize(k)===normalize(query));
 return drinks.flatMap(d=>{
  const versions=d.versions.filter(f=>{
    const test=(p:string)=>contains(f,p,garnishes);
    if(focus&&!contains(f,focus,true))return false;
    if(pins.length&&!(mode==="any"?pins.some(test):pins.every(test)))return false;
    if(availability!=="all"&&missing(f,stock).length!==(availability==="one"?1:0))return false;
    return matches(d.name,query)||matches(f.glass,query)||(family?contains(f,family,true):[...f.parts,...f.garnish].some(([part])=>matches(part,query)));
  });
  if(!versions.length)return [];
  const pref=d.versions[preferred[d.id]??0];
  const f=versions.includes(pref)?pref:versions.includes(d.versions[0])?d.versions[0]:versions.sort((a,b)=>missing(a,stock).length-missing(b,stock).length)[0];
  return [{...d,f,missing:missing(f,stock)}];
 }).sort((a,b)=>a.name.localeCompare(b.name));
}
export type Result=ReturnType<typeof select>[number];
export const barKey="walltouch-cocktail-bar-v1";
export interface Bar {stock:string[];initialized:boolean;mode:"any"|"all";metric:boolean}
const ids=new Map([...coverage.groups.filter(g=>g.section!=="glass").flatMap(g=>g.entries),...coverage.additionalIngredients].map(e=>[e.name,e.id]));
export const stockId=(name:string)=>ids.get(name)??"ingredient:"+normalize(name).replaceAll(" ","-");
export function readBar(raw:string|null):Bar{
 try{
  const v=JSON.parse(raw??"null");
  if(v?.v===1&&Array.isArray(v.stock)&&v.stock.every((x:unknown)=>typeof x==="string")){
   return {stock:v.stock.map((key:string)=>ingredients.find(n=>stockId(n)===key)??key),initialized:!!v.initialized,mode:v.mode==="any"?"any":"all",metric:!!v.metric};
  }
 }catch{/* A corrupt preference must not prevent browsing. */}
 return {stock:[],initialized:false,mode:"all",metric:false};
}
export function encodeBar(bar:Bar){
 return JSON.stringify({...bar,v:1,stock:bar.stock.map(n=>ingredients.includes(n)?stockId(n):n)});
}
export function measure(amount:string,metric:boolean){
 const m=/^(\d+(?:\.\d+|\/\d+)?) (?:fl )?(oz|ml)$/i.exec(amount.trim());
 if(!m)return amount;
 const [num,den=1]=m[1].split("/").map(Number);
 if(!den)return amount;
 const ml=num/den*(m[2].toLowerCase()==="ml"?1:29.5735295625);
 if(!metric&&m[1].includes("/")&&m[2]==="oz")return m[1]+" oz";
 if(metric)return +(ml.toFixed(1))+" ml";
 const oz=ml/29.5735295625;
 const frac=["","⅛","¼","⅜","½","⅝","¾","⅞"];
 const eighths=Math.round(oz*8);
 if(eighths>0&&Math.abs(oz-eighths/8)<0.02)return (Math.floor(eighths/8)||"")+frac[eighths%8]+" oz";
 return +oz.toFixed(2)+" oz";
}
