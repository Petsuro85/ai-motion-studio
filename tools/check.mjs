// node tools/check.mjs <作品名> [--strict]
import { openWork, fail } from './lib.mjs';
import { checkIntent } from './intent.mjs';
const work = await openWork(process.argv[2]);
try { await checkIntent({ ...work, strict: process.argv.includes('--strict') }); }
catch (error) { fail(error.message); }
finally { await work.browser.close(); }
