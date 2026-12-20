"""Establish the tunnel's verified HTTP/2 connection via an optional HTTP proxy."""

from __future__ import annotations

import asyncio
import base64
import ssl

import h11
import httpx

from inkbox._proxy import https_proxy
from inkbox.tunnels.client._tls import create_default_verify_context


async def _connect(
    reader: asyncio.StreamReader,
    writer: asyncio.StreamWriter,
    host: str,
    proxy: httpx.Proxy,
) -> None:
    """Negotiate CONNECT without exposing API credentials to the proxy."""
    authority = httpx.URL(scheme="https", host=host).netloc + b":443"
    headers = [(b"Host", authority)]
    if proxy.raw_auth is not None:
        auth = base64.b64encode(b":".join(proxy.raw_auth))
        headers.append((b"Proxy-Authorization", b"Basic " + auth))

    conn = h11.Connection(h11.CLIENT)
    writer.write(conn.send(h11.Request(method=b"CONNECT", target=authority, headers=headers)))
    writer.write(conn.send(h11.EndOfMessage()))
    await writer.drain()
    while True:
        event = conn.next_event()
        if event is h11.NEED_DATA:
            conn.receive_data(await reader.read(4096))
        elif isinstance(event, h11.InformationalResponse):
            continue
        elif isinstance(event, h11.Response):
            if not 200 <= event.status_code < 300:
                raise OSError(f"Tunnel proxy rejected CONNECT (HTTP {event.status_code})")
            if conn.trailing_data[0]:
                raise OSError("Unexpected proxy data before tunnel TLS")
            return
        else:
            raise OSError("Invalid tunnel proxy response")


async def open_tunnel_stream(
    host: str, context: ssl.SSLContext,
) -> tuple[asyncio.StreamReader, asyncio.StreamWriter]:
    """Use the caller's timeout and preserve origin TLS verification and ALPN."""
    proxy = https_proxy(host)
    if proxy is None:
        return await asyncio.open_connection(host=host, port=443, ssl=context, server_hostname=host)

    url = proxy.url
    if url.scheme not in ("http", "https") or not url.host:
        raise ValueError("Tunnel proxy must be an HTTP or HTTPS URL")
    secure = url.scheme == "https"
    reader, writer = await asyncio.open_connection(
        host=url.host, port=url.port or (443 if secure else 80),
        ssl=create_default_verify_context() if secure else None,
        server_hostname=url.host if secure else None,
    )
    try:
        await _connect(reader, writer, host, proxy)
        await writer.start_tls(context, server_hostname=host)
        return reader, writer
    except BaseException:
        writer.close()
        raise
