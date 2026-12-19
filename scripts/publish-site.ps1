# Run from the repository root in Windows PowerShell.
$ErrorActionPreference = 'Stop'
$awsArgs = @('--profile','hackathon','--region','ap-southeast-2','--no-cli-pager')
npm.cmd run build
if ($LASTEXITCODE) { throw 'Build failed' }
New-Item -ItemType Directory -Force .aws-sam | Out-Null
$appId='d7k869l2pzuqi'
$zip = Join-Path $PWD '.aws-sam/site.zip'
tar.exe -a -cf $zip -C dist index.html assets rail.svg finland.svg push-sw.js
if ($LASTEXITCODE) {throw 'Packaging failed'}
tar.exe -tf $zip
$job = aws @awsArgs amplify create-deployment --app-id $appId --branch-name main --output json | ConvertFrom-Json
if (!$job.zipUploadUrl) {throw 'No upload URL'}
curl.exe --silent --show-error --fail -T $zip $job.zipUploadUrl
if ($LASTEXITCODE) {throw 'Upload failed'}
aws @awsArgs amplify start-deployment --app-id $appId --branch-name main --job-id $job.jobId --query 'jobSummary.[jobId,status]'
if ($LASTEXITCODE) { throw 'Deployment failed to start' }
for ($i = 0; $i -lt 60; $i++) {
    Start-Sleep -Seconds 5
    $status = aws @awsArgs amplify get-job --app-id $appId --branch-name main --job-id $job.jobId --query job.summary.status --output text
    if ($LASTEXITCODE) { throw 'Could not check deployment' }
    if ($status -eq 'SUCCEED') {
        Write-Output 'https://main.d7k869l2pzuqi.amplifyapp.com/'
        return
    }
    if ($status -in 'FAILED','CANCELLED') { throw "Amplify job $($job.jobId) ended with $status" }
}
throw "Check Amplify job $($job.jobId) before retrying."
