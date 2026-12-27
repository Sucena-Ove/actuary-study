'use strict';

const { memberStore, memberPool } = require('../../lib/members-store.cjs');
const { membersHandler } = require('../../lib/members.cjs');

let store;
exports.handler = membersHandler(() => store ||= memberStore(memberPool(process.env)));
