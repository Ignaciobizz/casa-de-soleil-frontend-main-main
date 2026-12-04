/**
 * feeTable.js — Official fee tables on programs.html
 * ---------------------------------------------------------------------------
 * SOLID — SRP: this file only DRAWS the S.Y. 2026–2027 Marilao Campus fee
 *   schedule. The numbers come from paymentStrategy.js (single source of
 *   truth), so the public page can never disagree with the order slip.
 *
 * Expects: <table data-fee-table="preschool|grade_school"><tbody></tbody></table>
 * Security: every value is written with textContent (never innerHTML).
 * ---------------------------------------------------------------------------
 */

import { ALL_PLANS, assessFees, formatPeso } from './paymentStrategy.js';

/** Builds <td class="…">text</td>. */
function cell(text, className = '') {
  const td = document.createElement('td');
  if (className) td.className = className;
  td.textContent = text;
  return td;
}

/** "Balance + installments" text, e.g. "₱16,594.50 • 9 × ₱1,843.83". */
function describeBalance({ remainingBalance, installmentCount, installmentAmount }) {
  if (remainingBalance <= 0) return '₱0.00 (paid in full)';
  return `${formatPeso(remainingBalance)} • ${installmentCount} × ${formatPeso(installmentAmount)}`;
}

document.querySelectorAll('[data-fee-table]').forEach((table) => {
  const level = table.dataset.feeTable;

  const rows = ALL_PLANS.map((plan) => {
    const fees = assessFees(level, plan);
    const tr = document.createElement('tr');

    const name = cell(fees.planLabel, 'data-table__strong');
    tr.append(
      name,
      cell(formatPeso(fees.tuitionFee), 'num'),
      cell(formatPeso(fees.miscFees), 'num'),
      cell(formatPeso(fees.totalFee), 'num data-table__strong'),
      cell(formatPeso(fees.uponEnrollment), 'num'),
      cell(describeBalance(fees)),
      cell(fees.scheduleNote),
    );
    return tr;
  });

  table.querySelector('tbody').replaceChildren(...rows);
});
