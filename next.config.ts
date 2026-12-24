import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import type { NextConfig } from 'next';

// Product pictures are kept by browsers for a year, so each one's address ends
// with a fingerprint of the code that draws it: change a model or the drawing,
// and every picture is asked for again. It is worked out while building and
// carried into the build, so the drawing sources need not travel with the app.
function pictureVersion(): string {
  const root = process.cwd();
  const hash = createHash('sha256');
  const feed = (file: string) => {
    try {
      hash.update(readFileSync(path.join(root, file)));
    } catch {
      // Not there (the app running without its sources): the value from the build is what is used.
    }
  };
  for (const folder of ['src/lib/cad', 'src/lib/render']) {
    let names: string[] = [];
    try {
      names = readdirSync(path.join(root, folder)).sort();
    } catch {
      // As above.
    }
    for (const name of names) if (name.endsWith('.ts')) feed(`${folder}/${name}`);
  }
  feed('src/lib/pictures.ts');
  feed('src/lib/materials.ts');
  return hash.digest('hex').slice(0, 12);
}

const nextConfig: NextConfig = {
  env: { NEXT_PICTURE_VERSION: pictureVersion() },
  // Native/WASM modules that must load from node_modules at runtime rather than
  // being bundled by Next.
  serverExternalPackages: ['@electric-sql/pglite', 'pg'],
  poweredByHeader: false,
  // This app lives inside a folder that holds another project's lockfile, so
  // pin the workspace root to this directory explicitly.
  turbopack: { root: process.cwd() },
  outputFileTracingRoot: process.cwd(),
  // Uploads go through route handlers, not server actions, so nothing here
  // needs an experimental limit on what a server action may carry.
  // Left on, the development server writes notes for coding agents (AGENTS.md)
  // into the project. They are not part of the shop, and would travel with it
  // when it is handed over.
  agentRules: false,
  experimental: { agentUpgrade: false },
};

export default nextConfig;
