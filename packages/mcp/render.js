export const RENDER_PATH = '/v1/plugins/bulldocs/render';
export const MAX_HTML_BYTES = 8 * 1024 * 1024;
// The reader route refuses a body over 2 MiB (decision 0006); refuse it here, before the round trip.
export const MAX_BODY_BYTES = 2 * 1024 * 1024;

// Drop a path's trailing slashes by walking back from its end: /\/+$/ tries every slash run from each start, so
// a long run of / before a last letter cost a square of its length.
function trimTrailingSlashes(path) {
  let end = path.length;
  while (end > 0 && path.charCodeAt(end - 1) === 47) end--;
  return path.slice(0, end);
}

export function readerUrl(base) {
  if (!base) return { error: 'render needs BARKPARK_URL, the Barkpark base URL whose reader renders the doc' };
  if (typeof base !== 'string' || base.includes('\0')) return { error: 'BARKPARK_URL is not a URL' };
  let url;
  try {
    url = new URL(base);
  } catch {
    return { error: 'BARKPARK_URL is not a URL' };
  }
  if (url.username || url.password) return { error: 'BARKPARK_URL must not carry a user or password; put the credential in BARKPARK_TOKEN' };
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return { error: `BARKPARK_URL must be http or https, got ${url.protocol}` };
  return { url: `${url.origin}${trimTrailingSlashes(url.pathname)}${RENDER_PATH}` };
}

async function readCapped(response) {
  const chunks = [];
  let size = 0;
  for await (const chunk of response.body ?? []) {
    size += chunk.length;
    if (size > MAX_HTML_BYTES) throw new Error(`the reader answered more than ${MAX_HTML_BYTES} bytes`);
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

export async function render(doc, { base, token, timeoutMs }) {
  const target = readerUrl(base);
  if (target.error) return { ok: false, error: target.error };
  if (!token) return { ok: false, error: 'render needs BARKPARK_TOKEN, a Barkpark ingest token or admin API token' };
  if (!/^[\x21-\x7e]+$/.test(token)) return { ok: false, error: 'BARKPARK_TOKEN must be printable ASCII with no spaces or line breaks' };
  const body = JSON.stringify({ blocks: Array.isArray(doc) ? doc : doc.blocks });
  const bytes = Buffer.byteLength(body);
  if (bytes > MAX_BODY_BYTES) {
    return { ok: false, error: `the doc is ${bytes} bytes as JSON, over the reader's ${MAX_BODY_BYTES}-byte body cap; local formats have no such cap` };
  }
  try {
    const response = await fetch(target.url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json', authorization: `Bearer ${token}` },
      body,
      redirect: 'error',
      signal: AbortSignal.timeout(timeoutMs),
    });
    const text = await readCapped(response);
    let parsed = null;
    try {
      parsed = JSON.parse(text);
    } catch {}
    if (!response.ok) {
      // A rate limiter sends its hint as Retry-After (seconds or a date); keep it in the error.
      const retry = response.status === 429 ? response.headers.get('retry-after')?.trim().slice(0, 100) : '';
      const hint = retry ? ` (retry after ${retry})` : '';
      // Quote at most 500 UTF-16 units, one less where that would split a surrogate pair, so no half emoji is shown.
      const cut = /[\ud800-\udbff]/.test(text[499]) && /[\udc00-\udfff]/.test(text[500]) ? 499 : 500;
      return { ok: false, error: `the reader answered ${response.status}${hint}: ${text.slice(0, cut)}` };
    }
    if (typeof parsed?.html !== 'string') return { ok: false, error: `the reader answered ${response.status} without an html string` };
    return { ok: true, html: parsed.html };
  } catch (e) {
    const reason = e.name === 'TimeoutError' ? `no answer within ${timeoutMs} ms` : e.cause?.message ?? e.message;
    return { ok: false, error: `the reader at ${target.url} failed: ${reason}` };
  }
}
