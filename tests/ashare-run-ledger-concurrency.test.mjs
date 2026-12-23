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

function cacheStepBlock(lines, startIndex) {
  const match = lines[startIndex]?.match(/^(\s*)-\s/);
  assert.ok(match, 'cache save step start is invalid');
  const indent = match[1].length;
  let end = startIndex + 1;
  while (end < lines.length) {
    const next = lines[end].match(/^(\s*)-\s/);
    if (next && next[1].length === indent) break;
    end += 1;
  }
  return lines.slice(startIndex, end).join('\n');
}

function sharedGroup(jobYaml, label) {
  const groupLine = jobYaml.split(/\r?\n/).find((line) => /^\s*group:/.test(line));
  assert.ok(groupLine, label + ' is missing job-level concurrency group');
  assert.match(groupLine, /format\('a-share-stateful-\{0\}', github\.ref\)/);
  assert.match(jobYaml, /cancel-in-progress:\s*false/);
  assert.match(jobYaml, /queue:\s*max/);
}

test('all and only shared ashare-run-ledger cache writers are enumerated', () => {
  const files = fs.readdirSync(workflowsDir).filter((name) => name.endsWith('.yml') || name.endsWith('.yaml'));
  const writers = [];
  for (const file of files) {
    const lines = fs.readFileSync(path.join(workflowsDir, file), 'utf8').split(/\r?\n/);
    for (let i = 0; i < lines.length; i += 1) {
      if (!/uses:\s*actions\/cache\/save@v4/.test(lines[i])) continue;
      let stepStart = i;
      while (stepStart >= 0 && !/^\s*-\s/.test(lines[stepStart])) stepStart -= 1;
      assert.ok(stepStart >= 0, 'cache save action has no enclosing step');
      const step = cacheStepBlock(lines, stepStart);
      if (/^\s*key:\s*ashare-run-ledger(?:-|$)/m.test(step)) writers.push(file);
    }
  }
  writers.sort();
  assert.deepEqual(writers, [
    'ashare-runtime.yml',
    'ashare-session-runtime.yml',
    'ashare-unified-manual-capture.yml',
  ]);
});


test('shared-ledger writer enumeration scans the entire cache-save step', () => {
  const lines = [
    '      - uses: actions/cache/save@v4',
    '        with:',
    ...Array.from({ length: 24 }, (_, index) => '          path_' + index + ': private-source/data/file-' + index + '.jsonl'),
    '          key: ashare-run-ledger-delayed-key',
    '      - name: next step',
    '        run: echo done',
  ];
  assert.match(cacheStepBlock(lines, 0), /key:\s*ashare-run-ledger-delayed-key/);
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

  assert.match(runtimeJob, /key:\s*ashare-run-ledger-\$\{\{ github\.run_id \}\}/);
  assert.match(sessionJob, /key:\s*ashare-run-ledger-\$\{\{ github\.run_id \}\}/);
  assert.match(manualWriterJob, /key:\s*ashare-run-ledger-manual-\$\{\{ github\.run_id \}\}/);
});

test('manual bootstrap and strategy matrix keep their unit-specific cache keys', () => {
  const manual = readWorkflow('ashare-unified-manual-capture.yml');
  const bootstrap = jobBlock(manual, 'bootstrap-unit');
  const strategies = jobBlock(manual, 'strategy-units');

  assert.match(bootstrap, /key:\s*ashare-unit-bootstrap-/);
  assert.doesNotMatch(bootstrap, /^\s*key:\s*ashare-run-ledger-/m);
  assert.match(strategies, /key:\s*ashare-unit-\$\{\{ matrix\.strategy_id \}\}/);
  assert.doesNotMatch(strategies, /^\s*key:\s*ashare-run-ledger-/m);
});
