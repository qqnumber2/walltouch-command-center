using System;
using System.IO;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Threading;
public static class JarvisRecorder {
 [StructLayout(LayoutKind.Sequential)] struct Format { public ushort tag,channels; public uint rate,bytes; public ushort align,bits,extra; }
 [StructLayout(LayoutKind.Sequential)] struct Header { public IntPtr data;public uint length,recorded;public IntPtr user;public uint flags,loops;public IntPtr next,reserved; }
 delegate void Callback(IntPtr h,uint msg,IntPtr user,IntPtr header,IntPtr extra);
 [DllImport("winmm.dll")] static extern uint waveInOpen(out IntPtr h,uint device,ref Format fmt,Callback cb,IntPtr instance,uint flags);
 [DllImport("winmm.dll")] static extern uint waveInPrepareHeader(IntPtr h,IntPtr header,uint size);
 [DllImport("winmm.dll")] static extern uint waveInAddBuffer(IntPtr h,IntPtr header,uint size);
 [DllImport("winmm.dll")] static extern uint waveInStart(IntPtr h);
 [DllImport("winmm.dll")] static extern uint waveInReset(IntPtr h);
 [DllImport("winmm.dll")] static extern uint waveInUnprepareHeader(IntPtr h,IntPtr header,uint size);
 [DllImport("winmm.dll")] static extern uint waveInClose(IntPtr h);
 public static bool Record(string path) { return Record(path, false); }
 public static bool Record(string path, bool acknowledge) {
  var fmt=new Format{tag=1,channels=1,rate=16000,bytes=32000,align=2,bits=16,extra=0};
  var gate=new object();var data=new MemoryStream();var headers=new List<IntPtr>();var buffers=new List<IntPtr>();var completed=new Queue<IntPtr>();
  IntPtr handle=IntPtr.Zero;bool stopping=false,heard=false;double quiet=0,elapsed=0;uint size=(uint)Marshal.SizeOf(typeof(Header));
  // WinMM callbacks must not call wave APIs. The recording thread owns processing and requeueing.
  Callback cb=(h,msg,u,p,x)=>{if(msg!=0x3C0)return;lock(gate){if(!stopping)completed.Enqueue(p);}};
  try {
   if(waveInOpen(out handle,0xFFFFFFFF,ref fmt,cb,IntPtr.Zero,0x30000)!=0)throw new Exception("Microphone could not open");
   for(int i=0;i<4;i++){var b=Marshal.AllocHGlobal(3200);var p=Marshal.AllocHGlobal((int)size);buffers.Add(b);headers.Add(p);Marshal.StructureToPtr(new Header{data=b,length=3200},p,false);if(waveInPrepareHeader(handle,p,size)!=0||waveInAddBuffer(handle,p,size)!=0)throw new Exception("Microphone buffer failed");}
   if(waveInStart(handle)!=0)throw new Exception("Microphone could not start");
   if(acknowledge)System.Media.SystemSounds.Asterisk.Play();
   var deadline=DateTime.UtcNow.AddSeconds(18);
   while(DateTime.UtcNow<deadline){
    IntPtr p;lock(gate){p=completed.Count>0?completed.Dequeue():IntPtr.Zero;}
    if(p==IntPtr.Zero){Thread.Sleep(20);continue;}
    var head=(Header)Marshal.PtrToStructure(p,typeof(Header));var bytes=new byte[head.recorded];
    Marshal.Copy(head.data,bytes,0,bytes.Length);data.Write(bytes,0,bytes.Length);
    double power=0;for(int i=0;i+1<bytes.Length;i+=2){double sample=(short)(bytes[i]|(bytes[i+1]<<8));power+=sample*sample;}
    double rms=Math.Sqrt(power/Math.Max(1,bytes.Length/2));double secs=bytes.Length/32000.0;elapsed+=secs;
    if(rms>230){heard=true;quiet=0;}else quiet+=secs;
    if((heard&&quiet>=1.2&&elapsed>=1.5)||(!heard&&elapsed>=7)||elapsed>=15)break;
    if(waveInAddBuffer(handle,p,size)!=0)throw new Exception("Microphone buffer could not restart");
   }
  } finally {
   lock(gate){stopping=true;}if(handle!=IntPtr.Zero){waveInReset(handle);foreach(var p in headers)waveInUnprepareHeader(handle,p,size);waveInClose(handle);}foreach(var p in headers)Marshal.FreeHGlobal(p);foreach(var p in buffers)Marshal.FreeHGlobal(p);GC.KeepAlive(cb);
  }
  if(!heard){data.Dispose();return false;}
  using(var writer=new BinaryWriter(File.Create(path))){var pcm=data.ToArray();writer.Write(System.Text.Encoding.ASCII.GetBytes("RIFF"));writer.Write(36+pcm.Length);writer.Write(System.Text.Encoding.ASCII.GetBytes("WAVEfmt "));writer.Write(16);writer.Write((ushort)1);writer.Write((ushort)1);writer.Write(16000);writer.Write(32000);writer.Write((ushort)2);writer.Write((ushort)16);writer.Write(System.Text.Encoding.ASCII.GetBytes("data"));writer.Write(pcm.Length);writer.Write(pcm);}data.Dispose();return true;
 }
}
