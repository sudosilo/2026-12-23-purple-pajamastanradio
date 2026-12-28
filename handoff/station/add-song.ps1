# ORANGE PHONE EDIT: sends one finished mix and its layers from Downloads to the station. Safe to run again.
# -Title "Vishnu" -Version 3 finds "Vishnu full mix 3.mp3" and "Vishnu layers 3.zip", in Downloads or in the folder "Vishnu full mix". -Old "Vishnu2.mp3" takes that station file off.
param([Parameter(Mandatory=$true)][string]$Title, [int]$Version = 1, [string]$Old = '')
Set-Location $PSScriptRoot
$out = Join-Path $PSScriptRoot 'frankenfurter-add-song.txt'
"STARTED $(Get-Date)" | Out-File $out
function Say($t) { Write-Host $t; $t | Out-File $out -Append }
$opt = @('-o','BatchMode=yes','-o','ConnectTimeout=20','-o','ServerAliveInterval=15','-o','ServerAliveCountMax=4')
$store = '/srv/music/layers'; $run = 'bash /opt/apps/pajamastanradio/handoff/station/add-song.sh'
$full = "$Title full mix $Version"; $plain = $full -replace '[^A-Za-z0-9]', ''
function Find($name) { foreach ($p in $name, "$Title full mix/$name") { if (Test-Path -LiteralPath $p) { return $p } }; Say "NOT FOUND $name"; exit 1 }
function Md5($f) { (Get-FileHash -Algorithm MD5 -LiteralPath $f).Hash.ToLower() }
function Send($file, $name, $want) {
  for ($i = 1; $i -le 20; $i++) {
    $have = (ssh -n @opt frankenfurter "mkdir -p $store; test -e $store/$name && md5sum $store/$name || echo none") -join ' '
    if ($have -like "$want*") { Say "THERE $name"; return }
    if ($LASTEXITCODE -eq 0) { Say "SENDING $name $(Get-Date -Format T)"; scp @opt $file "frankenfurter:$store/$name" }
    if ($LASTEXITCODE -ne 0) { Say "STOPPED PARTWAY, trying again $(Get-Date -Format T)"; Start-Sleep 15 }
  }
  Say "DID NOT GO $name"; exit 1
}
$mp3 = Find "$full.mp3"; $zip = Find "$Title layers $Version.zip"; $m = Md5 $mp3; $z = Md5 $zip
ssh -n @opt frankenfurter "cd /opt/apps/pajamastanradio; git -c safe.directory=* pull -q --ff-only origin main 2> /dev/null || { d=`$(mktemp -d); git clone -q --depth 1 https://github.com/sudosilo/2026-12-23-purple-pajamastanradio `$d && cp -r `$d/handoff .; rm -rf `$d; }; chmod -R a+rX /opt/apps/pajamastanradio; ls /opt/apps/pajamastanradio/handoff/station/add-song.sh" | ForEach-Object { Say $_ }
Send $mp3 "$plain.mp3" $m
$r = @(ssh -n @opt frankenfurter "$run song '$full' '$plain.mp3' $m '$Old'" | ForEach-Object { Say $_; $_ })
if (-not ($r -like 'ON *')) { exit 1 }
Send $zip "$plain.zip" $z
ssh -n @opt frankenfurter "setsid nohup $run layers '$full' '$plain.zip' $z > /dev/null 2>&1 < /dev/null &"
Say 'EVERYTHING IS SENT. The server cuts the layers by itself now. This prints END when done'
$seen = 0
for ($i = 0; $i -lt 180; $i++) { Start-Sleep 10; $log = @(ssh -n @opt frankenfurter "cat $store/add-song.log"); while ($seen -lt $log.Count) { Say $log[$seen]; $seen++ }; if ($log -contains 'END') { break } }
