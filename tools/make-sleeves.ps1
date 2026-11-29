# Makes the sleeve list the game offers from your own pictures (kept on this computer: assets/sleeves/ is git-ignored).
# Run again after adding pictures:  powershell -ExecutionPolicy Bypass -File tools\make-sleeves.ps1
# Each picture becomes a small 286x400 copy (card shape, centre-cropped) inside assets\sleeves\index.js.
param([string]$From = "D:\Van Card\Sleeves card")
Add-Type -AssemblyName System.Drawing
$root = Split-Path -Parent $PSScriptRoot
$out = Join-Path $root "assets\sleeves"
New-Item -ItemType Directory -Force $out | Out-Null
$w = 286; $h = 400
$codec = [System.Drawing.Imaging.ImageCodecInfo]::GetImageEncoders() | Where-Object { $_.MimeType -eq "image/jpeg" }
$par = New-Object System.Drawing.Imaging.EncoderParameters 1
$par.Param[0] = New-Object System.Drawing.Imaging.EncoderParameter ([System.Drawing.Imaging.Encoder]::Quality), 86L
$items = @()
foreach ($f in Get-ChildItem -Path $From -File | Where-Object { $_.Extension -match '\.(png|jpe?g|bmp|gif)$' } | Sort-Object Name) {
  $src = [System.Drawing.Image]::FromFile($f.FullName)
  $bmp = New-Object System.Drawing.Bitmap $w, $h
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
  $g.Clear([System.Drawing.Color]::White)
  $scale = [Math]::Max($w / $src.Width, $h / $src.Height)
  $dw = $src.Width * $scale; $dh = $src.Height * $scale
  $g.DrawImage($src, [single](($w - $dw) / 2), [single](($h - $dh) / 2), [single]$dw, [single]$dh)
  $ms = New-Object System.IO.MemoryStream
  $bmp.Save($ms, $codec, $par)
  $url = "data:image/jpeg;base64," + [Convert]::ToBase64String($ms.ToArray())
  $name = $f.BaseName -replace '["\\]', ''
  $items += "  { name: ""$name"", url: ""$url"" }"
  $g.Dispose(); $bmp.Dispose(); $src.Dispose(); $ms.Dispose()
}
$js = "// made by tools/make-sleeves.ps1 from your own pictures; git-ignored`nwindow.SLEEVE_FILES = [`n" + ($items -join ",`n") + "`n];`n"
[System.IO.File]::WriteAllText((Join-Path $out "index.js"), $js, (New-Object System.Text.UTF8Encoding $false))
"Sleeves: $($items.Count)  ->  $out\index.js"
