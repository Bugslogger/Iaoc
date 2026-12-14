# Initial threat model and release gates

Threats include stolen tokens, tenant isolation failures, spoofed peers, signaling replay, abuse of TURN, compromised SFU, malicious webhook targets, offline man-in-the-middle attacks, and disclosure through logs. Future design must bind identity and DTLS fingerprints through authenticated signaling, enforce authorization and tenant ownership for every action, and avoid logging tokens, SDP, keys, and ICE addresses.

WebRTC DTLS-SRTP provides transport encryption; it does not by itself establish peer identity. The SFU terminates transport encryption. Group media E2EE needs a separately reviewed frame encryption and key-distribution design and must not be claimed before verification. Local-only calls require pre-established or explicitly verified peer trust and must not silently use internet services.

No production authorization, encryption protocol, TURN service, or group call is implemented in C0.
