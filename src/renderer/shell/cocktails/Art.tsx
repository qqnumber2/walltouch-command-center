import type {CSSProperties} from "react";
import type {Result} from "./model";
import art from "./art.png";
import produce from "./produce.png";

function index(name:string,drink?:Result){
 if(drink){
  if(/Espresso|Carajillo|Alexander/.test(name)) return 15;
  if(/Negroni|Sazerac|Manhattan|Spritz|Boulevard/.test(name))return 12;
  if(/Colada|Punch|Mai Tai|Sunrise/.test(name))return 11;
  if(/Mojito|Julep|Collins|Paloma|Fizz|Gin and Tonic|Rickey|Buck|Highball/.test(name))return 9;
  if(/Libre|Mule|Horse/.test(name))return 10;
  if(/Old-Fashioned|Sour|Smash|Rusty/.test(name)||drink.f.glass==="Old-Fashioned")return 14;
  return /Margarita|Daiquiri|Gimlet|Last Word|Lemon|Sidecar|White Lady|French 75/.test(name)?8:13;
 }
 if(/Calvados|Benedictine|Drambuie|Licor 43|Creme de Cacao/.test(name))return 3;
 if(/Vermouth|Lillet Blanc|Sherry/.test(name))return 28;
 if(/Liqueur|Curaçao|Triple Sec|Cointreau/.test(name))return 5;
 if(/Rum/.test(name))return 0;
 if(/Gin/.test(name)&&!name.startsWith("Ginger"))return 1;
 if(/Tequila|Chartreuse/.test(name))return 2;
 if(/Bourbon|Whiskey|Brandy|Applejack|Cognac|Amaretto/.test(name))return 3;
 if(/Vodka|Absinthe/.test(name))return 4;
 if(/Bitters|Campari|Aperol/.test(name))return 5;
 if(/Grenadine|Raspberry/.test(name))return 31;
 if(/Syrup|Agave|Orgeat|Honey/.test(name))return 6;
 if(/Lime/.test(name))return 7;
 if(/Orange/.test(name))return 17;
 if(/Grapefruit/.test(name))return 18;
 if(/Pineapple/.test(name))return 19;
 if(/Lemon|Sour Mix/.test(name))return 16;
 if(/Mint/.test(name))return 20;
 if(/Olive/.test(name))return 21;
 if(/Cherry/.test(name))return 22;
 if(/Coconut/.test(name))return 23;
 if(/Soda|Water|Tonic|Ginger/.test(name))return 24;
 if(/Cola/.test(name))return 25;
 if(/Sugar|Salt/.test(name))return 26;
 if(/Egg/.test(name))return 27;
 if(/Champagne|Prosecco/.test(name))return 28;
 if(/Coffee|Espresso/.test(name))return 29;
 return 30;
}
export function Art({name,drink}:{name:string;drink?:Result}){
 if(!drink&&name==="Nutmeg")return <svg className="cm-art" viewBox="0 0 48 48" aria-hidden="true">
   <g transform="rotate(33 24 24)" stroke="#532a15" strokeWidth="2" strokeLinecap="round">
     <ellipse cx="24" cy="24" rx="14" ry="18" fill="#b96230" stroke="#ffce82"/>
     <ellipse cx="24" cy="23" rx="11" ry="15" fill="#edaf6e"/>
     <path fill="none" d="M20 10q8 9 2 16t2 11m6-24-4 7 5 6-3 8M15 22l4-2-2-5m-1 13 3 4"/>
   </g>
 </svg>;
 if(!drink&&name==="Cream")return <svg className="cm-art" viewBox="0 0 48 48" aria-hidden="true">
   <g stroke="#fff2c6" strokeWidth="2.5" strokeLinejoin="round">
     <path d="M30 18q15-3 11 8-2 6-11 6" fill="none"/>
     <path fill="#e9c790" d="M6 12l9 1 2-5h12v9c0 5 6 7 6 15 0 10-26 10-26 0 0-8 6-10 6-15z"/>
     <path fill="#fffbea" d="M15 24h15l3 8q-10 9-22 0z"/>
   </g>
 </svg>;
 const i=index(name,drink),x=i%4,y=Math.floor((i%16)/4);
 const style:CSSProperties={backgroundImage:"url("+(i<16?art:produce)+")",backgroundSize:i<16?"400% 400%":"560% 560%",backgroundPosition:i<16?x*100/3+"% "+y*100/3+"%":[5.54,34.86,63.88,94.46][x]+"% "+[6.70,34.08,63.01,92.23][y]+"%"};
 return <span className="cm-art" aria-hidden="true" style={style}/>;
}
