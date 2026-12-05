using System;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Windows.Forms;

namespace DeepSeekTranslator
{
    internal sealed class HotkeySpec
    {
        public readonly uint Modifiers;
        public readonly Keys Key;
        public readonly string Text;

        public HotkeySpec(uint modifiers, Keys key, string text)
        {
            Modifiers = modifiers;
            Key = key;
            Text = text;
        }
    }

    internal static class Native
    {
        public const int WM_HOTKEY = 0x0312;
        public const int WM_SHOW_MAIN = 0x8000 + 1;
        public const int WM_SHOW_SETTINGS = 0x8000 + 2;
        public const uint MOD_ALT = 0x0001;
        public const uint MOD_CONTROL = 0x0002;
        public const uint MOD_SHIFT = 0x0004;
        public const uint MOD_WIN = 0x0008;
        public const uint MOD_NOREPEAT = 0x4000;
        public const int EM_SETCUEBANNER = 0x1501;
        public const int WM_NCLBUTTONDOWN = 0x00A1;
        public const int HTCAPTION = 0x0002;

        private const byte VK_CONTROL = 0x11;
        private const byte VK_MENU = 0x12;
        private const byte VK_C = 0x43;
        private const uint KEYEVENTF_KEYUP = 0x0002;

        [DllImport("user32.dll", SetLastError = true)]
        private static extern bool RegisterHotKey(IntPtr hWnd, int id, uint fsModifiers, uint vk);

        [DllImport("user32.dll", SetLastError = true)]
        private static extern bool UnregisterHotKey(IntPtr hWnd, int id);

        [DllImport("user32.dll")]
        private static extern void keybd_event(byte bVk, byte bScan, uint dwFlags, UIntPtr dwExtraInfo);

        [DllImport("user32.dll")]
        private static extern short GetAsyncKeyState(int vKey);

        [DllImport("user32.dll")]
        private static extern uint GetClipboardSequenceNumber();

        [DllImport("user32.dll", CharSet = CharSet.Unicode)]
        private static extern IntPtr SendMessage(IntPtr hWnd, int msg, IntPtr wParam, string lParam);

        [DllImport("user32.dll")]
        private static extern bool ReleaseCapture();

        [DllImport("user32.dll")]
        private static extern IntPtr SendMessage(IntPtr hWnd, int msg, IntPtr wParam, IntPtr lParam);

        [DllImport("user32.dll")]
        private static extern bool SetProcessDPIAware();

        [DllImport("user32.dll")]
        private static extern bool MessageBeep(uint uType);

        [DllImport("user32.dll")]
        private static extern IntPtr GetForegroundWindow();

        [DllImport("user32.dll")]
        private static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint processId);

        [DllImport("user32.dll", CharSet = CharSet.Unicode)]
        private static extern int GetWindowText(IntPtr hWnd, StringBuilder text, int maxCount);

        [StructLayout(LayoutKind.Sequential)]
        private struct GuiThreadInfo
        {
            public int cbSize;
            public int flags;
            public IntPtr hwndActive;
            public IntPtr hwndFocus;
            public IntPtr hwndCapture;
            public IntPtr hwndMenuOwner;
            public IntPtr hwndMoveSize;
            public IntPtr hwndCaret;
            public int rcLeft;
            public int rcTop;
            public int rcRight;
            public int rcBottom;
        }

        [DllImport("user32.dll")]
        private static extern bool GetGUIThreadInfo(uint idThread, ref GuiThreadInfo info);

        [DllImport("user32.dll", CharSet = CharSet.Unicode)]
        private static extern int GetClassName(IntPtr hWnd, StringBuilder name, int maxCount);

        [DllImport("user32.dll", CharSet = CharSet.Unicode)]
        private static extern IntPtr FindWindow(string className, string windowName);

        [DllImport("user32.dll")]
        private static extern bool PostMessage(IntPtr hWnd, int msg, IntPtr wParam, IntPtr lParam);

        /// <summary>第二个实例通过热键窗口通知第一个实例显示主窗口。</summary>
        public static bool RequestShowMain()
        {
            return PostToRunningInstance(WM_SHOW_MAIN);
        }

        public static bool RequestShowSettings()
        {
            return PostToRunningInstance(WM_SHOW_SETTINGS);
        }

        private static bool PostToRunningInstance(int message)
        {
            for (int attempt = 0; attempt < 12; attempt++)
            {
                IntPtr handle = FindWindow(null, "DeepSeekTranslator.HotkeyWindow");
                if (handle != IntPtr.Zero)
                {
                    return PostMessage(handle, message, IntPtr.Zero, IntPtr.Zero);
                }
                Thread.Sleep(100);
            }
            return false;
        }

        public static void EnableDpiAwareness()
        {
            try
            {
                SetProcessDPIAware();
            }
            catch
            {
                // 老系统忽略
            }
        }

        public static bool Register(int id, uint modifiers, Keys key, IntPtr handle)
        {
            return RegisterHotKey(handle, id, modifiers, (uint)key);
        }

        public static void Unregister(int id, IntPtr handle)
        {
            try
            {
                UnregisterHotKey(handle, id);
            }
            catch
            {
            }
        }

        public static uint ClipboardSequence()
        {
            try
            {
                return GetClipboardSequenceNumber();
            }
            catch
            {
                return 0;
            }
        }

        public static void SendCtrlC()
        {
            // 全局快捷键是在按键按下时触发的。此时用户的 Ctrl/Alt 往往还按着，
            // 直接发送 Ctrl+C 会让目标软件收到 Ctrl+Alt+C，从而无法复制选区。
            WaitForHotkeyModifiersReleased();
            keybd_event(VK_CONTROL, 0, 0, UIntPtr.Zero);
            Thread.Sleep(12);
            keybd_event(VK_C, 0, 0, UIntPtr.Zero);
            Thread.Sleep(18);
            keybd_event(VK_C, 0, KEYEVENTF_KEYUP, UIntPtr.Zero);
            Thread.Sleep(12);
            keybd_event(VK_CONTROL, 0, KEYEVENTF_KEYUP, UIntPtr.Zero);
        }

        private static void WaitForHotkeyModifiersReleased()
        {
            for (int i = 0; i < 24; i++)
            {
                bool ctrlDown = (GetAsyncKeyState(VK_CONTROL) & 0x8000) != 0;
                bool altDown = (GetAsyncKeyState(VK_MENU) & 0x8000) != 0;
                if (!ctrlDown && !altDown) return;
                Thread.Sleep(25);
            }
            // 用户仍按着时强制松开，避免把 Ctrl+C 变成 Ctrl+Alt+C。
            keybd_event(VK_MENU, 0, KEYEVENTF_KEYUP, UIntPtr.Zero);
            keybd_event(VK_CONTROL, 0, KEYEVENTF_KEYUP, UIntPtr.Zero);
            Thread.Sleep(30);
        }

        public static void SetCueBanner(IntPtr handle, string text)
        {
            try
            {
                SendMessage(handle, EM_SETCUEBANNER, new IntPtr(1), text);
            }
            catch
            {
            }
        }

        public static void DragForm(Form form)
        {
            if (form == null) return;
            try
            {
                ReleaseCapture();
                SendMessage(form.Handle, WM_NCLBUTTONDOWN, new IntPtr(HTCAPTION), IntPtr.Zero);
            }
            catch
            {
            }
        }

        public static void Beep()
        {
            try
            {
                MessageBeep(0x00000000);
            }
            catch
            {
            }
        }

        public static IntPtr ForegroundWindow()
        {
            try
            {
                return GetForegroundWindow();
            }
            catch
            {
                return IntPtr.Zero;
            }
        }

        public static bool IsWindowOfCurrentProcess(IntPtr window)
        {
            if (window == IntPtr.Zero) return false;
            try
            {
                uint pid;
                GetWindowThreadProcessId(window, out pid);
                return pid == (uint)System.Diagnostics.Process.GetCurrentProcess().Id;
            }
            catch
            {
                return false;
            }
        }

        public static string WindowTitle(IntPtr window)
        {
            if (window == IntPtr.Zero) return "(none)";
            try
            {
                StringBuilder text = new StringBuilder(256);
                GetWindowText(window, text, text.Capacity);
                return text.ToString();
            }
            catch
            {
                return "(unknown)";
            }
        }

        public static string WindowProcessName(IntPtr window)
        {
            if (window == IntPtr.Zero) return "(none)";
            try
            {
                uint pid;
                GetWindowThreadProcessId(window, out pid);
                if (pid == 0) return "(pid 0)";
                try
                {
                    return System.Diagnostics.Process.GetProcessById((int)pid).ProcessName + " (pid " + pid + ")";
                }
                catch (Exception ex)
                {
                    return "(pid " + pid + ", " + ex.GetType().Name + ")";
                }
            }
            catch
            {
                return "(unknown)";
            }
        }

        public static string WindowClassName(IntPtr window)
        {
            if (window == IntPtr.Zero) return "(none)";
            try
            {
                StringBuilder name = new StringBuilder(256);
                GetClassName(window, name, name.Capacity);
                return name.ToString();
            }
            catch
            {
                return "(unknown)";
            }
        }

        public static string ModifierState()
        {
            try
            {
                return "Ctrl=" + ((GetAsyncKeyState(VK_CONTROL) & 0x8000) != 0) +
                       " Alt=" + ((GetAsyncKeyState(VK_MENU) & 0x8000) != 0);
            }
            catch
            {
                return "(unknown)";
            }
        }

        public static HotkeySpec ParseHotkey(string value)
        {
            if (string.IsNullOrEmpty(value)) return null;
            string[] parts = value.Split('+');
            uint modifiers = 0;
            Keys key = Keys.None;
            for (int i = 0; i < parts.Length; i++)
            {
                string part = parts[i].Trim();
                if (part.Length == 0) continue;
                string token = part.ToLowerInvariant();
                if (token == "ctrl" || token == "control") { modifiers |= MOD_CONTROL; continue; }
                if (token == "alt" || token == "menu") { modifiers |= MOD_ALT; continue; }
                if (token == "shift") { modifiers |= MOD_SHIFT; continue; }
                if (token == "win" || token == "windows") { modifiers |= MOD_WIN; continue; }
                if (key != Keys.None) return null;
                key = ParseKeyToken(part);
                if (key == Keys.None) return null;
            }
            if (key == Keys.None || modifiers == 0) return null;
            return new HotkeySpec(modifiers, key, FormatHotkey(modifiers, key));
        }

        public static string FormatHotkey(uint modifiers, Keys key)
        {
            StringBuilder text = new StringBuilder();
            if ((modifiers & MOD_CONTROL) != 0) text.Append("Ctrl+");
            if ((modifiers & MOD_ALT) != 0) text.Append("Alt+");
            if ((modifiers & MOD_SHIFT) != 0) text.Append("Shift+");
            if ((modifiers & MOD_WIN) != 0) text.Append("Win+");
            int keyCode = (int)key;
            if (keyCode >= (int)Keys.D0 && keyCode <= (int)Keys.D9)
            {
                text.Append((char)('0' + (keyCode - (int)Keys.D0)));
            }
            else
            {
                text.Append(key.ToString());
            }
            return text.ToString();
        }

        private static Keys ParseKeyToken(string token)
        {
            if (token.Length == 1)
            {
                char c = char.ToUpperInvariant(token[0]);
                if (c >= 'A' && c <= 'Z') return (Keys)(int)c;
                if (c >= '0' && c <= '9') return (Keys)((int)Keys.D0 + (c - '0'));
            }
            try
            {
                Keys parsed = (Keys)Enum.Parse(typeof(Keys), token, true);
                if (parsed == Keys.None) return Keys.None;
                if (parsed == Keys.ControlKey || parsed == Keys.ShiftKey || parsed == Keys.Menu ||
                    parsed == Keys.LWin || parsed == Keys.RWin || parsed == Keys.CapsLock)
                {
                    return Keys.None;
                }
                return parsed;
            }
            catch
            {
                return Keys.None;
            }
        }

        public static bool TryCopyFocusedControl()
        {
            try
            {
                IntPtr foreground = GetForegroundWindow();
                if (foreground == IntPtr.Zero) return false;
                uint pid;
                uint threadId = GetWindowThreadProcessId(foreground, out pid);
                if (threadId == 0) return false;
                GuiThreadInfo info = new GuiThreadInfo();
                info.cbSize = Marshal.SizeOf(typeof(GuiThreadInfo));
                if (!GetGUIThreadInfo(threadId, ref info)) return false;
                if (info.hwndFocus == IntPtr.Zero) return false;
                SendMessage(info.hwndFocus, 0x0301, IntPtr.Zero, IntPtr.Zero); // WM_COPY
                return true;
            }
            catch
            {
                return false;
            }
        }
    }

    /// <summary>接收 WM_HOTKEY 的隐藏窗口。</summary>
    internal sealed class HotkeyWindow : NativeWindow, IDisposable
    {
        public event Action<int> HotkeyPressed;

        public HotkeyWindow()
        {
            CreateParams cp = new CreateParams();
            cp.Caption = "DeepSeekTranslator.HotkeyWindow";
            CreateHandle(cp);
        }

        protected override void WndProc(ref Message m)
        {
            if (m.Msg == Native.WM_HOTKEY || m.Msg == Native.WM_SHOW_MAIN || m.Msg == Native.WM_SHOW_SETTINGS)
            {
                Action<int> handler = HotkeyPressed;
                if (handler != null)
                {
                    try
                    {
                        int id = m.Msg == Native.WM_SHOW_MAIN ? -1 :
                                 m.Msg == Native.WM_SHOW_SETTINGS ? -2 :
                                 m.WParam.ToInt32();
                        handler(id);
                    }
                    catch (Exception ex)
                    {
                        Logger.Log("处理快捷键失败", ex);
                    }
                }
            }
            base.WndProc(ref m);
        }

        public void Dispose()
        {
            try
            {
                DestroyHandle();
            }
            catch
            {
            }
        }
    }
}
