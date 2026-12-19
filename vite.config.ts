import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// The service worker names its cache after the build, so a new build can never
// be served stale files by an old cache and nobody has to remember to bump a
// version by hand. The id is a hash of the built files: identical builds keep
// the same cache.
const stampServiceWorker = () => ({
  name: 'stamp-service-worker',
  apply: 'build' as const,
  closeBundle() {
    const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true })
      .flatMap((f) => (f.isDirectory() ? files(join(dir, f.name)) : [join(dir, f.name)]))
      .sort();
    const sw = join('dist', 'sw.js');
    const hash = createHash('sha1');
    for (const file of files('dist')) if (file !== sw) hash.update(file).update(readFileSync(file));
    writeFileSync(sw, readFileSync(sw, 'utf8').replace('__BUILD_ID__', hash.digest('hex').slice(0, 10)));
  },
});

export default {
  base: './',
  plugins: [stampServiceWorker()],
};
