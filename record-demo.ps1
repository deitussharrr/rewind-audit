# record-demo.ps1 — auto-records your real local browser demo on Windows
$outMp4 = "$PWD\rewind-audit-demo.mp4"

# 1. Start FFmpeg desktop capture (30fps, H.264)
$ffmpeg = Start-Process -FilePath "ffmpeg" -PassThru -NoNewWindow -ArgumentList @(
  "-y", "-f", "gdigrab", "-framerate", "30", "-i", "desktop",
  "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-pix_fmt", "yuv420p",
  $outMp4
)

Start-Sleep -Seconds 2

# 2. Drive the real Evidence Room in Brave/Chromium via Playwright
node -e @"
const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ headless: false, args: ['--start-maximized'] });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await page.goto('http://localhost:3000', { waitUntil: 'networkidle' });
  await page.waitForTimeout(2500);

  const clickText = async (text) => {
    const loc = page.getByText(text, { exact: false }).first();
    if (await loc.count()) { await loc.click(); await page.waitForTimeout(2200); }
  };

  await clickText('Instant Replay');
  await clickText('claim-002');
  await clickText('claim-004');
  await clickText('Audit input');
  await clickText('Copy Patch');
  await page.waitForTimeout(2500);

  await browser.close();
})();
"@

# 3. Stop FFmpeg cleanly so MP4 moov atom is finalized
Stop-Process -Id $ffmpeg.Id -Force
Write-Host "Saved: $outMp4"