"""Computers, hosted-computer observations, admission and organization model keys."""
from __future__ import annotations
import base64
import time
from typing import Any, Literal, NotRequired, TypedDict, cast, get_args
from urllib.parse import quote
from uuid import uuid4
from inkbox._http import HttpTransport
from inkbox.identities.hosting import ExecutionMode, HostingHarness, HostingModel, validate_hosting_model
from inkbox.imessage.types import _validate_idempotency_key

ModelProvider = Literal['openai', 'anthropic', 'deepseek', 'openrouter']
HostingFunding = Literal['organization_key', 'inkbox_credits']


class HostingRoute(TypedDict):
    id: HostingModel
    label: str
    model_author: NotRequired[str]
    protocol: str
    funding: list[HostingFunding]
    context_tokens: int
    output_tokens: int


class HostingProviderCapability(TypedDict):
    id: str
    models: list[HostingModel]
    funding: list[HostingFunding]
    default_model: NotRequired[HostingModel | None]  # Organization key
    routes: NotRequired[list[HostingRoute]]


class HostingCapability(TypedDict):
    harness: HostingHarness
    available: bool
    shape_ids: list[str]
    scoped_model_operations: NotRequired[bool]  # Absent on older images. Treat as false.
    providers: list[HostingProviderCapability]
    image: NotRequired[str | None]
    default_model: NotRequired[HostingModel | None]  # Inkbox credits


class HostingCapabilities(TypedDict):
    version: int
    items: list[HostingCapability]
    catalog_revision: NotRequired[str]
    execution_mode: NotRequired[ExecutionMode]


class HostingAdmission(TypedDict):
    harness: HostingHarness
    tier: NotRequired[str]
    shape_id: NotRequired[str]
    credential_binding_id: NotRequired[str | None]
    default_model: NotRequired[HostingModel]
    catalog_revision: NotRequired[str]


class ModelKey(TypedDict):
    id: str
    name: str
    provider: str
    display_suffix: str | None
    version: int
    revoked: bool
    created_at: NotRequired[str]
    updated_at: NotRequired[str]


class ModelKeyInput(TypedDict):
    provider: ModelProvider
    name: str
    api_key: str


def _validate_model_key(options: ModelKeyInput) -> None:
    if options["provider"] not in get_args(ModelProvider):
        raise ValueError("Unsupported model key provider")


class ModelKeyChange(TypedDict):
    id: str
    version: int
    revoked: bool


class ComputerSoftware(TypedDict):
    harness_version: str | None
    harness_release: str | None
    os: str | None
    os_version: str | None
    model_gateway: str | None


class ComputerTemplate(TypedDict):
    id: str
    total_disk_bytes: int
    requested_free_bytes: int
    harness: HostingHarness | None
    software: ComputerSoftware
    capabilities: list[str]
    compatible_shape_ids: NotRequired[list[str]]


class HostedTemplateDefaults(TypedDict):
    codex: ComputerTemplate | None
    hermes: ComputerTemplate | None
    claude_code: NotRequired[ComputerTemplate | None]
    opencode: NotRequired[ComputerTemplate | None]
    deepseek: NotRequired[ComputerTemplate | None]
    openclaw: NotRequired[ComputerTemplate | None]
    pi: NotRequired[ComputerTemplate | None]


class ComputerTemplates(TypedDict):
    items: list[ComputerTemplate]
    hosted_defaults: HostedTemplateDefaults


class ComputerShape(TypedDict):
    id: str
    vcpus: int
    memory_mib: int
    architecture: str
    available: bool


class ComputerShapes(TypedDict):
    version: int
    items: list[ComputerShape]


class MetricSummary(TypedDict):
    unit: str
    average: float | None
    maximum: float | None
    samples: int
    last_sample_at: str | None


class UsagePoint(TypedDict):
    at: str
    values: dict[str, MetricSummary]


class UsageHistory(TypedDict):
    machine_id: str
    source: str
    resolution_seconds: int
    sample_interval_seconds: int
    missing_intervals: str
    items: list[UsagePoint]


class Conversation(TypedDict):
    id: str
    label: str


class ConversationMessage(TypedDict):
    id: str
    role: str
    text: str
    truncated: bool


class ConversationHistory(TypedDict):
    machine_id: str
    status: str
    session_id: NotRequired[str]
    messages: NotRequired[list[ConversationMessage]]
    next_before: NotRequired[str | None]


class ConversationList(TypedDict):
    machine_id: str
    status: str
    conversations: list[Conversation]
    truncated: NotRequired[bool]


class SessionRun(TypedDict):
    id: str
    state: str
    terminal: bool
    created_at: str


class ComputerPortSetting(TypedDict):
    port: int
    public: bool


class ComputerPort(ComputerPortSetting):
    # Returned once, when this update made the port private or issued its token.
    token: NotRequired[str]


class Computer(TypedDict):
    id: str
    organization_id: str
    # The agent identity that owns the computer.
    identity_id: str | None
    template_id: NotRequired[str | None]
    name: str
    tier: str
    vcpus: int
    memory_mib: int
    disk_bytes: int
    disk_generation: NotRequired[str]
    desired: str
    observed: str
    version: int
    sleep_mode: str
    idle_timeout_seconds: int
    last_activity_at: str
    default_port: NotRequired[int | None]
    ports: NotRequired[list[ComputerPortSetting]]
    ports_version: NotRequired[int]
    software: NotRequired[dict[str, Any] | None]
    # Set on a quarantined fork once it is ready to activate.
    activation_generation: NotRequired[str | None]


class ComputerCreated(TypedDict):
    machine: Computer
    operation_id: str


class ComputerExecSummary(TypedDict):
    id: str
    started_at: str
    state: str
    command_sha256: str | None


class ComputerExecPage(TypedDict):
    items: list[ComputerExecSummary]
    next_cursor: str | None


class ComputerExecStatus(TypedDict):
    id: str
    machine_id: str
    terminal: bool
    receipt: dict[str, Any] | None


class ComputerExecEvent(TypedDict):
    seq: int
    event: dict[str, Any]


class ComputerExecSnapshot(TypedDict):
    events: list[ComputerExecEvent]
    terminal: bool
    receipt: dict[str, Any] | None
    more_output: bool
    next_cursor: int


class ComputerFileTransfer(TypedDict):
    transfer_id: str
    path: str
    disk_generation: str


class ComputerFileInfo(TypedDict):
    version: str
    size_bytes: int


class ComputerOperationStarted(TypedDict):
    operation_id: str


class ComputerOperation(TypedDict):
    id: str
    machine_id: str
    kind: str
    state: Literal['queued', 'dispatching', 'succeeded', 'failed', 'outcome_unknown']
    response: NotRequired[dict[str, Any] | None]
    error_code: str | None
    created_at: str
    updated_at: str


class ComputerUpdated(TypedDict):
    id: str
    version: int
    ports_version: int
    default_port: int | None
    ports: list[ComputerPort]


class ComputerExecResult(TypedDict):
    id: str
    state: Literal['exited', 'cancelled', 'timed_out', 'failed', 'outcome_unknown']
    exit_code: int | None
    signal: int | None
    stdout: str
    stderr: str
    stdout_truncated: bool
    stderr_truncated: bool


class ComputerSnapshot(TypedDict):
    id: str
    source_machine_id: str
    consistency: str
    state: str
    created_at: str


class ComputerSnapshotStarted(TypedDict):
    operation_id: str
    version: int
    snapshot_id: str


class ComputerActivationStarted(TypedDict):
    operation_id: str
    version: int


class ComputerFork(TypedDict):
    workflow_id: str
    machine_id: str
    operation_id: str


_POLL_SECONDS = 1.0
_SETTLED = ('succeeded', 'failed', 'outcome_unknown')
_UNSET: Any = object()


def _key(idempotency_key: str | None) -> dict[str, str]:
    key = idempotency_key if idempotency_key is not None else str(uuid4())
    _validate_idempotency_key(key)
    return {'Idempotency-Key': key}


class ComputersResource:
    def __init__(self, http: HttpTransport):
        self._http = http

    def templates(self) -> ComputerTemplates:
        """Read templates and current hosted defaults without reserving capacity."""
        return cast(ComputerTemplates, self._http.get("/computers/templates", params={"include_all_harnesses": "true", "include_pi": "true"}))

    def shapes(self) -> ComputerShapes:
        """Read supported allocations; availability does not reserve capacity."""
        return cast(ComputerShapes, self._http.get("/computers/shapes"))

    def hosting_capabilities(
        self, *, execution_mode: ExecutionMode = "persistent",
        machine_id: str | None = None, identity_id: str | None = None,
    ) -> HostingCapabilities:
        """Discover creation defaults or the choices for one existing agent."""
        if machine_id is not None and identity_id is not None:
            raise ValueError("Specify only one of machine_id and identity_id")
        params = {"include_pi": "true", "version": "2", "execution_mode": execution_mode}
        if machine_id is not None:
            params["machine_id"] = machine_id
        if identity_id is not None:
            params["identity_id"] = identity_id
        return cast(HostingCapabilities, self._http.get('/computers/hosting/capabilities', params=params))

    def hosting_admission(self, options: HostingAdmission) -> bool:
        """Check the selected configuration without reserving capacity."""
        if "default_model" in options:
            validate_hosting_model(options["default_model"])
        return self._http.post('/computers/hosting/admission', json=options)['allowed']

    def model_keys(self) -> list[ModelKey]:
        return self._http.get('/computers/secret-bindings', params={'version': '2'})['items']

    def model_key(self, key_id: str) -> ModelKey:
        return self._http.get(f'/computers/secret-bindings/{quote(key_id, safe="")}', params={'version': '2'})

    def create_model_key(self, options: ModelKeyInput, *, idempotency_key: str) -> ModelKey:
        _validate_model_key(options)
        _validate_idempotency_key(idempotency_key)
        return self._http.post('/computers/secret-bindings', json=options,
                               headers={'Idempotency-Key': idempotency_key})

    def rotate_model_key(self, key_id: str, options: ModelKeyInput, *, expected_version: int) -> ModelKeyChange:
        _validate_model_key(options)
        return self._http.put(f'/computers/secret-bindings/{quote(key_id, safe="")}',
                              json={**options, 'expected_version': expected_version})

    def revoke_model_key(self, key_id: str) -> ModelKeyChange:
        return self._http.delete_with_response(f'/computers/secret-bindings/{quote(key_id, safe="")}')

    def usage_history(self, machine_id: str, *, window: Literal['1h', '24h', '7d', '30d'] = '24h') -> UsageHistory:
        return cast(UsageHistory, self._http.get(f"/computers/machines/{quote(machine_id, safe='')}/usage/history", params={'window': window}))

    def conversations(self, machine_id: str) -> ConversationList:
        return cast(ConversationList, self._http.get(f"/computers/machines/{quote(machine_id, safe='')}/conversations"))

    def conversation(self, machine_id: str, session_id: str, *, before: str | None = None) -> ConversationHistory:
        return cast(ConversationHistory, self._http.get(f"/computers/machines/{quote(machine_id, safe='')}/conversations", params={'session_id': session_id, 'before': before}))

    def session_runs(self, session_id: str) -> list[SessionRun]:
        return self._http.get(f"/computers/sessions/{quote(session_id, safe='')}/runs")['items']

    @staticmethod
    def _machine(computer_id: str) -> str:
        return f"/computers/machines/{quote(computer_id, safe='')}"

    def create(
        self, *, name: str, template_id: str, shape_id: str, expected_disk_bytes: int | None = None,
        identity_id: str | None = None, idempotency_key: str | None = None,
    ) -> ComputerCreated:
        """Create a computer owned by an agent; it counts against the organization's computer limit.

        An agent API key creates for itself and may omit ``identity_id``. An
        organization key must name the owning agent's ``identity_id``; a paused
        agent returns 409 ``identity_paused``. The computer
        is created stopped: once ``observed`` is ``stopped``, call ``start`` before
        ``exec`` or file calls.
        """
        body: dict[str, Any] = {'name': name, 'template_id': template_id, 'shape_id': shape_id}
        if identity_id is not None:
            body['identity_id'] = identity_id
        if expected_disk_bytes is not None:
            body['expected_disk_bytes'] = expected_disk_bytes
        return self._http.post('/computers/machines', json=body, headers=_key(idempotency_key))

    def list(self, *, after: str | None = None, limit: int = 50) -> list[Computer]:
        """List computers visible to the caller, ordered by ID; pass the last ID as ``after``."""
        return self._http.get('/computers/machines', params={'after': after, 'limit': limit})['items']

    def get(self, computer_id: str) -> Computer:
        return cast(Computer, self._http.get(self._machine(computer_id)))

    def update(
        self, computer_id: str, *, expected_version: int | None = None, name: str | None = None,
        expected_ports_version: int | None = None, ports: list[ComputerPortSetting] | None = None,
        default_port: int | None = _UNSET,
    ) -> ComputerUpdated:
        """Rename a computer or set its ports; ``default_port=None`` clears the default.

        A name change needs ``expected_version``; a port change needs
        ``expected_ports_version``. Private ports return their new token once.
        """
        body: dict[str, Any] = {}
        for field, value in (('expected_version', expected_version), ('name', name),
                             ('expected_ports_version', expected_ports_version), ('ports', ports)):
            if value is not None:
                body[field] = value
        if default_port is not _UNSET:
            body['default_port'] = default_port
        return self._http.patch(self._machine(computer_id), json=body)

    def start(self, computer_id: str, *, idempotency_key: str | None = None) -> ComputerOperationStarted:
        return self._action(computer_id, 'start', idempotency_key)

    def stop(self, computer_id: str, *, idempotency_key: str | None = None) -> ComputerOperationStarted:
        return self._action(computer_id, 'stop', idempotency_key)

    def _action(self, computer_id: str, action: str, idempotency_key: str | None) -> ComputerOperationStarted:
        return self._http.post(f'{self._machine(computer_id)}/actions/{action}', json={}, headers=_key(idempotency_key))

    def delete(self, computer_id: str, *, idempotency_key: str | None = None) -> ComputerOperationStarted:
        """Delete a computer and its disk.

        A hosted agent's computer returns 409 ``hosted_computer``; remove hosting instead.
        """
        return self._http.delete_with_response(self._machine(computer_id), headers=_key(idempotency_key))

    def delete_if_unchanged(
        self, computer_id: str, *, expected_version: int, expected_disk_generation: str,
        idempotency_key: str | None = None,
    ) -> ComputerOperationStarted:
        return self._http.delete_with_response(
            self._machine(computer_id), headers=_key(idempotency_key),
            params={'expected_version': expected_version, 'expected_disk_generation': expected_disk_generation},
        )

    def list_execs(self, computer_id: str, *, after: str | None = None, limit: int = 50) -> ComputerExecPage:
        return self._http.get(f'{self._machine(computer_id)}/execs', params={'after': after, 'limit': limit})

    def get_exec(self, exec_id: str) -> ComputerExecStatus:
        return self._http.get(f"/computers/execs/{quote(exec_id, safe='')}")

    def exec_events(self, exec_id: str, *, after: int = 0) -> ComputerExecSnapshot:
        """Read available events without waiting for the command to finish."""
        return self._http.get(f"/computers/execs/{quote(exec_id, safe='')}/events",
                              params={'snapshot': 'true', 'after': after})

    def cancel_exec(self, exec_id: str) -> ComputerOperationStarted:
        """Request cancellation. Check get_exec for the final outcome."""
        return self._http.post(f"/computers/execs/{quote(exec_id, safe='')}/cancel")

    def operation(self, operation_id: str) -> ComputerOperation:
        return cast(ComputerOperation, self._http.get(f"/computers/operations/{quote(operation_id, safe='')}"))

    def _settle(self, operation_id: str, deadline: float) -> ComputerOperation:
        while True:
            operation = self.operation(operation_id)
            if operation['state'] in _SETTLED:
                return operation
            if time.monotonic() > deadline:
                raise TimeoutError(f'operation {operation_id} did not finish')
            time.sleep(_POLL_SECONDS)

    def exec(
        self, computer_id: str, command: str | list[str], *, cwd: str = '/',
        env: dict[str, str] | None = None, timeout_seconds: int = 300,
        output_limit_bytes: int = 1048576, idempotency_key: str | None = None,
    ) -> ComputerExecResult:
        """Run a command on a running computer and wait for it to finish.

        A string runs through ``/bin/sh -c``; a list is an argv whose first
        item is an absolute path. Output beyond ``output_limit_bytes`` per
        stream, or output that could not be read in full, is marked truncated.
        ``outcome_unknown`` means the command may have run.
        """
        argv = ['/bin/sh', '-c', command] if isinstance(command, str) else list(command)
        spec = {'argv': argv, 'env': env or {}, 'cwd': cwd, 'timeout_ms': timeout_seconds * 1000,
                'output_limit_bytes': output_limit_bytes}
        started = self._http.post(f'{self._machine(computer_id)}/execs', json=spec, headers=_key(idempotency_key))
        exec_id = started['id']
        exec_path = f"/computers/execs/{quote(exec_id, safe='')}"
        deadline = time.monotonic() + timeout_seconds + 60
        operation = self._settle(started['operation_id'], deadline)
        if operation['state'] != 'succeeded':
            # An uncertain dispatch may still have run the command.
            definite = operation['state'] == 'failed' and operation.get('error_code') != 'outcome_unknown'
            return {'id': exec_id, 'state': 'failed' if definite else 'outcome_unknown', 'exit_code': None,
                    'signal': None, 'stdout': '', 'stderr': '', 'stdout_truncated': False, 'stderr_truncated': False}
        while not (final := self._http.get(exec_path))['terminal']:
            if time.monotonic() > deadline:
                raise TimeoutError(f'exec {exec_id} did not finish')
            time.sleep(_POLL_SECONDS)
        receipt = final.get('receipt') or {}
        want_out, want_err = receipt.get('stdout_bytes') or 0, receipt.get('stderr_bytes') or 0
        # The event stream can end early; reread it a bounded number of times.
        for _ in range(3):
            stdout, stderr = bytearray(), bytearray()
            for event in self._http.iter_sse(f'{exec_path}/events'):
                stdout += base64.b64decode(event.get('stdout', {}).get('data_base64', ''))
                stderr += base64.b64decode(event.get('stderr', {}).get('data_base64', ''))
            if len(stdout) >= want_out and len(stderr) >= want_err:
                break
        return {'id': exec_id, 'state': receipt.get('state', 'outcome_unknown'),
                'exit_code': receipt.get('exit_code'), 'signal': receipt.get('signal'),
                'stdout': stdout.decode('utf-8', 'replace'), 'stderr': stderr.decode('utf-8', 'replace'),
                'stdout_truncated': receipt.get('stdout_truncated', False) or len(stdout) < want_out,
                'stderr_truncated': receipt.get('stderr_truncated', False) or len(stderr) < want_err}

    def inspect_file(self, computer_id: str, file: ComputerFileTransfer) -> ComputerFileInfo:
        """Reuse the transfer ID and returned version for reads or deletion."""
        return self._http.post(f'{self._machine(computer_id)}/files/transfers', json={**file, 'action': 'inspect'})

    def abort_file_transfer(self, computer_id: str, file: ComputerFileTransfer) -> dict[str, bool]:
        return self._http.post(f'{self._machine(computer_id)}/files/transfers', json={**file, 'action': 'abort'})

    def read_file_chunk(self, computer_id: str, file: ComputerFileTransfer, *, version: str, offset: int) -> bytes:
        transfer = quote(file['transfer_id'], safe='')
        return self._http.get_bytes(
            f'{self._machine(computer_id)}/files/transfers/{transfer}', accept='application/octet-stream',
            params={'path': file['path'], 'disk_generation': file['disk_generation'], 'offset': offset, 'version': version},
        )

    def write_file_chunk(
        self, computer_id: str, file: ComputerFileTransfer, content: bytes, *, offset: int,
    ) -> dict[str, int]:
        transfer = quote(file['transfer_id'], safe='')
        return self._http.put_bytes(
            f'{self._machine(computer_id)}/files/transfers/{transfer}', content=content,
            params={'path': file['path'], 'disk_generation': file['disk_generation'], 'offset': offset},
        )

    def publish_file(
        self, computer_id: str, file: ComputerFileTransfer, *, size_bytes: int, sha256: str,
        idempotency_key: str | None = None,
    ) -> ComputerOperationStarted:
        """Publish staged bytes only if the destination does not exist."""
        return self._http.post(
            f'{self._machine(computer_id)}/files/transfers', headers=_key(idempotency_key),
            json={**file, 'action': 'publish', 'size_bytes': size_bytes, 'sha256': sha256},
        )

    def delete_file(
        self, computer_id: str, file: ComputerFileTransfer, *, version: str, idempotency_key: str | None = None,
    ) -> ComputerOperationStarted:
        return self._http.delete_with_response(f'{self._machine(computer_id)}/files', json={**file, 'version': version},
                                               headers=_key(idempotency_key))

    def restore_file(
        self, computer_id: str, file: ComputerFileTransfer, *, version: str, idempotency_key: str | None = None,
    ) -> ComputerOperationStarted:
        """Recover a disputed file with its deletion details and a new idempotency key."""
        return self._http.post(f'{self._machine(computer_id)}/files/transfers',
                               json={**file, 'action': 'restore', 'version': version}, headers=_key(idempotency_key))

    def read_file(self, computer_id: str, path: str) -> bytes:
        """Read a whole file from a running computer."""
        data, offset = bytearray(), 0
        while True:
            response = self._http.get_raw(f'{self._machine(computer_id)}/files', accept='application/octet-stream',
                                          params={'path': path, 'offset': offset, 'max_bytes': 5000000})
            data += response.content
            if response.headers.get('x-eof') == 'true' or not response.content:
                return bytes(data)
            offset = int(response.headers['x-next-offset'])

    def write_file(
        self, computer_id: str, path: str, content: bytes | str, *, mode: int = 0o600,
        idempotency_key: str | None = None,
    ) -> ComputerOperation:
        """Write up to 5 MB to an absolute path on a running computer and wait for the write to settle."""
        data = content.encode() if isinstance(content, str) else content
        started = self._http.put_bytes(f'{self._machine(computer_id)}/files', content=data,
                                       params={'path': path, 'mode': mode}, headers=_key(idempotency_key))
        return self._settle(started['operation_id'], time.monotonic() + 120)

    def snapshots(self, computer_id: str) -> list[ComputerSnapshot]:
        return self._http.get(f'{self._machine(computer_id)}/snapshots')['items']

    def create_snapshot(
        self, computer_id: str, *, expected_version: int, idempotency_key: str | None = None,
    ) -> ComputerSnapshotStarted:
        """Snapshot a stopped or sleeping computer's disk; the snapshot is ready once its state is ``ready``."""
        return self._http.post(f'{self._machine(computer_id)}/snapshots', json={'expected_version': expected_version},
                               headers=_key(idempotency_key))

    def fork(
        self, computer_id: str, *, snapshot_id: str, name: str, expected_version: int,
        idempotency_key: str | None = None,
    ) -> ComputerFork:
        """Create a new computer from a ready snapshot, owned by the same agent.

        The fork counts against the organization's computer limit and starts
        quarantined; poll ``get`` until ``activation_generation`` is set, then
        ``activate`` it. Hosted agents' computers cannot be forked (409
        ``hosted_computer``).
        """
        return self._http.post(f'{self._machine(computer_id)}/forks',
                               json={'snapshot_id': snapshot_id, 'destination_name': name,
                                     'expected_version': expected_version},
                               headers=_key(idempotency_key))

    def activate(
        self, computer_id: str, *, generation: str, expected_version: int,
        idempotency_key: str | None = None,
    ) -> ComputerActivationStarted:
        """Activate a quarantined fork; it stays stopped until started.

        Pass the computer's ``activation_generation`` and ``version``. Files the
        source computer held, including any secrets, are copied as they were.
        """
        return self._http.post(
            f'{self._machine(computer_id)}/actions/activate',
            json={'expected_version': expected_version, 'generation': generation,
                  'acknowledge_copied_secrets': True},
            headers=_key(idempotency_key),
        )
