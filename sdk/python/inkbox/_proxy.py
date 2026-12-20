"""Apply HTTPX's environment routing even with a custom retry transport."""

from __future__ import annotations

import httpx
from httpx._utils import URLPattern, get_environment_proxies


def proxy_mounts(retries: int) -> dict[str, httpx.BaseTransport | None]:
    """Mirror HTTPX's proxy mounts. A None route uses the direct transport."""
    return {
        pattern: httpx.HTTPTransport(proxy=proxy, retries=retries) if proxy else None
        for pattern, proxy in get_environment_proxies().items()
    }


def https_proxy(host: str) -> httpx.Proxy | None:
    """Select the same route for a tunnel as for a regular HTTPS request."""
    url = httpx.URL(scheme="https", host=host)
    routes = get_environment_proxies()
    for pattern in sorted(map(URLPattern, routes)):
        if pattern.matches(url):
            proxy = routes[pattern.pattern]
            return httpx.Proxy(proxy) if proxy else None
    return None
