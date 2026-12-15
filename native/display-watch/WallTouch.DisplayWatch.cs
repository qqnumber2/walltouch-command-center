using System;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

internal static class Program
{
    private const uint WM_POWERBROADCAST = 0x0218;
    private const uint PBT_POWERSETTINGCHANGE = 0x8013;
    private const uint WM_CLOSE = 0x0010;
    private const uint WM_DESTROY = 0x0002;
    private const uint WM_SYSCOMMAND = 0x0112;
    private const uint SC_MONITORPOWER = 0xF170;
    private const uint SMTO_ABORTIFHUNG = 0x0002;
    private const int DEVICE_NOTIFY_WINDOW_HANDLE = 0;

    // Windows SDK: GUID_SESSION_DISPLAY_STATUS and GUID_CONSOLE_DISPLAY_STATE.
    private static readonly Guid GUID_SESSION_DISPLAY_STATUS = new Guid("2B84C20E-AD23-4ddf-93DB-05FFBD7EFCA5");
    private static readonly Guid GUID_CONSOLE_DISPLAY_STATE = new Guid("6FE69556-704A-47A0-8F24-C28D936FDA47");
    private static readonly object OutputGate = new object();
    private static readonly WndProc WindowProcedure = HandleWindowMessage;
    private static StreamWriter output;
    private static IntPtr windowHandle;
    private static long sequence;
    private static Timer heartbeat;

    private delegate IntPtr WndProc(IntPtr hWnd, uint message, IntPtr wParam, IntPtr lParam);

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    private struct WNDCLASSEX
    {
        public uint cbSize;
        public uint style;
        public WndProc lpfnWndProc;
        public int cbClsExtra;
        public int cbWndExtra;
        public IntPtr hInstance;
        public IntPtr hIcon;
        public IntPtr hCursor;
        public IntPtr hbrBackground;
        public string lpszMenuName;
        public string lpszClassName;
        public IntPtr hIconSm;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct POWERBROADCAST_SETTING
    {
        public Guid PowerSetting;
        public uint DataLength;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct MSG
    {
        public IntPtr hwnd;
        public uint message;
        public IntPtr wParam;
        public IntPtr lParam;
        public uint time;
        public int ptX;
        public int ptY;
    }

    [DllImport("user32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    private static extern ushort RegisterClassEx(ref WNDCLASSEX windowClass);

    [DllImport("user32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    private static extern IntPtr CreateWindowEx(uint exStyle, string className, string windowName, uint style,
        int x, int y, int width, int height, IntPtr parent, IntPtr menu, IntPtr instance, IntPtr parameter);

    [DllImport("user32.dll")]
    private static extern IntPtr DefWindowProc(IntPtr hWnd, uint message, IntPtr wParam, IntPtr lParam);

    [DllImport("user32.dll")]
    private static extern bool DestroyWindow(IntPtr hWnd);

    [DllImport("user32.dll")]
    private static extern void PostQuitMessage(int exitCode);

    [DllImport("user32.dll")]
    private static extern bool PostMessage(IntPtr hWnd, uint message, IntPtr wParam, IntPtr lParam);

    [DllImport("user32.dll")]
    private static extern sbyte GetMessage(out MSG message, IntPtr hWnd, uint minimum, uint maximum);

    [DllImport("user32.dll")]
    private static extern bool TranslateMessage(ref MSG message);

    [DllImport("user32.dll")]
    private static extern IntPtr DispatchMessage(ref MSG message);

    [DllImport("user32.dll")]
    private static extern IntPtr RegisterPowerSettingNotification(IntPtr recipient, ref Guid powerSettingGuid, int flags);

    [DllImport("user32.dll")]
    private static extern bool UnregisterPowerSettingNotification(IntPtr handle);

    [DllImport("user32.dll", SetLastError = true)]
    private static extern IntPtr SendMessageTimeout(IntPtr hWnd, uint message, IntPtr wParam, IntPtr lParam,
        uint flags, uint timeout, out IntPtr result);

    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)]
    private static extern IntPtr GetModuleHandle(string moduleName);

    private static int Main(string[] args)
    {
        if (args.Length != 0) return 64;
        output = new StreamWriter(Console.OpenStandardOutput(), new UTF8Encoding(false));
        output.AutoFlush = true;

        const string className = "WallTouch.DisplayWatch.MessageWindow.v1";
        IntPtr instance = GetModuleHandle(null);
        WNDCLASSEX windowClass = new WNDCLASSEX();
        windowClass.cbSize = (uint)Marshal.SizeOf(typeof(WNDCLASSEX));
        windowClass.lpfnWndProc = WindowProcedure;
        windowClass.hInstance = instance;
        windowClass.lpszClassName = className;
        if (RegisterClassEx(ref windowClass) == 0) return 65;

        windowHandle = CreateWindowEx(0, className, className, 0, 0, 0, 0, 0, new IntPtr(-3), IntPtr.Zero, instance, IntPtr.Zero);
        if (windowHandle == IntPtr.Zero) return 66;

        Guid sessionGuid = GUID_SESSION_DISPLAY_STATUS;
        Guid consoleGuid = GUID_CONSOLE_DISPLAY_STATE;
        IntPtr sessionRegistration = RegisterPowerSettingNotification(windowHandle, ref sessionGuid, DEVICE_NOTIFY_WINDOW_HANDLE);
        IntPtr consoleRegistration = RegisterPowerSettingNotification(windowHandle, ref consoleGuid, DEVICE_NOTIFY_WINDOW_HANDLE);
        if (sessionRegistration == IntPtr.Zero || consoleRegistration == IntPtr.Zero) return 67;

        EmitReady();
        Thread inputThread = new Thread(ReadCommands);
        inputThread.IsBackground = true;
        inputThread.Name = "WallTouch.DisplayWatch.Commands";
        inputThread.Start();
        heartbeat = new Timer(delegate { EmitHeartbeat(); }, null, 5000, 5000);

        MSG message;
        while (GetMessage(out message, IntPtr.Zero, 0, 0) > 0)
        {
            TranslateMessage(ref message);
            DispatchMessage(ref message);
        }

        heartbeat.Dispose();
        UnregisterPowerSettingNotification(sessionRegistration);
        UnregisterPowerSettingNotification(consoleRegistration);
        return 0;
    }

    private static void ReadCommands()
    {
        string line;
        while ((line = Console.In.ReadLine()) != null)
        {
            if (line == "OFF")
            {
                IntPtr ignored;
                SendMessageTimeout(new IntPtr(0xffff), WM_SYSCOMMAND, new IntPtr(SC_MONITORPOWER), new IntPtr(2),
                    SMTO_ABORTIFHUNG, 500, out ignored);
                EmitAcknowledgement("OFF");
            }
            else if (line == "STOP")
            {
                EmitAcknowledgement("STOP");
                PostMessage(windowHandle, WM_CLOSE, IntPtr.Zero, IntPtr.Zero);
                return;
            }
            else
            {
                Environment.Exit(64);
            }
        }
        PostMessage(windowHandle, WM_CLOSE, IntPtr.Zero, IntPtr.Zero);
    }

    private static IntPtr HandleWindowMessage(IntPtr hWnd, uint message, IntPtr wParam, IntPtr lParam)
    {
        if (message == WM_POWERBROADCAST && (uint)wParam.ToInt64() == PBT_POWERSETTINGCHANGE && lParam != IntPtr.Zero)
        {
            POWERBROADCAST_SETTING setting = (POWERBROADCAST_SETTING)Marshal.PtrToStructure(lParam, typeof(POWERBROADCAST_SETTING));
            if (setting.DataLength == 4 && (setting.PowerSetting == GUID_SESSION_DISPLAY_STATUS || setting.PowerSetting == GUID_CONSOLE_DISPLAY_STATE))
            {
                int value = Marshal.ReadInt32(lParam, Marshal.SizeOf(typeof(POWERBROADCAST_SETTING)));
                if (IsDisplayState(value)) EmitState(setting.PowerSetting == GUID_SESSION_DISPLAY_STATUS ? "session" : "console", value);
            }
            return IntPtr.Zero;
        }
        if (message == WM_CLOSE)
        {
            DestroyWindow(hWnd);
            return IntPtr.Zero;
        }
        if (message == WM_DESTROY)
        {
            PostQuitMessage(0);
            return IntPtr.Zero;
        }
        return DefWindowProc(hWnd, message, wParam, lParam);
    }

    private static bool IsDisplayState(int value)
    {
        return value == 0 || value == 1 || value == 2;
    }

    private static void EmitReady()
    {
        lock (OutputGate)
        {
            output.WriteLine("{\"version\":1,\"type\":\"ready\",\"sequence\":" + (++sequence) + "}");
        }
    }

    private static void EmitState(string source, int value)
    {
        lock (OutputGate)
        {
            output.WriteLine("{\"version\":1,\"type\":\"state\",\"sequence\":" + (++sequence) + ",\"source\":\"" + source + "\",\"value\":" + value + "}");
        }
    }

    private static void EmitHeartbeat()
    {
        lock (OutputGate)
        {
            output.WriteLine("{\"version\":1,\"type\":\"heartbeat\",\"sequence\":" + (++sequence) + "}");
        }
    }

    private static void EmitAcknowledgement(string command)
    {
        lock (OutputGate)
        {
            output.WriteLine("{\"version\":1,\"type\":\"ack\",\"sequence\":" + (++sequence) + ",\"command\":\"" + command + "\"}");
        }
    }
}
