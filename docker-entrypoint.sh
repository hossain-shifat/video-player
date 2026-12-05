#!/bin/sh
# Container start: writable folders → database/Prisma preparation → server (supervisor.js restarts it if it crashes).
set -e
cd /app/server
mkdir -p data /app/temp/hls
node scripts/preflight.js --soft
export FLUX_PREFLIGHT_DONE=1
exec node supervisor.js
