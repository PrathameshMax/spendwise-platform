import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BUDGETS, CATEGORIES, months, plan, transactions } from './demo-plan.mjs';

test('the last full month crosses the year boundary in January', () => {
  assert.deepEqual(months({ year: 2027, month: 1, day: 1 }), { previous: '2026-12', current: '2027-01' });
  assert.deepEqual(months({ year: 2027, month: 3, day: 15 }), { previous: '2027-02', current: '2027-03' });
});

test('no transaction is dated after today', () => {
  for (const today of [{ year: 2027, month: 1, day: 1 }, { year: 2027, month: 2, day: 28 }, { year: 2028, month: 2, day: 29 }]) {
    const { current } = months(today);
    const dates = plan(today).transactions[current].map((t) => t.transactionDate);
    assert.ok(dates.every((d) => Number(d.slice(8)) <= today.day), `${current}: ${dates}`);
  }
});

test('on the 1st the current month has only the salary', () => {
  const current = plan({ year: 2027, month: 1, day: 1 }).transactions['2027-01'];
  assert.deepEqual(current.map((t) => [t.category, t.type]), [['Salary', 'INCOME']]);
});

test('in a full month exactly one category goes over its budget', () => {
  const spent = {};
  for (const t of transactions('2026-12').filter((t) => t.type === 'EXPENSE')) {
    spent[t.category] = (spent[t.category] ?? 0) + t.amount;
  }
  const over = Object.keys(BUDGETS).filter((c) => spent[c] > BUDGETS[c]);
  assert.deepEqual(over, ['Dining']);
});

test('every transaction and budget uses a known category', () => {
  const used = [...transactions('2026-12').map((t) => t.category), ...Object.keys(BUDGETS)];
  assert.ok(used.every((c) => CATEGORIES.includes(c)));
});
