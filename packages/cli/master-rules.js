// SPDX-License-Identifier: Apache-2.0
// The rules check's master check reports (master-ref.js), apart so check-rules.js stays free of Node.

/** master-missing (not there), master-outdated (its meta.version is newer) and master-outside (leaves the doc's folder). */
export const MASTER_RULES = ['master-missing', 'master-outdated', 'master-outside'];
