// SPDX-License-Identifier: Apache-2.0
// UsageError, alone: nothing Node-only, so the playground bundles the config reader that throws it.

/** A usage error: the CLI prints the message and the command's usage, and exits 2. */
export class UsageError extends Error {}
