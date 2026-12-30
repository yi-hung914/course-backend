$ErrorActionPreference = 'Stop'
if (-not $env:TEST_EMAIL -or -not $env:TEST_PASSWORD) {
  throw 'Set TEST_EMAIL and TEST_PASSWORD for a local test account.'
}
$base = 'http://127.0.0.1:3000/api'
$session = New-Object Microsoft.PowerShell.Commands.WebRequestSession
$body = @{ email = $env:TEST_EMAIL; password = $env:TEST_PASSWORD } | ConvertTo-Json
try {
  $null = Invoke-RestMethod -Method Post -Uri "$base/auth/login" -Body $body -ContentType 'application/json' -WebSession $session
  $refresh = Invoke-RestMethod -Method Post -Uri "$base/auth/refresh" -WebSession $session
  if (-not $refresh.accessToken) { throw 'Missing access token.' }
  $headers = @{ Authorization = "Bearer $($refresh.accessToken)" }
  $null = Invoke-RestMethod -Method Get -Uri "$base/planner" -Headers $headers -WebSession $session
  Write-Host 'Login, refresh and planner requests completed.'
} catch {
  throw 'Local authentication test failed. Check the local server and test account.'
}
