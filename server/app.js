const express = require("express");
const { randomUUID } = require("node:crypto");
const { requireApiKey } = require("./middleware/api-key.middleware");

/** Build an isolated app with an injected database pool. */
function createApp(db) {
  const app = express();
  app.disable("x-powered-by");
  app.use((req, res, next) => { req.requestId = randomUUID(); res.set("x-request-id", req.requestId); next(); });
  app.get("/health/live", (req, res) => res.json({ data: { status: "ok" } }));
  app.get("/api/v1/application", requireApiKey(db), (req, res) => {
    res.set("cache-control", "no-store");
    res.json({ data: { tenantId: req.application.tenantId, applicationId: req.application.applicationId, keyId: req.application.keyId } });
  });
  app.use((req, res) => res.status(404).json({ error: { code: "NOT_FOUND", message: "Not found", requestId: req.requestId, retryable: false } }));
  app.use((error, req, res, next) => {
    if (res.headersSent) return next(error);
    return res.status(503).json({ error: { code: "UNAVAILABLE", message: "Service unavailable", requestId: req.requestId, retryable: true } });
  });
  return app;
}

module.exports = { createApp };
