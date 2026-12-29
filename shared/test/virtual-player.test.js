// Late decoder callbacks and replacement streams must not reuse old readiness.
'use strict';
const assert=require('assert/strict'),fs=require('fs'),vm=require('vm'),path=require('path');
const decoders=[];let frames=0,errors=0,closedFrames=0;
class Decoder {
 constructor(callbacks){this.callbacks=callbacks;this.state='unconfigured';this.decodeQueueSize=0;decoders.push(this);}
 configure(){this.state='configured';}close(){this.state='closed';}decode(){}
}
const video={muted:false,autoplay:false,pause(){},cancelVideoFrameCallback(){}};
const surface={getContext:()=>({drawImage(){}})};
const window={virtualTransport:{signal(){}}};
vm.runInNewContext(fs.readFileSync(path.resolve(__dirname,'../../windows/mesh/virtual-space-player.js'),'utf8'),{window,document:{createElement:t=>t==='video'?video:surface},VideoDecoder:Decoder,Uint8Array});
const player=new window.VirtualPlayer('a',1,()=>frames++,()=>errors++);
const config={config:true,data:[0,0,1,103,66,224,31]};
const frame=()=>({displayWidth:640,displayHeight:360,close(){closedFrames++;}});
player.decode(config);decoders[0].callbacks.output(frame());assert.equal(player.ready,true);assert.equal(frames,1);
player.decode(config);assert.equal(player.ready,false);
decoders[0].callbacks.output(frame());decoders[0].callbacks.error(Error('stale'));assert.equal(frames,1);assert.equal(errors,0);
decoders[1].callbacks.output(frame());assert.equal(player.ready,true);assert.equal(frames,2);
player.close();decoders[1].callbacks.output(frame());decoders[1].callbacks.error(Error('closed'));assert.equal(frames,2);assert.equal(errors,0);assert.equal(closedFrames,4);
console.log('virtual-player: new config clears readiness, stale/closed callbacks ignored, frames closed');
