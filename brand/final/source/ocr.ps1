# Reading test, part 2: Windows OCR (English and Russian if installed) on the PNGs of ocr-render.mjs.
# powershell -File brand/final/source/ocr.ps1 -Dir DIR -Out result.csv
param([string]$Dir, [string]$Out)
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$null = [Windows.Storage.StorageFile, Windows.Storage, ContentType = WindowsRuntime]
$null = [Windows.Globalization.Language, Windows.Foundation, ContentType = WindowsRuntime]
$null = [Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType = WindowsRuntime]
$null = [Windows.Graphics.Imaging.BitmapDecoder, Windows.Graphics, ContentType = WindowsRuntime]
$asTask = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' })[0]
function Wait-Op($op, $type) { $t = $asTask.MakeGenericMethod($type).Invoke($null, @($op)); $t.Wait() | Out-Null; $t.Result }
$engines = @{}
foreach ($l in 'en-US', 'ru-RU') { $e = [Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage([Windows.Globalization.Language]::new($l)); if ($e) { $engines[$l] = $e } }
$rows = foreach ($f in Get-ChildItem $Dir -Filter *.png) {
  $file = Wait-Op ([Windows.Storage.StorageFile]::GetFileFromPathAsync($f.FullName)) ([Windows.Storage.StorageFile])
  $s = Wait-Op ($file.OpenAsync([Windows.Storage.FileAccessMode]::Read)) ([Windows.Storage.Streams.IRandomAccessStream])
  $d = Wait-Op ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($s)) ([Windows.Graphics.Imaging.BitmapDecoder])
  $b = Wait-Op ($d.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])
  foreach ($l in $engines.Keys) { $r = Wait-Op ($engines[$l].RecognizeAsync($b)) ([Windows.Media.Ocr.OcrResult]); [pscustomobject]@{ word = $f.BaseName.Split('_')[0]; file = $f.BaseName; lang = $l; text = $r.Text } }
  $s.Dispose()
}
$rows | Export-Csv $Out -NoTypeInformation -Encoding UTF8
