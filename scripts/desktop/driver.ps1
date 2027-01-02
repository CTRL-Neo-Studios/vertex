# The real keyboard, mouse, display scale and tray of a Windows nobody uses. Called by driver.mjs: one JSON line in, one out.
# With -Stage it is another app instead: a page to write in, which says in that file what was written.
param([string]$Stage, [switch]$Whole)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms, System.Drawing

if ($Stage) {
    $form = New-Object Windows.Forms.Form -Property @{Text = 'Stage'; Width = 700; Height = 420; StartPosition = 'Manual'; Left = 120; Top = 120}
    if ($Whole) { $form.FormBorderStyle = 'None'; $form.WindowState = 'Maximized' }
    $page = New-Object Windows.Forms.TextBox -Property @{Multiline = $true; Dock = 'Fill'}
    $page.Font = New-Object Drawing.Font 'Segoe UI', 20
    $page.add_TextChanged({ [IO.File]::WriteAllText($Stage, $page.Text) })
    $form.Controls.Add($page)
    [void]$form.ShowDialog()
    exit
}

Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

public static class Sys {
    public struct Point { public int X, Y; }
    public struct Rect { public int Left, Top, Right, Bottom; }
    [StructLayout(LayoutKind.Sequential)] public struct Mouse { public int X, Y, Data, Flags, Time; public IntPtr Extra; }
    [StructLayout(LayoutKind.Sequential)] public struct Keyboard { public ushort Key, Scan; public int Flags, Time; public IntPtr Extra; }
    [StructLayout(LayoutKind.Explicit)] public struct Either { [FieldOffset(0)] public Mouse Mouse; [FieldOffset(0)] public Keyboard Keyboard; }
    [StructLayout(LayoutKind.Sequential)] public struct Input { public int Type; public Either Is; }
    delegate bool Each(IntPtr window, IntPtr data);

    [DllImport("user32")] static extern IntPtr SetThreadDpiAwarenessContext(IntPtr context);
    [DllImport("user32")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32")] static extern uint GetWindowThreadProcessId(IntPtr window, out int pid);
    [DllImport("user32", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr window, StringBuilder title, int size);
    [DllImport("user32")] static extern bool GetWindowRect(IntPtr window, out Rect rect);
    [DllImport("user32")] static extern bool IsWindowVisible(IntPtr window);
    [DllImport("user32")] static extern bool IsIconic(IntPtr window);
    [DllImport("user32")] static extern bool IsZoomed(IntPtr window);
    [DllImport("user32")] static extern bool EnumWindows(Each each, IntPtr data);
    [DllImport("user32")] static extern bool SetCursorPos(int x, int y);
    [DllImport("user32")] static extern uint SendInput(int count, Input[] input, int size);
    [DllImport("user32")] static extern uint MapVirtualKeyEx(uint key, uint how, IntPtr layout);
    [DllImport("user32", CharSet = CharSet.Unicode)] static extern IntPtr LoadKeyboardLayout(string name, uint flags);
    [DllImport("user32")] static extern bool PostMessageW(IntPtr window, uint message, IntPtr w, IntPtr l);
    [DllImport("user32")] static extern uint GetDpiForWindow(IntPtr window);
    [DllImport("user32")] static extern int GetDisplayConfigBufferSizes(uint flags, out uint paths, out uint modes);
    [DllImport("user32")] static extern int QueryDisplayConfig(uint flags, ref uint paths, byte[] path, ref uint modes, byte[] mode, IntPtr topology);
    [DllImport("user32")] static extern int DisplayConfigGetDeviceInfo(byte[] packet);
    [DllImport("user32")] static extern int DisplayConfigSetDeviceInfo(byte[] packet);
    [DllImport("dwmapi")] static extern int DwmGetWindowAttribute(IntPtr window, int what, out int value, int size);

    public static void Aware() => SetThreadDpiAwarenessContext(new IntPtr(-4));
    static readonly IntPtr us = LoadKeyboardLayout("00000409", 0);
    static readonly Dictionary<string, ushort> named = new() {
        ["space"] = 0x20, ["enter"] = 0x0d, ["escape"] = 0x1b, ["tab"] = 0x09, ["backspace"] = 0x08, ["left"] = 0x25, ["up"] = 0x26, ["right"] = 0x27, ["down"] = 0x28,
        ["ctrl"] = 0x11, ["shift"] = 0x10, ["alt"] = 0x12, ["altgr"] = 0xa5, ["win"] = 0x5b, ["f11"] = 0x7a, ["["] = 0xdb, [","] = 0xbc, ["\\"] = 0xdc,
    };
    // By its place on the keyboard, so the layout in use decides what it writes.
    static Input Key(string name, bool up) {
        ushort key = named.TryGetValue(name, out var known) ? known : (ushort)char.ToUpperInvariant(name[0]);
        uint scan = MapVirtualKeyEx(key, 4 /* with the extended prefix */, us);
        bool extended = (scan & 0xff00) != 0 || name is "altgr" or "win" or "left" or "right" or "up" or "down";
        return new Input { Type = 1, Is = new Either { Keyboard = new Keyboard { Scan = (ushort)(scan & 0xff), Flags = 8 | (up ? 2 : 0) | (extended ? 1 : 0) } } };
    }
    static void Send(Input input) {
        if (SendInput(1, new[] { input }, Marshal.SizeOf<Input>()) != 1) throw new InvalidOperationException("SendInput was refused");
        Thread.Sleep(20);
    }
    public static void Press(string combo) {
        var keys = combo.Split('+');
        foreach (var key in keys) Send(Key(key, false));
        for (int i = keys.Length - 1; i >= 0; i--) Send(Key(keys[i], true));
    }
    public static void Button(int flags) => Send(new Input { Is = new Either { Mouse = new Mouse { Flags = flags } } });
    public static void Click(int x, int y, int count) {
        SetCursorPos(x, y);
        Thread.Sleep(120);
        for (int i = 0; i < count; i++) { Button(2); Thread.Sleep(60); Button(4); Thread.Sleep(40); }
    }
    public static void Drag(int x, int y, int dx, int dy) {
        SetCursorPos(x, y);
        Thread.Sleep(120);
        Button(2);
        for (int i = 1; i <= 10; i++) { SetCursorPos(x + dx * i / 10, y + dy * i / 10); Thread.Sleep(25); }
        Button(4);
    }
    public static int Front() {
        GetWindowThreadProcessId(GetForegroundWindow(), out int pid);
        return pid;
    }
    public static List<object> Windows(int pid) {
        var found = new List<object>();
        EnumWindows((window, _) => {
            GetWindowThreadProcessId(window, out int owner);
            DwmGetWindowAttribute(window, 14 /* cloaked */, out int cloaked, 4);
            if (owner != pid || !IsWindowVisible(window) || cloaked != 0) return true;
            var title = new StringBuilder(256);
            GetWindowText(window, title, 256);
            GetWindowRect(window, out var at);
            found.Add(new { title = title.ToString(), x = at.Left, y = at.Top, w = at.Right - at.Left, h = at.Bottom - at.Top,
                minimized = IsIconic(window), maximized = IsZoomed(window), dpi = GetDpiForWindow(window) });
            return true;
        }, IntPtr.Zero);
        return found;
    }
    public static string Layout(string name) {
        var layout = LoadKeyboardLayout(name, 1);
        PostMessageW(GetForegroundWindow(), 0x50 /* input language */, IntPtr.Zero, layout);
        return layout.ToString("x");
    }
    // What Settings -> Display does. Windows has no documented way.
    public static string Scale(int steps) {
        GetDisplayConfigBufferSizes(2, out uint paths, out uint modes);
        byte[] path = new byte[paths * 72], mode = new byte[modes * 64];
        int error = QueryDisplayConfig(2, ref paths, path, ref modes, mode, IntPtr.Zero);
        if (error != 0) return "no display: " + error;
        byte[] Packet(int type, int size) {
            var packet = new byte[size];
            BitConverter.GetBytes(type).CopyTo(packet, 0);
            BitConverter.GetBytes(size).CopyTo(packet, 4);
            Array.Copy(path, 0, packet, 8, 12); // the source's adapter and id
            return packet;
        }
        var get = Packet(-3, 32);
        error = DisplayConfigGetDeviceInfo(get);
        int min = BitConverter.ToInt32(get, 20), now = BitConverter.ToInt32(get, 24), max = BitConverter.ToInt32(get, 28);
        if (error != 0) return "no scale: " + error;
        var set = Packet(-4, 24);
        BitConverter.GetBytes(min + steps).CopyTo(set, 20);
        error = DisplayConfigSetDeviceInfo(set);
        return $"min {min} now {now} max {max}, set to {min + steps}: {error}";
    }
}
'@

$auto = [Windows.Automation.AutomationElement]
function Find-Named([string]$pattern) {
    $all = $auto::RootElement.FindAll('Children', [Windows.Automation.Condition]::TrueCondition) | Where-Object { $_.Current.ClassName -match 'Shell_TrayWnd|NotifyIconOverflow|TopLevelWindowForOverflow|Xaml_WindowedPopup|#32768' }
    foreach ($bar in $all) {
        foreach ($el in $bar.FindAll('Descendants', [Windows.Automation.Condition]::TrueCondition)) {
            $at = $el.Current.BoundingRectangle
            if ($el.Current.Name -match $pattern -and -not $at.IsEmpty) { @{name = $el.Current.Name; class = $el.Current.ClassName; id = $el.Current.AutomationId; x = [int]($at.X + $at.Width / 2); y = [int]($at.Y + $at.Height / 2)} }
        }
    }
}

while ($null -ne ($line = [Console]::In.ReadLine())) {
    $ask = $line | ConvertFrom-Json
    [Sys]::Aware()
    try {
        $answer = switch ($ask.do) {
            'key' { [Sys]::Press($ask.key); $true }
            'click' { [Sys]::Click($ask.x, $ask.y, [Math]::Max(1, [int]$ask.count)); $true }
            'move' { [Sys]::Click($ask.x, $ask.y, 0); $true }
            'drag' { [Sys]::Drag($ask.x, $ask.y, $ask.dx, $ask.dy); $true }
            'front' { [Sys]::Front() }
            'windows' { , [Sys]::Windows($ask.pid) }
            'layout' { [Sys]::Layout($ask.name) }
            'scale' { [Sys]::Scale($ask.steps) }
            'named' { , @(Find-Named $ask.pattern) }
            'shot' {
                $screen = [Windows.Forms.SystemInformation]::VirtualScreen
                $picture = New-Object Drawing.Bitmap $screen.Width, $screen.Height
                [Drawing.Graphics]::FromImage($picture).CopyFromScreen($screen.Location, [Drawing.Point]::Empty, $screen.Size)
                $picture.Save($ask.file)
                $true
            }
            default { @{error = "no $($ask.do)"} }
        }
    } catch { $answer = @{error = "$_"} }
    [Console]::Out.WriteLine((ConvertTo-Json -Compress -Depth 6 -InputObject (@(, $answer) + [int]$ask.n)))
    [Console]::Out.Flush()
}
