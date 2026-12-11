import { readFile, readdir, lstat } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { join, relative } from 'node:path';

const { stage } = JSON.parse(await readFile('dist/public-build.json'));
for (const site of ['buyer', 'northstar', 'meridian', 'atlas']) {
  const base = join(stage, site),
    hash = createHash('sha256');
  let count = 0,
    bytes = 0;
  for (const file of (await readdir(base, { recursive: true })).sort()) {
    const path = join(base, file);
    const st = await lstat(path);
    if (st.isDirectory()) continue;
    if (
      !st.isFile() ||
      /(^|[\\/])\.(?!well-known[\\/])|\.map$|\.pem$|\.log$|\.sqlite$|\.env|wrangler\.json|worker\.mjs$/i.test(
        file,
      )
    )
      throw Error('Disallowed public file type');
    const data = await readFile(path);
    const text = data.toString('utf8');
    if (
      /-----BEGIN [A-Z ]*PRIVATE KEY-----|\b(?:github_pat_|gh[pousr]_|sk-)[\w-]{24,}|[A-Za-z]:[\\/]Users[\\/]/.test(
        text,
      )
    )
      throw Error('Potential private material in asset');
    hash.update(relative(base, path).replaceAll('\\', '/')).update('\0').update(data);
    bytes += data.byteLength;
    count++;
  }
  console.log(site + ' files=' + count + ' bytes=' + bytes + ' sha256=' + hash.digest('hex'));
}
