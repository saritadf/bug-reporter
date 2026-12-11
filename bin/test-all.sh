#!/usr/bin/env bash
# Every check, in dependency order: database, widget package, service, browser end to end, fixer bot.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
export PGHOST=/tmp PGPORT="${PGPORT:-54329}" PGUSER=postgres

"$ROOT/bin/test-db.sh"
cd "$ROOT" && npm run lint && npm test && npm run build
npx vite build -c service/e2e/vite.react-demo.config.ts
cd "$ROOT/service" && npm run typecheck && npm test && npm run test:e2e
cd "$ROOT/bot" && python3 -m pytest -q tests
