/**
 * `team8-ai console`: opens the console in the browser, starting it first when
 * nothing answers. `logPath` is where the started server writes its output.
 */
export async function runConsole(opts: {
  port: number; open: (url: string) => void; isUp: () => Promise<boolean>; start: () => void; logPath: string; waitMs?: number; log?: (line: string) => void;
}): Promise<number> {
  const url = `http://127.0.0.1:${opts.port}/`;
  const log = opts.log ?? ((l: string) => console.log(l));
  if (!(await opts.isUp())) {
    opts.start();
    const until = Date.now() + (opts.waitMs ?? 15_000);
    while (!(await opts.isUp())) {
      if (Date.now() > until) {
        log(`the console did not start on port ${opts.port}; see ${opts.logPath}`);
        return 1;
      }
      await new Promise((r) => setTimeout(r, 100));
    }
  }
  opts.open(url);
  log(url);
  return 0;
}
