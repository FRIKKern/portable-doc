import process from 'node:process';
import { ErrorCode, JSONRPCMessageSchema } from '@modelcontextprotocol/sdk/types.js';

export const MAX_MESSAGE_BYTES = 16 * 1024 * 1024;
export const MAX_REPLY_BYTES = 10 * 1024 * 1024 - 256 * 1024;
const EDGE = 256;
const ID = String.raw`(-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?|"(?:[^"\\]|\\.)*")`;
const HEAD_ID = new RegExp(String.raw`^\s*\{\s*(?:"jsonrpc"\s*:\s*"2\.0"\s*,\s*)?"id"\s*:\s*${ID}\s*[,}]`, 'd');
const TAIL_ID = new RegExp(String.raw`[,{]\s*"id"\s*:\s*${ID}\s*\}\s*$`, 'd');
const utf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
const empty = Buffer.alloc(0);
const requestId = (value) => (typeof value?.id === 'string' || Number.isSafeInteger(value?.id) ? value.id : null);
const replyTooLarge = (id) => JSON.stringify({
  jsonrpc: '2.0', id, error: { code: ErrorCode.InternalError, message: `reply exceeds ${MAX_REPLY_BYTES} bytes` },
}) + '\n';

function edgeId(bytes, pattern) {
  const match = pattern.exec(bytes.toString('latin1'));
  if (!match) return null;
  const [start, end] = match.indices[1];
  try {
    return requestId({ id: JSON.parse(utf8.decode(bytes.subarray(start, end))) });
  } catch {
    return null;
  }
}

function tailOf(before, part) {
  return Buffer.concat([before.subarray(Math.max(0, before.length + part.length - EDGE)), part.subarray(-EDGE)]);
}

export class BoundedStdioTransport {
  #stdin;
  #stdout;
  #limit;
  #buffer = empty;
  #size = 0;
  #skipped = null;

  constructor({ stdin = process.stdin, stdout = process.stdout, limit = MAX_MESSAGE_BYTES } = {}) {
    this.#stdin = stdin;
    this.#stdout = stdout;
    this.#limit = limit;
  }

  async start() {
    this.#stdin.on('data', this.#ondata);
    this.#stdin.on('error', this.#onerror);
    this.#stdin.on('end', this.#onend);
  }

  async close() {
    this.#stdin.off('data', this.#ondata);
    this.#stdin.off('error', this.#onerror);
    this.#stdin.off('end', this.#onend);
    this.#buffer = empty;
    this.#size = 0;
    this.#skipped = null;
    this.onclose?.();
  }

  async send(message) {
    let line = JSON.stringify(message) + '\n';
    if (Buffer.byteLength(line) > MAX_REPLY_BYTES) {
      line = replyTooLarge(requestId(message));
      if (Buffer.byteLength(line) > MAX_REPLY_BYTES) line = replyTooLarge(null);
    }
    this.#stdout.write(line);
  }

  #onerror = (error) => this.onerror?.(error);
  #onend = () => {
    if (this.#size || this.#skipped) this.#refuse(null, ErrorCode.ParseError, 'message is missing its final newline');
    return this.close();
  };

  #ondata = (chunk) => {
    let start = 0;
    while (start <= chunk.length) {
      const newline = chunk.indexOf(10, start);
      this.#take(chunk.subarray(start, newline === -1 ? chunk.length : newline));
      if (newline === -1) return;
      this.#finish();
      start = newline + 1;
    }
  };

  #take(part) {
    if (!part.length) return;
    if (this.#skipped) {
      this.#skipped.tail = tailOf(this.#skipped.tail, part);
      this.#skipped.size += part.length;
      return;
    }
    const size = this.#size + part.length;
    // Allow one extra byte until the newline tells us whether it was part of CRLF.
    if (size <= this.#limit + 1) {
      if (size > this.#buffer.length) {
        const capacity = Math.min(this.#limit + 1, Math.max(size, this.#buffer.length * 2, 1024));
        const buffer = Buffer.allocUnsafe(capacity);
        this.#buffer.copy(buffer, 0, 0, this.#size);
        this.#buffer = buffer;
      }
      part.copy(this.#buffer, this.#size);
      this.#size = size;
      return;
    }
    const before = this.#buffer.subarray(0, this.#size);
    const head = Buffer.concat([before.subarray(0, EDGE), part.subarray(0, Math.max(0, EDGE - before.length))]);
    this.#skipped = { head, tail: tailOf(before, part), size };
    this.#buffer = empty;
    this.#size = 0;
  }

  #overLimit(head, tail, size) {
    const id = edgeId(head, HEAD_ID) ?? edgeId(tail, TAIL_ID);
    return this.#refuse(id, ErrorCode.InvalidRequest, `message is ${size} bytes; the limit is ${this.#limit}`);
  }

  #finish() {
    if (this.#skipped) {
      const { head, tail, size } = this.#skipped;
      this.#skipped = null;
      return this.#overLimit(head, tail, size - (tail.at(-1) === 13 ? 1 : 0));
    }
    const end = this.#size && this.#buffer[this.#size - 1] === 13 ? this.#size - 1 : this.#size;
    const bytes = this.#buffer.subarray(0, end);
    this.#size = 0;
    if (end > this.#limit) return this.#overLimit(bytes.subarray(0, EDGE), bytes.subarray(-EDGE), end);
    let line;
    try {
      line = utf8.decode(bytes);
    } catch {
      return this.#refuse(null, ErrorCode.ParseError, 'message is not UTF-8');
    }
    if (/^[ \t\r]*$/.test(line)) return;
    let value;
    try {
      value = JSON.parse(line);
    } catch {
      return this.#refuse(null, ErrorCode.ParseError, 'message is not JSON');
    }
    const id = requestId(value);
    // Only accept an id if even the reply-cap error can echo it in full.
    if (typeof id === 'string' && Buffer.byteLength(replyTooLarge(id)) > MAX_REPLY_BYTES) {
      return this.#refuse(null, ErrorCode.InvalidRequest, 'id is too large to echo in an error reply');
    }
    const parsed = JSONRPCMessageSchema.safeParse(value);
    if (!parsed.success) return this.#refuse(id, ErrorCode.InvalidRequest, 'message is not JSON-RPC 2.0');
    this.onmessage?.(parsed.data);
  }

  #refuse(id, code, message) {
    this.send({ jsonrpc: '2.0', id, error: { code, message } });
  }
}
