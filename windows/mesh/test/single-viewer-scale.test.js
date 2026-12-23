// Real TLS pairing + 50 persistent WSS sessions, not 50 physical computers.
'use strict';
const assert=require('assert/strict');
const {node,close,pair,linked,waitFor}=require('./lib/mesh');
(async()=>{
 const nodes=[],count=50,started=Date.now();
 try {
  const host=await node('Single Viewer host');nodes.push(host);
  for(let i=0;i<count;i++){const peer=await node('Device '+i);nodes.push(peer);await pair(host,peer);}
  await waitFor(()=>nodes.slice(1).every(peer=>linked(host,peer)),'50 authenticated links',20000);
  let received=0;
  for(const peer of nodes.slice(1))peer.sessions.get(host.id).on('test.target',m=>{assert.equal(m.id,peer.id);received++;peer.sessions.get(host.id).send({t:'test.reply',id:peer.id});});
  const replies=new Set();
  for(const peer of nodes.slice(1)){host.sessions.get(peer.id).on('test.reply',m=>replies.add(m.id));assert.ok(host.sessions.get(peer.id).send({t:'test.target',id:peer.id}));}
  await waitFor(()=>replies.size===count,'all targeted replies');
  await new Promise(r=>setTimeout(r,5500));
  assert.equal(received,count);assert.equal(host.links.list().length,count);
  assert.ok(nodes.slice(1).every(peer=>linked(host,peer)));
  assert.equal(nodes.reduce((sum,n)=>sum+n.events.length,0),0);
  console.log(JSON.stringify({ok:true,sessions:count,received,replies:replies.size,elapsedMs:Date.now()-started,scope:'Real pairing, TLS WSS sessions, targeted messages and keepalive on loopback; no video or physical-device load'}));
 } finally {close(...nodes);for(const n of nodes)n.sessions.fxShared.fx2?.fx2.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
