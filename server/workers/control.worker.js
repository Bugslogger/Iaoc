const { transaction } = require('../models/database');
function startControlWorker(pool,runtime,{intervalMs=250}={}) {
  let busy=false,stopped=false,pending=Promise.resolve();
  async function dispatch() {
    return transaction(pool,async db=> {
      const rows=await db.query("SELECT * FROM outbox WHERE type=ANY($1) AND published_at IS NULL AND next_attempt_at<=now() ORDER BY next_attempt_at,id LIMIT 30 FOR UPDATE SKIP LOCKED",[['signal','push:invite']]);
      for(const row of rows.rows) {
        try {
          if(row.type==='signal')await runtime.deliver(row.payload,row.tenant_id);
          else await runtime.push.deliver(row.tenant_id,row.payload);
          await db.query('UPDATE outbox SET published_at=now(),last_error=NULL WHERE tenant_id=$1 AND id=$2',[row.tenant_id,row.id]);
        } catch {
          await db.query("UPDATE outbox SET attempts=attempts+1,next_attempt_at=now()+$3*interval '1 second',last_error='delivery_failed' WHERE tenant_id=$1 AND id=$2",[row.tenant_id,row.id,Math.min(300,2**Math.min(row.attempts,8))]);
        }
      }
    });
  }
  async function tick() {
    if (busy||stopped) return;
    busy=true;
    try { await runtime.calls.expire(); await dispatch(); }
    catch { /* Dependency failures are visible through readiness; never log payloads. */ }
    finally { busy=false; }
  }
  const timer=setInterval(()=>{ pending=tick(); },intervalMs);timer.unref();
  return { tick,async stop(){stopped=true;clearInterval(timer);await pending;} };
}
module.exports = { startControlWorker };
