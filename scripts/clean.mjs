import { existsSync, rmSync } from 'node:fs';

for (const path of ['dist', 'dist-ssr', 'coverage']) {
  const existed = existsSync(path);
  rmSync(path, { recursive: true, force: true });
  console.log(`${existed ? 'Removed' : 'Already clean'} ${path}`);
}
