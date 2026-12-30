const cp=require('child_process'),fs=require('fs');const {syncBuiltinESMExports}=require('module')
const L='D:\\slow.log';const w=(s)=>{try{fs.appendFileSync(L,'PROBE '+s+'\n')}catch{}}
const T=(t)=>new Date(t).toISOString().slice(11,23)
const say=(at,kind,f,a,pid)=>{const t=Date.now()-at;if(t>2500)w(T(at)+' +'+t+' '+kind+' '+process.pid+' '+(pid||'')+' '+String(f).slice(-40)+' '+(JSON.stringify(a)||'').slice(0,400))}
for(const n of['spawnSync','execFileSync','execSync']){const r=cp[n];cp[n]=function(f,a,o){const at=Date.now();try{return r.apply(this,arguments)}finally{say(at,n,f,a)}}}
const open=new Map();const P=cp.ChildProcess.prototype,s=P.spawn
P.spawn=function(o){const at=Date.now();const r=s.call(this,o);const me={at,f:o.file,a:o.args,pid:this.pid,told:0,ended:''};open.set(this,me)
const took=Date.now()-at;if(took>1500)w(T(at)+' SLOWSTART '+took+' '+(o.args||[]).join(' ').slice(0,200))
this.on('exit',(c)=>{me.ended=' exited '+c+' at '+T(Date.now())});this.on('close',()=>{open.delete(this);say(at,'async'+me.ended,o.file,o.args,this.pid)});this.on('error',()=>open.delete(this));return r}
setInterval(()=>{for(const m of open.values()){const t=Date.now()-m.at;if(t>8000*(m.told+1)&&m.told<4){m.told++;w(T(Date.now())+' STILL '+t+' pid '+m.pid+m.ended+' '+(m.a||[]).join(' ').slice(0,300));if(m.told===1){try{w('TREE '+cp.spawnSync('powershell',['-NoProfile','-c',"Get-CimInstance Win32_Process|?{$_.Name -match 'git|sh|node|conhost|cmd|srt'}|%{\"$($_.ProcessId)<$($_.ParentProcessId) $($_.Name) $($_.CreationDate.ToString('mm:ss')) $($_.CommandLine.Substring(0,[Math]::Min(150,$_.CommandLine.Length)))\"}"],{encoding:'utf8'}).stdout.replace(/\r?\n/g,'\nPROBE TREE '))}catch{}}}}},2000).unref()
syncBuiltinESMExports()
