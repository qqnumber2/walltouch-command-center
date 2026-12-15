/** Windows' built-in monitor configuration API. Handles are released on every path. */
export const ddcBrightnessScript = `
$ErrorActionPreference='Stop'
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class WallTouchMonitor {
  [StructLayout(LayoutKind.Sequential)] public struct Point { public int x; public int y; }
  [StructLayout(LayoutKind.Sequential, CharSet=CharSet.Unicode)] public struct Physical {
    public IntPtr handle;
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst=128)] public string description;
  }
  [DllImport("user32.dll")] static extern IntPtr MonitorFromPoint(Point point, uint flags);
  [DllImport("dxva2.dll", SetLastError=true)] static extern bool GetNumberOfPhysicalMonitorsFromHMONITOR(IntPtr monitor, out uint count);
  [DllImport("dxva2.dll", SetLastError=true)] static extern bool GetPhysicalMonitorsFromHMONITOR(IntPtr monitor, uint count, [Out] Physical[] monitors);
  [DllImport("dxva2.dll", SetLastError=true)] static extern bool DestroyPhysicalMonitors(uint count, Physical[] monitors);
  [DllImport("dxva2.dll", SetLastError=true)] static extern bool GetMonitorBrightness(IntPtr monitor, out uint min, out uint current, out uint max);
  [DllImport("dxva2.dll", SetLastError=true)] static extern bool SetMonitorBrightness(IntPtr monitor, uint brightness);
  public static int Brightness(int requested) {
    IntPtr monitor=MonitorFromPoint(new Point(), 1);
    uint count;
    if(!GetNumberOfPhysicalMonitorsFromHMONITOR(monitor,out count) || count != 1) throw new Exception("No single primary monitor");
    Physical[] physical=new Physical[count];
    if(!GetPhysicalMonitorsFromHMONITOR(monitor,count,physical)) throw new Exception("Monitor unavailable");
    try {
      uint min,current,max;
      if(!GetMonitorBrightness(physical[0].handle,out min,out current,out max) || max<=min) throw new Exception("DDC brightness unsupported");
      if(requested>=0) {
        if(requested<10 || requested>100) throw new Exception("Invalid brightness");
        uint target=min+(uint)Math.Round((max-min)*requested/100.0);
        if(!SetMonitorBrightness(physical[0].handle,target)) throw new Exception("DDC brightness write failed");
        if(!GetMonitorBrightness(physical[0].handle,out min,out current,out max)) throw new Exception("DDC brightness readback failed");
      }
      return (int)Math.Round((current-min)*100.0/(max-min));
    } finally { DestroyPhysicalMonitors(count,physical); }
  }
}
'@
`;
