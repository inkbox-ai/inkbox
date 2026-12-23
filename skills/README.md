# Inkbox Skills

Official AI agent skills from [Inkbox](https://inkbox.ai) — load them into your coding agent to get instant knowledge of the Inkbox SDK for email, phone, Slack, and agent identities.

## Installation

### Claude Code (plugin — recommended)

```
/plugin marketplace add inkbox-ai/inkbox
/plugin install inkbox-toolkit@inkbox
/reload-plugins
```

Installs seven skills for automatic use. Onboarding and self-signup are also available as `/inkbox-toolkit:inkbox-onboarding` and `/inkbox-toolkit:inkbox-agent-self-signup`. The plugin connects the Inkbox MCP server; sign in when prompted to authorize an identity.

### Codex (plugin)

Codex plugins are distributed via a marketplace catalog. See the [Codex plugin docs](https://developers.openai.com/codex/plugins/build); this repo ships a `.codex-plugin/plugin.json` manifest at the root.

### Any Agent (individual skills)

```bash
npx skills add inkbox-ai/inkbox/skills
```

### Claude Code (Manual fallback)

```bash
# Python SDK skill
cp -r skills/inkbox-python ~/.claude/skills/

# TypeScript SDK skill
cp -r skills/inkbox-ts ~/.claude/skills/
```

## Prerequisites

1. **Install the SDK**:

   ```bash
   # Python
   pip install inkbox

   # TypeScript / Node
   npm install @inkbox/sdk
   ```

2. **Get an API key** from the [Inkbox Console](https://inkbox.ai/console)

Once the skills are installed, your coding agent will automatically know how to use the Inkbox SDK whenever it sees an import or is asked to add email/phone features.

## Available Skills

| Skill | Language | Description |
|-------|----------|-------------|
| **inkbox-onboarding** | Language-agnostic | Set up an existing identity's channels, including Slack workspace connections, recipient consent, inbound handling, and recurring triage with API, CLI, Python, and TypeScript examples |
| **inkbox-python** | Python ≥ 3.11 | Agent signup, identities, email, phone, text, iMessage, Slack, A2A history, contacts, notes, contact rules, vault, and webhooks using the `inkbox` Python SDK |
| **inkbox-ts** | TypeScript / Node ≥ 22 | Agent signup, identities, email, phone, text, iMessage, Slack, A2A history, contacts, notes, contact rules, vault, and webhooks using the `@inkbox/sdk` TypeScript SDK |
| **inkbox-cli** | TypeScript / Node ≥ 22 | CLI reference for `inkbox` / `@inkbox/cli` commands covering signup, identities, email, phone, text, iMessage, Slack, A2A history, contacts, notes, contact rules, vault, mailboxes, numbers, webhooks, and signing keys |
| **inkbox-all** | Language-agnostic | Index of all Inkbox skills in this repository, including example skills and links for choosing the right one |
| **inkbox-agent-self-signup** | Language-agnostic | Shared reference for the agent self-signup flow — SDK examples (Python & TS) and direct API (curl) |
| **inkbox-tunnels** | Python, TypeScript, and Rust | Connect a local process to an identity's public tunnel and observe runtime liveness |

## Documentation

- [Inkbox Docs](https://inkbox.ai/docs)
- [API Reference](https://inkbox.ai/docs/api-reference)
- [Console](https://inkbox.ai/console)

## License

MIT
