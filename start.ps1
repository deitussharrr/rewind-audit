#Requires -Version 5.1
$ErrorActionPreference = "Stop"

$Root = $PSScriptRoot
Set-Location $Root

if (-not (Test-Path ".env")) {
    Copy-Item ".env.example" ".env"
    Write-Host "[RewindAudit] Created .env from .env.example"
}

$VenvPython = Join-Path $Root ".venv\Scripts\python.exe"
if (Test-Path $VenvPython) {
    $BackendExe = $VenvPython
    $BackendArgs = @("-m", "uvicorn", "backend.main:app", "--reload", "--port", "8000")
} else {
    $BackendExe = "uvicorn"
    $BackendArgs = @("backend.main:app", "--reload", "--port", "8000")
}

$NpmExe = if (Get-Command "npm.cmd" -ErrorAction SilentlyContinue) { "npm.cmd" } else { "npm" }

Write-Host "[RewindAudit] Starting backend on http://localhost:8000 ..."
$BackendProc = Start-Process -FilePath $BackendExe -ArgumentList $BackendArgs -WorkingDirectory $Root -NoNewWindow -PassThru

Write-Host "[RewindAudit] Starting frontend on http://localhost:3000 ..."
$FrontendProc = Start-Process -FilePath $NpmExe -ArgumentList @("--prefix", "frontend", "run", "dev") -WorkingDirectory $Root -NoNewWindow -PassThru

try {
    $HealthUrl = "http://localhost:8000/health"
    $Ready = $false
    for ($i = 0; $i -lt 30; $i++) {
        if ($BackendProc.HasExited) {
            throw "Backend process exited unexpectedly with code $($BackendProc.ExitCode)."
        }
        try {
            $resp = Invoke-WebRequest -Uri $HealthUrl -UseBasicParsing -TimeoutSec 2
            if ($resp.StatusCode -eq 200) {
                $Ready = $true
                break
            }
        } catch {
            Start-Sleep -Milliseconds 500
        }
    }

    if (-not $Ready) {
        throw "Timed out waiting for $HealthUrl"
    }

    Write-Host ""
    Write-Host "[RewindAudit] Ready!" -ForegroundColor Green
    Write-Host "  Frontend : http://localhost:3000"
    Write-Host "  Backend  : http://localhost:8000/health"
    Write-Host "  API Docs : http://localhost:8000/docs"
    Write-Host ""
    Write-Host "Press Ctrl+C to stop both services."

    while (-not $BackendProc.HasExited -and -not $FrontendProc.HasExited) {
        Start-Sleep -Seconds 1
    }
} finally {
    foreach ($proc in @($FrontendProc, $BackendProc)) {
        if ($null -ne $proc -and -not $proc.HasExited) {
            try {
                & taskkill /T /F /PID $proc.Id 2>&1 | Out-Null
            } catch {
                Stop-Process -Id $proc.Id -Force -ErrorAction SilentlyContinue
            }
        }
    }
    Write-Host "[RewindAudit] Stopped."
}
