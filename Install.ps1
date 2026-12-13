[CmdletBinding()]
param([switch]$TestOnly)
$ErrorActionPreference = 'Stop'
$root = Join-Path $env:LOCALAPPDATA 'SoundSticksSignalRGB'
$plugins = Join-Path ([Environment]::GetFolderPath('MyDocuments')) 'WhirlwindFX\Plugins'
if ($TestOnly) {
    $root = Join-Path $env:TEMP ("SoundSticksTest-" + [guid]::NewGuid())
    $plugins = Join-Path $root 'Plugins'
}
$plugin = Join-Path $plugins 'SoundSticks5.js'
if ((Test-Path $root) -or (Test-Path $plugin)) {
    throw 'Existing installation detected. See README for updates.'
}
New-Item -ItemType Directory -Path $root | Out-Null
New-Item -ItemType Directory -Path $plugins -Force | Out-Null
$venv = Join-Path $root '.venv'
python -m venv $venv
if ($LASTEXITCODE) { throw 'Python venv failed' }
$python = Join-Path $venv 'Scripts\python.exe'
& $python -m pip install -r (Join-Path $PSScriptRoot 'requirements.txt')
if ($LASTEXITCODE) { throw 'Could not install Bleak' }
foreach ($file in 'SoundSticksBridge.py','SoundSticks-Diagnose.pyw') {
    Copy-Item (Join-Path $PSScriptRoot $file) $root
}
& $python -c "import bleak, tkinter"
if ($LASTEXITCODE) { throw 'Missing dependencies' }
Copy-Item (Join-Path $PSScriptRoot 'SoundSticks5.js') $plugin
if ($TestOnly) {
    & $python (Join-Path $root 'SoundSticks-Diagnose.pyw') --test
    if ($LASTEXITCODE) { throw 'Diagnostics failed' }
    Write-Output "Test installation only in $root"
    return
}
Start-Process -FilePath $python -WorkingDirectory $root -ArgumentList 'SoundSticksBridge.py'
Write-Output "Bridge running from $root. Reload the plugin in SignalRGB."
