// SPDX-License-Identifier: Apache-2.0
// An AsyncAPI 2.x or 3.x description in JSON: a .json file only when its root object has an asyncapi key of 2.x or 3.x, so it never takes a doc or another export's JSON. One row of portable-doc import's table (packages/cli/import-formats.js): this file is the whole of it.
import { stem } from '../format-kit.js';
import { asyncApiRoot, fromAsyncApi } from '../asyncapi-import.js';

export const format = {
  order: 246,
  id: 'asyncapi',
  name: 'AsyncAPI description',
  // Its own ending first, which convert --from asyncapi names its input by; a .json file only by its root.
  ends: ['asyncapi', 'json'],
  root: (text, end) => end === 'asyncapi' || asyncApiRoot(text),
  browser: true,
  read: (text, { name, limits } = {}) => fromAsyncApi(text, limits, { title: stem(name) }),
  help: `An AsyncAPI 2.x or 3.x description (a .json whose root has asyncapi: 2.x or 3.x; convert --from asyncapi) imports
as a reference doc: info's title, version and description (Markdown) first, then servers as a table; a heading per
channel (its address or name) with its description and parameters table; under it a heading per operation (publish
and subscribe, or send and receive) with each message's name, content type and description, its payload as a fields
table (nested objects as dotted paths) and each example as json code. A $ref is followed only inside the file; any
other stays as text with a notice, never read or fetched.`,
  sample: '{"asyncapi": "3.0.0", "info": {"title": "Lights", "version": "1.0"}, "channels": {"lit": {"address": "light/{id}", "parameters": {"id": {"description": "The light"}}, "messages": {"lit": {"payload": {"type": "object", "properties": {"lux": {"type": "integer"}}}}}}}, "operations": {"onLit": {"action": "receive", "channel": {"$ref": "#/channels/lit"}}}}',
};
