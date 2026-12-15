// Fixed labels only: never include user IDs, call IDs, IP addresses or request paths.
function createMetrics() {
  const counts=new Map();
  function record(status) {
    const group=Number.isInteger(status)&&status>=100&&status<=599?`${Math.floor(status/100)}xx`:'other';
    counts.set(group,(counts.get(group)||0)+1);
  }
  function render() {
    return '# HELP calling_http_responses_total HTTP responses by status class\n# TYPE calling_http_responses_total counter\n'+
      ['1xx','2xx','3xx','4xx','5xx','other'].map(group=>`calling_http_responses_total{status_class="${group}"} ${counts.get(group)||0}`).join('\n')+'\n';
  }
  return Object.freeze({record,render});
}
module.exports={createMetrics};
