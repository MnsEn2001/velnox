#!/usr/bin/env bash
# Builds and tests only disposable containers. No cloud credentials or published ports.
set -euo pipefail
umask 077
cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.."
if [[ "${VELNOX_QA_PRIVATE_ISSUER:-0}" != 1 ]]; then
  echo 'Set VELNOX_QA_PRIVATE_ISSUER=1 to run the disposable private issuer test.' >&2
  exit 2
fi
command -v docker >/dev/null
command -v openssl >/dev/null
suffix="$(openssl rand -hex 6)"
base="velnox-issuer-qa-$suffix"
image="$base:local"
db="$base-db"
api="$base-api"
cleanup() {
  docker rm -f -v "$api" "$db" >/dev/null 2>&1 || true
  docker network rm "$base" >/dev/null 2>&1 || true
  docker image rm "$image" >/dev/null 2>&1 || true
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

docker build --file infrastructure/containers/api.Dockerfile --tag "$image" .
docker pull postgres:16-bookworm
docker network create --internal "$base" >/dev/null
export POSTGRES_PASSWORD="$(openssl rand -hex 32)"
docker run --detach --name "$db" --network "$base" \
  --env POSTGRES_USER=velnox_qa --env POSTGRES_DB=velnox_issuer_qa \
  --env POSTGRES_PASSWORD postgres:16-bookworm >/dev/null
for ((i=0;i<45;i++)); do
  if docker exec "$db" pg_isready -h 127.0.0.1 -U velnox_qa -d velnox_issuer_qa >/dev/null; then break; fi
  sleep 1
done
docker exec "$db" pg_isready -h 127.0.0.1 -U velnox_qa -d velnox_issuer_qa >/dev/null

export DATABASE_URL="postgresql://velnox_qa:$POSTGRES_PASSWORD@$db/velnox_issuer_qa"
unset POSTGRES_PASSWORD
runtime=(--network "$base" --read-only --tmpfs /tmp:rw,nosuid,nodev,size=32m --cap-drop=ALL --security-opt=no-new-privileges)
docker run --rm "${runtime[@]}" --env DATABASE_URL --entrypoint node \
  --mount "type=bind,source=$PWD/packages/database/src,target=/app/services/api/qa/packages/database/src,readonly" \
  --mount "type=bind,source=$PWD/database,target=/app/services/api/qa/database,readonly" \
  "$image" /app/services/api/qa/packages/database/src/migrate.mjs

export DATABASE_URL_POOLED="$DATABASE_URL" GATEWAY_SERVICE_TOKEN="$(openssl rand -hex 32)"
export JWT_SECRET="$(openssl rand -hex 32)" MFA_ENCRYPTION_KEY="$(openssl rand -hex 32)"
docker run --detach --name "$api" "${runtime[@]}" \
  --env DATABASE_URL_POOLED --env GATEWAY_SERVICE_TOKEN --env JWT_SECRET --env MFA_ENCRYPTION_KEY \
  "$image" >/dev/null

test -z "$(docker port "$api")"
test -z "$(docker port "$db")"
export QA_ISSUER_ORIGIN="http://$api:8080" QA_GATEWAY_TOKEN="$GATEWAY_SERVICE_TOKEN"
docker run --rm "${runtime[@]}" --env VELNOX_QA_PRIVATE_ISSUER --env DATABASE_URL \
  --env QA_ISSUER_ORIGIN --env QA_GATEWAY_TOKEN --entrypoint node \
  --mount "type=bind,source=$PWD/scripts/smoke-private-issuer-container.mjs,target=/app/services/api/qa-smoke.mjs,readonly" \
  "$image" /app/services/api/qa-smoke.mjs
