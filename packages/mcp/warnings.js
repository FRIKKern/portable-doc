import { RENDER_TIMEOUT_MS, configFromEnv } from './index.js';
import { readerUrl } from './render.js';

/** One line per set env value the server ignores or refuses, for stderr at startup; the URL is never echoed. */
export function configWarnings(env = process.env) {
  const lines = [];
  const timeout = env.BARKPARK_TIMEOUT_MS;
  if (timeout && configFromEnv({ BARKPARK_TIMEOUT_MS: timeout }).timeoutMs !== Number(timeout)) {
    lines.push(`BARKPARK_TIMEOUT_MS ${JSON.stringify(timeout)} is not a whole number from 1 to 60000; using ${RENDER_TIMEOUT_MS}`);
  }
  if (env.BARKPARK_URL) {
    const { error } = readerUrl(env.BARKPARK_URL);
    if (error) lines.push(`${error}; html renders will fail until it is fixed`);
  }
  return lines;
}
