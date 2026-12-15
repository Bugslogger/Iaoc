const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createMetrics}=require('../services/metrics.service');
test('metrics aggregate by status class without request identities',()=>{
  const metrics=createMetrics();metrics.record(200);metrics.record(204);metrics.record(403);metrics.record(503);
  const output=metrics.render();
  assert.match(output,/status_class="2xx"} 2/);assert.match(output,/status_class="4xx"} 1/);assert.match(output,/status_class="5xx"} 1/);
  assert.doesNotMatch(output,/user|callId|requestId|address/i);
});
