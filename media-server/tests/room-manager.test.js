const test=require('node:test');
const assert=require('node:assert/strict');
const {EventEmitter}=require('node:events');
const {createRoomKey,createRoomManager}=require('../rooms/room-manager');

let sequence=0;
class FakeResource extends EventEmitter {
  constructor(kind='transport'){super();this.id=kind+'-'+(++sequence);this.closed=false;this.iceParameters={usernameFragment:'ufrag',password:'password'};this.iceCandidates=[];this.dtlsParameters={role:'auto',fingerprints:[]};this.rtpParameters={codecs:[]};this.kind=kind;this.type='simple';}
  async connect(){this.connected=true;}
  async produce(input){const producer=new FakeResource('producer');Object.assign(producer,input);this.producers??=new Map();this.producers.set(producer.id,producer);return producer;}
  async consume(input){const consumer=new FakeResource('consumer');consumer.kind='audio';Object.assign(consumer,input);consumer.resume=async()=>{consumer.resumed=true;};return consumer;}
  close(){if(this.closed)return;this.closed=true;this.emit('close');}
}
class FakeRouter extends FakeResource {
  constructor(){super('router');this.rtpCapabilities={codecs:[{mimeType:'audio/opus'}]};this.transports=[];}
  async createWebRtcTransport(options){const transport=new FakeResource();Object.assign(transport,options);this.transports.push(transport);return transport;}
  canConsume(){return true;}
}
function fixture(options={}){
  const worker=new FakeResource('worker');worker.createRouter=async()=>new FakeRouter();
  const manager=createRoomManager({worker,listenIps:[{ip:'127.0.0.1',announcedAddress:'127.0.0.1'}],...options});
  return {worker,manager};
}
const room=(tenant='tenant-1',application='app-1',call='call-1')=>createRoomKey({tenantId:tenant,applicationId:application,callId:call});

test('room keys scope identical call IDs across tenants and applications',()=>{
  assert.notEqual(room('tenant-1'),room('tenant-2'));
  assert.notEqual(room('tenant-1','app-1'),room('tenant-1','app-2'));
  assert.throws(()=>createRoomKey({tenantId:'tenant',callId:'call'}));
});

test('SFU rooms enforce participant caps and isolate endpoint transport ownership',async()=>{
  const {manager}=fixture({maxParticipants:3}),key=room();
  await manager.join(key,'device-a');await manager.join(key,'device-b');await manager.join(key,'device-c');
  await assert.rejects(manager.join(key,'device-d'),error=>error.code==='ROOM_FULL');
  const send=await manager.createTransport(key,'device-a','send');
  await assert.rejects(manager.connectTransport(key,'device-b',send.id,{}),error=>error.code==='TRANSPORT_FORBIDDEN');
  await assert.rejects(manager.createTransport(key,'device-a','invalid'),/direction/);
  await manager.close();assert.equal(manager.getRoomCount(),0);
});

test('SFU producer/consumer flow is paused until explicitly resumed and blocks self-consumption',async()=>{
  const {manager}=fixture(),key=room();await manager.join(key,'sender');await manager.join(key,'receiver');
  const send=await manager.createTransport(key,'sender','send'),recv=await manager.createTransport(key,'receiver','recv');
  await assert.rejects(manager.connectTransport(key,'sender',recv.id,{}),error=>error.code==='TRANSPORT_FORBIDDEN');
  await manager.connectTransport(key,'sender',send.id,{});
  const producer=await manager.produce(key,'sender',{transportId:send.id,kind:'audio',rtpParameters:{codecs:[]}});
  await assert.rejects(manager.consume(key,'sender',{transportId:(await manager.createTransport(key,'sender','recv')).id,producerId:producer.id,rtpCapabilities:{}}),error=>error.code==='INVALID_DIRECTION');
  const consumer=await manager.consume(key,'receiver',{transportId:recv.id,producerId:producer.id,rtpCapabilities:{codecs:[]}});
  assert.equal(consumer.producerId,producer.id);assert.equal(consumer.kind,'audio');
  await manager.resumeConsumer(key,'receiver',consumer.id);
  assert.equal(manager.closeProducer(key,'sender',producer.id).closed,true);
  assert.equal(manager.closeProducer(key,'sender',producer.id).closed,false);
  await manager.leave(key,'sender');assert.equal(manager.getRoomCount(),1);
  await manager.leave(key,'receiver');assert.equal(manager.getRoomCount(),0);
  await manager.close();
});

test('worker failure closes rooms and prevents later joins',async()=>{
  const {worker,manager}=fixture();await manager.join(room(),'device-a');
  worker.closed=true;worker.emit('died');
  assert.equal(manager.getRoomCount(),0);
  await assert.rejects(manager.join(room(),'device-b'),error=>error.code==='MEDIA_UNAVAILABLE');
});
