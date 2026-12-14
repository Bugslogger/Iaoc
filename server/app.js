const express = require("express");
const { randomUUID } = require("node:crypto");
const { requireApiKey } = require("./middleware/api-key.middleware");
const { controlRoutes } = require('./routes/control.routes');
const { ApiError, errorBody } = require('./utils/errors');

/** Build an isolated app with an injected database pool. */
function createApp(db, runtime) {
  const app = express();
  app.disable("x-powered-by");
  app.use((req, res, next) => { req.requestId = randomUUID(); res.set("x-request-id", req.requestId); next(); });
  if (runtime?.trustLoopbackProxy) app.set('trust proxy','loopback');
  app.get("/health/live", (req, res) => res.json({ data: { status: "ok" } }));
  app.get('/health/ready',async(req,res)=> {
    try {
      if (!runtime || !runtime.redis.ready()) throw new Error();
      await runtime.redis.ping();
      const result=await db.query("SELECT name FROM calling_schema_migrations WHERE name='003_control_plane.sql'");
      if (!result.rowCount) throw new Error();
      res.json({data:{status:'ready'}});
    } catch { res.status(503).json({error:{code:'NOT_READY',message:'Dependencies unavailable',requestId:req.requestId,retryable:true}}); }
  });
  app.use(async(req,res,next)=> {
    res.set('cache-control','no-store');
    if (runtime?.production && !req.secure) throw new ApiError(400,'TLS_REQUIRED','HTTPS is required');
    const origin=req.get('origin');
    if (origin) {
      if (!runtime?.origins?.includes(origin)) throw new ApiError(403,'ORIGIN_FORBIDDEN','Origin is not allowed');
      res.set('access-control-allow-origin',origin);
      res.vary('Origin');
      res.set('access-control-allow-headers','authorization,content-type,idempotency-key');
      res.set('access-control-allow-methods','GET,POST,DELETE,OPTIONS');
    }
    if (runtime) await runtime.redis.limit(`ip:${req.ip}`,240);
    if (req.method==='OPTIONS') return res.sendStatus(204);
    next();
  });
  app.use(express.json({limit:'64kb',strict:true}));
  app.get("/api/v1/application", requireApiKey(db), (req, res) => {
    res.set("cache-control", "no-store");
    res.json({ data: { tenantId: req.application.tenantId, applicationId: req.application.applicationId, keyId: req.application.keyId } });
  });
  app.use('/api/v1',controlRoutes(db,runtime));
  app.use((req, res) => res.status(404).json({ error: { code: "NOT_FOUND", message: "Not found", requestId: req.requestId, retryable: false } }));
  app.use((error, req, res, next) => {
    if (res.headersSent) return next(error);
    if (error.type==='entity.too.large') error=new ApiError(413,'PAYLOAD_TOO_LARGE','Payload exceeds 64 KB');
    else if (error.type==='entity.parse.failed') error=new ApiError(400,'INVALID_JSON','Malformed JSON');
    return res.status(error instanceof ApiError?error.status:503).json({ error: errorBody(error,req.requestId) });
  });
  return app;
}

module.exports = { createApp };
