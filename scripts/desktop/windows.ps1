# Run only on an isolated desktop. The launcher supplies webview client coordinates in CSS pixels.
param([int]$TargetPid, [string]$Title, [int]$TabX, [int]$TabY, [int]$FileX, [int]$FileY, [double]$Scale)
$ErrorActionPreference = 'Stop'

Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

public static class WindowsInput {
    public struct Point { public int X, Y; public Point(int x, int y) { X = x; Y = y; } }
    public struct Rect {
        public int Left, Top, Right, Bottom;
        public override string ToString() => $"({Left},{Top}) {Right-Left}x{Bottom-Top}";
    }
    // The mouse member is the largest member of INPUT's pointer-aligned union.
    public struct Mouse { public int X, Y, Data, Flags, Time; public IntPtr Extra; }
    public struct Input { public int Type; public Mouse Mouse; }

    [DllImport("user32")] static extern IntPtr SetThreadDpiAwarenessContext(IntPtr context);
    [DllImport("user32")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32")] static extern uint GetWindowThreadProcessId(IntPtr window, out int pid);
    [DllImport("user32", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr window, StringBuilder title, int size);
    [DllImport("user32")] static extern uint GetDpiForWindow(IntPtr window);
    [DllImport("user32")] static extern bool GetWindowRect(IntPtr window, out Rect rect);
    [DllImport("user32")] static extern bool ClientToScreen(IntPtr window, ref Point point);
    [DllImport("user32")] static extern bool IsZoomed(IntPtr window);
    [DllImport("user32")] static extern IntPtr WindowFromPoint(Point point);
    [DllImport("user32")] static extern IntPtr GetAncestor(IntPtr window, int flag);
    [DllImport("user32")] static extern bool GetCursorPos(out Point point);
    [DllImport("user32")] static extern bool SetCursorPos(int x, int y);
    [DllImport("user32")] static extern uint SendInput(uint count, ref Input input, int size);
    [DllImport("user32")] static extern IntPtr SendMessageTimeoutW(IntPtr window, uint msg, IntPtr w, IntPtr l, uint flags, uint ms, out IntPtr result);
    [DllImport("user32")] static extern bool SystemParametersInfoW(uint action, uint param, out bool value, uint flags);

    static void Require(bool ok, string message) {
        if (!ok) throw new InvalidOperationException(message);
    }

    static void Button(int flags) {
        var input = new Input { Mouse = new Mouse { Flags = flags } };
        Require(SendInput(1, ref input, Marshal.SizeOf<Input>()) == 1, "SendInput failed");
    }

    public static int Run(int pid, string title, int tabX, int tabY, int fileX, int fileY, double scale) {
        if (!Environment.UserInteractive || !GetCursorPos(out _)) {
            Console.WriteLine("MANUAL: no interactive Windows input desktop; no pointer checks ran.");
            return 77;
        }
        Require(SetThreadDpiAwarenessContext(new IntPtr(-4)) != IntPtr.Zero, "Cannot use physical screen coordinates");
        var window = GetForegroundWindow();
        var text = new StringBuilder(256);
        Require(window != IntPtr.Zero && GetWindowThreadProcessId(window, out int owner) != 0 && owner == pid &&
            GetWindowText(window, text, text.Capacity) > 0 && text.ToString() == title && title == "Vertex UX0",
            "Expected the isolated Vertex UX0 workspace in the foreground");
        uint dpi = GetDpiForWindow(window);
        Console.WriteLine($"Windows input: pid={pid} dpi={dpi} scale={scale}; screen coordinates in physical pixels");
        Require(dpi > 0 && Math.Abs(dpi / 96.0 - scale) < 0.001 && !IsZoomed(window), "Expected restored window at launcher scale");
        int Px(int css) => (int)Math.Round(css * scale);
        void Foreground() => Require(GetForegroundWindow() == window, "Workspace lost foreground");
        bool Owned(Point p) => GetAncestor(WindowFromPoint(p), 2 /* GA_ROOT */) == window;
        Rect Bounds() {
            Foreground();
            Require(GetWindowRect(window, out var r), "Cannot read window bounds");
            return r;
        }
        Point Client(int x, int y) {
            var p = new Point(Px(x), Px(y));
            Require(ClientToScreen(window, ref p), "Cannot locate webview client");
            return p;
        }
        Point Caption() {
            var r = Bounds();
            return new Point((r.Left + r.Right) / 2, r.Top + Px(20));
        }

        const int ClientArea = 1, TitleBar = 2, LeftEdge = 10;
        int Hit(Point p) {
            var packed = new IntPtr((p.Y << 16) | (p.X & 0xffff));
            Require(SendMessageTimeoutW(window, 0x84, IntPtr.Zero, packed, 2, 1000, out var part) != IntPtr.Zero,
                "Native hit test failed");
            return part.ToInt32();
        }
        // A zero-distance gesture is a double-click. WM_NCHITTEST only queries the target;
        // Windows must perform all moving, resizing and maximizing from pointer input.
        Rect Gesture(string name, Point p, int hit, int dx = 0, int dy = 0) {
            var before = Bounds();
            bool click = dx == 0 && dy == 0;
            Console.WriteLine($"{name}: before {before} maximized={IsZoomed(window)}; pointer ({p.X},{p.Y}) + ({dx},{dy})");
            var end = new Point(p.X + dx, p.Y + dy);
            bool snap = hit == TitleBar && end.Y == 0 && Environment.GetEnvironmentVariable("RUNNER_ENVIRONMENT") == "github-hosted";
            Require(Owned(p) && (Owned(end) || snap), "Pointer path would leave the workspace");
            int part = Hit(p);
            Require(part == hit, $"Expected native hit {hit}, got {part}");
            Require(SetCursorPos(p.X, p.Y), "Cannot position pointer");
            Thread.Sleep(60);
            for (int press = 0; press < (click ? 2 : 1); press++) {
                Foreground();
                Require(GetCursorPos(out var actual) && actual.Equals(p) && Owned(p), "Pointer missed workspace target");
                Button(2); // MOUSEEVENTF_LEFTDOWN
                try {
                    Thread.Sleep(40);
                    if (!click) {
                        for (int i = 1; i <= 10; i++) {
                            Foreground();
                            Require(SetCursorPos(p.X + dx*i/10, p.Y + dy*i/10), "Cannot drag pointer");
                            Thread.Sleep(25);
                        }
                        Require(GetCursorPos(out actual) && actual.Equals(end), "Pointer did not reach drag destination");
                        if (snap) Thread.Sleep(400);
                    }
                } finally { Button(4); } // MOUSEEVENTF_LEFTUP
                Thread.Sleep(50);
            }
            Thread.Sleep(300);
            var after = Bounds();
            Console.WriteLine($"{name}: after {after} maximized={IsZoomed(window)}");
            if (hit == ClientArea) Require(after.Equals(before) && !IsZoomed(window), name + " moved the window");
            return after;
        }

        var start = Bounds();
        // Check that all three caption actions are native targets without closing the test window.
        var buttons = new System.Collections.Generic.HashSet<int>();
        for (int x = start.Right - Px(12); x > start.Right - Px(200); x -= Px(8))
            buttons.Add(Hit(new Point(x, Caption().Y)));
        Require(buttons.IsSupersetOf(new[] { 8, 9, 20 }), "Missing minimize, maximize or close hit area");
        Console.WriteLine("Native minimize, maximize and close targets present");
        var tab = Client(tabX, tabY);
        Gesture("Tab drag", tab, ClientArea, Px(tab.X < (start.Left + start.Right)/2 ? 60 : -60));
        Gesture("Files box selection", Client(fileX, fileY), ClientArea, 0, Px(55));
        var moved = Gesture("Restored caption drag", Caption(), TitleBar, Px(64), Px(32));
        Require(!IsZoomed(window) && moved.Left > start.Left && moved.Top > start.Top, "Caption did not move the restored window");

        var edge = new Point(Client(0, 0).X - 1, (moved.Top + moved.Bottom)/2);
        var resized = Gesture("Left resize edge", edge, LeftEdge, Px(40));
        Require(resized.Left > moved.Left && resized.Right == moved.Right, "Left edge did not resize the window");
        Gesture("Double-click maximize", Caption(), TitleBar);
        Require(IsZoomed(window), "Double-click did not maximize");
        Gesture("Double-click restore", Caption(), TitleBar);
        Require(!IsZoomed(window), "Double-click did not restore");

        // SPI_GETWINARRANGING and SPI_GETDRAGFROMMAXIMIZE are user preferences, not test settings.
        Require(SystemParametersInfoW(0x82, 0, out bool arranging, 0), "Cannot query window arrangement");
        Require(SystemParametersInfoW(0x8c, 0, out bool dragRestore, 0), "Cannot query drag-to-restore");
        if (arranging && dragRestore) {
            var grip = Caption();
            bool snap = Environment.GetEnvironmentVariable("RUNNER_ENVIRONMENT") == "github-hosted";
            var maximized = snap
                ? Gesture("Snap to top edge", grip, TitleBar, -Px(160), -grip.Y)
                : Gesture("Double-click before drag", grip, TitleBar);
            Require(IsZoomed(window), "Expected maximized window before drag");
            var restored = Gesture("Maximized caption drag", Caption(), TitleBar, Px(40), Px(100));
            Require(!IsZoomed(window) && restored.Top > maximized.Top, "Dragging down did not restore and move the window");
        } else Console.WriteLine("MANUAL: drag from maximized is disabled in Windows settings.");
        Console.WriteLine("MANUAL: caption button clicks, remaining resize edges and any untested display scale. Top-edge snap runs only on a hosted desktop with window arrangement enabled.");
        return 0;
    }
}
'@
exit [WindowsInput]::Run($TargetPid, $Title, $TabX, $TabY, $FileX, $FileY, $Scale)
