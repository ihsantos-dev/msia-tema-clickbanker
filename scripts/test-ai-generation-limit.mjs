import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFile } from 'node:fs/promises';
import { consumeAiGenerationSlot } from '../src/lib/aiGenerationLimit.ts';

const db = new DatabaseSync(':memory:');
db.exec(await readFile(new URL('../migrations/0005_ai_generation_rate_limit.sql', import.meta.url), 'utf8'));
const adapter = {
  prepare(sql) {
    let values = [];
    const statement = {
      bind(...args) { values = args; return statement; },
      first() { return db.prepare(sql).get(...values) ?? null; },
    };
    return statement;
  },
};

const start = 1_800_000_000;
for (let i = 1; i <= 3; i++) {
  const result = await consumeAiGenerationSlot(adapter, start + i);
  assert.equal(result.allowed, true, `generation ${i} should be allowed`);
  assert.equal(result.used, i);
}
const blocked = await consumeAiGenerationSlot(adapter, start + 4);
assert.equal(blocked.allowed, false, 'fourth generation in the same hour must be blocked');
assert.equal(blocked.used, 4);
const reset = await consumeAiGenerationSlot(adapter, start + 3601);
assert.equal(reset.allowed, true, 'a new hour window must reset the limit');
assert.equal(reset.used, 1);

console.log('AI generation hourly limit passed: 3 allowed, 4th blocked, next window reset.');
db.close();
