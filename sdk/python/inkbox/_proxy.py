"""Apply HTTPX's environment routing even with a custom retry transport."""

from __future__ import annotations

import ssl

import httpx


def _routes() -> dict[str, str | None]:
    """Normalize SOCKS5H for HTTPX 0.27. HTTPcore sends hostnames to the proxy."""
    from httpx._utils import get_environment_proxies

    return {
        key: ("socks5://" + value.removeprefix("socks5h://") if value and value.startswith("socks5h://") else value)
        for key, value in get_environment_proxies().items()
    }


def proxy_mounts(retries: int) -> dict[str, httpx.BaseTransport | None]:
    """Mirror HTTPX's proxy mounts. A None route uses the direct transport."""
    return {
        pattern: httpx.HTTPTransport(proxy=proxy, retries=retries) if proxy else None
        for pattern, proxy in _routes().items()
    }


def forwarding_client(
    *,
    verify: bool | ssl.SSLContext | str,
    timeout: float | httpx.Timeout,
    bypass: dict[str, None],
    limits: httpx.Limits | None = None,
) -> httpx.AsyncClient:
    """Apply normalized proxy routes before HTTPX parses any environment URLs."""
    limits = limits or httpx.Limits(max_connections=100, max_keepalive_connections=20)

    # An explicit transport prevents a second, unnormalized environment read
    # by AsyncClient. Keep the normal CA lookup and pool limits on every route.
    def transport(proxy: str | None = None) -> httpx.AsyncHTTPTransport:
        return httpx.AsyncHTTPTransport(verify=verify, limits=limits, proxy=proxy)

    routes = {**_routes(), **bypass}
    return httpx.AsyncClient(
        transport=transport(),
        mounts={key: transport(proxy) if proxy else None for key, proxy in routes.items()},
        timeout=timeout,
    )


def https_proxy(host: str) -> httpx.Proxy | None:
    """Select the same route for a tunnel as for a regular HTTPS request."""
    from httpx._utils import URLPattern

    url = httpx.URL(scheme="https", host=host)
    routes = _routes()
    for pattern in sorted(map(URLPattern, routes)):
        if pattern.matches(url):
            proxy = routes[pattern.pattern]
            return httpx.Proxy(proxy) if proxy else None
    return None
