'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { validateVerifiers, questionSets } = require('../lib/question-votes.cjs');

// @waline/admin 0.36.0 concatenates SITE_URL and the thread path. Our thread
// already contains /actuary-study, so resolve only the fixed question format.
const ADMIN_LINK_SOURCE = 'Ea = (e) => (window.SITE_URL ?? "") + e, Da =';
const ADMIN_LINK_PATCH = String.raw`Ea = (e) => (/^\/actuary-study\/questions\/[1-9]\d*\.html$/u.test(e) ? new URL(e, window.SITE_URL).href : (window.SITE_URL ?? "") + e), Da =`;

function patchAdminBundle(source) {
  if (source.split(ADMIN_LINK_SOURCE).length - 1 !== 1) throw new Error('Pinned administrator link patch must match exactly once');
  return source.replace(ADMIN_LINK_SOURCE, ADMIN_LINK_PATCH);
}

function build() {
  const root = path.join(__dirname, '..');
  const manifest = JSON.parse(fs.readFileSync(path.join(root, 'question-ids.json'), 'utf8'));
  const { all: ids, probability } = questionSets(manifest);
  const answers = JSON.parse(fs.readFileSync(path.join(root, 'exam-answers.json'), 'utf8'));
  if (Object.keys(answers).length !== ids.length || ids.some(id => !Number.isInteger(answers[id]) ||
      answers[id] < 0 || answers[id] >= (id >= 3401 && id <= 3440 ? 5 : 4))) {
    throw new Error('Missing or invalid answer in the grading manifest');
  }
  const extensions = JSON.parse(fs.readFileSync(path.join(root, 'exam-extensions.json'), 'utf8'));
  if (!Array.isArray(extensions) || extensions.some(id => !probability.has(id)) ||
      new Set(extensions).size !== extensions.length) throw new Error('Invalid probability extension IDs');
  const verifiers = validateVerifiers(JSON.parse(fs.readFileSync(path.join(root, 'study-access-verifiers.json'), 'utf8')));
  if (!verifiers.length) throw new Error('At least one study access verifier is required for rankings');
  const admin = patchAdminBundle(fs.readFileSync(require.resolve('@waline/admin'), 'utf8'));
  fs.mkdirSync(path.join(root, 'public'), { recursive: true });
  fs.writeFileSync(path.join(root, 'public/admin.js'), admin);
  fs.copyFileSync(path.join(root, 'LICENSE.waline'), path.join(root, 'public/LICENSE.waline.txt'));
  console.log(`Prepared pinned administrator UI and ${ids.length} legal question IDs.`);
}

if (require.main === module) build();
module.exports = { patchAdminBundle };
