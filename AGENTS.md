# Independent calling system

Read `CODEX_CALLING_SYSTEM.md` before implementation. Keep all calling-system work within this directory; integrate with the messaging platform only after separate approval and the C8 acceptance gate. Use JavaScript application source, npm workspaces and lockfile. Do not introduce LiveKit or dependencies on the messaging platform. Preserve tenant isolation, deny authorization by default, and never claim unverified calling, encryption, platform, or network support. Record milestone evidence and blockers in `IMPLEMENTATION_STATUS.md`.
