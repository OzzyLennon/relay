import { execFile } from 'node:child_process';
import { readdir, stat } from 'node:fs/promises';
import { join, relative, extname } from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

const DEFAULT_TIMEOUT_MS = 4000;

const EXEC_OPTS = { timeout: DEFAULT_TIMEOUT_MS, maxBuffer: 512 * 1024 };

const IGNORE_DIRS = new Set([
  'node_modules', '.git', '.svn', '.hg',
  'dist', 'build', '.next', '.nuxt', '.output',
  '__pycache__', '.pytest_cache', '.mypy_cache', '.venv', 'venv',
  '.cache', '.parcel-cache', '.turbo',
  'coverage', '.nyc_output',
  'tmp', 'temp', '.tmp',
]);

const IGNORE_EXT = new Set(['.lock', '.map', '.ico', '.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg', '.woff', '.woff2', '.ttf', '.eot']);

const MAX_FILE_TREE_FILES = 200;
const MAX_TREE_DEPTH = 4;

async function execGit(cwd: string, args: string[], timeoutMs = DEFAULT_TIMEOUT_MS): Promise<string> {
  try {
    const { stdout } = await execFileAsync('git', args, { cwd, timeout: timeoutMs, maxBuffer: 256 * 1024 });
    return stdout.trim();
  } catch (err: unknown) {
    if (err && typeof err === 'object' && 'stdout' in err) {
      const e = err as { stdout?: string };
      return (e.stdout ?? '').trim();
    }
    return '';
  }
}

async function readDirRecursive(
  dir: string,
  base: string,
  depth: number,
  collected: { path: string; isDir: boolean }[],
): Promise<void> {
  if (collected.length >= MAX_FILE_TREE_FILES || depth > MAX_TREE_DEPTH) return;
  try {
    const entries = await readdir(dir, { withFileTypes: true });
    for (const entry of entries) {
      if (IGNORE_DIRS.has(entry.name)) continue;
      const fullPath = join(dir, entry.name);
      const relPath = relative(base, fullPath);
      if (collected.length >= MAX_FILE_TREE_FILES) break;
      if (entry.isDirectory()) {
        collected.push({ path: relPath, isDir: true });
        await readDirRecursive(fullPath, base, depth + 1, collected);
      } else {
        const ext = extname(entry.name).toLowerCase();
        if (IGNORE_EXT.has(ext)) continue;
        collected.push({ path: relPath, isDir: false });
      }
    }
  } catch {
    // skip inaccessible dirs
  }
}

async function getFileTree(cwd: string): Promise<string> {
  const collected: { path: string; isDir: boolean }[] = [];
  await readDirRecursive(cwd, cwd, 0, collected);

  const lines: string[] = [];
  for (const item of collected) {
    if (item.isDir) {
      lines.push(`  ${item.path}/`);
    } else {
      lines.push(`  ${item.path}`);
    }
  }
  return lines.length > 0 ? lines.join('\n') : '(empty or inaccessible)';
}

async function getPackageInfo(cwd: string): Promise<string> {
  const candidates = [
    { file: 'package.json', label: 'Node.js' },
    { file: 'Cargo.toml', label: 'Rust' },
    { file: 'go.mod', label: 'Go' },
    { file: 'pyproject.toml', label: 'Python (poetry)' },
    { file: 'requirements.txt', label: 'Python (pip)' },
    { file: 'pom.xml', label: 'Java/Maven' },
    { file: 'build.gradle', label: 'Java/Gradle' },
    { file: 'composer.json', label: 'PHP' },
  ];

  const results: string[] = [];
  for (const { file, label } of candidates) {
    try {
      const { readFile } = await import('node:fs/promises');
      const content = await readFile(join(cwd, file), 'utf8');
      if (file === 'package.json') {
        try {
          const pkg = JSON.parse(content);
          results.push(`package.json: ${pkg.name ?? '(no name)'} v${pkg.version ?? '?'} | deps: ${Object.keys(pkg.dependencies ?? {}).length} | devDeps: ${Object.keys(pkg.devDependencies ?? {}).length}`);
        } catch {
          results.push(`${file}: (invalid JSON)`);
        }
      } else if (file === 'go.mod') {
        const firstLine = content.split('\n')[0];
        results.push(`go.mod: ${firstLine.replace('module ', '').trim()}`);
      } else if (file === 'Cargo.toml') {
        const match = content.match(/name\s*=\s*"([^"]+)"/);
        const verMatch = content.match(/version\s*=\s*"([^"]+)"/);
        results.push(`Cargo.toml: ${match?.[1] ?? '?'} v${verMatch?.[1] ?? '?'}`);
      } else {
        results.push(`${file}: present`);
      }
    } catch {
      // not present
    }
  }
  return results.length > 0 ? results.join('\n') : '';
}

export interface ProjectMetadata {
  gitBranch: string;
  gitStatus: string;
  gitDiffStat: string;
  gitDiffFiles: string[];
  recentCommits: string[];
  fileTree: string;
  packageInfo: string;
}

export async function collectProjectMetadata(cwd: string): Promise<ProjectMetadata> {
  const [gitBranch, gitStatus, gitDiffStat, recentCommitsRaw] = await Promise.all([
    execGit(cwd, ['branch', '--show-current']),
    execGit(cwd, ['status', '--porcelain']),
    execGit(cwd, ['diff', '--stat']),
    execGit(cwd, ['log', '--oneline', '-5']),
  ]);

  const gitDiffFiles = gitStatus
    .split('\n')
    .filter((l) => l.length > 3)
    .map((l) => l.slice(3).trim());

  const recentCommits = recentCommitsRaw
    .split('\n')
    .filter((l) => l.trim())
    .slice(0, 3);

  const [fileTree, packageInfo] = await Promise.all([
    getFileTree(cwd),
    getPackageInfo(cwd),
  ]);

  return {
    gitBranch,
    gitStatus: gitStatus || '(clean)',
    gitDiffStat: gitDiffStat || '(no changes)',
    gitDiffFiles,
    recentCommits,
    fileTree,
    packageInfo,
  };
}

export function buildProjectContextBlock(meta: ProjectMetadata): string {
  const sections: string[] = [];

  sections.push('[项目上下文 / project context]');
  sections.push(`当前分支: ${meta.gitBranch || '(not a git repo)'}`);

  if (meta.gitStatus !== '(clean)') {
    sections.push('\n[未提交的更改 / unstaged changes]');
    sections.push(meta.gitStatus);
  }

  if (meta.gitDiffFiles.length > 0) {
    sections.push('\n[最近修改的文件 / recently changed files]');
    for (const f of meta.gitDiffFiles.slice(0, 10)) {
      sections.push(`  ${f}`);
    }
    sections.push(`\n总计: ${meta.gitDiffStat}`);
  }

  if (meta.recentCommits.length > 0) {
    sections.push('\n[最近的提交 / recent commits]');
    for (const c of meta.recentCommits) {
      sections.push(`  ${c}`);
    }
  }

  if (meta.packageInfo) {
    sections.push('\n[项目依赖 / package info]');
    sections.push(meta.packageInfo);
  }

  if (meta.fileTree) {
    sections.push(`\n[项目文件结构 / file tree (前 ${MAX_FILE_TREE_FILES} 个)]`);
    sections.push(meta.fileTree);
  }

  sections.push('[/项目上下文]');
  return sections.join('\n');
}
