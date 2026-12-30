$old=@{}
while($true){$now=@{};$l=@();foreach($p in Get-Process){$k="$($p.ProcessName)";$now[$k]+=$p.CPU};foreach($k in $now.Keys){$d=$now[$k]-$old[$k];if($d -gt 1.0){$l+=("{0}={1:n1}" -f $k,$d)}}
$c=(Get-Counter '\PhysicalDisk(_Total)\Avg. Disk Queue Length','\PhysicalDisk(_Total)\Disk Transfers/sec' -EA 0).CounterSamples|%{"{0:n1}" -f $_.CookedValue}
$io=Get-CimInstance Win32_PerfFormattedData_PerfProc_Process|?{$_.Name -ne '_Total' -and $_.IOOtherOperationsPersec+$_.IODataOperationsPersec -gt 800}|sort -d IODataBytesPersec|select -f 5|%{"$($_.Name):$([int]($_.IODataBytesPersec/1kb))k/$($_.IOOtherOperationsPersec)"}
Add-Content D:\top.log ("TOP "+(Get-Date).ToUniversalTime().ToString("HH:mm:ss")+" disk "+($c -join '/')+" "+($l -join ' ')+' IO '+($io -join ' '));$old=$now;Start-Sleep 2}
