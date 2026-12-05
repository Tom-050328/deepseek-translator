using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Text;
using System.Web.Script.Serialization;

namespace DeepSeekTranslator
{
    public sealed class LanguageOption
    {
        public string Code;
        public string Label;
        public string Prompt;

        public LanguageOption(string code, string label, string prompt)
        {
            Code = code;
            Label = label;
            Prompt = prompt;
        }
    }

    public sealed class AppSettings
    {
        public string BaseUrl { get; set; }
        public string ApiKey { get; set; }
        public string Model { get; set; }
        public string TargetLang { get; set; }
        public double Temperature { get; set; }
        public int MaxTokens { get; set; }
        public string Glossary { get; set; }
        public string SystemPrompt { get; set; }
        public bool AutoStart { get; set; }
        public string HotkeySelection { get; set; }
        public string HotkeyClipboard { get; set; }
        public string HotkeyMain { get; set; }

        public AppSettings()
        {
            BaseUrl = "https://api.deepseek.com";
            ApiKey = "";
            Model = "deepseek-chat";
            TargetLang = "zh-CN";
            Temperature = 0.2;
            MaxTokens = 4096;
            Glossary = "";
            SystemPrompt = "";
            AutoStart = false;
            HotkeySelection = "Ctrl+Alt+T";
            HotkeyClipboard = "Ctrl+Alt+C";
            HotkeyMain = "Ctrl+Alt+D";
        }

        public AppSettings Clone()
        {
            return (AppSettings)MemberwiseClone();
        }

        public bool IsConfigured
        {
            get
            {
                if (string.IsNullOrEmpty(BaseUrl) || string.IsNullOrEmpty(Model)) return false;
                if (!string.IsNullOrEmpty(ApiKey)) return true;
                if (IsLocalEndpoint(BaseUrl)) return true;
                string lower = BaseUrl.ToLowerInvariant();
                bool knownKeyHost = lower.Contains("api.deepseek.com") ||
                                    lower.Contains("siliconflow.cn") ||
                                    lower.Contains("dashscope.aliyuncs.com");
                return !knownKeyHost;
            }
        }

        public static bool IsLocalEndpoint(string url)
        {
            if (string.IsNullOrEmpty(url)) return false;
            string value = url.ToLowerInvariant();
            return value.Contains("localhost") || value.Contains("127.0.0.1") || value.Contains("[::1]");
        }

        public string TargetLabel
        {
            get
            {
                LanguageOption option = FindLanguage(TargetLang);
                return option == null ? TargetLang : option.Label;
            }
        }

        public string TargetPrompt
        {
            get
            {
                LanguageOption option = FindLanguage(TargetLang);
                return option == null ? "Simplified Chinese" : option.Prompt;
            }
        }

        public static LanguageOption FindLanguage(string code)
        {
            if (string.IsNullOrEmpty(code)) return null;
            for (int i = 0; i < Languages.Length; i++)
            {
                if (string.Equals(Languages[i].Code, code, StringComparison.OrdinalIgnoreCase)) return Languages[i];
            }
            return null;
        }

        public static readonly LanguageOption[] Languages = new LanguageOption[]
        {
            new LanguageOption("zh-CN", "简体中文", "Simplified Chinese"),
            new LanguageOption("zh-TW", "繁體中文", "Traditional Chinese"),
            new LanguageOption("en", "英语", "English"),
            new LanguageOption("ja", "日语", "Japanese"),
            new LanguageOption("ko", "韩语", "Korean"),
            new LanguageOption("fr", "法语", "French"),
            new LanguageOption("de", "德语", "German"),
            new LanguageOption("es", "西班牙语", "Spanish"),
            new LanguageOption("ru", "俄语", "Russian"),
            new LanguageOption("pt", "葡萄牙语", "Portuguese"),
            new LanguageOption("it", "意大利语", "Italian"),
            new LanguageOption("ar", "阿拉伯语", "Arabic"),
            new LanguageOption("th", "泰语", "Thai"),
            new LanguageOption("vi", "越南语", "Vietnamese"),
            new LanguageOption("tr", "土耳其语", "Turkish"),
            new LanguageOption("nl", "荷兰语", "Dutch"),
            new LanguageOption("pl", "波兰语", "Polish"),
            new LanguageOption("uk", "乌克兰语", "Ukrainian"),
            new LanguageOption("id", "印尼语", "Indonesian"),
            new LanguageOption("ms", "马来语", "Malay"),
            new LanguageOption("hi", "印地语", "Hindi"),
            new LanguageOption("fa", "波斯语", "Persian"),
            new LanguageOption("he", "希伯来语", "Hebrew"),
            new LanguageOption("sv", "瑞典语", "Swedish"),
            new LanguageOption("da", "丹麦语", "Danish"),
            new LanguageOption("fi", "芬兰语", "Finnish"),
            new LanguageOption("no", "挪威语", "Norwegian"),
            new LanguageOption("cs", "捷克语", "Czech"),
            new LanguageOption("ro", "罗马尼亚语", "Romanian"),
            new LanguageOption("el", "希腊语", "Greek"),
            new LanguageOption("hu", "匈牙利语", "Hungarian"),
            new LanguageOption("bg", "保加利亚语", "Bulgarian"),
            new LanguageOption("sk", "斯洛伐克语", "Slovak"),
            new LanguageOption("hr", "克罗地亚语", "Croatian"),
            new LanguageOption("sr", "塞尔维亚语", "Serbian"),
            new LanguageOption("ca", "加泰罗尼亚语", "Catalan"),
            new LanguageOption("fil", "菲律宾语", "Filipino"),
            new LanguageOption("bn", "孟加拉语", "Bengali"),
            new LanguageOption("ta", "泰米尔语", "Tamil"),
            new LanguageOption("ur", "乌尔都语", "Urdu")
        };
    }

    public sealed class SettingsStore
    {
        public string FilePath { get; private set; }

        public SettingsStore()
        {
            string overridePath = Environment.GetEnvironmentVariable("DST_CONFIG");
            if (!string.IsNullOrEmpty(overridePath))
            {
                FilePath = overridePath;
                return;
            }

            string exeDir = AppDomain.CurrentDomain.BaseDirectory;
            string portable = Path.Combine(exeDir, "settings.ini");
            string appDataDir = Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData),
                "DeepSeekTranslator");
            string appDataFile = Path.Combine(appDataDir, "settings.ini");
            string localDir = Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                "DeepSeekTranslator");

            // 便携模式优先：配置放在 EXE 同目录，避免 %APPDATA% 权限问题。
            if (File.Exists(portable) && CanWriteDirectory(exeDir))
            {
                FilePath = portable;
                return;
            }
            // 旧版本配置迁移：如果存在 AppData 配置且 EXE 目录可写，复制过来。
            if (File.Exists(appDataFile) && CanWriteDirectory(exeDir))
            {
                try
                {
                    File.Copy(appDataFile, portable, false);
                    FilePath = portable;
                    return;
                }
                catch
                {
                    // 读取被拒绝时忽略，继续选择可用目录
                }
            }
            if (CanWriteDirectory(exeDir))
            {
                FilePath = portable;
                return;
            }
            if (CanWriteDirectory(appDataDir))
            {
                FilePath = appDataFile;
                return;
            }
            if (CanWriteDirectory(localDir))
            {
                FilePath = Path.Combine(localDir, "settings.ini");
                return;
            }
            FilePath = Path.Combine(Path.GetTempPath(), "DeepSeekTranslator", "settings.ini");
        }

        /// <summary>通过实际创建临时文件判断目录是否可写（不依赖 ACL 猜测）。</summary>
        public static bool CanWriteDirectory(string directory)
        {
            if (string.IsNullOrEmpty(directory)) return false;
            string probe = Path.Combine(directory, ".dst_write_" + Guid.NewGuid().ToString("N") + ".tmp");
            try
            {
                Directory.CreateDirectory(directory);
                using (FileStream stream = File.Create(probe))
                {
                    stream.WriteByte(0);
                }
                File.Delete(probe);
                return true;
            }
            catch
            {
                try
                {
                    if (File.Exists(probe)) File.Delete(probe);
                }
                catch
                {
                }
                return false;
            }
        }

        public static string LogDirectory
        {
            get
            {
                string exeLogs = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "logs");
                if (CanWriteDirectory(exeLogs)) return exeLogs;
                string appData = Path.Combine(
                    Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData),
                    "DeepSeekTranslator");
                if (CanWriteDirectory(appData)) return appData;
                string local = Path.Combine(
                    Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                    "DeepSeekTranslator");
                if (CanWriteDirectory(local)) return local;
                return Path.Combine(Path.GetTempPath(), "DeepSeekTranslator");
            }
        }

        public AppSettings Load()
        {
            AppSettings settings = new AppSettings();
            try
            {
                if (!File.Exists(FilePath)) return settings;
                string[] lines = File.ReadAllLines(FilePath, Encoding.UTF8);
                for (int i = 0; i < lines.Length; i++)
                {
                    string line = lines[i];
                    if (string.IsNullOrEmpty(line) || line.TrimStart().StartsWith("#")) continue;
                    int index = line.IndexOf('=');
                    if (index <= 0) continue;
                    string key = line.Substring(0, index).Trim();
                    string value = Decode(line.Substring(index + 1));
                    switch (key)
                    {
                        case "BaseUrl": if (value.Length > 0) settings.BaseUrl = value; break;
                        case "ApiKey": settings.ApiKey = value; break;
                        case "Model": if (value.Length > 0) settings.Model = value; break;
                        case "TargetLang": if (value.Length > 0) settings.TargetLang = value; break;
                        case "Temperature": settings.Temperature = ParseDouble(value, settings.Temperature); break;
                        case "MaxTokens": settings.MaxTokens = ParseInt(value, settings.MaxTokens); break;
                        case "Glossary": settings.Glossary = value; break;
                        case "SystemPrompt": settings.SystemPrompt = value; break;
                        case "AutoStart": settings.AutoStart = string.Equals(value, "true", StringComparison.OrdinalIgnoreCase); break;
                        case "HotkeySelection": if (value.Length > 0) settings.HotkeySelection = value; break;
                        case "HotkeyClipboard": if (value.Length > 0) settings.HotkeyClipboard = value; break;
                        case "HotkeyMain": if (value.Length > 0) settings.HotkeyMain = value; break;
                    }
                }
            }
            catch (Exception ex)
            {
                Logger.Log("读取设置失败", ex);
            }
            return settings;
        }

        public void Save(AppSettings settings)
        {
            try
            {
                string dir = Path.GetDirectoryName(FilePath);
                if (!string.IsNullOrEmpty(dir)) Directory.CreateDirectory(dir);
                StringBuilder sb = new StringBuilder();
                sb.AppendLine("# 深译 DeepSeek 桌面翻译配置");
                sb.AppendLine("BaseUrl=" + Encode(settings.BaseUrl));
                sb.AppendLine("ApiKey=" + Encode(settings.ApiKey));
                sb.AppendLine("Model=" + Encode(settings.Model));
                sb.AppendLine("TargetLang=" + Encode(settings.TargetLang));
                sb.AppendLine("Temperature=" + settings.Temperature.ToString("0.##", CultureInfo.InvariantCulture));
                sb.AppendLine("MaxTokens=" + settings.MaxTokens.ToString(CultureInfo.InvariantCulture));
                sb.AppendLine("Glossary=" + Encode(settings.Glossary));
                sb.AppendLine("SystemPrompt=" + Encode(settings.SystemPrompt));
                sb.AppendLine("AutoStart=" + (settings.AutoStart ? "true" : "false"));
                sb.AppendLine("HotkeySelection=" + Encode(settings.HotkeySelection));
                sb.AppendLine("HotkeyClipboard=" + Encode(settings.HotkeyClipboard));
                sb.AppendLine("HotkeyMain=" + Encode(settings.HotkeyMain));
                File.WriteAllText(FilePath, sb.ToString(), new UTF8Encoding(false));
            }
            catch (Exception ex)
            {
                Logger.Log("保存设置失败", ex);
                throw;
            }
        }

        public string ToExtensionJson(AppSettings settings)
        {
            Dictionary<string, object> values = new Dictionary<string, object>();
            bool official = settings.BaseUrl != null && settings.BaseUrl.IndexOf("api.deepseek.com", StringComparison.OrdinalIgnoreCase) >= 0;
            values["provider"] = official ? "deepseek" : "custom";
            values["baseUrl"] = settings.BaseUrl;
            values["apiKey"] = settings.ApiKey;
            values["model"] = settings.Model;
            values["targetLang"] = settings.TargetLang;
            values["sourceLang"] = "auto";
            values["temperature"] = settings.Temperature;
            values["maxTokens"] = settings.MaxTokens;
            values["timeoutMs"] = 90000;
            values["displayMode"] = "below";
            values["translationStyle"] = "accent";
            values["concurrency"] = 2;
            values["batchCharLimit"] = 2800;
            values["batchMaxItems"] = 12;
            values["glossary"] = settings.Glossary;
            values["systemPrompt"] = settings.SystemPrompt;
            values["selectionToolbar"] = true;
            values["inputTranslation"] = true;
            values["autoTranslateSites"] = "";
            values["excludeSites"] = "";

            Dictionary<string, object> root = new Dictionary<string, object>();
            root["app"] = "deepseek-translator";
            root["version"] = "1.0.0";
            root["exportedAt"] = DateTime.UtcNow.ToString("o", CultureInfo.InvariantCulture);
            root["settings"] = values;
            return new JavaScriptSerializer().Serialize(root);
        }

        public void SaveExtensionJson(AppSettings settings, string path)
        {
            File.WriteAllText(path, ToExtensionJson(settings), new UTF8Encoding(false));
        }

        public static AppSettings FromExtensionJson(string json, AppSettings fallback)
        {
            AppSettings result = fallback == null ? new AppSettings() : fallback.Clone();
            JavaScriptSerializer serializer = new JavaScriptSerializer();
            object parsed = serializer.DeserializeObject(json);
            Dictionary<string, object> root = parsed as Dictionary<string, object>;
            if (root == null) throw new InvalidDataException("文件中没有有效的设置对象");
            Dictionary<string, object> values = root;
            object nested;
            if (root.TryGetValue("settings", out nested) && nested is Dictionary<string, object>)
            {
                values = (Dictionary<string, object>)nested;
            }

            result.BaseUrl = GetString(values, "baseUrl", result.BaseUrl);
            string key = GetString(values, "apiKey", result.ApiKey);
            result.ApiKey = string.IsNullOrEmpty(key) ? result.ApiKey : key;
            result.Model = GetString(values, "model", result.Model);
            string lang = GetString(values, "targetLang", result.TargetLang);
            if (AppSettings.FindLanguage(lang) != null) result.TargetLang = lang;
            result.Temperature = Clamp(GetDouble(values, "temperature", result.Temperature), 0, 2);
            result.MaxTokens = Clamp(GetInt(values, "maxTokens", result.MaxTokens), 256, 8192);
            result.Glossary = GetString(values, "glossary", result.Glossary);
            result.SystemPrompt = GetString(values, "systemPrompt", result.SystemPrompt);
            return result;
        }

        private static string GetString(Dictionary<string, object> values, string key, string fallback)
        {
            object value;
            if (!values.TryGetValue(key, out value) || value == null) return fallback;
            string text = value as string;
            return text == null ? fallback : text;
        }

        private static int GetInt(Dictionary<string, object> values, string key, int fallback)
        {
            object value;
            if (!values.TryGetValue(key, out value) || value == null) return fallback;
            try
            {
                return Convert.ToInt32(value, CultureInfo.InvariantCulture);
            }
            catch
            {
                return fallback;
            }
        }

        private static double GetDouble(Dictionary<string, object> values, string key, double fallback)
        {
            object value;
            if (!values.TryGetValue(key, out value) || value == null) return fallback;
            try
            {
                return Convert.ToDouble(value, CultureInfo.InvariantCulture);
            }
            catch
            {
                return fallback;
            }
        }

        private static int Clamp(int value, int min, int max)
        {
            return Math.Min(max, Math.Max(min, value));
        }

        private static double Clamp(double value, double min, double max)
        {
            return Math.Min(max, Math.Max(min, value));
        }

        private static int ParseInt(string value, int fallback)
        {
            int parsed;
            return int.TryParse(value, NumberStyles.Integer, CultureInfo.InvariantCulture, out parsed) ? parsed : fallback;
        }

        private static double ParseDouble(string value, double fallback)
        {
            double parsed;
            return double.TryParse(value, NumberStyles.Float, CultureInfo.InvariantCulture, out parsed) ? parsed : fallback;
        }

        private static string Encode(string value)
        {
            if (value == null) return "";
            return value.Replace("\\", "\\\\").Replace("\r", "").Replace("\n", "\\n");
        }

        private static string Decode(string value)
        {
            if (value == null) return "";
            StringBuilder sb = new StringBuilder(value.Length);
            for (int i = 0; i < value.Length; i++)
            {
                char c = value[i];
                if (c == '\\' && i + 1 < value.Length)
                {
                    char next = value[i + 1];
                    if (next == 'n') { sb.Append('\n'); i++; continue; }
                    if (next == '\\') { sb.Append('\\'); i++; continue; }
                }
                sb.Append(c);
            }
            return sb.ToString();
        }
    }

    public static class Logger
    {
        public static void Log(string message, Exception error)
        {
            try
            {
                string dir = SettingsStore.LogDirectory;
                Directory.CreateDirectory(dir);
                string path = Path.Combine(dir, "app.log");
                FileInfo info = new FileInfo(path);
                if (info.Exists && info.Length > 1024 * 1024)
                {
                    File.Delete(path);
                }
                string line = DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss", CultureInfo.InvariantCulture) + "  " + message;
                if (error != null) line += Environment.NewLine + error.ToString();
                File.AppendAllText(path, line + Environment.NewLine + Environment.NewLine, new UTF8Encoding(false));
            }
            catch
            {
                // 日志失败不影响主流程
            }
        }
    }
}
