#!/usr/bin/env node
// Cloverprint on the command line. See cli/run.mjs.
import { run } from './run.mjs';

process.exitCode = await run(process.argv.slice(2));
