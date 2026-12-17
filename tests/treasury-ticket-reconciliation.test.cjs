const test = require('node:test');
const assert = require('node:assert/strict');
const { reconcileImportedTickets, findPriorDepositPaymentIds, argentinaIsoDate } = require('../src/lib/treasuryTicketReconciliation.ts');

test('reuses the unique imported ticket instead of counting the transfer twice', () => {
  const stored = [
    { id: '1', amount: 347900, reference: 'Ticket 1', payment_type: 'POINT' },
    { id: '2', amount: 50000, reference: 'Ticket 2', payment_type: 'POINT' },
    { id: '3', amount: 609950, reference: 'Ticket 3', payment_type: 'POINT' },
  ];
  const payment = { id: 'mp-1', amount: 609950, payment_type: 'TRANSFERENCIA', order_code: 'JS25621' };
  const result = reconcileImportedTickets(stored, [payment], 'spreadsheet');

  assert.equal(result.unmatchedPayments.length, 0);
  assert.equal(result.tickets.length, 3);
  assert.equal(result.tickets[2].mp_payment_id, 'mp-1');
  assert.equal(result.tickets[2].order_code, 'JS25621');
  assert.equal(result.tickets[2].payment_type, 'TRANSFERENCIA');
  assert.equal(result.tickets.reduce((sum, ticket) => sum + ticket.amount, 0), 1007850);
  assert.equal(stored[2].mp_payment_id, undefined);
});

test('does not guess when more than one ticket has the same amount', () => {
  const stored = [
    { amount: 609950, reference: 'Ticket 1' },
    { amount: 609950, reference: 'Ticket 2' },
  ];
  const payment = { id: 'mp-1', amount: 609950, order_code: 'JS25621' };
  const result = reconcileImportedTickets(stored, [payment], 'spreadsheet');
  assert.equal(result.unmatchedPayments.length, 1);
  assert.equal(result.tickets[0].mp_payment_id, undefined);
  assert.equal(result.tickets[1].mp_payment_id, undefined);
});

test('does not merge independent payments merely because they share an amount', () => {
  const stored = [{ amount: 609950, reference: 'Ticket 1' }];
  const payments = [
    { id: 'mp-1', amount: 609950, order_code: 'JS25621' },
    { id: 'mp-2', amount: 609950, order_code: 'JS25622' },
  ];
  const result = reconcileImportedTickets(stored, payments, 'spreadsheet');
  assert.equal(result.unmatchedPayments.length, 2);
  assert.equal(result.tickets[0].mp_payment_id, undefined);
});

test('does not infer a link for manually entered tickets', () => {
  const result = reconcileImportedTickets(
    [{ amount: 609950, reference: 'Ticket 1' }],
    [{ id: 'mp-1', amount: 609950, order_code: 'JS25621' }],
    'manual',
  );
  assert.equal(result.unmatchedPayments.length, 1);
});

test('excludes prior deposit matching deposit_amount received before delivery date (JS27901)', () => {
  const excluded = findPriorDepositPaymentIds({
    payments: [
      { id: 'dep-60k', amount: 60000, received_at: '2026-12-10T12:09:00+00:00' },
      { id: 'bal-601k', amount: 601375, received_at: '2026-12-16T15:18:00+00:00' },
    ],
    depositAmount: 60000,
    toCollectAmount: 601375,
    isPreviouslyPaid: false,
    settlementDate: '2026-12-16',
  });
  assert.deepEqual([...excluded], ['dep-60k']);
});

test('excludes prior deposit when remaining balance is paid in cash (JS27564)', () => {
  const excluded = findPriorDepositPaymentIds({
    payments: [{ id: 'dep-50k', amount: 50000, received_at: '2026-12-02T14:00:00+00:00' }],
    depositAmount: 50000,
    toCollectAmount: 572900,
    isPreviouslyPaid: false,
    settlementDate: '2026-12-14',
  });
  assert.deepEqual([...excluded], ['dep-50k']);
});

test('keeps legitimate prior-day payment when order has no deposit recorded (JS27522)', () => {
  const excluded = findPriorDepositPaymentIds({
    payments: [{ id: 'full-249k', amount: 249900, received_at: '2026-12-02T22:00:00+00:00' }],
    depositAmount: 0,
    toCollectAmount: 249900,
    isPreviouslyPaid: false,
    settlementDate: '2026-12-03',
  });
  assert.deepEqual([...excluded], []);
});

test('keeps split delivery-day payments when deposit is zero', () => {
  const excluded = findPriorDepositPaymentIds({
    payments: [
      { id: 'p1', amount: 249000, received_at: '2026-12-14T15:00:00+00:00' },
      { id: 'p2', amount: 900, received_at: '2026-12-14T15:05:00+00:00' },
    ],
    depositAmount: 0,
    toCollectAmount: 249900,
    isPreviouslyPaid: false,
    settlementDate: '2026-12-14',
  });
  assert.deepEqual([...excluded], []);
});

test('excludes all linked payments when balance to collect on route sheet is zero (JS27658)', () => {
  const excluded = findPriorDepositPaymentIds({
    payments: [{ id: 'p1', amount: 197600, received_at: '2026-12-04T15:00:00+00:00' }],
    depositAmount: 0,
    toCollectAmount: 0,
    isPreviouslyPaid: false,
    settlementDate: '2026-12-09',
  });
  assert.deepEqual([...excluded], ['p1']);
});

test('handles Argentina timezone rollover (UTC midnight next day is still same AR day)', () => {
  assert.equal(argentinaIsoDate('2026-12-16T01:30:00+00:00'), '2026-12-15');
  assert.equal(argentinaIsoDate('2026-12-16T03:00:00+00:00'), '2026-12-16');
  const excluded = findPriorDepositPaymentIds({
    payments: [
      { id: 'dep', amount: 60000, received_at: '2026-12-16T01:30:00+00:00' },
      { id: 'bal', amount: 100000, received_at: '2026-12-16T15:00:00+00:00' },
    ],
    depositAmount: 60000,
    toCollectAmount: 100000,
    isPreviouslyPaid: false,
    settlementDate: '2026-12-16',
  });
  assert.deepEqual([...excluded], ['dep']);
});
