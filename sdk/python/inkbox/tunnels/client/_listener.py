"""
inkbox/tunnels/client/_listener.py

The public ``TunnelListener`` returned by ``inkbox.tunnels.connect(...)``,
plus the connect entry-point itself.

The runtime starts on the caller's running asyncio loop or in a background
thread for synchronous callers. Waiting joins the existing runtime.
"""

from __future__ import annotations

import asyncio
import logging
import signal
import threading
from concurrent.futures import Future
from datetime import datetime
from pathlib import Path
from typing import TYPE_CHECKING, Any

from inkbox.tunnels.client._bootstrap import (
    TunnelBundle,
    bootstrap,
    validate_pool_size,
)
from inkbox.tunnels.client._runtime import (
    DEFAULT_INBOUND_BODY_BYTES,
    DEFAULT_OUTBOUND_BODY_BYTES,
    StatusCallback,
    TunnelRuntime,
    TunnelRuntimeStatus,
)
from inkbox.tunnels.client._url_forward import validate_forward_target
from inkbox.tunnels.types import Tunnel

if TYPE_CHECKING:
    from inkbox.client import Inkbox


logger = logging.getLogger("inkbox.tunnels")


class TunnelListener:
    """A live tunnel.

    Returned by :meth:`inkbox.tunnels.connect`. Use :meth:`wait` for sync
    callers (blocks until ``close()`` or ``KeyboardInterrupt``) or
    :meth:`serve_forever` / :meth:`aclose` if you're already inside an
    event loop. Use :meth:`close` or :meth:`aclose` when finished.

    Attributes:
        public_url: ``https://{public_host}``.
        tunnel: A snapshot of the :class:`Tunnel` resource record taken
            at bootstrap. Not refreshed; call ``inkbox.tunnels.get(id)``
            for live state.
        status: Current local runtime state.
        is_connected: Whether the local runtime is currently connected.
        last_connected_at: UTC time of the latest successful connection.
    """

    def __init__(
        self,
        *,
        bundle: TunnelBundle,
        runtime: TunnelRuntime,
    ) -> None:
        self._bundle = bundle
        self._runtime = runtime
        self._thread: threading.Thread | None = None
        self._thread_task: asyncio.Task[None] | None = None
        self._loop: asyncio.AbstractEventLoop | None = None
        self._stopped: Future[None] = Future()
        self._serve_task: asyncio.Task[None] | None = None
        # Captured exception from the background runner; re-raised by
        # ``wait()`` after the runtime exits so a permanent auth failure
        # (or any other fatal) doesn't return a clean ``None``.
        self._runtime_error: BaseException | None = None

    # --- public surface -----------------------------------------------------

    @property
    def public_url(self) -> str:
        return f"https://{self._bundle.public_host}"

    @property
    def tunnel(self) -> Tunnel:
        return self._bundle.tunnel

    @property
    def status(self) -> TunnelRuntimeStatus:
        return self._runtime.status

    @property
    def is_connected(self) -> bool:
        return self._runtime.is_connected

    @property
    def last_connected_at(self) -> datetime | None:
        return self._runtime.last_connected_at

    # --- sync API -----------------------------------------------------------

    def wait(self) -> None:
        """Block until shutdown.

        Catches ``KeyboardInterrupt``: drives a clean shutdown via
        :meth:`close`, then re-raises so callers can layer their own
        cleanup. Also installs a SIGTERM handler when invoked on the
        main thread.
        """
        if not self._stopped.done() and self._on_owner_loop():
            raise RuntimeError("Use await listener.serve_forever() on the tunnel event loop")
        if self._serve_task is None:
            self._start_thread_if_needed()
        sigterm_handler_installed = False
        original_sigterm = None
        if threading.current_thread() is threading.main_thread():
            try:
                original_sigterm = signal.signal(signal.SIGTERM, self._signal_handler)
                sigterm_handler_installed = True
            except (ValueError, OSError):
                pass
        try:
            try:
                while not self._stopped.done():
                    try:
                        self._stopped.result(timeout=1.0)
                    except TimeoutError:
                        pass
            except KeyboardInterrupt:
                self._close(raise_on_timeout=False)
                raise
        finally:
            if sigterm_handler_installed:
                try:
                    signal.signal(signal.SIGTERM, original_sigterm)
                except (ValueError, OSError):
                    pass
        # The runtime thread captures fatal exceptions (e.g. permanent
        # auth failure from /_system/hello) and stores them here. We
        # surface them after _stopped fires so callers can't mistake a
        # bad-secret crash for a clean shutdown.
        if self._runtime_error is not None:
            err = self._runtime_error
            self._runtime_error = None
            raise err

    def close(self) -> None:
        """Sync graceful shutdown.

        Raises:
            TimeoutError: If the runtime thread does not stop within 30 seconds.
        """
        self._close(raise_on_timeout=True)

    def _close(self, *, raise_on_timeout: bool) -> None:
        loop = self._loop
        if self._serve_task is not None:
            if self._on_owner_loop():
                raise RuntimeError("Use await listener.aclose() on the tunnel event loop")
            if loop is not None and loop.is_running():
                asyncio.run_coroutine_threadsafe(self.aclose(), loop).result(timeout=30)
            return
        if self._thread is not None:
            if loop is not None and self._thread_task is not None and not self._stopped.done():
                # Interrupt a pending dial or backoff. The runner owns cleanup.
                try:
                    loop.call_soon_threadsafe(self._thread_task.cancel)
                except RuntimeError:
                    if not loop.is_closed():
                        raise
            if self._thread is threading.current_thread():
                return
            self._thread.join(timeout=30.0)
            if self._thread.is_alive():
                message = "tunnel runtime thread did not stop within 30 seconds"
                if raise_on_timeout:
                    raise TimeoutError(message)
                logger.error(message)
        elif self._runtime.status != "closed":
            self._runtime._stop.set()
            self._runtime._notify_status("closed")

    # --- async API ----------------------------------------------------------

    async def serve_forever(self) -> None:
        """Wait for the current tunnel, starting it if startup was deferred."""
        if self._thread is not None:
            # connect() may have run in a worker via asyncio.to_thread().
            # Don't block the caller's loop or start a second connection.
            try:
                await asyncio.shield(asyncio.wrap_future(self._stopped))
            except asyncio.CancelledError:
                await self.aclose()
                raise
            if self._runtime_error is not None:
                raise self._runtime_error
            return
        if self._serve_task is None:
            self._start()
        assert self._serve_task is not None
        await self._serve_task

    async def aclose(self) -> None:
        """Async graceful shutdown."""
        if self._thread is not None:
            await asyncio.to_thread(self.close)
            return
        await self._runtime.aclose()
        if self._serve_task is not None and not self._serve_task.done():
            self._serve_task.cancel()
            try:
                await self._serve_task
            except (asyncio.CancelledError, Exception):
                pass

    # --- internals ----------------------------------------------------------

    def _on_owner_loop(self) -> bool:
        try:
            return asyncio.get_running_loop() is self._loop
        except RuntimeError:
            return False

    def _start(self) -> None:
        try:
            loop = asyncio.get_running_loop()
        except RuntimeError:
            self._start_thread_if_needed()
            return
        self._loop = loop
        self._serve_task = loop.create_task(self._runtime.serve_forever())
        self._serve_task.add_done_callback(self._on_task_done)

    def _on_task_done(self, task: asyncio.Task[None]) -> None:
        # Observe early failures even when nobody is waiting yet. Awaiting
        # the task later still raises the original exception.
        if not task.cancelled():
            self._runtime_error = task.exception()
        self._stopped.set_result(None)

    def _signal_handler(self, signum: int, frame: object) -> None:
        logger.info("received signal %s; shutting down listener", signum)
        self._close(raise_on_timeout=False)

    def _start_thread_if_needed(self) -> None:
        if self._thread is not None:
            return
        ready: Future[None] = Future()

        async def _run() -> None:
            self._loop = asyncio.get_running_loop()
            self._thread_task = asyncio.current_task()
            ready.set_result(None)
            try:
                await self._runtime.serve_forever()
            finally:
                await self._runtime.aclose()

        def _runner() -> None:
            try:
                asyncio.run(_run())
            except asyncio.CancelledError:
                logger.debug("runtime cancelled", exc_info=True)
            except Exception as err:
                if not ready.done():
                    ready.set_exception(err)
                self._runtime_error = err
                logger.debug("runtime exited with error", exc_info=True)
            finally:
                self._stopped.set_result(None)

        self._thread = threading.Thread(
            target=_runner, name="inkbox-tunnel-runtime", daemon=True,
        )
        self._thread.start()
        ready.result()


def connect(
    inkbox: Inkbox,
    *,
    name: str,
    forward_to: str | Any,
    data_plane_zone: str | None = None,
    state_dir: str | Path | None = None,
    pool_size: int | None = None,
    auto_start: bool = True,
    on_status: StatusCallback | None = None,
    max_inbound_body_bytes: int = DEFAULT_INBOUND_BODY_BYTES,
    max_outbound_body_bytes: int = DEFAULT_OUTBOUND_BODY_BYTES,
    allow_remote_forwarding: bool = False,
    enable_h2_transcode: bool = True,
    forward_to_verify_tls: bool = True,
    forward_to_ca_bundle: bytes | str | None = None,
) -> TunnelListener:
    """Bring a tunnel online from this process.

    By default connection attempts begin in the background. Check
    ``is_connected`` for readiness. Use ``wait()`` to keep a script alive.

    The tunnel must already exist for the calling org. Provision one via
    ``inkbox.create_identity(<handle>, ...)`` if it doesn't.
    Data-plane authentication uses the same API key the ``inkbox``
    client was constructed with — an identity-scoped key must match
    the tunnel's identity, or an admin-scoped key in the same org.

    Args:
        inkbox: An :class:`Inkbox` SDK client.
        name: The tunnel name (= the owning identity's agent handle).
        forward_to: Either a URL string (``"http://localhost:8080"``)
            or an in-process app callable matching
            ``async def app(scope, receive, send)``. URL forwarding is
            required for passthrough mode.
        data_plane_zone: Expert-only override for the data-plane h2
            endpoint. Most users should leave this unset.
        state_dir: Where ``state.json`` (and passthrough key/cert) live.
            Defaults to ``~/.inkbox/tunnels/{name}``.
        auto_start: Set to False to defer startup until ``wait()`` or
            ``serve_forever()``.
        pool_size: Optional override for the parked-intake pool size
            (1-32). Omit to let the server decide.
        on_status: Callback invoked with status strings
            (``"connecting"``, ``"connected"``, ``"reconnecting"``,
            ``"closed"``, ``"superseded"``).
        max_inbound_body_bytes: Cap on materialized inbound bodies;
            oversize requests get a 413 to the third party.
        max_outbound_body_bytes: Cap on materialized outbound bodies;
            oversize responses get a 502 to the third party.
        allow_remote_forwarding: Bypass the loopback-only allowlist for
            ``forward_to``. Review the SSRF tradeoff before enabling.
        enable_h2_transcode: Default ``True``. When ``False``,
            passthrough advertises only ``http/1.1`` in ALPN.
    """
    validate_pool_size(pool_size)

    if isinstance(forward_to, str):
        validate_forward_target(
            forward_to, allow_remote_forwarding=allow_remote_forwarding,
        )

    if state_dir is None:
        state_path = Path.home() / ".inkbox" / "tunnels" / name
    else:
        state_path = Path(state_dir)

    # ALPN advertised in passthrough. enable_h2_transcode=True (default)
    # advertises h2 + http/1.1 so the third party can negotiate either;
    # h1 inbound goes through the parser, h2 inbound goes through the
    # transcoder. Setting this False is the ALPN-only escape hatch.
    alpn_protocols: tuple[str, ...] = (
        ("h2", "http/1.1") if enable_h2_transcode else ("http/1.1",)
    )

    bundle = bootstrap(
        inkbox=inkbox,
        name=name,
        state_dir=state_path,
        data_plane_zone_override=data_plane_zone,
        alpn_protocols=alpn_protocols,
    )

    runtime = TunnelRuntime(
        tunnel_id=bundle.tunnel.id,
        api_key=inkbox._api_key,  # type: ignore[attr-defined]
        zone=bundle.zone,
        public_host=bundle.public_host,
        pool_size=pool_size,
        forward_to=forward_to,
        tls_terminator=bundle.tls_terminator,
        max_inbound_body_bytes=max_inbound_body_bytes,
        max_outbound_body_bytes=max_outbound_body_bytes,
        on_status=on_status,
        forward_to_verify_tls=forward_to_verify_tls,
        forward_to_ca_bundle=forward_to_ca_bundle,
    )
    listener = TunnelListener(bundle=bundle, runtime=runtime)
    if auto_start:
        listener._start()
    return listener
