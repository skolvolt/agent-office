// The Shield page: what the ad blocker stopped, and allowing, keeping and pausing.
const $=i=>document.getElementById(i),dlg=$('dlg');
let D=null,tab='review',busy=false,tt=0,shown='',open=new Set(),refreshSheet=null,seq=0;
// Page text is only ever set as text, never as markup, because site names come from the network.
function el(t,c,...kids){const e=document.createElement(t);if(c)e.className=c;for(const k of kids)if(k!=null)e.append(k);return e}
function ico(n){const s=document.createElementNS('http://www.w3.org/2000/svg','svg'),u=document.createElementNS('http://www.w3.org/2000/svg','use');
 s.setAttribute('class','i');s.setAttribute('aria-hidden','true');u.setAttribute('href','#'+n);s.append(u);return s}
function btn(c,fn,...kids){const b=el('button',c,...kids);b.onclick=fn;return b}
const num=n=>Number(n).toLocaleString();
const ago=t=>{const s=Date.now()/1000-t;return s<60?'just now':s<3600?Math.round(s/60)+' min ago':Math.round(s/3600)+' h ago'};
const clock=t=>new Date(t*1000).toLocaleTimeString([],{hour:'numeric',minute:'2-digit'});
const left=t=>{const m=Math.max(1,Math.ceil((t*1000-Date.now())/60000));return m+' min left'};
const times=n=>n==1?'once':num(n)+' times';
function toast(msg,undo){$('tmsg').textContent=msg;$('tun').hidden=!undo;$('tun').onclick=()=>{$('toast').classList.remove('on');undo&&undo()};
 $('toast').classList.add('on');clearTimeout(tt);tt=setTimeout(()=>$('toast').classList.remove('on'),undo?7000:4500)}
async function post(p,b,msg,undo){if(busy)return;busy=true;document.querySelectorAll('.btn').forEach(x=>x.disabled=true);
 try{const r=await fetch(p,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(b)});
  const j=await r.json();if(!r.ok)throw Error(j.error);if(dlg.open)dlg.close();toast(msg,undo);await load(true)}
 catch(e){if(dlg.open)dlg.close();toast(e instanceof TypeError?'Can’t reach the office. Is it still open?':e.message||'That didn’t work')}
 finally{busy=false;document.querySelectorAll('.btn').forEach(x=>x.disabled=false)}}
const undoAllow=h=>post('/shield/undo',{host:h},'Blocked again');
const allow=(x,m)=>post('/shield/allow',{host:x.host,minutes:m},'Allowed'+(m==15?' for 15 minutes':m==60?' for 1 hour':'')+'. Wait 10 seconds, then try again.',()=>undoAllow(x.host));
const keep=x=>post('/shield/keep',{host:x.host},'Kept blocked. It won’t ask again.',()=>post('/shield/unkeep',{host:x.host},x.level=='danger'?'Marked as not reviewed':'Back in Review'));
/* sheets */
function sheet(title,fill){refreshSheet=()=>{const s=$('sh'),h=el('h2','',title);h.id='dlg-t';h.tabIndex=-1;
  const c=btn('rf',()=>dlg.close(),ico('x'));c.setAttribute('aria-label','Close');s.replaceChildren(el('div','shh',h,c));fill(s)};
 refreshSheet();if(!dlg.open)dlg.showModal();dlg.scrollTop=0;$('dlg-t').focus({preventScroll:true})}
dlg.onclose=()=>{refreshSheet=null};dlg.onclick=e=>{if(e.target==dlg)dlg.close()};
const opt=(c,t,s,fn)=>btn('btn '+c,fn,t,el('small','',s));
function allowSheet(x){const d=x.level=='danger';sheet(d?'Allow a dangerous site?':'Allow '+x.who+'?',s=>{
 s.append(el('p','',x.host+(d?' is on a malware, phishing or scam list. Allowing it opens it to every device using Shield.':'. This applies to every device using Shield.')));
 const k=el('div','stack');s.append(el('p','','Keep the office open: it is what blocks the site again when the time is up.'));
 if(d)k.append(btn('btn pri',()=>dlg.close(),'Keep it blocked'),opt('red','Allow for 15 minutes','Then it is blocked again',()=>allow(x,15)));
 else k.append(opt('pri','15 minutes','Best for a quick try',()=>allow(x,15)),opt('','1 hour','Then it is blocked again',()=>allow(x,60)),opt('','Always','Until you block it again in Allowed',()=>allow(x,0)));
 s.append(k)})}
function pauseSheet(){sheet('Pause Shield?',s=>{s.append(el('p','','Use this if something won’t load and you’re not sure why. Ads, trackers and scam sites are then not blocked on any device that uses it.'));
 s.append(el('div','stack',opt('pri','Pause for 5 minutes','Turns back on by itself',()=>pause(5)),opt('','Pause for 15 minutes','Turns back on by itself',()=>pause(15))))})}
const pause=m=>post('/shield/pause',{minutes:m},m?`Paused for ${m} minutes`:'Shield is back on',m?()=>pause(0):null);
const badge=s=>el('div','badge '+s,ico(s=='ok'?'ok':s=='paused'?'pause':'warn'));
function healthSheet(){sheet('Protection check',s=>{const h=D.health,b=el('div','strip');
 for(const c of h.checks)b.append(el('div','chk',badge(c.state),el('div','',el('b','',c.title),el('span','',c.detail))));
 s.append(b,el('h3','','Devices using Shield'));const v=el('div','strip');
 for(const d of h.devices)v.append(el('div','chk',el('div','badge ok',ico('dev')),el('div','',el('b','',d.name),el('span','',num(d.queries)+' lookups in '+h.span))));
 if(h.devices.length)s.append(v);const p=el('p','','Only devices that use your AdGuard Home as their DNS server are covered. ');p.style.margin='12px 2px 0';
 const a=el('a','','Open AdGuard Home');a.href=D.url;a.target='_blank';a.rel='noopener';a.style.color='var(--gn)';p.append(a);s.append(p)})}
/* main view */
const TITLE={ok:'Everything is working',warn:'Working, with a warning',bad:'Needs attention',paused:'Shield is paused'};
function drawStatus(){const h=D.health,ok=h.checks.filter(c=>c.state=='ok').length,first=h.checks.find(c=>c.state=='bad')||h.checks.find(c=>c.state=='warn');
 $('st').className='st '+h.state;$('sub').textContent={ok:'Protected',warn:'Protected, 1 warning',bad:'Needs attention',paused:'Paused'}[h.state]+' · '+clock(Date.now()/1000);
 if(h.state=='warn'){const n=h.checks.filter(c=>c.state=='warn').length;if(n>1)$('sub').textContent=`Protected, ${n} warnings · `+clock(Date.now()/1000)}
 const row=(b,t,s,fn,e)=>btn('ln',fn,b,el('div','t',el('b','',t),el('span','',s)),ico(e||'next'));
 const paused=h.state=='paused',off=!paused&&h.checks[0].state=='bad';
 $('strip').replaceChildren(row(badge(h.state),TITLE[h.state],paused?left(h.paused_until)+', then it turns back on':h.state=='ok'?`All ${ok} checks passed`:first.title+': '+first.detail,healthSheet),
  paused||off?row(el('div','badge',ico('play')),'Resume now','Turn blocking back on',()=>pause(0)):row(el('div','badge',ico('pause')),'Something not loading?','Pause Shield for a few minutes',pauseSheet))}
function card(x){const d=x.level=='danger',c=el('article','c '+x.level,el('h3','',x.who),x.host==x.who?null:el('div','host',x.host),el('div','why',x.why),
  el('div','meta',`${x.devices.join(', ')} · ${times(x.count)} · ${ago(x.last)}${d&&x.kept?' · reviewed':''}`));
 if(d)c.append(el('div','b',x.kept?null:btn('btn pri',()=>keep(x),'Keep blocked'),btn('btn',()=>allowSheet(x),'Allow…')));
 else{const m=btn('btn sq',()=>allowSheet(x),ico('more'));m.setAttribute('aria-label','More options for '+x.host);
  c.append(el('div','b',btn('btn',()=>keep(x),'Keep blocked'),btn('btn pri',()=>allow(x,15),'Allow 15 min'),m))}return c}
function group(who,xs){const n=xs.reduce((s,x)=>s+x.count,0),dv=[...new Set(xs.flatMap(x=>x.devices))],o=open.has(who);
 const h=btn('',()=>{o?open.delete(who):open.add(who);draw(true)},el('div','',el('h3','',who),el('div','host',xs[0].why),el('div','meta',dv.join(', '))),el('span','num',num(n)),ico('next'));
 h.setAttribute('aria-expanded',o);h.setAttribute('aria-label',`${who}, blocked ${times(n)}`);h.dataset.k=who;const c=el('article','c grp',h);
 if(o)for(const x of xs)c.append(el('div','sub',el('div','',x.host,el('small','',`${times(x.count)} · ${ago(x.last)}${x.kept?' · you kept this blocked':''}`)),btn('btn',()=>allowSheet(x),'Allow…')));return c}
function groups(xs){const g=new Map();for(const x of xs)g.set(x.who,[...(g.get(x.who)||[]),x]);const n=a=>a.reduce((s,x)=>s+x.count,0);
 return[...g].map(([w,a])=>[w,a.sort((p,q)=>q.count-p.count)]).sort((a,b)=>n(b[1])-n(a[1])).map(([w,a])=>group(w,a))}
const allowed=a=>el('article','c',el('h3','',a.who),a.host==a.who?null:el('div','host',a.host),el('div','why',a.until?left(a.until)+', then blocked again':'Always allowed'),el('div','b',btn('btn',()=>undoAllow(a.host),'Block again')));
const empty=(t,s,bad)=>el('div','empty'+(bad?' bad':''),ico(bad?'warn':'ok'),el('b','',t),s||null);
const NOTE={review:'Blocked, but might be something you use. If an app is acting up, look here first.',routine:'Grouped by company. Safe to leave alone.',danger:'Malware, phishing and scam sites that Shield stopped.'};
function draw(force){if(!D)return;const q=$('q').value.trim().toLowerCase(),L=$('l');
 $('n-thr').textContent=num(D.stats.threats);$('n-oth').textContent=num(D.stats.other);drawStatus();
 const by=l=>D.items.filter(x=>x.level==l);
 for(const l of['review','danger','routine'])$('c-'+l).textContent=by(l).length;$('c-allowed').textContent=D.allowed.length;
 const todo=by('danger').filter(x=>!x.kept).length,off=D.health.state=='bad'||D.health.state=='paused';
 mood(todo?'threat':off?'off':'ok');$('see').hidden=!todo;$('see-t').textContent=todo==1?'1 threat to review':todo+' threats to review';
 document.querySelector('[data-t=danger]').classList.toggle('hot',todo>0);$('tabs').hidden=!!q;
 const key=tab+'|'+q,data=JSON.stringify([key,D.items.map(x=>[x.host,x.count,x.level,x.kept]),D.allowed,Math.floor(Date.now()/60000)]);
 if(!force&&data==shown)return;const f=document.activeElement&&document.activeElement.dataset.k;L.className=force||shown.startsWith('["'+tab+'|')?'':'fresh';shown=data;
 const out=[];
 if(q){const hit=x=>(x.host+' '+x.who+' '+(x.devices||[]).join(' ')).toLowerCase().includes(q),al=D.allowed.filter(hit),xs=D.items.filter(hit);
  out.push(...al.map(allowed),...xs.filter(x=>x.level!='routine').map(card),...groups(xs.filter(x=>x.level=='routine')));
  if(!out.length)out.push(empty('No blocked sites match','Shield may not be the cause.'))}
 else if(tab=='allowed')out.push(...(D.allowed.length?D.allowed.map(allowed):[empty('Nothing allowed','Sites you allow will show up here.')]));
 else{const xs=by(tab);if(xs.length)out.push(el('p','note',NOTE[tab]),...(tab=='routine'?groups(xs):xs.map(card)));
  else out.push(tab=='review'?empty('Nothing to review','Shield is handling the rest.'):tab=='danger'?empty('No threats','Nothing dangerous in the last 24 hours.'):empty('No ads or trackers yet'))}
 L.replaceChildren(...out);if(f)[...L.querySelectorAll('[data-k]')].find(e=>e.dataset.k==f)?.focus({preventScroll:true})}
// Green: all good. Red: a blocked threat nobody has looked at. Amber: paused, broken or unreachable.
const mood=m=>{document.documentElement.dataset.mood=m};
function go(t){tab=t;for(const b of $('tabs').children)b.setAttribute('aria-selected',b.dataset.t==t);draw()}
$('tabs').onclick=e=>{const b=e.target.closest('.tab');if(b)go(b.dataset.t)};
$('see').onclick=()=>{$('q').value='';go('danger');$('stk').scrollIntoView({block:'start',behavior:'smooth'})};
async function load(quiet){const me=++seq;if(!quiet)$('r').classList.add('spin');if(!D)$('l').replaceChildren(el('div','skel'),el('div','skel'));
 try{const r=await fetch('/shield/items',{cache:'no-store'}),j=await r.json();if(!r.ok)throw Error(j.error);if(me!=seq)return;
  D=j;draw();if(refreshSheet&&dlg.open&&!busy&&$('dlg-t').textContent=='Protection check'){const y=dlg.scrollTop;refreshSheet();dlg.scrollTop=y}}
 catch(e){if(me!=seq)return;const net=e instanceof TypeError;mood('off');$('see').hidden=true;$('st').className='st bad';$('sub').textContent=net?'Can’t connect':'Not responding';
  $('strip').replaceChildren(el('div','ln',badge('bad'),el('div','t',el('b','',net?'Can’t reach Shield':'Shield has a problem'),el('span','',net?'Is the office still open?':e.message))));
  if(!D)$('l').replaceChildren();}
 finally{$('r').classList.remove('spin')}}
$('r').onclick=()=>load();$('q').oninput=()=>draw();
new ResizeObserver(()=>document.documentElement.style.setProperty('--top',$('top').offsetHeight-1+'px')).observe($('top'));
const stick=()=>$('stk').classList.toggle('stuck',$('stk').getBoundingClientRect().top<=$('top').offsetHeight);
addEventListener('scroll',stick,{passive:true});
document.addEventListener('visibilitychange',()=>{if(!document.hidden)load(true)});
setInterval(()=>{if(!document.hidden&&!busy)load(true)},30000);
load();
/* 90s confetti printed on a rippling sheet: every point of every shape rides the wave, then gets perspective and light. */
(()=>{const cv=$('zany'),g=cv.getContext('2d'),still=matchMedia('(prefers-reduced-motion:reduce)'),C=['#ff3f9b','#00c2b8','#ffc21a','#8557ff','#ff7038'],CELL=78;
 let W=0,H=0,S=[],raf=0,last=0,TW=1,TH=1,MX=0,MY=0;const VX=-20,VY=-13; // drift, pixels per second
 const arc=(n,f)=>Array.from({length:n},(_,i)=>f(i/(n-1)));
 const K=[()=>[0,[[-36,10],[-22,-10],[-8,10],[8,-10],[22,10],[36,-10]]],
  ()=>[0,arc(15,u=>[u*68-34,Math.sin(u*12.5)*10])],
  ()=>[1,[[-19,-15],[21,-11],[-3,20]]],
  ()=>[2,arc(17,u=>[Math.cos(u*6.283)*15,Math.sin(u*6.283)*15])],
  ()=>[0,[[-30,8],[-15,-12],[0,8],[15,-12],[30,8]]],
  ()=>[1,[[-13,-13],[13,-13],[13,13],[-13,13]]],
  ()=>[2,[[-17,-14],[19,-10],[-3,18]]],
  ()=>[1,arc(13,u=>[Math.cos(u*6.283)*10,Math.sin(u*6.283)*10])]];
 function build(){const d=Math.min(devicePixelRatio||1,2);W=cv.clientWidth;H=cv.clientHeight;cv.width=W*d;cv.height=H*d;g.setTransform(d,0,0,d,0,0);
  let q=7;const rnd=()=>(q=q*16807%2147483647)/2147483647;S=[];
  // The sheet is bigger than the screen, so shapes wrap round to the other side while out of sight.
  MX=70+W*.12;MY=90+H*.12;const cols=Math.ceil((W+2*MX)/CELL),rows=2*Math.ceil((H+2*MY)/CELL/1.6);TW=cols*CELL;TH=rows*CELL*.8;
  for(let row=0;row<rows;row++)for(let i=0;i<cols;i++){const x=(i+(row%2)/2)*CELL,y=row*CELL*.8;
   const[k,p]=K[(i*3+row*5)%8](),a=rnd()*6.283,c=Math.cos(a),s=Math.sin(a),ox=x+(rnd()-.5)*16,oy=y+(rnd()-.5)*16;
   S.push({k,ox,oy,c:C[(i*2+row*3)%5],p:p.map(([u,v])=>[u*c-v*s,u*s+v*c])})}}
 const mod=(a,n)=>((a%n)+n)%n;
 const wave=(x,y,t)=>Math.sin(x*.013+y*.007+t)*.6+Math.sin(y*.016-x*.005+t*.7)*.4;
 function paint(ms){const t=ms/1400,cx=W/2,cy=H/2;g.clearRect(0,0,W,H);g.lineCap=g.lineJoin='round';
  for(const o of S){const px=mod(o.ox+VX*ms/1000,TW)-MX,py=mod(o.oy+VY*ms/1000,TH)-MY,z=wave(px,py,t),slope=wave(px+30,py+12,t)-z;
   g.beginPath();o.p.forEach(([u,v],i)=>{const x=px+u,y=py+v,h=wave(x,y,t),f=1+h*.17,X=cx+(x-cx)*f,Y=cy+(y-cy)*f-h*20;i?g.lineTo(X,Y):g.moveTo(X,Y)});if(o.k)g.closePath();
   g.globalAlpha=Math.max(.35,Math.min(1,.74+z*.2-slope*.7));g.lineWidth=9*(1+z*.32);g.strokeStyle=g.fillStyle=o.c;if(o.k==1)g.fill();else g.stroke()}}
 function loop(ms){raf=requestAnimationFrame(loop);if(ms-last<31)return;last=ms;paint(ms)}
 function run(){cancelAnimationFrame(raf);raf=0;if(document.hidden)return;if(still.matches)paint(1500);else raf=requestAnimationFrame(loop)}
 new ResizeObserver(()=>{build();paint(still.matches?1500:performance.now())}).observe(cv);
 document.addEventListener('visibilitychange',run);still.addEventListener('change',run);build();run()})();
