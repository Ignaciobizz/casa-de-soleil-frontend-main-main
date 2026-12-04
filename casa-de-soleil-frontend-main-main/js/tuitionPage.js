/**
 * tuitionPage.js — Tuition Balance & Payment History (tuition.html)
 * ---------------------------------------------------------------------------
 * Synced with `cds_payment_record` (DraftSessionManager — SINGLETON) PLUS the
 * Official Receipts the Registrar records in admin-tuition.html
 * (BillingStore). Both are merged by ParentDataSource in parentData.js.
 *
 * SOLID — SRP:
 *   LedgerBuilder → PURE logic: record + receipts → history rows and the
 *                   remaining-balance schedule (no DOM)
 *   LedgerView    → draws the summary, history and schedule
 *   SlipPrinter   → fills the print-only Order Slip and prints ONLY it
 * ---------------------------------------------------------------------------
 */

import { BillingStore, el, formatDate } from './applicationStatus.js';
import { PaymentPlans, PaymentStatus, TUITION, formatPeso } from './paymentStrategy.js';
import { getParentContext } from './parentData.js';

/* ===========================================================================
 * LedgerBuilder — SRP: business rules only
 * ======================================================================== */
class LedgerBuilder {
  /**
   * @param {object} original - payment record exactly as saved by enroll.html
   * @param {object[]} receipts - cashier ORs from BillingStore
   * @returns {{ date: string, description: string, channel: string, reference: string, amount: number, status: string }[]}
   */
  static history(original, receipts) {
    const isCash = original.payment_plan === PaymentPlans.CASH;
    const paidOnline = Number(original.amount_paid) || 0;
    const rows = [];

    if (paidOnline > 0) {
      // Paid inside enroll.html (GCash / Maya).
      rows.push({
        date: original.issued_at,
        description: isCash ? 'Full payment upon enrollment (Cash plan)' : 'Payment upon enrollment',
        channel: original.channel_label ?? 'Online',
        reference: original.reference_number ?? '—',
        amount: paidOnline,
        status: 'Posted',
      });
    } else if (!receipts.length) {
      // On-site order still waiting at the cashier.
      rows.push({
        date: original.issued_at,
        description: 'Cashier order slip issued',
        channel: 'Finance Office',
        reference: original.reference_number ?? '—',
        amount: Number(original.amount_due) || 0,
        status: 'Awaiting cashier',
      });
    }

    receipts.forEach((r) => rows.push({
      date: r.payment_date,
      description: 'Cashier payment (Official Receipt)',
      channel: 'Finance Office',
      reference: r.or_number,
      amount: r.amount,
      status: 'Posted',
    }));
    return rows;
  }

  /**
   * The installments of the family's OFFICIAL plan (Semi-Annual, Quarterly,
   * Monthly or Easy-Payment) with payments already received applied in order.
   * @returns {{ term: string, due: string, amount: number, remaining: number, paid: boolean }[]}
   */
  static installments(payment) {
    return payment.progress?.rows ?? [];
  }
}

/* ===========================================================================
 * LedgerView — SRP: drawing only
 * ======================================================================== */
class LedgerView {
  constructor(root) {
    this.root = root;
  }

  render(model) {
    const { record, payment } = model;
    const fees = payment.assessment;

    this.#set('net_tuition', formatPeso(payment.netTuition));
    this.#set('discount_note', fees
      ? `Tuition ${formatPeso(fees.tuitionFee)} + Misc. ${formatPeso(fees.miscFees)}`
      : `Standard assessment (${TUITION.schoolYear})`);
    this.#set('amount_paid', formatPeso(payment.amountPaid));
    this.#set('paid_note', `${model.cashierPayments.length} cashier receipt(s) + online payment`);
    this.#set('balance', formatPeso(payment.balanceAmount));
    this.#set('balance_note', payment.balanceAmount <= 0 ? 'Fully settled — thank you!' : 'Payable per your installment schedule');

    // Official fee breakdown (Tuition + ₱7,300.00 Misc./Other Fees = Total Fee).
    this.#set('tuition_fee', fees ? formatPeso(fees.tuitionFee) : '—');
    this.#set('misc_fees', fees ? formatPeso(fees.miscFees) : '—');
    this.#set('total_fee', formatPeso(payment.netTuition));
    this.#set('upon_enrollment', fees ? formatPeso(fees.uponEnrollment) : '—');
    this.#set('reminder', payment.reminder);
    this.#set('plan', payment.plan);
    this.#set('method', payment.method);
    this.#set('status', payment.status);
    this.#set('reference', payment.referenceNumber);

    const note = this.root.querySelector('[data-ledger="note"]');
    note.textContent = payment.note;
    note.hidden = !payment.note || record.payment_status !== PaymentStatus.PENDING_CASHIER;

    const pill = this.root.getElementById('ledger_pill');
    pill.textContent = payment.pill.label;
    pill.className = `metric-pill${payment.pill.tone ? ` metric-pill--${payment.pill.tone}` : ''}`;

    this.#renderHistory(LedgerBuilder.history(model.originalRecord, model.cashierPayments));
    this.#renderInstallments(LedgerBuilder.installments(payment));
  }

  #renderHistory(rows) {
    const trs = rows.map((row) => {
      const tr = document.createElement('tr');
      const tone = row.status === 'Posted' ? 'attached' : 'review';
      const statusCell = document.createElement('td');
      statusCell.append(el('span', `status-badge status-badge--${tone}`, row.status));
      tr.append(
        el('td', '', formatDate(row.date)),
        el('td', 'data-table__strong', row.description),
        el('td', '', row.channel),
        el('td', '', row.reference),
        el('td', 'num', formatPeso(row.amount)),
        statusCell,
      );
      return tr;
    });
    this.root.querySelector('[data-render="history"]').replaceChildren(...trs);
  }

  #renderInstallments(terms) {
    this.root.querySelector('[data-view="installments"]').hidden = terms.length === 0;
    const trs = terms.map((t) => {
      const tr = document.createElement('tr');
      const statusCell = document.createElement('td');
      statusCell.append(el('span', `status-badge status-badge--${t.paid ? 'attached' : 'review'}`, t.paid ? 'Paid' : 'Upcoming'));
      tr.append(
        el('td', 'data-table__strong', t.term),
        el('td', '', formatDate(t.due)),
        el('td', 'num', formatPeso(t.paid ? t.amount : t.remaining)),
        statusCell,
      );
      return tr;
    });
    this.root.querySelector('[data-render="installments"]').replaceChildren(...trs);
  }

  #set(key, value) {
    this.root.querySelector(`[data-ledger="${key}"]`).textContent = value;
  }
}

/* ===========================================================================
 * SlipPrinter — SRP: the printable Order Slip
 * ======================================================================== */
class SlipPrinter {
  constructor(slipEl) {
    this.slip = slipEl;
  }

  fill(model) {
    const { payment } = model;
    const fees = payment.assessment;
    const values = {
      reference: payment.referenceNumber,
      printed: formatDate(new Date().toISOString()),
      student_name: model.studentName,
      cohort: `(${model.cohort})`,
      application_reference: model.applicationReference,
      guardian_name: model.guardianName,
      plan: `${payment.plan} • ${payment.method}`,
      level: fees?.levelLabel ?? '—',
      tuition_fee: fees ? formatPeso(fees.tuitionFee) : '—',
      misc_fees: fees ? formatPeso(fees.miscFees) : '—',
      total_fee: formatPeso(payment.netTuition),
      upon_enrollment: fees ? formatPeso(fees.uponEnrollment) : '—',
      amount_paid: formatPeso(payment.amountPaid),
      balance: formatPeso(payment.balanceAmount),
      reminder: payment.reminder || '—',
    };
    Object.entries(values).forEach(([key, value]) => {
      this.slip.querySelector(`[data-slip="${key}"]`).textContent = value;
    });

    const rows = LedgerBuilder.history(model.originalRecord, model.cashierPayments).map((row) => {
      const tr = document.createElement('tr');
      tr.append(el('td', '', formatDate(row.date)), el('td', '', row.description), el('td', '', row.reference), el('td', 'num', formatPeso(row.amount)));
      return tr;
    });
    this.slip.querySelector('[data-render="slip_history"]').replaceChildren(...rows);
  }

  /** Print ONLY the slip: the body class switches on the print rules in style.css. */
  print() {
    document.body.classList.add('is-printing-slip');
    window.addEventListener('afterprint', () => document.body.classList.remove('is-printing-slip'), { once: true });
    window.print();
  }
}

/* ---------- Bootstrap ---------- */
const { model: baseModel, draftManager } = getParentContext();
// originalRecord = what enroll.html saved (SINGLETON); model.record already
// includes the Registrar's cashier receipts (see ParentDataSource).
const model = { ...baseModel, originalRecord: draftManager.getPaymentRecord() };
const hasLedger = Boolean(model.record && model.payment);

document.querySelector('[data-view="empty"]').hidden = hasLedger;
document.querySelector('[data-view="ledger"]').hidden = !hasLedger;

if (hasLedger) {
  new LedgerView(document).render(model);

  const printer = new SlipPrinter(document.getElementById('tuition_slip'));
  printer.fill(model);
  const printButton = document.getElementById('print_slip');
  printButton.hidden = false;
  printButton.addEventListener('click', () => printer.print());
}

// Live sync: the Registrar records a cashier payment in another tab → refresh.
new BillingStore().onExternalChange(() => window.location.reload());
