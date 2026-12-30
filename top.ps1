$old=@{}
while($true){$now=@{};$l=@();foreach($p in Get-Process){$k="$($p.ProcessName)";$now[$k]+=$p.CPU};foreach($k in $now.Keys){$d=$now[$k]-$old[$k];if($d -gt 1.0){$l+=("{0}={1:n1}" -f $k,$d)}}
$c=(Get-Counter '\PhysicalDisk(_Total)\Avg. Disk Queue Length','\PhysicalDisk(_Total)\Disk Transfers/sec' -EA 0).CounterSamples|%{"{0:n1}" -f $_.CookedValue}
Add-Content D:\top.log ("TOP "+(Get-Date).ToUniversalTime().ToString("HH:mm:ss")+" disk "+($c -join '/')+" "+($l -join ' '));$old=$now;Start-Sleep 2}
