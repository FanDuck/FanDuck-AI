<#
.SYNOPSIS
  Fetch prebuilt Windows x64 Vulkan/CPU binaries for llama.cpp and stable-diffusion.cpp
  into backend/engines/ before packaging FanDuck AI from source.
#>

$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $PSScriptRoot
$LlamaDir = Join-Path $Root "backend\engines\llamacpp"
$SdDir = Join-Path $Root "backend\engines\sdcpp"
$TmpDir = Join-Path $env:TEMP "fanduck-engines-dl"

New-Item -ItemType Directory -Force -Path $LlamaDir, $SdDir, $TmpDir | Out-Null

Write-Host "==> [1/2] Fetching latest llama.cpp Windows x64 Vulkan runtime..." -ForegroundColor Cyan
$llamaRel = Invoke-RestMethod -Uri "https://api.github.com/repos/ggml-org/llama.cpp/releases/latest"
$llamaAsset = $llamaRel.assets | Where-Object { $_.name -match "bin-win-vulkan-x64\.zip$" } | Select-Object -First 1
if (-not $llamaAsset) {
  throw "Could not locate win-vulkan-x64 asset in ggml-org/llama.cpp latest release."
}
$llamaZip = Join-Path $TmpDir $llamaAsset.name
Invoke-WebRequest -Uri $llamaAsset.browser_download_url -OutFile $llamaZip
Expand-Archive -Path $llamaZip -DestinationPath $LlamaDir -Force

Write-Host "==> [2/2] Fetching latest stable-diffusion.cpp Windows x64 Vulkan runtime..." -ForegroundColor Cyan
$sdRel = Invoke-RestMethod -Uri "https://api.github.com/repos/leejet/stable-diffusion.cpp/releases/latest"
$sdAsset = $sdRel.assets | Where-Object { $_.name -match "win-vulkan-x64\.zip$" } | Select-Object -First 1
if (-not $sdAsset) {
  throw "Could not locate win-vulkan-x64 asset in leejet/stable-diffusion.cpp latest release."
}
$sdZip = Join-Path $TmpDir $sdAsset.name
Invoke-WebRequest -Uri $sdAsset.browser_download_url -OutFile $sdZip
Expand-Archive -Path $sdZip -DestinationPath $SdDir -Force

Write-Host "==> Native Vulkan/CPU inference engines successfully installed into backend/engines/!" -ForegroundColor Green
