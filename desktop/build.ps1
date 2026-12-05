# 构建深译桌面版（无需 Visual Studio / NuGet）
# 使用 Windows 自带的 .NET Framework 4.8 C# 编译器。
#
#   powershell -ExecutionPolicy Bypass -File desktop\build.ps1
#
param(
    [switch]$SkipExtensionZip,
    [string]$OutputName = 'DeepSeekTranslator.exe'
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$dist = Join-Path $root 'dist'
$sourceDir = Join-Path $PSScriptRoot 'src'
$csc = 'C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe'
$framework = 'C:\Windows\Microsoft.NET\Framework64\v4.0.30319'
$icon = Join-Path $root 'assets\app.ico'

if (-not (Test-Path $csc)) { throw "找不到 .NET Framework 编译器：$csc" }
if (-not (Test-Path $icon)) { throw "找不到图标：$icon（先运行 python tools\make_icons.py）" }

New-Item -ItemType Directory -Force -Path $dist | Out-Null

function New-ZipFromItems([string]$destination, $items) {
    Add-Type -AssemblyName System.IO.Compression
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    if (Test-Path $destination) { Remove-Item -LiteralPath $destination -Force }
    $archive = [System.IO.Compression.ZipFile]::Open($destination, [System.IO.Compression.ZipArchiveMode]::Create)
    try {
        foreach ($item in $items) {
            [System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile(
                $archive,
                $item.Path,
                $item.Entry,
                [System.IO.Compression.CompressionLevel]::Optimal
            ) | Out-Null
        }
    }
    finally {
        $archive.Dispose()
    }
}

$zip = Join-Path $dist 'extension.zip'
if (-not $SkipExtensionZip -or -not (Test-Path $zip)) {
    $extensionItems = @()
    $extensionItems += @{ Path = (Join-Path $root 'manifest.json'); Entry = 'manifest.json' }
    Get-ChildItem (Join-Path $root 'src'), (Join-Path $root 'assets') -Recurse -File | ForEach-Object {
        $relative = $_.FullName.Substring($root.Length).TrimStart('\').Replace('\', '/')
        $extensionItems += @{ Path = $_.FullName; Entry = $relative }
    }
    Write-Host "打包浏览器扩展 $zip ..."
    New-ZipFromItems $zip $extensionItems
}

$out = Join-Path $dist $OutputName
$refs = @(
    'System.dll',
    'System.Core.dll',
    'System.Windows.Forms.dll',
    'System.Drawing.dll',
    'System.Web.Extensions.dll',
    'System.IO.Compression.dll',
    'System.IO.Compression.FileSystem.dll',
    'Microsoft.VisualBasic.dll'
) | ForEach-Object { Join-Path $framework $_ }

$arguments = @(
    '/nologo',
    '/target:winexe',
    '/platform:anycpu',
    '/optimize+',
    '/langversion:5',
    "/out:$out",
    "/win32icon:$icon",
    "/resource:$icon,DeepSeekTranslator.AppIcon.ico",
    "/resource:$zip,DeepSeekTranslator.Extensions.zip"
)
foreach ($ref in $refs) { $arguments += "/reference:$ref" }
Get-ChildItem $sourceDir -Filter *.cs | ForEach-Object { $arguments += $_.FullName }

Write-Host "编译 $out ..."
& $csc $arguments
if ($LASTEXITCODE -ne 0) { throw "csc 编译失败（退出码 $LASTEXITCODE）" }

# 解压一份扩展，便于直接查看/加载
$extDir = Join-Path $dist 'extension'
if (Test-Path $extDir) { Remove-Item -LiteralPath $extDir -Recurse -Force }
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem
[System.IO.Compression.ZipFile]::ExtractToDirectory($zip, $extDir)

Copy-Item (Join-Path $PSScriptRoot '使用说明.txt') (Join-Path $dist '使用说明.txt') -Force

$package = Join-Path $dist 'DeepSeekTranslator-win64.zip'
$packageItems = @(
    @{ Path = $out; Entry = 'DeepSeekTranslator.exe' },
    @{ Path = (Join-Path $dist '使用说明.txt'); Entry = '使用说明.txt' }
)
Get-ChildItem $extDir -Recurse -File | ForEach-Object {
    $relative = $_.FullName.Substring($extDir.Length).TrimStart('\').Replace('\', '/')
    $packageItems += @{ Path = $_.FullName; Entry = 'extension/' + $relative }
}
New-ZipFromItems $package $packageItems

$exeInfo = Get-Item $out
Write-Host ""
Write-Host "构建完成："
Write-Host ("  EXE : {0}  ({1:N1} KB)" -f $out, ($exeInfo.Length / 1KB))
Write-Host ("  ZIP : {0}" -f $package)
Write-Host ("  扩展: {0}" -f $extDir)
