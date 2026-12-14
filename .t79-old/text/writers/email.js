// SPDX-License-Identifier: Apache-2.0
// render --format email: its row of the render formats (formats.js). This file is the whole of it.
import { toEmailHtml } from '../email-html.js';

export const writer = {
  order: 40,
  format: {
    name: 'email', writer: '@portable-doc/text toEmailHtml', about: 'an email body, HTML styled inline for mail apps', key: 'html', mcp: true, options: [], flags: [], write: (doc) => toEmailHtml(doc),
    label: 'Email', file: ['html', 'text/html;charset=utf-8'],
  },
};
