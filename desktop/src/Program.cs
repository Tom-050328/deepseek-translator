using System;
using System.IO;
using System.Net;
using System.Text;
using System.Threading;
using System.Windows.Forms;

namespace DeepSeekTranslator
{
    internal static class Program
    {
        [STAThread]
        private static int Main(string[] args)
        {
            if (args != null && args.Length > 0 && IsCliCommand(args[0]))
            {
                return RunCli(args);
            }

            Native.EnableDpiAwareness();
            bool startup = HasArg(args, "--startup");

            bool created;
            using (Mutex mutex = new Mutex(true, @"Local\DeepSeekTranslator.SingleInstance", out created))
            {
                if (!created)
                {
                    if (!startup)
                    {
                        bool wantSettings = HasArg(args, "--settings");
                        bool delivered = wantSettings ? Native.RequestShowSettings() : Native.RequestShowMain();
                        if (!delivered)
                        {
                            MessageBox.Show(
                                "深译已经在系统托盘中运行。请双击托盘图标，或右键选择「打开主窗口」。",
                                "深译",
                                MessageBoxButtons.OK,
                                MessageBoxIcon.Information);
                        }
                    }
                    return 0;
                }

                Application.EnableVisualStyles();
                Application.SetCompatibleTextRenderingDefault(false);
                Application.SetUnhandledExceptionMode(UnhandledExceptionMode.CatchException);
                Application.ThreadException += delegate(object sender, ThreadExceptionEventArgs e)
                {
                    Logger.Log("界面线程异常", e.Exception);
                    MessageBox.Show("深译遇到一个错误，已记录到日志。\n\n" + e.Exception.Message,
                        "深译", MessageBoxButtons.OK, MessageBoxIcon.Error);
                };
                AppDomain.CurrentDomain.UnhandledException += delegate(object sender, UnhandledExceptionEventArgs e)
                {
                    Logger.Log("未处理异常", e.ExceptionObject as Exception);
                };

                ServicePointManager.Expect100Continue = false;
                try
                {
                    TrayApp context = new TrayApp(startup);
                    Application.Run(context);
                }
                catch (Exception ex)
                {
                    Logger.Log("启动失败", ex);
                    MessageBox.Show("深译启动失败：" + ex.Message, "深译", MessageBoxButtons.OK, MessageBoxIcon.Error);
                    return 1;
                }
                GC.KeepAlive(mutex);
            }
            return 0;
        }

        private static bool IsCliCommand(string value)
        {
            string command = (value ?? "").ToLowerInvariant();
            return command == "--translate" || command == "/translate" ||
                   command == "--export" || command == "/export" ||
                   command == "--import" || command == "/import" ||
                   command == "--extract-extension" || command == "/extract-extension" ||
                   command == "--diag" || command == "/diag";
        }

        private static bool HasArg(string[] args, string value)
        {
            if (args == null) return false;
            for (int i = 0; i < args.Length; i++)
            {
                if (string.Equals(args[i], value, StringComparison.OrdinalIgnoreCase)) return true;
            }
            return false;
        }

        private static int RunCli(string[] args)
        {
            ServicePointManager.Expect100Continue = false;
            SettingsStore store = new SettingsStore();
            string command = args[0].ToLowerInvariant();
            string outPath = GetOption(args, "--out");
            if (string.IsNullOrEmpty(outPath)) outPath = Path.Combine(Path.GetTempPath(), "dst-cli-out.txt");
            try
            {
                if (command == "--translate" || command == "/translate")
                {
                    string text = GetTranslateText(args);
                    if (string.IsNullOrWhiteSpace(text))
                    {
                        WriteOut(outPath, "ERROR: 没有可翻译的文本");
                        return 2;
                    }
                    AppSettings settings = store.Load();
                    StringBuilder result = new StringBuilder();
                    TranslationClient client = new TranslationClient();
                    client.Translate(text, settings, delegate(string delta) { result.Append(delta); }, CancellationToken.None);
                    WriteOut(outPath, result.ToString());
                    return 0;
                }
                if (command == "--export" || command == "/export")
                {
                    string target = args.Length > 1 ? args[1] : outPath;
                    store.SaveExtensionJson(store.Load(), target);
                    WriteOut(outPath, "OK: " + target);
                    return 0;
                }
                if (command == "--import" || command == "/import")
                {
                    if (args.Length < 2) throw new ArgumentException("缺少 JSON 文件路径");
                    string json = File.ReadAllText(args[1]);
                    AppSettings settings = SettingsStore.FromExtensionJson(json, store.Load());
                    store.Save(settings);
                    WriteOut(outPath, "OK");
                    return 0;
                }
                if (command == "--extract-extension" || command == "/extract-extension")
                {
                    string target = args.Length > 1 ? args[1] : ExtensionPack.DefaultRoot;
                    ExtensionPack.Extract(target);
                    WriteOut(outPath, "OK: " + target);
                    return 0;
                }
                if (command == "--diag" || command == "/diag")
                {
                    StringBuilder sb = new StringBuilder();
                    sb.AppendLine("version=1.0.0");
                    sb.AppendLine("settings=" + store.FilePath);
                    sb.AppendLine("configExists=" + File.Exists(store.FilePath));
                    sb.AppendLine("os=" + Environment.OSVersion);
                    sb.AppendLine("clr=" + Environment.Version);
                    WriteOut(outPath, sb.ToString());
                    return 0;
                }
                WriteOut(outPath, "ERROR: 未知命令");
                return 2;
            }
            catch (Exception ex)
            {
                Logger.Log("CLI 执行失败", ex);
                try
                {
                    WriteOut(outPath, "ERROR: " + ex.Message);
                }
                catch
                {
                }
                return 1;
            }
        }

        private static string GetOption(string[] args, string name)
        {
            for (int i = 1; i < args.Length - 1; i++)
            {
                if (string.Equals(args[i], name, StringComparison.OrdinalIgnoreCase)) return args[i + 1];
            }
            return null;
        }

        private static string GetTranslateText(string[] args)
        {
            StringBuilder sb = new StringBuilder();
            for (int i = 1; i < args.Length; i++)
            {
                string arg = args[i];
                if (string.Equals(arg, "--out", StringComparison.OrdinalIgnoreCase) ||
                    string.Equals(arg, "/out", StringComparison.OrdinalIgnoreCase))
                {
                    i++;
                    continue;
                }
                if (sb.Length > 0) sb.Append(' ');
                sb.Append(arg);
            }
            return sb.ToString();
        }

        private static void WriteOut(string path, string text)
        {
            string dir = Path.GetDirectoryName(path);
            if (!string.IsNullOrEmpty(dir)) Directory.CreateDirectory(dir);
            File.WriteAllText(path, text ?? "", new UTF8Encoding(false));
        }
    }
}
