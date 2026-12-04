/**
 * paymentStrategy.js
 * ---------------------------------------------------------------------------
 * DESIGN PATTERN: STRATEGY  (IT1814 — 04 Handout 1)
 *
 *   "Define a family of algorithms, encapsulate each one, and make them
 *    interchangeable. Strategy lets the algorithm vary independently from
 *    the clients that use it."
 *
 *   Roles in this file:
 *     Strategy (interface) → PaymentStrategy          (abstract base class)
 *     ConcreteStrategy A   → OnlinePaymentStrategy    (GCash / Maya)
 *     ConcreteStrategy B   → OnsiteCashierStrategy    (Finance Office cashier)
 *     Context              → PaymentProcessor         (holds ONE strategy and
 *                                                     delegates every call to it)
 *
 *   Each strategy answers the SAME questions in its OWN way:
 *     1. computeTotals()           → how much is due now, what balance remains
 *     2. generateReferenceNumber() → which reference number the parent receives
 *     3. finalize()                → what the finished receipt looks like
 *     4. showConfirmation()        → which confirmation screen to open
 *
 *   The page controller never writes `if (method === 'online') … else …`.
 *   It just swaps the strategy inside the context:
 *       processor.setStrategy(PAYMENT_STRATEGIES[selectedMethod]);
 *
 * SOLID
 *   - Open/Closed: adding e.g. a "BankTransferStrategy" means writing ONE new
 *     class and registering it — no existing class has to change.
 *   - Liskov Substitution: any PaymentStrategy can replace another inside
 *     PaymentProcessor without breaking it.
 *   - SRP: this file only contains payment RULES (amounts, references,
 *     statuses). It never touches the DOM — the view (paymentFlow.js) draws.
 * ---------------------------------------------------------------------------
 */

/* ===========================================================================
 * OFFICIAL FEE SCHEDULE — Casa De Soleil Child Development Center, Inc.
 * S.Y. 2026–2027 • Marilao Campus
 *
 * This is the ONE place the school's fees live (single source of truth).
 * enroll.html, tuition.html, admin-tuition.html and programs.html all read
 * from here — never type a peso amount anywhere else.
 * ======================================================================== */

export const TUITION = Object.freeze({
  schoolYear: '2026–2027',
  campus: 'Marilao Campus',
  miscFees: 7300,                 // ₱7,300.00 Misc./Other Fees (every level, every plan)
  onsiteHoldDays: 3,              // 3-day grace period at the cashier
});

/** Values sent as `fee_level` (backend column). */
export const FeeLevels = Object.freeze({
  PRESCHOOL: 'preschool',         // Nursery, Kindergarten 1 & 2, Preparatory
  GRADE_SCHOOL: 'grade_school',   // Grade School / Elementary
});

export const FEE_LEVEL_LABELS = Object.freeze({
  [FeeLevels.PRESCHOOL]: 'Pre-School',
  [FeeLevels.GRADE_SCHOOL]: 'Grade School',
});

/** Values sent as `payment_method` (backend column). */
export const PaymentMethods = Object.freeze({
  ONLINE: 'online',
  ONSITE: 'onsite',
});

/** Values sent as `payment_plan` (backend column) — the 5 official plans. */
export const PaymentPlans = Object.freeze({
  CASH: 'cash',
  SEMI_ANNUAL: 'semi_annual',
  QUARTERLY: 'quarterly',
  MONTHLY: 'monthly',
  EASY_PAYMENT: 'easy_payment',
});

/** Monthly plans: the 1st day of July 2026 … March 2027 (9 payments). */
const MONTHLY_DUE_DATES = Object.freeze([
  '2026-07-01', '2026-08-01', '2026-09-01', '2026-10-01', '2026-11-01',
  '2026-12-01', '2027-01-01', '2027-02-01', '2027-03-01',
]);

/**
 * One entry per official plan. `fees` holds the exact printed figures per
 * level: tuition, the amount due upon enrollment, and each installment.
 * (Total = tuition + ₱7,300.00 Misc.; balance = total − upon enrollment.)
 */
export const PLAN_DEFINITIONS = Object.freeze({
  [PaymentPlans.CASH]: {
    label: 'Cash',
    installmentLabel: '',
    scheduleNote: 'Full payment is due upon enrollment.',
    dueDates: [],
    fees: {
      [FeeLevels.PRESCHOOL]: { tuition: 14412, upon: 21712, installment: 0 },
      [FeeLevels.GRADE_SCHOOL]: { tuition: 15635, upon: 22935, installment: 0 },
    },
  },
  [PaymentPlans.SEMI_ANNUAL]: {
    label: 'Semi-Annual',
    installmentLabel: '2nd Payment',
    scheduleNote: '2nd payment due on the 1st day of December.',
    dueDates: ['2026-12-01'],
    fees: {
      [FeeLevels.PRESCHOOL]: { tuition: 14604, upon: 10952, installment: 10952 },
      [FeeLevels.GRADE_SCHOOL]: { tuition: 15785, upon: 11542.5, installment: 11542.5 },
    },
  },
  [PaymentPlans.QUARTERLY]: {
    label: 'Quarterly',
    installmentLabel: 'Quarterly Payment',
    scheduleNote: 'Quarterly payments due on the 1st day of Sept., Dec. & March.',
    dueDates: ['2026-09-01', '2026-12-01', '2027-03-01'],
    fees: {
      [FeeLevels.PRESCHOOL]: { tuition: 14687, upon: 5496.75, installment: 5496.75 },
      [FeeLevels.GRADE_SCHOOL]: { tuition: 15935, upon: 5808.75, installment: 5808.75 },
    },
  },
  [PaymentPlans.MONTHLY]: {
    label: 'Monthly',
    installmentLabel: 'Monthly Payment',
    scheduleNote: 'Monthly payment due on the 1st day of each month starting July.',
    dueDates: MONTHLY_DUE_DATES,
    fees: {
      [FeeLevels.PRESCHOOL]: { tuition: 14826, upon: 5531.5, installment: 1843.83 },
      [FeeLevels.GRADE_SCHOOL]: { tuition: 16087, upon: 5846.75, installment: 1948.92 },
    },
  },
  [PaymentPlans.EASY_PAYMENT]: {
    label: 'Easy-Payment',
    installmentLabel: 'Monthly Payment',
    scheduleNote: 'Monthly payment due on the 1st day of each month starting July.',
    dueDates: MONTHLY_DUE_DATES,
    fees: {
      [FeeLevels.PRESCHOOL]: { tuition: 14826, upon: 2212.6, installment: 2212.6 },
      [FeeLevels.GRADE_SCHOOL]: { tuition: 16087, upon: 2338.7, installment: 2338.7 },
    },
  },
});

/** Plan values in display order (Cash first = the default). */
export const ALL_PLANS = Object.freeze(Object.values(PaymentPlans));

/** Values saved as `payment_status` (read later by dashboard.html). */
export const PaymentStatus = Object.freeze({
  FULLY_PAID: 'fully_paid',
  DOWNPAYMENT_PAID: 'downpayment_paid',
  PENDING_CASHIER: 'pending_cashier',
});

/* ---------- Fee rules (pure functions, no DOM) ---------- */

/** Money math in whole centavos so ₱5,496.75 × 3 never drifts. */
const round2 = (amount) => Math.round((Number(amount) + Number.EPSILON) * 100) / 100;

/** @returns {boolean} true when `plan` is one of the 5 official plans */
export function isKnownPlan(plan) {
  return Object.hasOwn(PLAN_DEFINITIONS, plan);
}

/**
 * The full fee breakdown for one level + plan, e.g.
 *   assessFees('preschool', 'monthly') →
 *   tuition 14,826.00 + misc 7,300.00 = total 22,126.00,
 *   upon enrollment 5,531.50, remaining balance 16,594.50, 9 × ₱1,843.83.
 */
export function assessFees(level, plan) {
  const definition = PLAN_DEFINITIONS[plan];
  const fee = definition?.fees[level];
  if (!fee) throw new RangeError(`No fee is defined for level "${level}" on plan "${plan}".`);

  const totalFee = round2(fee.tuition + TUITION.miscFees);
  return Object.freeze({
    level,
    levelLabel: FEE_LEVEL_LABELS[level],
    plan,
    planLabel: definition.label,
    tuitionFee: fee.tuition,
    miscFees: TUITION.miscFees,
    totalFee,
    uponEnrollment: fee.upon,
    remainingBalance: round2(totalFee - fee.upon),
    installmentAmount: fee.installment,
    installmentLabel: definition.installmentLabel,
    installmentCount: definition.dueDates.length,
    dueDates: definition.dueDates,
    scheduleNote: definition.scheduleNote,
  });
}

/**
 * The installments that follow the "upon enrollment" payment.
 * Every term pays the printed installment; the LAST one absorbs any centavo
 * left over from rounding so the schedule always adds up to the balance.
 * @returns {{ term: string, due: string, amount: number }[]}
 */
export function paymentSchedule(assessment) {
  const { installmentAmount, installmentCount, installmentLabel, dueDates, remainingBalance } = assessment;
  return dueDates.map((due, index) => ({
    term: installmentCount === 1 ? installmentLabel : `${installmentLabel} ${index + 1}`,
    due,
    amount: index === installmentCount - 1
      ? round2(remainingBalance - installmentAmount * (installmentCount - 1))
      : installmentAmount,
  }));
}

/**
 * Apply what the family has paid so far (online + cashier ORs) to the plan:
 * first the "upon enrollment" amount, then each installment in order.
 * @returns {{ enrollmentDue: number, rows: object[], nextDue: object|null }}
 */
export function trackSchedule(assessment, amountPaid) {
  let credit = round2(Math.max(0, Number(amountPaid) || 0));

  const enrollmentPaid = Math.min(credit, assessment.uponEnrollment);
  const enrollmentDue = round2(assessment.uponEnrollment - enrollmentPaid);
  credit = round2(credit - enrollmentPaid);

  const rows = paymentSchedule(assessment).map((row) => {
    const applied = Math.min(credit, row.amount);
    credit = round2(credit - applied);
    const remaining = round2(row.amount - applied);
    return { ...row, remaining, paid: remaining <= 0 };
  });

  const nextRow = rows.find((row) => !row.paid);
  let nextDue = null;
  if (enrollmentDue > 0) nextDue = { term: 'Upon Enrollment', due: null, amount: enrollmentDue };
  else if (nextRow) nextDue = { term: nextRow.term, due: nextRow.due, amount: nextRow.remaining };

  return { enrollmentDue, rows, nextDue };
}

/* ---------- Small helpers (pure functions, no DOM) ---------- */

/**
 * 21712 → "₱21,712.00"   |   formatPeso(21712, { space: true }) → "₱ 21,712.00"
 */
export function formatPeso(amount, { space = false } = {}) {
  return `₱${space ? ' ' : ''}${formatAmount(amount)}`;
}

/** 21712 → "21,712.00" (no currency symbol) */
export function formatAmount(amount) {
  return Number(amount).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

/**
 * The draft reference "CDS-2026-TEMP-4F2A" becomes the official application
 * reference "CDS-2026-APP-4F2A" once the application is submitted.
 */
export function toApplicationReference(draftReference = '') {
  return draftReference.replace('-TEMP-', '-APP-');
}

/** Cryptographically random digits, e.g. randomDigits(5) → "99214". */
function randomDigits(length) {
  const values = crypto.getRandomValues(new Uint32Array(length));
  return Array.from(values, (value) => value % 10).join('');
}

/* ===========================================================================
 * STRATEGY (interface) — PaymentStrategy
 * ======================================================================== */

export class PaymentStrategy {
  constructor() {
    // JavaScript has no `abstract` keyword, so we block direct use manually.
    if (new.target === PaymentStrategy) {
      throw new TypeError('PaymentStrategy is abstract. Use OnlinePaymentStrategy or OnsiteCashierStrategy.');
    }
  }

  /* ----- Members every concrete strategy MUST provide ----- */

  /** @returns {string} one of PaymentMethods */
  get method() { throw new Error(`${this.constructor.name} must implement "method".`); }

  /** @returns {string[]} plans this channel accepts (first = default) */
  get allowedPlans() { throw new Error(`${this.constructor.name} must implement "allowedPlans".`); }

  /** @returns {number} amount the parent pays NOW for the given fee assessment */
  computeAmountDue(assessment) { throw new Error(`${this.constructor.name} must implement computeAmountDue(${assessment}).`); }

  /** @returns {string} the reference number printed on the receipt / slip */
  generateReferenceNumber(enrollee) { throw new Error(`${this.constructor.name} must implement generateReferenceNumber(${enrollee}).`); }

  /** @returns {object} text for the "Tuition & Assessment Summary" box */
  describeSummary(totals) { throw new Error(`${this.constructor.name} must implement describeSummary(${totals}).`); }

  /** @returns {string} caption of the modal's confirm button */
  getConfirmLabel(totals) { throw new Error(`${this.constructor.name} must implement getConfirmLabel(${totals}).`); }

  /** @returns {object} the finished receipt after the backend answered */
  finalize(order, gatewayResult) { throw new Error(`${this.constructor.name} must implement finalize(${order}, ${gatewayResult}).`); }

  /** Opens the confirmation screen that belongs to this channel. */
  showConfirmation(view, receipt) { throw new Error(`${this.constructor.name} must implement showConfirmation(${view}, ${receipt}).`); }

  /* ----- Shared logic (inherited, but can be overridden) ----- */

  /** Falls back to the default plan (Cash) if this channel doesn't offer the one asked for. */
  resolvePlan(plan) {
    return this.allowedPlans.includes(plan) ? plan : this.allowedPlans[0];
  }

  /**
   * Full breakdown used by the summary box, the receipt and the order slip.
   * Example (online, Pre-School, Monthly): tuition 14,826 + misc 7,300 =
   * 22,126 total; 5,531.50 due now; 16,594.50 left.
   */
  computeTotals(requestedPlan, level) {
    const plan = this.resolvePlan(requestedPlan);
    const assessment = assessFees(level, plan);
    const amountDue = this.computeAmountDue(assessment);
    const remainingBalance = round2(assessment.totalFee - amountDue);

    return Object.freeze({ ...assessment, amountDue, remainingBalance });
  }

  /**
   * Builds the order BEFORE it is sent to api/payment.php — the reference
   * number must already exist so it can travel in the form.
   */
  prepareOrder(enrollee, requestedPlan) {
    const totals = this.computeTotals(requestedPlan, enrollee.feeLevel);
    return Object.freeze({
      ...totals,
      paymentMethod: this.method,
      referenceNumber: this.generateReferenceNumber(enrollee),
      applicationReference: enrollee.applicationReference,
      enrollee,
      issuedAt: new Date().toISOString(),
    });
  }
}

/* ===========================================================================
 * CONCRETE STRATEGY A — Online Payment (GCash / Maya)
 * ======================================================================== */

/** Online sub-channels the parent can pick in "Complete Enrollment Payment". */
export const OnlineProviders = Object.freeze({
  GCASH: 'gcash',
  MAYA: 'maya',
  CARD: 'card',
});

export const ONLINE_PROVIDER_LABELS = Object.freeze({
  [OnlineProviders.GCASH]: 'GCash',
  [OnlineProviders.MAYA]: 'Maya',
  [OnlineProviders.CARD]: 'Card / Visa',
});

export class OnlinePaymentStrategy extends PaymentStrategy {
  get method() { return PaymentMethods.ONLINE; }

  /** Parent may choose any of the 5 official plans. */
  get allowedPlans() { return ALL_PLANS; }

  /** Online pays the "Upon Enrollment" amount of the chosen plan right now. */
  computeAmountDue({ uponEnrollment }) {
    return uponEnrollment;
  }

  /** Gateway transaction number, e.g. "TXN-2026-99214". */
  generateReferenceNumber() {
    return `TXN-${new Date().getFullYear()}-${randomDigits(5)}`;
  }

  describeSummary({ plan, remainingBalance, scheduleNote }) {
    const isCash = plan === PaymentPlans.CASH;
    return {
      dueLabel: isCash ? 'Full Payment Due' : 'Due Upon Enrollment',
      dueNote: isCash ? 'Paid in full — no remaining balance' : 'Locks your slot immediately',
      dueTone: isCash ? 'success' : 'warning',
      isSettled: remainingBalance === 0,
      balanceNote: scheduleNote,
    };
  }

  getConfirmLabel({ amountDue }) {
    return `Proceed with Selected Payment (${formatPeso(amountDue)})`;
  }

  finalize(order, gatewayResult = {}) {
    const isFull = order.remainingBalance === 0;
    const year = new Date(order.issuedAt).getFullYear();
    const digits = order.referenceNumber.split('-').pop();
    const provider = gatewayResult.provider ?? null;

    return Object.freeze({
      ...order,
      transactionId: gatewayResult.transaction_id ?? order.referenceNumber,
      paymentStatus: isFull ? PaymentStatus.FULLY_PAID : PaymentStatus.DOWNPAYMENT_PAID,
      amountPaid: order.amountDue,
      paymentProvider: provider,
      providerReference: gatewayResult.provider_reference ?? null,
      channelLabel: ONLINE_PROVIDER_LABELS[provider] ?? 'GCash / Maya e-Wallet',
      // The cashier still has to clear the online payment against the ledger.
      balanceStatus: '(Pending Finance Clearance)',
      // BACKEND HOOK: the real server issues the portal account. The mock
      // reuses the transaction digits so the demo matches the Figma frame.
      portalCredentials: Object.freeze({
        username: gatewayResult.portal_username ?? order.enrollee.guardianEmail,
        temporaryPassword: gatewayResult.temporary_password ?? `CDS-${year}-${digits}`,
      }),
    });
  }

  /** Online → "Enrollment Payment Successful!" modal with credentials. */
  showConfirmation(view, receipt) {
    view.showOnlineSuccess(receipt);
  }
}

/* ===========================================================================
 * CONCRETE STRATEGY B — Pay On-Site at the Finance Office cashier
 * ======================================================================== */

export class OnsiteCashierStrategy extends PaymentStrategy {
  get method() { return PaymentMethods.ONSITE; }

  /** The cashier accepts the same 5 plans as the online channel. */
  get allowedPlans() { return ALL_PLANS; }

  /** The slip asks for the plan's "Upon Enrollment" amount (the minimum due). */
  computeAmountDue({ uponEnrollment }) {
    return uponEnrollment;
  }

  /**
   * The order slip is keyed by the APPLICATION reference
   * (e.g. "CDS-2026-APP-8942") so the cashier can scan it and pull the
   * applicant's ledger directly.
   */
  generateReferenceNumber(enrollee) {
    return enrollee.applicationReference;
  }

  describeSummary({ remainingBalance, scheduleNote }) {
    return {
      dueLabel: 'Minimum Amount Due',
      dueNote: 'Due upon enrollment at Cashier Desk',
      dueTone: 'warning',
      isSettled: false,
      balanceNote: remainingBalance > 0 ? scheduleNote : 'No balance once the cashier posts payment',
    };
  }

  getConfirmLabel({ amountDue }) {
    return `Proceed with Selected Payment (${formatPeso(amountDue)})`;
  }

  finalize(order) {
    const deadline = new Date(order.issuedAt);
    deadline.setDate(deadline.getDate() + TUITION.onsiteHoldDays);

    return Object.freeze({
      ...order,
      transactionId: null,                       // nothing paid yet
      paymentStatus: PaymentStatus.PENDING_CASHIER,
      amountPaid: 0,
      channelLabel: "Cash or Manager's Cheque (Finance Office)",
      paymentDeadline: deadline.toISOString(),
      portalCredentials: null,                   // issued after the cashier posts payment
    });
  }

  /** On-site → "Application Submitted – Pending Cashier Payment" slip. */
  showConfirmation(view, receipt) {
    view.showCashierSlip(receipt);
  }
}

/* ===========================================================================
 * CONTEXT — PaymentProcessor
 * ======================================================================== */

export class PaymentProcessor {
  /** The strategy currently in use (private — only setStrategy can change it). */
  #strategy;

  constructor(strategy) {
    this.setStrategy(strategy);
  }

  /** Swap the algorithm at runtime (e.g. when the parent clicks a card). */
  setStrategy(strategy) {
    if (!(strategy instanceof PaymentStrategy)) {
      throw new TypeError('PaymentProcessor needs a PaymentStrategy.');
    }
    this.#strategy = strategy;
    return this;
  }

  get method() {
    return this.#strategy.method;
  }

  /** Everything the modal needs to redraw itself for the chosen plan. */
  quote(plan, level) {
    const totals = this.#strategy.computeTotals(plan, level);
    return Object.freeze({
      totals,
      summary: this.#strategy.describeSummary(totals),
      confirmLabel: this.#strategy.getConfirmLabel(totals),
    });
  }

  prepareOrder(enrollee, plan) {
    return this.#strategy.prepareOrder(enrollee, plan);
  }

  finalize(order, gatewayResult) {
    return this.#strategy.finalize(order, gatewayResult);
  }

  showConfirmation(view, receipt) {
    this.#strategy.showConfirmation(view, receipt);
  }
}

/**
 * Strategy registry — maps the `payment_method` radio value to its strategy.
 * Adding a new channel = add one line here (Open/Closed Principle).
 */
export const PAYMENT_STRATEGIES = Object.freeze({
  [PaymentMethods.ONLINE]: new OnlinePaymentStrategy(),
  [PaymentMethods.ONSITE]: new OnsiteCashierStrategy(),
});
