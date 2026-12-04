// The type of every @portable-doc/text/formats/<id> module: one import format, as portable-doc import's
// table (packages/cli/import-formats.js) holds it. One declaration for the folder, so a format file
// added there is typed with no edit here.
import type { Block, ImportLimits, WorkMeter } from './index.js';

/** What a format reads a text into: a doc and its notices, or a failure and no doc. */
export interface FormatRead {
  doc: { title?: string; meta?: Record<string, unknown>; blocks: Block[] } | null;
  notices: ({ code: string; path?: string; line?: number; fix?: string } & Record<string, unknown>)[];
  failure?: { kind: string; message: string };
}

export interface ImportFormat {
  /** Where it sits in the table: among formats sharing an ending, the first whose root rule takes the text wins. */
  order: number;
  /** The MCP import tool's format name and convert's --from name (unless `from`); the file is formats/<id>.js. */
  id: string;
  /** convert's --from name, when not `id`. */
  from?: string;
  /** What it is, in words. */
  name: string;
  /** Its file endings, lowercase with no dot. */
  ends: string[];
  /** Import tells it by the ending alone. */
  text?: boolean;
  /** It needs no Node, so the playground opens it. */
  browser?: boolean;
  /** Whether a file with a shared ending is this format. */
  root?: (text: string, end: string) => boolean;
  /** The file's text as a doc. `name` is the file's name; `limits` the import's limits or its work meter; `beside(name)` whether a plain file of that name sits in the input's folder. */
  read: (text: string, options?: { name?: string; limits?: Partial<ImportLimits> | WorkMeter; beside?: (name: string) => boolean }) => FormatRead;
  /** Its paragraph in portable-doc import --help. */
  help?: string;
  /** A short text of it, which the MCP import tool's test and the playground's test import. */
  sample?: string;
}

export declare const format: ImportFormat;
