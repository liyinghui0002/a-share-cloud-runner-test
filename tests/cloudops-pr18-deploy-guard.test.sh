#!/usr/bin/env bash
set -euo pipefail
ROOT="isolated/cloudops-pr18"
PREFLIGHT="$ROOT/cloudflare-credential-preflight.yml"
DEPLOY="$ROOT/deploy-heartbeat-collector.yml"
test -s "$PREFLIGHT"
test -s "$DEPLOY"
ruby -e 'require "yaml"; ARGV.each { |f| YAML.load_file(f); puts "YAML_OK=#{f}" }' "$PREFLIGHT" "$DEPLOY"
grep -Fq 'CF_API_TOKEN_ROTATED: ${{ secrets.CF_API_TOKEN_ROTATED }}' "$PREFLIGHT"
grep -Fq 'CF_ACCOUNT_ID: ${{ secrets.CF_ACCOUNT_ID }}' "$PREFLIGHT"
grep -Fq 'HEARTBEAT_TOKEN: ${{ secrets.HEARTBEAT_TOKEN }}' "$PREFLIGHT"
grep -Fq 'PREFLIGHT=PASS; no deployment attempted.' "$PREFLIGHT"
if grep -Eq 'wrangler@4 (deploy|secret put)' "$PREFLIGHT"; then
  echo "FAIL: preflight workflow contains a production mutation command"
  exit 1
fi
grep -Fq 'confirm_production_deploy:' "$DEPLOY"
grep -Fq 'type: boolean' "$DEPLOY"
grep -Fq 'if: inputs.confirm_production_deploy == true' "$DEPLOY"
grep -Fq 'environment: cloudflare-production' "$DEPLOY"
grep -Fq 'group: cloudops-heartbeat-production-deploy' "$DEPLOY"
grep -Fq 'cancel-in-progress: false' "$DEPLOY"
grep -Fq 'secrets.CF_API_TOKEN_ROTATED' "$DEPLOY"
if grep -Eq 'secrets\.CF_API_TOKEN([[:space:]}]|$)' "$DEPLOY"; then
  echo "FAIL: legacy CF_API_TOKEN secret name is still used"
  exit 1
fi
whoami_line="$(grep -n 'wrangler@4 whoami' "$DEPLOY" | head -n1 | cut -d: -f1)"
deploy_line="$(grep -n 'wrangler@4 deploy' "$DEPLOY" | head -n1 | cut -d: -f1)"
secret_line="$(grep -n 'wrangler@4 secret put' "$DEPLOY" | head -n1 | cut -d: -f1)"
test -n "$whoami_line" && test -n "$deploy_line" && test -n "$secret_line"
test "$whoami_line" -lt "$deploy_line"
test "$whoami_line" -lt "$secret_line"
grep -Fq 'PRESENT (value suppressed)' "$PREFLIGHT"
grep -Fq 'identity details suppressed' "$DEPLOY"
echo "PASS: YAML syntax and deployment safety assertions"
