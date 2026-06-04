import { readFile, readdir } from 'node:fs/promises';
import { join, extname } from 'node:path';
import { TestCaseSchema, type TestCase } from './types.js';

export async function loadCaseFile(path: string): Promise<TestCase> {
  const raw = await readFile(path, 'utf8');
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    throw new Error(`failed to parse ${path}: ${(err as Error).message}`);
  }
  const result = TestCaseSchema.safeParse(parsed);
  if (!result.success) {
    const issues = result.error.issues
      .map((i) => `  - ${i.path.join('.') || '(root)'}: ${i.message}`)
      .join('\n');
    throw new Error(`invalid test case in ${path}:\n${issues}`);
  }
  return result.data;
}

export interface LoadOptions {
  filterIds?: Set<string>;
  filterAgent?: string;
}

export async function loadCasesFromDir(dir: string, opts: LoadOptions = {}): Promise<TestCase[]> {
  let entries: string[];
  try {
    entries = await readdir(dir);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw err;
  }
  const jsonFiles = entries
    .filter((e) => extname(e) === '.json')
    .sort()
    .map((e) => join(dir, e));
  const cases: TestCase[] = [];
  for (const path of jsonFiles) {
    const tc = await loadCaseFile(path);
    if (opts.filterIds && !opts.filterIds.has(tc.id)) continue;
    if (opts.filterAgent && tc.agent !== opts.filterAgent) continue;
    cases.push(tc);
  }
  return cases;
}
