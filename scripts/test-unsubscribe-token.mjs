import assert from 'node:assert/strict';
import { createUnsubscribeToken, verifyUnsubscribeToken } from '../src/lib/unsubscribe.ts';

const secret = 'test-only-secret-with-at-least-32-bytes';
const token = await createUnsubscribeToken(42, secret);
assert.equal(await verifyUnsubscribeToken(token, secret), 42);
assert.equal(await verifyUnsubscribeToken(token, 'different-secret-with-at-least-32-bytes'), null);
assert.equal(await verifyUnsubscribeToken(`${token.slice(0, -1)}0`, secret), null);
assert.equal(await verifyUnsubscribeToken('0.' + 'a'.repeat(64), secret), null);
assert.equal(await verifyUnsubscribeToken('not-a-token', secret), null);
await assert.rejects(() => createUnsubscribeToken(0, secret));
await assert.rejects(() => createUnsubscribeToken(42, 'short'));
console.log('Newsletter unsubscribe token tests passed.');
