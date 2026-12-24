// Runs when the server starts.
//
// While developing: a file named "quit" in the .dev folder stops the server
// properly. A server that is killed (which is the only way on Windows) cannot
// close the built-in database, and a database cut off while writing may not
// open again. So: `npm run stop` (or make that file by hand), and the server
// closes everything and goes.
//
// This file is built for the edge runtime as well as for Node, although only
// Node ever runs it, so it holds nothing that runtime cannot carry: what it
// needs is loaded by name, at run time, after the check below, and the two
// things of Node's own it uses are reached through globalThis, so that the edge
// build does not warn about them.

/** Something of Node's own, by name, when there is a Node to ask. */
const ofNode = <T>(pick: (node: NodeJS.Process) => T): T | undefined => {
  const node = (globalThis as unknown as { process?: NodeJS.Process }).process;
  return node ? pick(node) : undefined;
};

export async function register() {
  if (process.env.NODE_ENV === 'production') return;
  const byName = (parts: string[]) => import(/* webpackIgnore: true */ parts.join(''));
  const fs = await byName(['n', 'ode:fs']);
  const path = await byName(['n', 'ode:path']);
  const folder = path.join(ofNode((node) => node.cwd()) ?? '.', '.dev');
  const flag = path.join(folder, 'quit');
  fs.mkdirSync(folder, { recursive: true });
  fs.rmSync(flag, { force: true });
  let leaving = false;
  fs.watch(folder, (_event: unknown, name: string | Buffer) => {
    if (String(name) !== 'quit' || leaving) return;
    leaving = true;
    void (async () => {
      console.log('\n[dev] Stop asked. Closing the database…');
      // The database module leaves the way to close it on the server itself when it opens (see lib/db).
      const shared = globalThis as unknown as { __printrDb?: unknown; __printrClose?: () => Promise<unknown> };
      shared.__printrDb = undefined;
      const close = shared.__printrClose;
      shared.__printrClose = undefined;
      if (close) await close().catch(() => {});
      fs.rmSync(flag, { force: true });
      console.log('[dev] Database closed. Stopping.');
      ofNode((node) => node.exit(0));
    })();
  });
}
