from pathlib import Path

workflow = Path(".github/workflows/central-task-index-refresh.yml").read_text(encoding="utf-8")
doc = Path("docs/CENTRAL_TASK_INDEX_REFRESH.md").read_text(encoding="utf-8")

required = [
    'cron: "*/15 * * * *"',
    "group: central-task-index-public-refresh-${{ github.event_name }}",
    "workflow_dispatch:",
    "validate_exact_source:",
    "GPT_CLOUD_VAULT_DEPLOY_KEY",
    "node governance/task-index.mjs",
    "EXPECTED_SHA: 20f9c1389b0383497be3e20fd4c11c9cd85f683e",
    "actions/create-github-app-token@v3",
    "client-id: ${{ vars.TASK_INDEX_READ_APP_CLIENT_ID }}",
    "client-id: ${{ vars.TASK_INDEX_WRITE_APP_CLIENT_ID }}",
    "vars.TASK_INDEX_REFRESH_ENABLED == 'true'",
    "default: true",
    "TASK_INDEX_READ_APP_CLIENT_ID",
    "TASK_INDEX_WRITE_APP_CLIENT_ID",
    "vars.TASK_INDEX_READ_APP_CLIENT_ID",
    "vars.TASK_INDEX_WRITE_APP_CLIENT_ID",
    "id-token: write",
    "READ_APP_CLIENT_ID",
    "WRITE_APP_CLIENT_ID",
    "permission-contents: read",
    "permission-issues: read",
    "permission-pull-requests: read",
    "permission-actions: read",
    "permission-contents: write",
    "governance/task-index-refresh.mjs",
    "governance/task-index-operational-activity.mjs",
    "github_inventory_complete",
    "notification_receipts_complete",
    "activity.notification_receipts?.complete",
    "notification_receipt_source_mismatch",
    "global_inventory_complete:false",
    "git diff --cached --quiet",
    "http.extraheader",
]
missing = [item for item in required if item not in workflow]
if missing:
    raise SystemExit("workflow_contract_missing:" + ",".join(missing))
if any(line.strip().startswith("if:") and '"' in line for line in workflow.splitlines()):
    raise SystemExit("github_actions_if_expression_must_use_single_quotes")
if r"\${{" in workflow:
    raise SystemExit("github_actions_expression_was_escaped")
if "${{ vars.TASK_INDEX_READ_APP_CLIENT_ID }}" not in workflow or "${{ vars.TASK_INDEX_WRITE_APP_CLIENT_ID }}" not in workflow or "${{ steps.read-token.outputs.token }}" not in workflow:
    raise SystemExit("github_actions_expression_missing")
if any(line.strip().startswith("git add") and "TASK_SYSTEM_PROGRESS_BOARD.md" in line for line in workflow.splitlines()):
    raise SystemExit("shared_task_board_writeback_not_allowed_while_pr191_open")
if "TASK_INDEX_REFRESH_ENABLED=true" not in doc or "preview only" not in doc:
    raise SystemExit("activation_or_board_deferral_documentation_missing")
if "pull_request_target" in workflow:
    raise SystemExit("unsafe_pull_request_target_not_allowed")
if "push --force" in workflow or "push -f" in workflow:
    raise SystemExit("force_push_not_allowed")
if "TASK_INDEX_READ_APP_CLIENT_ID" not in doc or "OIDC workload federation" not in doc or "sanitized xiaoyi notification outbox receipt counts" not in doc or "inventory_complete=false" not in doc:
    raise SystemExit("documentation_contract_missing")
print("central task-index public refresh contract: PASS")
