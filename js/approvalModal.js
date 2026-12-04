/**
 * approvalModal.js — "Document Approved & Verified" confirmation modal
 * ---------------------------------------------------------------------------
 * Shared by admin-deped.html (after approving a document) and admin.html
 * (after "Approve & Verify" in the Audit Desk).
 *
 * SOLID — SRP:  ApprovalModal ONLY builds, shows and hides this one dialog.
 *               It never saves anything — the caller records the approval
 *               first, then asks the modal to confirm it.
 * SOLID — DIP:  the destination of "Proceed to Approved Record" is passed in,
 *               not hard-coded.
 * DESIGN PATTERN — SINGLETON-style: one modal element per page, built lazily
 *               the first time it is needed and re-used afterwards.
 *
 * Security: every value is written with textContent (never innerHTML).
 * ---------------------------------------------------------------------------
 */

import { el } from './applicationStatus.js';

const RECORDS_PAGE = 'admin-records.html';

/** "December 2, 2026 • 10:42:07 AM" — captured at the moment of approval. */
export function formatVerificationStamp(value = new Date()) {
  const date = value instanceof Date ? value : new Date(value);
  const day = date.toLocaleDateString('en-PH', { month: 'long', day: 'numeric', year: 'numeric' });
  const time = date.toLocaleTimeString('en-PH', { hour: 'numeric', minute: '2-digit', second: '2-digit' });
  return `${day} • ${time}`;
}

export class ApprovalModal {
  #root = null;
  #fields = {};
  #trigger = null;

  /** @param {{ recordsHref?: string }} [options] */
  constructor({ recordsHref = RECORDS_PAGE } = {}) {
    this.recordsHref = recordsHref;
  }

  /**
   * @param {object} details
   * @param {string} details.name        applicant full name
   * @param {string} details.reference   e.g. CDS-2026-8942-REG
   * @param {string} details.cohortLrn   e.g. "Nursery (Morning Cohort) • LRN 109283746512"
   * @param {string|Date} [details.verifiedAt] defaults to now (live timestamp)
   * @param {HTMLElement} [details.trigger] element to return focus to on close
   */
  show({ name, reference, cohortLrn, verifiedAt = new Date(), trigger = null }) {
    this.#build();
    this.#trigger = trigger;

    this.#fields.name.textContent = name;
    this.#fields.reference.textContent = reference;
    this.#fields.cohort.textContent = cohortLrn;
    this.#fields.stamp.textContent = `Verified on ${formatVerificationStamp(verifiedAt)}`;

    this.#root.hidden = false;
    document.body.classList.add('has-modal');
    this.#fields.title.focus();
  }

  close() {
    if (!this.#root || this.#root.hidden) return;
    this.#root.hidden = true;
    document.body.classList.remove('has-modal');
    this.#trigger?.focus?.();
  }

  /* ---------------- private ---------------- */

  #build() {
    if (this.#root) return;

    const icon = el('div', 'approved-dialog__icon', '✓');
    icon.setAttribute('aria-hidden', 'true');

    const title = el('h2', 'approved-dialog__title', 'Document Approved & Verified');
    title.id = 'approved_title';
    title.tabIndex = -1;

    const subtitle = el('p', 'approved-dialog__sub',
      'All required compliance checks for this credential have been authenticated and logged into the DepEd Permanent Activity Audit Register.');

    const summary = el('dl', 'approved-dialog__summary');
    const row = (label, valueNode) => {
      const wrap = el('div', 'approved-dialog__row');
      wrap.append(el('dt', '', label), valueNode);
      summary.append(wrap);
    };

    const name = el('dd', 'approved-dialog__strong');
    const reference = el('dd', 'approved-dialog__mono');
    const cohort = el('dd');
    const status = el('dd');
    status.append(el('span', 'approved-dialog__pill', '✓ Approved / DepEd Verified'));
    row('Applicant', name);
    row('Reference Code', reference);
    row('Cohort & LRN', cohort);
    row('Verification Status', status);

    const proceed = el('a', 'btn btn--maroon btn--block btn--lg', 'Proceed to Approved Record →');
    proceed.href = this.recordsHref;

    const stay = el('button', 'btn btn--outline btn--block', 'Stay in Audit Desk');
    stay.type = 'button';
    stay.addEventListener('click', () => this.close());

    const actions = el('div', 'approved-dialog__actions');
    actions.append(proceed, stay);

    const stamp = el('p', 'approved-dialog__foot');
    const sync = el('p', 'approved-dialog__foot',
      'DepEd LIS Sync: Synced & Locked • OFFICIAL CASA DE SOLEIL REGISTRAR SIGNATURE ENCRYPTED');
    const foot = el('div', 'approved-dialog__footer');
    foot.append(stamp, sync);

    const dialog = el('div', 'modal__dialog approved-dialog');
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-modal', 'true');
    dialog.setAttribute('aria-labelledby', 'approved_title');
    dialog.append(icon, title, subtitle, summary, actions, foot);

    const root = el('div', 'modal');
    root.id = 'approved_modal';
    root.hidden = true;
    root.append(dialog);

    root.addEventListener('click', (event) => { if (event.target === root) this.close(); });
    document.addEventListener('keydown', (event) => { if (event.key === 'Escape') this.close(); });

    document.body.append(root);
    this.#root = root;
    this.#fields = { title, name, reference, cohort, stamp };
  }
}
