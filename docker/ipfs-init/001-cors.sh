#!/bin/sh
set -eu

# Origins of the two web apps (development and persistent). Values come from the container's
# environment, which docker-compose.dev.yml fills from the root .env; the defaults match tools/load-env.cjs.
HOST="${SOURCIFY_HOST:-127.0.0.1}"
DEVELOPMENT_WEB_PORT="${SOURCIFY_DEVELOPMENT_WEB_PORT:-4200}"
PERSISTENT_WEB_PORT="${SOURCIFY_PERSISTENT_WEB_PORT:-4201}"

ORIGINS="[\"http://${HOST}:${DEVELOPMENT_WEB_PORT}\",\"http://localhost:${DEVELOPMENT_WEB_PORT}\",\"http://${HOST}:${PERSISTENT_WEB_PORT}\",\"http://localhost:${PERSISTENT_WEB_PORT}\"]"

ipfs config --json API.HTTPHeaders.Access-Control-Allow-Origin "$ORIGINS"

ipfs config --json API.HTTPHeaders.Access-Control-Allow-Methods \
  '["GET","POST","OPTIONS"]'
