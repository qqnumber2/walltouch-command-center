import './world-themes';
import { initialVoiceState, type VoiceRequest, type VoiceState } from '../../src/shared/voice';
const listeners=new Set<(state:VoiceState)=>void>();
let finish: ((state: VoiceState)=>void)|null=null;
const voiceProbe={requests:[] as VoiceRequest[], transcript:'Pause music', confidence:.98, reject:false};
Object.assign(window,{voiceProbe});
Object.assign(window.wallTouch!,{
 onVoiceState:(listener:(state:VoiceState)=>void)=>{listeners.add(listener);return()=>listeners.delete(listener);},
 voice:async(request:VoiceRequest)=>{
  voiceProbe.requests.push(request);
  if(request.action==='stop'){finish?.({...initialVoiceState});finish=null;listeners.forEach(l=>l(initialVoiceState));return initialVoiceState;}
  if(request.action==='wake') {listeners.forEach(l=>l({...initialVoiceState,phase:'wake'}));return new Promise<VoiceState>(resolve=>{finish=resolve;});}
  if(request.action==='listen'){listeners.forEach(l=>l({...initialVoiceState,phase:'listening'}));const state={...initialVoiceState,transcript:voiceProbe.transcript,confidence:voiceProbe.confidence,error:voiceProbe.reject?'Test microphone disconnected':''};listeners.forEach(l=>l(state));return state;}
  return initialVoiceState;
 }
});
