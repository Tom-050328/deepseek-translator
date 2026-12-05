using System;
using System.ComponentModel;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Threading;
using System.Windows.Forms;
using Microsoft.VisualBasic;
using Microsoft.Win32;

namespace DeepSeekTranslator
{
    public sealed class TrayApp : ApplicationContext
    {
        private const string RunKeyPath = @"Software\Microsoft\Windows\CurrentVersion\Run";
        private const string RunValueName = "DeepSeekTranslator";
        private const int HotkeySelection = 1;
        private const int HotkeyClipboard = 2;
        private const int HotkeyMain = 3;

        public readonly SettingsStore Store;

        private readonly bool _startup;
        private readonly HotkeyWindow _hotkeyWindow;
        private readonly NotifyIcon _tray;
        private readonly ToolStripMenuItem _autoStartItem;
        private readonly ToolStripMenuItem _selectionItem;
        private readonly ToolStripMenuItem _clipboardItem;
        private readonly ToolStripMenuItem _mainItem;
        private readonly System.Windows.Forms.Timer _startupTimer;
        private readonly System.Windows.Forms.Timer _trayRefreshTimer;
        private MainForm _main;
        private SettingsForm _settings;
        private PopupForm _popup;
        private bool _exiting;
        private bool _trayHintShown;
        private bool _hotkeysSuspended;

        public string HotkeyStatus { get; private set; }
        public string SelectionHotkeyLabel { get; private set; }
        public string ClipboardHotkeyLabel { get; private set; }
        public string MainHotkeyLabel { get; private set; }

        public TrayApp(bool startup)
        {
            _startup = startup;
            Store = new SettingsStore();

            _hotkeyWindow = new HotkeyWindow();
            _hotkeyWindow.HotkeyPressed += OnHotkey;

            _tray = new NotifyIcon();
            _tray.Icon = AppIcon.Load(32);
            _tray.Text = "深译 · DeepSeek 桌面翻译（双击打开）";
            _tray.Visible = true;
            _tray.DoubleClick += delegate { ShowMain(); };

            ContextMenuStrip menu = new ContextMenuStrip();
            menu.Font = UiTheme.Font(9f);
            menu.ShowImageMargin = false;

            _mainItem = new ToolStripMenuItem("打开主窗口");
            _mainItem.Font = new Font(menu.Font, FontStyle.Bold);
            _mainItem.Click += delegate { ShowMain(); };
            menu.Items.Add(_mainItem);

            _selectionItem = new ToolStripMenuItem("翻译选中文字    Ctrl+Alt+T");
            _selectionItem.Click += delegate { TranslateSelection(); };
            menu.Items.Add(_selectionItem);

            _clipboardItem = new ToolStripMenuItem("翻译剪贴板    Ctrl+Alt+C");
            _clipboardItem.Click += delegate { TranslateClipboard(); };
            menu.Items.Add(_clipboardItem);

            ToolStripMenuItem hotkeyItem = new ToolStripMenuItem("快捷键状态…");
            hotkeyItem.Click += delegate
            {
                MessageBox.Show(
                    HotkeyStatus + "\n\n如果快捷键被其他软件占用，可以使用这里的托盘菜单。",
                    "深译 · 快捷键",
                    MessageBoxButtons.OK,
                    MessageBoxIcon.Information);
            };
            menu.Items.Add(hotkeyItem);

            menu.Items.Add(new ToolStripSeparator());

            ToolStripMenuItem settingsItem = new ToolStripMenuItem("设置…");
            settingsItem.Click += delegate { ShowSettings(); };
            menu.Items.Add(settingsItem);

            ToolStripMenuItem quickKeyItem = new ToolStripMenuItem("快速设置 API Key…");
            quickKeyItem.Click += delegate { QuickSetApiKey(); };
            menu.Items.Add(quickKeyItem);

            ToolStripMenuItem installItem = new ToolStripMenuItem("安装浏览器扩展…");
            installItem.Click += delegate { InstallBrowserExtension(); };
            menu.Items.Add(installItem);

            ToolStripMenuItem folderItem = new ToolStripMenuItem("打开扩展目录");
            folderItem.Click += delegate { OpenExtensionFolder(); };
            menu.Items.Add(folderItem);

            _autoStartItem = new ToolStripMenuItem("开机启动");
            _autoStartItem.CheckOnClick = true;
            _autoStartItem.Checked = IsAutoStartEnabled();
            _autoStartItem.Click += AutoStartClicked;
            menu.Items.Add(_autoStartItem);

            menu.Items.Add(new ToolStripSeparator());
            ToolStripMenuItem exitItem = new ToolStripMenuItem("退出深译");
            exitItem.Click += delegate { ExitApp(); };
            menu.Items.Add(exitItem);
            _tray.ContextMenuStrip = menu;

            _main = new MainForm(this);
            RegisterHotkeys();

            _startupTimer = new System.Windows.Forms.Timer();
            _startupTimer.Interval = 150;
            _startupTimer.Tick += delegate
            {
                _startupTimer.Stop();
                if (_startup) return;
                AppSettings settings = Store.Load();
                if (settings.IsConfigured) ShowMain();
                else ShowSettings();
            };
            _startupTimer.Start();

            // Windows 11 有时在消息循环启动前不会显示新的托盘图标，稍后再刷新一次。
            _trayRefreshTimer = new System.Windows.Forms.Timer();
            _trayRefreshTimer.Interval = 900;
            _trayRefreshTimer.Tick += delegate
            {
                _trayRefreshTimer.Stop();
                if (_exiting) return;
                try
                {
                    _tray.Visible = false;
                    _tray.Visible = true;
                }
                catch (Exception ex)
                {
                    Logger.Log("刷新托盘图标失败", ex);
                }
            };
            _trayRefreshTimer.Start();
        }

        public MainForm MainWindow
        {
            get { return _main; }
        }

        public void OnSettingsSaved()
        {
            if (_main != null) _main.RefreshSettings();
            _autoStartItem.Checked = IsAutoStartEnabled();
        }

        public void ShowMain()
        {
            if (_main == null || _main.IsDisposed) _main = new MainForm(this);
            _main.RefreshSettings();
            _main.ShowMain();
        }

        public void ShowSettings()
        {
            if (_settings != null && !_settings.IsDisposed)
            {
                _settings.Activate();
                return;
            }

            Exception lastError = null;
            for (int attempt = 0; attempt < 2; attempt++)
            {
                SettingsForm form = null;
                try
                {
                    form = new SettingsForm(this);
                    UiTheme.CenterOnScreen(form);
                    form.Show();
                    _settings = form;
                    form.FormClosed += delegate { _settings = null; };
                    form.Activate();
                    return;
                }
                catch (Win32Exception ex)
                {
                    lastError = ex;
                    Logger.Log("打开设置窗口失败（第 " + (attempt + 1) + " 次）", ex);
                    try
                    {
                        if (form != null) form.Dispose();
                    }
                    catch
                    {
                    }
                    Thread.Sleep(250);
                    Application.DoEvents();
                }
            }

            DialogResult fallback = MessageBox.Show(
                "打开设置窗口失败：系统暂时无法创建窗口句柄。\n\n" +
                (lastError == null ? "" : lastError.Message) +
                "\n\n是否现在使用「快速设置」只填写 API Key？\n（Base URL 与模型保持默认；其他选项可稍后再试完整设置。）",
                "深译",
                MessageBoxButtons.YesNo,
                MessageBoxIcon.Error);
            if (fallback == DialogResult.Yes) QuickSetApiKey();
        }

        public void QuickSetApiKey()
        {
            try
            {
                AppSettings settings = Store.Load();
                string key = Interaction.InputBox(
                    "请输入 DeepSeek API Key（sk-...）。\nBase URL 默认 https://api.deepseek.com，模型 deepseek-chat。",
                    "深译 · 快速设置 API Key",
                    settings.ApiKey,
                    420,
                    240);
                key = (key ?? "").Trim();
                if (key.Length == 0) return;
                settings.ApiKey = key;
                Store.Save(settings);
                OnSettingsSaved();
                ShowBalloon("API Key 已保存，可以开始翻译了。");
            }
            catch (Exception ex)
            {
                Logger.Log("快速设置 API Key 失败", ex);
                MessageBox.Show("快速设置失败：" + ex.Message, "深译", MessageBoxButtons.OK, MessageBoxIcon.Error);
            }
        }

        public void ShowPopup(string original)
        {
            if (string.IsNullOrWhiteSpace(original)) return;
            if (_popup != null && !_popup.IsDisposed) _popup.Close();
            _popup = new PopupForm(this, original);
            _popup.FormClosed += delegate { _popup = null; };
            _popup.ShowNearCursor();
        }

        public void TranslateSelection()
        {
            IntPtr foreground = Native.ForegroundWindow();
            if (Native.IsWindowOfCurrentProcess(foreground))
            {
                MessageBox.Show(
                    "深译当前在前台。\n\n请先点回要翻译的软件，选中文字后再按 " + SelectionHotkeyLabel + "。",
                    "深译",
                    MessageBoxButtons.OK,
                    MessageBoxIcon.Information);
                return;
            }

            string text = CaptureSelection();
            if (string.IsNullOrEmpty(text))
            {
                foreground = Native.ForegroundWindow();
                string foregroundInfo =
                    Native.WindowTitle(foreground) + " / " +
                    Native.WindowProcessName(foreground) + " / " +
                    Native.WindowClassName(foreground);
                Logger.Log(
                    "未检测到选区。前台窗口：" + foregroundInfo +
                    "；是否深译自身：" + Native.IsWindowOfCurrentProcess(foreground) +
                    "；按键状态：" + Native.ModifierState(),
                    null);
                Native.Beep();

                string clipboardText = "";
                try
                {
                    if (Clipboard.ContainsText()) clipboardText = (Clipboard.GetText() ?? "").Trim();
                }
                catch
                {
                }

                if (clipboardText.Length > 0)
                {
                    DialogResult useClipboard = MessageBox.Show(
                        "没有检测到选中文字。\n\n" +
                        "按下快捷键时，前台窗口是：\n" + foregroundInfo + "\n\n" +
                        "是否改为翻译剪贴板中的文本？\n" +
                        "（也可以先手动按 Ctrl+C，再按 Ctrl+Alt+C）",
                        "深译",
                        MessageBoxButtons.YesNo,
                        MessageBoxIcon.Information);
                    if (useClipboard == DialogResult.Yes) ShowPopup(clipboardText);
                    return;
                }

                MessageBox.Show(
                    "没有检测到选中文字。\n\n" +
                    "按下快捷键时，前台窗口是：\n" + foregroundInfo + "\n\n" +
                    "请先点回要翻译的软件，选中一段文字后再按 " + SelectionHotkeyLabel + "。\n" +
                    "如果目标软件以管理员身份运行，普通权限的深译无法向它模拟复制；\n" +
                    "可以手动按 Ctrl+C，再按 Ctrl+Alt+C 翻译剪贴板。",
                    "深译",
                    MessageBoxButtons.OK,
                    MessageBoxIcon.Information);
                return;
            }
            ShowPopup(text);
        }

        public void TranslateClipboard()
        {
            string text = "";
            try
            {
                if (Clipboard.ContainsText()) text = Clipboard.GetText();
            }
            catch (Exception ex)
            {
                Logger.Log("读取剪贴板失败", ex);
            }
            if (string.IsNullOrWhiteSpace(text))
            {
                Native.Beep();
                ShowBalloon("剪贴板里没有文本。");
                return;
            }
            ShowPopup(text);
        }

        public void InstallBrowserExtension()
        {
            string path;
            try
            {
                path = ExtensionPack.ExtractDefault();
            }
            catch (Exception ex)
            {
                MessageBox.Show("无法解压浏览器扩展：" + ex.Message, "深译", MessageBoxButtons.OK, MessageBoxIcon.Error);
                return;
            }
            try
            {
                Process.Start("explorer.exe", path);
            }
            catch (Exception ex)
            {
                Logger.Log("打开扩展目录失败", ex);
            }
            DialogResult result = MessageBox.Show(
                "浏览器扩展已准备到：\n" + path +
                "\n\n安装步骤：\n" +
                "1. 打开 chrome://extensions（Edge 为 edge://extensions）\n" +
                "2. 打开右上角「开发者模式」\n" +
                "3. 点击「加载已解压的扩展程序」\n" +
                "4. 选择上面的文件夹\n\n" +
                "是否现在打开浏览器扩展管理页？",
                "深译 · 安装浏览器扩展",
                MessageBoxButtons.YesNo,
                MessageBoxIcon.Information);
            if (result == DialogResult.Yes)
            {
                OpenBrowserExtensionsPage();
            }
        }

        public void OpenExtensionFolder()
        {
            try
            {
                string path = ExtensionPack.ExtractDefault();
                Process.Start("explorer.exe", path);
            }
            catch (Exception ex)
            {
                MessageBox.Show("无法打开扩展目录：" + ex.Message, "深译", MessageBoxButtons.OK, MessageBoxIcon.Error);
            }
        }

        public bool SetAutoStart(bool enabled)
        {
            bool registryOk = true;
            if (!enabled)
            {
                try
                {
                    using (RegistryKey key = Registry.CurrentUser.OpenSubKey(RunKeyPath, true))
                    {
                        if (key != null) key.DeleteValue(RunValueName, false);
                    }
                }
                catch
                {
                    // 关闭开机启动失败不影响配置保存；系统策略可能禁止写入。
                }
                AppSettings disabled = Store.Load();
                disabled.AutoStart = false;
                Store.Save(disabled);
                return true;
            }

            try
            {
                using (RegistryKey key = Registry.CurrentUser.OpenSubKey(RunKeyPath, true))
                {
                    if (key == null) throw new InvalidOperationException("无法打开开机启动注册表项");
                    key.SetValue(RunValueName, "\"" + Application.ExecutablePath + "\" --startup");
                }
            }
            catch (Exception ex)
            {
                registryOk = false;
                Logger.Log("设置开机启动失败", ex);
            }

            AppSettings settings = Store.Load();
            settings.AutoStart = enabled && registryOk;
            Store.Save(settings);
            return enabled ? registryOk : true;
        }

        public bool IsAutoStartEnabled()
        {
            try
            {
                using (RegistryKey key = Registry.CurrentUser.OpenSubKey(RunKeyPath, false))
                {
                    if (key == null) return false;
                    object value = key.GetValue(RunValueName);
                    return value != null;
                }
            }
            catch
            {
                return false;
            }
        }

        public void ExitApp()
        {
            if (_exiting) return;
            _exiting = true;
            try
            {
                if (_trayRefreshTimer != null) _trayRefreshTimer.Stop();
                if (_startupTimer != null) _startupTimer.Stop();
                Native.Unregister(HotkeySelection, _hotkeyWindow.Handle);
                Native.Unregister(HotkeyClipboard, _hotkeyWindow.Handle);
                Native.Unregister(HotkeyMain, _hotkeyWindow.Handle);
                _hotkeyWindow.Dispose();
                if (_popup != null && !_popup.IsDisposed) _popup.Close();
                if (_settings != null && !_settings.IsDisposed) _settings.Close();
                if (_main != null && !_main.IsDisposed)
                {
                    _main.AllowClose();
                    _main.Close();
                }
                _tray.Visible = false;
                _tray.Dispose();
            }
            catch (Exception ex)
            {
                Logger.Log("退出时清理失败", ex);
            }
            ExitThread();
        }

        private void RegisterHotkeys()
        {
            AppSettings settings = Store.Load();
            HotkeySpec selection = Native.ParseHotkey(settings.HotkeySelection);
            if (selection == null) selection = Native.ParseHotkey("Ctrl+Alt+T");
            HotkeySpec clipboard = Native.ParseHotkey(settings.HotkeyClipboard);
            if (clipboard == null) clipboard = Native.ParseHotkey("Ctrl+Alt+C");
            HotkeySpec main = Native.ParseHotkey(settings.HotkeyMain);
            if (main == null) main = Native.ParseHotkey("Ctrl+Alt+D");

            bool selectionOk = RegisterSpec(HotkeySelection, selection);
            if (!selectionOk)
            {
                HotkeySpec fallback = Native.ParseHotkey("Ctrl+Shift+F9");
                if (RegisterSpec(HotkeySelection, fallback))
                {
                    selection = fallback;
                    selectionOk = true;
                }
            }
            bool clipboardOk = RegisterSpec(HotkeyClipboard, clipboard);
            bool mainOk = RegisterSpec(HotkeyMain, main);

            SelectionHotkeyLabel = selectionOk ? selection.Text : "快捷键不可用";
            ClipboardHotkeyLabel = clipboardOk ? clipboard.Text : "快捷键不可用";
            MainHotkeyLabel = mainOk ? main.Text : "快捷键不可用";
            HotkeyStatus =
                "翻译选中文字：" + SelectionHotkeyLabel + "\n" +
                "翻译剪贴板：" + ClipboardHotkeyLabel + "\n" +
                "打开主窗口：" + MainHotkeyLabel;
            UpdateHotkeyMenuText();
            Logger.Log(HotkeyStatus, null);

            if (!selectionOk)
            {
                ShowBalloon("翻译选中文字的快捷键注册失败，请使用托盘菜单或换一个组合键。");
            }
            else if (!string.Equals(selection.Text, settings.HotkeySelection, StringComparison.OrdinalIgnoreCase))
            {
                ShowBalloon("原快捷键被占用，已临时改用 " + selection.Text + " 翻译选中文字。");
            }
            else if (!clipboardOk)
            {
                ShowBalloon("翻译剪贴板的快捷键注册失败，请使用托盘菜单或换一个组合键。");
            }
        }

        public void ApplyHotkeys()
        {
            if (_exiting) return;
            _hotkeysSuspended = false;
            UnregisterHotkeys();
            RegisterHotkeys();
        }

        public void SuspendHotkeys()
        {
            if (_exiting || _hotkeysSuspended) return;
            UnregisterHotkeys();
            _hotkeysSuspended = true;
        }

        public void ResumeHotkeys()
        {
            if (_exiting || !_hotkeysSuspended) return;
            _hotkeysSuspended = false;
            RegisterHotkeys();
        }

        private void UnregisterHotkeys()
        {
            try
            {
                Native.Unregister(HotkeySelection, _hotkeyWindow.Handle);
                Native.Unregister(HotkeyClipboard, _hotkeyWindow.Handle);
                Native.Unregister(HotkeyMain, _hotkeyWindow.Handle);
            }
            catch (Exception ex)
            {
                Logger.Log("注销旧快捷键失败", ex);
            }
        }

        private bool RegisterSpec(int id, HotkeySpec spec)
        {
            if (spec == null) return false;
            bool ok = Native.Register(id, spec.Modifiers | Native.MOD_NOREPEAT, spec.Key, _hotkeyWindow.Handle);
            if (!ok) ok = Native.Register(id, spec.Modifiers, spec.Key, _hotkeyWindow.Handle);
            return ok;
        }

        private void UpdateHotkeyMenuText()
        {
            if (_selectionItem != null) _selectionItem.Text = "翻译选中文字    " + SelectionHotkeyLabel;
            if (_clipboardItem != null) _clipboardItem.Text = "翻译剪贴板    " + ClipboardHotkeyLabel;
            if (_mainItem != null) _mainItem.Text = "打开主窗口    " + MainHotkeyLabel;
        }

        private void OnHotkey(int id)
        {
            if (id == -1) ShowMain();
            else if (id == -2) ShowSettings();
            else if (id == HotkeySelection) TranslateSelection();
            else if (id == HotkeyClipboard) TranslateClipboard();
            else if (id == HotkeyMain) ShowMain();
        }

        public void NotifyHiddenToTray()
        {
            if (_trayHintShown) return;
            _trayHintShown = true;
            ShowBalloon("深译已最小化到任务栏，仍可从任务栏或托盘图标打开。");
        }

        private string CaptureSelection()
        {
            if (_popup != null && !_popup.IsDisposed) _popup.Close();
            IDataObject oldData = null;
            string oldText = null;
            try
            {
                oldData = Clipboard.GetDataObject();
                if (Clipboard.ContainsText()) oldText = Clipboard.GetText();
            }
            catch
            {
            }

            uint before = Native.ClipboardSequence();
            string captured = null;

            // 先尝试直接给焦点控件发送 WM_COPY。标准 Edit/RichEdit（记事本等）
            // 不依赖键盘模拟，也能避免 Ctrl/Alt 还按着时复制失败。
            Native.TryCopyFocusedControl();
            for (int i = 0; i < 12; i++)
            {
                Thread.Sleep(30);
                captured = ReadClipboardChange(before, oldText);
                if (captured != null) break;
            }

            if (captured == null)
            {
                Native.SendCtrlC();
                for (int i = 0; i < 40; i++)
                {
                    if (i == 12 && Native.ClipboardSequence() == before)
                    {
                        // 有些应用第一次 Ctrl+C 会丢失（例如刚切换焦点），补发一次。
                        Native.SendCtrlC();
                    }
                    Thread.Sleep(30);
                    captured = ReadClipboardChange(before, oldText);
                    if (captured != null) break;
                }
            }

            if (captured == null)
            {
                Logger.Log(
                    "选区抓取失败：剪贴板序号 " + before + " -> " + Native.ClipboardSequence() +
                    "；原剪贴板文本长度 " + (oldText == null ? 0 : oldText.Length),
                    null);
            }

            try
            {
                if (oldData != null) Clipboard.SetDataObject(oldData, true, 5, 100);
                else if (oldText != null) Clipboard.SetText(oldText);
            }
            catch
            {
                // 某些程序的数据对象无法写回，忽略
            }
            return captured == null ? "" : captured.Trim();
        }

        private static string ReadClipboardChange(uint before, string oldText)
        {
            try
            {
                if (!Clipboard.ContainsText()) return null;
                string current = Clipboard.GetText();
                if (string.IsNullOrEmpty(current)) return null;
                if (Native.ClipboardSequence() != before || current != oldText) return current;
            }
            catch
            {
            }
            return null;
        }

        private void AutoStartClicked(object sender, EventArgs e)
        {
            bool enabled = _autoStartItem.Checked;
            bool ok = SetAutoStart(enabled);
            if (enabled && !ok)
            {
                _autoStartItem.Checked = false;
                ShowBalloon("无法设置开机启动：系统拒绝注册表访问。可手动创建启动快捷方式。");
            }
            else
            {
                _autoStartItem.Checked = IsAutoStartEnabled();
            }
        }

        private void ShowBalloon(string message)
        {
            try
            {
                _tray.ShowBalloonTip(3200, "深译", message, ToolTipIcon.Info);
            }
            catch
            {
            }
        }

        private static void OpenBrowserExtensionsPage()
        {
            string browser = FindBrowser();
            if (browser != null)
            {
                string page = browser.ToLowerInvariant().Contains("msedge") ? "edge://extensions" : "chrome://extensions";
                try
                {
                    Process.Start(browser, page);
                    return;
                }
                catch (Exception ex)
                {
                    Logger.Log("打开浏览器扩展页失败", ex);
                }
            }
            try
            {
                Clipboard.SetText("chrome://extensions");
            }
            catch
            {
            }
            MessageBox.Show(
                "未能自动打开浏览器。已复制地址 chrome://extensions，请粘贴到浏览器地址栏。",
                "深译",
                MessageBoxButtons.OK,
                MessageBoxIcon.Information);
        }

        private static string FindBrowser()
        {
            string programFiles = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles);
            string programFilesX86 = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86);
            string local = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
            string[] candidates = new string[]
            {
                Path.Combine(programFiles, @"Google\Chrome\Application\chrome.exe"),
                Path.Combine(programFilesX86, @"Google\Chrome\Application\chrome.exe"),
                Path.Combine(local, @"Google\Chrome\Application\chrome.exe"),
                Path.Combine(programFilesX86, @"Microsoft\Edge\Application\msedge.exe"),
                Path.Combine(programFiles, @"Microsoft\Edge\Application\msedge.exe")
            };
            for (int i = 0; i < candidates.Length; i++)
            {
                if (File.Exists(candidates[i])) return candidates[i];
            }
            return null;
        }
    }
}
