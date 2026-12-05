// SPDX-License-Identifier: Apache-2.0
// Perl's POD documentation: a .pod file, or a .pm module whose POD sections are read and code left out.
// One row of portable-doc import's table (packages/cli/import-formats.js): this file is the whole of it.
import { fromPod } from '../pod-import.js';

export const format = {
  order: 253,
  id: 'pod',
  name: 'Perl POD',
  ends: ['pod', 'pm'],
  browser: true,
  read: (text, { limits } = {}) => fromPod(text, limits),
  help: `Perl POD (.pod, or a .pm module, whose code outside its POD is left out) imports with =head1 to =head4
headings, =over/=item lists (* bullets, 1. numbers, a term as a bold term and its text) nested by =over, indented
verbatim lines as code, B<> I<> C<> F<> S<> E<> X<> Z<> codes and their C<< >> forms, and L<> links: an address
through safeUrl, L</section> a heading here, a module name kept as words with a notice. =begin fmt and =for fmt
blocks are kept as code in that language, with a notice.`,
  sample: '=head1 NAME\n\nPack - fill a bag\n\n=head2 Steps\n\n=over\n\n=item *\n\nPack B<water> before I<noon>.\n\n=back\n\n    pack --water\n\n=cut\n',
};
