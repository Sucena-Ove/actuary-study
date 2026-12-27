'use strict';

// Never accept a claimed score, answer key, user ID or free-form notes.
const manifest = require('../question-ids.json');
const answerKey = require('../exam-answers.json');
const extensionIds = new Set(require('../exam-extensions.json'));
const probabilityIds = new Set(manifest.ids);
const actuarialIds = new Set(manifest.am);
const examKeys = new Set(['mode', 'ids', 'index', 'answers', 'flags', 'startedAt', 'deadline', 'submittedAt', 'dailyDate']);
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);

function examSheet(subject, raw, legacy = false) {
  if (!object(raw) || (!legacy && Object.keys(raw).some(key => !examKeys.has(key)))) return null;
  const { mode, ids, startedAt, deadline, submittedAt, index = 0, flags = [], answers = {} } = raw;
  const probability = subject === 'probability';
  if (!probability && subject !== 'am') return null;
  const registry = probability ? probabilityIds : actuarialIds;
  const size = probability ? 50 : 40;
  const daily = mode === 'daily';
  if (mode !== 'paper' && mode !== 'random' && !(probability && (daily || mode === 'original'))) return null;
  if (!Array.isArray(ids) || ids.length < 1 || ids.length > size || (!daily && ids.length !== size)) return null;
  const idSet = new Set(ids);
  const first = mode === 'original' ? 1 : mode === 'paper' ? (probability ? 51 : 3401) : null;
  if (idSet.size !== ids.length || ids.some((id, i) => !registry.has(id) ||
      (first !== null && id !== first + i) ||
      (probability && mode === 'random' && extensionIds.has(id)))) return null;
  if (!Number.isSafeInteger(startedAt) || startedAt < 0 || !Number.isSafeInteger(deadline) ||
      deadline !== startedAt + ids.length * (probability ? 216000 : 360000) ||
      deadline > 253402300799999 || (submittedAt !== null && (!Number.isSafeInteger(submittedAt) ||
      submittedAt < startedAt || submittedAt > deadline))) return null;
  if (daily) {
    const date = new Date(startedAt + 8 * 3600000).toISOString().slice(0, 10);
    if (raw.dailyDate !== date) return null;
  } else if (!legacy && raw.dailyDate !== undefined) return null;
  if (!Number.isInteger(index) || index < 0 || index >= ids.length ||
      !Array.isArray(flags) || flags.length > ids.length || flags.some(id => !idSet.has(id)) ||
      new Set(flags).size !== flags.length || !object(answers)) return null;
  const clean = {};
  for (const [key, choice] of Object.entries(answers)) {
    const id = Number(key);
    const choices = !probability && id >= 3401 && id <= 3440 ? 5 : 4;
    if (String(id) !== key || !idSet.has(id) || !Number.isInteger(choice) || choice < 0 || choice >= choices) return null;
    clean[key] = choice;
  }
  const sheet = { mode, ids, index, answers: clean, flags, startedAt, deadline, submittedAt };
  if (daily) sheet.dailyDate = raw.dailyDate;
  return sheet;
}

function gradedSheet(sheet) {
  // Store outcomes in paper order at first submission. A later key revision must
  // not change the member's historical score or the per-topic correct counts.
  const correctIds = sheet.ids.filter(id => {
    if (!Number.isInteger(answerKey[id])) throw new Error('Missing exam answer');
    return sheet.answers[id] === answerKey[id];
  });
  return { ...sheet, correctIds };
}

module.exports = { examSheet, gradedSheet };
