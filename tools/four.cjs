// Hidden Electron WebRTC test with synthetic peers and simulated input.
const {app,BrowserWindow,ipcMain}=require('electron');
const {EventEmitter}=require('events');
const fs=require('fs'),path=require('path'),cp=require('child_process'),assert=require('assert/strict');
const out=path.resolve(__dirname,'../../evidence');fs.mkdirSync(out,{recursive:true});
app.setPath('userData',fs.mkdtempSync(path.join(out,'four-profile-')));
const sleep=ms=>new Promise(r=>setTimeout(r,ms));let helper,win;
const soakCycles=Math.max(0,Math.min(100,Number(process.env.TWINDESK_TEST_SOAK_CYCLES)||0));
const preparationWait=process.env.TWINDESK_TEST_PREWARM==='1'?3000:0;
let mutationPeakSlots=0;const leaseMutations=[];
let Transport;
try {
 Transport=require('../windows/dist/win-unpacked/resources/app/windows/mesh/virtual-space-transport').VirtualTransport;
} catch (error) {
 console.error('Build the Windows package first: tools/four.cjs tests windows/dist/win-unpacked.', error);
 app.exit(1);
}
const originalOpen=Transport.prototype.open;
Transport.prototype.open=function(...args){
 if(!this.slots.observed){
  this.slots.observed=true;const slots=this.slots,set=slots.set.bind(slots),del=slots.delete.bind(slots);
  const observe=action=>{mutationPeakSlots=Math.max(mutationPeakSlots,slots.size);leaseMutations.push({action,size:slots.size,at:Date.now()});assert.ok(slots.size<=2);};
  slots.set=(...v)=>{const r=set(...v);observe('open');return r;};
  slots.delete=(...v)=>{const r=del(...v);observe('close');return r;};
 }
 return originalOpen.apply(this,args);
};
app.whenReady().then(async()=>{
 const releases=[];
 const helper=Object.assign(new EventEmitter(),{running:true,send(cmd,r){if(cmd==='capture'&&!r.on)releases.push(r);}});
 const ids=Array.from({length:8},(_,i)=>'peer'+i);
 const input=[],events=[];
 let withholdOffer=false, offer;
 const kvm={helper,home(){},applyConfig(){helper.send('kvmConfig',{sides:[],driveOther:false,singleViewerEscape:false});}};
 helper.on('event',(name,msg)=>{events.push({name,...msg});kvm.virtualCapture?.event(name,msg);});
 const handlers=new Map(),handle=ipcMain.handle.bind(ipcMain);ipcMain.handle=(n,f)=>{handlers.set(n,f);handle(n,f);};
 const bus=new EventEmitter();bus.onPeer=()=>{};
 bus.send=(id,m)=>{
  if(m.t.startsWith('in.'))input.push({id,...m});
  if(m.t==='screen.policy'&&!m.accept&&win)win.webContents.executeJavaScript('(()=>{const s=window.senders?.['+JSON.stringify(id)+'];if(s){clearInterval(s.timer);s.pc.getSenders().forEach(x=>x.track?.stop());s.pc.close();delete senders['+JSON.stringify(id)+'];}})()').catch(console.error);
  if(m.t==='screen.policy'&&m.accept)setTimeout(function publish(){
   if(withholdOffer){offer=publish;return;}
   bus.emit('screen.state',{t:'screen.state',on:true,input:true,remote:true},id);
   let code='(async()=>{window.senders ||= {};const c=document.createElement("canvas");c.width=640;c.height=360;const x=c.getContext("2d");const paint=()=>{for(let bit=0;bit<6;bit++){x.fillStyle=(('+String(ids.indexOf(id)+1)+'>>bit)&1)?"white":"black";x.fillRect(bit*100+20,0,100,360);}};paint();const pc=new RTCPeerConnection({iceServers:[]});senders['+JSON.stringify(id)+']={pc,timer:setInterval(paint,33)};c.captureStream(30).getTracks().forEach(t=>pc.addTrack(t));await pc.setLocalDescription(await pc.createOffer());await new Promise(r=>{if(pc.iceGatheringState==="complete")return r();pc.onicegatheringstatechange=()=>{if(pc.iceGatheringState==="complete")r();};});return pc.localDescription.sdp;})()';
   if(process.env.TWINDESK_TEST_PORTRAIT && id==='a') code=code.replace('c.width=640;c.height=360','c.width=360;c.height=640').replace('fillRect(0,0,640,360)','fillRect(0,0,360,640)');
   win.webContents.executeJavaScript(code).then(sdp=>bus.emit('rtc.offer',{t:'rtc.offer',session:id,sdp},id)).catch(console.error);
  },10);
  if(m.t==='rtc.answer')win.webContents.executeJavaScript('senders['+JSON.stringify(id)+'].pc.setRemoteDescription('+JSON.stringify({type:'answer',sdp:m.sdp})+')').catch(console.error);
  if(m.t==='rtc.ice')win.webContents.executeJavaScript('senders['+JSON.stringify(id)+'].pc.addIceCandidate('+JSON.stringify(m.candidate)+')').catch(console.error);
  return true;
 };
 const android=null;
 const hub={bus,sessions:new Map(ids.map(id=>[id,{connected:true,peerOs:android&&id==='a'?'android':'win'}])),peers:()=>ids.map(id=>({id,name:'Test '+id,os:android&&id==='a'?'android':'win',state:'connected'}))};
 let phone;
 if(android){const adb=new(require('../windows/adb').Adb)();adb.bin=path.resolve(__dirname,'../windows/dist/stage/windows/vendor/adb/adb.exe');phone={unit:()=>({bridge:{adb,serial:android,state:'ready',sessionOpts:(_kind,extra)=>({video:true,powerOn:false,...extra})}})};}
 require('../windows/dist/win-unpacked/resources/app/windows/mesh/ipc')({hub,kvm,phone,viewers:()=>({each(){}}),settings:require('../windows/dist/win-unpacked/resources/app/windows/mesh/settings').normalize({})});
 await handlers.get('openVirtualSpace')({});win=BrowserWindow.getAllWindows()[0];
 win.removeAllListeners('ready-to-show');win.hide();if(win.webContents.isLoading())await new Promise(r=>win.webContents.once('did-finish-load',r));await sleep(250);
 const js=code=>win.webContents.executeJavaScript(code);
 const drag=async(i,side,before)=>js(`(()=>{
   const from=document.querySelector('[data-device-id="peer${i}"]'),lane=document.querySelector('[data-side="${side}"]');
   const target=lane.querySelector('[data-device-id="peer${before}"]')||lane.querySelector('.row');
   const box=target.getBoundingClientRect(), dataTransfer=new DataTransfer();
   const fire=(el,type)=>el.dispatchEvent(new DragEvent(type,{bubbles:true,cancelable:true,dataTransfer,clientX:box.left+4}));
   fire(from,'dragstart'); fire(target,'dragover');fire(target,'drop');fire(from,'dragend');
 })()`);
 await drag(1,'top');await drag(0,'top',1);await drag(2,'left');await drag(3,'left');await drag(4,'bottom');await drag(5,'bottom');
 await drag(7,'right',6);await sleep(200);
 const expected={right:['peer7','peer6'],left:['peer2','peer3'],top:['peer0','peer1'],bottom:['peer4','peer5']};
 assert.deepEqual(await js('VirtualSpace.getLayout().routes'),expected);
 await new Promise(resolve=>{win.webContents.once('did-finish-load',resolve);win.reload();});await sleep(400);
 assert.deepEqual(await js('VirtualSpace.getLayout().routes'),expected);
 const bounds=await js('Array.from(document.querySelectorAll(".lane,.host"),el=>[el.dataset.side||"host",el.offsetLeft,el.offsetTop,el.offsetWidth,el.offsetHeight])');
 assert.equal(bounds.length,5);console.log(bounds);
 await win.webContents.executeJavaScript('document.getElementById("start").click()');await sleep(500);
 assert.equal(win.isVisible(),false);assert.ok(kvm.virtualCapture);
 const session=kvm.virtualCapture;
 session.present=()=>{};session.visible=()=>true;
 const samples=[];
 for(const [side,pair] of Object.entries(expected)) {
  const vertical=['top','bottom'].includes(side),sign=['top','left'].includes(side)?-1:1;
  const move=d=>session.event('ev',{ev:{t:'k.mm',dx:vertical?0:d*sign*900,dy:vertical?d*sign*900:0}});
  for(const [step,id] of [pair[0],pair[1],pair[0]].entries()) {
   const i=ids.indexOf(id), start=Date.now();
   if(step===0)session.event('edge',{side,offset:0.37});else move(step===1?1:-1);
   for(let k=0;k<200&&session.active?.id!==id;k++)await sleep(20);
   assert.equal(session.active?.id,id);assert.equal(vertical?session.x:session.y,0.37);
   assert.equal(vertical?session.y:session.x,(step===2?-sign:sign)>0?0.002:0.998);
  const sample=await win.webContents.executeJavaScript(`(()=>{const c=document.querySelector('#stage');return {id:VirtualSpace.getActive(),token:VirtualSpace.getSession().displayToken,decodedId:Array.from({length:6},(_,bit)=>{const w=Math.min(c.width,c.height*16/9);return (c.getContext("2d").getImageData(c.width/2+w*(bit*100-250)/640,c.height/2,1,1).data[0]>127?1:0)<<bit}).reduce((a,b)=>a+b,0)}})()`);
  assert.equal(sample.id,id);assert.equal(sample.token,session.active.token);assert.equal(input.at(-1).id,id);assert.equal(sample.decodedId,i+1);assert.equal(win.isVisible(),false);
   samples.push({side,id,decoded:sample.decodedId,ms:Date.now()-start});await sleep(300);
  }
  move(-1);assert.equal(session.active,null);assert.equal(releases.at(-1).side,side);assert.equal(releases.at(-1).offset,0.37);await sleep(300);
 }
 session.event('edge',{side:'top',offset:0.33});session.event('ev',{ev:{t:'k.mm',dx:0,dy:30}});assert.equal(session.pending,null);
 session.event('edge',{side:'bottom',offset:0.88});session.event('ev',{ev:{t:'k.kd',code:'Escape'}});assert.equal(session.enabled,false);assert.equal(session.transport.slots.size,0);
 await sleep(700);assert.equal(session.transport.slots.size,0);assert.equal(await js('VirtualSpace.getSession().armed'),false);
 fs.writeFileSync(path.join(out,'four.json'),JSON.stringify({bounds,expected,samples,mutationPeakSlots,remaining:0,scope:'Electron DOM drag events and reload, simulated edge/input and 8 synthetic WebRTC sources, real pixel checks'},null,2));app.exit(0);
}).catch(e=>{console.error(e);win?.destroy();app.exit(1);});
setTimeout(()=>app.exit(2),160000);
