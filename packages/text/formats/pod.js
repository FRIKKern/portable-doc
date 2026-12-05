// SPDX-License-Identifier: Apache-2.0
// Perl's POD: a .pod file, or the POD sections of a .pm module. One row of portable-doc import's table (packages/cli/import-formats.js): this file is the whole of it.
import { fromPod } from '../pod-import.js';

export const format = {
  order: 254,
  id: 'pod',
  name: 'Perl POD',
  ends: ['pod', 'pm'],
  text: true,
  browser: true,
  read: (text, { limits } = {}) => fromPod(text, limits),
  help: `Perl POD (.pod, or a .pm module's POD sections, its code left out) imports with =head1 to =head4
headings, =over lists (=item * bullets, =item 1. numbers, other items a term in bold), indented verbatim
lines as code, B<> I<> C<> F<> marks, E<> escapes, X<> and Z<> dropped, and L<https://...> links through
the safe-address check; an L<> to a module or a section keeps its words, and =begin and =for blocks are code
in their format, one notice each.`,
  sample: '=head1 NAME\n\nPack - fill a bag\n\n=head1 SYNOPSIS\n\n  use Pack;\n  pack(water => 1);\n\n=over\n\n=item * Pack B<water> before I<noon>.\n\n=back\n\n=cut\n',
};
