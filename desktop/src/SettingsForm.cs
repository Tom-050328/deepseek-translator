using System;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Globalization;
using System.IO;
using System.Threading;
using System.Windows.Forms;

namespace DeepSeekTranslator
{
    public sealed class SettingsForm : Form
    {
        private readonly TrayApp _owner;
        private readonly TextBox _baseUrl;
        private readonly TextBox _apiKey;
        private readonly TextBox _model;
        private readonly ComboBox _lang;
        private readonly ComboBox _temperature;
        private readonly ComboBox _maxTokens;
        private readonly RichTextBox _glossary;
        private readonly RichTextBox _prompt;
        private readonly CheckBox _autoStart;
        private readonly Label _testResult;
        private readonly TextBox _hotkeySelection;
        private readonly TextBox _hotkeyClipboard;
        private readonly TextBox _hotkeyMain;
        private readonly RoundedButton _testButton;
        private readonly RoundedButton _saveButton;
        private bool _testing;

        public SettingsForm(TrayApp owner)
        {
            _owner = owner;
            Text = "深译 · 设置";
            ClientSize = new Size(620, 720);
            FormBorderStyle = FormBorderStyle.FixedSingle;
            MaximizeBox = false;
            MinimizeBox = false;
            StartPosition = FormStartPosition.Manual;
            BackColor = UiTheme.Background;
            Font = UiTheme.Font(9f);
            AutoScaleMode = AutoScaleMode.Font;
            try
            {
                Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
            }
            catch
            {
            }

            Panel header = new Panel();
            header.Bounds = new Rectangle(0, 0, 620, 64);
            header.Paint += delegate(object sender, PaintEventArgs e)
            {
                using (LinearGradientBrush brush = new LinearGradientBrush(header.ClientRectangle, UiTheme.Brand, UiTheme.Brand2, 25f))
                {
                    e.Graphics.FillRectangle(brush, header.ClientRectangle);
                }
            };
            Controls.Add(header);

            PictureBox logo = new PictureBox();
            logo.Bounds = new Rectangle(20, 15, 34, 34);
            logo.Image = UiTheme.Logo(34, true);
            logo.BackColor = Color.Transparent;
            header.Controls.Add(logo);

            Label title = new Label();
            title.Text = "设置";
            title.Font = UiTheme.Font(14f, FontStyle.Bold);
            title.ForeColor = Color.White;
            title.BackColor = Color.Transparent;
            title.AutoSize = true;
            title.Location = new Point(66, 12);
            header.Controls.Add(title);

            Label subtitle = new Label();
            subtitle.Text = "API 配置、翻译偏好，以及与浏览器扩展共用同一套设置";
            subtitle.Font = UiTheme.Font(8.5f);
            subtitle.ForeColor = Color.FromArgb(225, 229, 255);
            subtitle.BackColor = Color.Transparent;
            subtitle.AutoSize = true;
            subtitle.Location = new Point(68, 37);
            header.Controls.Add(subtitle);

            Panel content = new Panel();
            content.Bounds = new Rectangle(0, 64, 620, 596);
            content.AutoScroll = true;
            content.BackColor = UiTheme.Background;
            Controls.Add(content);
            Track(content, "contentPanel");

            AddSection(content, "接口与模型", 20);
            AddLabel(content, "Base URL", 20, 54, 90);
            _baseUrl = MakeText(content, 120, 50, 460, "");
            Track(_baseUrl, "baseUrl");
            AddLabel(content, "API Key", 20, 92, 90);
            _apiKey = MakeText(content, 120, 88, 460, "");
            _apiKey.PasswordChar = '●';
            Track(_apiKey, "apiKey");

            AddLabel(content, "模型", 20, 130, 90);
            _model = MakeText(content, 120, 126, 236, "");
            Track(_model, "model");
            _testButton = new RoundedButton();
            _testButton.Text = "测试连接";
            _testButton.Bounds = new Rectangle(372, 124, 120, 32);
            _testButton.FillColor = Color.White;
            _testButton.FillColor2 = Color.White;
            _testButton.HoverColor = UiTheme.Soft;
            _testButton.TextColor = UiTheme.Brand;
            _testButton.BorderColor = Color.FromArgb(200, 210, 245);
            _testButton.Font = UiTheme.Font(9f, FontStyle.Bold);
            _testButton.Click += TestConnection;
            content.Controls.Add(_testButton);

            _testResult = new Label();
            _testResult.Bounds = new Rectangle(120, 160, 460, 34);
            _testResult.ForeColor = UiTheme.Muted;
            _testResult.Font = UiTheme.Font(8.5f);
            _testResult.AutoEllipsis = true;
            content.Controls.Add(_testResult);

            AddSection(content, "翻译偏好", 204);
            AddLabel(content, "目标语言", 20, 238, 90);
            _lang = new ComboBox();
            _lang.Bounds = new Rectangle(120, 234, 190, 28);
            UiTheme.StyleCombo(_lang);
            _lang.FormattingEnabled = true;
            _lang.Format += delegate(object sender, ListControlConvertEventArgs e)
            {
                LanguageOption option = e.ListItem as LanguageOption;
                if (option != null) e.Value = option.Label;
            };
            for (int i = 0; i < AppSettings.Languages.Length; i++) _lang.Items.Add(AppSettings.Languages[i]);
            content.Controls.Add(_lang);
            Track(_lang, "language");

            AddLabel(content, "温度", 20, 276, 90);
            _temperature = new ComboBox();
            _temperature.Bounds = new Rectangle(120, 272, 90, 28);
            UiTheme.StyleCombo(_temperature);
            _temperature.Items.AddRange(new object[] { "0.00", "0.10", "0.20", "0.30", "0.50", "0.70", "1.00" });
            content.Controls.Add(_temperature);
            Track(_temperature, "temperature");
            AddHint(content, "越低越稳定，翻译建议 0～0.3", 220, 276);

            AddLabel(content, "最大 Tokens", 20, 312, 98);
            _maxTokens = new ComboBox();
            _maxTokens.Bounds = new Rectangle(120, 308, 110, 28);
            UiTheme.StyleCombo(_maxTokens);
            _maxTokens.Items.AddRange(new object[] { "1024", "2048", "4096", "6144", "8192" });
            content.Controls.Add(_maxTokens);
            Track(_maxTokens, "maxTokens");
            AddHint(content, "长文本可适当调大", 240, 312);

            AddLabel(content, "术语表", 20, 352, 90);
            _glossary = new RichTextBox();
            _glossary.Bounds = new Rectangle(120, 348, 460, 66);
            _glossary.ScrollBars = RichTextBoxScrollBars.Vertical;
            _glossary.DetectUrls = false;
            _glossary.BackColor = Color.White;
            _glossary.BorderStyle = BorderStyle.FixedSingle;
            _glossary.Font = UiTheme.Font(9.5f);
            content.Controls.Add(_glossary);
            Track(_glossary, "glossary");
            AddHint(content, "每行一条，例如：API => 接口", 120, 418);

            AddLabel(content, "系统提示词", 20, 446, 90);
            _prompt = new RichTextBox();
            _prompt.Bounds = new Rectangle(120, 442, 460, 66);
            _prompt.ScrollBars = RichTextBoxScrollBars.Vertical;
            _prompt.DetectUrls = false;
            _prompt.BackColor = Color.White;
            _prompt.BorderStyle = BorderStyle.FixedSingle;
            _prompt.Font = UiTheme.Font(9.5f);
            content.Controls.Add(_prompt);
            Track(_prompt, "systemPrompt");
            AddHint(content, "留空使用内置提示词", 120, 512);

            AddSection(content, "桌面与快捷键", 516);

            AddLabel(content, "选中翻译", 20, 552, 90);
            _hotkeySelection = MakeText(content, 120, 548, 180, "");
            _hotkeySelection.KeyDown += CaptureHotkey;
            Track(_hotkeySelection, "hotkeySelection");

            AddLabel(content, "剪贴板", 20, 590, 90);
            _hotkeyClipboard = MakeText(content, 120, 586, 180, "");
            _hotkeyClipboard.KeyDown += CaptureHotkey;
            Track(_hotkeyClipboard, "hotkeyClipboard");

            AddLabel(content, "主窗口", 20, 628, 90);
            _hotkeyMain = MakeText(content, 120, 624, 180, "");
            _hotkeyMain.KeyDown += CaptureHotkey;
            Track(_hotkeyMain, "hotkeyMain");

            AddHint(content, "点击输入框后直接按组合键；组合键需包含 Ctrl/Alt/Shift。", 120, 660);

            _autoStart = new CheckBox();
            _autoStart.Text = "开机时自动启动并驻留系统托盘";
            _autoStart.ForeColor = UiTheme.Ink;
            _autoStart.AutoSize = true;
            _autoStart.Location = new Point(120, 692);
            content.Controls.Add(_autoStart);
            Track(_autoStart, "autoStart");

            AddSection(content, "与浏览器扩展共用配置", 730);
            RoundedButton exportButton = new RoundedButton();
            exportButton.Text = "导出给扩展";
            exportButton.Bounds = new Rectangle(120, 762, 130, 32);
            exportButton.FillColor = Color.White;
            exportButton.FillColor2 = Color.White;
            exportButton.HoverColor = UiTheme.Soft;
            exportButton.TextColor = UiTheme.Brand;
            exportButton.BorderColor = Color.FromArgb(200, 210, 245);
            exportButton.Font = UiTheme.Font(9f, FontStyle.Bold);
            exportButton.Click += ExportForExtension;
            content.Controls.Add(exportButton);

            RoundedButton importButton = new RoundedButton();
            importButton.Text = "从扩展导入";
            importButton.Bounds = new Rectangle(262, 762, 130, 32);
            importButton.FillColor = Color.White;
            importButton.FillColor2 = Color.White;
            importButton.HoverColor = UiTheme.Soft;
            importButton.TextColor = UiTheme.Brand;
            importButton.BorderColor = Color.FromArgb(200, 210, 245);
            importButton.Font = UiTheme.Font(9f, FontStyle.Bold);
            importButton.Click += ImportFromExtension;
            content.Controls.Add(importButton);
            AddHint(content, "导出为扩展可识别的 JSON（包含 API Key），在扩展设置 → 缓存与数据 → 导入设置中载入。", 120, 802);

            Panel footer = new Panel();
            footer.Bounds = new Rectangle(0, 660, 620, 60);
            footer.BackColor = Color.White;
            footer.Paint += delegate(object sender, PaintEventArgs e)
            {
                using (Pen pen = new Pen(UiTheme.Line))
                {
                    e.Graphics.DrawLine(pen, 0, 0, footer.Width, 0);
                }
            };
            Controls.Add(footer);

            Label version = new Label();
            version.Text = "配置：" + _owner.Store.FilePath;
            version.ForeColor = Color.FromArgb(160, 165, 180);
            version.Font = UiTheme.Font(8f);
            version.AutoSize = false;
            version.AutoEllipsis = true;
            version.Bounds = new Rectangle(20, 18, 350, 24);
            version.Cursor = Cursors.Hand;
            version.Click += delegate
            {
                try
                {
                    Process.Start("explorer.exe", Path.GetDirectoryName(_owner.Store.FilePath));
                }
                catch
                {
                }
            };
            footer.Controls.Add(version);

            _saveButton = new RoundedButton();
            _saveButton.Text = "保存";
            _saveButton.Bounds = new Rectangle(396, 14, 100, 34);
            _saveButton.Click += SaveSettings;
            footer.Controls.Add(_saveButton);
            Track(_saveButton, "saveButton");

            RoundedButton cancel = new RoundedButton();
            cancel.Text = "取消";
            cancel.Bounds = new Rectangle(506, 14, 94, 34);
            cancel.FillColor = Color.White;
            cancel.FillColor2 = Color.White;
            cancel.HoverColor = UiTheme.Soft;
            cancel.TextColor = UiTheme.Muted;
            cancel.BorderColor = UiTheme.Line;
            cancel.Click += delegate { Close(); };
            footer.Controls.Add(cancel);

            Load += delegate { LoadSettingsIntoForm(); };
            Shown += delegate
            {
                _owner.SuspendHotkeys();
                Native.SetCueBanner(_baseUrl.Handle, "https://api.deepseek.com");
                Native.SetCueBanner(_apiKey.Handle, "sk-…");
                Native.SetCueBanner(_model.Handle, "deepseek-chat");
            };
            FormClosed += delegate { _owner.ResumeHotkeys(); };
        }

        private void AddSection(Panel parent, string text, int y)
        {
            Label label = new Label();
            label.Text = text;
            label.Font = UiTheme.Font(10.5f, FontStyle.Bold);
            label.ForeColor = UiTheme.Ink;
            label.AutoSize = true;
            label.Location = new Point(20, y);
            parent.Controls.Add(label);
            Panel line = new Panel();
            line.Bounds = new Rectangle(20, y + 26, 560, 1);
            line.BackColor = UiTheme.Line;
            parent.Controls.Add(line);
        }

        private void AddLabel(Panel parent, string text, int x, int y, int width)
        {
            Label label = new Label();
            label.Text = text;
            label.ForeColor = UiTheme.Muted;
            label.Font = UiTheme.Font(9f);
            label.AutoSize = false;
            label.TextAlign = ContentAlignment.MiddleLeft;
            label.Bounds = new Rectangle(x, y, width, 26);
            parent.Controls.Add(label);
        }

        private Label AddHint(Panel parent, string text, int x, int y)
        {
            Label label = new Label();
            label.Text = text;
            label.ForeColor = Color.FromArgb(155, 160, 175);
            label.Font = UiTheme.Font(8f);
            label.AutoSize = true;
            label.MaximumSize = new Size(460, 0);
            label.Location = new Point(x, y);
            parent.Controls.Add(label);
            return label;
        }

        private void CaptureHotkey(object sender, KeyEventArgs e)
        {
            e.SuppressKeyPress = true;
            Keys key = e.KeyCode;
            if (key == Keys.ControlKey || key == Keys.ShiftKey || key == Keys.Menu ||
                key == Keys.LWin || key == Keys.RWin)
            {
                return;
            }

            uint modifiers = 0;
            if (e.Control) modifiers |= Native.MOD_CONTROL;
            if (e.Alt) modifiers |= Native.MOD_ALT;
            if (e.Shift) modifiers |= Native.MOD_SHIFT;

            TextBox box = sender as TextBox;
            if (box == null) return;
            if (modifiers == 0)
            {
                box.Text = "需要 Ctrl/Alt/Shift";
                return;
            }
            box.Text = Native.FormatHotkey(modifiers, key);
            box.SelectionStart = box.Text.Length;
        }

        private static void Track(Control control, string name)
        {
            if (control == null) return;
            control.HandleCreated += delegate
            {
                Logger.Log("设置控件句柄已创建：" + name, null);
            };
        }

        private static void SelectComboValue(ComboBox combo, string value)
        {
            int index = combo.FindStringExact(value);
            if (index < 0)
            {
                combo.Items.Add(value);
                index = combo.Items.Count - 1;
            }
            combo.SelectedIndex = index;
        }

        private TextBox MakeText(Panel parent, int x, int y, int width, string value)
        {
            TextBox box = new TextBox();
            box.Bounds = new Rectangle(x, y, width, 28);
            box.Text = value;
            box.BackColor = Color.White;
            box.BorderStyle = BorderStyle.FixedSingle;
            box.Font = UiTheme.Font(9.5f);
            parent.Controls.Add(box);
            return box;
        }

        private void LoadSettingsIntoForm()
        {
            AppSettings settings = _owner.Store.Load();
            _baseUrl.Text = settings.BaseUrl;
            _apiKey.Text = settings.ApiKey;
            _model.Text = settings.Model;
            _glossary.Text = settings.Glossary;
            _prompt.Text = settings.SystemPrompt;
            SelectComboValue(_temperature, settings.Temperature.ToString("0.00", CultureInfo.InvariantCulture));
            SelectComboValue(_maxTokens, settings.MaxTokens.ToString(CultureInfo.InvariantCulture));
            _autoStart.Checked = settings.AutoStart;
            _hotkeySelection.Text = settings.HotkeySelection;
            _hotkeyClipboard.Text = settings.HotkeyClipboard;
            _hotkeyMain.Text = settings.HotkeyMain;
            for (int i = 0; i < _lang.Items.Count; i++)
            {
                LanguageOption option = _lang.Items[i] as LanguageOption;
                if (option != null && option.Code == settings.TargetLang)
                {
                    _lang.SelectedIndex = i;
                    break;
                }
            }
            _testResult.Text = "";
        }

        private AppSettings BuildSettings()
        {
            AppSettings settings = _owner.Store.Load();
            settings.BaseUrl = _baseUrl.Text.Trim();
            settings.ApiKey = _apiKey.Text.Trim();
            settings.Model = _model.Text.Trim();
            settings.Glossary = _glossary.Text;
            settings.SystemPrompt = _prompt.Text;
            double temperature;
            if (double.TryParse(_temperature.Text, NumberStyles.Float, CultureInfo.InvariantCulture, out temperature))
            {
                settings.Temperature = temperature;
            }
            int maxTokens;
            if (int.TryParse(_maxTokens.Text, NumberStyles.Integer, CultureInfo.InvariantCulture, out maxTokens))
            {
                settings.MaxTokens = maxTokens;
            }
            settings.AutoStart = _autoStart.Checked;
            settings.HotkeySelection = _hotkeySelection.Text.Trim();
            settings.HotkeyClipboard = _hotkeyClipboard.Text.Trim();
            settings.HotkeyMain = _hotkeyMain.Text.Trim();
            LanguageOption option = _lang.SelectedItem as LanguageOption;
            if (option != null) settings.TargetLang = option.Code;
            return settings;
        }

        private void SaveSettings(object sender, EventArgs e)
        {
            AppSettings settings = BuildSettings();
            if (string.IsNullOrEmpty(settings.BaseUrl))
            {
                MessageBox.Show(this, "请填写 Base URL。", "深译", MessageBoxButtons.OK, MessageBoxIcon.Warning);
                _baseUrl.Focus();
                return;
            }
            if (string.IsNullOrEmpty(settings.Model))
            {
                MessageBox.Show(this, "请填写模型名称。", "深译", MessageBoxButtons.OK, MessageBoxIcon.Warning);
                _model.Focus();
                return;
            }

            HotkeySpec selection = Native.ParseHotkey(settings.HotkeySelection);
            HotkeySpec clipboard = Native.ParseHotkey(settings.HotkeyClipboard);
            HotkeySpec main = Native.ParseHotkey(settings.HotkeyMain);
            if (selection == null || clipboard == null || main == null)
            {
                _testResult.ForeColor = UiTheme.Danger;
                _testResult.Text = "快捷键格式无效。请点击快捷键输入框后直接按组合键（需包含 Ctrl/Alt/Shift）。";
                if (selection == null) _hotkeySelection.Focus();
                else if (clipboard == null) _hotkeyClipboard.Focus();
                else _hotkeyMain.Focus();
                return;
            }
            if (string.Equals(selection.Text, clipboard.Text, StringComparison.OrdinalIgnoreCase) ||
                string.Equals(selection.Text, main.Text, StringComparison.OrdinalIgnoreCase) ||
                string.Equals(clipboard.Text, main.Text, StringComparison.OrdinalIgnoreCase))
            {
                _testResult.ForeColor = UiTheme.Danger;
                _testResult.Text = "三个快捷键不能重复，请修改后再保存。";
                return;
            }
            settings.HotkeySelection = selection.Text;
            settings.HotkeyClipboard = clipboard.Text;
            settings.HotkeyMain = main.Text;

            try
            {
                _owner.Store.Save(settings);
            }
            catch (Exception ex)
            {
                MessageBox.Show(
                    this,
                    "保存失败：\n" + _owner.Store.FilePath + "\n\n" + ex.Message,
                    "深译",
                    MessageBoxButtons.OK,
                    MessageBoxIcon.Error);
                return;
            }

            _owner.ApplyHotkeys();
            bool autoStartOk = _owner.SetAutoStart(settings.AutoStart);
            if (settings.AutoStart && !autoStartOk)
            {
                settings.AutoStart = false;
                _owner.Store.Save(settings);
                _autoStart.Checked = false;
                _testResult.ForeColor = Color.FromArgb(183, 121, 31);
                _testResult.Text = "配置已保存；但系统拒绝开机启动所需的注册表访问。可以取消勾选后再次保存。";
                return;
            }
            _owner.OnSettingsSaved();
            DialogResult = DialogResult.OK;
            Close();
        }

        private void TestConnection(object sender, EventArgs e)
        {
            if (_testing) return;
            AppSettings settings = BuildSettings();
            if (string.IsNullOrEmpty(settings.BaseUrl) || string.IsNullOrEmpty(settings.Model))
            {
                _testResult.ForeColor = UiTheme.Danger;
                _testResult.Text = "请先填写 Base URL 与模型名称。";
                return;
            }
            _testing = true;
            _testButton.Enabled = false;
            _testResult.ForeColor = UiTheme.Muted;
            _testResult.Text = "正在连接 " + settings.BaseUrl + " …";
            ThreadPool.QueueUserWorkItem(delegate
            {
                TestConnectionResult result = new TranslationClient().TestConnection(settings);
                SafeUi(delegate
                {
                    _testing = false;
                    _testButton.Enabled = true;
                    if (result.Ok)
                    {
                        _testResult.ForeColor = UiTheme.Ok;
                        _testResult.Text = "连接成功 · " + result.LatencyMs + " ms · 模型 " + result.Model +
                                           (string.IsNullOrEmpty(result.Sample) ? "" : " · 回复：" + result.Sample);
                    }
                    else
                    {
                        _testResult.ForeColor = UiTheme.Danger;
                        _testResult.Text = "连接失败：" + result.Error;
                    }
                });
            });
        }

        private void ExportForExtension(object sender, EventArgs e)
        {
            AppSettings settings = BuildSettings();
            if (string.IsNullOrEmpty(settings.BaseUrl) || string.IsNullOrEmpty(settings.Model))
            {
                MessageBox.Show(this, "请先填写 Base URL 与模型名称。", "深译", MessageBoxButtons.OK, MessageBoxIcon.Warning);
                return;
            }
            using (SaveFileDialog dialog = new SaveFileDialog())
            {
                dialog.Title = "导出给浏览器扩展";
                dialog.Filter = "JSON 文件 (*.json)|*.json";
                dialog.FileName = "deepseek-translator-settings.json";
                try
                {
                    dialog.InitialDirectory = Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory);
                }
                catch
                {
                }
                if (dialog.ShowDialog(this) != DialogResult.OK) return;
                try
                {
                    _owner.Store.SaveExtensionJson(settings, dialog.FileName);
                    MessageBox.Show(this,
                        "设置已导出（包含 API Key）：\n" + dialog.FileName +
                        "\n\n在浏览器扩展中打开：设置 → 缓存与数据 → 导入设置，选择该文件即可。",
                        "深译", MessageBoxButtons.OK, MessageBoxIcon.Information);
                }
                catch (Exception ex)
                {
                    MessageBox.Show(this, "导出失败：" + ex.Message, "深译", MessageBoxButtons.OK, MessageBoxIcon.Error);
                }
            }
        }

        private void ImportFromExtension(object sender, EventArgs e)
        {
            using (OpenFileDialog dialog = new OpenFileDialog())
            {
                dialog.Title = "从浏览器扩展导入设置";
                dialog.Filter = "JSON 文件 (*.json)|*.json|所有文件 (*.*)|*.*";
                if (dialog.ShowDialog(this) != DialogResult.OK) return;
                try
                {
                    string json = File.ReadAllText(dialog.FileName);
                    AppSettings imported = SettingsStore.FromExtensionJson(json, _owner.Store.Load());
                    ApplySettingsToForm(imported);
                    _testResult.ForeColor = UiTheme.Ok;
                    _testResult.Text = "已载入扩展设置，点击“保存”生效。";
                }
                catch (Exception ex)
                {
                    MessageBox.Show(this, "导入失败：" + ex.Message, "深译", MessageBoxButtons.OK, MessageBoxIcon.Error);
                }
            }
        }

        private void ApplySettingsToForm(AppSettings settings)
        {
            _baseUrl.Text = settings.BaseUrl;
            _apiKey.Text = settings.ApiKey;
            _model.Text = settings.Model;
            _glossary.Text = settings.Glossary;
            _prompt.Text = settings.SystemPrompt;
            SelectComboValue(_temperature, settings.Temperature.ToString("0.00", CultureInfo.InvariantCulture));
            SelectComboValue(_maxTokens, settings.MaxTokens.ToString(CultureInfo.InvariantCulture));
            for (int i = 0; i < _lang.Items.Count; i++)
            {
                LanguageOption option = _lang.Items[i] as LanguageOption;
                if (option != null && option.Code == settings.TargetLang)
                {
                    _lang.SelectedIndex = i;
                    break;
                }
            }
        }

        private void SafeUi(Action action)
        {
            if (IsDisposed || !IsHandleCreated) return;
            try
            {
                BeginInvoke(action);
            }
            catch
            {
            }
        }
    }
}
