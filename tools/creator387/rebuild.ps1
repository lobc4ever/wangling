param(
  [Parameter(Mandatory)][string]$Editor,
  [Parameter(Mandatory)][string]$Project,
  [Parameter(Mandatory)][string]$Destination
)
# Use an extracted, dedicated editor and an empty-cache COPY of the private
# project. Refuse existing outputs. Never delete or rewrite a shared cache.
$ErrorActionPreference='Stop'
$root=(Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '../..')).Path
$exe=(Resolve-Path -LiteralPath $Editor).Path
$work=(Resolve-Path -LiteralPath $Project).Path
$out=$ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($Destination)
if (Test-Path -LiteralPath $out) { throw 'Expected a new destination' }
foreach ($folder in 'temp','library','build','profiles','local') {
  if (Test-Path -LiteralPath (Join-Path $work $folder)) { throw "Use a clean project copy, found $folder" }
}
if (-not (Test-Path -LiteralPath (Join-Path $work 'assets/VFX/RigData.ts'))) { throw 'Private Creator input missing' }
$cache=Join-Path (Split-Path -Parent $work) ((Split-Path -Leaf $work)+'-cache')
if (Test-Path -LiteralPath $cache) { throw 'Use a new per-build cache location' }
$oldTemp=$env:TEMP
$oldTmp=$env:TMP
try {
  $env:TEMP=$env:TMP=(New-Item -ItemType Directory -Path $cache).FullName
  python (Join-Path $root 'tools/integrate.py') $work
  if ($LASTEXITCODE -ne 0) { throw "Source sync failed $LASTEXITCODE" }
  foreach ($target in 'courtyard','wechat') {
    & (Join-Path $work 'pipeline/build.ps1') -Editor $exe -Project $work -Config "$target-build.json" -Log "$target.log"
    # A cold import can serialize the main camera before the component is
    # registered. Creator still reports success. Rebuild once with this
    # project's cache, then let pack.py check the actual serialized scenes.
    if (Select-String -LiteralPath (Join-Path $work "$target.log.err") -Pattern 'Missing class:|is missing or invalid' -Quiet) {
      Write-Warning "Retrying $target after missing script during import"
      & (Join-Path $work 'pipeline/build.ps1') -Editor $exe -Project $work -Config "$target-build.json" -Log "$target-retry.log"
    }
  }
  python (Join-Path $root 'tools/ink-stages/pack.py') $work $out --high-performance
  if ($LASTEXITCODE -ne 0) { throw "Packaging failed $LASTEXITCODE" }
} finally {
  $env:TEMP=$oldTemp
  $env:TMP=$oldTmp
}
