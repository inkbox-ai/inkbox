"""Environment proxy selection and tunnel CONNECT behavior."""

import asyncio
import ssl

import httpx
import pytest

from inkbox._http import HttpTransport
from test_tunnels_https_upstream import _make_self_signed


@pytest.fixture(autouse=True)
def proxy_env(monkeypatch):
    for key in ("https_proxy", "HTTP_PROXY", "http_proxy", "no_proxy", "ALL_PROXY", "all_proxy"):
        monkeypatch.delenv(key, raising=False)
    monkeypatch.setenv("HTTPS_PROXY", "http://proxy.test:3128")
    monkeypatch.setenv("NO_PROXY", "localhost,.internal.test")


def test_rest_proxy_selection():
    with HttpTransport("test", "https://inkbox.ai") as transport:
        client = transport._client
        route = client._transport_for_url
        assert route(httpx.URL("https://inkbox.ai")) is not client._transport
        assert route(httpx.URL("https://dev.internal.test")) is client._transport
        assert route(httpx.URL("http://inkbox.ai")) is client._transport


@pytest.mark.parametrize("scheme", ["http", "https"])
async def test_tunnel_connect_and_tls(monkeypatch, tmp_path, scheme):
    from inkbox.tunnels.client._proxy import open_tunnel_stream

    cert, key = _make_self_signed("edge.test")
    pem = tmp_path / "server.pem"
    pem.write_bytes(cert + key)
    server_ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    server_ctx.load_cert_chain(pem)
    server_ctx.set_alpn_protocols(["h2"])
    seen = []

    async def accept(reader, writer):
        try:
            seen.append(await reader.readuntil(b"\r\n\r\n"))
            writer.write(b"HTTP/1.1 200 Connection Established\r\n\r\n")
            await writer.start_tls(server_ctx)
            writer.write(b"connected")
            await writer.drain()
        finally:
            writer.close()

    proxy_tls = None
    if scheme == "https":
        proxy_tls = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
        proxy_cert, proxy_key = _make_self_signed("localhost")
        proxy_pem = tmp_path / "proxy.pem"
        proxy_pem.write_bytes(proxy_cert + proxy_key)
        proxy_tls.load_cert_chain(proxy_pem)
        monkeypatch.setenv("SSL_CERT_FILE", str(proxy_pem))
    async with await asyncio.start_server(accept, "127.0.0.1", 0, ssl=proxy_tls) as server:
        port = server.sockets[0].getsockname()[1]
        monkeypatch.setenv("HTTPS_PROXY", f"{scheme}://user:p%40ss@localhost:{port}")
        client = ssl.create_default_context(cadata=cert.decode())
        client.set_alpn_protocols(["h2"])
        async with asyncio.timeout(5):
            reader, writer = await open_tunnel_stream("edge.test", client)
            try:
                assert writer.get_extra_info("ssl_object").selected_alpn_protocol() == "h2"
                assert await reader.read() == b"connected"
                assert seen[0].startswith(b"CONNECT edge.test:443 HTTP/1.1\r\n")
                assert b"Proxy-Authorization: Basic dXNlcjpwQHNz\r\n" in seen[0]
            finally:
                writer.close()
                await writer.wait_closed()


async def test_tunnel_proxy_refusal(monkeypatch):
    from inkbox.tunnels.client._proxy import open_tunnel_stream

    async def reject(reader, writer):
        await reader.readuntil(b"\r\n\r\n")
        writer.write(b"HTTP/1.1 407 Denied\r\n\r\n")
        await writer.drain()
        writer.close()

    async with await asyncio.start_server(reject, "127.0.0.1", 0) as server:
        port = server.sockets[0].getsockname()[1]
        monkeypatch.setenv("HTTPS_PROXY", f"http://127.0.0.1:{port}")
        with pytest.raises(OSError, match="407"):
            await open_tunnel_stream("edge.test", ssl.create_default_context())


async def test_tunnel_no_proxy(monkeypatch):
    from inkbox.tunnels.client._proxy import open_tunnel_stream

    async def direct(**kwargs):
        assert kwargs == dict(host="dev.internal.test", port=443, ssl=ctx, server_hostname="dev.internal.test")
        return "direct"

    ctx = ssl.create_default_context()
    monkeypatch.setattr(asyncio, "open_connection", direct)
    assert await open_tunnel_stream("dev.internal.test", ctx) == "direct"


@pytest.mark.parametrize("host", ["localhost", "127.0.0.2", "[::1]"])
async def test_forwarding_stays_local(host, monkeypatch):
    from inkbox.tunnels.client._url_forward import local_bypass

    monkeypatch.delenv("NO_PROXY")
    target = f"https://{host}:8080"
    async with httpx.AsyncClient(mounts=local_bypass(target)) as client:
        assert client._transport_for_url(httpx.URL(target)) is client._transport
        assert client._transport_for_url(httpx.URL("https://external.test")) is not client._transport
