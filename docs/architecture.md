# Architecture direction

The standalone control plane will use Node.js, Express, Socket.IO, Sequelize/PostgreSQL, and Redis. A separately managed mediasoup worker will handle group media; direct calls use WebRTC peer connections with Coturn available for relay. Protocol and SDK core must be independent of host application UI and identity. Every access path must enforce tenant ownership. No media is routed through Express or Socket.IO.

These are architecture decisions from the specification, not claims that the components are implemented. See [implementation status](../IMPLEMENTATION_STATUS.md).
