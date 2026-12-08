[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'
if ($env:VSCMD_ARG_TGT_ARCH -ne 'x64' -or -not $env:WindowsSdkDir -or -not $env:WindowsSDKVersion) {
    throw 'Use the Visual Studio x64 Native Tools prompt with a current Windows SDK.'
}

$cl = (Get-Command cl.exe -CommandType Application).Source
$sdkVersion = $env:WindowsSDKVersion.TrimEnd('\', '/')
$projection = Join-Path $env:WindowsSdkDir "Include\$sdkVersion\cppwinrt"
$header = Join-Path $projection 'winrt\Windows.ApplicationModel.DataTransfer.h'
if (!(Test-Path -LiteralPath $header) -or ![IO.File]::ReadAllText($header).Contains('TransferTargetWatcher')) {
    throw 'The selected Windows SDK does not project TransferTargetWatcher.'
}

$packages = @(Get-AppxPackage -Name 'OMP.Plugin.windows-chat-share')
if ($packages.Count -gt 1) { throw 'More than one OMP share registration exists in this user account.' }
$appId = $null
if ($packages.Count -eq 1) { $appId = $packages[0].PackageFamilyName + '!Share' }
$work = Join-Path ([IO.Path]::GetTempPath()) ('omp-share-discovery-' + [guid]::NewGuid().ToString('N'))
$null = New-Item -ItemType Directory -Path $work
try {
    Add-Type -AssemblyName System.IO.Compression
    $zip = Join-Path $work 'omp-synthetic-share.zip'
    $stream = [IO.File]::Open($zip, [IO.FileMode]::CreateNew)
    try {
        $archive = [IO.Compression.ZipArchive]::new($stream, [IO.Compression.ZipArchiveMode]::Create)
        try {
            $entry = $archive.CreateEntry('synthetic.txt', [IO.Compression.CompressionLevel]::NoCompression)
            $entry.LastWriteTime = [DateTimeOffset]::new(2020, 1, 1, 0, 0, 0, [TimeSpan]::Zero)
            $data = $entry.Open()
            try {
                $bytes = [Text.Encoding]::ASCII.GetBytes('Synthetic OMP ZIP for Windows share discovery.')
                $data.Write($bytes, 0, $bytes.Length)
            } finally { $data.Dispose() }
        } finally { $archive.Dispose() }
    } finally { $stream.Dispose() }

    $exe = Join-Path $work 'DiscoverShare.exe'
    Push-Location -LiteralPath $work
    try {
        & $cl /nologo /std:c++20 /EHsc /O2 /MT /W4 /WX "/I$projection" "/Fe$exe" `
            (Join-Path $PSScriptRoot 'discover-share.cpp') /link /SUBSYSTEM:CONSOLE windowsapp.lib ole32.lib | Out-Host
        if ($LASTEXITCODE -ne 0) { throw "Discovery probe compilation failed ($LASTEXITCODE)." }
        $arguments = @($zip)
        if ($appId) { $arguments += $appId }
        $rows = & $exe @arguments
        if ($LASTEXITCODE -ne 0) { throw "Windows share discovery failed ($LASTEXITCODE)." }
        [ordered]@{
            ompRegistered = [bool]$appId
            appId = $appId
            runs = @($rows | ForEach-Object { ConvertFrom-Json -InputObject $_ })
        } | ConvertTo-Json -Depth 4
    } finally { Pop-Location }
} finally { Remove-Item -LiteralPath $work -Recurse -Force }
