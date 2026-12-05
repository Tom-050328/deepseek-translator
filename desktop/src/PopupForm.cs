using System;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Threading;
using System.Windows.Forms;

namespace DeepSeekTranslator
{
    public sealed class PopupForm : Form
    {
        private readonly TrayApp _owner;
        private readonly string _original;
        private readonly RichTextBox _result;
        private readonly Label _status;
        private readonly Label _originalLabel;
        private readonly Label _targetLabel;
        private readonly RoundedButton _copyButton;
        private readonly RoundedButton _retryButton;
        private readonly RoundedButton _mainButton;
        private CancellationTokenSource _cts;
        private bool _suppressClose;
        private bool _busy;

        public PopupForm(TrayApp owner, string original)
        {
            _owner = owner;
            _original = original ?? "";
            Text = "DeepSeek 翻译";
            FormBorderStyle = FormBorderStyle.None;
            StartPosition = FormStartPosition.Manual;
            ShowInTaskbar = false;
            TopMost = true;
            BackColor = UiTheme.Dark;
            ClientSize = new Size(430, 330);
            Font = UiTheme.Font(9f);
            AutoScaleMode = AutoScaleMode.Dpi;
            AutoScaleDimensions = new SizeF(96F, 96F);
            DoubleBuffered = true;
            try
            {
                Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
            }
            catch
            {
            }

            Panel header = new Panel();
            header.Bounds = new Rectangle(0, 0, 430, 48);
            header.BackColor = UiTheme.DarkSoft;
            header.MouseDown += HeaderMouseDown;
            Controls.Add(header);

            PictureBox logo = new PictureBox();
            logo.Bounds = new Rectangle(14, 11, 26, 26);
            logo.Image = UiTheme.Logo(26, false);
            logo.BackColor = Color.Transparent;
            logo.MouseDown += HeaderMouseDown;
            header.Controls.Add(logo);

            Label title = new Label();
            title.Text = "DeepSeek 翻译";
            title.ForeColor = UiTheme.DarkText;
            title.Font = UiTheme.Font(9.5f, FontStyle.Bold);
            title.AutoSize = true;
            title.Location = new Point(48, 14);
            title.MouseDown += HeaderMouseDown;
            header.Controls.Add(title);

            _targetLabel = new Label();
            _targetLabel.Text = "简体中文";
            _targetLabel.ForeColor = Color.FromArgb(160, 180, 255);
            _targetLabel.BackColor = Color.FromArgb(48, 53, 78);
            _targetLabel.Font = UiTheme.Font(8f);
            _targetLabel.TextAlign = ContentAlignment.MiddleCenter;
            _targetLabel.Bounds = new Rectangle(300, 14, 78, 21);
            header.Controls.Add(_targetLabel);

            RoundedButton closeButton = new RoundedButton();
            closeButton.Text = "×";
            closeButton.Bounds = new Rectangle(392, 10, 26, 26);
            closeButton.FillColor = UiTheme.DarkSoft;
            closeButton.FillColor2 = UiTheme.DarkSoft;
            closeButton.HoverColor = Color.FromArgb(55, 58, 74);
            closeButton.TextColor = UiTheme.DarkMuted;
            closeButton.BorderColor = UiTheme.DarkSoft;
            closeButton.Font = UiTheme.Font(13f);
            closeButton.Click += delegate { Close(); };
            header.Controls.Add(closeButton);

            _originalLabel = new Label();
            _originalLabel.Text = Truncate(_original, 220);
            _originalLabel.ForeColor = UiTheme.DarkMuted;
            _originalLabel.Font = UiTheme.Font(8.5f);
            _originalLabel.Bounds = new Rectangle(16, 56, 398, 34);
            _originalLabel.AutoEllipsis = true;
            _originalLabel.UseMnemonic = false;
            Controls.Add(_originalLabel);

            _result = new RichTextBox();
            _result.Bounds = new Rectangle(16, 94, 398, 158);
            _result.BorderStyle = BorderStyle.None;
            _result.BackColor = UiTheme.DarkSoft;
            _result.ForeColor = UiTheme.DarkText;
            _result.Font = UiTheme.Font(10.5f);
            _result.ReadOnly = true;
            _result.DetectUrls = false;
            _result.ScrollBars = RichTextBoxScrollBars.Vertical;
            Controls.Add(_result);

            _status = new Label();
            _status.Text = "正在翻译…";
            _status.ForeColor = UiTheme.DarkMuted;
            _status.Font = UiTheme.Font(8.5f);
            _status.AutoEllipsis = true;
            _status.Bounds = new Rectangle(16, 264, 190, 26);
            Controls.Add(_status);

            _retryButton = new RoundedButton();
            _retryButton.Text = "重试";
            _retryButton.Bounds = new Rectangle(216, 260, 58, 28);
            _retryButton.FillColor = UiTheme.DarkSoft;
            _retryButton.FillColor2 = UiTheme.DarkSoft;
            _retryButton.HoverColor = Color.FromArgb(55, 58, 74);
            _retryButton.TextColor = UiTheme.DarkMuted;
            _retryButton.BorderColor = Color.FromArgb(58, 61, 78);
            _retryButton.Font = UiTheme.Font(8.5f);
            _retryButton.Visible = false;
            _retryButton.Click += delegate { BeginTranslate(); };
            Controls.Add(_retryButton);

            _mainButton = new RoundedButton();
            _mainButton.Text = "主窗口";
            _mainButton.Bounds = new Rectangle(280, 260, 70, 28);
            _mainButton.FillColor = UiTheme.DarkSoft;
            _mainButton.FillColor2 = UiTheme.DarkSoft;
            _mainButton.HoverColor = Color.FromArgb(55, 58, 74);
            _mainButton.TextColor = UiTheme.DarkMuted;
            _mainButton.BorderColor = Color.FromArgb(58, 61, 78);
            _mainButton.Font = UiTheme.Font(8.5f);
            _mainButton.Click += delegate
            {
                _suppressClose = true;
                Close();
                _owner.ShowMain();
            };
            Controls.Add(_mainButton);

            _copyButton = new RoundedButton();
            _copyButton.Text = "复制";
            _copyButton.Bounds = new Rectangle(356, 260, 60, 28);
            _copyButton.FillColor = UiTheme.Brand;
            _copyButton.FillColor2 = UiTheme.Brand2;
            _copyButton.HoverColor = Color.FromArgb(105, 130, 255);
            _copyButton.TextColor = Color.White;
            _copyButton.Font = UiTheme.Font(8.5f);
            _copyButton.Enabled = false;
            _copyButton.Click += delegate
            {
                if (_result.TextLength == 0) return;
                try
                {
                    Clipboard.SetText(_result.Text);
                    _status.Text = "译文已复制";
                    _status.ForeColor = Color.FromArgb(110, 225, 170);
                }
                catch (Exception ex)
                {
                    _status.Text = "复制失败";
                    _status.ForeColor = Color.FromArgb(255, 120, 120);
                    Logger.Log("弹窗复制失败", ex);
                }
            };
            Controls.Add(_copyButton);

            Deactivate += delegate
            {
                if (_suppressClose || _busy) return;
                Close();
            };
            Shown += delegate
            {
                AppSettings settings = _owner.Store.Load();
                _targetLabel.Text = settings.TargetLabel;
                ApplyRoundedRegion();
                BeginTranslate();
            };
            Resize += delegate { ApplyRoundedRegion(); };
            Paint += PaintBorder;
        }

        private void HeaderMouseDown(object sender, MouseEventArgs e)
        {
            if (e.Button != MouseButtons.Left) return;
            Native.DragForm(this);
        }

        private void PaintBorder(object sender, PaintEventArgs e)
        {
            e.Graphics.SmoothingMode = SmoothingMode.AntiAlias;
            using (GraphicsPath path = UiTheme.RoundedRect(new Rectangle(0, 0, Width - 1, Height - 1), 14))
            using (Pen pen = new Pen(Color.FromArgb(55, 58, 74)))
            {
                e.Graphics.DrawPath(pen, path);
            }
        }

        private void ApplyRoundedRegion()
        {
            Region old = Region;
            Region = UiTheme.RoundedRegion(Size, 14);
            if (old != null) old.Dispose();
        }

        public void ShowNearCursor()
        {
            Rectangle area = Screen.FromPoint(Cursor.Position).WorkingArea;
            int x = Cursor.Position.X + 14;
            int y = Cursor.Position.Y + 18;
            if (x + Width > area.Right - 4) x = Cursor.Position.X - Width - 14;
            if (y + Height > area.Bottom - 4) y = Cursor.Position.Y - Height - 18;
            x = Math.Max(area.Left + 4, Math.Min(x, area.Right - Width - 4));
            y = Math.Max(area.Top + 4, Math.Min(y, area.Bottom - Height - 4));
            Location = new Point(x, y);
            Show();
            Activate();
        }

        private void BeginTranslate()
        {
            if (_cts != null) _cts.Cancel();
            _cts = new CancellationTokenSource();
            CancellationToken token = _cts.Token;
            _result.Clear();
            _result.ForeColor = UiTheme.DarkText;
            _status.Text = "正在翻译…";
            _status.ForeColor = UiTheme.DarkMuted;
            _retryButton.Visible = false;
            _copyButton.Enabled = false;
            _busy = true;

            string text = _original;
            ThreadPool.QueueUserWorkItem(delegate
            {
                try
                {
                    AppSettings settings = _owner.Store.Load();
                    if (!settings.IsConfigured)
                    {
                        throw new TranslationException("尚未配置 API Key，请打开主窗口 → 设置。");
                    }
                    TranslationClient client = new TranslationClient();
                    client.Translate(text, settings, delegate(string delta)
                    {
                        SafeUi(delegate
                        {
                            if (IsDisposed) return;
                            _result.AppendText(delta);
                            _result.SelectionStart = _result.TextLength;
                            _result.ScrollToCaret();
                        });
                    }, token);
                    SafeUi(delegate
                    {
                        if (IsDisposed) return;
                        _busy = false;
                        _status.Text = "翻译完成 · " + _result.TextLength + " 字";
                        _status.ForeColor = Color.FromArgb(110, 225, 170);
                        _copyButton.Enabled = true;
                    });
                }
                catch (OperationCanceledException)
                {
                    SafeUi(delegate { if (!IsDisposed) _busy = false; });
                }
                catch (Exception ex)
                {
                    SafeUi(delegate
                    {
                        if (IsDisposed) return;
                        _busy = false;
                        _result.Text = ex.Message;
                        _result.ForeColor = Color.FromArgb(255, 130, 130);
                        _status.Text = "翻译失败";
                        _status.ForeColor = Color.FromArgb(255, 130, 130);
                        _retryButton.Visible = true;
                    });
                    Logger.Log("弹窗翻译失败", ex);
                }
            });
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

        protected override bool ProcessCmdKey(ref Message msg, Keys keyData)
        {
            if (keyData == Keys.Escape)
            {
                Close();
                return true;
            }
            return base.ProcessCmdKey(ref msg, keyData);
        }

        protected override void OnFormClosing(FormClosingEventArgs e)
        {
            if (_cts != null) _cts.Cancel();
            base.OnFormClosing(e);
        }

        private static string Truncate(string value, int max)
        {
            if (string.IsNullOrEmpty(value) || value.Length <= max) return value;
            return value.Substring(0, Math.Max(0, max - 1)) + "…";
        }
    }
}
