using System;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Text;
using System.Windows.Forms;

namespace DeepSeekTranslator
{
    internal static class UiTheme
    {
        public static readonly Color Brand = Color.FromArgb(77, 107, 254);
        public static readonly Color Brand2 = Color.FromArgb(122, 92, 255);
        public static readonly Color Ink = Color.FromArgb(27, 28, 34);
        public static readonly Color Muted = Color.FromArgb(107, 114, 128);
        public static readonly Color Background = Color.FromArgb(244, 245, 250);
        public static readonly Color Card = Color.White;
        public static readonly Color Line = Color.FromArgb(230, 232, 240);
        public static readonly Color Soft = Color.FromArgb(247, 248, 252);
        public static readonly Color Danger = Color.FromArgb(217, 48, 54);
        public static readonly Color Ok = Color.FromArgb(24, 160, 88);
        public static readonly Color Dark = Color.FromArgb(28, 29, 37);
        public static readonly Color DarkSoft = Color.FromArgb(37, 39, 50);
        public static readonly Color DarkText = Color.FromArgb(238, 240, 247);
        public static readonly Color DarkMuted = Color.FromArgb(154, 160, 180);

        private static string _fontFamily = "Microsoft YaHei UI";

        public static Font Font(float size)
        {
            return new Font(_fontFamily, size, FontStyle.Regular, GraphicsUnit.Point);
        }

        public static Font Font(float size, FontStyle style)
        {
            return new Font(_fontFamily, size, style, GraphicsUnit.Point);
        }

        public static GraphicsPath RoundedRect(Rectangle bounds, int radius)
        {
            int diameter = Math.Max(1, radius * 2);
            GraphicsPath path = new GraphicsPath();
            if (radius <= 0)
            {
                path.AddRectangle(bounds);
                return path;
            }
            Rectangle arc = new Rectangle(bounds.Location, new Size(diameter, diameter));
            path.AddArc(arc, 180, 90);
            arc.X = bounds.Right - diameter;
            path.AddArc(arc, 270, 90);
            arc.Y = bounds.Bottom - diameter;
            path.AddArc(arc, 0, 90);
            arc.X = bounds.Left;
            path.AddArc(arc, 90, 90);
            path.CloseFigure();
            return path;
        }

        public static Region RoundedRegion(Size size, int radius)
        {
            if (size.Width <= 0 || size.Height <= 0) return new Region();
            using (GraphicsPath path = RoundedRect(new Rectangle(0, 0, size.Width - 1, size.Height - 1), radius))
            {
                return new Region(path);
            }
        }

        /// <summary>绘制品牌图标：渐变底 + 白色“译”；whiteTile 用于深色标题栏。</summary>
        public static Bitmap Logo(int size, bool whiteTile)
        {
            Bitmap bitmap = new Bitmap(size, size);
            using (Graphics g = Graphics.FromImage(bitmap))
            {
                g.SmoothingMode = SmoothingMode.AntiAlias;
                g.TextRenderingHint = TextRenderingHint.AntiAliasGridFit;
                Rectangle bounds = new Rectangle(0, 0, size - 1, size - 1);
                using (GraphicsPath path = RoundedRect(bounds, Math.Max(6, (int)(size * 0.24))))
                {
                    if (whiteTile)
                    {
                        using (SolidBrush brush = new SolidBrush(Color.White))
                        {
                            g.FillPath(brush, path);
                        }
                    }
                    else
                    {
                        using (LinearGradientBrush brush = new LinearGradientBrush(bounds, Brand, Brand2, 45f))
                        {
                            g.FillPath(brush, path);
                        }
                    }
                }
                Color textColor = whiteTile ? Brand : Color.White;
                float fontSize = size * 0.52f;
                using (Font font = new Font(_fontFamily, fontSize, FontStyle.Bold, GraphicsUnit.Pixel))
                using (SolidBrush brush = new SolidBrush(textColor))
                using (StringFormat format = new StringFormat())
                {
                    format.Alignment = StringAlignment.Center;
                    format.LineAlignment = StringAlignment.Center;
                    RectangleF textRect = new RectangleF(0, -size * 0.02f, size, size);
                    g.DrawString("译", font, brush, textRect, format);
                }
            }
            return bitmap;
        }

        public static void StyleInput(TextBox box)
        {
            box.BorderStyle = BorderStyle.FixedSingle;
            box.BackColor = Soft;
            box.ForeColor = Ink;
            box.Font = Font(10f);
        }

        public static void StyleCombo(ComboBox combo)
        {
            combo.FlatStyle = FlatStyle.Flat;
            combo.DropDownStyle = ComboBoxStyle.DropDownList;
            combo.BackColor = Color.White;
            combo.ForeColor = Ink;
            combo.Font = Font(9.5f);
        }

        public static void StyleRichText(RichTextBox box)
        {
            box.BorderStyle = BorderStyle.None;
            box.BackColor = Soft;
            box.ForeColor = Ink;
            box.Font = Font(10.5f);
            box.ReadOnly = true;
            box.DetectUrls = false;
            box.ScrollBars = RichTextBoxScrollBars.Vertical;
        }

        public static void CenterOnScreen(Form form)
        {
            Rectangle area = Screen.PrimaryScreen.WorkingArea;
            form.Location = new Point(
                area.Left + (area.Width - form.Width) / 2,
                area.Top + (area.Height - form.Height) / 2);
        }
    }

    /// <summary>圆角卡片容器。</summary>
    internal sealed class CardPanel : Panel
    {
        public int Radius = 12;
        public Color BorderColor = UiTheme.Line;
        public Color FillColor = Color.White;

        public CardPanel()
        {
            SetStyle(ControlStyles.UserPaint | ControlStyles.AllPaintingInWmPaint |
                     ControlStyles.OptimizedDoubleBuffer | ControlStyles.ResizeRedraw, true);
            BackColor = FillColor;
        }

        protected override void OnResize(EventArgs eventargs)
        {
            base.OnResize(eventargs);
            if (Width > 0 && Height > 0)
            {
                Region old = Region;
                Region = UiTheme.RoundedRegion(Size, Radius);
                if (old != null) old.Dispose();
            }
        }

        protected override void OnPaint(PaintEventArgs e)
        {
            e.Graphics.SmoothingMode = SmoothingMode.AntiAlias;
            Rectangle bounds = new Rectangle(0, 0, Width - 1, Height - 1);
            using (GraphicsPath path = UiTheme.RoundedRect(bounds, Radius))
            {
                using (SolidBrush brush = new SolidBrush(FillColor))
                {
                    e.Graphics.FillPath(brush, path);
                }
                using (Pen pen = new Pen(BorderColor))
                {
                    e.Graphics.DrawPath(pen, path);
                }
            }
            base.OnPaint(e);
        }
    }

    /// <summary>圆角按钮，支持渐变、悬停、禁用状态。</summary>
    internal sealed class RoundedButton : Button
    {
        public Color FillColor = UiTheme.Brand;
        public Color FillColor2 = UiTheme.Brand2;
        public Color HoverColor = Color.FromArgb(92, 120, 255);
        public Color TextColor = Color.White;
        public Color BorderColor = Color.Transparent;
        public int Radius = 9;
        private bool _hover;
        private bool _pressed;

        public RoundedButton()
        {
            SetStyle(ControlStyles.UserPaint | ControlStyles.AllPaintingInWmPaint |
                     ControlStyles.OptimizedDoubleBuffer | ControlStyles.ResizeRedraw, true);
            FlatStyle = FlatStyle.Flat;
            FlatAppearance.BorderSize = 0;
            BackColor = Color.Transparent;
            Font = UiTheme.Font(9.5f, FontStyle.Bold);
            Cursor = Cursors.Hand;
            Height = 36;
        }

        protected override void OnMouseEnter(EventArgs e)
        {
            _hover = true;
            Invalidate();
            base.OnMouseEnter(e);
        }

        protected override void OnMouseLeave(EventArgs e)
        {
            _hover = false;
            _pressed = false;
            Invalidate();
            base.OnMouseLeave(e);
        }

        protected override void OnMouseDown(MouseEventArgs e)
        {
            _pressed = true;
            Invalidate();
            base.OnMouseDown(e);
        }

        protected override void OnMouseUp(MouseEventArgs e)
        {
            _pressed = false;
            Invalidate();
            base.OnMouseUp(e);
        }

        protected override void OnEnabledChanged(EventArgs e)
        {
            Invalidate();
            base.OnEnabledChanged(e);
        }

        protected override void OnPaint(PaintEventArgs e)
        {
            e.Graphics.SmoothingMode = SmoothingMode.AntiAlias;
            Rectangle bounds = new Rectangle(0, 0, Width - 1, Height - 1);
            Color start = FillColor;
            Color end = FillColor2;
            Color textColor = TextColor;
            if (!Enabled)
            {
                start = Color.FromArgb(226, 229, 238);
                end = start;
                textColor = Color.FromArgb(150, 155, 168);
            }
            else if (_pressed)
            {
                start = ControlPaint.Dark(start, 0.05f);
                end = ControlPaint.Dark(end, 0.05f);
            }
            else if (_hover)
            {
                start = HoverColor;
                end = HoverColor;
            }

            using (GraphicsPath path = UiTheme.RoundedRect(bounds, Radius))
            {
                if (start == end)
                {
                    using (SolidBrush brush = new SolidBrush(start)) e.Graphics.FillPath(brush, path);
                }
                else
                {
                    using (LinearGradientBrush brush = new LinearGradientBrush(bounds, start, end, 45f))
                    {
                        e.Graphics.FillPath(brush, path);
                    }
                }
                if (BorderColor.A > 0)
                {
                    using (Pen pen = new Pen(BorderColor))
                    {
                        e.Graphics.DrawPath(pen, path);
                    }
                }
            }

            TextFormatFlags flags = TextFormatFlags.HorizontalCenter | TextFormatFlags.VerticalCenter |
                                    TextFormatFlags.EndEllipsis | TextFormatFlags.NoPadding;
            TextRenderer.DrawText(e.Graphics, Text, Font, bounds, textColor, flags);
        }
    }
}
