type StoredTicket = {
  amount: number | string;
  reference?: string | null;
  payment_type?: string | null;
  order_id?: string | null;
  order_code?: string | null;
  mp_payment_id?: string | null;
  notes?: string | null;
};

type LinkedPayment = {
  id: string;
  amount: number | string;
  payment_type?: string | null;
  order_id?: string | null;
  order_code?: string | null;
  received_at?: string | null;
  receivedAt?: string | null;
};

const amountInCents = (value: number | string) => Math.round(Number(value) * 100);

const argentinaDateFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Argentina/Buenos_Aires",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/** Convert an ISO timestamp (or YYYY-MM-DD date) to its calendar day in Argentina. */
export function argentinaIsoDate(value?: string | null): string | null {
  const raw = String(value || "").trim();
  if (!raw) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw;
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) return null;
  const parts = argentinaDateFormatter.formatToParts(parsed);
  const year = parts.find(p => p.type === "year")?.value;
  const month = parts.find(p => p.type === "month")?.value;
  const day = parts.find(p => p.type === "day")?.value;
  return year && month && day ? `${year}-${month}-${day}` : null;
}

/** Identify linked MP payments that correspond to a prior deposit (seña) already
 * excluded from the route sheet's balance to collect, so auto-detection does not
 * subtract the same advance twice from the driver's expected cash.
 */
export function findPriorDepositPaymentIds(params: {
  payments: Array<{ id: string; amount: number | string; received_at?: string | null; receivedAt?: string | null }>;
  depositAmount: number;
  toCollectAmount: number;
  isPreviouslyPaid?: boolean;
  settlementDate?: string | null;
}): Set<string> {
  const priorIds = new Set<string>();
  const { payments, depositAmount, toCollectAmount, isPreviouslyPaid, settlementDate } = params;
  if (!payments.length) return priorIds;
  if (isPreviouslyPaid) {
    payments.forEach(p => priorIds.add(String(p.id)));
    return priorIds;
  }

  const targetDay = argentinaIsoDate(settlementDate);
  const toCollectCents = Math.max(0, amountInCents(toCollectAmount || 0));
  if (toCollectCents <= 0) {
    payments.forEach(p => priorIds.add(String(p.id)));
    return priorIds;
  }

  let remainingDeposit = Math.max(0, amountInCents(depositAmount || 0));
  if (remainingDeposit <= 0 || !targetDay) return priorIds;

  const annotated = payments.map(p => {
    const stamp = p.received_at ?? p.receivedAt ?? null;
    const ms = stamp ? Date.parse(stamp) : Number.NaN;
    return {
      id: String(p.id),
      cents: Math.max(0, amountInCents(p.amount || 0)),
      day: argentinaIsoDate(stamp),
      ms: Number.isFinite(ms) ? ms : Number.MAX_SAFE_INTEGER,
    };
  }).sort((a, b) => a.ms - b.ms);

  const earlier = annotated.filter(p => p.day !== null && p.day < targetDay && p.cents > 0);
  const exactEarlier = earlier.find(p => p.cents === remainingDeposit);
  if (exactEarlier) {
    priorIds.add(exactEarlier.id);
    remainingDeposit = 0;
  } else {
    for (const p of earlier) {
      if (remainingDeposit <= 0) break;
      if (p.cents <= remainingDeposit) {
        priorIds.add(p.id);
        remainingDeposit -= p.cents;
      }
    }
  }

  // Same-day deposit: only exclude when the combined digital payments actually
  // exceed the balance to collect and a single payment matches the remaining deposit.
  if (remainingDeposit > 0) {
    const totalRemainingCents = annotated
      .filter(p => !priorIds.has(p.id))
      .reduce((sum, p) => sum + p.cents, 0);
    if (totalRemainingCents > toCollectCents) {
      const sameDayExact = annotated.find(p =>
        !priorIds.has(p.id) && p.day === targetDay && p.cents === remainingDeposit
      );
      if (sameDayExact) priorIds.add(sameDayExact.id);
    }
  }

  return priorIds;
}

/** Match a uniquely identifiable imported sheet ticket to its later MP payment.
 * The result is display-only; callers decide whether to persist anything.
 */
export function reconcileImportedTickets<T extends StoredTicket, P extends LinkedPayment>(
  storedTickets: T[],
  linkedPayments: P[],
  source: string,
): { tickets: T[]; unmatchedPayments: P[] } {
  const tickets = storedTickets.map(ticket => ({ ...ticket }));
  const existingPaymentIds = new Set(tickets.map(ticket => ticket.mp_payment_id).filter(Boolean));
  const candidates = linkedPayments.filter(payment => !existingPaymentIds.has(payment.id));
  const paymentCounts = new Map<number, number>();
  for (const payment of candidates) {
    const amount = amountInCents(payment.amount);
    paymentCounts.set(amount, (paymentCounts.get(amount) || 0) + 1);
  }

  const unmatchedPayments: P[] = [];
  for (const payment of candidates) {
    const amount = amountInCents(payment.amount);
    const matchingIndexes = source === "spreadsheet" && Number.isFinite(amount) && amount > 0
      ? tickets.flatMap((ticket, index) =>
        !ticket.mp_payment_id && !ticket.order_id && !ticket.order_code &&
        /^Ticket \d+$/i.test(String(ticket.reference || "").trim()) && amountInCents(ticket.amount) === amount
          ? [index] : [])
      : [];
    if (paymentCounts.get(amount) !== 1 || matchingIndexes.length !== 1) {
      unmatchedPayments.push(payment);
      continue;
    }

    const index = matchingIndexes[0];
    const ticket = tickets[index];
    tickets[index] = {
      ...ticket,
      order_id: payment.order_id || null,
      order_code: payment.order_code || null,
      mp_payment_id: payment.id,
      payment_type: String(payment.payment_type || "POINT").toUpperCase(),
      notes: [ticket.notes, "Conciliado con Chequeo de Pagos por importe único"].filter(Boolean).join(" · "),
    };
  }
  return { tickets, unmatchedPayments };
}
