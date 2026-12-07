import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import {
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readlinkSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const SCRIPT = fileURLToPath(new URL('../link-worktree-files.sh', import.meta.url));

function git(args, cwd) {
  return execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
}

/** 임시 상위 디렉터리. 기준 체크아웃과 이웃 디렉터리를 나란히 둔다. */
function sandbox(t) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'finance-link-')));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

/** 커밋 하나와 공유 항목 `.scratch/marker`를 가진 저장소. */
function repo(path, marker) {
  mkdirSync(path, { recursive: true });
  git(['init', '-q', '-b', 'main', path], path);
  git(['config', 'user.email', 'test@example.com'], path);
  git(['config', 'user.name', 'test'], path);
  git(['commit', '-q', '--allow-empty', '-m', 'init'], path);
  mkdirSync(join(path, '.scratch'));
  writeFileSync(join(path, '.scratch', 'marker'), marker);
  return path;
}

function worktree(base, path) {
  git(['worktree', 'add', '-q', '-b', 'topic', path], base);
  return realpathSync(path);
}

/** 실제 체크아웃이 아닌 임시 fixture 안에서만 부른다. */
function link(cwd, env = {}, args = []) {
  const inherited = { ...process.env };
  delete inherited.WORKTREE_LINK_BASE;
  return spawnSync('/bin/bash', [SCRIPT, ...args], { cwd, encoding: 'utf8', env: { ...inherited, ...env } });
}

test('저장소 밖 실행은 기준 탐색 실패를 알리고 1로 끝난다', (t) => {
  const run = link(sandbox(t));
  assert.equal(run.status, 1);
  assert.match(run.stderr, /기준 체크아웃을 찾지 못했다/);
  assert.equal(run.stdout, '');
});

test('기준 체크아웃 안 실행은 자기 링크를 거부하고 1로 끝난다', (t) => {
  const base = repo(join(sandbox(t), 'base'), 'base');
  const run = link(base);
  assert.equal(run.status, 1);
  assert.match(run.stderr, /자기 자신을 링크할 수 없다/);
  assert.equal(lstatSync(join(base, '.scratch')).isSymbolicLink(), false);
});

for (const args of [['--unknown'], ['--force', 'extra'], ['--force', '--force']]) {
  test(`잘못된 인자를 거부한다: ${args.join(' ')}`, (t) => {
    const run = link(sandbox(t), {}, args);
    assert.equal(run.status, 1);
    assert.match(run.stderr, /사용법/);
    assert.equal(run.stdout, '');
  });
}

for (const args of [[], ['--force']]) {
  test(`기준에 없는 실제 항목은 보존한다: ${args.join(' ')}`, (t) => {
    const root = sandbox(t);
    const base = repo(join(root, 'base'), 'base');
    const wt = worktree(base, join(root, 'topic'));
    mkdirSync(join(wt, '.vercel'));
    writeFileSync(join(wt, '.vercel/project.json'), 'local');
    const run = link(wt, {}, args);
    assert.equal(run.status, 2, run.stderr);
    assert.match(run.stdout, /기준에 없는 실제 항목/);
    assert.equal(readFileSync(join(wt, '.vercel/project.json'), 'utf8'), 'local');
  });
}

test('diverged와 missing이 함께 있으면 두 목록을 출력한 뒤 2로 끝난다', (t) => {
  const root = sandbox(t);
  const base = repo(join(root, 'base'), 'base');
  const wt = worktree(base, join(root, 'topic'));
  mkdirSync(join(wt, '.scratch'));
  writeFileSync(join(wt, '.scratch/marker'), 'local');
  mkdirSync(join(wt, '.vercel'));
  writeFileSync(join(wt, '.vercel/project.json'), 'local-project');

  const run = link(wt);

  assert.equal(run.status, 2);
  assert.equal(run.stderr, '');
  assert.match(run.stdout, /다음 diverged 항목은 보존했다/);
  assert.match(run.stdout, /기준에 없는 실제 항목을 보존했다/);
  assert.equal(readFileSync(join(wt, '.scratch/marker'), 'utf8'), 'local');
  assert.equal(readFileSync(join(wt, '.vercel/project.json'), 'utf8'), 'local-project');
});

for (const marker of [null, 'base']) {
  test(`깨진 링크·내용이 같은 다른 링크를 교체한다: ${marker}`, (t) => {
    const root = sandbox(t);
    const base = repo(join(root, 'base'), 'base');
    const wt = worktree(base, join(root, 'topic'));
    const target = join(root, 'elsewhere');
    if (marker !== null) {
      mkdirSync(target);
      writeFileSync(join(target, 'marker'), marker);
    }
    symlinkSync(target, join(wt, '.scratch'));
    const run = link(wt);
    assert.equal(run.status, 0, run.stderr);
    assert.equal(readlinkSync(join(wt, '.scratch')), join(base, '.scratch'));
  });
}

test('Vercel project만 공유하고 output은 로컬에 보존한다', (t) => {
  const root = sandbox(t);
  const base = repo(join(root, 'base'), 'base');
  const wt = worktree(base, join(root, 'topic'));
  for (const [path, contents] of [
    [base, 'base'],
    [wt, 'local'],
  ]) {
    mkdirSync(join(path, '.vercel/output'), { recursive: true });
    writeFileSync(join(path, '.vercel/output/marker'), contents);
  }
  writeFileSync(join(base, '.vercel/project.json'), '{}');
  assert.equal(link(wt).status, 0);
  assert.equal(readlinkSync(join(wt, '.vercel/project.json')), join(base, '.vercel/project.json'));
  assert.equal(lstatSync(join(wt, '.vercel')).isSymbolicLink(), false);
  assert.equal(readFileSync(join(wt, '.vercel/output/marker'), 'utf8'), 'local');
});

for (const args of [[], ['--force']]) {
  test(`워크트리 안 다른 부모 링크도 보존하고 stdout으로 알린다: ${args.join(' ')}`, (t) => {
    const root = sandbox(t);
    const base = repo(join(root, 'base'), 'base');
    const wt = worktree(base, join(root, 'topic'));
    mkdirSync(join(base, '.claude'));
    writeFileSync(join(base, '.claude/settings.local.json'), '{}');
    mkdirSync(join(wt, 'local-settings'));
    symlinkSync(join(wt, 'local-settings'), join(wt, '.claude'));
    const run = link(wt, {}, args);
    assert.equal(run.status, 2);
    assert.equal(run.stderr, '');
    assert.match(run.stdout, /부모 디렉터리가 링크/);
    assert.equal(readlinkSync(join(wt, '.claude')), join(wt, 'local-settings'));
  });
}

test('기존 Vercel 디렉터리 링크는 같은 실체로 건너뛰어 보존한다', (t) => {
  const root = sandbox(t);
  const base = repo(join(root, 'base'), 'base');
  const wt = worktree(base, join(root, 'topic'));
  mkdirSync(join(base, '.vercel/output'), { recursive: true });
  writeFileSync(join(base, '.vercel/project.json'), '{}');
  symlinkSync(join(base, '.vercel'), join(wt, '.vercel'));
  const run = link(wt, {}, ['--force']);
  assert.equal(run.status, 0, run.stderr);
  assert.match(run.stdout, /\.vercel\/project\.json\s+이미 링크/);
  assert.match(run.stdout, /링크 1개, 건너뜀 1개, 기준에 없음 2개/);
  assert.equal(readlinkSync(join(wt, '.vercel')), join(base, '.vercel'));
});

test('공백 없는 기준 체크아웃의 공유 항목을 링크한다', (t) => {
  const root = sandbox(t);
  const base = repo(join(root, 'finance'), 'base');
  const wt = worktree(base, join(root, 'finance-topic'));

  const run = link(wt);

  assert.equal(run.status, 0, run.stderr);
  assert.equal(readlinkSync(join(wt, '.scratch')), join(base, '.scratch'));
});

test('기준 체크아웃 경로에 공백이 있어도 경로 전체를 기준으로 삼는다', (t) => {
  const root = sandbox(t);
  // 공백 앞까지 잘린 이름의 다른 저장소가 이웃에 있으면 잘못 잘랐을 때 조용히 그쪽으로 링크한다.
  repo(join(root, 'finance'), 'other');
  const base = repo(join(root, 'finance v2'), 'base');
  const wt = worktree(base, join(root, 'finance v2 차트 정리'));

  const run = link(wt);

  assert.equal(run.status, 0, run.stderr);
  assert.equal(readlinkSync(join(wt, '.scratch')), join(base, '.scratch'));
  assert.equal(readFileSync(join(wt, '.scratch', 'marker'), 'utf8'), 'base');
});

test('WORKTREE_LINK_BASE가 자동 탐색보다 앞선다', (t) => {
  const root = sandbox(t);
  const base = repo(join(root, 'finance'), 'base');
  const other = repo(join(root, 'elsewhere'), 'other');
  const wt = worktree(base, join(root, 'finance-topic'));

  const run = link(wt, { WORKTREE_LINK_BASE: other });

  assert.equal(run.status, 0, run.stderr);
  assert.equal(readlinkSync(join(wt, '.scratch')), join(other, '.scratch'));
});

test('기준에 없는 항목은 이름을 찍고 요약에 센다', (t) => {
  const root = sandbox(t);
  const base = repo(join(root, 'finance'), 'base');
  const wt = worktree(base, join(root, 'finance-topic'));

  const run = link(wt);

  assert.equal(run.status, 0, run.stderr);
  // fixture 기준에는 `.scratch`만 있다. `.vercel/project.json`은 ITEMS에 있지만 기준에 없다.
  assert.match(run.stdout, /\.vercel\/project\.json\s+기준에 없음/);
  assert.match(run.stdout, /링크 1개, 건너뜀 0개, 기준에 없음 \d+개/);
  assert.doesNotMatch(run.stdout, /기준에 없음 0개/);
});

test('사본이 기준과 다르면 건드리지 않고 2로 끝난다', (t) => {
  const root = sandbox(t);
  const base = repo(join(root, 'finance'), 'base');
  const wt = worktree(base, join(root, 'finance-topic'));
  mkdirSync(join(wt, '.scratch'));
  writeFileSync(join(wt, '.scratch', 'marker'), 'local');

  const run = link(wt);

  assert.equal(run.status, 2, run.stderr);
  assert.equal(readFileSync(join(wt, '.scratch', 'marker'), 'utf8'), 'local');
});

for (const [marker, args] of [
  ['local', ['--force']],
  ['base', []],
]) {
  test(`실제 사본(${marker})을 기준 링크로 바꾼다 (${args[0] ?? '기본'})`, (t) => {
    const root = sandbox(t);
    const base = repo(join(root, 'finance'), 'base');
    const wt = worktree(base, join(root, 'finance-topic'));
    const copy = join(wt, '.scratch');
    mkdirSync(copy);
    writeFileSync(join(copy, 'marker'), marker);
    assert.equal(lstatSync(copy).isSymbolicLink(), false);

    const run = link(wt, {}, args);

    assert.equal(run.status, 0, run.stderr);
    assert.equal(lstatSync(copy).isSymbolicLink(), true);
    assert.equal(readlinkSync(copy), join(base, '.scratch'));
    assert.equal(readFileSync(join(copy, 'marker'), 'utf8'), 'base');
    assert.equal(lstatSync(join(base, '.scratch')).isSymbolicLink(), false);
    assert.equal(readFileSync(join(base, '.scratch', 'marker'), 'utf8'), 'base');
  });
}

test('다른 곳을 가리키는 링크는 이미 링크로 넘기지 않고 2로 끝난다', (t) => {
  const root = sandbox(t);
  const base = repo(join(root, 'finance'), 'base');
  const stale = repo(join(root, 'finance-old'), 'stale');
  const wt = worktree(base, join(root, 'finance-topic'));
  symlinkSync(join(stale, '.scratch'), join(wt, '.scratch'));

  const run = link(wt);

  assert.equal(run.status, 2, run.stderr);
  assert.match(run.stdout, /\.scratch\s+내용이 다름/);
  assert.ok(run.stdout.includes(`다른 곳을 가리키는 링크(${join(stale, '.scratch')})`));
  assert.equal(readlinkSync(join(wt, '.scratch')), join(stale, '.scratch'));
});

test('다른 곳을 가리키는 링크도 --force면 기준으로 바꾸고 원래 대상은 지우지 않는다', (t) => {
  const root = sandbox(t);
  const base = repo(join(root, 'finance'), 'base');
  const stale = repo(join(root, 'finance-old'), 'stale');
  const wt = worktree(base, join(root, 'finance-topic'));
  symlinkSync(join(stale, '.scratch'), join(wt, '.scratch'));

  const run = link(wt, {}, ['--force']);

  assert.equal(run.status, 0, run.stderr);
  assert.ok(run.stdout.includes(`다른 곳을 가리키는 링크(${join(stale, '.scratch')})`));
  assert.equal(readlinkSync(join(wt, '.scratch')), join(base, '.scratch'));
  assert.equal(readFileSync(join(stale, '.scratch', 'marker'), 'utf8'), 'stale');
});

test('경로 표기만 다르고 같은 기준을 가리키는 링크는 이미 링크로 본다', (t) => {
  const root = sandbox(t);
  const base = repo(join(root, 'finance'), 'base');
  const wt = worktree(base, join(root, 'finance-topic'));
  // 손으로 건 상대 경로 링크. 문자열로 비교하면 "다른 곳을 가리키는 링크"로 오판한다.
  symlinkSync('../finance/.scratch', join(wt, '.scratch'));

  const run = link(wt);

  assert.equal(run.status, 0, run.stderr);
  assert.match(run.stdout, /\.scratch\s+이미 링크/);
  assert.match(run.stdout, /링크 0개, 건너뜀 1개, 기준에 없음 3개/);
  assert.equal(readlinkSync(join(wt, '.scratch')), '../finance/.scratch');
});

test('부모 .claude가 기준 밖을 가리키면 --force에서도 같은 내용을 보존한다', (t) => {
  const root = sandbox(t);
  const base = repo(join(root, 'finance'), 'base');
  const wt = worktree(base, join(root, 'finance-topic'));
  const outside = join(root, 'finance-other', '.claude');
  mkdirSync(join(base, '.claude'));
  mkdirSync(outside, { recursive: true });
  const source = join(base, '.claude', 'settings.local.json');
  const target = join(outside, 'settings.local.json');
  writeFileSync(source, '{"permissions":{}}');
  writeFileSync(target, '{"permissions":{}}');
  symlinkSync(outside, join(wt, '.claude'));

  const run = link(wt);

  assert.equal(run.status, 2, run.stderr);
  assert.match(run.stdout, /\.claude\/settings\.local\.json\s+부모 디렉터리가 링크/);
  assert.equal(lstatSync(target).isSymbolicLink(), false);
  assert.equal(readFileSync(target, 'utf8'), '{"permissions":{}}');
  assert.equal(readlinkSync(join(wt, '.claude')), outside);

  const forced = link(wt, {}, ['--force']);

  assert.equal(forced.status, 2, forced.stderr);
  assert.equal(lstatSync(target).isSymbolicLink(), false);
  assert.equal(readFileSync(target, 'utf8'), '{"permissions":{}}');
  assert.equal(lstatSync(source).isSymbolicLink(), false);
  assert.equal(readFileSync(source, 'utf8'), '{"permissions":{}}');
  assert.equal(readlinkSync(join(wt, '.claude')), outside);
});

for (const args of [[], ['--force']]) {
  test(`부모 .claude가 기준 링크여도 설정 원본을 보존한다 (${args[0] ?? '기본'})`, (t) => {
    const root = sandbox(t);
    const base = repo(join(root, 'finance'), 'base');
    const wt = worktree(base, join(root, 'finance-topic'));
    mkdirSync(join(base, '.claude'));
    const source = join(base, '.claude', 'settings.local.json');
    writeFileSync(source, '{"permissions":{}}');
    symlinkSync(join(base, '.claude'), join(wt, '.claude'));

    const run = link(wt, {}, args);

    assert.equal(run.status, 0, run.stderr);
    assert.equal(lstatSync(source).isSymbolicLink(), false);
    assert.equal(readFileSync(source, 'utf8'), '{"permissions":{}}');
    assert.equal(readlinkSync(join(wt, '.claude')), join(base, '.claude'));
  });
}
