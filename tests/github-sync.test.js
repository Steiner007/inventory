// Checks GitHub sync on the website copy: settings in More, first push of this phone's levels,
// pulling a newer change made elsewhere (e.g. by Claude), pushing local changes, and a write conflict retry.
const {chromium}=require('playwright');const http=require('http');const fs=require('fs');const path=require('path');
const root=path.join(__dirname,'..');
const server=http.createServer((req,res)=>{let p=decodeURIComponent(req.url.split('?')[0]);if(p.endsWith('/'))p+='index.html';const f=path.join(root,p);
  if(!f.startsWith(root)||!fs.existsSync(f)||p.endsWith('sw.js')){res.writeHead(404);return res.end()}res.writeHead(200,{'content-type':f.endsWith('.html')?'text/html':'application/octet-stream'});fs.createReadStream(f).pipe(res)});
let fails=0;const ok=(c,m)=>{if(!c)fails++;console.log((c?'PASS ':'FAIL ')+m)};
let cloud=null,sha=null,n=0,conflictNext=false;const API='https://api.github.com/repos/me/data';
server.listen(0,async()=>{
  const url=`http://127.0.0.1:${server.address().port}/`;const b=await chromium.launch();
  const ctx=await b.newContext({viewport:{width:360,height:740}});const p=await ctx.newPage();const errs=[];p.on('pageerror',e=>errs.push(e.message));
  await p.route(/fonts\./,r=>r.abort());
  await p.route(/api\.github\.com/,async r=>{const q=r.request(),u=q.url().split('?')[0];
    if(q.headers()['authorization']!=='Bearer tok')return r.fulfill({status:401,body:'{}'});
    if(u===API)return r.fulfill({status:200,body:'{}'});
    if(u===API+'/contents/inventory.json'){
      if(q.method()==='GET')return cloud?r.fulfill({status:200,contentType:'application/json',body:JSON.stringify({sha,content:Buffer.from(cloud).toString('base64')})}):r.fulfill({status:404,body:'{}'});
      if(q.method()==='PUT'){const d=JSON.parse(q.postData());
        if(conflictNext){conflictNext=false;sha='other'+(++n);return r.fulfill({status:409,body:'{}'})}
        if((d.sha||null)!==sha)return r.fulfill({status:409,body:'{}'});
        cloud=Buffer.from(d.content,'base64').toString('utf8');sha='s'+(++n);return r.fulfill({status:200,body:'{}'})}}
    return r.fulfill({status:404,body:'{}'})});
  await p.goto(url);await p.evaluate(()=>localStorage.setItem('pi2.loc','"van"'));await p.reload();await p.waitForTimeout(500);
  ok(await p.textContent('#syncTxt')==='This phone','without settings it stays phone-only');
  // set some levels on the phone before sync is turned on
  const setIds=await p.evaluate(()=>{const v=items('van').filter(i=>!i.hidden);writeItem(v[0],{lvl:'Stocked'});writeItem(v[1],{lvl:'Low'});return[v[0].id,v[1].id]});
  const localLevels=await p.evaluate(()=>items('van').filter(i=>i.lvl).length);
  // turn on sync from More, bad token first
  await p.evaluate(()=>{S.tab='more';renderAll()});
  await p.fill('#gh_repo','https://github.com/me/data');await p.fill('#gh_token','bad');await p.click('[data-act=ghSave]');
  await p.waitForFunction(()=>/Token rejected/.test(document.querySelector('#gh_msg')?.textContent||''));ok(true,'bad token shows a clear message');
  await p.fill('#gh_token','tok');await p.click('[data-act=ghSave]');
  await p.waitForFunction(()=>/Synced/.test(document.querySelector('#gh_msg')?.textContent||''));
  let c=JSON.parse(cloud);const v0=Object.values(c.van).flatMap(d=>d.items?Object.values(d.items):[]);
  const byId=Object.fromEntries(Object.values(c.van).flatMap(d=>d.items?Object.entries(d.items):[]));
  ok(v0.filter(i=>i.lvl).length===localLevels&&byId[setIds[0]].lvl==='Stocked'&&byId[setIds[1]].lvl==='Low',`first sync uploads all ${localLevels} levels on this phone`);
  ok(await p.textContent('#syncTxt')==='Synced','status pill says Synced');
  // someone else (Claude) marks silicone Low in the cloud
  c.van.c12.items.s474={...c.van.c12.items.s474,lvl:'Low',sAt:Date.now(),sDev:'claude'};cloud=JSON.stringify(c);sha='claude';
  await p.evaluate(()=>ghSync());
  ok(await p.evaluate(()=>items('van').find(i=>i.id==='s474').lvl)==='Low','pulls a newer change made elsewhere');
  // a local change is pushed automatically, surviving one conflict
  conflictNext=true;await p.waitForTimeout(20);
  await p.evaluate(()=>{const it=items('van').find(i=>i.id==='s358');writeItem(it,{lvl:'Out'})});
  await p.waitForFunction(()=>!ghBusy&&!ghTimer||true);await p.waitForTimeout(4500);
  c=JSON.parse(cloud);ok(c.van.c06.items.s358.lvl==='Out'&&c.van.c12.items.s474.lvl==='Low','local change pushed after a conflict; earlier cloud change kept');
  // an older cloud value does not overwrite a newer phone change
  c.van.c06.items.s358={...c.van.c06.items.s358,lvl:'Extra',sAt:1};cloud=JSON.stringify(c);sha='old';
  await p.evaluate(()=>ghSync());ok(await p.evaluate(()=>items('van').find(i=>i.id==='s358').lvl)==='Out','older cloud value does not overwrite newer phone change');
  // settings survive a reload, sync again on open
  await p.reload();await p.waitForTimeout(1200);ok(await p.textContent('#syncTxt')==='Synced','still synced after reopening');
  ok(!errs.length,'no page errors '+errs.join(' | '));
  await b.close();server.close();process.exit(fails?1:0);
});
