import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const workflowsDir = path.join(process.cwd(), '.github', 'workflows');
const readWorkflow = (name) => fs.readFileSync(path.join(workflowsDir, name), 'utf8');

function jobBlock(yaml, jobName) {
  const startPattern = new RegExp('^  ' + jobName + ':\\s*$', 'm');
  const startMatch = startPattern.exec(yaml);
  assert.ok(startMatch, 'missing job: ' + jobName);
  const start = startMatch.index;
  const tail = yaml.slice(start + startMatch[0].length);
  const nextJob = /^  [A-Za-z0-9_-]+:\s*$/m.exec(tail);
  return yaml.slice(start, nextJob ? start + startMatch[0].length + nextJob.index : yaml.length);
}

function sharedGroup(jobYaml, label) {
  const concurrency = jobYaml.match(/^    concurrency:\s*\\n([\\s\\S]*?)(?=^    [A-Za-z0-9_-]+:|$)/m);
  assert.ok(concurrency, label + ' is missing job-level concurrency');
  assert.match(concurrency[1], /group:.*format\\('a-share-stateful-\\{0\\}', github\\.ref\\)/);
  assert.match(concurrency[1], /cancel-in-progress:\\s*false/);
  return 'a-share-stateful-{ref}';
}

test('all and only shared ashare-run-ledger cache writers are enumerated', () => {
  const files = fs.readdirSync(workflowsDir).filter((name) => name.endsWith('.yml') || name.endsWith('.yaml'));
  const writers = [];
  for (const file of files) {
    const lines = fs.readFileSync(path.join(workflowsDir, file), 'utf8').split(/\\r?\\n/);
    for (let i = 0; i < lines.length; i += 1) {
      if (!/uses:\\s*actions\\/cache\\/save@v4/.test(lines[i])) continue;
      const step = lines.slice(i, i + 18).join('\\n');
      if (/^\\s*key:\\s*ashare-run-ledger(?:-|$)/m.test(step)) writers.push(file);
    }
  }
  writers.sort();
  assert.deepEqual(writers, [
    'ashare-runtime.yml',
    'ashare-session-runtime.yml',
    'ashare-unified-manual-capture.yml',
  ]);
});

test('runtime, session runtime and manual shared-ledger writer use one stateful lane', () => {
  const runtime = readWorkflow('ashare-runtime.yml');
  const session = readWorkflow('ashare-session-runtime.yml');
  const manual = readWorkflow('ashare-unified-manual-capture.yml');

  const runtimeJob = jobBlock(runtime, 'shadow-runtime');
  const sessionJob = jobBlock(session, 'session-runtime');
  const manualWriterJob = jobBlock(manual, 'other-scheduled-units');

  sharedGroup(runtimeJob, 'ashare-runtime');
  sharedGroup(sessionJob, 'ashare-session-runtime');
  sharedGroup(manualWriterJob, 'ashare-unified-manual-capture/other-scheduled-units');

  assert.match(runtimeJob, /key:\\s*ashare-run-ledger-\\$\\{\\{ github\\.run_id \\}\\}/);
  assert.match(sessionJob, /key:\\s*ashare-run-ledger-\\$\\{\\{ github\\.run_id \\}\\}/);
  assert.match(manualWriterJob, /key:\\s*ashare-run-ledger-manual-\\$\\{\\{ github\\.run_id \\}\\}/);
});

test('manual bootstrap and strategy matrix keep their unit-specific cache keys', () => {
  const manual = readWorkflow('ashare-unified-manual-capture.yml');
  const bootstrap = jobBlock(manual, 'bootstrap-unit');
  const strategies = jobBlock(manual, 'strategy-units');

  assert.match(bootstrap, /key:\\s*ashare-unit-bootstrap-/);
  assert.doesNotMatch(bootstrap, /^\\s*key:\\s*ashare-run-ledger-/m);
  assert.match(strategies, /key:\\s*ashare-unit-\\$\\{\\{ matrix\\.strategy_id \\}\\}/);
  assert.doesNotMatch(strategies, /^\\s*key:\\s*ashare-run-ledger-/m);
});
