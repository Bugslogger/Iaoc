const {createHash}=require('node:crypto');

const CODECS=Object.freeze([
  {kind:'audio',mimeType:'audio/opus',clockRate:48000,channels:2,parameters:{'useinbandfec':1,'usedtx':1}},
  {kind:'video',mimeType:'video/VP8',clockRate:90000,parameters:{}}
]);
function createRoomKey({tenantId,applicationId,callId}) {
  if(!tenantId||!applicationId||!callId)throw new TypeError('Tenant, application, and call identifiers are required');
  return createHash('sha256').update(JSON.stringify([tenantId,applicationId,callId])).digest('hex');
}

function createRoomManager({worker,mediasoup,mediaCodecs=CODECS,listenIps,maxParticipants=8,maxProducersPerParticipant=4,maxConsumersPerParticipant=32,transportOptions={}}={}) {
  if(!worker&&!mediasoup)throw new TypeError('A mediasoup worker or module is required');
  if(!Number.isInteger(maxParticipants)||maxParticipants<3||maxParticipants>8)throw new RangeError('Group size must be between 3 and 8 participants');
  if(!Array.isArray(listenIps)||!listenIps.length)throw new TypeError('At least one SFU listen IP configuration is required');
  const rooms=new Map();let closed=false;
  const ensureOpen=()=>{if(closed||worker?.closed)throw Object.assign(new Error('Media worker is unavailable'),{code:'MEDIA_UNAVAILABLE',retryable:true});};
  async function createRoom(key) {
    ensureOpen();let room=rooms.get(key);
    if(!room){const router=await worker.createRouter({mediaCodecs:[...mediaCodecs]});room={key,router,endpoints:new Map(),closed:false};rooms.set(key,room);
      router.on('close',()=>{room.closed=true;rooms.delete(key);});}
    if(room.closed)throw Object.assign(new Error('SFU room is closed'),{code:'ROOM_CLOSED'});
    return room;
  }
  function endpoint(room,id) {
    const value=room.endpoints.get(id);
    if(!value)throw Object.assign(new Error('Endpoint has not joined this room'),{code:'ENDPOINT_NOT_JOINED'});
    return value;
  }
  async function join(roomKey,endpointId) {
    ensureOpen();if(typeof endpointId!=='string'||!endpointId)throw new TypeError('Endpoint identity is required');
    const room=await createRoom(roomKey);let participant=room.endpoints.get(endpointId);
    if(!participant){if(room.endpoints.size>=maxParticipants)throw Object.assign(new Error('Group participant limit reached'),{code:'ROOM_FULL'});
      participant={id:endpointId,transports:new Map(),producers:new Map(),consumers:new Map()};room.endpoints.set(endpointId,participant);}
    return Object.freeze({routerRtpCapabilities:room.router.rtpCapabilities,participantCount:room.endpoints.size,maxParticipants});
  }
  async function createTransport(roomKey,endpointId,direction) {
    if(!['send','recv'].includes(direction))throw new TypeError('Transport direction must be send or recv');
    const room=rooms.get(roomKey);if(!room||room.closed)throw Object.assign(new Error('SFU room is unavailable'),{code:'ROOM_NOT_FOUND'});
    const participant=endpoint(room,endpointId);
    if([...participant.transports.values()].filter(item=>item.direction===direction&&!item.transport.closed).length>=2)throw Object.assign(new Error('Transport limit reached'),{code:'TRANSPORT_LIMIT'});
    const transport=await room.router.createWebRtcTransport({listenIps,enableUdp:true,enableTcp:true,preferUdp:true,
      initialAvailableOutgoingBitrate:1000000,appData:{endpointId,direction},...transportOptions});
    participant.transports.set(transport.id,{transport,direction});
    transport.on('close',()=>participant.transports.delete(transport.id));
    return Object.freeze({id:transport.id,iceParameters:transport.iceParameters,iceCandidates:transport.iceCandidates,
      dtlsParameters:transport.dtlsParameters,sctpParameters:transport.sctpParameters||undefined});
  }
  function ownedTransport(roomKey,endpointId,transportId,direction) {
    const room=rooms.get(roomKey);if(!room||room.closed)throw Object.assign(new Error('SFU room is unavailable'),{code:'ROOM_NOT_FOUND'});
    const participant=endpoint(room,endpointId),entry=participant.transports.get(transportId);
    if(!entry||entry.direction!==direction||entry.transport.closed)throw Object.assign(new Error('Transport is not owned by this endpoint'),{code:'TRANSPORT_FORBIDDEN'});
    return {room,participant,transport:entry.transport};
  }
  async function connectTransport(roomKey,endpointId,transportId,dtlsParameters) {
    const {transport}=ownedTransport(roomKey,endpointId,transportId,'send');
    await transport.connect({dtlsParameters});return {connected:true};
  }
  async function produce(roomKey,endpointId,{transportId,kind,rtpParameters,appData={}}) {
    if(!['audio','video'].includes(kind))throw new TypeError('Only audio and video producers are supported');
    const {participant,transport}=ownedTransport(roomKey,endpointId,transportId,'send');
    if([...participant.producers.values()].filter(item=>!item.closed).length>=maxProducersPerParticipant)throw Object.assign(new Error('Producer limit reached'),{code:'PRODUCER_LIMIT'});
    const producer=await transport.produce({kind,rtpParameters,appData:{...appData,endpointId}});participant.producers.set(producer.id,producer);
    producer.on('transportclose',()=>participant.producers.delete(producer.id));producer.on('close',()=>participant.producers.delete(producer.id));
    return Object.freeze({id:producer.id,kind,appData:producer.appData});
  }
  async function consume(roomKey,endpointId,{transportId,producerId,rtpCapabilities}) {
    const {room,participant,transport}=ownedTransport(roomKey,endpointId,transportId,'recv');
    const producerOwner=[...room.endpoints.values()].find(item=>item.producers.has(producerId));
    const producer=producerOwner?.producers.get(producerId);
    if(!producer||producer.closed)throw Object.assign(new Error('Producer is unavailable'),{code:'PRODUCER_NOT_FOUND'});
    if(producerOwner===participant)throw Object.assign(new Error('An endpoint cannot consume its own producer'),{code:'INVALID_DIRECTION'});
    if(!room.router.canConsume({producerId,rtpCapabilities}))throw Object.assign(new Error('Router cannot consume this producer'),{code:'CANNOT_CONSUME'});
    if([...participant.consumers.values()].filter(item=>!item.closed).length>=maxConsumersPerParticipant)throw Object.assign(new Error('Consumer limit reached'),{code:'CONSUMER_LIMIT'});
    const consumer=await transport.consume({producerId,rtpCapabilities,paused:true});participant.consumers.set(consumer.id,consumer);
    consumer.on('transportclose',()=>participant.consumers.delete(consumer.id));consumer.on('producerclose',()=>participant.consumers.delete(consumer.id));
    return Object.freeze({id:consumer.id,producerId,kind:consumer.kind,rtpParameters:consumer.rtpParameters,type:consumer.type,producerPaused:consumer.producerPaused});
  }
  async function resumeConsumer(roomKey,endpointId,consumerId) {
    const room=rooms.get(roomKey);if(!room||room.closed)throw Object.assign(new Error('SFU room is unavailable'),{code:'ROOM_NOT_FOUND'});
    const consumer=endpoint(room,endpointId).consumers.get(consumerId);
    if(!consumer||consumer.closed)throw Object.assign(new Error('Consumer is not owned by this endpoint'),{code:'CONSUMER_FORBIDDEN'});
    await consumer.resume();return {resumed:true};
  }
  function listProducers(roomKey,endpointId) {
    const room=rooms.get(roomKey);if(!room||room.closed)throw Object.assign(new Error('SFU room is unavailable'),{code:'ROOM_NOT_FOUND'});
    endpoint(room,endpointId);
    return Object.freeze([...room.endpoints.values()].filter(item=>item.id!==endpointId).flatMap(item=>[...item.producers.values()]
      .filter(producer=>!producer.closed).map(producer=>Object.freeze({id:producer.id,kind:producer.kind,appData:producer.appData}))));
  }
  function closeProducer(roomKey,endpointId,producerId) {
    const room=rooms.get(roomKey);if(!room||room.closed)return {closed:false};
    const producer=endpoint(room,endpointId).producers.get(producerId);if(!producer)return {closed:false};producer.close();return {closed:true};
  }
  function leave(roomKey,endpointId) {
    const room=rooms.get(roomKey);if(!room)return {left:false};
    const participant=room.endpoints.get(endpointId);if(!participant)return {left:false};
    for(const item of participant.consumers.values())item.close();for(const item of participant.producers.values())item.close();for(const item of participant.transports.values())item.transport.close();
    room.endpoints.delete(endpointId);if(!room.endpoints.size){room.closed=true;room.router.close();rooms.delete(roomKey);}return {left:true,participantCount:room.endpoints.size};
  }
  function closeRoom(roomKey) {
    const room=rooms.get(roomKey);if(!room)return false;room.closed=true;room.router.close();rooms.delete(roomKey);return true;
  }
  async function close() {if(closed)return;closed=true;for(const room of [...rooms.values()])closeRoom(room.key);if(worker&&!worker.closed)worker.close();}
  worker?.on('died',()=>{closed=true;for(const room of [...rooms.values()])closeRoom(room.key);});
  return Object.freeze({join,createTransport,connectTransport,produce,consume,resumeConsumer,listProducers,closeProducer,leave,closeRoom,close,
    getRoomCount:()=>rooms.size,getWorker:()=>worker});
}

module.exports={CODECS,createRoomKey,createRoomManager};
