import { buildCliContract } from '../src/contract.js';

process.stdout.write(`${JSON.stringify(buildCliContract(), null, 2)}\n`);
