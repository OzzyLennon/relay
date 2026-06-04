import { collectProjectMetadata, buildProjectContextBlock } from '../dist/bridge/project-metadata.js';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));

async function test(name, cwd, checks) {
  console.log(`\n[${name}]`);
  console.log(`  cwd: ${cwd}`);
  try {
    const meta = await collectProjectMetadata(cwd);
    console.log(`  branch: ${meta.gitBranch || '(none)'}`);
    console.log(`  status: ${meta.gitStatus === '(clean)' ? 'clean' : 'dirty (' + meta.gitStatus.split('\n').length + ' changes)'}`);
    console.log(`  diff files: ${meta.gitDiffFiles.length}`);
    console.log(`  recent commits: ${meta.recentCommits.length}`);
    console.log(`  file tree entries: ${meta.fileTree.split('\n').length}`);
    console.log(`  package info: ${meta.packageInfo ? meta.packageInfo.split('\n').length + ' lines' : 'none'}`);

    const block = buildProjectContextBlock(meta);
    if (!block.includes('[项目上下文')) {
      throw new Error('block missing Chinese section header');
    }
    if (!block.includes('[/项目上下文]')) {
      throw new Error('block missing closing tag');
    }

    for (const check of checks) {
      check(meta, block);
    }
    console.log('  [PASS]');
    return true;
  } catch (err) {
    console.log(`  [FAIL] ${err.message}`);
    return false;
  }
}

async function main() {
  let passed = 0;
  let failed = 0;

  const serverDir = join(__dirname, '..');

  const r1 = await test('server dir (git repo)', serverDir, [
    (meta) => {
      if (typeof meta.gitBranch !== 'string') throw new Error('gitBranch not a string');
    },
    (meta, block) => {
      if (!block.includes('当前分支')) throw new Error('missing branch section');
    },
    (meta, block) => {
      if (!block.includes('[项目上下文')) throw new Error('missing header');
    },
  ]);
  r1 ? passed++ : failed++;

  const r2 = await test('server/src (subdir)', join(serverDir, 'src'), [
    (meta) => {
      if (!meta.fileTree.includes('bridge')) throw new Error('fileTree should include bridge');
    },
    (meta, block) => {
      if (!block.includes('file tree')) throw new Error('missing file tree section');
    },
  ]);
  r2 ? passed++ : failed++;

  const tmpDir = join(serverDir, 'data', 'tmp-metadata-test-' + Date.now());
  const { mkdirSync, writeFileSync, rmdirSync, unlinkSync } = await import('node:fs');
  try {
    mkdirSync(tmpDir, { recursive: true });
    writeFileSync(join(tmpDir, 'test.txt'), 'hello');

    const r3 = await test('tmp dir (no git)', tmpDir, [
      (meta) => {
        if (meta.gitBranch !== '') throw new Error('expected empty branch for non-git dir');
      },
      (meta) => {
        if (meta.gitStatus !== '(clean)') throw new Error('expected clean for non-git dir');
      },
      (meta, block) => {
        if (!block.includes('not a git repo')) throw new Error('should say not a git repo');
      },
      (meta) => {
        if (!meta.fileTree.includes('test.txt')) throw new Error('fileTree should include test.txt');
      },
    ]);
    r3 ? passed++ : failed++;
  } finally {
    try { unlinkSync(join(tmpDir, 'test.txt')); } catch {}
    try { rmdirSync(tmpDir); } catch {}
  }

  const r4 = await test('nonexistent dir', '/this/path/does/not/exist', [
    (meta) => {
      if (meta.gitBranch !== '') throw new Error('expected empty branch');
    },
    (meta, block) => {
      if (!block.includes('not a git repo')) throw new Error('should handle gracefully');
    },
  ]);
  r4 ? passed++ : failed++;

  const blockLength = buildProjectContextBlock({
    gitBranch: 'main',
    gitStatus: ' M src/foo.ts\n M src/bar.ts',
    gitDiffStat: '2 files changed, 10 insertions(+), 5 deletions(-)',
    gitDiffFiles: ['src/foo.ts', 'src/bar.ts'],
    recentCommits: ['abc123 feat: add foo', 'def456 fix: bar'],
    fileTree: 'src/\n  foo.ts\n  bar.ts',
    packageInfo: 'package.json: myproj v1.0.0 | deps: 5 | devDeps: 2',
  });
  if (blockLength.includes('foo.ts') && blockLength.includes('abc123')) {
    console.log('\n[block format] [PASS]');
    passed++;
  } else {
    console.log('\n[block format] [FAIL]');
    failed++;
  }

  console.log(`\n=== ${passed} passed, ${failed} failed ===`);
  if (failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
