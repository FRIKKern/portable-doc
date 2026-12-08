import assert from 'node:assert/strict';
import { once } from 'node:events';
import { PassThrough } from 'node:stream';
import { test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { BoundedStdioTransport, MAX_MESSAGE_BYTES, MAX_REPLY_BYTES } from './stdio.js';

const ping = (id) => ({ jsonrpc: '2.0', id, method: 'ping' });
const frame = (message) => `${JSON.stringify(message)}\n`;

async function open(t, limit) {
  const stdin = new PassThrough();
  const stdout = new PassThrough();
  const transport = new BoundedStdioTransport({ stdin, stdout, limit });
  const received = [];
  const errors = [];
  transport.onmessage = (message) => received.push(message);
  stdout.on('data', (chunk) => errors.push(JSON.parse(chunk)));
  await transport.start();
  t.after(() => transport.close());
  return { stdin, transport, received, errors };
}

test('stdio waits for LF, including when a UTF-8 character and CRLF are split across chunks', async (t) => {
  const { stdin, received, errors } = await open(t, 128);
  const first = Buffer.from(JSON.stringify(ping('café 😀')) + '\r');
  for (const byte of first) stdin.write(Buffer.from([byte]));
  assert.deepEqual(received, []);
  assert.deepEqual(errors, []);
  stdin.write(`\n${frame(ping(2))} \t\r\n${frame(ping(3))}`);
  assert.deepEqual(received, [ping('café 😀'), ping(2), ping(3)]);
  assert.deepEqual(errors, []);
});

test('malformed JSON, invalid UTF-8 and header lines each get a parse error and leave the next line readable', async (t) => {
  const { stdin, received, errors } = await open(t, 256);
  stdin.write('Content-Length: 38\r\nContent-Length: -1\r\n\r\n');
  stdin.write('Content-Length: 9007199254740992\n{\n\u00a0\n');
  stdin.write(Buffer.concat([Buffer.from('{"jsonrpc":"2.0","id":"'), Buffer.from([0xc3]), Buffer.from('","method":"ping"}\n')]));
  stdin.write(frame(ping('valid')));
  assert.deepEqual(received, [ping('valid')]);
  assert.deepEqual(errors.map(({ id, error }) => [id, error.code, error.message]), [
    ...Array.from({ length: 5 }, () => [null, ErrorCode.ParseError, 'message is not JSON']),
    [null, ErrorCode.ParseError, 'message is not UTF-8'],
  ]);
});

test('the byte limit excludes LF and CRLF and discards a whole oversized frame', async (t) => {
  const message = ping('å');
  const line = JSON.stringify(message);
  const limit = Buffer.byteLength(line);
  const { stdin, received, errors } = await open(t, limit);
  stdin.write(`${line}\n${line}\r`);
  stdin.write(`\n${line} \r\n`);
  stdin.write(`{"id":4,"method":"${'é'.repeat(256)}`);
  stdin.write('x'.repeat(256));
  stdin.write(`"}\n${line}\n`);
  assert.deepEqual(received, [message, message, message]);
  assert.deepEqual(errors.map(({ id, error }) => [id, error.code]), [[message.id, ErrorCode.InvalidRequest], [4, ErrorCode.InvalidRequest]]);
  assert.equal(errors[0].error.message, `message is ${limit + 1} bytes; the limit is ${limit}`);
});

test('oversized frames recover complete request ids from the edges', async (t) => {
  const { stdin, received, errors } = await open(t, 256);
  const body = 'é'.repeat(400);
  stdin.write(`{"id":1.5,"method":"${body}"}\n{"id":1e2,"method":"${body}"}\n`);
  stdin.write(`{"id":9007199254740992,"method":"${body}"}\n{"id":"${body}","method":"ping"}\n`);
  stdin.write(`{"method":"${body}","id":"été"}\n${frame(ping(1))}`);
  assert.deepEqual(received, [ping(1)]);
  assert.deepEqual(errors.map(({ id, error }) => [id, error.code]), [null, 100, null, null, 'été'].map((id) => [id, ErrorCode.InvalidRequest]));
});

test('structurally invalid JSON-RPC returns InvalidRequest with a valid id when available', async (t) => {
  const { stdin, received, errors } = await open(t, 256);
  stdin.write(`[]\n${frame({ ...ping(-2), params: [] })}{"jsonrpc":"2.0","method":"ping","id":1e999}\n${frame(ping(6))}`);
  assert.deepEqual(received, [ping(6)]);
  assert.deepEqual(errors.map(({ id, error }) => [id, error.code]), [null, -2, null].map((id) => [id, ErrorCode.InvalidRequest]));
});

test('EOF reports an unfinished line and closes the transport', async (t) => {
  const { stdin, transport, errors } = await open(t, 128);
  let closed = false;
  transport.onclose = () => { closed = true; };
  const ended = once(stdin, 'end');
  stdin.end('{');
  await ended;
  assert.equal(closed, true);
  assert.equal(errors[0].error.code, ErrorCode.ParseError);
  assert.equal(errors.length, 1);
});

test('outgoing replies obey the byte cap including the JSON-RPC envelope', async (t) => {
  const { transport, errors } = await open(t);
  const reply = { jsonrpc: '2.0', id: 0, result: { text: '' } };
  reply.result.text = 'x'.repeat(MAX_REPLY_BYTES - Buffer.byteLength(frame(reply)));
  await transport.send(reply);
  assert.equal(Buffer.byteLength(frame(errors.shift())), MAX_REPLY_BYTES);
  reply.result.text += 'x';
  await transport.send(reply);
  assert.deepEqual(errors, [{ jsonrpc: '2.0', id: 0, error: { code: ErrorCode.InternalError, message: `reply exceeds ${MAX_REPLY_BYTES} bytes` } }]);
});

test('request ids must fit in a reply-cap error, measured in JSON bytes', async (t) => {
  const { stdin, transport, received, errors } = await open(t);
  const error = { code: ErrorCode.InternalError, message: `reply exceeds ${MAX_REPLY_BYTES} bytes` };
  const available = MAX_REPLY_BYTES - Buffer.byteLength(frame({ jsonrpc: '2.0', id: '', error }));
  const id = 'é'.repeat(Math.floor(available / 2)) + 'x'.repeat(available % 2);
  const tooLarge = frame(ping(`${id}x`));
  assert.ok(Buffer.byteLength(tooLarge) <= MAX_MESSAGE_BYTES);
  stdin.write(frame(ping(id)));
  stdin.write(tooLarge);
  stdin.write(frame(ping('next')));
  assert.equal(received.length, 2);
  assert.ok(received[0].id === id);
  assert.deepEqual(received[1], ping('next'));
  assert.deepEqual(errors, [{ jsonrpc: '2.0', id: null, error: { code: ErrorCode.InvalidRequest, message: 'id is too large to echo in an error reply' } }]);

  await transport.send({ jsonrpc: '2.0', id, result: { text: 'x'.repeat(128) } });
  assert.equal(errors.length, 2);
  assert.ok(errors[1].id === id);
  assert.deepEqual(errors[1].error, error);
  assert.equal(Buffer.byteLength(frame(errors[1])), MAX_REPLY_BYTES);
});
