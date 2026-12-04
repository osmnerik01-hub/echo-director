import path from 'node:path';
import { cleanGenerated } from './clean-generated.mjs';

const root = path.resolve(import.meta.dirname, '..');
const dryRun = process.argv.includes('--dry-run');

if (!dryRun) {
  console.log('Canl\u0131 durum (.echo-director/data) ve self-healing haf\u0131zas\u0131 (.self-heal) korunuyor.');
}
cleanGenerated(root, { dryRun });
