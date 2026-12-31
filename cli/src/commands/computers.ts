import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { open, readFile, stat, unlink, writeFile } from "node:fs/promises";
import { Command, InvalidArgumentError, Option } from "commander";
import type { ComputerFileTransfer, HostingCapabilitiesOptions, ModelKeyInput } from "@inkbox/sdk";
import { readSecretFromStdin, redactSecretError } from "../invitation-token.js";
import { createClient, getGlobalOpts } from "../client.js";
import { output } from "../output.js";
import { withErrorHandler } from "../errors.js";

const COLUMNS = ["id", "name", "identity_id", "template_id", "observed", "vcpus", "memory_mib"];

export function registerComputersCommands(program: Command): void {
  const computers = program.command("computers").alias("computer").description("Manage computers and read templates and sizes");
  computers.command("templates").description("Read templates and current hosted defaults")
    .action(withErrorHandler(async function (this: Command) {
      output(await createClient(getGlobalOpts(this)).computers.templates() as unknown as Record<string, unknown>, { json: true });
    }));
  computers.command("shapes").description("Read supported CPU and memory allocations")
    .action(withErrorHandler(async function (this: Command) {
      output(await createClient(getGlobalOpts(this)).computers.shapes() as unknown as Record<string, unknown>, { json: true });
    }));
  computers.command("capabilities").description("Read qualified models, funding choices and defaults")
    .addOption(new Option("--execution-mode <mode>", "Execution mode").choices(["persistent", "ephemeral"]).default("persistent"))
    .option("--machine-id <id>", "Inspect the installed software on this computer")
    .option("--identity-id <id>", "Inspect the choices for this hosted identity")
    .action(withErrorHandler(async function (this: Command, options: HostingCapabilitiesOptions) {
      output(await createClient(getGlobalOpts(this)).computers.hostingCapabilities(options), { json: true });
    }));
  registerModelKeys(computers);
  registerFiles(computers);
  computers.command("execs <id>").description("List recent commands on a computer")
    .option("--after <cursor>", "Continue from next_cursor")
    .option("--limit <number>", "Maximum commands", integer)
    .action(withErrorHandler(async function (this: Command, id: string, opts: {after?: string; limit?: number}) {
      output(await createClient(getGlobalOpts(this)).computers.listExecs(id, opts), {json: true});
    }));
  for (const [command, method, description] of [
    ["exec-get", "getExec", "Read command status and receipt"],
    ["exec-cancel", "cancelExec", "Request cancellation and return the operation ID"],
    ["operation", "operation", "Read operation status"],
  ] as const) {
    computers.command(`${command} <id>`).description(description)
      .action(withErrorHandler(async function (this: Command, id: string) {
        output(await createClient(getGlobalOpts(this)).computers[method](id), {json: true});
      }));
  }
  computers.command("exec-events <exec-id>").description("Read one page of available command events")
    .option("--after <sequence>", "Continue from next_cursor", integer)
    .action(withErrorHandler(async function (this: Command, id: string, opts: {after?: number}) {
      output(await createClient(getGlobalOpts(this)).computers.execEvents(id, opts.after), {json: true});
    }));
  computers.command("delete-if-unchanged <id>").description("Delete only the specified computer version and disk")
    .requiredOption("--expected-version <number>", "Version from get", integer)
    .requiredOption("--expected-disk-generation <generation>", "Disk generation from get")
    .option("--idempotency-key <key>", "Reuse when retrying this deletion")
    .action(withErrorHandler(async function (this: Command, id: string,
      opts: {expectedVersion: number; expectedDiskGeneration: string; idempotencyKey?: string}) {
      output(await createClient(getGlobalOpts(this)).computers.deleteIfUnchanged(
        id, opts.expectedVersion, opts.expectedDiskGeneration, opts.idempotencyKey), {json: true});
    }));
  computers.command("create").description("Create a stopped computer owned by an agent; once get shows it stopped, start it before exec or cp. It counts against the organization's computer limit")
    .requiredOption("--name <name>", "Computer name")
    .requiredOption("--template <id>", "Template ID from `computers templates`")
    .requiredOption("--shape <id>", "CPU/RAM allocation from `computers shapes`")
    .option("--expected-disk-bytes <bytes>", "Require this template disk size", integer)
    .option("--identity <id>", "Owning agent identity ID; required with an organization API key")
    .action(withErrorHandler(async function (this: Command, opts: {name: string; template: string; shape: string; expectedDiskBytes?: number; identity?: string}) {
      const global = getGlobalOpts(this);
      const created = await createClient(global).computers.create({name: opts.name, templateId: opts.template, shapeId: opts.shape, expectedDiskBytes: opts.expectedDiskBytes, identityId: opts.identity});
      output(global.json ? created : {...created.machine, operation_id: created.operation_id}, {json: !!global.json});
    }));
  computers.command("list").description("List computers you can access")
    .option("--after <id>", "Start after this computer ID")
    .option("--limit <n>", "Max rows (1 to 100)", (v) => parseInt(v, 10))
    .action(withErrorHandler(async function (this: Command, opts: {after?: string; limit?: number}) {
      const global = getGlobalOpts(this);
      output(await createClient(global).computers.list(opts), {json: !!global.json, columns: COLUMNS});
    }));
  computers.command("get <id>").description("Show a computer")
    .action(withErrorHandler(async function (this: Command, id: string) {
      const global = getGlobalOpts(this);
      output(await createClient(global).computers.get(id), {json: !!global.json});
    }));
  for (const [name, description] of [["start", "Start a stopped computer"], ["stop", "Stop a running computer"], ["delete", "Delete a computer and its disk"]] as const) {
    computers.command(`${name} <id>`).description(description)
      .action(withErrorHandler(async function (this: Command, id: string) {
        const global = getGlobalOpts(this);
        output(await createClient(global).computers[name](id), {json: !!global.json});
      }));
  }
  computers.command("exec <id> <command...>")
    .description("Run a shell command on a running computer and wait for it to finish; put the command after --")
    .option("--cwd <path>", "Absolute working directory", "/")
    .option("--env <KEY=VALUE>", "Environment variable (repeatable)", (value: string, all: string[]) => [...all, value], [] as string[])
    .option("--timeout <seconds>", "Stop the command after this many seconds", "300")
    .action(withErrorHandler(async function (this: Command, id: string, command: string[], opts: {cwd: string; env: string[]; timeout: string}) {
      const env: Record<string, string> = {};
      for (const entry of opts.env) {
        const at = entry.indexOf("=");
        if (at < 1) throw new Error("--env must be KEY=VALUE");
        env[entry.slice(0, at)] = entry.slice(at + 1);
      }
      const timeoutSeconds = Number(opts.timeout);
      if (!Number.isInteger(timeoutSeconds) || timeoutSeconds < 1) throw new Error("--timeout must be a positive integer");
      const global = getGlobalOpts(this);
      const result = await createClient(global).computers.exec(id, command.join(" "), {cwd: opts.cwd, env, timeoutSeconds});
      if (global.json) {
        output(result, {json: true});
      } else {
        process.stdout.write(result.stdout);
        process.stderr.write(result.stderr);
        const signal = result.signal !== null ? ` (signal ${result.signal})` : "";
        if (result.state !== "exited" || signal) console.error(`Command ${result.state}${signal}.`);
        const truncated = [result.stdout_truncated && "stdout", result.stderr_truncated && "stderr"].filter(Boolean);
        if (truncated.length) console.error(`Warning: ${truncated.join(" and ")} output is incomplete (truncated).`);
      }
      // A signal or non-exited state is a failure even when the leader exited 0.
      process.exitCode = result.signal !== null ? 128 + result.signal
        : result.state === "exited" && result.exit_code !== null ? result.exit_code
        : result.exit_code || 1;
    }));
  computers.command("cp <source> <destination>")
    .description("Copy a file to or from a running computer; write the remote side as <computer-id>:<absolute-path>")
    .action(withErrorHandler(async function (this: Command, source: string, destination: string) {
      const from = remote(source), to = remote(destination);
      if (!!from === !!to) throw new Error("Exactly one of source and destination must be <computer-id>:<path>");
      const global = getGlobalOpts(this);
      const computers = createClient(global).computers;
      if (to) {
        const written = await computers.writeFile(to.id, to.path, await readFile(source));
        if (written.state !== "succeeded") throw new Error(`Write ${written.state}${written.error_code ? `: ${written.error_code}` : ""}`);
        output(written, {json: !!global.json});
      } else {
        const data = await computers.readFile(from!.id, from!.path);
        await writeFile(destination, data);
        output({path: destination, bytes: data.length}, {json: !!global.json});
      }
    }));
}

function integer(value: string): number {
  if (!/^\d+$/.test(value) || !Number.isSafeInteger(Number(value))) throw new InvalidArgumentError("Expected a nonnegative integer");
  return Number(value);
}

function registerFiles(computers: Command): void {
  const files = computers.command("files").description("Transfer and delete versioned files on a running computer");
  const transfer = (command: string) => files.command(command)
    .requiredOption("--transfer-id <uuid>", "Unique ID to reuse throughout this transfer")
    .requiredOption("--disk-generation <generation>", "Disk generation from get")
    .requiredOption("--path <path>", "Absolute path on the computer");

  transfer("inspect <id>").description("Get the version and size for download or deletion")
    .action(withErrorHandler(async function (this: Command, id: string, file: ComputerFileTransfer) {
      output(await createClient(getGlobalOpts(this)).computers.inspectFile(id, file), {json: true});
    }));
  transfer("abort <id>").description("Discard a pending transfer")
    .action(withErrorHandler(async function (this: Command, id: string, file: ComputerFileTransfer) {
      output(await createClient(getGlobalOpts(this)).computers.abortFileTransfer(id, file), {json: true});
    }));
  for (const [command, method, description] of [
    ["delete", "deleteFile", "Request deletion of an inspected file"],
    ["restore", "restoreFile", "Recover a disputed file using its original deletion details"],
  ] as const) {
    transfer(`${command} <id>`).description(description)
      .requiredOption("--file-version <version>", "Version from inspect with this transfer ID")
      .option("--idempotency-key <key>", "Use a new key for each action and reuse it for retries")
      .action(withErrorHandler(async function (this: Command, id: string,
        file: ComputerFileTransfer & {fileVersion: string; idempotencyKey?: string}) {
        output(await createClient(getGlobalOpts(this)).computers[method](id, file, file.fileVersion, file.idempotencyKey), {json: true});
      }));
  }
  transfer("upload <id> <source>").description("Stage a local file and request publication at a new path")
    .option("--idempotency-key <key>", "Key for the publication request")
    .action(withErrorHandler(async function (this: Command, id: string, source: string,
      file: ComputerFileTransfer & {idempotencyKey?: string}) {
      const api = createClient(getGlobalOpts(this)).computers;
      if ((await stat(source)).size > 500_000_000) throw new Error("Uploads are limited to 500 MB");
      const hash = createHash("sha256");
      let offset = 0;
      for await (const chunk of createReadStream(source, {highWaterMark: 5_000_000})) {
        const {next_offset} = await api.writeFileChunk(id, file, offset, chunk);
        if (next_offset !== offset + chunk.length) throw new Error("Unexpected upload offset");
        hash.update(chunk);
        offset = next_offset;
      }
      if (!offset) await api.writeFileChunk(id, file, 0, Buffer.alloc(0));
      output(await api.publishFile(id, file, offset, hash.digest("hex"), file.idempotencyKey), {json: true});
    }));
  transfer("download <id> <destination>").description("Download one file version to a new local path")
    .action(withErrorHandler(async function (this: Command, id: string, destination: string, file: ComputerFileTransfer) {
      const api = createClient(getGlobalOpts(this)).computers;
      const {version, size_bytes} = await api.inspectFile(id, file);
      let offset = 0;
      try {
        const target = await open(destination, "wx", 0o600);
        try {
          while (offset < size_bytes) {
            const chunk = await api.readFileChunk(id, file, version, offset);
            if (!chunk.length || offset + chunk.length > size_bytes) throw new Error("Unexpected download length");
            await target.writeFile(chunk);
            offset += chunk.length;
          }
        } catch (error) {
          await unlink(destination);
          throw error;
        } finally {
          await target.close();
        }
      } finally {
        await api.abortFileTransfer(id, file).catch(() => console.error("Could not release the file transfer."));
      }
      output({path: destination, bytes: offset, version}, {json: true});
    }));
}

function remote(value: string): {id: string; path: string} | null {
  const at = value.indexOf(":");
  if (at < 1 || value[at + 1] !== "/") return null;
  return {id: value.slice(0, at), path: value.slice(at + 1)};
}

function registerModelKeys(computers: Command): void {
  const keys = computers.command("model-keys").description("Manage saved organization model keys");
  keys.command("list").action(withErrorHandler(async function (this: Command) {
    const global = getGlobalOpts(this);
    output(await createClient(global).computers.modelKeys(), {
      json: !!global.json, columns: ["id", "name", "provider", "display_suffix", "version", "revoked"],
    });
  }));
  keys.command("get <id>").action(withErrorHandler(async function (this: Command, id: string) {
    const global = getGlobalOpts(this);
    output(await createClient(global).computers.modelKey(id), {json: !!global.json});
  }));
  const write = (command: Command) => command
    .addOption(new Option("--provider <provider>", "Key provider").choices(["openai", "anthropic", "deepseek", "openrouter"]).makeOptionMandatory())
    .requiredOption("--name <name>", "Display name for the saved key")
    .requiredOption("--key-stdin", "Read the provider API key from standard input");
  write(keys.command("create"))
    .requiredOption("--idempotency-key <key>", "Reuse this value when retrying the same creation")
    .action(withErrorHandler(async function (this: Command, opts: KeyOptions & {idempotencyKey: string}) {
      const global = getGlobalOpts(this);
      await withModelKey(opts, async input => {
        output(await createClient(global).computers.createModelKey(input, opts.idempotencyKey), {json: !!global.json});
      });
    }));
  write(keys.command("rotate <id>"))
    .requiredOption("--expected-version <number>", "Current version returned by get")
    .action(withErrorHandler(async function (this: Command, id: string, opts: KeyOptions & {expectedVersion: string}) {
      const version = Number(opts.expectedVersion);
      if (!/^[1-9]\d*$/.test(opts.expectedVersion) || !Number.isSafeInteger(version))
        throw new Error("Expected a positive key version");
      const global = getGlobalOpts(this);
      await withModelKey(opts, async input => {
        output(await createClient(global).computers.rotateModelKey(id, input, version), {json: !!global.json});
      });
    }));
  keys.command("revoke <id>").action(withErrorHandler(async function (this: Command, id: string) {
    const global = getGlobalOpts(this);
    output(await createClient(global).computers.revokeModelKey(id), {json: !!global.json});
  }));
}

type KeyOptions = Omit<ModelKeyInput, "apiKey">;

async function withModelKey({provider, name}: KeyOptions, write: (input: ModelKeyInput) => Promise<void>) {
  if (process.stdin.isTTY) throw new Error("Pipe the model key to standard input");
  const apiKey = await readSecretFromStdin("model key");
  try {
    await write({provider, name, apiKey});
  } catch (error) {
    throw redactSecretError(error, apiKey);
  }
}
