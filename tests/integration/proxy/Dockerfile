# Build from the repository root. Only the build needs network access.
FROM rust:1.94-slim-bookworm AS rust
WORKDIR /app/sdk/rust
COPY sdk/rust/Cargo.* ./
COPY sdk/rust/src src
COPY tests/fixtures /app/tests/fixtures
RUN CARGO_PROFILE_TEST_DEBUG=0 cargo test --locked --lib --features tunnels-runtime --no-run \
    && cp "$(find target/debug/deps -executable -type f -name 'inkbox-*' -print -quit)" /rust-test

FROM node:22-bookworm-slim AS node
WORKDIR /app
COPY sdk/typescript/package*.json ./
RUN npm ci --ignore-scripts --no-audit --no-fund
COPY sdk/typescript/tsconfig.json ./
COPY sdk/typescript/src src
RUN npm run build && npm prune --omit=dev --ignore-scripts --no-audit --no-fund

FROM python:3.12-slim-bookworm
WORKDIR /app
COPY sdk/python /python
RUN pip install --no-cache-dir /python
COPY --from=node /usr/local/bin/node /usr/local/bin/
COPY --from=node /app/node_modules node_modules
COPY --from=node /app/dist dist
COPY --from=node /app/package.json ./
COPY --from=rust /rust-test ./
COPY tests/integration/proxy/ ./
