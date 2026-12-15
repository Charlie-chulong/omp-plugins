[CmdletBinding()]
param(
    [Parameter(Mandatory)] [string]$OutputDirectory,
    [Parameter(Mandatory)] [ValidatePattern('^[0-9A-Fa-f]{40}$')] [string]$SigningThumbprint,
    [Parameter(Mandatory)] [ValidatePattern('^(0|[1-9][0-9]{0,4})\.(0|[1-9][0-9]{0,4})\.(0|[1-9][0-9]{0,4})$')] [string]$PluginVersion
)

$ErrorActionPreference = 'Stop'

function Invoke-CheckedCommand {
    param([string]$Command, [string[]]$Arguments)
    & $Command @Arguments | Out-Host
    if ($LASTEXITCODE -ne 0) {
        throw "$(Split-Path -Leaf $Command) failed with exit code ${LASTEXITCODE}."
    }
}

function Write-Manifest {
    param([string]$Template, [string]$Destination, [string]$Publisher, [string]$Version)
    $manifest = [IO.File]::ReadAllText($Template).Replace('@Version@', $Version).Replace(
        '@Publisher@', [Security.SecurityElement]::Escape($Publisher))
    [IO.File]::WriteAllText($Destination, $manifest)
}

function Write-Identity {
    param([string]$Directory, [string]$Publisher, [string]$Version)
    $identity = @{ publisher = $Publisher; version = $Version } | ConvertTo-Json -Compress
    [IO.File]::WriteAllText((Join-Path $Directory 'identity.json'), $identity)
}

function New-ShareLogos {
    param([string]$Icon, [string]$Assets)
    Add-Type -AssemblyName System.Drawing
    $source = [Drawing.Image]::FromFile($Icon)
    try {
        foreach ($logo in @(@('StoreLogo', 50), @('Square44x44Logo', 44), @('Square150x150Logo', 150))) {
            $bitmap = [Drawing.Bitmap]::new($logo[1], $logo[1], [Drawing.Imaging.PixelFormat]::Format32bppArgb)
            try {
                $graphics = [Drawing.Graphics]::FromImage($bitmap)
                try {
                    $graphics.CompositingMode = [Drawing.Drawing2D.CompositingMode]::SourceCopy
                    $graphics.InterpolationMode = [Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
                    $graphics.DrawImage($source, 0, 0, $logo[1], $logo[1])
                } finally {
                    $graphics.Dispose()
                }
                $bitmap.Save((Join-Path $Assets ($logo[0] + '.png')), [Drawing.Imaging.ImageFormat]::Png)
            } finally {
                $bitmap.Dispose()
            }
        }
    } finally {
        $source.Dispose()
    }
}

function New-SharePayload {
    param([string]$Source, [string]$Icon, [string]$Work, [string]$Publisher, [string]$Version)
    if ($env:VSCMD_ARG_TGT_ARCH -ne 'x64' -or -not $env:WindowsSdkDir -or -not $env:WindowsSDKVersion) {
        throw 'Run this build in the Visual Studio 2022 x64 Native Tools environment with a Windows SDK.'
    }
    $cl = (Get-Command cl.exe -CommandType Application -ErrorAction Stop).Source
    $sdkVersion = $env:WindowsSDKVersion.TrimEnd('\', '/')
    $sdkBin = Join-Path $env:WindowsSdkDir "Bin\$sdkVersion\x64"
    $projection = Join-Path $env:WindowsSdkDir "Include\$sdkVersion\cppwinrt"
    if (-not (Test-Path -LiteralPath (Join-Path $projection 'winrt\base.h') -PathType Leaf)) {
        throw 'The selected Windows SDK lacks its C++/WinRT headers.'
    }

    $packageRoot = Join-Path $Work 'msix'
    $payload = Join-Path $Work 'payload'
    $logos = Join-Path $packageRoot 'Assets'
    $null = New-Item -ItemType Directory -Path $logos, $payload
    $packageManifest = Join-Path $packageRoot 'AppxManifest.xml'
    $exeManifest = Join-Path $Work 'receiver.exe.manifest'
    $exe = Join-Path $payload 'ShareReceiver.exe'
    $msix = Join-Path $payload 'ShareRegistration.msix'
    $pri = Join-Path $packageRoot 'resources.pri'
    $priConfig = Join-Path $Work 'priconfig.xml'
    Write-Manifest (Join-Path $Source 'AppxManifest.xml.in') $packageManifest $Publisher $Version
    Write-Manifest (Join-Path $Source 'receiver.exe.manifest.in') $exeManifest $Publisher $Version

    Invoke-CheckedCommand $cl @(
        '/nologo', '/std:c++20', '/EHsc', '/O2', '/MT', '/W4', '/WX', '/utf-8',
        '/DUNICODE', '/D_UNICODE', '/DWINVER=0x0A00', '/D_WIN32_WINNT=0x0A00',
        "/I$projection", "/Fo$(Join-Path $Work 'receiver.obj')", "/Fe$exe", (Join-Path $Source 'receiver.cpp'),
        '/link', '/MACHINE:X64', '/SUBSYSTEM:WINDOWS', '/MANIFEST:NO', 'windowsapp.lib', 'ole32.lib', 'user32.lib'
    )
    Invoke-CheckedCommand (Join-Path $sdkBin 'mt.exe') @('/nologo', '/manifest', $exeManifest, "-outputresource:$exe;#1")

    New-ShareLogos $Icon $logos
    $makePri = Join-Path $sdkBin 'makepri.exe'
    Invoke-CheckedCommand $makePri @('createconfig', '/cf', $priConfig, '/dq', 'en-US')
    Invoke-CheckedCommand $makePri @('new', '/pr', $packageRoot, '/cf', $priConfig, '/of', $pri)
    Invoke-CheckedCommand (Join-Path $sdkBin 'makeappx.exe') @('pack', '/nv', '/d', $packageRoot, '/p', $msix)
    Copy-Item -LiteralPath $logos, $pri -Destination $payload -Recurse
    Write-Identity $payload $Publisher $Version
}

if (@($PluginVersion.Split('.') | Where-Object { [int]$_ -gt 65535 }).Count) {
    throw 'MSIX version components must be between 0 and 65535.'
}
$version = "$PluginVersion.0"
$certificate = Get-Item -LiteralPath "Cert:\CurrentUser\My\$SigningThumbprint" -ErrorAction SilentlyContinue
if (-not $certificate -or -not $certificate.HasPrivateKey -or $certificate.NotBefore -gt [datetime]::Now -or
    $certificate.NotAfter -le [datetime]::Now -or
    '1.3.6.1.5.5.7.3.3' -notin $certificate.EnhancedKeyUsageList.ObjectId) {
    throw 'The approved fingerprint must identify a valid code-signing certificate with a private key in CurrentUser\My.'
}

$destination = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($OutputDirectory)
if (Test-Path -LiteralPath $destination) {
    $item = Get-Item -LiteralPath $destination -Force
    if (-not $item.PSIsContainer -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -or
        (Get-ChildItem -LiteralPath $destination -Force | Select-Object -First 1)) {
        throw 'Choose a new or empty output directory. An existing build or installation is never overwritten.'
    }
}
$parent = Split-Path -Parent $destination
$null = New-Item -ItemType Directory -Path $parent -Force
$work = Join-Path $parent ('.omp-share-build-' + [guid]::NewGuid().ToString('N'))
$null = New-Item -ItemType Directory -Path $work
try {
    $repository = Split-Path -Parent (Split-Path -Parent (Split-Path -Parent $PSScriptRoot))
    New-SharePayload $PSScriptRoot (Join-Path $repository 'packages\desktop\assets\icon.png') $work $certificate.Subject $version
    $payload = Join-Path $work 'payload'
    $signTool = Join-Path $env:WindowsSdkDir "Bin\$($env:WindowsSDKVersion.TrimEnd('\', '/'))\x64\signtool.exe"
    foreach ($name in 'ShareReceiver.exe', 'ShareRegistration.msix') {
        $candidate = Join-Path $payload $name
        Invoke-CheckedCommand $signTool @('sign', '/s', 'My', '/sha1', $SigningThumbprint, '/fd', 'SHA256', $candidate)
        Invoke-CheckedCommand $signTool @('verify', '/pa', $candidate)
    }
    # Only a completely verified payload can appear at the requested destination.
    if ([IO.Directory]::Exists($destination)) { [IO.Directory]::Delete($destination, $false) }
    [IO.Directory]::Move($payload, $destination)
} finally {
    Remove-Item -LiteralPath $work -Recurse -Force
}
