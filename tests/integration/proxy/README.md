# Proxy-only tunnel test

Run `tests/integration/proxy/run.sh` with Docker and BuildKit. Pass one or more of
`python`, `typescript`, and `rust` to select clients. The build needs internet
access to download dependencies. The test uses synthetic credentials and an
internal Docker network, with no published ports or live Inkbox services.

Each client first verifies that a direct connection to the test edge fails.
The only path to the edge is an authenticated HTTP CONNECT proxy. After the
first webhook reaches a local handler and its response arrives at the edge,
the proxy drops the TCP connection. The same client must reconnect, establish
a fresh TLS and HTTP/2 session, and return the second webhook response within
the 30-second test window. The edge checks both response bodies and statuses.

Python and TypeScript start with the public SDK and look up the tunnel over
HTTPS. Both rely on `connect()` alone to start receiving requests. Node runs with `NODE_USE_ENV_PROXY=1`. Rust starts at the tunnel runtime
with a test-only CA. This test covers abrupt disconnects. It does not simulate
a particular provider's idle timeouts or TLS inspection policies.
