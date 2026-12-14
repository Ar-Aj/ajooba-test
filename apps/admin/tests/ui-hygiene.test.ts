import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const ADMIN_SRC_DIR = path.resolve(import.meta.dirname, '../src');

function collectSourceFiles(dir: string): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...collectSourceFiles(full));
    } else if (/\.(ts|tsx|css)$/.test(entry.name)) {
      files.push(full);
    }
  }
  return files;
}

describe('admin UI encoding and form input spacing', () => {
  it('contains no double-encoded UTF-8 mojibake in any admin source file', () => {
    const mojibakePattern = /[\u0080-\u009f\uFFFD\u00c2\u00c3\u00e2]/;
    const offending: string[] = [];

    for (const file of collectSourceFiles(ADMIN_SRC_DIR)) {
      const content = readFileSync(file, 'utf8');
      if (mojibakePattern.test(content)) {
        offending.push(path.relative(ADMIN_SRC_DIR, file));
      }
    }

    expect(offending).toEqual([]);
  });

  it('defines .field in @layer components so search icon inputs retain left padding', () => {
    const globalsCss = readFileSync(path.join(ADMIN_SRC_DIR, 'app/globals.css'), 'utf8');
    expect(globalsCss).toMatch(/@layer components\s*\{[\s\S]*?\.field\s*\{/);
    expect(globalsCss).toMatch(/\.field-search\s*\{\s*padding-left:\s*2\.5rem;/);

    for (const rel of [
      'app/(panel)/orders/page.tsx',
      'app/(panel)/customers/page.tsx',
      'app/(panel)/inventory/page.tsx',
    ]) {
      const src = readFileSync(path.join(ADMIN_SRC_DIR, rel), 'utf8');
      expect(src).toContain('field-search');
      expect(src).toContain('pl-10');
    }
  });
});
