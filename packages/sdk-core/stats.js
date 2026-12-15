// Export only aggregate measurements. Never expose candidate addresses or raw reports.
function summarizeStats(report,previous) {
  const rows=Array.from(report.values()),byId=new Map(rows.map(row=>[row.id,row]));
  const transport=rows.find(row=>row.type==='transport'&&row.selectedCandidatePairId);
  const pair=byId.get(transport?.selectedCandidatePairId)||rows.find(row=>row.type==='candidate-pair'&&row.state==='succeeded'&&row.nominated);
  const local=byId.get(pair?.localCandidateId),remote=byId.get(pair?.remoteCandidateId);
  const incoming=rows.filter(row=>row.type==='inbound-rtp'&&!row.isRemote),outgoing=rows.filter(row=>row.type==='outbound-rtp'&&!row.isRemote);
  const total=(list,key)=>list.reduce((sum,row)=>sum+(Number(row[key])||0),0);
  const bytesSent=total(outgoing,'bytesSent'),bytesReceived=total(incoming,'bytesReceived');
  const timestamp=Math.max(0,...rows.map(row=>Number(row.timestamp)||0));
  const elapsed=previous?Math.max(0,(timestamp-previous.timestamp)/1000):0;
  const lost=total(incoming,'packetsLost'),received=total(incoming,'packetsReceived');
  const deltaLost=Math.max(0,lost-(previous?.packetsLost||0)),deltaReceived=Math.max(0,received-(previous?.packetsReceived||0));
  return {timestamp,bytesSent,bytesReceived,packetsLost:lost,packetsReceived:received,
    sendBitrate:elapsed?Math.max(0,(bytesSent-previous.bytesSent)*8/elapsed):0,
    receiveBitrate:elapsed?Math.max(0,(bytesReceived-previous.bytesReceived)*8/elapsed):0,
    rttMs:Math.max(0,Math.min(60000,(Number(pair?.currentRoundTripTime)||0)*1000)),
    jitterMs:Math.min(60000,Math.max(0,...incoming.map(row=>(Number(row.jitter)||0)*1000))),
    packetLoss:deltaLost+deltaReceived?deltaLost/(deltaLost+deltaReceived):0,
    connectionType:!pair?'unknown':[local?.candidateType,remote?.candidateType].includes('relay')?'relay':'direct',
    localCandidateType:local?.candidateType||null,remoteCandidateType:remote?.candidateType||null,
    protocol:local?.protocol||null,relayProtocol:local?.relayProtocol||null,codecs:[...new Set([...incoming,...outgoing].map(row=>byId.get(row.codecId)?.mimeType).filter(Boolean))]};
}
module.exports={summarizeStats};
