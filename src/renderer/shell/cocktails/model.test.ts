import {describe,it,expect} from "vitest";
import coverage from "../../../../docs/superpowers/specs/cocktail-matrix/coverage.json";
import {catalog,measure,encodeBar,drinks,select,missing,stocked,readBar,ingredients} from "./model";
import {applicationCatalog} from "../../../shared/applications";
import {moduleUsesShellWindow} from "../../../main/externalDockPolicy";
describe("Cocktail Matrix",()=>{
 it("launches in WallTouch",()=>{
   expect(applicationCatalog.find(x=>String(x.id)==="cocktails")?.route).toBe("cocktails");
   expect(moduleUsesShellWindow({activeModule:"cocktails",photoProvider:"local"})).toBe(true);
 });
 it("reconciles every slot and validates recipes",()=>{
   expect(drinks.map(d=>d.id).sort()).toEqual([...coverage.drinks,...coverage.additionalDrinks].map(d=>d.id).sort());
   expect(select({})).toHaveLength(80);
   const glass=catalog.map(f=>f.glass);
   for(const group of coverage.groups) for(const item of group.entries)expect(group.section==="glass"?glass:ingredients).toContain(item.name);
   for(const item of coverage.additionalIngredients)expect(ingredients).toContain(item.name);
   for(const d of drinks)for(const f of d.versions){
     expect(f.parts.length).toBeGreaterThan(0);expect(f.steps.length).toBeGreaterThan(0);
     expect(f.source).toMatch(/^https?:/);expect(f.glass).toBeTruthy();
     for(const [name,amount] of [...f.parts,...f.garnish]){expect(name).toBeTruthy();expect(amount).toBeTruthy()}
   }
 });
 it("preserves measures, aliases and saved preferences",()=>{
    expect(measure("5/6 fl oz",true)).toBe("24.6 ml");
    expect(measure("Top up",true)).toBe("Top up");
    expect(measure("1 dash",false)).toBe("1 dash");
    expect(select({query:"GIN"}).some(d=>d.name==="Moscow Mule")).toBe(false);
    const bar={stock:["Lime Juice","Dark Rum","unknown-id"],initialized:true,mode:"any" as const,metric:true};
    expect(readBar(encodeBar(bar))).toEqual(bar);
 });
 it("keeps stock separate from exploration and versions",()=>{
   const daiq=drinks.find(d=>d.name==="Daiquiri")!;
   expect(missing(daiq.versions[0],["Light Rum","Lime Juice"])).toEqual(["Simple Syrup"]);
   expect(stocked("Light Rum",["Dark Rum"])).toBe(false);
   expect(select({pins:["Sugar","Simple Syrup"],mode:"all"}).some(d=>d.name==="Daiquiri")).toBe(false);
   expect(select({pins:["Rum","Gin"],mode:"any"}).some(d=>d.name==="Negroni")).toBe(true);
   const found=select({pins:["Rum","Lime Juice"],mode:"all"}).map(d=>d.name);
   expect(found).toEqual(expect.arrayContaining(["Mojito","Daiquiri","Cuba Libre"]));expect(found).not.toContain("Negroni");
   expect(select({query:"pina colada"})[0].name).toBe("Piña Colada");
   expect(select({query:"white rum"}).some(d=>d.name==="Daiquiri")).toBe(true);
   expect(select({pins:["Rum"],availability:"one",stock:["Light Rum","Lime Juice"]}).some(d=>d.name==="Daiquiri")).toBe(true);
   expect(readBar("bad data").stock).toEqual([]);
   for(const name of ingredients)expect(select({pins:[name],garnishes:true}).length,name).toBeGreaterThan(0);
 });
});
