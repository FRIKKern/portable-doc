// SPDX-License-Identifier: Apache-2.0
// An OpenAPI 3 description in JSON: a .json file only when its root object has an openapi key of 3.x, so it never takes a doc or another export's JSON. One row of portable-doc import's table (packages/cli/import-formats.js): this file is the whole of it.
import { stem } from '../format-kit.js';
import { fromOpenApi, openApiRoot } from '../openapi-import.js';

export const format = {
  order: 246,
  id: 'openapi',
  name: 'OpenAPI 3 description',
  // Its own ending first, which convert --from openapi names its input by; a .json file only by its root.
  ends: ['openapi', 'json'],
  root: (text, end) => end === 'openapi' || openApiRoot(text),
  browser: true,
  read: (text, { name, limits } = {}) => fromOpenApi(text, limits, { title: stem(name) }),
  help: `An OpenAPI 3 description (a .json whose root has openapi: 3.x; convert --from openapi) imports as a reference doc:
info's title, version, description (Markdown) and servers (as text) first; a heading per tag, a heading per operation
under it with its description, an api-endpoint block (method, path, params with type and description), Request body
and Responses tables and each example as json code. A $ref is followed only inside the file; any other stays as text with a notice, never read or fetched.`,
  sample: '{"openapi": "3.0.3", "info": {"title": "Pets", "version": "1.0"}, "paths": {"/pets": {"get": {"summary": "List pets", "parameters": [{"name": "limit", "in": "query", "schema": {"type": "integer"}}], "responses": {"200": {"description": "The pets"}}}}}}',
};
