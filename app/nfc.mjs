// Device requests use RSA signatures; browser requests retain platform staff auth.
const response=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store'}});
const utf=new TextEncoder();
const digest=async text=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',utf.encode(text)))).map(x=>x.toString(16).padStart(2,'0')).join('');
const decode=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
const uuid=s=>typeof s==='string'&&/^[a-f0-9-]{36}$/i.test(s);
const cardId=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
async function body(req){const raw=await req.text();if(raw.length>16000)throw Error('Request too large.');return JSON.parse(raw)}
export async function nfcStaff(req,db,actor){
 const url=new URL(req.url),now=new Date().toISOString();
 if(req.method==='GET'){
  const [devices,jobs,events]=await Promise.all([
   db.prepare('SELECT id,name,active,enabled,last_seen,reader_status FROM nfc_devices ORDER BY created').all(),
   db.prepare("SELECT j.id,j.device,j.member,j.status,j.expires,j.result,m.name FROM nfc_jobs j JOIN members m ON m.id=j.member WHERE j.created>? ORDER BY j.created DESC LIMIT 10").bind(new Date(Date.now()-3600000).toISOString()).all(),
   db.prepare('SELECT id,device,result,time FROM nfc_events WHERE time>? ORDER BY time DESC,id DESC LIMIT 1').bind(new Date(Date.now()-15000).toISOString()).all()]);
  return response({devices:devices.results,jobs:jobs.results,event:events.results[0]?{...events.results[0],result:JSON.parse(events.results[0].result)}:null});
 }
 if(req.method!=='POST'||req.headers.get('Origin')!==url.origin)return response({error:'Same-origin POST required.'},403);
 if(actor.role!=='owner')return response({error:'Owner permission required.'},403);
 try{
  const b=await body(req),q=(s,...v)=>db.prepare(s).bind(...v);
  if(b.action==='register'){
   if(!uuid(b.id)||b.publicKey?.kty!=='RSA'||b.publicKey?.e!=='AQAB'||b.publicKey?.d||typeof b.publicKey?.n!=='string'||b.publicKey.n.length<342||b.publicKey.n.length>700)throw Error('Invalid reader registration file.');
   await crypto.subtle.importKey('jwk',b.publicKey,{name:'RSASSA-PKCS1-v1_5',hash:'SHA-256'},false,['verify']);
   const existing=await q('SELECT public_key FROM nfc_devices WHERE id=?',b.id).first();
   if(existing&&existing.public_key!==JSON.stringify(b.publicKey))throw Error('Station key mismatch.');
   await db.batch([q('INSERT OR IGNORE INTO nfc_devices(id,name,public_key,created) VALUES(?,?,?,?)',b.id,'WePrint Windows counter',JSON.stringify(b.publicKey),now),q('INSERT INTO audit VALUES(?,?,?,?,?,?)',crypto.randomUUID(),'live',actor.email,'nfc_register',JSON.stringify({device:b.id}),now)]);
  }else if(b.action==='enroll'){
   if(!uuid(b.id)||!uuid(b.member))throw Error('Choose a station and member.');
   const d=await q('SELECT * FROM nfc_devices WHERE id=? AND active=1',b.id).first();
   const m=await q("SELECT * FROM members WHERE id=? AND space='live' AND status='Active'",b.member).first();
   if(!d||!m)throw Error('Active station and member required.');
   if(!d.last_seen||Date.now()-Date.parse(d.last_seen)>20000)throw Error('Start the Windows reader companion first.');
   await db.batch([q("UPDATE nfc_jobs SET status='expired' WHERE device=? AND status='pending' AND expires<?",b.id,now),q("INSERT INTO nfc_jobs(id,device,member,expires,created) VALUES(?,?,?,?,?)",crypto.randomUUID(),b.id,b.member,new Date(Date.now()+120000).toISOString(),now),q('INSERT INTO audit VALUES(?,?,?,?,?,?)',crypto.randomUUID(),'live',actor.email,'nfc_enroll_requested',JSON.stringify({member:b.member,device:b.id}),now)]);
  }else if(b.action==='enabled'){
   if(!uuid(b.id)||typeof b.enabled!=='boolean')throw Error('Invalid station.');
   await db.batch([q('UPDATE nfc_devices SET enabled=? WHERE id=? AND active=1',b.enabled?1:0,b.id),q('INSERT INTO audit VALUES(?,?,?,?,?,?)',crypto.randomUUID(),'live',actor.email,'nfc_rewards_enabled',JSON.stringify({device:b.id,enabled:b.enabled}),now)]);
  }else if(b.action==='cancel'){
   await q("UPDATE nfc_jobs SET status='cancelled' WHERE id=? AND status='pending'",b.id).run();
  }else if(b.action==='revoke'){
   await db.batch([q('UPDATE nfc_devices SET active=0,enabled=0 WHERE id=?',b.id),q("UPDATE nfc_jobs SET status='cancelled' WHERE device=? AND status='pending'",b.id),q('INSERT INTO audit VALUES(?,?,?,?,?,?)',crypto.randomUUID(),'live',actor.email,'nfc_device_revoked',JSON.stringify({device:b.id}),now)]);
  }else throw Error('Unknown NFC operation.');
  return response({ok:true});
 }catch(e){return response({error:/UNIQUE.*nfc_jobs/.test(String(e))?'An enrollment is already pending. Finish or cancel it first.':String(e.message)},400)}
}
export async function nfcDevice(req,db){
 if(req.method!=='POST')return response({error:'POST required.'},405);
 try{
  const envelope=await body(req);
  if(typeof envelope.payload!=='string'||typeof envelope.signature!=='string')return response({error:'Signed request required.'},401);
  const p=JSON.parse(envelope.payload);
  if(!uuid(p.device)||!uuid(p.id)||!Number.isFinite(p.ts)||Math.abs(Date.now()-p.ts)>60000)return response({error:'Invalid or expired request.'},401);
  const q=(s,...v)=>db.prepare(s).bind(...v),device=await q('SELECT * FROM nfc_devices WHERE id=? AND active=1',p.device).first();
  if(!device)return response({error:'Register this station in Program settings.'},403);
  const publicKey=await crypto.subtle.importKey('jwk',JSON.parse(device.public_key),{name:'RSASSA-PKCS1-v1_5',hash:'SHA-256'},false,['verify']);
  if(!await crypto.subtle.verify('RSASSA-PKCS1-v1_5',publicKey,decode(envelope.signature),utf.encode(envelope.payload)))return response({error:'Signature rejected.'},401);
  const now=new Date().toISOString(),b=p.body||{},hash=await digest(JSON.stringify({action:p.action,body:b}));
  const prior=await q('SELECT * FROM nfc_events WHERE id=?',p.id).first();
  if(prior)return prior.device===p.device&&prior.hash===hash?response(JSON.parse(prior.result)):response({error:'Request identifier conflict.'},409);
  if(p.action==='poll'){
   await db.batch([q('UPDATE nfc_devices SET last_seen=?,reader_status=? WHERE id=?',now,String(b.status||'Connected').slice(0,160),p.device),q("UPDATE nfc_jobs SET status='expired' WHERE device=? AND status='pending' AND expires<?",p.device,now)]);
   const job=await q("SELECT id,member FROM nfc_jobs WHERE device=? AND status='pending' AND expires>? ORDER BY created LIMIT 1",p.device,now).first();
   return response({enabled:!!device.enabled,job});
  }
  const event=r=>q('INSERT INTO nfc_events(id,device,hash,result,time) VALUES(?,?,?,?,?)',p.id,p.device,hash,JSON.stringify(r),now);
  if(p.action==='enrolled'){
   const job=await q("SELECT * FROM nfc_jobs WHERE id=? AND device=? AND status='pending' AND expires>?",b.job,p.device,now).first();
   if(!job)return response({error:'Enrollment expired or cancelled. Start enrollment again.'},409);
   if(!cardId(b.card))return response({error:'Invalid authenticated card.'},400);
   const result={status:'enrolled',member:job.member,card:b.card,job:b.job,message:'Card enrolled. Remove it before the first visit.'};
   await db.batch([
    q("UPDATE members SET card=? WHERE id=? AND space='live' AND status='Active' AND EXISTS(SELECT 1 FROM nfc_jobs WHERE id=? AND status='pending' AND expires>?)",b.card,job.member,b.job,now),
    q("UPDATE nfc_jobs SET status='complete',result='Card enrolled' WHERE id=? AND status='pending'",b.job),event(result),
    q('INSERT INTO audit VALUES(?,?,?,?,?,?)',crypto.randomUUID(),'live','NFC:'+p.device,'nfc_enrolled',JSON.stringify({member:job.member,card:b.card,job:b.job}),now)]);
   return response(result);
  }
  if(p.action==='enroll_error'){
   const result={status:'error',message:String(b.message||'Enrollment failed.').slice(0,160)};
   await db.batch([q("UPDATE nfc_jobs SET status='failed',result=? WHERE id=? AND device=? AND status='pending'",result.message,b.job,p.device),event(result)]);return response(result);
  }
  if(p.action!=='tap'||!cardId(b.card))return response({error:'Invalid tap.'},400);
  if(!Number.isFinite(b.observedAt)||Date.now()-b.observedAt>120000||b.observedAt>Date.now()+60000)return response({error:'Tap expired. Remove the card and tap again while connected.'},409);
  if(!device.enabled)return response({status:'paused',message:'Reward awards are paused.'});
  const member=await q("SELECT * FROM members WHERE card=? AND space='live'",b.card).first();
  if(!member||member.status!=='Active'){
   const result={status:'error',message:!member?'Card not enrolled. Please ask a staff member.':'This membership is inactive. Please ask a staff member.'};await event(result).run();return response(result);
  }
  const policy=await q("SELECT * FROM policies WHERE space='live'").first()||{zone:'America/New_York',version:1};
  const day=new Intl.DateTimeFormat('en-CA',{timeZone:policy.zone,year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
  const limit={status:'limit',member:member.id,name:member.name.split(' ')[0],message:'You’ve reached today’s reward limit. Come back tomorrow!'};
  if(await q("SELECT id FROM ledger WHERE member=? AND day=?",member.id,day).first()){await event(limit).run();return response(limit)}
  const points=member.tier==='VIP'?20:10;
  const result={status:'reward',member:member.id,card:b.card,name:member.name.split(' ')[0],tier:member.tier,points};
  try{
   await db.batch([event(result),q("INSERT INTO ledger(id,space,member,name,type,points,time,actor,day,policy_version,request_key) VALUES(?,'live',? ,?,'Visit reward',?,?,?,?,?,?)",crypto.randomUUID(),member.id,member.name,points,now,'NFC:'+p.device,day,policy.version,p.id),q('INSERT INTO audit VALUES(?,?,?,?,?,?)',crypto.randomUUID(),'live','NFC:'+p.device,'nfc_visit',JSON.stringify({member:member.id,points}),now)]);
  }catch(e){
   const old=await q('SELECT * FROM nfc_events WHERE id=?',p.id).first();if(old&&old.device===p.device&&old.hash===hash)return response(JSON.parse(old.result));
   if(/UNIQUE.*ledger.member/.test(String(e))){await event(limit).run();return response(limit)}
   throw e;
  }
  return response(result);
 }catch(e){console.error('NFC operation failed',String(e.message));return response({error:'NFC request could not be completed. Retry the same request.'},500)}
}
