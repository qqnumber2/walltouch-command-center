import { describe, expect, it } from "vitest";
import { atlas, routes, drinkSpot, allDrinks, ringFor } from "./atlas";
import { ingredients, select } from "./model";

describe("continuous cocktail map", () => {
  it("places the full catalog once in one fixed coordinate system", () => {
    const all = select({});
    expect(atlas.filter(n => n.kind === "drink").map(n=>n.key).sort()).toEqual(all.map(d=>d.id).sort());
    expect(new Set(atlas.map(n=>n.key)).size).toBe(atlas.length);
    for (const name of ingredients) expect(atlas.some(n=>n.key===name)).toBe(true);
    for (const n of atlas) {
      expect(Math.hypot(n.x,n.y)).toBeLessThanOrEqual(1.001);
      for (const m of atlas) if (n !== m && Math.hypot(m.x-n.x,m.y-n.y)<.10) throw Error(n.name+" and "+m.name+" overlap");
    }
  });
  it("groups every recipe by total required ingredients, independent of stock and garnish", () => {
    const counts=[0,0,0];
    for(const drink of allDrinks){
      counts[ringFor(drink.f).index]++;
      for(const f of drink.versions){
        const unique=new Set(f.parts.map(([k])=>k)).size;
        const placed=drinkSpot({...drink,f});
        expect(Math.hypot(placed.x,placed.y),drink.name).toBeCloseTo(unique===2 ? .515 : unique===3 ? .755 : 1);
        for(const n of atlas) if(n.key!==drink.id) expect(Math.hypot(n.x-placed.x,n.y-placed.y)).toBeGreaterThan(.10);
      }
    }
    expect(counts).toEqual([11,30,39]);
    const algonquin=select({pins:["Peach Bitters"]}).find(d=>d.name==="Algonquin")!;
    expect(ringFor(algonquin.f).index).toBe(2);
    const stocked=select({stock:["Light Rum","Cola","Lime Juice"]}).find(d=>d.name==="Cuba Libre")!;
    expect(stocked.missing).toHaveLength(0);
    expect(ringFor(stocked.f).index).toBe(1);
  });
  it("marks optional links separately from required parts in every version", () => {
    const optional=new Map<string,Set<string>>();
    const required=new Set<string>();
    for(const drink of allDrinks) for(const f of drink.versions){
      const paths=routes({...drink,f});
      for(const [key] of f.parts) {
        required.add(key);
        expect(paths.find(p=>p.key===key)?.garnish).toBe(false);
      }
      for(const [key] of f.garnish) {
        // A garnish can also be mixed into the drink, e.g. mint in a Mojito.
        const mixedIn=f.parts.some(([part])=>part===key);
        expect(paths.find(p=>p.key===key)?.garnish).toBe(!mixedIn);
        const ids=optional.get(key)??new Set<string>();
        optional.set(key,ids.add(drink.id));
      }
    }
    const rare=[...optional].filter(([key,ids])=>ids.size<=2&&!required.has(key));
    expect(rare.map(([key])=>key).sort()).toEqual([
      "Brandied Cherry","Coffee Beans","Grapefruit Slice","Lime Wedge","Nutmeg","Olive","Orange Wedge"
    ]);
  });
  it("links every version's parts and garnishes and traces an ingredient back to all matches", () => {
    for(const drink of select({})) for(const f of drink.versions){
      const lines=routes({...drink,f});
      for (const [k] of [...f.parts,...f.garnish]) expect(lines.some(l=>l.key===k)).toBe(true);
    }
    const all=select({});
    const matches=all.filter(d=>routes(d).some(l=>l.key==="Rum"));
    expect(matches.map(d=>d.id)).toEqual(select({focus:"Rum"}).map(d=>d.id));
    expect(matches.map(d=>d.name)).toContain("Daiquiri");
    expect(matches.map(d=>d.name)).not.toContain("Negroni");
  });
});
