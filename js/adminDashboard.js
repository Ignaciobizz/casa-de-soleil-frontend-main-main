/**
 * adminDashboard.js — Registrar / Admin Masterlist (admin.html)
 * ---------------------------------------------------------------------------
 * SOLID — SINGLE RESPONSIBILITY PRINCIPLE (SRP): each class has ONE job.
 *   1–2. ApplicantRepository + ApplicantRegistry (the OBSERVER Subject) live
 *        in applicantData.js, shared with the other admin pages.
 *   3. Observers (one per widget):
 *        StatsObserver       → the four stat modules
 *        MasterlistObserver  → the applicant rows + record count
 *   4. FilterController     → shared, imported from applicantData.js
 *   5. AuditModalController → Full Student Record modal + "Open Audit Desk →"
 *                             (also observes the registry). The 3-tab Audit
 *                             Desk itself is AuditDeskModal (documentPreview.js)
 *   6. DocumentViewer       → print-ready COR / Official Payment Slip
 *                             (shared: documentPreview.js)
 *
 * DESIGN PATTERNS USED HERE
 *   - OBSERVER: ApplicantRegistry → StatsObserver, MasterlistObserver,
 *     AuditModalController. Clicking "Approve" changes ONE object; every
 *     badge and counter on the page updates itself.
 *   - SINGLETON (reused): DraftSessionManager.getInstance() gives us the
 *     application that was just submitted in enroll.html.
 *
 * SOLID — OPEN/CLOSED (OCP): adding a new widget (e.g. a chart) = writing a
 *   new observer and calling registry.subscribe() — no existing class changes.
 *
 * Security: all applicant text is written with textContent (never innerHTML).
 * ---------------------------------------------------------------------------
 */

import { ApplicationStatus, formatDate } from './applicationStatus.js';
import { DocumentViewer, AuditDeskModal, orNumberFor } from './documentPreview.js';
import { formatPeso } from './paymentStrategy.js';
import {
  RegistryEvents,
  TuitionStatus,
  paintBadge,
  hasValidLrn,
  LRN_PATTERN,
  getAdminContext,
  FilterController,
} from './applicantData.js';

/* ===========================================================================
 * 3. Concrete Observers
 * ======================================================================== */

/** The four stat modules at the top of the page. */
class StatsObserver {
  constructor(root) {
    this.root = root;
  }

  update(event, { all }) {
    const count = (fn) => all.filter(fn).length;
    const total = all.length;
    const pending = count((a) => a.status === ApplicationStatus.PENDING);
    const resubmit = count((a) => a.status === ApplicationStatus.RESUBMIT);
    const verified = count((a) => a.status === ApplicationStatus.VERIFIED);
    const cleared = count((a) => a.tuition === TuitionStatus.CLEARED);
    const matchRate = total ? Math.round((verified / total) * 100) : 0;

    this.#set('total', total);
    this.#set('total_unit', total === 1 ? 'Record' : 'Records');
    this.#set('pending', pending);
    this.#set('pending_note', pending || resubmit
      ? `${resubmit} awaiting parent resubmission`
      : 'No pending backlog');
    this.#set('verified', verified);
    this.#set('verified_unit', `${matchRate}% DepEd Match`);
    this.#set('cleared', cleared);
  }

  #set(key, value) {
    this.root.querySelector(`[data-stat="${key}"]`).textContent = value;
  }
}

/** The applicant rows (cloned from <template>) + record count + empty state. */
class MasterlistObserver {
  /**
   * @param {HTMLElement} listEl
   * @param {HTMLTemplateElement} template
   * @param {{ count: HTMLElement, empty: HTMLElement }} extras
   * @param {(id: string, trigger: HTMLElement) => void} onOpen - opens the audit modal
   */
  constructor(listEl, template, { count, empty }, onOpen) {
    this.list = listEl;
    this.template = template;
    this.count = count;
    this.empty = empty;
    this.onOpen = onOpen;

    // Event delegation: one listener for every "View Full Record" button.
    this.list.addEventListener('click', (event) => {
      const button = event.target.closest('[data-row="open"]');
      if (button) this.onOpen(button.dataset.id, button);
    });
  }

  update(event, { all, visible, changedId }) {
    this.list.replaceChildren(...visible.map((a) => this.#renderRow(a)));
    this.empty.hidden = visible.length > 0;
    this.count.textContent = `Showing ${visible.length} of ${all.length} applicant${all.length === 1 ? '' : 's'}`;

    // Briefly highlight the row that just changed.
    if (event === RegistryEvents.STATUS_CHANGED && changedId) {
      const row = this.list.querySelector(`[data-id="${CSS.escape(changedId)}"]`)?.closest('.record-row');
      row?.classList.add('is-flash');
      setTimeout(() => row?.classList.remove('is-flash'), 1200);
    }
  }

  #renderRow(applicant) {
    const row = this.template.content.firstElementChild.cloneNode(true);
    const field = (key) => row.querySelector(`[data-row="${key}"]`);

    field('name').textContent = applicant.name;
    field('grade').textContent = applicant.grade;
    field('cohort').textContent = applicant.cohort;
    const lrnChip = field('lrn');
    const hasLrn = LRN_PATTERN.test((applicant.depedLrn || applicant.lrn || '').trim());
    lrnChip.textContent = hasLrn ? applicant.lrn : 'No LRN / Pending LIS Assignment';
    lrnChip.classList.toggle('lrn-chip--missing', !hasLrn);
    field('reference').textContent = applicant.reference;
    const badge = field('badge');
    paintBadge(badge, applicant.status);
    if (applicant.status === ApplicationStatus.VERIFIED) badge.textContent = '✓ OFFICIALLY ENROLLED';
    else if (applicant.status === ApplicationStatus.PENDING) {
      badge.textContent = applicant.awaitingLrn ? '⏳ AWAITING DEPED LRN' : '⏳ PENDING AUDIT DESK REVIEW';
    }

    const open = field('open');
    open.dataset.id = applicant.id;
    open.setAttribute('aria-label', `View full record of ${applicant.name}`);
    return row;
  }
}

/* ===========================================================================
 * 5. AuditModalController — SRP: the Full Student Record / Registrar Audit modal
 *    Also an OBSERVER: when the open applicant changes (e.g. "Mark Audit
 *    Verified"), the pill, callout and footer button redraw themselves.
 * ======================================================================== */
class AuditModalController {
  #applicantId = null;
  #trigger = null;

  constructor(modal, registry, viewer, auditDesk) {
    this.modal = modal;
    this.registry = registry;
    this.viewer = viewer; // DIP: print-ready COR / payment-slip viewer
    this.auditDesk = auditDesk; // DIP: interactive 3-tab document verification modal
    this.title = modal.querySelector('#audit_title');
    this.primary = modal.querySelector('[data-audit="primary"]');
    this.slipBtn = modal.querySelector('[data-audit="view_slip"]');
  }

  init() {
    const close = () => this.close();
    this.modal.querySelector('[data-audit="close"]').addEventListener('click', close);
    this.modal.querySelector('[data-audit="back"]').addEventListener('click', close);
    this.modal.addEventListener('click', (event) => { if (event.target === this.modal) this.close(); });
    document.addEventListener('keydown', (event) => {
      // The document viewer handles its own Escape; only close the record when it is on top.
      if (event.key === 'Escape' && !this.modal.hidden
        && !document.body.classList.contains('has-docviewer')
        && !document.body.classList.contains('has-auditdesk')) this.close();
    });

    this.primary.addEventListener('click', () => this.#onPrimary());
    const cardAudit = this.modal.querySelector('[data-audit="card_audit"]');
    cardAudit.addEventListener('click', () => this.auditDesk.open(this.#applicantId, cardAudit));
    this.slipBtn.addEventListener('click', () => {
      const applicant = this.registry.findById(this.#applicantId);
      if (applicant) this.viewer.open('slip', applicant, this.slipBtn);
    });
  }

  open(id, trigger) {
    const applicant = this.registry.findById(id);
    if (!applicant) return;
    this.#applicantId = id;
    this.#trigger = trigger ?? null;
    this.#render(applicant);
    this.modal.hidden = false;
    document.body.classList.add('has-modal');
    this.title.focus();
  }

  close() {
    this.modal.hidden = true;
    document.body.classList.remove('has-modal');
    this.#applicantId = null;
    this.#trigger?.focus(); // return focus to the row button (accessibility)
  }

  /** OBSERVER: keep the open record in sync with any change. */
  update(event, snapshot) {
    if (this.modal.hidden || !this.#applicantId) return;
    if (event === RegistryEvents.LOADED || event === RegistryEvents.FILTERS_CHANGED) return;
    if (snapshot.changedId && snapshot.changedId !== this.#applicantId) return;
    const applicant = this.registry.findById(this.#applicantId);
    if (applicant) this.#render(applicant);
  }

  /* ---------------- private ---------------- */

  #onPrimary() {
    const applicant = this.registry.findById(this.#applicantId);
    if (!applicant) return;
    if (applicant.status === ApplicationStatus.VERIFIED) {
      this.viewer.open('cor', applicant, this.primary);
      return;
    }
    // No instant approval: the Registrar verifies each document in the Audit Desk.
    // Approving all three persists "Verified & Enrolled" and every observer redraws.
    this.auditDesk.open(applicant.id, this.primary);
  }

  #render(a) {
    const verified = a.status === ApplicationStatus.VERIFIED;
    const set = (key, value) => { this.modal.querySelector(`[data-audit="${key}"]`).textContent = value; };

    set('name', a.name);
    const pill = this.modal.querySelector('[data-audit="pill"]');
    const resubmit = a.status === ApplicationStatus.RESUBMIT;
    pill.className = `record-pill ${verified ? 'record-pill--verified' : resubmit ? 'record-pill--resubmit' : 'record-pill--pending'}`;
    pill.textContent = verified
      ? '✓ OFFICIALLY ENROLLED'
      : resubmit ? '• RESUBMISSION REQUESTED • UNDER REVISION'
        : (a.awaitingLrn ? '⏳ AWAITING DEPED LRN' : '⏳ PENDING AUDIT DESK REVIEW');
    set('subtitle', `Reference ${a.reference} • Grade ${a.grade} ${a.cohort} • ${a.lrn ? `12-digit DepEd LRN ${a.lrn}` : 'DepEd LRN not yet assigned'}`);

    const age = ageOf(a.birthDate);
    set('birth_date', a.birthDate ? `${formatDate(a.birthDate)}${age === null ? '' : ` (${age} yrs old)`}` : '—');
    set('guardian', a.relation && a.relation !== '—' ? `${a.guardian} (${a.relation})` : a.guardian);
    set('mobile', a.mobile || '—');
    set('email', a.email || '—');
    set('address', a.address || '—');

    const psaOk = verified || Boolean(a.docReview?.psa);
    if (resubmit) {
      // The flagged requirement replaces the PSA row (red) until it is re-uploaded and approved.
      const version = Number(a.docVersion.replace(/\D/g, '')) || 2;
      set('doc_label', a.flaggedDoc.name);
      set('psa', `⚠️ Flagged — Pending Resubmission (v${Math.max(1, version - 1)} → v${version} Re-uploaded)`);
      this.modal.querySelector('[data-audit="psa"]').className = 'doc-pill doc-pill--bad';
    } else {
      set('doc_label', 'PSA Birth Certificate');
      set('psa', psaOk ? '✓ Verified / Attached (SECPA Copy on file)' : '• Pending Review — Uploaded (SECPA Copy on file)');
      this.modal.querySelector('[data-audit="psa"]').className = `doc-pill ${psaOk ? 'doc-pill--ok' : 'doc-pill--warn'}`;
    }

    const noticeBox = this.modal.querySelector('[data-audit="notice"]');
    noticeBox.hidden = !resubmit;
    this.modal.querySelector('[data-audit="card_audit"]').hidden = !resubmit;
    if (resubmit) {
      set('notice_body', `${a.flaggedDoc.name}: ${a.auditRemarks}`);
      set('notice_meta', `Document Version: ${a.docVersion} • Notice Status: Pending Resubmission`);
    }

    // 12-digit LRN gate: green only when a valid LRN is matched in the DepEd LIS.
    const lrnOk = hasValidLrn(a);
    const lrnPresent = LRN_PATTERN.test((a.depedLrn || a.lrn || '').trim());
    set('lrn_status', lrnOk
      ? `✓ ${a.lrn} — Matched in LIS`
      : lrnPresent ? `⏳ ${a.lrn} — For LIS Matching` : 'No LRN / Pending LIS Assignment');
    this.modal.querySelector('[data-audit="lrn_status"]').className = `lrn-state ${lrnOk ? 'lrn-state--ok' : 'lrn-state--warn'}`;

    const learnerQuery = encodeURIComponent(a.id);
    this.modal.querySelector('[data-audit="deped_link"]').href = `admin-deped.html?learner=${learnerQuery}`;
    const needsLrn = !verified && !resubmit && !lrnOk;
    const assign = this.modal.querySelector('[data-audit="assign_lrn"]');
    assign.href = `admin-deped.html?learner=${learnerQuery}`;
    assign.hidden = !needsLrn;
    const notice = this.modal.querySelector('[data-audit="lrn_notice"]');
    notice.hidden = !needsLrn;
    notice.textContent = lrnPresent
      ? '⚠️ DepEd LRN must be matched in the LIS before official enrollment'
      : '⚠️ 12-digit DepEd LRN required before official enrollment';

    const hasPayment = a.amountPaid > 0;
    set('tuition', `${formatPeso(a.netTuition)} (SY 2026–2027)`);
    set('payment', !hasPayment
      ? '⏳ Awaiting cashier payment'
      : a.balance <= 0
        ? `🧾 Fully Settled (${formatPeso(a.amountPaid)} • ${orNumberFor(a)})`
        : `🧾 Downpayment Cleared (${formatPeso(a.amountPaid)} • ${orNumberFor(a)})`);
    this.slipBtn.hidden = !hasPayment;

    const callout = this.modal.querySelector('[data-audit="callout"]');
    callout.className = `record-callout ${verified ? 'record-callout--verified' : 'record-callout--pending'}`;
    callout.textContent = verified
      ? 'Audit verified and billing cleared. Certificate of Registration (COR) is now ready for issuance.'
      : resubmit
        ? 'COR issuance remains locked until flagged documents, 12-digit DepEd LRN, and payment clearance are verified.'
        : 'Certificate of Registration (COR) will be ready for issuance once audit is verified and cleared.';
    this.modal.querySelector('[data-audit="cor_locked"]').hidden = !resubmit;

    this.primary.textContent = verified ? '🖨️ View / Print COR (PDF)' : 'Open Audit Desk →';
  }
}

/** Whole years between a YYYY-MM-DD birthdate and today (null when unknown). */
function ageOf(birthDate) {
  const born = new Date(`${birthDate}T00:00:00`);
  if (!birthDate || Number.isNaN(born.getTime())) return null;
  const now = new Date();
  let years = now.getFullYear() - born.getFullYear();
  if (now.getMonth() < born.getMonth() || (now.getMonth() === born.getMonth() && now.getDate() < born.getDate())) years -= 1;
  return Math.max(0, years);
}
/* ===========================================================================
 * Bootstrap — wire everything together (Composition Root)
 * ======================================================================== */
const { registry } = getAdminContext(); // FACTORY (shared with the other admin pages)

const auditDesk = new AuditDeskModal(registry);
const auditModal = new AuditModalController(document.getElementById('audit_modal'), registry, new DocumentViewer(), auditDesk);
auditModal.init();

// OBSERVER PATTERN: register every widget with the Subject.
registry.subscribe(new StatsObserver(document.querySelector('[data-observer="stats"]')));
registry.subscribe(new MasterlistObserver(
  document.querySelector('[data-observer="masterlist"]'),
  document.getElementById('record_row_template'),
  {
    count: document.querySelector('[data-observer="record_count"]'),
    empty: document.querySelector('[data-observer="empty_state"]'),
  },
  (id, trigger) => auditModal.open(id, trigger),
));
registry.subscribe(auditModal);
registry.subscribe(auditDesk);

new FilterController(document.getElementById('masterlist_filter_form'), registry).init();

registry.load();

// Deep link from admin-records.html: admin.html?open=<applicant id>
const openId = new URLSearchParams(window.location.search).get('open');
if (openId && registry.findById(openId)) auditModal.open(openId);
