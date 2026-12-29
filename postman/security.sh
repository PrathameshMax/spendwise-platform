#!/usr/bin/env bash
# Runs the SpendWise-Security collection beside it against one AWS environment.
# Usage: bash postman/security.sh dev|sit|uat
set -euo pipefail

ENV_NAME=${1:-dev}
COLLECTION="$(dirname "$0")/SpendWise-Security.postman_collection.json"
ENV_COPY=$(mktemp --suffix=.json)
trap 'rm -f "$ENV_COPY"' EXIT

SERVICE_SECRET=$(MSYS_NO_PATHCONV=1 aws ssm get-parameter --name "/spendwise/$ENV_NAME/secure/TRANSACTION_SERVICE_CLIENT_SECRET" --with-decryption --query Parameter.Value --output text)
export ENV_NAME SERVICE_SECRET

# The environment's URLs and secret into the collection variables; drop the internal-port requests and folder 10
node -e '
const fs = require("fs");
const [src, out] = process.argv.slice(1);
const e = process.env.ENV_NAME;
const c = JSON.parse(fs.readFileSync(src, "utf8"));
const vars = {
  gatewayUrl: "https://api-" + e + ".spendwise.one",
  keycloakUrl: "https://auth-" + e + ".spendwise.one",
  webOrigin: "https://" + e + ".spendwise.one",
  serviceClientSecret: process.env.SERVICE_SECRET
};
c.variable.forEach(v => { if (v.key in vars) v.value = vars[v.key]; });
const keep = i => !i.name.startsWith("10 ") && !(i.request && JSON.stringify(i.request.url).includes("userServiceUrl"));
const prune = items => items.filter(keep).map(i => i.item ? { ...i, item: prune(i.item) } : i);
c.item = prune(c.item);
fs.writeFileSync(out, JSON.stringify(c));
' "$COLLECTION" "$ENV_COPY"

npx --yes newman@6 run "$ENV_COPY" --timeout-request 30000
