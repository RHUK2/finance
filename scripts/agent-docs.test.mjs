import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const repoRoot = fileURLToPath(new URL('../', import.meta.url));
const agents = readFileSync(resolve(repoRoot, 'AGENTS.md'));

test('AGENTS.md가 Codex 기본 바이트 한도 안에 들어온다', () => {
  assert.ok(agents.byteLength < 32_768, `AGENTS.md가 ${agents.byteLength}바이트다. 32,768바이트 미만이어야 한다`);
});

test('AGENTS.md에 Next.js 관리 블록의 시작·끝 마커가 순서대로 있다', () => {
  const lines = agents.toString('utf8').split(/\r?\n/);
  const start = lines.indexOf('<!-- BEGIN:nextjs-agent-rules -->');
  const end = lines.indexOf('<!-- END:nextjs-agent-rules -->');

  assert.ok(start >= 0, 'Next.js 관리 블록의 시작 마커가 있어야 한다');
  assert.ok(end > start, 'Next.js 관리 블록의 끝 마커는 시작 마커 뒤에 있어야 한다');
});

for (const entry of ['CLAUDE.md', 'GEMINI.md']) {
  test(`${entry}의 모든 @ 경로가 실제 파일을 가리킨다`, () => {
    const imports = readFileSync(resolve(repoRoot, entry), 'utf8')
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line.startsWith('@'));

    assert.ok(imports.length > 0, `${entry}에 @ 경로가 있어야 한다`);
    for (const line of imports) {
      const target = resolve(repoRoot, line.slice(1));
      assert.ok(statSync(target, { throwIfNoEntry: false })?.isFile(), `${entry}의 ${line} 대상 파일이 없다`);
    }
  });
}
