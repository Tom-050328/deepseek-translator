using System;
using System.Drawing;
using System.IO;
using System.Reflection;
using System.Windows.Forms;

namespace DeepSeekTranslator
{
    internal static class AppIcon
    {
        public static Icon Load(int size)
        {
            try
            {
                Assembly assembly = Assembly.GetExecutingAssembly();
                using (Stream stream = assembly.GetManifestResourceStream("DeepSeekTranslator.AppIcon.ico"))
                {
                    if (stream != null) return new Icon(stream, new Size(size, size));
                }
            }
            catch
            {
            }
            try
            {
                Icon icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
                if (icon != null) return icon;
            }
            catch
            {
            }
            return SystemIcons.Application;
        }
    }
}
