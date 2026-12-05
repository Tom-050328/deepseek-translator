using System;
using System.IO;
using System.IO.Compression;
using System.Reflection;

namespace DeepSeekTranslator
{
    /// <summary>内嵌浏览器扩展的解压与定位。</summary>
    public static class ExtensionPack
    {
        public const string ResourceName = "DeepSeekTranslator.Extensions.zip";

        public static string DefaultRoot
        {
            get
            {
                string localRoot = Path.Combine(
                    Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                    "DeepSeekTranslator");
                if (SettingsStore.CanWriteDirectory(localRoot))
                {
                    return Path.Combine(localRoot, "extension");
                }
                return Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "extension");
            }
        }

        public static string ExtractDefault()
        {
            return Extract(DefaultRoot);
        }

        /// <summary>把内嵌扩展解压到指定目录（会先清空该目录）。</summary>
        public static string Extract(string root)
        {
            if (string.IsNullOrEmpty(root)) throw new ArgumentException("扩展目录不能为空");
            Assembly assembly = Assembly.GetExecutingAssembly();
            Stream stream = assembly.GetManifestResourceStream(ResourceName);
            if (stream == null)
            {
                string fallback = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "extension");
                if (Directory.Exists(fallback)) return fallback;
                throw new InvalidOperationException("安装包中未找到浏览器扩展资源。");
            }

            string fullRoot = Path.GetFullPath(root);
            try
            {
                if (Directory.Exists(fullRoot)) Directory.Delete(fullRoot, true);
            }
            catch (Exception ex)
            {
                Logger.Log("清理旧扩展目录失败", ex);
            }
            Directory.CreateDirectory(fullRoot);

            using (stream)
            using (ZipArchive archive = new ZipArchive(stream, ZipArchiveMode.Read))
            {
                string prefix = fullRoot;
                if (!prefix.EndsWith(Path.DirectorySeparatorChar.ToString(), StringComparison.Ordinal))
                {
                    prefix += Path.DirectorySeparatorChar;
                }
                foreach (ZipArchiveEntry entry in archive.Entries)
                {
                    string destination = Path.GetFullPath(Path.Combine(
                        fullRoot, entry.FullName.Replace('/', Path.DirectorySeparatorChar)));
                    if (!destination.StartsWith(prefix, StringComparison.OrdinalIgnoreCase)) continue;
                    if (string.IsNullOrEmpty(entry.Name))
                    {
                        Directory.CreateDirectory(destination);
                        continue;
                    }
                    string dir = Path.GetDirectoryName(destination);
                    if (!string.IsNullOrEmpty(dir)) Directory.CreateDirectory(dir);
                    entry.ExtractToFile(destination, true);
                }
            }
            return fullRoot;
        }
    }
}
