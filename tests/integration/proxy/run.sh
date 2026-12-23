#!/usr/bin/env bash
# Run from any directory with Docker and BuildKit. No Inkbox credentials required.
set -euo pipefail
cd "$(dirname "$0")/../../.."
image=$(DOCKER_BUILDKIT=1 docker build -q -f tests/integration/proxy/Dockerfile .)
certs=$(mktemp -d)
network="inkbox-proxy-${certs##*.}"
edge="$network-edge"
client="$network-client"
cleanup() {
    docker rm -f "$client" "$edge" >/dev/null 2>&1 || true
    docker network rm "$network" >/dev/null 2>&1 || true
    rm -rf "$certs"
}
trap cleanup EXIT

docker network create --internal "$network" >/dev/null
docker run --rm --network none --user "$(id -u):$(id -g)" -v "$certs:/certs" -w /certs "$image" sh -ec '
    openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:P-256 -nodes -days 1 \
        -subj /CN=TestCA -addext basicConstraints=critical,CA:TRUE -keyout ca.key -out ca.pem
    openssl req -newkey ec -pkeyopt ec_paramgen_curve:P-256 -nodes -subj /CN=edge.invalid \
        -keyout key.pem -out edge.csr
    echo subjectAltName=DNS:edge.invalid > extensions
    openssl x509 -req -in edge.csr -CA ca.pem -CAkey ca.key -days 1 -extfile extensions -out edge.pem
'

if (( $# == 0 )); then set -- python typescript rust; fi
for sdk in "$@"; do
    echo "Testing $sdk"
    docker run -d --name "$edge" --network "$network" --network-alias proxy \
        --network-alias edge.invalid -v "$certs:/certs:ro" "$image" node edge.mjs >/dev/null
    docker run -d --name "$client" --network "$network" -v "$certs/ca.pem:/ca.pem:ro" \
        -e SSL_CERT_FILE=/ca.pem -e NODE_EXTRA_CA_CERTS=/ca.pem -e NODE_USE_ENV_PROXY=1 \
        -e HTTPS_PROXY=http://user:pass@proxy:3128 -e HTTP_PROXY=http://user:pass@proxy:3128 \
        -e NO_PROXY= -e ALL_PROXY= "$image" python client.py "$sdk" >/dev/null
    result=$(docker wait "$edge")
    if [[ $result != 0 ]]; then
        docker logs "$client"
        docker logs "$edge"
        exit 1
    fi
    docker logs "$edge"
    echo "$sdk passed"
    docker rm -f "$client" "$edge" >/dev/null
done
