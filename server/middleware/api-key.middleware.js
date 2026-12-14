const { authenticateKey } = require("../services/api-key.service");

function requireApiKey(db) {
  return async (req, res, next) => {
    try {
      const authorization = req.get("authorization") || "";
      const match = /^Bearer (\S+)$/.exec(authorization);
      const principal = await authenticateKey(db, match && match[1]);
      if (!principal) return res.status(401).json({ error: { code: "UNAUTHORIZED", message: "Invalid credentials", requestId: req.requestId, retryable: false } });
      req.application = principal;
      return next();
    } catch (error) {
      return next(error);
    }
  };
}

module.exports = { requireApiKey };
