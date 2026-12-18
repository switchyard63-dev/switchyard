# Switchyard status hook for GitHub Copilot CLI (Windows PowerShell and PowerShell 7).
#
# Copilot runs this at lifecycle points (session start, agent stop, ...). It writes one small event file
# so Switchyard can show what each Task's agent is doing. It does nothing for Copilot sessions that
# Switchyard did not start, and it never keeps the text of your prompts.
#
# Usage: emit.ps1 <eventName>      (Copilot's JSON payload arrives on stdin)
param([string]$EventName)

$ErrorActionPreference = 'SilentlyContinue'

$dir = $env:SWITCHYARD_EVENTS_DIR
if (-not $dir) { $dir = Join-Path $HOME '.switchyard\events' }

$inputText = ''
if ([Console]::IsInputRedirected) { $inputText = [Console]::In.ReadToEnd() }
$pwdPath = (Get-Location).Path

# Only act for sessions started by Switchyard: its task variable is set, or the folder is a Switchyard worktree.
if (-not $env:SWITCHYARD_TASK) {
  if (($pwdPath + $inputText) -notlike '*.switchyard*') { exit 0 }
}

# Never keep prompt text.
if ($EventName -eq 'userPromptSubmitted') { $inputText = '' }

New-Item -ItemType Directory -Force -Path $dir | Out-Null
$stamp = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
$name = "$stamp-$PID-$EventName"
$tmp = Join-Path $dir ".$name.tmp"
$header = @{ event = $EventName; task = [string]$env:SWITCHYARD_TASK; pwd = $pwdPath } | ConvertTo-Json -Compress
[System.IO.File]::WriteAllText($tmp, $header + "`n" + $inputText + "`n", (New-Object System.Text.UTF8Encoding($false)))
Move-Item -Force -Path $tmp -Destination (Join-Path $dir "$name.evt")
exit 0
