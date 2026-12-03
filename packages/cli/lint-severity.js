// SPDX-License-Identifier: Apache-2.0
// portable-doc.json's lint.severity: each lint rule's weight, error, warning or off. Nothing Node-only,
// so the config reader, the CLI's outputs and the MCP tools share it. A rule not listed stays a warning;
// every other check's problem (validate, links, budget, a file not read) is an error.

export const SEVERITIES = ['error', 'warning', 'off'];

/** The rules `map` (lint.severity) turns off, to leave out as --ignore leaves them. */
export const offRules = (map) => Object.keys(map ?? {}).filter((rule) => map[rule] === 'off');

/** A problem's severity, 'error' or 'warning': lint's from `map`, warning when not listed; any other check's an error. */
export const severityOf = (p, map) => (p.check === undefined || p.check === 'lint' ? (map?.[p.rule] === 'error' ? 'error' : 'warning') : 'error');

/** `rows` each with its severity when `map` is set (portable-doc.json gives lint.severity); as they are when not. */
export const withSeverity = (rows, map) => (map ? rows.map((p) => ({ ...p, severity: severityOf(p, map) })) : rows);
