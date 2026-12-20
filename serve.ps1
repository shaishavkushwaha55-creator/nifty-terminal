# NIFTY Terminal - local web server (Windows PowerShell 5.1 or later, no admin rights, no Node.js).
# Serves the "dist" folder at http://localhost:51800/ on THIS computer only, then opens the browser.
# The fixed address matters: Google sign-in (Release 2) will be registered for exactly this address.
# Close this window to stop the terminal.

$ErrorActionPreference = 'Stop'
$Port = 51800
$Root = Join-Path $PSScriptRoot 'dist'
$Url  = "http://localhost:$Port/"

if (-not (Test-Path (Join-Path $Root 'index.html'))) {
    Write-Host "dist\index.html was not found next to this script." -ForegroundColor Red
    exit 2
}

# Already running? Then just open the browser.
$probe = New-Object System.Net.Sockets.TcpClient
try {
    $probe.Connect('127.0.0.1', $Port)
    $probe.Close()
    Write-Host "NIFTY Terminal is already running. Opening $Url"
    Start-Process $Url
    exit 0
} catch { $probe.Close() }

$Mime = @{
    '.html' = 'text/html; charset=utf-8'; '.js' = 'text/javascript; charset=utf-8'; '.mjs' = 'text/javascript; charset=utf-8'
    '.css' = 'text/css; charset=utf-8'; '.json' = 'application/json; charset=utf-8'; '.svg' = 'image/svg+xml'
    '.png' = 'image/png'; '.jpg' = 'image/jpeg'; '.ico' = 'image/x-icon'; '.woff2' = 'font/woff2'
    '.txt' = 'text/plain; charset=utf-8'; '.map' = 'application/json; charset=utf-8'
}

$Listener = New-Object System.Net.HttpListener
$Listener.Prefixes.Add($Url)
try {
    $Listener.Start()
} catch {
    Write-Host "Could not start the local server on $Url" -ForegroundColor Red
    Write-Host $_.Exception.Message
    exit 1
}

$RootFull = [System.IO.Path]::GetFullPath($Root)
Write-Host ""
Write-Host "  NIFTY Terminal is running at $Url" -ForegroundColor Green
Write-Host "  Only this computer can open it. Keep this window open while you use the terminal."
Write-Host "  To stop: close this window."
Write-Host ""
Start-Process $Url

try {
    while ($Listener.IsListening) {
        $task = $Listener.GetContextAsync()
        while (-not $task.AsyncWaitHandle.WaitOne(500)) { }
        $ctx = $task.GetAwaiter().GetResult()
        $res = $ctx.Response
        try {
            $path = [System.Uri]::UnescapeDataString($ctx.Request.Url.AbsolutePath)
            if ($path -eq '/' -or $path -eq '') { $path = '/index.html' }
            $file = [System.IO.Path]::GetFullPath((Join-Path $RootFull ($path.TrimStart('/') -replace '/', '\')))
            $res.Headers.Add('Cache-Control', 'no-store')
            $res.Headers.Add('X-Content-Type-Options', 'nosniff')
            if (-not $file.StartsWith($RootFull, [System.StringComparison]::OrdinalIgnoreCase) -or -not (Test-Path $file -PathType Leaf)) {
                $res.StatusCode = 404
                $bytes = [System.Text.Encoding]::UTF8.GetBytes('Not found')
                $res.ContentType = 'text/plain; charset=utf-8'
            } else {
                $ext = [System.IO.Path]::GetExtension($file).ToLowerInvariant()
                $res.ContentType = $(if ($Mime.ContainsKey($ext)) { $Mime[$ext] } else { 'application/octet-stream' })
                $bytes = [System.IO.File]::ReadAllBytes($file)
            }
            $res.ContentLength64 = $bytes.Length
            if ($ctx.Request.HttpMethod -ne 'HEAD') { $res.OutputStream.Write($bytes, 0, $bytes.Length) }
        } catch {
            try { $res.StatusCode = 500 } catch { }
        } finally {
            try { $res.OutputStream.Close() } catch { }
        }
    }
} finally {
    $Listener.Stop()
    $Listener.Close()
}
