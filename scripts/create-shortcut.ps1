$desktop = [Environment]::GetFolderPath('Desktop')
$root = Split-Path -Parent $PSScriptRoot
$oldShortcut = Join-Path $desktop 'Open PDF Studio.lnk'
if (Test-Path $oldShortcut) { Remove-Item -Force $oldShortcut }

$shortcutPath = Join-Path $desktop 'PRO PDF.lnk'
$wsh = New-Object -ComObject WScript.Shell
$shortcut = $wsh.CreateShortcut($shortcutPath)
$shortcut.TargetPath = "$env:SystemRoot\System32\wscript.exe"
$shortcut.Arguments = "`"$root\scripts\launch-app.vbs`""
$shortcut.WorkingDirectory = $root
$shortcut.IconLocation = "$root\public\app-icon.ico,0"
$shortcut.Description = 'PRO PDF — Desktop PDF Viewer and Editor'
$shortcut.Save()

Write-Output "Created shortcut: $shortcutPath"
