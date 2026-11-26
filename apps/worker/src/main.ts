import { startWorkerServer } from './server.js';

const argOf = (name: string): string | undefined => {
  const index = process.argv.indexOf(name);
  return index === -1 ? undefined : process.argv[index + 1];
};

const dataDir = argOf('--data-dir');
const resultDir = argOf('--result-dir');

startWorkerServer({
  ...(dataDir === undefined ? {} : { dataDir }),
  ...(resultDir === undefined ? {} : { resultDir }),
  allowPrivateTargets: process.argv.includes('--allow-private-targets'),
});
