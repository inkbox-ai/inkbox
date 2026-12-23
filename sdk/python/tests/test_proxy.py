"""Environment proxy selection and tunnel CONNECT behavior."""

import asyncio
import ssl
from unittest.mock import AsyncMock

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


@pytest.mark.parametrize("scheme", ["bare", "http", "https", "socks5", "socks5h"])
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
            if scheme.startswith("socks"):
                method = b"\x02" if scheme == "socks5" else b"\x00"
                assert await reader.readexactly(3) == b"\x05\x01" + method
                writer.write(b"\x05" + method)
                if scheme == "socks5":
                    assert await reader.readexactly(11) == b"\x01\x04user\x04p@ss"
                    writer.write(b"\x01\x00")
                seen.append(await reader.readexactly(16))
                writer.write(b"\x05\x00\x00\x01\x7f\x00\x00\x01\x00\x50")
            else:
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
        auth = "" if scheme == "socks5h" else "user:p%40ss@"
        monkeypatch.delenv("HTTPS_PROXY")
        prefix = "" if scheme == "bare" else f"{scheme}://"
        monkeypatch.setenv("ALL_PROXY", f"{prefix}{auth}localhost:{port}")
        with HttpTransport("test", "https://inkbox.ai") as transport:
            rest = transport._client
            assert rest._transport_for_url(httpx.URL("https://inkbox.ai")) is not rest._transport
        client = ssl.create_default_context(cadata=cert.decode())
        client.set_alpn_protocols(["h2"])
        async with asyncio.timeout(5):
            reader, writer = await open_tunnel_stream("edge.test", client)
            try:
                assert writer.get_extra_info("ssl_object").selected_alpn_protocol() == "h2"
                assert await reader.read() == b"connected"
                if scheme.startswith("socks"):
                    assert seen == [b"\x05\x01\x00\x03\x09edge.test\x01\xbb"]
                else:
                    assert seen[0].startswith(b"CONNECT edge.test:443 HTTP/1.1\r\n")
                    assert b"Proxy-Authorization: Basic dXNlcjpwQHNz\r\n" in seen[0]
            finally:
                writer.close()
                await writer.wait_closed()


@pytest.mark.parametrize("reply, reason", [
    (b"HTTP/1.1 407 Denied\r\n\r\n", "407"),
    (b"", "Invalid"),
    (b"garbage\r\n\r\n", "Invalid"),
])
async def test_tunnel_proxy_refusal(monkeypatch, reply, reason):
    from inkbox.tunnels.client._proxy import open_tunnel_stream

    async def reject(reader, writer):
        await reader.readuntil(b"\r\n\r\n")
        writer.write(reply)
        await writer.drain()
        writer.close()

    async with await asyncio.start_server(reject, "127.0.0.1", 0) as server:
        port = server.sockets[0].getsockname()[1]
        monkeypatch.setenv("HTTPS_PROXY", f"http://127.0.0.1:{port}")
        with pytest.raises(OSError, match=reason):
            await open_tunnel_stream("edge.test", ssl.create_default_context())


async def test_tunnel_no_proxy(monkeypatch):
    from inkbox.tunnels.client._proxy import open_tunnel_stream

    async def direct(**kwargs):
        assert kwargs == dict(host="dev.internal.test", port=443, ssl=ctx, server_hostname="dev.internal.test")
        return "direct"

    ctx = ssl.create_default_context()
    monkeypatch.setattr(asyncio, "open_connection", direct)
    assert await open_tunnel_stream("dev.internal.test", ctx) == "direct"


@pytest.mark.parametrize("host", ["localhost", "127.0.0.2", "[::1]", "[0:0:0:0:0:0:0:1]", "[::ffff:127.0.0.1]"])
async def test_forwarding_stays_local(host, monkeypatch):
    from inkbox._proxy import forwarding_client
    from inkbox.tunnels.client._url_forward import local_bypass

    monkeypatch.delenv("NO_PROXY")
    target = f"https://{host}:8080"
    async with forwarding_client(verify=True, timeout=30.0, bypass=local_bypass(target)) as client:
        assert client._transport_for_url(httpx.URL(target)) is client._transport
        assert client._transport_for_url(httpx.URL("https://external.test")) is not client._transport


@pytest.mark.parametrize("variable", ["HTTPS_PROXY", "ALL_PROXY"])
@pytest.mark.parametrize("mode", ["edge", "passthrough"])
async def test_socks5h_forwards_local_webhooks(variable, mode, monkeypatch):
    """HTTPX 0.27 rejects raw socks5h URLs even for a bypassed local request."""
    from inkbox.tunnels.client._dispatch import DispatchRequest, UpstreamUrlDispatch
    from test_tunnels_https_upstream import _CapturingSink, _empty_body
    from test_tunnels_runtime import _make_envelope, _make_runtime

    monkeypatch.delenv("HTTPS_PROXY")
    monkeypatch.delenv("NO_PROXY")
    monkeypatch.setenv(variable, "socks5h://127.0.0.1:1080")
    requests = []

    async def local(reader, writer):
        requests.append(await reader.readuntil(b"\r\n\r\n"))
        writer.write(b"HTTP/1.1 200 OK\r\nContent-Length: 2\r\nConnection: close\r\n\r\nok")
        await writer.drain()
        writer.close()

    async with await asyncio.start_server(local, "127.0.0.1", 0) as server:
        target = f"http://127.0.0.1:{server.sockets[0].getsockname()[1]}"
        if mode == "edge":
            runtime = _make_runtime(forward_to=target)
            runtime._post_response = AsyncMock()
            try:
                await runtime._dispatch(_make_envelope())
                assert runtime._post_response.await_args.kwargs["status"] == 200
                client = runtime._ensure_http_client()
                # Offloaded bodies must still use the proxy for external URLs.
                assert client._transport_for_url(httpx.URL("https://external.test")) is not client._transport
            finally:
                await runtime.aclose()
        else:
            dispatch = UpstreamUrlDispatch(
                forward_to=target, public_host="agent.test",
                max_inbound_body_bytes=1024, max_outbound_body_bytes=1024,
            )
            try:
                sink = _CapturingSink()
                await dispatch.dispatch(DispatchRequest("POST", "/webhook", [], _empty_body()), sink)
                assert sink.head.status == 200
                assert sink.body == b"ok"
            finally:
                await dispatch.aclose()
    assert len(requests) == 1
    assert requests[0].startswith(b"POST /webhook ")


async def test_invalid_proxy_does_not_reconnect(monkeypatch):
    from inkbox.tunnels.client._proxy import ProxyConfigurationError
    from test_tunnels_reconnect import _runtime

    monkeypatch.setenv("HTTPS_PROXY", "ftp://invalid.test")
    runtime = _runtime()
    async with asyncio.timeout(2):
        with pytest.raises(ProxyConfigurationError):
            await runtime.serve_forever()
    assert runtime.status == "closed"
