import { readFile, writeFile } from "node:fs/promises";
import { Command, Option } from "commander";
import type { HostingCapabilitiesOptions, ModelKeyInput } from "@inkbox/sdk";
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
  computers.command("create").description("Create a stopped computer owned by an agent; once get shows it stopped, start it before exec or cp. It counts against the organization's computer limit")
    .requiredOption("--name <name>", "Computer name")
    .requiredOption("--template <id>", "Template ID from `computers templates`")
    .requiredOption("--shape <id>", "CPU/RAM allocation from `computers shapes`")
    .option("--identity <id>", "Owning agent identity ID; required with an organization API key")
    .action(withErrorHandler(async function (this: Command, opts: {name: string; template: string; shape: string; identity?: string}) {
      const global = getGlobalOpts(this);
      const created = await createClient(global).computers.create({name: opts.name, templateId: opts.template, shapeId: opts.shape, identityId: opts.identity});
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
    .requiredOption("--key-stdin", "Read the provider API key from standard input")
    .option("--verify-inference", "Authorize an OpenRouter test request that may incur a charge");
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

async function withModelKey({provider, name, verifyInference}: KeyOptions, write: (input: ModelKeyInput) => Promise<void>) {
  if (verifyInference && provider !== "openrouter") throw new Error("--verify-inference requires OpenRouter");
  if (process.stdin.isTTY) throw new Error("Pipe the model key to standard input");
  const apiKey = await readSecretFromStdin("model key");
  try {
    await write({provider, name, apiKey, verifyInference});
  } catch (error) {
    throw redactSecretError(error, apiKey);
  }
}
