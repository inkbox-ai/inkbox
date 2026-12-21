import { once } from "node:events";
import * as http from "node:http";
import * as https from "node:https";
import * as net from "node:net";
import * as tls from "node:tls";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ProxyConfigurationError, tunnelProxy } from "../../src/tunnels/client/_proxy.js";
import { TunnelRuntime } from "../../src/tunnels/client/_runtime.js";
import { generateSelfSignedCert } from "./_test_cert.js";
import { startFakeH2Server } from "./fake_h2_server.js";

const zone = "inkbox-test.invalid";
const authority = "https://" + zone;
const runtime = () => new TunnelRuntime({
  zone, publicHost: zone, tunnelId: "test", apiKey: "test-secret",
  dispatch: { forwardTo: "http://localhost:8080" }, poolSize: 1,
});

beforeEach(() => {
  for (const name of ["HTTPS_PROXY", "ALL_PROXY", "NO_PROXY", "NODE_USE_ENV_PROXY"]) {
    vi.stubEnv(name, undefined);
    vi.stubEnv(name.toLowerCase(), undefined);
  }
});

afterEach(() => { vi.unstubAllEnvs(); });

it("selects HTTPS before ALL, supports exclusions and rejects invalid configuration", () => {
  expect(tunnelProxy(authority)).toBeNull();
  vi.stubEnv("ALL_PROXY", "socks5h://proxy:1080");
  expect(tunnelProxy(authority)?.protocol).toBe("socks5h:");
  vi.stubEnv("HTTPS_PROXY", "http://proxy:3128");
  expect(tunnelProxy(authority)?.port).toBe("3128");
  vi.stubEnv("NO_PROXY", ".invalid");
  expect(tunnelProxy(authority)).toBeNull();
  vi.stubEnv("NO_PROXY", "");
  vi.stubEnv("HTTPS_PROXY", "socks5://user:" + "a".repeat(256) + "@proxy:1080");
  expect(() => tunnelProxy(authority)).toThrow(ProxyConfigurationError);
  vi.stubEnv("HTTPS_PROXY", "ftp://proxy");
  expect(() => tunnelProxy(authority)).toThrow(ProxyConfigurationError);
  vi.stubEnv("NODE_USE_ENV_PROXY", "0");
  expect(tunnelProxy(authority)).toBeNull();
});

it.each(["https_proxy", "HTTPS_PROXY", "all_proxy", "ALL_PROXY"])(
  "treats a bare %s host and port as HTTP and respects NO_PROXY",
  (variable) => {
    vi.stubEnv(variable, "proxy.test:443");
    expect(tunnelProxy(authority)?.href).toBe("http://proxy.test:443/");
    vi.stubEnv(variable, "https://proxy.test:3128");
    expect(tunnelProxy(authority)?.href).toBe("https://proxy.test:3128/");
    vi.stubEnv("NO_PROXY", zone);
    expect(tunnelProxy(authority)).toBeNull();
  },
);

async function listen(server: net.Server) {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  return (server.address() as net.AddressInfo).port;
}

it.each(["bare", "http", "https", "socks5", "socks5h"])(
  "opens a verified h2 session through %s with remote DNS",
  async (scheme) => {
    const edge = await startFakeH2Server();
    const original = tls.getCACertificates();
    const cert = await generateSelfSignedCert();
    tls.setDefaultCACertificates([cert.cert]);
    const bridge = (socket: net.Socket) => {
      const upstream = net.connect(edge.port, "127.0.0.1");
      // A drain can close either half while the other is still writing.
      const close = (error?: NodeJS.ErrnoException) => {
        upstream.destroy();
        socket.destroy();
        if (error && error.code !== "EPIPE" && error.code !== "ECONNRESET") throw error;
      };
      for (const side of [upstream, socket]) {
        side.on("error", close);
        side.once("close", () => close());
      }
      upstream.pipe(socket).pipe(upstream);
    };
    const requests: string[] = [];
    const socks = scheme.startsWith("socks");
    const proxy = socks ? net.createServer((socket) => {
      socket.once("data", () => {
        socket.write(Buffer.from([5, 0]));
        socket.once("data", (data) => {
          requests.push(data.subarray(5, -2).toString() + ":" + data.readUInt16BE(data.length - 2));
          socket.write(Buffer.from([5, 0, 0, 1, 127, 0, 0, 1, 0, 80]));
          bridge(socket);
        });
      });
    }) : scheme === "https" ? https.createServer(cert) : http.createServer();
    proxy.on("connect", (request: http.IncomingMessage, socket: net.Socket) => {
      requests.push(request.url!, request.headers["proxy-authorization"]!);
      socket.write("HTTP/1.1 200 OK\r\n\r\n");
      bridge(socket);
    });
    const port = await listen(proxy);
    const auth = socks ? "" : "user:p%40ss@";
    const prefix = scheme === "bare" ? "" : `${scheme}://`;
    vi.stubEnv("HTTPS_PROXY", `${prefix}${auth}127.0.0.1:${port}`);
    const client = runtime();
    const running = client.serveForever();
    try {
      expect((await edge.awaitNextIntakePost(3000)).slot).toBe(0);
      const expected = socks ? [zone + ":443"] : [zone + ":443", "Basic dXNlcjpwQHNz"];
      expect(requests).toEqual(expected);
      if (scheme === "http") {
        edge.injectGoaway(0);
        await edge.awaitNextIntakePost(3000);
        expect(requests).toEqual([...expected, ...expected]);
      }
    } finally {
      tls.setDefaultCACertificates(original);
      await client.aclose();
      proxy.close();
      await edge.close();
      await running;
    }
  },
);

it("stops on HTTP 407 without retrying or dialing the edge directly", async () => {
  const proxy = http.createServer();
  proxy.on("connect", (_, socket) => socket.end("HTTP/1.1 407 Denied\r\n\r\n"));
  vi.stubEnv("HTTPS_PROXY", "http://127.0.0.1:" + await listen(proxy));
  const client = runtime();
  try {
    await expect(client.serveForever()).rejects.toThrow(ProxyConfigurationError);
    expect(client.status).toBe("closed");
  } finally {
    await client.aclose();
    proxy.close();
  }
});
