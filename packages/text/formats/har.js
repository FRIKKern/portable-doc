// SPDX-License-Identifier: Apache-2.0
// A HAR file (HTTP Archive 1.2, a browser's "Save all as HAR"). One row of portable-doc import's table (packages/cli/import-formats.js): this file is the whole of it.
import { stem } from '../format-kit.js';
import { fromHar } from '../har-import.js';
import { hides } from '../hides-keys.js';

export const format = {
  order: 480,
  id: 'har',
  name: 'HAR (HTTP Archive)',
  ends: ['har'],
  browser: true,
  read: hides((text, { name, limits } = {}) => fromHar(text, limits, { title: stem(name) })),
  help: `A HAR file (.har, HTTP Archive 1.2, as browser DevTools "Save all as HAR" writes it; convert --from har)
imports as an API trace doc: the first page's title as the title, the recording tool and page titles as the
intro; a summary of requests by status, the total size received and the five slowest; then each request in
time order, a heading "METHOD path" with an api-endpoint block (method and URL), its status and time, request
and response headers as tables, and the request and response bodies when text, cut at 4 KB (a binary body is
named by type and size only). Cookie, Set-Cookie, Authorization and Proxy-Authorization values, and any header,
query parameter, form field or JSON key whose name holds key, token, secret, password, session or auth, show
as (hidden). So does a password, token or key told by another such name, an address, a command or its own shape,
also in a body, and so do one-time codes, PINs, login tickets and card numbers told by their name. Cookies lists and server addresses are left out. Read the doc before you share it. Nothing is
replayed or fetched.`,
  sample: '{"log": {"version": "1.2", "creator": {"name": "WebInspector", "version": "537.36"}, "pages": [{"id": "page_1", "title": "Shop"}], "entries": [{"startedDateTime": "2026-01-02T10:00:00.000Z", "time": 42, "request": {"method": "GET", "url": "https://api.example.com/items?api_key=abc", "headers": [{"name": "Accept", "value": "application/json"}]}, "response": {"status": 200, "statusText": "OK", "headers": [{"name": "Content-Type", "value": "application/json"}], "content": {"size": 13, "mimeType": "application/json", "text": "{\\"items\\": []}"}}}]}}',
};
