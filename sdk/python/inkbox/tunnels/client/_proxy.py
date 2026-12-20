"""Establish the tunnel's verified HTTP/2 connection via an optional proxy."""

from __future__ import annotations

import asyncio
import base64
import ssl

import h11
import httpx
import socksio
from socksio import socks5

from inkbox._proxy import https_proxy
from inkbox.tunnels.client._tls import create_default_verify_context


class ProxyConfigurationError(OSError):
    """A rejected proxy configuration will not recover on reconnect."""


async def _socks_connect(
    reader: asyncio.StreamReader, writer: asyncio.StreamWriter, host: str, proxy: httpx.Proxy,
) -> None:
    """Use remote DNS and consume exactly one SOCKS5 reply before upgrading to TLS."""
    conn = socks5.SOCKS5Connection()
    auth = proxy.raw_auth
    method = socks5.SOCKS5AuthMethod.NO_AUTH_REQUIRED if auth is None else socks5.SOCKS5AuthMethod.USERNAME_PASSWORD
    conn.send(socks5.SOCKS5AuthMethodsRequest([method]))
    writer.write(conn.data_to_send())
    await writer.drain()
    greeting = await reader.readexactly(2)
    if greeting[:1] != b"\x05" or conn.receive_data(greeting).method != method:
        raise ProxyConfigurationError("SOCKS5 proxy rejected the authentication method")
    if auth is not None:
        if not all(1 <= len(part) <= 255 for part in auth):
            raise ProxyConfigurationError("SOCKS5 credentials must be 1–255 bytes each")
        conn.send(socks5.SOCKS5UsernamePasswordRequest(*auth))
        writer.write(conn.data_to_send())
        await writer.drain()
        reply = await reader.readexactly(2)
        if reply[:1] != b"\x01" or not conn.receive_data(reply).success:
            raise ProxyConfigurationError("SOCKS5 proxy rejected credentials")

    conn.send(socks5.SOCKS5CommandRequest.from_address(socks5.SOCKS5Command.CONNECT, (host, 443)))
    writer.write(conn.data_to_send())
    await writer.drain()
    header = await reader.readexactly(4)
    # Reply carries a variable-sized bound address followed by a two-byte port.
    if header[3] == 3:
        length = await reader.readexactly(1)
        header += length
        size = length[0]
    elif header[3] in (1, 4):
        size = 4 if header[3] == 1 else 16
    else:
        raise OSError("Invalid SOCKS5 reply address type")
    result = conn.receive_data(header + await reader.readexactly(size + 2))
    if result.reply_code != socks5.SOCKS5ReplyCode.SUCCEEDED:
        raise OSError("SOCKS5 proxy rejected CONNECT")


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
            if event.status_code == 407:
                raise ProxyConfigurationError("Tunnel proxy rejected CONNECT (HTTP 407)")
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
    try:
        proxy = https_proxy(host)
    except (ValueError, httpx.InvalidURL):
        raise ProxyConfigurationError("Invalid tunnel proxy configuration") from None
    if proxy is None:
        return await asyncio.open_connection(host=host, port=443, ssl=context, server_hostname=host)

    url = proxy.url
    if url.scheme not in ("http", "https", "socks5", "socks5h") or not url.host:
        raise ProxyConfigurationError("Expected an HTTP, HTTPS or SOCKS5 tunnel proxy")
    secure = url.scheme == "https"
    socks = url.scheme in ("socks5", "socks5h")
    default_port = 1080 if socks else (443 if secure else 80)
    reader, writer = await asyncio.open_connection(
        host=url.host, port=url.port or default_port,
        ssl=create_default_verify_context() if secure else None,
        server_hostname=url.host if secure else None,
    )
    try:
        try:
            negotiate = _socks_connect if socks else _connect
            await negotiate(reader, writer, host, proxy)
        except (h11.RemoteProtocolError, socksio.ProtocolError, asyncio.IncompleteReadError) as exc:
            raise OSError("Invalid or incomplete tunnel proxy response") from exc
        await writer.start_tls(context, server_hostname=host)
        return reader, writer
    except BaseException:
        writer.close()
        raise
