const el=id=>document.getElementById(id);
let resetTimer,noticeTimer;
function showDisplay(state='idle',name='friend'){
  clearTimeout(resetTimer);
  const scene=el('scene'),success=state==='regular'||state==='vip',limit=state==='limit';
  scene.className='scene '+(success?'success':limit?'limit':'');
  scene.style.animation='none';void scene.offsetWidth;scene.style.animation='';
  el('symbol').textContent=success?'✓':limit?'!':')))';
  el('eyebrow').textContent=success?(state==='vip'?'A LITTLE EXTRA FOR OUR VIP':'THANK YOU FOR COMING BACK'):limit?'ONE REWARD PER DAY':'A LITTLE LOYALTY. A LOT OF LOVE.';
  const title=el('title');title.replaceChildren();
  if(success){title.append('Welcome,',document.createElement('br'));const em=document.createElement('em');em.textContent=(name.trim()||'friend').slice(0,40)+'!';title.append(em)}
  else if(limit){title.textContent='You’ve reached today’s reward limit.'}
  else{title.append('Good to see',document.createElement('br'));const em=document.createElement('em');em.textContent='you again.';title.append(em)}
  el('message').textContent=success?'A little thank-you for your visit.':limit?'You’ve already earned your reward today. Come back tomorrow!':'Your next little reward starts here.';
  el('reward').hidden=!success;el('reward').textContent=state==='vip'?'+$2.00':'+$1.00';
  el('hint').textContent=success?'Visit saved · Thank you for being part of WePrint':limit?'One reward per local calendar day':'Tap your WePrint card to earn your daily reward';
  if(state!=='idle')resetTimer=setTimeout(()=>showDisplay(),8000);
}
el('fullscreen').addEventListener('click',async()=>{try{if(document.fullscreenElement)await document.exitFullscreen();else if(document.documentElement.requestFullscreen)await document.documentElement.requestFullscreen();else throw Error('unavailable')}catch{el('notice').textContent='For a fullscreen iPad display, add this page to your Home Screen from Safari’s Share menu.';clearTimeout(noticeTimer);noticeTimer=setTimeout(()=>el('notice').textContent='',7000)}});
document.addEventListener('fullscreenchange',()=>{const active=!!document.fullscreenElement;el('fullscreen').setAttribute('aria-label',active?'Exit fullscreen':'Enter fullscreen');el('fullscreen').title=active?'Exit fullscreen':'Enter fullscreen'});
// Show only server-confirmed events. This display never awards rewards itself.
let seenEvent=null,initialized=false,checking=false;
async function watchReader(){if(checking)return;checking=true;try{
 const r=await fetch('/api/nfc-state',{cache:'no-store'});if(!r.ok)throw Error('Sign in to open the customer display.');const data=await r.json();
 const station=data.devices.find(d=>d.active&&d.last_seen&&Date.now()-Date.parse(d.last_seen)<20000);
 el('reader-status').textContent=station?(station.enabled?'NFC reader connected':'Reader connected · Rewards paused'):'Reader offline · Please ask a staff member';
 const event=data.event;if(event&&event.id!==seenEvent){seenEvent=event.id;if(initialized){const result=event.result;if(result.status==='reward')showDisplay(result.tier==='VIP'?'vip':'regular',result.name);else if(result.status==='limit')showDisplay('limit');else if(result.status==='error'){showDisplay('limit');el('title').textContent='Let’s check your card.';el('message').textContent=result.message;el('eyebrow').textContent='PLEASE ASK A STAFF MEMBER'}}}initialized=true;
 }catch{el('reader-status').textContent='Connection unavailable · Please ask a staff member'}finally{checking=false}}
watchReader();setInterval(watchReader,1000);
