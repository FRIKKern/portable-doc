// SPDX-License-Identifier: Apache-2.0
// The repo shapes `portable-doc init --template` writes: docs-site, handbook and api-reference. Each is the
// docs it writes, by path in the docs folder, and the publish target package.json's docs:publish script names;
// init adds portable-doc.json (the strict profile and site settings). {{project}} in them is filled from --set.

const text = (value) => [{ type: 'text', value }];
const h2 = (value) => ({ type: 'heading', level: 2, content: text(value) });
const p = (value) => ({ type: 'paragraph', content: text(value) });
const doc = (title, intro, ...blocks) => ({ title, blocks: [p(intro), ...blocks] });
const cards = (...items) => ({ type: 'cards', items: items.map(([title, words, href]) => ({ title, text: words, href })) });
const steps = (...rows) => ({ type: 'steps', steps: rows.map(([title, words]) => ({ title, blocks: [p(words)] })) });

const faq = doc('Questions', 'The questions people ask about {{project}} most, each with a short answer.',
  h2('Who looks after these docs?'), p('The {{project}} team does. Open an issue or a pull request when something is wrong.'),
  h2('How do I check my changes?'), p('Run npx portable-doc check docs before you commit; the pre-commit hook runs it too.'));

const glossary = doc('Glossary', 'The words {{project}} uses with one meaning, in alphabetical order.',
  h2('Doc'), p('One JSON file in the docs folder, with a title and a list of blocks.'),
  h2('Publish'), p('Turning the docs folder into a site with npx portable-doc publish.'));

export const TEMPLATES = {
  'docs-site': {
    about: 'a product docs site: guides, reference and FAQ',
    publish: 'mkdocs',
    docs: {
      'index.json': doc('{{project}} docs', 'Everything you need to use {{project}}, from the first install to the details.',
        cards(['Getting started', 'Install {{project}} and make your first change.', './guides/getting-started.json'],
          ['Glossary', 'The words these docs use.', './reference/glossary.json'],
          ['Questions', 'Short answers to common questions.', './faq/questions.json'])),
      'guides/getting-started.json': doc('Getting started', 'This guide takes you from nothing to a working {{project}} setup.',
        steps(['Install it', 'Add {{project}} to your project with your package manager.'],
          ['Set it up', 'Write the settings your team needs, and keep them in the repo.'],
          ['Try it', 'Make one small change and check that it works.'])),
      'reference/glossary.json': glossary,
      'faq/questions.json': faq,
    },
  },
  handbook: {
    about: 'a team handbook: onboarding, how the team works, and policies',
    publish: 'docsify',
    docs: {
      'index.json': doc('{{project}} handbook', 'How the {{project}} team works, and where to find what you need.',
        cards(['Your first week', 'What to set up and who to meet.', './onboarding/first-week.json'],
          ['Glossary', 'The words the team uses.', './policies/glossary.json'],
          ['Questions', 'Short answers to common questions.', './team/questions.json'])),
      'onboarding/first-week.json': doc('Your first week', 'Welcome to {{project}}. This is what your first week looks like.',
        steps(['Get your accounts', 'Ask your lead for access to the tools the team uses.'],
          ['Meet the team', 'Book a short call with each person you will work with.'],
          ['Ship something small', 'Pick a small task and see it through to the end.'])),
      'policies/glossary.json': glossary,
      'team/questions.json': faq,
    },
  },
  'api-reference': {
    about: 'an API reference: a quickstart, endpoints and a glossary',
    publish: 'starlight',
    docs: {
      'index.json': doc('{{project}} API', 'The {{project}} API: how to call it and what each endpoint does.',
        cards(['Quickstart', 'Make your first call.', './guides/quickstart.json'],
          ['Items', 'List the items you can see.', './endpoints/items.json'],
          ['Glossary', 'The words this reference uses.', './reference/glossary.json'])),
      'guides/quickstart.json': doc('Quickstart', 'This guide takes you to your first {{project}} API call.',
        steps(['Get a key', 'Create an API key in your account settings.'],
          ['Call the API', 'Send a request to the items endpoint with your key.'])),
      'endpoints/items.json': doc('Items', 'Lists the items the caller can see, newest first.',
        { type: 'api-endpoint', method: 'GET', path: '/items', params: [{ name: 'limit', in: 'query', required: false, type: 'integer', description: 'The most items to return.' }] }),
      'reference/glossary.json': glossary,
    },
  },
};
