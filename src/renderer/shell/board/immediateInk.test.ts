import { beforeEach, afterEach, expect, it, vi } from "vitest";
import { attachImmediateInk } from "./immediateInk";
let stroke: ReturnType<typeof vi.fn>, clear: ReturnType<typeof vi.fn>, fill: ReturnType<typeof vi.fn>;
let frames: FrameRequestCallback[];
beforeEach(() => {
  stroke=vi.fn();clear=vi.fn();fill=vi.fn();frames=[];
  vi.stubGlobal("requestAnimationFrame", (callback:FrameRequestCallback)=>{frames.push(callback);return frames.length;});
  vi.stubGlobal("cancelAnimationFrame", vi.fn());
  const context=new Proxy({stroke,clearRect:clear,fill}, {get:(target,key)=>key in target?target[key as keyof typeof target]:()=>undefined,set:()=>true});
  vi.spyOn(HTMLCanvasElement.prototype,"getContext").mockReturnValue(context as unknown as CanvasRenderingContext2D);
  vi.spyOn(HTMLElement.prototype,"getBoundingClientRect").mockReturnValue({left:0,top:0,width:500,height:800} as DOMRect);
});
afterEach(()=>{vi.restoreAllMocks();vi.unstubAllGlobals();document.body.replaceChildren();});
function send(target:EventTarget,type:string,id=1,x=50){const e=new Event(type,{bubbles:true});Object.assign(e,{pointerId:id,clientX:x,clientY:60,pointerType:"touch",button:0,pressure:.5});target.dispatchEvent(e);}
function setup(){
 const host=document.createElement("div"),surface=document.createElement("canvas"),overlay=document.createElement("canvas");
 surface.className="excalidraw__canvas interactive";host.append(surface,overlay);document.body.append(host);
 const style={enabled:true,color:"#123456",width:8,opacity:1};
 const stop=attachImmediateInk(host,overlay,()=>style);
 return {host,surface,overlay,style,stop};
}
it("shows initial touch and raw movement before any animation frame; never duplicates fallback movement",()=>{
 const {surface,stop}=setup();send(surface,"pointerdown");expect(fill).toHaveBeenCalled();
 send(surface,"pointerrawupdate");expect(stroke).toHaveBeenCalledTimes(1);
 send(surface,"pointermove");expect(stroke).toHaveBeenCalledTimes(1);
 stop();const n=stroke.mock.calls.length;send(surface,"pointerrawupdate");expect(stroke).toHaveBeenCalledTimes(n);
});
it("ignores tools, clears preview for multiple contacts and never consumes editor input",()=>{
 const {host,surface,style,stop}=setup();const button=document.createElement("button");host.append(button);
 send(button,"pointerdown");send(button,"pointermove");expect(stroke).not.toHaveBeenCalled();send(button,"pointerup");
 send(surface,"pointerdown");send(surface,"pointermove");expect(stroke).toHaveBeenCalledTimes(1);
 send(surface,"pointerdown",2);const n=clear.mock.calls.length;send(surface,"pointermove");expect(stroke).toHaveBeenCalledTimes(1);expect(n).toBeGreaterThan(0);
 send(surface,"pointerup",1);send(surface,"pointerup",2);style.enabled=false;send(surface,"pointerdown");send(surface,"pointermove");expect(stroke).toHaveBeenCalledTimes(1);stop();
});
it("hands completed strokes back to the editor and clears interrupted input immediately",()=>{
 const {surface,stop}=setup();send(surface,"pointerdown");send(surface,"pointermove");send(surface,"pointerup");
 const n=clear.mock.calls.length;expect(frames.length).toBeGreaterThan(0);
 for(let i=0;i<3;i++){const batch=frames.splice(0);batch.forEach(fn=>fn(i*16));}expect(clear.mock.calls.length).toBeGreaterThan(n);
 send(surface,"pointerdown");send(surface,"pointercancel");const after=stroke.mock.calls.length;send(surface,"pointermove");expect(stroke).toHaveBeenCalledTimes(after);stop();
});
it("cancels capture loss and space-pan without painting phantom strokes",()=>{
 const {surface,stop}=setup();send(surface,"pointerdown");send(surface,"pointermove");
 send(surface,"lostpointercapture");const n=stroke.mock.calls.length;send(surface,"pointermove");expect(stroke).toHaveBeenCalledTimes(n);
 window.dispatchEvent(new KeyboardEvent("keydown",{code:"Space"}));send(surface,"pointerdown");send(surface,"pointermove");expect(stroke).toHaveBeenCalledTimes(n);
 send(surface,"pointerup");window.dispatchEvent(new KeyboardEvent("keyup",{code:"Space"}));send(surface,"pointerdown");send(surface,"pointermove");expect(stroke).toHaveBeenCalledTimes(n+1);stop();
});
