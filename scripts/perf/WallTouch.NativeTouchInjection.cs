using System;
using System.IO;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Threading.Tasks;

namespace WallTouch
{
    public static class Authentication
    {
        public static string HmacSha256Hex(string keyHex, string message)
        {
            byte[] key = ParseHex(keyHex);
            byte[] bytes = Encoding.UTF8.GetBytes(message);
            try
            {
                using (HMACSHA256 hmac = new HMACSHA256(key)) return ToHex(hmac.ComputeHash(bytes));
            }
            finally
            {
                Array.Clear(key, 0, key.Length);
                Array.Clear(bytes, 0, bytes.Length);
            }
        }

        public static bool FixedTimeEqualsHex(string left, string right)
        {
            byte[] leftBytes = null;
            byte[] rightBytes = null;
            try
            {
                leftBytes = ParseHex(left);
                rightBytes = ParseHex(right);
            }
            catch
            {
                if (leftBytes != null) Array.Clear(leftBytes, 0, leftBytes.Length);
                if (rightBytes != null) Array.Clear(rightBytes, 0, rightBytes.Length);
                return false;
            }
            try
            {
                if (leftBytes.Length != rightBytes.Length) return false;
                int difference = 0;
                for (int index = 0; index < leftBytes.Length; index++) difference |= leftBytes[index] ^ rightBytes[index];
                return difference == 0;
            }
            finally
            {
                Array.Clear(leftBytes, 0, leftBytes.Length);
                Array.Clear(rightBytes, 0, rightBytes.Length);
            }
        }

        private static byte[] ParseHex(string value)
        {
            if (value == null || value.Length != 64) throw new ArgumentException("Authentication values must contain exactly 32 bytes.");
            byte[] result = new byte[32];
            for (int index = 0; index < result.Length; index++) result[index] = Convert.ToByte(value.Substring(index * 2, 2), 16);
            return result;
        }

        private static string ToHex(byte[] value)
        {
            StringBuilder result = new StringBuilder(value.Length * 2);
            for (int index = 0; index < value.Length; index++) result.Append(value[index].ToString("x2"));
            return result.ToString();
        }
    }

    public static class ContactExecution
    {
        public const uint PointerFlagInRange = 0x00000002;
        public const uint PointerFlagInContact = 0x00000004;
        public const uint PointerFlagDown = 0x00010000;
        public const uint PointerFlagUpdate = 0x00020000;
        public const uint PointerFlagUp = 0x00040000;

        public static void ExecuteTap(int[] activeCoordinates, Task<string> cancellation, Action<int, int, uint> send, Action<int> sleep)
        {
            Execute(activeCoordinates, false, cancellation, send, sleep);
        }

        public static void ExecuteSwipe(int[] activeCoordinates, Task<string> cancellation, Action<int, int, uint> send, Action<int> sleep)
        {
            Execute(activeCoordinates, true, cancellation, send, sleep);
        }

        private static void Execute(int[] activeCoordinates, bool swipe, Task<string> cancellation, Action<int, int, uint> send, Action<int> sleep)
        {
            if (activeCoordinates == null || activeCoordinates.Length != 3) throw new ArgumentException("The active contact buffer must contain exactly three coordinates.");
            if (send == null) throw new ArgumentNullException("send");
            if (sleep == null) throw new ArgumentNullException("sleep");
            bool contactDown = false;
            int currentX = activeCoordinates[0];
            try
            {
                ThrowIfCancelled(cancellation);
                send(currentX, activeCoordinates[2], PointerFlagDown | PointerFlagInRange | PointerFlagInContact);
                contactDown = true;
                ThrowIfCancelled(cancellation);
                if (swipe)
                {
                    for (int step = 1; step <= 5; step++)
                    {
                        currentX = activeCoordinates[0] + (int)Math.Round((activeCoordinates[1] - activeCoordinates[0]) * (step / 5.0));
                        send(currentX, activeCoordinates[2], PointerFlagUpdate | PointerFlagInRange | PointerFlagInContact);
                        sleep(12);
                        ThrowIfCancelled(cancellation);
                    }
                }
            }
            finally
            {
                try
                {
                    if (contactDown) send(currentX, activeCoordinates[2], PointerFlagUp);
                }
                finally
                {
                    Array.Clear(activeCoordinates, 0, activeCoordinates.Length);
                    currentX = 0;
                }
            }
        }

        private static void ThrowIfCancelled(Task<string> cancellation)
        {
            if (cancellation != null && cancellation.IsCompleted)
            {
                if (cancellation.IsFaulted) cancellation.GetAwaiter().GetResult();
                throw new OperationCanceledException("The authenticated input pipe ended while a physical contact was active.");
            }
        }
    }

    public static class NativeTouchInjection
    {
        private const uint PtTouch = 0x00000002;
        private const uint TouchMaskContactArea = 0x00000001;
        private const uint TouchMaskOrientation = 0x00000002;
        private const uint TouchMaskPressure = 0x00000004;

        [StructLayout(LayoutKind.Sequential)] private struct Point { public int X; public int Y; }
        [StructLayout(LayoutKind.Sequential)] private struct Rect { public int Left; public int Top; public int Right; public int Bottom; }
        [StructLayout(LayoutKind.Sequential)] private struct PointerInfo
        {
            public uint pointerType; public uint pointerId; public uint frameId; public uint pointerFlags;
            public IntPtr sourceDevice; public IntPtr hwndTarget; public Point ptPixelLocation; public Point ptHimetricLocation;
            public Point ptPixelLocationRaw; public Point ptHimetricLocationRaw; public uint dwTime; public uint historyCount;
            public int inputData; public uint dwKeyStates; public ulong performanceCount; public uint buttonChangeType;
        }
        [StructLayout(LayoutKind.Sequential)] private struct PointerTouchInfo
        {
            public PointerInfo pointerInfo; public uint touchFlags; public uint touchMask; public Rect rcContact;
            public Rect rcContactRaw; public uint orientation; public uint pressure;
        }

        [DllImport("user32.dll", SetLastError = true)] private static extern bool InitializeTouchInjection(uint maxCount, uint mode);
        [DllImport("user32.dll", SetLastError = true)] private static extern bool InjectTouchInput(uint count, [In] PointerTouchInfo[] contacts);
        private static bool initialized;

        public static void Initialize()
        {
            if (initialized) return;
            if (!InitializeTouchInjection(1, 1)) throw new InvalidOperationException("InitializeTouchInjection failed: " + Marshal.GetLastWin32Error());
            initialized = true;
        }

        public static void Tap(int[] activeCoordinates, Task<string> cancellation)
        {
            ContactExecution.ExecuteTap(activeCoordinates, cancellation, Send, Thread.Sleep);
        }

        public static void Swipe(int[] activeCoordinates, Task<string> cancellation)
        {
            ContactExecution.ExecuteSwipe(activeCoordinates, cancellation, Send, Thread.Sleep);
        }

        private static void Send(int x, int y, uint flags)
        {
            PointerTouchInfo contact = new PointerTouchInfo();
            contact.pointerInfo.pointerType = PtTouch;
            contact.pointerInfo.pointerId = 1;
            contact.pointerInfo.pointerFlags = flags;
            contact.pointerInfo.ptPixelLocation = new Point { X = x, Y = y };
            contact.touchFlags = 0;
            contact.touchMask = TouchMaskContactArea | TouchMaskOrientation | TouchMaskPressure;
            contact.rcContact = new Rect { Left = x - 2, Top = y - 2, Right = x + 2, Bottom = y + 2 };
            contact.orientation = 90;
            contact.pressure = 32000;
            if (!InjectTouchInput(1, new[] { contact })) throw new InvalidOperationException("InjectTouchInput failed: " + Marshal.GetLastWin32Error());
        }
    }

    public static class BoundedUtf8LineReader
    {
        public static async Task<string> ReadAsync(Stream stream, int maximumBytes)
        {
            if (stream == null) throw new ArgumentNullException("stream");
            if (maximumBytes < 1 || maximumBytes > 1048576) throw new ArgumentOutOfRangeException("maximumBytes");
            byte[] one = new byte[1];
            MemoryStream buffer = new MemoryStream(Math.Min(maximumBytes, 4096));
            try
            {
                while (true)
                {
                    int read = await stream.ReadAsync(one, 0, 1).ConfigureAwait(false);
                    if (read == 0)
                    {
                        if (buffer.Length == 0) return null;
                        throw new EndOfStreamException("The authenticated input pipe ended inside a record.");
                    }
                    if (one[0] == 13) throw new InvalidDataException("Input pipe records must use LF framing only.");
                    if (one[0] == 10)
                    {
                        if (buffer.Length == 0) throw new InvalidDataException("Input pipe records cannot be empty.");
                        return new UTF8Encoding(false, true).GetString(buffer.ToArray());
                    }
                    if (buffer.Length >= maximumBytes) throw new InvalidDataException("Input pipe record exceeds its byte limit.");
                    buffer.WriteByte(one[0]);
                }
            }
            finally
            {
                Array.Clear(one, 0, one.Length);
                byte[] retained = buffer.GetBuffer();
                Array.Clear(retained, 0, retained.Length);
                buffer.Dispose();
            }
        }
    }
}
