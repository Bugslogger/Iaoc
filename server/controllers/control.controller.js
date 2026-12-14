const { randomUUID, timingSafeEqual, createHash } = require('node:crypto');
const { requireApiKey } = require('../middleware/api-key.middleware');
const { issueKey } = require('../services/api-key.service');
const { transaction } = require('../models/database');
const { fail } = require('../utils/errors');
const v = require('../validators/control');
function controls(db,runtime) {
  const ready=(req,res,next)=> { if (!runtime) fail(503,'UNAVAILABLE','Control plane is not configured',true); next(); };
  const host=[ready,requireApiKey(db),async(req,res,next)=>{ await runtime.redis.limit(`host:${req.application.keyId}`,60); next(); }];
  const client=scope=>[ready,async(req,res,next)=> {
    const bearer=/^Bearer (\S+)$/.exec(req.get('authorization')||'');
    req.principal=await runtime.tokens.authenticate(bearer?.[1],scope);
    await runtime.redis.limit(`user:${req.principal.tenantId}:${req.principal.sub}`,120);
    next();
  }];
  return {
    ready,host,client,
    async provision(req,res) {
      const configured=runtime.operatorSecret;
      const provided=/^Bearer (\S+)$/.exec(req.get('authorization')||'')?.[1];
      if (!configured || !provided || !timingSafeEqual(createHash('sha256').update(configured).digest(),createHash('sha256').update(provided).digest())) fail(401,'UNAUTHORIZED','Invalid operator credentials');
      const input=v.parse(v.application,req.body);
      const data=await transaction(db,async connection=> {
        const tenantId=input.tenantId || randomUUID(),applicationId=randomUUID();
        if (!input.tenantId) await connection.query("INSERT INTO tenants (id,status) VALUES ($1,'active')",[tenantId]);
        else if (!(await connection.query("SELECT id FROM tenants WHERE id=$1 AND status='active'",[tenantId])).rowCount) fail(404,'NOT_FOUND','Active tenant not found');
        await connection.query('INSERT INTO applications (id,tenant_id,credential_hash) VALUES ($1,$2,$3)',[applicationId,tenantId,'api-key-only']);
        const credential=await issueKey(connection,{tenantId,applicationId,expiresAt:new Date(Date.now()+90*86400000)});
        return {tenantId,applicationId,...credential};
      });
      res.status(201).json({data});
    },
    async token(req,res) { res.status(201).json({data:await runtime.tokens.issue(req.application,v.parse(v.token,req.body))}); },
    async register(req,res) {
      const input=v.parse(v.device,req.body),p=req.principal;
      await db.query('UPDATE devices SET platform=$4,last_seen=now() WHERE tenant_id=$1 AND id=$2 AND external_user_id=$3 AND revoked_at IS NULL',[p.tenantId,p.deviceId,p.sub,input.platform]);
      res.json({data:{deviceId:p.deviceId,platform:input.platform}});
    },
    async revoke(req,res) {
      const input=req.application?v.parse(v.revoke,req.body):{deviceId:v.parse(v.uuid,req.params.id),userId:req.principal.sub};
      const principal=req.application || req.principal;
      const result=await runtime.tokens.revoke(principal,input.deviceId,input.userId);
      await runtime.calls.disconnect({...principal,deviceId:input.deviceId,sub:input.userId});
      runtime.disconnectDevice?.(principal.tenantId,input.deviceId);
      res.json({data:result});
    },
    async create(req,res) { res.status(201).json({data:await runtime.calls.create(req.principal,v.parse(v.createCall,req.body),v.idempotency(req))}); },
    async get(req,res) { res.json({data:await runtime.calls.get(req.principal,v.parse(v.uuid,req.params.id))}); },
    async list(req,res) {
      const query=v.parse(require('zod').z.object({cursor:require('zod').z.string().max(512).optional(),limit:require('zod').z.coerce.number().int().min(1).max(100).default(20)}).strict(),req.query);
      res.json({data:await runtime.calls.list(req.principal,query.cursor,query.limit)});
    },
    async action(req,res) { res.json({data:await runtime.calls.action(req.principal,v.parse(v.uuid,req.params.id),v.parse(v.action,req.body),v.idempotency(req))}); },
    async ice(req,res) { res.json({data:runtime.ice(req.principal)}); }
  };
}
module.exports = { controls };
