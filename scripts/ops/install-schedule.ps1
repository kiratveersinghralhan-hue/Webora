<#
.SYNOPSIS
  Opt-in Windows Task Scheduler installer for WEBORA's autonomous daily routines.

.DESCRIPTION
  Registers (or removes with -Uninstall) two local scheduled tasks under the
  current signed-in Windows user account:
    1. WeboraMorningRoutine (09:00 daily) -> npm run ops:routine -- --mode morning
    2. WeboraEveningRoutine (20:30 daily) -> npm run ops:routine -- --mode evening

  SAFETY GUARANTEE: Both routines strictly enforce human_approved = false
  defaults and dry-run social gates by default. Zero outbound messages,
  comments, or posts are ever sent without explicit founder approval.
  Passing -EnableLivePublish is strictly opt-in once .env.local is populated
  and rows are marked Approved_By_Human = TRUE.

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File .\scripts\ops\install-schedule.ps1
  powershell -ExecutionPolicy Bypass -File .\scripts\ops\install-schedule.ps1 -EnableLivePublish
  powershell -ExecutionPolicy Bypass -File .\scripts\ops\install-schedule.ps1 -Uninstall
#>

param(
  [switch]$Uninstall,
  [switch]$EnableLivePublish,
  [string]$RepoPath = (Resolve-Path (Join-Path $PSScriptRoot "..\..")).Path
)

$ErrorActionPreference = "Stop"

$MorningTaskName = "WeboraMorningRoutine"
$EveningTaskName = "WeboraEveningRoutine"

if ($Uninstall) {
  foreach ($taskName in @($MorningTaskName, $EveningTaskName)) {
    $existing = Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue
    if ($null -ne $existing) {
      Unregister-ScheduledTask -TaskName $taskName -Confirm:$false
      Write-Host "Removed scheduled task: $taskName"
    } else {
      Write-Host "Scheduled task not installed (skipped): $taskName"
    }
  }
  exit 0
}

$NpmCmd = (Get-Command npm.cmd -ErrorAction Stop).Source
$Settings = New-ScheduledTaskSettingsSet `
  -AllowStartIfOnBatteries `
  -DontStopIfGoingOnBatteries `
  -StartWhenAvailable

$DayArg = if ($EnableLivePublish) { "run ops:routine -- --mode day --live-publish" } else { "run ops:routine -- --mode day" }
$MorningAction = New-ScheduledTaskAction `
  -Execute $NpmCmd `
  -Argument "run ops:routine -- --mode morning" `
  -WorkingDirectory $RepoPath
$MorningTrigger = New-ScheduledTaskTrigger -Daily -At "09:00"

$EveningAction = New-ScheduledTaskAction `
  -Execute $NpmCmd `
  -Argument "run ops:routine -- --mode evening" `
  -WorkingDirectory $RepoPath
$EveningTrigger = New-ScheduledTaskTrigger -Daily -At "20:30"

Register-ScheduledTask `
  -TaskName $MorningTaskName `
  -Action $MorningAction `
  -Trigger $MorningTrigger `
  -Settings $Settings `
  -Description "WEBORA 09:00 Morning Ops Routine (Reddit scout + Daily Brief + Visual Console)" `
  -Force | Out-Null

Register-ScheduledTask `
  -TaskName $EveningTaskName `
  -Action $EveningAction `
  -Trigger $EveningTrigger `
  -Settings $Settings `
  -Description "WEBORA 20:30 Evening Ops Routine (Visual Console refresh + Evening Digest)" `
  -Force | Out-Null

Write-Host "Installed Windows Scheduled Tasks for repo: $RepoPath"
Write-Host "  - $MorningTaskName (Daily at 09:00)"
Write-Host "  - $EveningTaskName (Daily at 20:30)"
Write-Host "  - Daytime routine command (manual/optional): npm $DayArg"
