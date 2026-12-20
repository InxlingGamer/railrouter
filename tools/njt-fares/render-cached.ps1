# Optional local visual QA, offline. Windows' built-in PDF renderer; no downloads.
param([string]$UrlPattern = '.', [int]$PageNumber = 0, [int]$Width = 1584)
Add-Type -AssemblyName System.Runtime.WindowsRuntime
[Windows.Data.Pdf.PdfDocument,Windows.Data.Pdf,ContentType=WindowsRuntime] | Out-Null
[Windows.Storage.StorageFile,Windows.Storage,ContentType=WindowsRuntime] | Out-Null
[Windows.Storage.Streams.InMemoryRandomAccessStream,Windows.Storage.Streams,ContentType=WindowsRuntime] | Out-Null
$taskMethod = [System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
  $_.Name -eq 'AsTask' -and $_.IsGenericMethod -and $_.GetParameters().Count -eq 1 -and
  $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'
} | Select-Object -First 1
$actionMethod = [System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
  $_.Name -eq 'AsTask' -and -not $_.IsGenericMethod -and $_.GetParameters().Count -eq 1 -and
  $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncAction'
} | Select-Object -First 1
function Await-PdfOperation($operation, $resultType) {
  $task = $taskMethod.MakeGenericMethod($resultType).Invoke($null, @($operation))
  $task.Wait()
  return $task.Result
}
Get-ChildItem -LiteralPath 'data/njt-fares' -Filter '*.json' | Where-Object { $_.Name -notmatch 'STOP|text|layout' } | ForEach-Object {
  $record = Get-Content -Raw -LiteralPath $_.FullName | ConvertFrom-Json
  if ($record.status -ne 200 -or $record.contentType -ne 'application/pdf') { return }
  if ($record.url -notmatch $UrlPattern) { return }
  $inputPath = [System.IO.Path]::ChangeExtension($_.FullName, '.bin')
  $file = Await-PdfOperation ([Windows.Storage.StorageFile]::GetFileFromPathAsync($inputPath)) ([Windows.Storage.StorageFile])
  $pdf = Await-PdfOperation ([Windows.Data.Pdf.PdfDocument]::LoadFromFileAsync($file)) ([Windows.Data.Pdf.PdfDocument])
  for ($pageIndex = 0; $pageIndex -lt $pdf.PageCount; $pageIndex++) {
    if ($PageNumber -gt 0 -and $pageIndex -ne $PageNumber - 1) { continue }
    $page = $pdf.GetPage($pageIndex)
    $stream = New-Object Windows.Storage.Streams.InMemoryRandomAccessStream
    $options = New-Object Windows.Data.Pdf.PdfPageRenderOptions
    $options.DestinationWidth = $Width
    $task = $actionMethod.Invoke($null, @($page.RenderToStreamAsync($stream, $options)))
    $task.Wait()
    $stream.Seek(0)
    $readStream = [System.IO.WindowsRuntimeStreamExtensions]::AsStreamForRead($stream)
    $outputPath = $inputPath + ".page-$pageIndex.png"
    $output = [System.IO.File]::Create($outputPath)
    $readStream.CopyTo($output)
    $output.Dispose(); $readStream.Dispose(); $page.Dispose()
    Write-Output $outputPath
  }
}
