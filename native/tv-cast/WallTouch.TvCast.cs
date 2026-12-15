using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Windows.Automation;

// Fixed-purpose helper: no caller-provided device names, URLs, UI selectors or display modes.
internal static class Program
{
    const string Tv = "[TV] Samsung Q90 Series (85)";
    // Windows reports the TV's Wi-Fi Direct interface here, not its HDMI connector or EDID label.
    const string TvAdapter = @"\\?\SWD#WiFiDirect#46:5C:E9:E0:08:6E#Miracast#{5b45201d-f2f2-4f3b-85bb-30ff1f953599}";
    const string TvDevnode = @"SWD\WIFIDIRECT\46:5C:E9:E0:08:6E#MIRACAST";
    const string Manual = "Open Windows Cast, select Samsung Q90 and choose Extend.";
    const uint QueryAllPaths = 1, QueryActivePaths = 2, PathActive = 1;
    const uint InvalidMode = 0xffffffff, SourceModeKind = 1, TargetModeKind = 2;
    const uint SuppliedConfig = 0x20, ValidateConfig = 0x40, ApplyConfig = 0x80;
    const uint Miracast = 15, Unrotated = 1, UnknownTechnology = 0xffffffff;
    static volatile bool cancelled;

    [StructLayout(LayoutKind.Sequential)] struct Rect { public int Left, Top, Right, Bottom; }
    [StructLayout(LayoutKind.Sequential)] struct Luid { public uint Low; public int High; }
    [StructLayout(LayoutKind.Sequential)] struct Point { public int X, Y; }
    [StructLayout(LayoutKind.Sequential)] struct Ratio { public uint Numerator, Denominator; }
    [StructLayout(LayoutKind.Sequential)] struct PathSource
    {
        public Luid Adapter;
        public uint Id, ModeIndex, Status;
    }
    [StructLayout(LayoutKind.Sequential)] struct PathTarget
    {
        public Luid Adapter;
        public uint Id, ModeIndex, Technology, Rotation, Scaling;
        public Ratio RefreshRate;
        public uint ScanLineOrdering;
        public int Available;
        public uint Status;
    }
    [StructLayout(LayoutKind.Sequential)] struct DisplayPath
    {
        public PathSource Source;
        public PathTarget Target;
        public uint Flags;
    }
    [StructLayout(LayoutKind.Sequential)] struct SourceMode
    {
        public uint Width, Height, PixelFormat;
        public Point Position;
    }
    // DISPLAYCONFIG_MODE_INFO has a 48-byte union (the largest member is DISPLAYCONFIG_TARGET_MODE).
    // Retain that entire union verbatim so the snapshot can be applied without reselecting wall timing.
    [StructLayout(LayoutKind.Explicit, Size = 64)] struct Mode
    {
        [FieldOffset(0)] public uint Kind;
        [FieldOffset(4)] public uint Id;
        [FieldOffset(8)] public Luid Adapter;
        [FieldOffset(16)] public SourceMode Source;
        [FieldOffset(16)] public ulong Data0;
        [FieldOffset(24)] public ulong Data1;
        [FieldOffset(32)] public ulong Data2;
        [FieldOffset(40)] public ulong Data3;
        [FieldOffset(48)] public ulong Data4;
        [FieldOffset(56)] public ulong Data5;
    }
    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)] struct TargetName
    {
        public uint Kind, Size;
        public Luid Adapter;
        public uint Id, Flags, Technology;
        public ushort EdidManufacturer, EdidProduct;
        public uint ConnectorInstance;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 64)] public string FriendlyName;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 128)] public string DevicePath;
    }

    [StructLayout(LayoutKind.Sequential)] struct TargetBaseType
    {
        public uint Kind, Size;
        public Luid Adapter;
        public uint Id, Technology;
    }
    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)] struct AdapterName
    {
        public uint Kind, Size;
        public Luid Adapter;
        public uint Id;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 128)] public string DevicePath;
    }

    [StructLayout(LayoutKind.Sequential)] struct DevicePropertyKey { public Guid FormatId; public uint PropertyId; }
    [DllImport("cfgmgr32.dll", CharSet = CharSet.Unicode, EntryPoint = "CM_Locate_DevNodeW")]
    static extern uint CM_Locate_DevNode(out uint node, string instanceId, uint flags);
    [DllImport("cfgmgr32.dll", CharSet = CharSet.Unicode, EntryPoint = "CM_Get_DevNode_PropertyW")]
    static extern uint CM_Get_DevNode_Property(uint node, ref DevicePropertyKey key, out uint type, out byte value, ref uint size, uint flags);

    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr hwnd, out uint pid);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr hwnd, StringBuilder text, int length);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr hwnd, StringBuilder text, int length);
    [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr hwnd, out Rect rect);
    [DllImport("user32.dll")] static extern IntPtr SetThreadDpiAwarenessContext(IntPtr context);
    [DllImport("user32.dll")] static extern int GetDisplayConfigBufferSizes(uint flags, out uint pathCount, out uint modeCount);
    [DllImport("user32.dll")] static extern int QueryDisplayConfig(uint flags, ref uint pathCount, [Out] DisplayPath[] paths, ref uint modeCount, [Out] Mode[] modes, IntPtr topology);
    [DllImport("user32.dll")] static extern int SetDisplayConfig(uint pathCount, [In] DisplayPath[] paths, uint modeCount, [In] Mode[] modes, uint flags);
    [DllImport("user32.dll")] static extern int DisplayConfigGetDeviceInfo(ref TargetName target);
    [DllImport("user32.dll")] static extern int DisplayConfigGetDeviceInfo(ref TargetBaseType target);
    [DllImport("user32.dll")] static extern int DisplayConfigGetDeviceInfo(ref AdapterName adapter);

    sealed class Configuration
    {
        public readonly DisplayPath[] Paths;
        public readonly Mode[] Modes;
        public Configuration(DisplayPath[] paths, Mode[] modes) { Paths = paths; Modes = modes; }
    }

    static Configuration ReadConfiguration(uint flags)
    {
        for (int attempt = 0; attempt < 3; attempt++) {
            uint pathCount, modeCount;
            if (GetDisplayConfigBufferSizes(flags, out pathCount, out modeCount) != 0 || pathCount == 0 || pathCount > 1024 || modeCount > 4096) break;
            var paths = new DisplayPath[pathCount];
            var modes = new Mode[modeCount];
            int result = QueryDisplayConfig(flags, ref pathCount, paths, ref modeCount, modes, IntPtr.Zero);
            if (result == 122) continue; // Configuration changed between size and query.
            if (result != 0) break;
            Array.Resize(ref paths, (int)pathCount);
            Array.Resize(ref modes, (int)modeCount);
            return new Configuration(paths, modes);
        }
        return null;
    }

    static TargetName ReadName(PathTarget path)
    {
        var name = new TargetName { Kind = 2, Size = (uint)Marshal.SizeOf(typeof(TargetName)), Adapter = path.Adapter, Id = path.Id };
        return DisplayConfigGetDeviceInfo(ref name) == 0 ? name : default(TargetName);
    }

    static uint ReadBaseTechnology(PathTarget path)
    {
        // QueryDisplayConfig's output technology may describe the connector inside a wireless sink.
        // GET_TARGET_BASE_TYPE identifies Miracast even when that connector reports HDMI.
        var target = new TargetBaseType { Kind = 6, Size = (uint)Marshal.SizeOf(typeof(TargetBaseType)), Adapter = path.Adapter, Id = path.Id };
        return DisplayConfigGetDeviceInfo(ref target) == 0 ? target.Technology : UnknownTechnology;
    }

    static string ReadAdapterPath(PathTarget path)
    {
        var adapter = new AdapterName { Kind = 4, Size = (uint)Marshal.SizeOf(typeof(AdapterName)), Adapter = path.Adapter };
        return DisplayConfigGetDeviceInfo(ref adapter) == 0 ? adapter.DevicePath : null;
    }

    static bool SameAdapter(Luid a, Luid b) { return a.Low == b.Low && a.High == b.High; }
    static bool SameSource(PathSource a, PathSource b) { return a.Id == b.Id && SameAdapter(a.Adapter, b.Adapter); }
    static bool SameTarget(PathTarget a, PathTarget b) { return a.Id == b.Id && SameAdapter(a.Adapter, b.Adapter); }
    static bool SameText(string a, string b) { return String.Equals(a, b, StringComparison.Ordinal); }
    static bool SameDevicePath(string a, string b) { return !String.IsNullOrEmpty(a) && String.Equals(a, b, StringComparison.OrdinalIgnoreCase); }

    static bool ReadPathMode(Configuration config, DisplayPath path, out SourceMode source)
    {
        source = default(SourceMode);
        if (path.Source.ModeIndex >= config.Modes.Length || path.Target.ModeIndex >= config.Modes.Length) return false;
        var sm = config.Modes[path.Source.ModeIndex];
        var tm = config.Modes[path.Target.ModeIndex];
        if (sm.Kind != SourceModeKind || sm.Id != path.Source.Id || !SameAdapter(sm.Adapter, path.Source.Adapter) ||
            tm.Kind != TargetModeKind || tm.Id != path.Target.Id || !SameAdapter(tm.Adapter, path.Target.Adapter)) return false;
        source = sm.Source;
        return source.Width > 0 && source.Height > 0;
    }

    // CCD modes are stored before rotation; the active desktop dimensions are not.
    static bool QuarterTurn(uint rotation) { return rotation == 2 || rotation == 4; }
    static uint Width(SourceMode mode, uint rotation) { return QuarterTurn(rotation) ? mode.Height : mode.Width; }
    static uint Height(SourceMode mode, uint rotation) { return QuarterTurn(rotation) ? mode.Width : mode.Height; }

    static bool ReadWall(Configuration config, out SourceMode mode, out string wallDevice)
    {
        mode = default(SourceMode);
        wallDevice = null;
        if (config == null || config.Paths.Length != 1) return false;
        var wall = config.Paths[0];
        var technology = ReadBaseTechnology(wall.Target);
        if (technology == Miracast || technology == UnknownTechnology || !ReadPathMode(config, wall, out mode) ||
            mode.Position.X != 0 || mode.Position.Y != 0 || Height(mode, wall.Target.Rotation) <= Width(mode, wall.Target.Rotation)) return false;
        wallDevice = ReadName(wall.Target).DevicePath;
        return !String.IsNullOrEmpty(wallDevice);
    }

    static bool WallUnchanged(Configuration current, DisplayPath wall, SourceMode wallMode, string wallDevice)
    {
        if (current == null) return false;
        foreach (var path in current.Paths) {
            SourceMode mode;
            if (SameTarget(path.Target, wall.Target) && SameSource(path.Source, wall.Source) &&
                path.Target.Rotation == wall.Target.Rotation && ReadPathMode(current, path, out mode) &&
                mode.Width == wallMode.Width && mode.Height == wallMode.Height && mode.PixelFormat == wallMode.PixelFormat &&
                mode.Position.X == wallMode.Position.X && mode.Position.Y == wallMode.Position.Y &&
                SameDevicePath(ReadName(path.Target).DevicePath, wallDevice)) return true;
        }
        return false;
    }

    static bool IsExactTvTarget(uint baseTechnology, string adapterPath)
    {
        return baseTechnology == Miracast && SameDevicePath(adapterPath, TvAdapter);
    }

    static bool ReadExactTv(Configuration config, DisplayPath wall, out DisplayPath tv)
    {
        tv = default(DisplayPath);
        if (config == null || config.Paths.Length != 2) return false;
        bool foundWall = false, foundTv = false;
        foreach (var path in config.Paths) {
            if (SameTarget(path.Target, wall.Target)) { foundWall = true; continue; }
            if (foundTv || !IsExactTvTarget(ReadBaseTechnology(path.Target), ReadAdapterPath(path.Target))) return false;
            tv = path;
            foundTv = true;
        }
        return foundWall && foundTv;
    }

    static bool IsExtended(Configuration config, DisplayPath wall, SourceMode wallMode, string wallDevice, bool requireWide = false)
    {
        DisplayPath tv;
        SourceMode mode;
        if (!WallUnchanged(config, wall, wallMode, wallDevice) || !ReadExactTv(config, wall, out tv) ||
            SameSource(tv.Source, wall.Source) || !ReadPathMode(config, tv, out mode)) return false;
        var tvWidth = Width(mode, tv.Target.Rotation);
        var tvHeight = Height(mode, tv.Target.Rotation);
        return tvWidth > tvHeight && (!requireWide || (long)tvWidth * 9 == (long)tvHeight * 16) &&
            (mode.Position.X >= (long)Width(wallMode, wall.Target.Rotation) || mode.Position.Y >= (long)Height(wallMode, wall.Target.Rotation) ||
            mode.Position.X + (long)tvWidth <= 0 || mode.Position.Y + (long)tvHeight <= 0);
    }

    static bool Submit(Configuration config, uint action)
    {
        return SetDisplayConfig((uint)config.Paths.Length, config.Paths, (uint)config.Modes.Length, config.Modes, SuppliedConfig | action) == 0;
    }

    static Configuration BuildExtension(Configuration original, DisplayPath tv, uint width, uint height)
    {
        var wall = original.Paths[0];
        var wallMode = original.Modes[wall.Source.ModeIndex].Source;
        var modes = new Mode[original.Modes.Length + 1];
        original.Modes.CopyTo(modes, 0);
        tv.Flags = PathActive;
        tv.Source.ModeIndex = (uint)original.Modes.Length;
        tv.Target.ModeIndex = InvalidMode; // Let Windows choose signal timing for the TV only.
        tv.Target.Rotation = Unrotated;
        tv.Target.Scaling = 128; // DISPLAYCONFIG_SCALING_PREFERRED
        tv.Target.RefreshRate = default(Ratio);
        tv.Target.ScanLineOrdering = 0;
        modes[tv.Source.ModeIndex] = new Mode {
            Kind = SourceModeKind,
            Id = tv.Source.Id,
            Adapter = tv.Source.Adapter,
            Source = new SourceMode {
                Width = width,
                Height = height,
                PixelFormat = wallMode.PixelFormat,
                Position = new Point { X = checked((int)Width(wallMode, wall.Target.Rotation)), Y = 0 }
            }
        };
        return new Configuration(new[] { wall, tv }, modes);
    }

    static bool TryExtend(Configuration original, DisplayPath tv, Stopwatch clock)
    {
        // Duplicate shares the wall's source. Use the same Samsung target on a separate source,
        // validate explicit desktop placement and both original wall modes without SDC_ALLOW_CHANGES.
        var paths = ReadConfiguration(QueryAllPaths);
        if (paths == null) return false;
        var wall = original.Paths[0];
        uint[,] sizes = { { 1920, 1080 }, { 1280, 720 }, { 3840, 2160 } };
        foreach (var possible in paths.Paths) {
            if (!SameTarget(possible.Target, tv.Target) || possible.Target.Available == 0 || SameSource(possible.Source, wall.Source)) continue;
            for (int size = 0; size < sizes.GetLength(0); size++) {
                if (cancelled || clock.ElapsedMilliseconds >= 35000) return false;
                var proposed = BuildExtension(original, possible, sizes[size, 0], sizes[size, 1]);
                if (Submit(proposed, ValidateConfig) && !cancelled && Submit(proposed, ApplyConfig)) return true;
            }
        }
        return false;
    }

    static bool IsCastHostPath(string windows, string file)
    {
        return String.Equals(file, Path.Combine(windows, @"System32\ShellHost.exe"), StringComparison.OrdinalIgnoreCase) ||
            String.Equals(file, Path.Combine(windows, @"SystemApps\ShellExperienceHost_cw5n1h2txyewy\ShellExperienceHost.exe"), StringComparison.OrdinalIgnoreCase);
    }

    static bool IsCastHost(int processId)
    {
        try {
            using (var process = Process.GetProcessById(processId))
                return IsCastHostPath(Environment.GetFolderPath(Environment.SpecialFolder.Windows), process.MainModule.FileName);
        } catch { return false; }
    }

    static bool IsVisibleShellElement(AutomationElement node, int processId)
    {
        return node.Current.ProcessId == processId && !node.Current.IsOffscreen;
    }

    static bool HasCastHeader(AutomationElement window, int processId)
    {
        if (SameText(window.Current.Name, "Cast")) return true;
        var header = new AndCondition(
            new PropertyCondition(AutomationElement.AutomationIdProperty, "DevicesFlowFrameHeaderTitle"),
            new PropertyCondition(AutomationElement.NameProperty, "Cast"));
        var nodes = window.FindAll(TreeScope.Descendants, header);
        return nodes.Count == 1 && IsVisibleShellElement(nodes[0], processId);
    }

    static bool IsObservedCastWindow(string title, string className)
    {
        return SameText(title, "Cast") && SameText(className, "Windows.UI.Core.CoreWindow");
    }

    static AutomationElement FindForegroundCast()
    {
        // Some versions of Windows omit the composited Cast window from the desktop UIA tree.
        // Inspect only the foreground HWND after validating its process, exact title and class.
        var hwnd = GetForegroundWindow();
        if (hwnd == IntPtr.Zero) return null;
        uint pid;
        if (GetWindowThreadProcessId(hwnd, out pid) == 0 || !IsCastHost((int)pid)) return null;
        var name = new StringBuilder(64);
        var className = new StringBuilder(128);
        GetWindowText(hwnd, name, name.Capacity);
        GetClassName(hwnd, className, className.Capacity);
        if (!IsObservedCastWindow(name.ToString(), className.ToString())) return null;
        var window = AutomationElement.FromHandle(hwnd);
        return IsVisibleShellElement(window, (int)pid) && window.Current.ControlType == ControlType.Window &&
            IsObservedCastWindow(window.Current.Name, window.Current.ClassName) ? window : null;
    }

    static List<AutomationElement> FindCastWindows()
    {
        var result = new List<AutomationElement>();
        var foreground = FindForegroundCast();
        if (foreground != null) result.Add(foreground);
        foreach (AutomationElement window in AutomationElement.RootElement.FindAll(TreeScope.Children, Condition.TrueCondition)) {
            var pid = window.Current.ProcessId;
            if (!IsCastHost(pid) || window.Current.IsOffscreen || !HasCastHeader(window, pid)) continue;
            if (!result.Exists(candidate => Automation.Compare(candidate, window))) result.Add(window);
        }
        return result;
    }

    static AutomationElement FindObservedCastFrame(AutomationElement window, int pid)
    {
        if (!IsObservedCastWindow(window.Current.Name, window.Current.ClassName)) return null;
        var frameCondition = new AndCondition(
            new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.Window),
            new PropertyCondition(AutomationElement.AutomationIdProperty, "DevicesFlowFrameRepaint"));
        var frames = window.FindAll(TreeScope.Descendants, frameCondition);
        if (frames.Count != 1 || !IsVisibleShellElement(frames[0], pid)) return null;
        var headingCondition = new AndCondition(
            new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.Text),
            new PropertyCondition(AutomationElement.AutomationIdProperty, "PageTitle"),
            new PropertyCondition(AutomationElement.NameProperty, "Cast"));
        var headings = frames[0].FindAll(TreeScope.Descendants, headingCondition);
        return headings.Count == 1 && IsVisibleShellElement(headings[0], pid) ? frames[0] : null;
    }

    static AutomationElement FindCastList()
    {
        AutomationElement castList = null;
        foreach (var window in FindCastWindows()) {
            var pid = window.Current.ProcessId;
            // The current Cast window uses a generic list identifier. Only accept it within
            // the verified DevicesFlow frame, not elsewhere in the shell.
            var observedFrame = FindObservedCastFrame(window, pid);
            if (observedFrame != null) {
                var observedList = new AndCondition(
                    new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.List),
                    new PropertyCondition(AutomationElement.AutomationIdProperty, "ListViewDevices"));
                foreach (AutomationElement list in observedFrame.FindAll(TreeScope.Descendants, observedList)) {
                    if (!IsVisibleShellElement(list, pid)) continue;
                    if (castList != null) return null;
                    castList = list;
                }
            }
            // Preserve the exact identifiers used by the older DevicesFlow templates.
            var legacyList = new AndCondition(new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.List),
                new OrCondition(new PropertyCondition(AutomationElement.AutomationIdProperty, "ProjectDeviceListView"),
                    new PropertyCondition(AutomationElement.AutomationIdProperty, "ProjectDeviceListNewView")));
            foreach (AutomationElement list in window.FindAll(TreeScope.Descendants, legacyList)) {
                if (!IsVisibleShellElement(list, pid)) continue;
                if (castList != null) return null; // Ambiguous Cast surface.
                castList = list;
            }
        }
        return castList;
    }

    static bool IsDirectListItem(AutomationElement item, AutomationElement list)
    {
        // Control-view presenters may sit between a list and item. Never cross another row or list.
        var parent = TreeWalker.ControlViewWalker.GetParent(item);
        for (int depth = 0; depth < 4 && parent != null; depth++, parent = TreeWalker.ControlViewWalker.GetParent(parent)) {
            if (Automation.Compare(parent, list)) return true;
            if (parent.Current.ControlType == ControlType.List || parent.Current.ControlType == ControlType.ListItem) return false;
        }
        return false;
    }

    static bool IsExactTvRow(AutomationElement item)
    {
        if (SameText(item.Current.Name, Tv)) return true;
        var text = new AndCondition(new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.Text),
            new PropertyCondition(AutomationElement.NameProperty, Tv));
        var labels = item.FindAll(TreeScope.Descendants, text);
        return labels.Count == 1 && IsVisibleShellElement(labels[0], item.Current.ProcessId);
    }

    static AutomationElement FindTvRow()
    {
        var list = FindCastList();
        if (list == null) return null;
        AutomationElement row = null;
        foreach (AutomationElement item in list.FindAll(TreeScope.Descendants, new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.ListItem))) {
            if (!IsVisibleShellElement(item, list.Current.ProcessId) || !IsDirectListItem(item, list) || !IsExactTvRow(item)) continue;
            if (row != null) return null; // More than one exact device: never guess.
            row = item;
        }
        return row;
    }

    static void WatchCancellation()
    {
        try {
            if (!Console.IsInputRedirected) return;
            string input = Console.ReadLine();
            if (input == null || input == "cancel") cancelled = true;
        } catch (IOException) { cancelled = true; }
    }

    static bool Restore(Configuration original, SourceMode mode, string wallDevice)
    {
        for (int attempt = 0; attempt < 3; attempt++) {
            var current = ReadConfiguration(QueryActivePaths);
            if (current == null) { Thread.Sleep(250); continue; }
            var wall = original.Paths[0];
            if (current.Paths.Length == 1) {
                if (!SameTarget(current.Paths[0].Target, wall.Target)) return false;
                if (WallUnchanged(current, wall, mode, wallDevice)) return true;
            } else {
                DisplayPath tv;
                // A different display could have appeared independently while Windows Cast was opening.
                if (!ReadExactTv(current, wall, out tv)) return false;
            }
            if (Submit(original, ValidateConfig)) Submit(original, ApplyConfig);
            Thread.Sleep(250);
        }
        var latest = ReadConfiguration(QueryActivePaths);
        return latest != null && latest.Paths.Length == 1 && WallUnchanged(latest, original.Paths[0], mode, wallDevice);
    }

    static bool ReadWallAndTv(Configuration config, out Configuration wallOnly, out DisplayPath tv, out SourceMode wallMode, out string wallDevice)
    {
        wallOnly = null;
        tv = default(DisplayPath);
        wallMode = default(SourceMode);
        wallDevice = null;
        if (config == null || config.Paths.Length != 2) return false;
        var wall = config.Paths[0]; // QueryDisplayConfig orders the primary desktop path first.
        if (!ReadExactTv(config, wall, out tv) || !ReadPathMode(config, wall, out wallMode)) return false;
        wallOnly = SingleWall(config, wall);
        return ReadWall(wallOnly, out wallMode, out wallDevice);
    }

    static bool RestoreConnected(Configuration original, SourceMode wallMode, string wallDevice, DisplayPath tv)
    {
        var wall = original.Paths[0];
        DisplayPath currentTv;
        var current = ReadConfiguration(QueryActivePaths);
        if (!ReadExactTv(current, wall, out currentTv) || !SameTarget(currentTv.Target, tv.Target)) return false;
        if (!Submit(original, ValidateConfig) || !Submit(original, ApplyConfig)) return false;
        Thread.Sleep(250);
        current = ReadConfiguration(QueryActivePaths);
        return WallUnchanged(current, wall, wallMode, wallDevice) &&
            ReadExactTv(current, wall, out currentTv) && SameTarget(currentTv.Target, tv.Target);
    }

    static int PrepareConnectedTv(Configuration before)
    {
        Configuration originalWall;
        DisplayPath tv;
        SourceMode wallMode;
        string wallDevice;
        if (!ReadWallAndTv(before, out originalWall, out tv, out wallMode, out wallDevice)) {
            Console.Error.WriteLine("Windows could not verify the Samsung Q90 and portrait wall display. " + Manual);
            return 1;
        }
        var wall = originalWall.Paths[0];
        if (IsExtended(before, wall, wallMode, wallDevice, true)) { Console.WriteLine("connected"); return 0; }

        var reader = new Thread(WatchCancellation) { IsBackground = true };
        reader.Start();
        var clock = Stopwatch.StartNew();
        bool applied = false, committed = false, restored = true;
        try {
            if (Submit(before, ValidateConfig) && !cancelled)
                applied = TryExtend(originalWall, tv, clock);
            while (applied && !cancelled && clock.ElapsedMilliseconds < 5000) {
                if (IsExtended(ReadConfiguration(QueryActivePaths), wall, wallMode, wallDevice, true)) {
                    Thread.Sleep(350);
                    if (!cancelled && IsExtended(ReadConfiguration(QueryActivePaths), wall, wallMode, wallDevice, true)) {
                        committed = true;
                        break;
                    }
                }
                Thread.Sleep(250);
            }
        } catch {
            // Apply only a validated layout; the original two-display configuration is available for recovery.
        } finally {
            if (cancelled) committed = false;
            if (applied && !committed) restored = RestoreConnected(before, wallMode, wallDevice, tv);
        }
        if (committed) { Console.WriteLine("connected"); return 0; }
        Console.Error.WriteLine(!restored ? "Windows could not verify the original display layout. Check Windows Display settings." :
            cancelled ? "TV sharing was cancelled." : "Windows could not set a wide Samsung TV picture while preserving the wall display.");
        return 1;
    }

    static int ReadTarget()
    {
        var current = ReadConfiguration(QueryActivePaths);
        Configuration originalWall;
        DisplayPath tv;
        SourceMode wallMode, tvMode;
        string wallDevice;
        if (!ReadWallAndTv(current, out originalWall, out tv, out wallMode, out wallDevice) ||
            !IsExtended(current, originalWall.Paths[0], wallMode, wallDevice) ||
            !ReadPathMode(current, tv, out tvMode)) return 2;
        Console.WriteLine(String.Format(CultureInfo.InvariantCulture, "{{\"x\":{0},\"y\":{1},\"width\":{2},\"height\":{3}}}",
            tvMode.Position.X, tvMode.Position.Y, Width(tvMode, tv.Target.Rotation), Height(tvMode, tv.Target.Rotation)));
        return 0;
    }

    static int Connect()
    {
        var original = ReadConfiguration(QueryActivePaths);
        if (original != null && original.Paths.Length == 2) return PrepareConnectedTv(original);
        SourceMode mode;
        string wallDevice;
        if (!ReadWall(original, out mode, out wallDevice) || !Submit(original, ValidateConfig)) {
            Console.Error.WriteLine("The original portrait display could not be verified. " + Manual);
            return 1;
        }

        var reader = new Thread(WatchCancellation) { IsBackground = true };
        reader.Start();
        var clock = Stopwatch.StartNew();
        var wall = original.Paths[0];
        bool requested = false, committed = false, restored = true, submitted = false;
        string message = "Samsung Q90 was not found in Windows Cast. Turn on the TV and try again. " + Manual;
        try {
            if (!cancelled) using (Process.Start(new ProcessStartInfo("ms-settings-connectabledevices:devicediscovery") { UseShellExecute = true })) { }
            while (clock.ElapsedMilliseconds < 35000) {
                if (cancelled && !requested) break;
                if (!requested) {
                    try {
                        var row = FindTvRow();
                        object pattern;
                        if (row != null && row.Current.IsEnabled && row.TryGetCurrentPattern(InvokePattern.Pattern, out pattern) && !cancelled) {
                            var beforeInvoke = ReadConfiguration(QueryActivePaths);
                            if (beforeInvoke == null || beforeInvoke.Paths.Length != 1 || !WallUnchanged(beforeInvoke, wall, mode, wallDevice)) {
                                message = "The wall display changed before Windows Cast connected. " + Manual;
                                break;
                            }
                            if (cancelled) break;
                            requested = true; // Invoke may throw after the shell has accepted the request.
                            message = "TV approval or connection timed out. Allow this PC on the Samsung Q90 and try again. " + Manual;
                            ((InvokePattern)pattern).Invoke();
                        }
                    } catch (ElementNotAvailableException) { }
                    catch (InvalidOperationException) { if (!requested) throw; }
                }

                if (requested) {
                    var active = ReadConfiguration(QueryActivePaths);
                    DisplayPath tv;
                    if (cancelled) {
                        // Windows may finish a pending handshake after Stop. Keep watching the original
                        // deadline and undo topology changes if the handshake activates a display.
                        if (active == null || active.Paths.Length != 1 || !WallUnchanged(active, wall, mode, wallDevice))
                            restored = Restore(original, mode, wallDevice);
                    } else if (ReadExactTv(active, wall, out tv)) {
                        if (IsExtended(active, wall, mode, wallDevice, true)) {
                            Thread.Sleep(350);
                            if (!cancelled && IsExtended(ReadConfiguration(QueryActivePaths), wall, mode, wallDevice, true)) {
                                committed = true;
                                break;
                            }
                        } else if (!submitted) {
                            submitted = true;
                            if (!TryExtend(original, tv, clock)) {
                                message = "Windows could not extend this TV while preserving the wall display. " + Manual;
                                if (!cancelled) break;
                            }
                        }
                    } else if (active != null && active.Paths.Length != 1) {
                        message = "Windows did not identify the new display as the Samsung Q90. " + Manual;
                        break;
                    }
                }
                Thread.Sleep(250);
            }
        } catch {
            message = "Windows Cast could not safely connect the Samsung Q90. " + Manual;
        } finally {
            if (cancelled) committed = false;
            if (requested && !committed) restored = Restore(original, mode, wallDevice);
        }

        if (committed) { Console.WriteLine("connected"); return 0; }
        if (!restored) message = "Windows could not verify the original portrait settings. Check Windows Display settings.";
        else if (cancelled) message = "TV sharing was cancelled.";
        Console.Error.WriteLine(message);
        return 1;
    }

    static Configuration SingleWall(Configuration current, DisplayPath path)
    {
        var modes = new[] { current.Modes[path.Source.ModeIndex], current.Modes[path.Target.ModeIndex] };
        path.Source.ModeIndex = 0;
        path.Target.ModeIndex = 1;
        return new Configuration(new[] { path }, modes);
    }

    static bool? ReadTvSessionPresent()
    {
        uint node;
        uint result = CM_Locate_DevNode(out node, TvDevnode, 0);
        if (result == 0x0d) return false; // CR_NO_SUCH_DEVNODE
        if (result != 0) return null;
        // A previously connected device can remain installed as a non-present device.
        var key = new DevicePropertyKey { FormatId = new Guid("540b947e-8b40-45bc-a8a2-6a0b894cbda2"), PropertyId = 5 };
        uint type, size = 1;
        byte present;
        result = CM_Get_DevNode_Property(node, ref key, out type, out present, ref size, 0);
        if (result == 0x0d) return false;
        return result == 0 && type == 0x11 && size == 1 ? (bool?)(present != 0) : null;
    }

    static int WaitForDisconnect(Configuration original, SourceMode wallMode, string wallDevice, bool applied)
    {
        var clock = Stopwatch.StartNew();
        var wall = original.Paths[0];
        bool onlyOriginalWall = false, triedRestore = false;
        int absentSamples = 0;
        while (clock.ElapsedMilliseconds < 12000) {
            var current = ReadConfiguration(QueryActivePaths);
            onlyOriginalWall = current != null && current.Paths.Length == 1 &&
                WallUnchanged(current, wall, wallMode, wallDevice);
            if (onlyOriginalWall && ReadTvSessionPresent() == false) {
                if (++absentSamples == 2) { Console.WriteLine("disconnected"); return 0; }
            } else {
                absentSamples = 0;
                if (applied && !triedRestore && current != null && current.Paths.Length == 1 &&
                    SameTarget(current.Paths[0].Target, wall.Target) && !onlyOriginalWall) {
                    triedRestore = true;
                    Restore(original, wallMode, wallDevice);
                }
            }
            if (!applied && cancelled) break;
            Thread.Sleep(250);
        }

        return DisconnectError(onlyOriginalWall ?
            "The TV display was removed, but Windows did not confirm that the wireless connection ended." :
            "Windows could not verify that the Samsung Q90 disconnected with the wall display unchanged.");
    }

    static int Disconnect()
    {
        var before = ReadConfiguration(QueryActivePaths);
        if (before == null) return DisconnectError("Windows could not read the current display layout.");

        var reader = new Thread(WatchCancellation) { IsBackground = true };
        reader.Start();

        SourceMode wallMode;
        string wallDevice;
        if (before.Paths.Length == 1 && ReadWall(before, out wallMode, out wallDevice))
            return WaitForDisconnect(before, wallMode, wallDevice, false);

        Configuration original;
        DisplayPath tv;
        if (!ReadWallAndTv(before, out original, out tv, out wallMode, out wallDevice) ||
            !IsExtended(before, original.Paths[0], wallMode, wallDevice) ||
            ReadTvSessionPresent() != true || !Submit(original, ValidateConfig))
            return DisconnectError("Windows could not isolate the Samsung Q90 and preserve the portrait wall display.");

        var wall = original.Paths[0];
        var latest = ReadConfiguration(QueryActivePaths);
        DisplayPath confirmedTv;
        if (cancelled || !ReadExactTv(latest, wall, out confirmedTv) || !SameTarget(confirmedTv.Target, tv.Target) ||
            !IsExtended(latest, wall, wallMode, wallDevice) || ReadTvSessionPresent() != true)
            return DisconnectError("The display layout changed before the Samsung could disconnect.");

        // CCD applies only the supplied path. With exactly two verified active outputs this
        // removes only the Samsung, and uses the saved source and target modes for the wall.
        if (!Submit(original, ApplyConfig))
            return DisconnectError("Windows could not remove the Samsung Q90 display.");
        return WaitForDisconnect(original, wallMode, wallDevice, true);
    }

    static int DisconnectError(string message)
    {
        Console.Error.WriteLine(message + " Open Windows Cast to disconnect the Samsung Q90.");
        return 1;
    }

    static int Bounds(string arg)
    {
        long id;
        Rect rect;
        if (!long.TryParse(arg, NumberStyles.None, CultureInfo.InvariantCulture, out id) || id <= 0) return 2;
        // GetWindowRect otherwise returns DPI-virtualized coordinates for this helper.
        SetThreadDpiAwarenessContext(new IntPtr(-4)); // PER_MONITOR_AWARE_V2
        if (!GetWindowRect(new IntPtr(id), out rect) || rect.Right <= rect.Left || rect.Bottom <= rect.Top) return 2;
        Console.WriteLine(String.Format(CultureInfo.InvariantCulture, "{{\"x\":{0},\"y\":{1},\"width\":{2},\"height\":{3}}}",
            rect.Left, rect.Top, rect.Right - rect.Left, rect.Bottom - rect.Top));
        return 0;
    }

    [STAThread]
    static int Main(string[] args)
    {
        if (args.Length == 2 && args[0] == "bounds") return Bounds(args[1]);
        if (args.Length != 1) return 2;
        if (args[0] == "connect") return Connect();
        if (args[0] == "disconnect") return Disconnect();
        if (args[0] == "target") return ReadTarget();
        if (args[0] == "probe-cast") {
            try {
                var row = FindTvRow();
                object pattern;
                if (row == null || !row.Current.IsEnabled || !row.TryGetCurrentPattern(InvokePattern.Pattern, out pattern)) return 2;
                Console.WriteLine("matched");
                return 0;
            } catch (ElementNotAvailableException) { return 2; }
        }
        if (args[0] == "probe") {
            var current = ReadConfiguration(QueryActivePaths);
            SourceMode mode;
            string wallDevice;
            if (!ReadWall(current, out mode, out wallDevice) || !Submit(current, ValidateConfig)) return 2;
            var rotation = current.Paths[0].Target.Rotation;
            Console.WriteLine(String.Format(CultureInfo.InvariantCulture, "{{\"width\":{0},\"height\":{1},\"rotation\":{2}}}",
                Width(mode, rotation), Height(mode, rotation), rotation));
            return 0;
        }
        return 2;
    }
}

