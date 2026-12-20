import path from 'node:path';
import { main } from '../index';
import { fakeHarness, liveRow } from './fake.testkit';

/** The real server with a second harness, whose sessions live in `<claude home>/codex`. */
const args = process.argv.slice(2);
const dir = path.join(args[args.indexOf('--claude-home') + 1], 'codex');
void main(args, [fakeHarness([liveRow({ id: 'codex__demo' })], [], dir)]).catch((e) => {
  console.error(e);
  process.exit(1);
});
