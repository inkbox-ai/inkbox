"""Apply HTTPX's environment routing even with a custom retry transport."""

from __future__ import annotations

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
