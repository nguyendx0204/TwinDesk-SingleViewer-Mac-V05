// 50-target traversal with bounded stream leases, including reversal and host return.
'use strict';
const assert=require('assert/strict');
const {EventEmitter}=require('events');
const {Coordinator}=require('../virtual-space/coordinator');
const {VirtualTransport}=require('../../windows/mesh/virtual-space-transport');
const {VirtualSession}=require('../../windows/mesh/virtual-space-session');
(async()=>{
 const bus=new EventEmitter();bus.onPeer=()=>{};
 const ids=Array.from({length:50},(_,i)=>'device-'+i),messages=[];
 bus.send=(id,m)=>{messages.push({id,...m});return true;};
 const sessions=new Map(ids.map(id=>[id,{connected:true,peerOs:'win'}]));
 const transport=new VirtualTransport({hub:{bus,sessions}},()=>{});
 const helper=new EventEmitter();helper.running=true;helper.send=()=>true;
 const kvm={helper,home(){},applyConfig(){}};let shown=false,commits=0,maxSlots=0;
 let controller,request;
 const c=new Coordinator({
  reverseMs:3500,
  open:async(id,token)=>{await transport.open(id,token);bus.emit('screen.state',{t:'screen.state',on:true,input:true},id);maxSlots=Math.max(maxSlots,transport.slots.size);},
  close:(id,token)=>transport.close(id,token),
  commit:(id,token)=>{commits++;return controller.commit(id,token,request.request,1920,1080);},
 });
 controller=new VirtualSession({kvm,transport,present:()=>shown=true,dismiss:()=>shown=false,send:p=>{
  if(p.type==='switch'){request=p;c.request(p.id);}
  if(p.type==='prewarm')c.request(p.id,true);
  if(p.type==='home'||p.type==='stopped')c.dispose();
 }});
 const ready=async()=>{await Promise.resolve();await Promise.resolve();if(c.pending)c.frame(c.pending.id,c.pending.token);await Promise.resolve();};
 try {
  controller.start(ids);await ready();controller.event('edge',{offset:0.3});await ready();
  for(let i=0;i<50;i++){
   assert.equal(controller.active.id,ids[i]);assert.equal(c.active.id,ids[i]);
   controller.event('ev',{ev:{t:'k.kd',code:'KeyA'}});controller.event('ev',{ev:{t:'k.ku',code:'KeyA'}});
   const pair=messages.slice(-2);assert.ok(pair.every(m=>m.id===ids[i]));
   if(i<49){controller.lastSwitch=0;controller.event('ev',{ev:{t:'k.mm',dx:4000,dy:0}});await ready();}
  }
  for(let i=48;i>=0;i--){controller.lastSwitch=0;controller.event('ev',{ev:{t:'k.mm',dx:-4000,dy:0}});await ready();assert.equal(controller.active.id,ids[i]);}
  controller.lastSwitch=0;controller.event('ev',{ev:{t:'k.mm',dx:-4000,dy:0}});
  assert.equal(controller.active,null);assert.equal(shown,false);assert.equal(commits,99);assert.ok(maxSlots<=2);
  controller.stop('done');assert.equal(transport.slots.size,0);
  console.log(JSON.stringify({ok:true,targets:50,commits,maxSlots,scope:'Real coordinator/transport/session logic with fixture peers and decoded-frame callbacks; no media or physical devices'}));
 }finally{controller.dispose();c.dispose();}
})().catch(e=>{console.error(e);process.exitCode=1;});
