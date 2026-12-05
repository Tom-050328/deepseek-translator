using System;
using System.Runtime.InteropServices;
using System.Windows.Forms;

internal static class PostHotkey
{
    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    private static extern IntPtr FindWindow(string className, string windowName);

    [DllImport("user32.dll")]
    private static extern bool PostMessage(IntPtr hWnd, int msg, IntPtr wParam, IntPtr lParam);

    [STAThread]
    private static int Main(string[] args)
    {
        if (args.Length < 2)
        {
            Console.Error.WriteLine("usage: PostHotkey <text> <hotkeyId>");
            return 2;
        }
        try
        {
            Clipboard.SetText(args[0]);
            int id;
            if (!int.TryParse(args[1], out id)) id = 2;
            IntPtr handle = FindWindow(null, "DeepSeekTranslator.HotkeyWindow");
            if (handle == IntPtr.Zero)
            {
                Console.Error.WriteLine("hotkey window not found");
                return 3;
            }
            if (!PostMessage(handle, 0x0312, new IntPtr(id), IntPtr.Zero))
            {
                Console.Error.WriteLine("PostMessage failed");
                return 4;
            }
            return 0;
        }
        catch (Exception ex)
        {
            Console.Error.WriteLine(ex.ToString());
            return 1;
        }
    }
}
