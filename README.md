# 深译 · DeepSeek 沉浸式翻译

一个受「沉浸式翻译」启发、用 **DeepSeek** 驱动的翻译工具，提供两种形态：

| 形态 | 适合场景 | 资源占用 |
| --- | --- | --- |
| **Windows EXE 桌面版** | 任意软件里选中文字、剪贴板翻译；托盘常驻 | EXE 约 **0.5 MB**，常驻内存约 **25–40 MB** |
| **Chrome / Edge 扩展** | 网页整页双语对照、划词、输入框 | 仅浏览器内运行，无额外进程 |

两者使用同一套 DeepSeek 配置，可通过设置页的「导出 / 导入」互相同步。

## 下载

- **最新版发布页**：[GitHub Releases](https://github.com/Tom-050328/deepseek-translator/releases/latest)
- **Windows 免安装包**：[DeepSeekTranslator-win64.zip](https://github.com/Tom-050328/deepseek-translator/releases/latest/download/DeepSeekTranslator-win64.zip)（含 EXE、浏览器扩展和使用说明）
- **单独 EXE**：[DeepSeekTranslator.exe](https://github.com/Tom-050328/deepseek-translator/releases/latest/download/DeepSeekTranslator.exe)

Windows EXE 未签名，SmartScreen 提示时选择「更多信息 → 仍要运行」。浏览器扩展的安装方式见下方「浏览器扩展」。

桌面版主界面：

![桌面版主界面](docs/desktop-main.png)

桌面版设置：

![桌面版设置](docs/desktop-settings.png)

桌面浮窗（`Ctrl + Alt + C` 翻译剪贴板，或 `Ctrl + Alt + T` 翻译选中文字）：

![桌面版浮窗](docs/desktop-popup.png)

> 本项目是独立实现，**没有使用沉浸式翻译的代码**。新版沉浸式翻译并非开源，本项目与其官方无关；DeepSeek 是深度求索的商标，本项目为非官方作品。

## 功能

### 桌面 EXE

- **选中即译**：在任意软件里选中文字，按 `Ctrl + Alt + T`，浮窗流式显示译文。
- **剪贴板翻译**：`Ctrl + Alt + C` 翻译剪贴板内容。
- **托盘常驻**：点标题栏 X 退出；点最小化保留在任务栏；`Ctrl + Alt + D` 随时打开主窗口。
- **主窗口翻译**：粘贴长文本，`Ctrl + Enter` 翻译，可复制结果。
- **小体积**：.NET Framework WinForms，单文件约 0.5 MB，不包含 Electron/Chromium。
- **可携带**：默认把 `settings.ini` 放在 EXE 同目录（绿色便携）；目录不可写时自动回退到 `%APPDATA%` / `%LOCALAPPDATA%`。<br>日志写在配置目录旁的 `logs\app.log`。
- **浏览器扩展入口**：托盘菜单「安装浏览器扩展」会把内嵌的扩展解压出来并引导加载。

### 浏览器扩展

- **整页双语对照**：原文与译文逐段对照，支持「译文在下 / 译文在上 / 仅译文」三种模式。
- **保留行内格式**：链接、加粗、行内代码、斜体等通过占位标记传给模型并在译文中重建，不会把模型输出当 HTML 执行。
- **划词翻译**：选中文字后出现悬浮「译」按钮，流式输出，支持复制、重译。
- **输入框翻译**：在输入框中连按三次空格，或按 `Alt + S`；译文可一键替换回输入框（兼容 React/Vue 的受控输入框）。
- **弹窗文本翻译**：工具栏弹窗内输入文本，`Ctrl + Enter` 流式翻译。
- **DeepSeek 与 OpenAI 兼容接口**：内置 DeepSeek 官方、硅基流动、阿里云百炼、本地 Ollama 预设，也可填任何兼容 `/chat/completions` 的地址。
- **术语表**：`API => 接口` 这样逐行配置，保证专有名词一致。
- **自定义提示词**：可指定语气、领域或翻译风格。
- **批量与容错**：按字符/段落数自动分批、并发请求、429/5xx 退避重试、输出截断自动拆分、漏段自动补译。
- **本地缓存**：原文相同直接复用译文，节省 token；LRU + 容量上限，可一键清空。
- **站点规则**：指定哪些网站自动翻译、哪些网站不自动翻译。
- **用量统计**：记录请求次数与 token 用量（仅本机）。
- **导入 / 导出设置**：方便备份与换机，导出的 JSON 默认不包含 API Key。
- **不打扰的 UI**：状态条、徽标进度、右键菜单、快捷键、暗色模式；所有页面内 UI 使用 Shadow DOM 隔离，避免与网站样式冲突。

## 桌面版安装与使用

### 直接运行

`dist\DeepSeekTranslator.exe` 或 `dist\DeepSeekTranslator-win64.zip`。

1. 先把 zip 解压到固定目录（不要在压缩包预览里直接双击），再运行 `DeepSeekTranslator.exe`。
2. 首次启动会打开设置窗口，填写：
   - Base URL：`https://api.deepseek.com`
   - API Key：在 [platform.deepseek.com](https://platform.deepseek.com/) 创建
   - 模型：`deepseek-chat`
3. 点「测试连接」，成功后保存。程序会驻留托盘。

Windows 10/11 自带 .NET Framework 4.8，无需安装运行库；如果系统被精简过，可安装 [.NET Framework 4.8](https://dotnet.microsoft.com/download/dotnet-framework/net48)。

> 深译是**托盘 + 任务栏**应用：点标题栏 `×` 会退出程序；点最小化会保留在任务栏，托盘图标也仍在。需要继续后台运行时请用最小化，退出请用 `×` 或托盘右键 →「退出深译」。

### 桌面版快捷键

| 快捷键 | 功能 |
| --- | --- |
| `Ctrl + Alt + T` | 翻译当前选中的文字（任意软件）；被占用时自动尝试 `Ctrl + Shift + F9` |
| `Ctrl + Alt + C` | 翻译剪贴板 |
| `Ctrl + Alt + D` | 打开主窗口 |

以上三个快捷键都可以在设置页「桌面与快捷键」中点击输入框后直接按新组合键自定义，保存后立即生效。
| `Esc` | 关闭浮窗 / 隐藏主窗口 |

> 选中文字后按 `Ctrl+Alt+T`，程序会模拟一次 `Ctrl+C` 读取选区，然后立即恢复原剪贴板。以管理员身份运行的软件（如任务管理器）受 Windows UIPI 限制，无法接收普通程序的模拟复制。

### 安装浏览器扩展

托盘右键 →「安装浏览器扩展…」，程序会：

1. 把内嵌的扩展解压到 `%LOCALAPPDATA%\DeepSeekTranslator\extension`；
2. 打开该文件夹；
3. 询问是否打开浏览器扩展管理页。

然后按提示：开启「开发者模式」→「加载已解压的扩展程序」→ 选择该文件夹。

### 桌面版与扩展共用配置

- **桌面 → 扩展**：桌面版设置 →「导出给扩展」→ 保存 JSON；扩展设置 →「缓存与数据」→「导入设置」。
- **扩展 → 桌面**：扩展设置 →「导出设置」（勾选包含 API Key）→ 桌面版设置 →「从扩展导入」。

两边的翻译偏好（目标语言、术语表、提示词）也会一起同步。

### 从源码构建桌面版

需要 Windows + .NET Framework 4.8（系统自带 C# 编译器），无需 Visual Studio、NuGet 或联网：

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File desktop\build.ps1
```

输出：

```text
dist\DeepSeekTranslator.exe          单文件 EXE
dist\DeepSeekTranslator-win64.zip    EXE + 扩展 + 使用说明
dist\extension\                      解压后的浏览器扩展
```

图标由 `python tools/make_icons.py` 生成（需要 Pillow + numpy）；仓库已包含生成结果。

## 浏览器扩展安装

1. 把本项目目录下载/克隆到本地（例如 `D:\immersive-translate`）。
2. 打开 Chrome：`chrome://extensions`（Edge：`edge://extensions`）。
3. 打开右上角 **开发者模式**。
4. 点击 **加载已解压的扩展程序**，选择本项目根目录（包含 `manifest.json` 的那一层）。
5. 首次安装会自动打开设置页。填入 DeepSeek API Key 后即可使用。

> 更新代码后，在扩展管理页点击本扩展的「刷新」按钮，并刷新已打开的网页。

### 扩展效果

整页双语对照（行内链接、加粗、代码都会保留）：

![整页双语对照](docs/screenshot-page.png)

划词翻译浮层：

![划词翻译](docs/screenshot-selection.png)

工具栏弹窗（流式文本翻译）：

![扩展弹窗](docs/screenshot-popup.png)

扩展设置页：

![扩展设置](docs/screenshot-options.png)

### 获取 DeepSeek API Key

1. 打开 [platform.deepseek.com](https://platform.deepseek.com/) 注册并登录。
2. 在「API Keys」页面创建一个 Key（形如 `sk-...`）。
3. 充值少量余额（网页翻译按 token 计费，日常使用成本很低，具体价格以官网为准）。
4. 粘贴到深译设置页的 **API Key** 输入框，点击 **测试连接** 确认可用。

### 使用其他接口

- **硅基流动 / 阿里云百炼**：在「服务商」里选择对应预设，填入该平台的 Key。
- **本地 Ollama**：先 `ollama pull deepseek-r1:7b`，服务商选择「本地 Ollama」，Base URL 保持 `http://localhost:11434/v1`，无需 Key。
- **自定义**：Base URL 填到 `/v1` 或 `/chat/completions` 之前即可，例如 `https://your-proxy.example.com/v1`；模型名按服务商要求填写。

扩展的 Service Worker 直接请求接口，不受网页 CORS 限制；但接口必须支持 HTTP(S)，且本机防火墙需允许扩展访问。

## 浏览器扩展使用

| 操作 | 方式 |
| --- | --- |
| 翻译 / 恢复当前页 | 点击工具栏图标 → 「翻译此页」；或 `Alt + A`；或右键菜单 |
| 划词翻译 | 选中文字 → 点击出现的「译」按钮；或 `Alt + S` |
| 输入框翻译 | 连按三次空格；或聚焦输入框按 `Alt + S`，再点「替换输入框」 |
| 弹窗文本翻译 | 点击工具栏图标，输入文本后 `Ctrl + Enter` |
| 打开弹窗 | `Alt + T` |
| 修改快捷键 | `chrome://extensions/shortcuts`，或设置页「快捷键」 |

- 页面右下角会显示翻译进度，可随时「停止」。
- 出错时状态条会变成红色，点击「重试」只重试失败段落，不会重复消耗已成功的部分。
- 目标语言、显示方式修改后，对**下一次翻译**生效；已翻译页面可点「恢复原文」再重新翻译。

## 扩展设置说明

### 翻译偏好

- **目标语言**：网页、划词、输入框共用。
- **显示方式**：
  - `双语 · 译文在下`：原文在上，译文紧随其后。
  - `双语 · 译文在上`：译文先显示，原文作为对照。
  - `仅译文`：隐藏原文。按钮、表格单元格等交互/布局敏感元素会保留双语，避免破坏页面。
- **性能**：并发数、每批字符数、每批段落数。遇到限流时调低并发；模型偶尔漏段时调小每批段落数。

### 术语表

每行一条，支持 `=`、`=>`、Tab、中英文冒号分隔：

```text
API => 接口
token => 令牌
DeepSeek = 深度求索
```

最多 100 条，会随每次请求发送给模型。

### 自定义提示词

留空使用内置提示词。可以写：

```text
你是一名资深技术译者。术语保持准确，语气专业、简洁，不要口语化。
```

提示词只影响模型输出，不会被注入网页。

### 网站规则

每行一个模式：

```text
example.com          # 该域名及所有子域
*.wikipedia.org      # 子域（也包含 wikipedia.org 本身）
news.ycombinator.com/item*
*                    # 所有网站
```

「自动翻译这些网站」留空表示不自动翻译。自动翻译会在页面加载约 1 秒后开始，仅对顶层页面生效。

## 隐私

- **桌面版**：API Key、术语表、日志默认保存在 EXE 同目录的 `settings.ini` 与 `logs\`；目录不可写时回退到 `%APPDATA%` / `%LOCALAPPDATA%`。翻译时只把待翻译文本、术语表/提示词发送给你配置的接口。
- **浏览器扩展**：API Key 与译文缓存只保存在本机 `chrome.storage.local`，不会上传到任何服务器。
- 翻译时仅把**待翻译文本**、**页面标题与域名**（作为消歧上下文）以及术语表/提示词发送给你配置的接口。
- 不包含统计、埋点、远程代码或广告。
- 页面内注入的 UI 使用 Shadow DOM，不读取网页表单内容；只有在你触发划词/输入框翻译时，才读取对应文本。
- 扩展申请 `<all_urls>` 权限用于：在任意网页注入翻译 UI，以及请求你自定义的 API 地址。

## 工作原理

```text
src/                       浏览器扩展
├─ background/
│  ├─ service-worker.js  消息路由、右键菜单、快捷键、徽标、流式端口
│  ├─ translator.js      分批、缓存、重试、截断拆分、漏段补译
│  ├─ api.js             OpenAI 兼容 /chat/completions 客户端（含 SSE）
│  ├─ cache.js           LRU 译文缓存（chrome.storage.local）
│  ├─ settings.js        设置读写
│  └─ usage.js           token 用量统计
├─ content/
│  ├─ segmenter.js       页面分块 + 行内标记提取
│  ├─ renderer.js        标记还原为安全 DOM（链接/加粗/代码）
│  ├─ ui.js              Shadow DOM UI（状态条、划词按钮、面板、Toast）
│  ├─ content.js         翻译流程、划词/输入框交互、自动翻译
│  └─ translate.css      页面内译文样式
├─ popup/                工具栏弹窗
├─ options/              设置页
└─ shared/               常量、请求工具、提示词、标记解析、SSE 解析

desktop/                   Windows 桌面版
├─ src/
│  ├─ Program.cs         入口、CLI（translate/export/import/diag）
│  ├─ TrayApp.cs         托盘、全局快捷键、剪贴板/划词、扩展安装
│  ├─ popup / MainForm / SettingsForm
│  ├─ TranslationClient.cs  DeepSeek SSE 流式客户端
│  ├─ Settings.cs        配置、扩展 JSON 导入导出、日志
│  ├─ Native.cs          Win32 热键 / 模拟 Ctrl+C / 窗口拖动
│  └─ UiTheme.cs         主题、圆角按钮、卡片、Logo
├─ build.ps1             一键构建（系统自带 csc）
└─ 使用说明.txt
```

关键设计：

1. **密钥不出 Service Worker**：内容脚本只发消息，不接触 API Key。
2. **行内标记**：提取段落时把 `<a>`、`<b>`、`<code>` 等替换成 `{{0}}` / `{{/0}}`，模型只需原样保留标记；渲染时用白名单标签重建 DOM，模型输出永远以 `textContent` 写入，天然防 XSS。
3. **JSON 批处理**：一次请求翻译多段，要求模型返回 `{"1":"…","2":"…"}`；解析失败有正则兜底，缺失段落自动单独补译。
4. **截断自动拆分**：`finish_reason === "length"` 时把批次二分重试，避免长段译文被截断。
5. **缓存键**：`提示词版本 + 模型 + 接口 + 目标语言 + 术语表哈希 + 自定义提示词哈希 + 原文`，跨页面复用。

## 测试

项目不依赖 npm 包，测试直接使用 Node 内置模块、真实 Chrome 和构建出的桌面 EXE。

```bash
# 静态检查：manifest 引用、内容脚本依赖顺序、JS 语法、图标（70 项）
npm run check

# 纯逻辑测试：提示词、标记、缓存、重试、流式解析等（31 项）
npm test

# 真实 DOM 测试：段落提取、格式还原、XSS 防护（16 项，需要 Chrome）
npm run test:dom

# 桌面 EXE 测试：SSE 流式翻译、请求头、术语表、配置导入导出、便携配置、401（10 项）
npm run build:desktop
npm run test:desktop

# 桌面浮窗链路：真实热键 → 剪贴板 → 流式浮窗 → 截图（1 项，需要桌面会话）
npm run test:desktop:gui
```

浏览器扩展的端到端测试（真实浏览器加载扩展 + 模拟接口，7 项）：

```powershell
$env:CHROME_PATH = "C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe"
node tests\e2e\run.js
```

> 本机 Chrome 158 实测不再接受命令行 `--load-extension`；E2E 建议使用 Edge 或 Chromium。日常在 `chrome://extensions` 手动加载不受影响。

`npm run test:dom` 会用无头 Chrome 加载 `tests/dom/fixture.html`，解析 `--dump-dom` 的结果。若 Chrome 不在默认路径，可设置环境变量：

```bash
CHROME_PATH="C:\Program Files\Google\Chrome\Application\chrome.exe" npm run test:dom
```

桌面测试会在本地启动一个模拟 DeepSeek 接口，通过 `DST_CONFIG` 环境变量让 EXE 使用临时配置，不会读写你的真实 API Key。浏览器 E2E 会把截图输出到 `docs/`。

## 已知限制

**浏览器扩展**

- 只翻译**顶层页面**，暂不处理跨域 iframe（避免多份 UI 与状态冲突）。
- 不解析 PDF、Canvas、图片中的文字；Shadow DOM / 虚拟滚动列表中的内容可能无法提取。
- 页面必须是 `http(s)`；`chrome://`、扩展商店等受浏览器保护的页面无法注入。
- 动态加载的内容不会自动续译；重新点一次「翻译此页」即可（已翻译的段落会先恢复再重译）。
- 「仅译文」模式下按钮、表格单元格保留双语，以避免破坏布局与交互。
- 行内格式支持链接、加粗、斜体、行内代码、删除线等常见标签；复杂嵌套组件可能降级为纯文本。
- `deepseek-reasoner` 会先输出思考过程，速度较慢、费用更高；网页批量翻译推荐 `deepseek-chat`。
- 同一页面段落很多时会发出多个并发请求；若频繁遇到 429，请在设置中降低并发与每批字符数。

**桌面版**

- 划词翻译通过模拟 `Ctrl+C` 读取选区，**以管理员身份运行的程序**（任务管理器、部分安装程序）无法接收，会提示没有选中文字。
- 部分游戏、远程桌面、带自绘输入框的 Electron 应用可能拦截模拟复制。
- 需要 Windows 10/11 与 .NET Framework 4.8（系统自带）。
- EXE 未做代码签名，首次运行可能出现 SmartScreen 提示；可选择「更多信息 → 仍要运行」，或自行用源码构建。
- 桌面版本身不提供网页整页翻译，需要配合浏览器扩展。

## 常见问题

**提示「API Key 无效（401）」**
检查 Key 是否复制完整、是否与当前 Base URL 匹配（官方 Key 不能用于第三方平台）。

**提示「余额不足（402）」**
到 DeepSeek 控制台充值；或换用其他兼容接口。

**提示「请求过于频繁（429）」**
扩展会自动退避重试；仍失败时把并发调到 1、每批字符数调小。

**点击翻译没反应 / 提示无法连接页面**
扩展安装或更新后，已打开的页面需要刷新一次才能注入内容脚本。

**桌面版按 Ctrl+Alt+T 没反应**
确认先在目标软件里选中了文字，并且该软件不是以管理员身份运行。部分软件会占用这个快捷键；深译会自动尝试备用组合 `Ctrl+Shift+F9`，实际使用的快捷键可在托盘右键 →「快捷键状态…」或设置页查看。也可直接在托盘菜单点「翻译选中文字」验证。如果目标窗口是深译自身，新版会提示先点回目标软件，而不是切到其他窗口。新版会等待 `Ctrl/Alt` 松开后再模拟复制；若仍读不到选区，可先手动按一次 `Ctrl+C`，再按 `Ctrl+Alt+C` 翻译剪贴板。日志会记录按下快捷键时的前台窗口，例如显示 `Notepad` 就说明当时记事本在前台，而不是你选文字的网页。

**双击 EXE 没有窗口 / 任务栏里找不到**
程序是**任务栏 + 托盘**应用。点标题栏 `×` 会退出程序；点最小化会保留在任务栏。Windows 11 还可能把托盘图标收在任务栏右下角的 `^` 溢出区。双击托盘图标、按 `Ctrl+Alt+D`，或再次双击 EXE 都会唤出主窗口。

**勾选开机启动时提示注册表访问被拒绝**
这表示系统策略不允许写入当前用户的启动项。配置仍会正常保存，深译会自动取消勾选；可手动在「启动」文件夹创建指向 EXE 的快捷方式，参数加 `--startup`。

**保存设置提示拒绝访问**
新版本会优先把配置写到 EXE 同目录的 `settings.ini`（便携模式），不再依赖 `%APPDATA%`。请先把压缩包解压到可写目录（如 `D:\Tools\DeepSeekTranslator`）再运行；设置页底部会显示当前配置文件的完整路径，点击即可打开目录。

**设置窗口提示「创建窗口句柄时出错」/内容空白**
日志已定位到设置页里的多行 TextBox 控件。新版已把术语表和提示词改用 RichTextBox，并移除了会重建句柄的密码框实现。如果仍出现，请从托盘右键退出深译后重新启动；也可以先用托盘右键 →「快速设置 API Key…」完成基本配置。

**桌面版 EXE 为什么这么小？安全吗？**
它是 .NET Framework WinForms 程序，不含 Electron/Chromium，所以只有约 0.5 MB。源码全部在 `desktop/src`，可用系统自带的 `csc` 重新编译；EXE 未签名，SmartScreen 可能提示。

**如何彻底退出 / 卸载桌面版？**
托盘右键 →「退出深译」；删除 EXE；然后删除 EXE 同目录的 `settings.ini`、`logs\`（若使用便携模式），以及可选的 `%APPDATA%\DeepSeekTranslator`、`%LOCALAPPDATA%\DeepSeekTranslator`。扩展在 `chrome://extensions` 中移除。

**接口地址应该填什么？**
填到 `/v1` 或 `/chat/completions` 之前。例如官方 `https://api.deepseek.com`，兼容服务 `https://xxx/v1`。扩展会自动补 `/chat/completions`。

**会花很多钱吗？**
按 token 计费。一个普通文章页通常只消耗几千 token；具体价格以服务商官网为准。扩展自带缓存，重复内容不会重复计费。

**API Key 安全吗？**
Key 只存在本机浏览器存储，只发给设置的接口。请勿在公共电脑上保存 Key，也不要把导出的「包含 API Key」的 JSON 分享给他人。

## 开发

扩展是零构建的：修改 `src/` 下的文件后，在扩展管理页点「刷新」，再刷新网页即可。新增语言/服务商只需改 `src/shared/constants.js`。

桌面版修改 `desktop/src/*.cs` 后运行：

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File desktop\build.ps1
```

主要入口：

- 页面翻译流程：`src/content/content.js`
- 段落切分：`src/content/segmenter.js`
- 扩展 API 与重试：`src/background/api.js`、`src/background/translator.js`
- 扩展提示词：`src/shared/prompt.js`
- 扩展设置页：`src/options/`
- 桌面入口 / 热键 / 托盘：`desktop/src/Program.cs`、`desktop/src/TrayApp.cs`
- 桌面翻译客户端：`desktop/src/TranslationClient.cs`
- 桌面配置与扩展 JSON 同步：`desktop/src/Settings.cs`

图标由 `python tools/make_icons.py` 生成（需要 Pillow + numpy）。

## License

[MIT](LICENSE)
