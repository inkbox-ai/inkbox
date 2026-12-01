# Plan: Canadian phone numbers in the SDKs and CLI

Remove this file in the commit that completes the work.

## Goal

Phone number provisioning accepts an optional `country`. `"US"` is the default and `"CA"` requests a Canadian local number. With `country="CA"`, `state` takes a province or territory code (for example `"ON"`). Omitting `country` sends exactly what is sent today.

Canadian numbers can send and receive texts as soon as they are provisioned; there is no registration step to wait for.

Response models already expose `country` and `state` in all three SDKs. Only request shapes change.

## Wire format

`country` is an optional string on:

- `POST /api/v1/phone/numbers`
- the nested `phone_number` object of `POST /api/v1/identities`

Send the field only when the caller supplied it.

## Python (`sdk/python`)

- `inkbox/phone/resources/numbers.py`: `provision(*, agent_handle, type="local", state=None, country=None)`.
- `inkbox/agent_identity.py`: `provision_phone_number(*, type="local", state=None, country=None)`.
- `inkbox/identities/types.py`: `IdentityPhoneNumberCreateOptions` gains `country`; include it in `to_wire`.
- Docstrings: `state` is a US state or Canadian province code depending on `country`.

## TypeScript (`sdk/typescript`)

- `src/phone/resources/numbers.ts`: `provision({ agentHandle, type?, state?, country? })`.
- `src/agent_identity.ts`: `provisionPhoneNumber({ type?, state?, country? })`.
- `src/identities/types.ts`: the identity phone-number create options gain `country`, mapped to the wire object.

## Rust (`sdk/rust`)

The existing methods take positional arguments (`provision(agent_handle, type_, state)`), so adding an argument would break callers.

- Keep the existing signatures unchanged.
- Add an additive entry point that accepts a country, in the style the crate already uses for optional parameters (an options struct or a `_with` method — follow the nearest existing precedent).
- `src/identities/types.rs`: the identity phone-number create struct has public fields and is not `#[non_exhaustive]`. Adding a field breaks struct literals. Follow the crate's existing precedent for this situation and record it under Compatibility in the changelog.
- Add a wire test for provisioning; there is none today.

## CLI (`cli`)

- `src/commands/number.ts`: `inkbox number provision` gains `--country <country>` (`US` default, `CA`). Update the `--state` help to "State or province code".
- Show `country` and `state` in `number provision` and `number list` output where they are missing.

## Tests

Wire-payload tests in each language: `country` is sent when given and absent when not.

- `sdk/python/tests/test_numbers.py`, `test_identities.py`
- `sdk/typescript/tests/phone/numbers.test.ts`, `tests/identities/identities.test.ts`, `tests/agent_identity.test.ts`
- Rust: new provisioning wire test
- CLI: command test for `--country` if the command has test coverage today

## Docs and skills in this repo

- Package READMEs that show phone provisioning.
- `skills/inkbox-python`, `skills/inkbox-ts`, `skills/inkbox-cli`, `skills/inkbox-onboarding`: mention `country` wherever `state` is documented.
- `examples/use-inkbox-cli/03-phone-call.sh` passes `--type toll_free`, which is no longer offered. Change it to `local`.

## Release

Patch bump `0.7.43` → `0.7.44` across every file listed in `RELEASING.md`, with a `CHANGELOG.md` entry. `node scripts/check-release-versions.mjs` must pass. The PR title takes the `` `0.7.44`: `` prefix.

Publish only after the API accepts the field in production; an older API rejects unknown request fields.
