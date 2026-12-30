// ---------------------------------------------------------------------------
// The only parts that run with an administrator's rights, on macOS and Windows.
// They stay short, so that a person can read what they allow.
// ---------------------------------------------------------------------------

/**
 * Arguments: card, person's number, file, log, a file that is there while it may go on, seconds, filter.
 * tcpdump is the only thing that has the rights. Both files are written as the person.
 */
export const MAC_SCRIPT = `
as_person() { /usr/bin/sudo -u "#$1" /bin/sh -c 'cat > "$0"' "$2"; }
/usr/sbin/tcpdump -i "$1" -U -w - \${7:+"$7"} > >(as_person "$2" "$3") 2> >(as_person "$2" "$4") & recorder=$!
end=$((SECONDS + $6 + 5))
while kill -0 $recorder 2>/dev/null && [ -e "$5" ] && [ $SECONDS -lt $end ]; do sleep 0.2; done
kill -INT $recorder 2>/dev/null
wait $recorder
`

export interface WindowsRecording {
  card: string
  /** Made by the script, for the recording. */
  folder: string
  seconds: number
  address?: string
  /** It records for as long as this file is there. */
  goes: string
  /** It keeps the recording for as long as this file is there. */
  needed: string
  /** Who may read the recording. */
  person: string
}

const text = (value: string): string => `'${value.replace(/['‘’‚‛]/g, '$&$&')}'`

/**
 * One card and not all of them: Windows shows a packet once for each layer it
 * passes, and it would look as if it had been sent more than once.
 */
export const windowsScript = ({ card, folder, seconds, address, goes, needed, person }: WindowsRecording): string => `
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$folder = ${text(folder)}
$monitor = Join-Path $env:SystemRoot 'System32\\pktmon.exe'
function Run { $said = & $monitor @args 2>&1 | Out-String; if ($LASTEXITCODE -ne 0) { throw $said.Trim() }; $said }
New-Item -ItemType Directory -Path $folder | Out-Null
& (Join-Path $env:SystemRoot 'System32\\icacls.exe') $folder /inheritance:r /grant:r '*S-1-5-32-544:(OI)(CI)F' ${text(`*${person}:(OI)(CI)RX`)} | Out-Null
$began = $false
$filtered = $false
try {
  $number = (Get-NetAdapter -Name ${text(card)}).ifIndex
  $listed = @([regex]::Matches((Run list), '(?m)^\\s*(\\d+)\\s+(?:[0-9A-Fa-f]{2}-){5}') | ForEach-Object { [int]$_.Groups[1].Value })
  $parts = (Run list --json | ConvertFrom-Json) | ForEach-Object { $_.Components } | Where-Object { $_.Properties | Where-Object { $_.Name -eq 'ifIndex' -and $_.Value -eq $number } }
  $part = @($parts | ForEach-Object { [int]$_.Id } | Where-Object { $listed -contains $_ } | Select-Object -Unique)[0]
  if ($null -eq $part) { throw 'Packet Monitor does not know this card.' }
  if ((Run filter list) -match '(?m)^\\s*\\d+\\s') { throw 'Packet Monitor has filters of another program. "pktmon filter remove" removes them.' }
  ${address != null ? `Run filter add Shopfloor -i ${text(address)} | Out-Null; $filtered = $true` : ''}
  Run start --capture --comp $part --pkt-size 0 --file-name "$folder\\recording.etl" --file-size 1000 | Out-Null
  $began = $true
  New-Item "$folder\\started" | Out-Null
  $end = (Get-Date).AddSeconds(${seconds + 5})
  while ((Test-Path -LiteralPath ${text(goes)}) -and (Get-Date) -lt $end) { Start-Sleep -Milliseconds 100 }
  Run stop | Out-Null
  $began = $false
  Run etl2pcap "$folder\\recording.etl" --out "$folder\\recording.pcapng" | Out-Null
  New-Item "$folder\\done" | Out-Null
} catch {
  Set-Content -Path "$folder\\problem.part" -Value "$_" -Encoding UTF8
  Rename-Item "$folder\\problem.part" 'problem.txt'
} finally {
  if ($began) { & $monitor stop | Out-Null }
  if ($filtered) { & $monitor filter remove | Out-Null }
  $end = (Get-Date).AddMinutes(5)
  while ((Test-Path -LiteralPath ${text(needed)}) -and (Get-Date) -lt $end) { Start-Sleep -Milliseconds 100 }
  Remove-Item -LiteralPath $folder -Recurse -Force
}
`

const encoded = (script: string): string => Buffer.from(script, 'utf16le').toString('base64')

/** Asks Windows to run it as an administrator. It ends with 3 when the person says no. */
export const windowsAsk = (script: string): string =>
  encoded(`try { Start-Process -FilePath "$env:SystemRoot\\System32\\WindowsPowerShell\\v1.0\\powershell.exe" -Verb RunAs -Wait -WindowStyle Hidden -ArgumentList '-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-EncodedCommand','${encoded(script)}' } catch { exit 3 }`)
