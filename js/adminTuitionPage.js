/**
 * adminTuitionPage.js — Downpayment & Billing Clearance (admin-tuition.html)
 * ---------------------------------------------------------------------------
 * SOLID — SRP:
 *   AmountRangeStrategy     → NEW validation strategy (amount within 1…balance)
 *   BillingStatsObserver    → OBSERVER: four stat cards
 *   BillingTableObserver    → OBSERVER: ledger table + "Record Payment" buttons
 *   PaymentOptionsObserver  → OBSERVER: learner dropdown (unsettled only)
 *   CashierPaymentController→ validates and posts an Official Receipt
 *
 * DESIGN PATTERNS
 *   - STRATEGY + OPEN/CLOSED: AmountRangeStrategy is a brand-new rule added by
 *     EXTENDING ValidationStrategy — validators.js was not edited. Its maximum
 *     is swapped at runtime when a different learner is selected
 *     (FieldValidator.setStrategies), the key benefit of Strategy.
 *   - OBSERVER: posting a payment → registry.recordPayment() → every widget
 *     here updates, AND the parent's tuition.html / dashboard.html update
 *     through the shared BillingStore.
 * ---------------------------------------------------------------------------
 */

import {
  FieldValidator,
  RequiredStrategy,
  PatternStrategy,
  PastDateStrategy,
  ValidationStrategy,
} from './validators.js';
import { el, formatDate, showToast } from './applicationStatus.js';
import { FeeLevels, PaymentPlans, assessFees } from './paymentStrategy.js';
import {
  TuitionStatus,
  TUITION_LABELS,
  getAdminContext,
  FilterController,
  formatPeso,
} from './applicantData.js';
import { FormFeedback } from './formFeedback.js';

/** Tuition clearance → existing badge colours (applicant-badge modifiers). */
const CLEARANCE_TONE = {
  [TuitionStatus.CLEARED]: 'verified',
  [TuitionStatus.PARTIAL]: 'pending',
  [TuitionStatus.UNPAID]: 'resubmit',
};

/* ===========================================================================
 * AmountRangeStrategy — STRATEGY (new concrete rule, OCP)
 * ======================================================================== */
class AmountRangeStrategy extends ValidationStrategy {
  constructor(max) {
    super(`Enter an amount from ₱1.00 up to the balance of ${formatPeso(max)}.`);
    this.max = max;
  }

  validate(value) {
    const amount = Number(value);
    return this.result(Number.isFinite(amount) && amount >= 1 && amount <= this.max + 0.001);
  }
}

/* ===========================================================================
 * Observers
 * ======================================================================== */
class BillingStatsObserver {
  constructor(root) {
    this.root = root;
  }

  update(event, { all }) {
    const sum = (fn) => all.reduce((total, a) => total + fn(a), 0);
    const assessed = sum((a) => a.netTuition);
    const collected = sum((a) => Math.min(a.amountPaid, a.netTuition));

    this.#set('assessed', formatPeso(assessed));
    this.#set('assessed_note', `${all.length} learner${all.length === 1 ? '' : 's'} assessed`);
    this.#set('collected', formatPeso(collected));
    this.#set('collected_note', `${assessed ? Math.round((collected / assessed) * 100) : 0}% of assessment`);
    this.#set('outstanding', formatPeso(sum((a) => a.balance)));
    this.#set('cleared', all.filter((a) => a.tuition === TuitionStatus.CLEARED).length);
  }

  #set(key, value) {
    this.root.querySelector(`[data-stat="${key}"]`).textContent = value;
  }
}

class BillingTableObserver {
  /**
   * @param {() => string} getBillingFilter - current value of the billing select
   * @param {(id: string) => void} onRecord - prefill the payment form
   */
  constructor(tbody, emptyEl, getBillingFilter, onRecord) {
    this.tbody = tbody;
    this.empty = emptyEl;
    this.getBillingFilter = getBillingFilter;

    tbody.addEventListener('click', (event) => {
      const button = event.target.closest('button[data-id]');
      if (button) onRecord(button.dataset.id);
    });
  }

  update(event, { visible }) {
    const filter = this.getBillingFilter();
    const rows = visible.filter((a) => filter === 'all' || a.tuition === filter);
    this.tbody.replaceChildren(...rows.map((a) => this.#row(a)));
    this.empty.hidden = rows.length > 0;
  }

  /** "Next: Quarterly Payment 2 — ₱4,993.50 due Dec 1, 2026" (or "Settled"). */
  static describeNextDue({ nextDue, balance }) {
    if (balance <= 0) return 'Settled';
    if (!nextDue) return '—';
    if (!nextDue.due) return `Due upon enrollment: ${formatPeso(nextDue.amount)}`;
    return `Next: ${nextDue.term} ${formatPeso(nextDue.amount)} • ${formatDate(nextDue.due)}`;
  }

  #row(a) {
    const tr = document.createElement('tr');

    const learner = el('td');
    learner.append(el('span', 'data-table__strong', a.name), el('span', 'data-table__sub', `${a.grade} • ${a.reference}`));

    const clearance = el('td');
    clearance.append(el('span', `applicant-badge applicant-badge--${CLEARANCE_TONE[a.tuition]}`, TUITION_LABELS[a.tuition]));

    const action = el('td');
    const button = el('button', 'btn-mini', a.tuition === TuitionStatus.CLEARED ? 'Settled' : 'Record Payment');
    button.type = 'button';
    button.dataset.id = a.id;
    button.disabled = a.tuition === TuitionStatus.CLEARED;
    action.append(button);

    // Plan name + installment due-date reminder (what the cashier should collect next).
    const plan = el('td');
    plan.append(el('span', 'data-table__strong', a.assessment?.planLabel ?? 'Installment'));
    plan.append(el('span', 'data-table__sub', BillingTableObserver.describeNextDue(a)));

    const fees = a.assessment;
    const receipts = a.receipts.length ? ` (${a.receipts.length} OR)` : '';
    tr.append(
      learner,
      plan,
      el('td', 'num', fees ? formatPeso(fees.tuitionFee) : '—'),
      el('td', 'num', fees ? formatPeso(fees.miscFees) : '—'),
      el('td', 'num', formatPeso(a.netTuition)),
      el('td', 'num', fees ? formatPeso(fees.uponEnrollment) : '—'),
      el('td', 'num', `${formatPeso(a.amountPaid)}${receipts}`),
      el('td', 'num data-table__strong', formatPeso(a.balance)),
      clearance,
      action,
    );
    return tr;
  }
}

class PaymentOptionsObserver {
  constructor(select) {
    this.select = select;
  }

  update(event, { all }) {
    const keep = this.select.value;
    const open = all.filter((a) => a.balance > 0);
    const placeholder = el('option', '', open.length ? 'Select a learner…' : 'All accounts are settled');
    placeholder.value = '';
    const options = open.map((a) => {
      const option = el('option', '', `${a.name} — balance ${formatPeso(a.balance)}`);
      option.value = a.id;
      return option;
    });
    this.select.replaceChildren(placeholder, ...options);
    if (open.some((a) => a.id === keep)) this.select.value = keep;
    this.select.dispatchEvent(new Event('change')); // refresh the amount limit
  }
}

/* ===========================================================================
 * CashierPaymentController — SRP: the "Record Cashier Payment" form
 * ======================================================================== */
class CashierPaymentController {
  static FIELDS = ['payment_applicant_id', 'amount_received', 'or_number', 'payment_date', 'payment_mode'];

  constructor(form, alertEl, registry) {
    this.form = form;
    this.registry = registry;
    this.feedback = new FormFeedback(form, alertEl);
    this.maxHint = form.querySelector('[data-render="max_hint"]');

    // STRATEGY PATTERN: one validator per field.
    this.rules = {
      payment_applicant_id: new FieldValidator([new RequiredStrategy('Choose the learner who paid.')]),
      amount_received: new FieldValidator([new RequiredStrategy('Enter the amount received.')]),
      or_number: new FieldValidator([
        new RequiredStrategy('Enter the Official Receipt number.'),
        new PatternStrategy(/^OR-\d{4}-\d{4}$/i, 'Use the format OR-2026-0001.'),
      ]),
      payment_date: new FieldValidator([new RequiredStrategy('Enter the payment date.'), new PastDateStrategy('Payment date cannot be in the future.')]),
      payment_mode: new FieldValidator([new RequiredStrategy('Choose the mode of payment.')]),
    };
  }

  init() {
    this.form.elements.payment_date.value = new Date().toISOString().slice(0, 10);
    this.feedback.clearOnEdit(...CashierPaymentController.FIELDS);

    // STRATEGY SWAP: the amount limit follows the selected learner's balance.
    this.form.elements.payment_applicant_id.addEventListener('change', () => this.#applyAmountLimit());
    this.form.addEventListener('submit', (event) => this.#submit(event));
    this.form.addEventListener('reset', () => setTimeout(() => {
      this.form.elements.payment_date.value = new Date().toISOString().slice(0, 10);
      CashierPaymentController.FIELDS.forEach((name) => this.feedback.clear(name));
      this.feedback.hideAlert();
      this.#applyAmountLimit();
    }));
  }

  /** Called from a table row's "Record Payment" button. */
  prefill(id) {
    this.form.elements.payment_applicant_id.value = id;
    this.#applyAmountLimit();
    const applicant = this.registry.findById(id);
    // Suggest what the plan asks for next (upon-enrollment amount, then the next installment).
    if (applicant) {
      const suggested = applicant.nextDue?.amount ?? applicant.balance;
      this.form.elements.amount_received.value = Math.min(applicant.balance, suggested).toFixed(2);
    }
    this.form.scrollIntoView({ behavior: 'smooth', block: 'center' });
    this.form.elements.or_number.focus({ preventScroll: true });
  }

  #applyAmountLimit() {
    const applicant = this.registry.findById(this.form.elements.payment_applicant_id.value);
    const strategies = [new RequiredStrategy('Enter the amount received.')];
    if (applicant) strategies.push(new AmountRangeStrategy(applicant.balance));
    this.rules.amount_received.setStrategies(strategies);
    this.maxHint.textContent = applicant ? `max ${formatPeso(applicant.balance)}` : '';
  }

  #submit(event) {
    event.preventDefault();
    this.feedback.hideAlert();

    const results = CashierPaymentController.FIELDS.map((name) => this.feedback.check(name, this.rules[name]));
    if (results.includes(false)) {
      this.feedback.focusFirstInvalid();
      return;
    }

    const orNumber = this.form.elements.or_number.value.trim().toUpperCase();
    const duplicate = this.registry.snapshot().all.some((a) => a.receipts.some((r) => r.or_number === orNumber));
    if (duplicate) {
      this.feedback.showAlert(`${orNumber} was already used. Each Official Receipt number must be unique.`);
      return;
    }

    const id = this.form.elements.payment_applicant_id.value;
    const name = this.registry.findById(id)?.name;
    const amount = Math.round(Number(this.form.elements.amount_received.value) * 100) / 100;

    // BACKEND HOOK: fetch('api/record-payment.php', { method: 'POST', body: new FormData(this.form) })
    this.registry.recordPayment(id, {
      amount,
      or_number: orNumber,
      payment_date: this.form.elements.payment_date.value,
      payment_mode: this.form.elements.payment_mode.value,
    });

    this.form.reset();
    this.feedback.showAlert(`${formatPeso(amount)} posted for ${name} (${orNumber}).`, 'success');
    showToast('Payment posted to the ledger');
  }
}

/* ---------- Bootstrap ---------- */
const { registry } = getAdminContext();
const filterForm = document.getElementById('billing_filter_form');

const paymentController = new CashierPaymentController(
  document.getElementById('cashier_payment_form'),
  document.getElementById('cashier_payment_alert'),
  registry,
);

registry.subscribe(new BillingStatsObserver(document.querySelector('[data-observer="billing_stats"]')));
registry.subscribe(new BillingTableObserver(
  document.querySelector('[data-observer="billing_table"]'),
  document.querySelector('[data-render="billing_empty"]'),
  () => filterForm.elements.billing_filter.value,
  (id) => paymentController.prefill(id),
));
registry.subscribe(new PaymentOptionsObserver(document.getElementById('payment_applicant_id')));

// Header chip: the official range per level, read from the fee schedule (never hard-coded).
const totalsFor = (level) => Object.values(PaymentPlans).map((plan) => assessFees(level, plan).totalFee);
const range = (level) => `${formatPeso(Math.min(...totalsFor(level)))} – ${formatPeso(Math.max(...totalsFor(level)))}`;
document.querySelector('[data-render="fee_chip"]').textContent =
  `Pre-School ${range(FeeLevels.PRESCHOOL)} • Grade School ${range(FeeLevels.GRADE_SCHOOL)}`;

paymentController.init();
// Shared filter handles search_query; the billing select just triggers a redraw.
new FilterController(filterForm, registry).init();
registry.load();
