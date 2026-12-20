# Public CloudOps task queue (isolated runtime branch)

This branch stages the CloudOps structured-task runner on the **public repository** so the cloud Agent can poll a public queue rather than depend on the private CloudOps repository's Actions quota.

## Roles
- Public repository branch: queue, fixed task executors, task state, receipts and logs.
- Public GitHub Actions: validation only; it does not impersonate the remote cloud Agent.
- Cloud Agent host: must clone/check out this branch and run `bash runner.sh <checkout-path> 20`.
- Private repositories: read-only source inputs only; they are not the task queue or scheduler.

## Safety contract
- Only JSON tasks are accepted. Shell tasks are rejected.
- Allowed types: `readonly_probe`, `log_summary`, `repo_readonly_audit`, `public_queue_probe`.
- `public_queue_probe` emits only task ID/type, public branch commit SHA and UTC completion time. It does not emit hostnames, PIDs, environment variables, disk details or credentials.
- No task-supplied code, shell, patch, write instruction, or arbitrary command is accepted.
- `.cloudops-local/` is gitignored for host-local state.
- The queue runner commits only `tasks/`, `done/`, `failed/`, and `logs/` state back to the checked-out public branch.

## First staged task
`tasks/GPT-PUBLIC-QUEUE-PROBE-20261220-001.json` is a read-only, public-safe smoke task. It remains pending until an authorized Agent host checks out this branch and runs the queue worker.

## Host cutover requirement
The currently observed CloudOps host was previously configured against the private `cloudops-control` checkout. This repository change **does not remotely reconfigure or restart that host**. Before claiming Agent execution, the host's runner process must be switched to this public repository branch using an already-authorized Git credential that can push to this public repository. Do not place tokens or secrets in this repository or in task JSON.

## Validation boundary
The public CI workflow validates shell syntax, task schema, and the fixed executor in a temporary isolated checkout. It is not evidence that the remote Agent has claimed or executed the pending task.
