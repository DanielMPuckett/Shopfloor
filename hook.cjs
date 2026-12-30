const cp=require('child_process'),fs=require('fs');const {syncBuiltinESMExports}=require('module')
const L='D:\\slow.log';const say=(at,kind,f,a)=>{const t=Date.now()-at;if(t>2500)try{fs.appendFileSync(L,'PROBE '+new Date(at).toISOString().slice(11,23)+' +'+t+' '+kind+' '+process.pid+' '+String(f).slice(-40)+' '+(JSON.stringify(a)||'').slice(0,500)+'\n')}catch{}}
for(const n of['spawnSync','execFileSync','execSync']){const r=cp[n];cp[n]=function(f,a,o){const at=Date.now();try{return r.apply(this,arguments)}finally{say(at,n,f,a)}}}
const s=cp.spawn;cp.spawn=function(f,a){const at=Date.now();const c=s.apply(this,arguments);c.on('close',()=>say(at,'spawn',f,a));return c}
syncBuiltinESMExports()
