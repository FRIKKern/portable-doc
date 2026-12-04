// The type of every @portable-doc/text/writers/<name> module: one writer, with its render format (a row
// of portable-doc render --format's table, packages/cli/formats.js) and the registry's writers it runs.
// One declaration for the folder, so a writer file added there is typed with no edit here.
import type { Block, Doc } from './index.js';

/** One render format: what portable-doc render --format <name> and MCP render write. */
export interface RenderFormat {
  /** The --format and MCP format value; the file is writers/<name>.js. */
  name: string;
  /** The package and export it runs, as "<package> <export>". */
  writer: string;
  /** What it is, for render's help and MCP render's description. */
  about: string;
  /** The MCP reply's key for it. */
  key: string;
  /** Its file ending; a playground tab's is its `file`. */
  ending?: string;
  binary?: boolean;
  /** It may run in the MCP server: it reads no file and fetches nothing. */
  mcp: boolean;
  /** The MCP render arguments it takes besides doc, format and section. */
  options: string[];
  /** The render flags it takes besides --format, --section, -o and --force. */
  flags: string[];
  /** The value under `key`, or null where render writes it itself. */
  write: ((doc: Doc, options?: Record<string, unknown>) => unknown) | null;
  /** The value as the CLI prints it, when it is not the value itself. */
  print?: (value: unknown) => string;
  /** The playground tab's label, and [extension, media type] for its download. */
  label?: string;
  file?: [string, string];
  /** Its paragraph in render's README section. */
  readme?: string;
}

/** One writer of the registry every writers-keep test walks. */
export interface RegistryWriter {
  /** Its place in the registry. */
  order: number;
  name: string;
  package: string;
  export: string;
  method?: string;
  /** The kind of string it writes. */
  writes: string;
  write: (blocks: Block[]) => { output: string; lost?: string[]; readBack?: unknown };
}

export interface Writer {
  /** The format's place in render --format's list. */
  order?: number;
  format?: RenderFormat;
  registry?: RegistryWriter[];
}

export declare const writer: Writer;

/**
 * What each writers-keep test reads of the file's registry writers, by writer name and then by test
 * (writers-keep-<test>.test.mjs, writers-escape, writers-parse): `unread` and `excused` (its losses, each
 * with why) and the test's other per-writer fields. Test-side; absent where a writer declares none.
 */
export declare const keeps: Record<string, Record<string, Record<string, unknown>>> | undefined;
