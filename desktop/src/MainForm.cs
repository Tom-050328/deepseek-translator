using System;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Threading;
using System.Windows.Forms;

namespace DeepSeekTranslator
{
    public sealed class MainForm : Form
    {
        private readonly TrayApp _owner;
        private readonly TextBox _input;
        private readonly RichTextBox _output;
        private readonly ComboBox _lang;
        private readonly RoundedButton _translateButton;
        private readonly RoundedButton _clearButton;
        private readonly RoundedButton _copyButton;
        private readonly Label _status;
        private readonly Label _hint;
        private readonly Label _inputHint;
        private readonly Label _outputHint;
        private bool _loading;
        private bool _busy;
        private CancellationTokenSource _cts;
        private bool _allowClose;

        public MainForm(TrayApp owner)
        {
            _owner = owner;
            Text = "深译 · DeepSeek 桌面翻译";
            ClientSize = new Size(520, 700);
            FormBorderStyle = FormBorderStyle.FixedSingle;
            MaximizeBox = false;
            StartPosition = FormStartPosition.CenterScreen;
            BackColor = UiTheme.Background;
            Font = UiTheme.Font(9f);
            AutoScaleMode = AutoScaleMode.Dpi;
            AutoScaleDimensions = new SizeF(96F, 96F);
            try
            {
                Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
            }
            catch
            {
            }

            Panel header = new Panel();
            header.Bounds = new Rectangle(0, 0, ClientSize.Width, 88);
            header.Anchor = AnchorStyles.Top | AnchorStyles.Left | AnchorStyles.Right;
            header.Paint += PaintHeader;
            Controls.Add(header);

            PictureBox logo = new PictureBox();
            logo.Bounds = new Rectangle(22, 22, 44, 44);
            logo.Image = UiTheme.Logo(44, true);
            logo.BackColor = Color.Transparent;
            header.Controls.Add(logo);

            Label title = new Label();
            title.Text = "深译";
            title.Font = UiTheme.Font(17f, FontStyle.Bold);
            title.ForeColor = Color.White;
            title.BackColor = Color.Transparent;
            title.AutoSize = true;
            title.Location = new Point(78, 22);
            header.Controls.Add(title);

            Label subtitle = new Label();
            subtitle.Text = "DeepSeek 桌面翻译 · 选中即译";
            subtitle.Font = UiTheme.Font(9f);
            subtitle.ForeColor = Color.FromArgb(225, 229, 255);
            subtitle.BackColor = Color.Transparent;
            subtitle.AutoSize = true;
            subtitle.Location = new Point(80, 51);
            header.Controls.Add(subtitle);

            LinkLabel settingsLink = new LinkLabel();
            settingsLink.Text = "设置";
            settingsLink.Font = UiTheme.Font(9.5f, FontStyle.Bold);
            settingsLink.LinkColor = Color.White;
            settingsLink.ActiveLinkColor = Color.FromArgb(230, 235, 255);
            settingsLink.VisitedLinkColor = Color.White;
            settingsLink.LinkBehavior = LinkBehavior.HoverUnderline;
            settingsLink.BackColor = Color.Transparent;
            settingsLink.AutoSize = true;
            settingsLink.Location = new Point(456, 34);
            settingsLink.LinkClicked += delegate { _owner.ShowSettings(); };
            header.Controls.Add(settingsLink);

            Label langLabel = new Label();
            langLabel.Text = "目标语言";
            langLabel.ForeColor = UiTheme.Muted;
            langLabel.AutoSize = true;
            langLabel.Location = new Point(24, 108);
            Controls.Add(langLabel);

            _lang = new ComboBox();
            _lang.Bounds = new Rectangle(88, 103, 160, 28);
            UiTheme.StyleCombo(_lang);
            _lang.FormattingEnabled = true;
            _lang.Format += delegate(object sender, ListControlConvertEventArgs e)
            {
                LanguageOption option = e.ListItem as LanguageOption;
                if (option != null) e.Value = option.Label;
            };
            for (int i = 0; i < AppSettings.Languages.Length; i++)
            {
                _lang.Items.Add(AppSettings.Languages[i]);
            }
            _lang.SelectedIndexChanged += LanguageChanged;
            Controls.Add(_lang);

            LinkLabel extensionLink = new LinkLabel();
            extensionLink.Text = "安装 / 打开浏览器扩展";
            extensionLink.Font = UiTheme.Font(9f);
            extensionLink.LinkColor = UiTheme.Brand;
            extensionLink.ActiveLinkColor = UiTheme.Brand2;
            extensionLink.LinkBehavior = LinkBehavior.HoverUnderline;
            extensionLink.AutoSize = true;
            extensionLink.Location = new Point(330, 108);
            extensionLink.LinkClicked += delegate { _owner.InstallBrowserExtension(); };
            Controls.Add(extensionLink);

            CardPanel inputCard = new CardPanel();
            inputCard.Bounds = new Rectangle(24, 142, 472, 170);
            inputCard.Anchor = AnchorStyles.Top | AnchorStyles.Left | AnchorStyles.Right;
            Controls.Add(inputCard);

            Label inputLabel = new Label();
            inputLabel.Text = "原文";
            inputLabel.Font = UiTheme.Font(9f, FontStyle.Bold);
            inputLabel.ForeColor = UiTheme.Muted;
            inputLabel.AutoSize = true;
            inputLabel.Location = new Point(14, 10);
            inputCard.Controls.Add(inputLabel);

            _input = new TextBox();
            _input.Bounds = new Rectangle(14, 34, 444, 120);
            _input.Anchor = AnchorStyles.Top | AnchorStyles.Left | AnchorStyles.Right | AnchorStyles.Bottom;
            _input.Multiline = true;
            _input.ScrollBars = ScrollBars.Vertical;
            _input.AcceptsReturn = true;
            _input.BorderStyle = BorderStyle.None;
            _input.BackColor = UiTheme.Soft;
            _input.ForeColor = UiTheme.Ink;
            _input.Font = UiTheme.Font(10.5f);
            _input.KeyDown += InputKeyDown;
            inputCard.Controls.Add(_input);

            _inputHint = new Label();
            _inputHint.Text = "输入或粘贴要翻译的文本…";
            _inputHint.ForeColor = Color.FromArgb(162, 167, 182);
            _inputHint.BackColor = UiTheme.Soft;
            _inputHint.Font = UiTheme.Font(10.5f);
            _inputHint.AutoSize = true;
            _inputHint.Location = new Point(19, 37);
            _inputHint.Cursor = Cursors.IBeam;
            _inputHint.Click += delegate { _input.Focus(); };
            inputCard.Controls.Add(_inputHint);
            _inputHint.BringToFront();
            _input.TextChanged += delegate { _inputHint.Visible = _input.TextLength == 0; };

            _translateButton = new RoundedButton();
            _translateButton.Text = "翻译";
            _translateButton.Bounds = new Rectangle(24, 326, 132, 40);
            _translateButton.Click += delegate { StartTranslate(); };
            Controls.Add(_translateButton);

            _clearButton = new RoundedButton();
            _clearButton.Text = "清空";
            _clearButton.Bounds = new Rectangle(166, 326, 78, 40);
            _clearButton.FillColor = Color.White;
            _clearButton.FillColor2 = Color.White;
            _clearButton.HoverColor = Color.FromArgb(238, 240, 248);
            _clearButton.TextColor = UiTheme.Muted;
            _clearButton.BorderColor = UiTheme.Line;
            _clearButton.Click += delegate
            {
                _input.Clear();
                _output.Clear();
                _inputHint.Visible = true;
                _outputHint.Visible = true;
                SetStatus("就绪", UiTheme.Muted);
                _input.Focus();
            };
            Controls.Add(_clearButton);

            _hint = new Label();
            _hint.Text = "Ctrl + Enter 翻译";
            _hint.ForeColor = Color.FromArgb(160, 165, 180);
            _hint.Font = UiTheme.Font(8.5f);
            _hint.AutoSize = true;
            _hint.Location = new Point(388, 338);
            Controls.Add(_hint);

            CardPanel outputCard = new CardPanel();
            outputCard.Bounds = new Rectangle(24, 382, 472, 268);
            outputCard.Anchor = AnchorStyles.Top | AnchorStyles.Left | AnchorStyles.Right | AnchorStyles.Bottom;
            Controls.Add(outputCard);

            Label outputLabel = new Label();
            outputLabel.Text = "译文";
            outputLabel.Font = UiTheme.Font(9f, FontStyle.Bold);
            outputLabel.ForeColor = UiTheme.Muted;
            outputLabel.AutoSize = true;
            outputLabel.Location = new Point(14, 10);
            outputCard.Controls.Add(outputLabel);

            _copyButton = new RoundedButton();
            _copyButton.Text = "复制";
            _copyButton.Bounds = new Rectangle(392, 8, 66, 26);
            _copyButton.Anchor = AnchorStyles.Top | AnchorStyles.Right;
            _copyButton.FillColor = Color.White;
            _copyButton.FillColor2 = Color.White;
            _copyButton.HoverColor = UiTheme.Soft;
            _copyButton.TextColor = UiTheme.Muted;
            _copyButton.BorderColor = UiTheme.Line;
            _copyButton.Font = UiTheme.Font(8.5f);
            _copyButton.Click += delegate { CopyOutput(); };
            outputCard.Controls.Add(_copyButton);

            _output = new RichTextBox();
            _output.Bounds = new Rectangle(14, 38, 444, 216);
            _output.Anchor = AnchorStyles.Top | AnchorStyles.Left | AnchorStyles.Right | AnchorStyles.Bottom;
            UiTheme.StyleRichText(_output);
            outputCard.Controls.Add(_output);

            _outputHint = new Label();
            _outputHint.Text = "译文会显示在这里";
            _outputHint.ForeColor = Color.FromArgb(162, 167, 182);
            _outputHint.BackColor = UiTheme.Soft;
            _outputHint.Font = UiTheme.Font(10.5f);
            _outputHint.AutoSize = true;
            _outputHint.Location = new Point(19, 42);
            outputCard.Controls.Add(_outputHint);
            _outputHint.BringToFront();
            _output.TextChanged += delegate { _outputHint.Visible = _output.TextLength == 0; };

            _status = new Label();
            _status.Text = "就绪";
            _status.ForeColor = UiTheme.Muted;
            _status.Font = UiTheme.Font(8.5f);
            _status.AutoEllipsis = true;
            _status.Bounds = new Rectangle(24, 662, 350, 22);
            _status.Anchor = AnchorStyles.Bottom | AnchorStyles.Left;
            Controls.Add(_status);

            Label version = new Label();
            version.Text = "v1.0.0 · 本地运行";
            version.ForeColor = Color.FromArgb(170, 175, 190);
            version.Font = UiTheme.Font(8f);
            version.AutoSize = false;
            version.TextAlign = ContentAlignment.MiddleRight;
            version.Bounds = new Rectangle(368, 662, 128, 22);
            version.Anchor = AnchorStyles.Bottom | AnchorStyles.Right;
            Controls.Add(version);

            Shown += delegate
            {
                Native.SetCueBanner(_input.Handle, "输入或粘贴要翻译的文本…");
                RefreshSettings();
            };
            FormClosing += OnClosing;
        }

        public void RefreshSettings()
        {
            AppSettings settings = _owner.Store.Load();
            _loading = true;
            try
            {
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
            finally
            {
                _loading = false;
            }
            if (!settings.IsConfigured)
            {
                SetStatus("尚未配置 API Key，请点击右上角“设置”", UiTheme.Danger);
            }
            else
            {
                SetStatus("就绪 · " + settings.Model, UiTheme.Muted);
            }
        }

        public void ShowMain()
        {
            if (WindowState == FormWindowState.Minimized) WindowState = FormWindowState.Normal;
            Show();
            Activate();
            BringToFront();
            _input.Focus();
        }

        public void AllowClose()
        {
            _allowClose = true;
        }

        public void SetClipboardText(string text)
        {
            if (string.IsNullOrEmpty(text)) return;
            try
            {
                Clipboard.SetText(text);
            }
            catch (Exception ex)
            {
                Logger.Log("写入剪贴板失败", ex);
            }
        }

        private void PaintHeader(object sender, PaintEventArgs e)
        {
            Panel panel = (Panel)sender;
            using (LinearGradientBrush brush = new LinearGradientBrush(panel.ClientRectangle, UiTheme.Brand, UiTheme.Brand2, 25f))
            {
                e.Graphics.FillRectangle(brush, panel.ClientRectangle);
            }
            using (SolidBrush soft = new SolidBrush(Color.FromArgb(20, 255, 255, 255)))
            {
                e.Graphics.FillEllipse(soft, new Rectangle(360, -50, 220, 180));
                e.Graphics.FillEllipse(soft, new Rectangle(300, 40, 130, 90));
            }
        }

        private void LanguageChanged(object sender, EventArgs e)
        {
            if (_loading || _lang.SelectedItem == null) return;
            LanguageOption option = (LanguageOption)_lang.SelectedItem;
            AppSettings settings = _owner.Store.Load();
            if (settings.TargetLang == option.Code) return;
            settings.TargetLang = option.Code;
            try
            {
                _owner.Store.Save(settings);
                SetStatus("目标语言已切换为 " + option.Label, UiTheme.Muted);
            }
            catch (Exception ex)
            {
                SetStatus("保存失败：" + ex.Message, UiTheme.Danger);
            }
        }

        private void InputKeyDown(object sender, KeyEventArgs e)
        {
            if (e.Control && e.KeyCode == Keys.Enter)
            {
                e.SuppressKeyPress = true;
                StartTranslate();
            }
            else if (e.KeyCode == Keys.Escape)
            {
                MinimizeToTaskbar();
            }
        }

        private void StartTranslate()
        {
            string text = _input.Text.Trim();
            if (text.Length == 0)
            {
                SetStatus("请先输入要翻译的文本", UiTheme.Danger);
                _input.Focus();
                return;
            }
            AppSettings settings = _owner.Store.Load();
            if (!settings.IsConfigured)
            {
                SetStatus("尚未配置 API Key", UiTheme.Danger);
                _owner.ShowSettings();
                return;
            }
            if (_busy && _cts != null)
            {
                _cts.Cancel();
            }

            _cts = new CancellationTokenSource();
            CancellationToken token = _cts.Token;
            _output.Clear();
            _output.ForeColor = UiTheme.Ink;
            SetBusy(true);
            SetStatus("正在翻译…", UiTheme.Muted);

            ThreadPool.QueueUserWorkItem(delegate
            {
                try
                {
                    TranslationClient client = new TranslationClient();
                    client.Translate(text, settings, delegate(string delta)
                    {
                        SafeUi(delegate
                        {
                            if (IsDisposed) return;
                            _output.AppendText(delta);
                            _output.SelectionStart = _output.TextLength;
                            _output.ScrollToCaret();
                        });
                    }, token);
                    SafeUi(delegate
                    {
                        if (IsDisposed) return;
                        SetBusy(false);
                        SetStatus("翻译完成 · " + _output.TextLength + " 字", UiTheme.Ok);
                    });
                }
                catch (OperationCanceledException)
                {
                    SafeUi(delegate
                    {
                        if (IsDisposed) return;
                        SetBusy(false);
                        SetStatus("已停止", UiTheme.Muted);
                    });
                }
                catch (Exception ex)
                {
                    SafeUi(delegate
                    {
                        if (IsDisposed) return;
                        SetBusy(false);
                        _output.Text = ex.Message;
                        _output.ForeColor = UiTheme.Danger;
                        SetStatus("翻译失败", UiTheme.Danger);
                    });
                    Logger.Log("主窗口翻译失败", ex);
                }
            });
        }

        private void CopyOutput()
        {
            string text = _output.Text;
            if (string.IsNullOrEmpty(text)) return;
            try
            {
                Clipboard.SetText(text);
                SetStatus("译文已复制", UiTheme.Ok);
            }
            catch (Exception ex)
            {
                SetStatus("复制失败：" + ex.Message, UiTheme.Danger);
            }
        }

        private void SetBusy(bool busy)
        {
            _busy = busy;
            _translateButton.Enabled = !busy;
            _translateButton.Text = busy ? "翻译中…" : "翻译";
            _clearButton.Enabled = !busy;
            _copyButton.Enabled = !busy;
            if (!busy) _output.ForeColor = UiTheme.Ink;
        }

        private void SetStatus(string text, Color color)
        {
            _status.Text = text;
            _status.ForeColor = color;
        }

        private void SafeUi(Action action)
        {
            if (IsDisposed || !IsHandleCreated) return;
            try
            {
                BeginInvoke(action);
            }
            catch (Exception)
            {
            }
        }

        private void OnClosing(object sender, FormClosingEventArgs e)
        {
            if (!_allowClose && e.CloseReason == CloseReason.UserClosing)
            {
                e.Cancel = true;
                BeginInvoke(new Action(delegate { _owner.ExitApp(); }));
                return;
            }
            if (_cts != null)
            {
                _cts.Cancel();
            }
        }

        private void MinimizeToTaskbar()
        {
            WindowState = FormWindowState.Minimized;
            _owner.NotifyHiddenToTray();
        }

        protected override bool ProcessCmdKey(ref Message msg, Keys keyData)
        {
            if (keyData == Keys.Escape)
            {
                MinimizeToTaskbar();
                return true;
            }
            return base.ProcessCmdKey(ref msg, keyData);
        }
    }
}
