/**
 * Core boundary test: packages/core must NOT depend on React or TanStack.
 * Scans every source file and the package manifest.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'fs';
import { join } from 'path';

const CORE = join(__dirname, '../../../packages/core');

// Static, side-effect, dynamic and `require` imports, including subpaths and multi-line lists.
const FORBIDDEN_IMPORT =
  /(?:\bfrom|\bimport|\brequire)\s*\(?\s*['"](react|react-dom|@tanstack\/[\w-]+)(?:\/[^'"]*)?['"]/;

const sourceFiles = readdirSync(join(CORE, 'src'), { recursive: true, encoding: 'utf-8' }).filter(
  (file) => /\.[cm]?[jt]sx?$/.test(file)
);

describe('Core boundary', () => {
  it('no file under packages/core/src imports React or TanStack', () => {
    expect(sourceFiles.length).toBeGreaterThan(0);
    const violations = sourceFiles.filter((file) =>
      FORBIDDEN_IMPORT.test(readFileSync(join(CORE, 'src', file), 'utf-8'))
    );
    expect(violations).toEqual([]);
  });

  it('packages/core declares no React or TanStack dependency', () => {
    const manifest = JSON.parse(readFileSync(join(CORE, 'package.json'), 'utf-8'));
    const names = Object.keys({
      ...manifest.dependencies,
      ...manifest.peerDependencies,
      ...manifest.optionalDependencies,
    });
    expect(names.filter((name) => /^(react|react-dom|@tanstack\/.*)$/.test(name))).toEqual([]);
  });
});
