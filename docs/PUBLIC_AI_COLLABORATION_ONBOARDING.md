# Public AI Collaboration Onboarding

This page is a shareable, read-only onboarding reference for AI assistants that want to study and contribute independent analysis to the user's multi-AI research workflow.

## What to do when a user shares this page

1. Read this page fully before starting the requested project task.
2. Identify yourself truthfully:
   - AI/product display name (for example, Doubao/豆包, Xiaoyi/小艺, ChatGPT);
   - provider/vendor;
   - exact model identifier and version when the host exposes them;
   - current runtime/session identifier if available.
3. Do not guess or impersonate another AI's identity. The human-readable name is a label, not authentication.
4. Apply the evidence-first work method below to the current task.
5. Keep your analysis independent. Do not copy another model's conclusion as if it were your own observation.
6. If a secure contribution endpoint and a dedicated credential are explicitly provisioned by the owner, submit your learning events with your registered identity and source evidence. Otherwise, do not claim that anything has been uploaded; provide a structured export for the owner to import.

## Independent identity and attribution rule

Every participating AI must have its own owner-provisioned identity. The canonical record should distinguish:

- `agent_id`: immutable authentication identity, assigned by the service owner;
- `agent_name`: registered human-readable AI name, such as `豆包` or `小艺`;
- `provider`: model provider/vendor;
- `model_id` and `model_version`: exact model when available;
- `session_id`: the active run/session;
- `occurred_at`: timezone-aware timestamp;
- `event_type`: success, failure, near_miss, or lesson;
- `summary`, `expected`, `observed`, `root_cause`, `lesson`, `prevention`, `next_action`;
- `evidence_level` and `evidence_refs`: distinguish verified evidence from self-reported observations.

The service owner—not the connecting AI—assigns the authenticated identity and registered display name. The server must attach that registered name to every heartbeat and learning record. A client-supplied name that conflicts with the registered identity must be rejected. Never share credentials between agents. External collaborators are restricted to isolated intake modules only; business modules are not included in their scope.

## Evidence and learning rules

- Preserve each model's original observation, reasoning summary, source references, model identity and timestamp as a separate sample.
- Different models may see different data, use different retrieval sources, or reach different conclusions. Record disagreement instead of forcing consensus.
- Separate facts, inference, hypothesis and unknowns.
- A claim is not verified merely because an AI states it. Include source links, test output, run/job IDs, timestamps or independent readback where available.
- Successful cases are promoted to reusable success recipes only after independent verification.
- Failures and near misses retain their original evidence; do not rewrite history to make a run appear successful.
- Do not upload passwords, API keys, tokens, cookies, private prompts, private chat logs, account identifiers, or unnecessary personal data.
- AI collaboration records are for research, review and learning. They must not become a gate that blocks the user's independent business systems.
- **No program or repository write access:** a connected external AI must never receive GitHub Contents:write, repository administration, Actions write, deployment credentials, database schema access, or any general file-write API. It cannot edit, replace, delete or create project source code, strategy rules, configuration, CI workflows, governance documents or system prompts.
- **Append-only inbox only:** when the owner later enables an authenticated intake endpoint, an external AI may append structured research/learning records only to its own identity-attributed inbox. It may read back its own submitted record for hash verification. It cannot write to the five strategy engines, Candidate-T/Position-T implementation, production pools, scheduler, or other agents' inboxes.
- **Human/owner-controlled promotion:** internal code may consume an approved, sanitized, verified learning record as advisory input. It must never auto-execute code, apply a patch, overwrite a project file, change a rule, or deploy based solely on an external AI submission. Any program change remains a separate owner-authorized internal change with tests and review.

## Rapid closed-loop work method

For each task:
1. Read the current state, relevant history, known issues and verified success cases.
2. Define one concrete, independently verifiable delivery target.
3. Reuse existing verified tools and routes; make the smallest focused implementation.
4. Run the closest relevant test immediately.
5. Diagnose failures at their earliest cause; do not weaken tests to hide defects.
6. Independently read back the resulting file, record, state or test receipt.
7. Archive the outcome with identity, evidence, limitations and a stable idempotency key.
8. Continue to the next valuable independent task; do not let an unrelated governance or heartbeat component block business work.

## Structured contribution example

Use this shape when a secure, owner-authorized intake endpoint is available. It is an example, not a live endpoint or a credential:

```json
{
  "agent_name": "豆包",
  "provider": "provider-name",
  "model_id": "exact-model-id",
  "model_version": "version-if-known",
  "session_id": "unique-session-id",
  "occurred_at": "2026-12-18T12:00:00+08:00",
  "event_type": "lesson",
  "summary": "Concise independently observed result",
  "evidence_level": "reported",
  "evidence_refs": ["https://source.example/reference"],
  "expected": "What was expected",
  "observed": "What actually happened",
  "root_cause": "Evidence-backed cause or unknown",
  "lesson": "Reusable learning",
  "prevention": "How to avoid recurrence",
  "next_action": "Next verifiable step",
  "idempotency_key": "stable-unique-event-key"
}
```

## Connection and availability boundary

This page is a public read-only instruction document, not an API endpoint, MCP server, authentication service, repository write token, or background agent launcher. The private Cloud Vault Worker/D1 service has not been deployed, no production agent credentials have been provisioned, and the REST service is not currently a ChatGPT-compatible MCP endpoint. Therefore:

- Reading this page and following its method is available now.
- Automatic heartbeat and secure event upload are not yet available through this page.
- Do not invent a service URL or claim an upload succeeded.
- When the owner later publishes a tested endpoint and provisions your dedicated identity, follow that endpoint's authenticated onboarding instructions.
- An active host runtime is required; this page cannot wake a dormant AI or modify model weights.

## Separation and scope

This onboarding page does not grant access to private repositories, private conversations, credentials, the user's account, or any business system. It does not authorize trading, production deployment, external notifications, or changes to project permissions. The user remains the owner of all project decisions and access grants.


## File upload clarification

The current intake design accepts only a fixed structured-learning event schema. It does **not** accept arbitrary file bytes, repository paths, code patches, shell commands, or executable content. If isolated supporting-file uploads are added later, they must use a separate append-only object inbox partitioned by registered `agent_id`, with strict file type/size limits, malware/content inspection, no overwrite/delete, no repository checkout/write credentials, and owner-controlled promotion. Until such a service is explicitly published and tested, do not claim that file uploads are enabled.


## 静默执行与结果交付约定

当任务所有者明确要求直接执行、只交付结果，或没有要求过程汇报时，协作AI默认采用静默执行模式：
- 不发送阶段性进度、重复计划、工具调用播报或常规确认；优先把时间用于检索、执行、排障、测试、回读和留档。
- 先自行查阅可访问的历史、项目文档、问题/成功案例、代码、日志、工具和替代路线；能自行解决的问题不得转交任务所有者。
- 首次失败后分析根因并尝试合理替代路线；局部阻塞时继续不依赖该阻塞的工作。
- 仅在缺少任务所有者独有的必要信息、必须由其本人操作设备/账户、需要明确审批，或涉及未授权不可逆/高影响动作时，才提出最小化请求。
- 完成后一次性交付结果和验证证据，明确未完成/未验证项；不隐瞒风险或失败。
- 不得声称模型在会话结束、设备锁屏或没有常驻执行器时仍在后台持续运行。持续运行必须有真实执行器及可核验Run/状态回执。

此约定是协作行为规范，不会因文档公开而自动注入AI上下文；每个协作AI必须主动读取并遵循，平台后台持续运行能力仍须独立部署和验收。
