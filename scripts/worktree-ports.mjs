/**
 * 워크트리마다 개발 서버 포트를 다르게 준다.
 *
 * 왜 필요한가:
 *   포트가 상수(next dev 기본 3000)면 두 워크트리에서 동시에 dev를 띄울 수 없고,
 *   띄웠다 해도 브라우저 주소가 같아 어느 브랜치를 보고 있는지 구분되지 않는다.
 *
 * 배치:
 *   3100 wecruit-web (main 3100, admin 3110)   3200 hunters-web   3300 checker-web
 *   3310 checker-admin-web (apps/admin 3320)   3330 lg-checker-admin-web   3340 lg-checker-web
 *   3400 wecruit-landing   3500 finance   3600 eoneupyeon
 *   일의 자리 0 = 기준 체크아웃, 1~8 = 워크트리, 9 = test 고정
 *
 * 슬롯을 정하는 법:
 *   기준 체크아웃은 항상 0번이다. 워크트리는 이름의 해시로 1번 이후를 고른다. 같은 워크트리는 언제 띄워도 같은 주소라 북마크가 산다.
 *   이미 다른 워크트리가 쓰는 슬롯이면 다음 빈 슬롯으로 밀린다. 한 번 정해진 슬롯은
 *   기준 체크아웃의 .worktree-ports.json에 적혀 고정된다(gitignore).
 *   사라진 워크트리의 항목은 읽을 때마다 정리되어 슬롯이 회수된다.
 *
 * 수동 지정:
 *   FINANCE_PORT_SLOT=3 으로 한 번만 덮어쓸 수 있다. 레지스트리에는 기록하지 않는다.
 */
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, realpathSync, renameSync, rmdirSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const BASE_PORT = 3500;
/** 일의 자리 9는 향후 test 고정 포트로 예약한다. 지금은 test 모드가 없다. */
export const SLOT_COUNT = 9;
export const TEST_SLOT = 9;
export const TEST_PORT = BASE_PORT + TEST_SLOT;

export const SLOT_ENV = 'FINANCE_PORT_SLOT';
const REGISTRY_NAME = '.worktree-ports.json';
// 첫 앱이 resolvePort와 CLI의 기본 앱이다. 멀티 앱 레포는 이 표만 바꾼다.
const APP_PORTS = { main: (slot) => BASE_PORT + slot };
const DEFAULT_APP = Object.keys(APP_PORTS)[0];

function git(args, cwd) {
  return execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
}

/** 워크트리 루트(여기서 dev를 띄우는 체크아웃). */
function worktreeRoot(cwd = process.cwd()) {
  return git(['rev-parse', '--show-toplevel'], cwd);
}

/**
 * 기준 체크아웃. 레지스트리를 여기에 둬야 모든 워크트리가 같은 장부를 본다.
 * link-worktree-files.sh와 같은 규칙(= `git worktree list`의 첫 항목)을 쓴다.
 */
function baseCheckout(cwd = process.cwd()) {
  const first = git(['worktree', 'list', '--porcelain'], cwd)
    .split('\n')
    .find((line) => line.startsWith('worktree '));

  return first ? first.slice('worktree '.length) : worktreeRoot(cwd);
}

function readRegistry(path) {
  if (!existsSync(path)) return {};

  try {
    const parsed = JSON.parse(readFileSync(path, 'utf8'));
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    // 손상된 장부는 버리고 다시 만든다. 슬롯은 언제든 해시에서 다시 뽑을 수 있다.
    return {};
  }
}

function writeRegistry(path, registry) {
  mkdirSync(dirname(path), { recursive: true });

  // 임시 파일에 쓰고 rename 한다. 두 워크트리가 동시에 시작해도 반쯤 쓰인 장부는 남지 않는다.
  const tmp = `${path}.${process.pid}.tmp`;
  writeFileSync(tmp, `${JSON.stringify(registry, null, 2)}\n`);
  renameSync(tmp, path);
}

export function preferredSlot(name) {
  const digest = createHash('sha1').update(name).digest();
  return digest.readUInt32BE(0) % SLOT_COUNT;
}

export function lockFile(path, label, timeoutMs = 5000, onWait = () => {}) {
  if (typeof label !== 'string' || !label.trim()) throw new TypeError('잠금 label은 비어 있지 않은 문자열이어야 한다');
  const lockPath = `${path}.lock`;
  const deadline = Date.now() + timeoutMs;
  const wait = new Int32Array(new SharedArrayBuffer(4));

  // mkdir는 프로세스 사이에서도 원자적이다. 호출자는 보호할 작업 전체를 잠근 뒤 반환된 함수로 해제한다.
  let waiting = false;
  for (;;) {
    try {
      mkdirSync(lockPath);
      return () => {
        try {
          rmdirSync(lockPath);
        } catch (error) {
          if (error.code !== 'ENOENT') throw error;
        }
      };
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
      if (!waiting) {
        waiting = true;
        onWait();
      }
      if (Date.now() >= deadline) {
        // 시간만으로 잠금을 빼앗으면 느린 프로세스와 다시 경쟁할 수 있으므로 자동 삭제하지 않는다.
        throw new Error(
          `${label} 잠금 대기 시간 초과. 다른 실행이 끝났는지 확인하고, 비정상 종료로 남은 잠금이면 ${lockPath}를 삭제한다.`,
        );
      }
      Atomics.wait(wait, 0, 0, 25);
    }
  }
}

function claimSlot(root, base, name, registryPath) {
  // 호출자가 장부 잠금을 가진 동안만 읽고 갱신한다.
  const registry = readRegistry(registryPath);

  // 기준 슬롯을 먼저 예약하고, 살아 있는 유효한 배정만 남긴다.
  const takenSlots = new Set([0]);
  for (const [path, slot] of Object.entries(registry)) {
    if (path === base) continue;
    if (!existsSync(path) || !Number.isInteger(slot) || slot < 1 || slot >= SLOT_COUNT || takenSlots.has(slot)) {
      delete registry[path];
    } else {
      takenSlots.add(slot);
    }
  }
  registry[base] = 0;

  if (typeof registry[root] === 'number') {
    writeRegistry(registryPath, registry);
    return registry[root];
  }

  const taken = new Set(Object.values(registry));
  const wanted = preferredSlot(name);

  for (let i = 0; i < SLOT_COUNT; i += 1) {
    const slot = (wanted + i) % SLOT_COUNT;

    if (taken.has(slot)) continue;

    registry[root] = slot;
    writeRegistry(registryPath, registry);
    return slot;
  }

  throw new Error(
    `빈 포트 슬롯이 없다(최대 ${SLOT_COUNT}개). 다 쓴 워크트리를 지우거나 ${registryPath}에서 항목을 덜어낸다.`,
  );
}

/** 이 워크트리가 쓸 슬롯과 포트. */
export function resolvePort(cwd = process.cwd()) {
  const root = worktreeRoot(cwd);
  const name = basename(root);

  const override = process.env[SLOT_ENV];

  if (override !== undefined && override !== '') {
    const slot = Number(override);

    if (!Number.isInteger(slot) || slot < 0 || slot >= SLOT_COUNT) {
      throw new Error(`${SLOT_ENV}은 0~${SLOT_COUNT - 1}의 정수여야 한다: ${override}`);
    }

    return { root, name, slot, pinned: true, port: APP_PORTS[DEFAULT_APP](slot) };
  }

  const base = baseCheckout(cwd);
  const registryPath = join(base, REGISTRY_NAME);
  const unlock = lockFile(registryPath, '포트 장부');
  try {
    const slot = claimSlot(root, base, name, registryPath);
    return { root, name, slot, pinned: false, port: APP_PORTS[DEFAULT_APP](slot) };
  } finally {
    unlock();
  }
}

function parseArgs(args) {
  if (args[0] === '--') args = args.slice(1);
  let app = DEFAULT_APP;
  let portOnly = false;

  for (let i = 0; i < args.length; i += 1) {
    if (args[i] === '--port') {
      portOnly = true;
    } else if (args[i] === '--app') {
      app = args[++i];
      if (!Object.hasOwn(APP_PORTS, app)) return null;
    } else {
      return null;
    }
  }

  return { app, portOnly };
}

function main() {
  const options = parseArgs(process.argv.slice(2));
  if (!options) {
    console.error(`사용법: node scripts/worktree-ports.mjs [--port] [--app <${Object.keys(APP_PORTS).join('|')}>]`);
    process.exitCode = 1;
    return;
  }

  const { name, slot, pinned } = resolvePort();
  const port = APP_PORTS[options.app](slot);

  if (options.portOnly) {
    process.stdout.write(String(port));
    return;
  }

  console.log(`워크트리 ${name} · 슬롯 ${slot}${pinned ? ` (${SLOT_ENV} 지정)` : ''}`);
  console.log(`  http://localhost:${port}`);
}

// 한글·공백 경로와 심볼릭 링크로 실행해도 같은 파일인지 실경로로 비교한다.
function isDirectRun() {
  try {
    return Boolean(process.argv[1]) && fileURLToPath(import.meta.url) === realpathSync(process.argv[1]);
  } catch {
    return false;
  }
}

if (isDirectRun()) main();
