// Only CONNECT is reachable from the SDK container. Keep the TLS edge on
// loopback so even a client that knows its IP cannot bypass the proxy.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import http from "node:http";
import http2 from "node:http2";
import net from "node:net";

const sockets = new Map();
const proxy = http.createServer(() => assert.fail("Unexpected plain HTTP request"));
proxy.on("connect", (req, client, head) => {
  assert.equal(req.url, "edge.invalid:443");
  assert.equal(req.headers["proxy-authorization"], "Basic " + Buffer.from("user:pass").toString("base64"));
  const upstream = net.connect(443, "127.0.0.1", () => {
    sockets.set(upstream.localPort, client);
    client.write("HTTP/1.1 200 Connection Established\r\n\r\n");
    upstream.write(head);
    client.pipe(upstream).pipe(client);
  });
  client.on("close", () => upstream.destroy());
  upstream.on("close", () => client.destroy());
});

const edge = http2.createSecureServer({
  key: readFileSync("/certs/key.pem"),
  cert: readFileSync("/certs/edge.pem"),
  allowHTTP1: true,
});
edge.on("request", (req, res) => {
  if (req.httpVersionMajor !== 1) return;
  assert.equal(req.url, "/api/v1/tunnels/");
  assert.equal(req.headers["x-api-key"], "test-key");
  res.setHeader("content-type", "application/json");
  res.end(JSON.stringify([{
    id: "11111111-1111-1111-1111-111111111111",
    tunnel_name: "agent",
    public_host: "agent.example.com",
    zone: "edge.invalid",
    tls_mode: "edge",
    status: "active",
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
  }]));
  console.log("REST tunnel lookup passed");
});

let completed = 0;
edge.on("session", (session) => {
  const client = sockets.get(session.socket.remotePort);
  assert.ok(client, "expected authenticated CONNECT");
  const id = `request-${completed + 1}`;
  let hello = false;
  let sent = false;
  session.on("stream", async (stream, headers) => {
    const path = headers[":path"];
    if (path === "/_system/hello") {
      assert.equal(headers["x-api-key"], "test-key");
      assert.equal(hello, false);
      hello = true;
      stream.end(JSON.stringify({ owner_token: id, default_pool_size: 1 }));
      return;
    }
    assert.ok(hello);
    if (path === "/_system/intake") {
      assert.equal(headers["x-owner-token"], id);
      if (sent) return; // Leave subsequent intake slots parked.
      sent = true;
      stream.respond({
        "inkbox-request-id": id,
        "inkbox-route-kind": "webhook",
        "inkbox-method": "POST",
        "inkbox-path": "/webhook",
      });
      stream.end(id);
      return;
    }
    assert.equal(path, `/_system/response/${id}`);
    assert.equal(headers["inkbox-status"], "200");
    let body = "";
    for await (const chunk of stream) body += chunk;
    assert.equal(body, `received ${id}`);
    assert.equal(id, `request-${++completed}`);
    console.log(`${id} round trip passed`);
    stream.end();
    if (completed === 1) {
      console.log("Dropping the proxy connection");
      client.destroy();
    } else {
      process.exit(0);
    }
  });
});

edge.listen(443, "127.0.0.1", () => proxy.listen(3128, "0.0.0.0"));
setTimeout(() => { throw new Error("Timed out waiting for two webhook responses"); }, 30_000);
