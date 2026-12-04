import path from 'node:path';
import { cleanGenerated } from '../scripts/clean-generated.mjs';

export default function setup() {
  return function teardown() {
    cleanGenerated(path.resolve(import.meta.dirname, '..'), { log: () => {} });
  };
}
