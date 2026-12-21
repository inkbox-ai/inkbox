/** Dial the proxy before handing a verified TLS socket to node:http2. */
import { once } from "node:events";
import * as net from "node:net";
import * as tls from "node:tls";
import { getProxyForUrl } from "proxy-from-env";

export class ProxyConfigurationError extends Error {}

export function tunnelProxy(authority: string): URL | null {
  if (process.env.NODE_USE_ENV_PROXY === "0") return null;
  const raw = getProxyForUrl(authority);
  if (!raw) return null;
  try {
    // proxy-from-env applies the destination scheme to a bare proxy. Match
    // the other tunnel clients before URL parsing can discard an explicit :443.
    const configured = process.env.https_proxy || process.env.HTTPS_PROXY ||
      process.env.all_proxy || process.env.ALL_PROXY;
    const url = new URL(configured && raw === `https://${configured}` ? `http://${configured}` : raw);
    if (url.hostname && url.port !== "0" &&
        ["http:", "https:", "socks5:", "socks5h:"].includes(url.protocol)) {
      // Validate escapes before dialing. Never log a URL containing credentials.
      const credentials = [url.username, url.password].map(decodeURIComponent);
      if (url.protocol.startsWith("socks") && credentials.some(part => Buffer.byteLength(part) > 255)) {
        throw new ProxyConfigurationError("SOCKS5 credentials exceed 255 bytes");
      }
      return url;
    }
  } catch (error) {
    if (error instanceof ProxyConfigurationError) throw error;
    // Replace URL errors, which can include the input.
  }
  throw new ProxyConfigurationError("Expected an HTTP, HTTPS or SOCKS5 proxy URL");
}

function hostname(url: URL): string {
  return url.hostname.replace(/^\[|\]$/g, "");
}

async function connectHttp(proxy: URL, address: string, signal: AbortSignal): Promise<net.Socket> {
  // Loading node:http initializes Node's bundled undici on some releases.
  const { request } = proxy.protocol === "https:" ? await import("node:https") : await import("node:http");
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const headers: Record<string, string> = { Host: address };
    if (proxy.username || proxy.password) {
      const credentials = decodeURIComponent(proxy.username) + ":" + decodeURIComponent(proxy.password);
      headers["Proxy-Authorization"] = "Basic " + Buffer.from(credentials).toString("base64");
    }
    const req = request({
      hostname: hostname(proxy), port: proxy.port || undefined, agent: false,
      method: "CONNECT", path: address, headers, signal,
    });
    req.once("error", reject);
    req.once("connect", (response, socket, head) => {
      const status = response.statusCode ?? 0;
      if (status < 200 || status >= 300 || head.length) {
        socket.destroy();
        const Failure = status === 407 ? ProxyConfigurationError : Error;
        reject(new Failure(`Tunnel proxy rejected CONNECT (HTTP ${status})`));
        return;
      }
      resolve(socket);
    });
    req.end();
  });
}

async function connectSocks(proxy: URL, target: URL, signal: AbortSignal): Promise<net.Socket> {
  const { SocksClient } = await import("socks");
  signal.throwIfAborted();
  const host = hostname(proxy);
  const port = Number(proxy.port || 1080);
  const socket = net.connect({ host, port, signal });
  try {
    await once(socket, "connect", { signal });
    await SocksClient.createConnection({
      command: "connect",
      existing_socket: socket,
      proxy: {
        host, port, type: 5,
        userId: decodeURIComponent(proxy.username),
        password: decodeURIComponent(proxy.password),
      },
      destination: { host: hostname(target), port: Number(target.port || 443) },
    });
    return socket;
  } catch (error) {
    socket.destroy();
    // SocksClientError includes the proxy credentials in its options.
    if (error instanceof Error && /authentication/i.test(error.message)) {
      throw new ProxyConfigurationError("SOCKS5 proxy authentication rejected");
    }
    throw new Error("SOCKS5 proxy connection failed");
  }
}

export async function proxySocket(proxy: URL, authority: string, signal: AbortSignal): Promise<tls.TLSSocket> {
  const target = new URL(authority);
  const socket = proxy.protocol.startsWith("socks")
    ? await connectSocks(proxy, target, signal)
    : await connectHttp(proxy, target.hostname + ":" + (target.port || 443), signal);
  try {
    signal.throwIfAborted();
    const host = hostname(target);
    const secure = tls.connect({
      socket, host, servername: net.isIP(host) ? undefined : host,
      ALPNProtocols: ["h2"], rejectUnauthorized: true,
    });
    await once(secure, "secureConnect", { signal });
    if (secure.alpnProtocol !== "h2") throw new Error("Tunnel did not negotiate HTTP/2");
    return secure;
  } catch (error) {
    socket.destroy();
    throw error;
  }
}
