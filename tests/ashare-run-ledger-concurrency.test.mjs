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

function collectSharedLedgerWriters(entries) {
  const writers = [];
  for (const { name, content } of entries) {
    const lines = content.split(/\r?\n/);
    for (let i = 0; i < lines.length; i += 1) {
      // actions/cache@vN combines restore+save; actions/cache/save@vN is save-only.
      // Restore-only actions must not be counted as writers.
      if (!/uses:\s*actions\/cache(?:\/save)?@v\d+/.test(lines[i])) continue;
      let stepStart = i;
      while (stepStart >= 0 && !/^\s*-\s/.test(lines[stepStart])) stepStart -= 1;
      assert.ok(stepStart >= 0, 'cache write action has no enclosing step');
      const step = cacheStepBlock(lines, stepStart);
      if (/^\s*key:\s*ashare-run-ledger(?:-|$)/m.test(step)) writers.push(name);
    }
  }
  return writers.sort();
}

function sharedGroup(jobYaml, label) {
  const lines = jobYaml.split(/\r?\n/);
  const start = lines.findIndex((line) => /^    concurrency:\s*$/.test(line));
  assert.ok(start >= 0, label + ' is missing job-level concurrency block');
  let end = start + 1;
  while (end < lines.length && (lines[end].trim() === '' || /^      /.test(lines[end]))) end += 1;
  const block = lines.slice(start, end).join('\n');
  const groupLine = block.split(/\r?\n/).find((line) => /^      group:/.test(line));
  assert.ok(groupLine, label + ' is missing concurrency group');
  assert.match(groupLine, /format\('a-share-stateful-\{0\}', github\.ref\)/);
  assert.match(block, /^      cancel-in-progress:\s*false$/m);
  assert.match(block, /^      queue:\s*max$/m);
}

test('all and only shared ashare-run-ledger cache writers are enumerated', () => {
  const files = fs.readdirSync(workflowsDir).filter((name) => name.endsWith('.yml') || name.endsWith('.yaml'));
  const entries = files.map((name) => ({
    name,
    content: fs.readFileSync(path.join(workflowsDir, name), 'utf8'),
  }));
  assert.deepEqual(collectSharedLedgerWriters(entries), [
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

test('cache writer scan covers combined actions and future action versions', () => {
  const fixtures = [
    {
      name: 'combined-cache-v5.yml',
      content: [
        '      - uses: actions/cache@v5',
        '        with:',
        '          path: private-source/data/run_ledger.jsonl',
        '          key: ashare-run-ledger-combined-${{ github.run_id }}',
      ].join('\n'),
    },
    {
      name: 'save-only-v5.yml',
      content: [
        '      - uses: actions/cache/save@v5',
        '        with:',
        '          key: ashare-run-ledger-save-${{ github.run_id }}',
      ].join('\n'),
    },
    {
      name: 'restore-only.yml',
      content: [
        '      - uses: actions/cache/restore@v4',
        '        with:',
        '          key: ashare-run-ledger-restore-only',
      ].join('\n'),
    },
  ];
  assert.deepEqual(collectSharedLedgerWriters(fixtures), ['combined-cache-v5.yml', 'save-only-v5.yml']);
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

  // These jobs restore the shared prefix as a seed but save isolated per-unit cache keys.
  // They are not canonical shared-prefix writers; keep that distinction explicit.
  assert.match(bootstrap, /restore-keys:[\s\S]*ashare-run-ledger-/);
  assert.match(bootstrap, /path:\s*private-source\/data/);
  assert.match(bootstrap, /key:\s*ashare-unit-bootstrap-/);
  assert.doesNotMatch(bootstrap, /^\s*key:\s*ashare-run-ledger-/m);
  assert.match(strategies, /restore-keys:[\s\S]*ashare-run-ledger-/);
  assert.match(strategies, /path:\s*private-source\/data/);
  assert.match(strategies, /key:\s*ashare-unit-\$\{\{ matrix\.strategy_id \}\}/);
  assert.doesNotMatch(strategies, /^\s*key:\s*ashare-run-ledger-/m);
});
