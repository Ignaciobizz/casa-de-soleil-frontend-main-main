/**
 * parentData.js — shared data layer for every Parent Portal page
 * ---------------------------------------------------------------------------
 * Used by dashboard.html, schedule.html, status.html, documents.html,
 * profile.html, tuition.html, announcements.html and faqs.html.
 *
 * SOLID — SRP:
 *   ParentDataSource  → reads saved data and maps it to a plain view model
 *   ParentStatusState → OBSERVER Subject for the verification status
 *   getParentContext() → FACTORY FUNCTION that builds both, already wired
 *                           to live cross-tab updates, so every page starts
 *                           with ONE line instead of copy-pasted setup.
 *
 * DESIGN PATTERNS
 *   - SINGLETON: DraftSessionManager.getInstance() owns cds_payment_record.
 *   - OBSERVER:  ParentStatusState.subscribe(observer) → observer.update().
 *
 * DRY: before this file existed the dashboard held all of this logic; moving
 *   it here lets the sub-pages reuse it without duplicating code.
 * ---------------------------------------------------------------------------
 */

import { DraftSessionManager } from './draftSingleton.js';
import {
  PaymentMethods,
  PaymentStatus,
  PLAN_DEFINITIONS,
  assessFees,
  isKnownPlan,
  trackSchedule,
  formatPeso,
} from './paymentStrategy.js';
import {
  ApplicationStatus,
  ApplicationStatusStore,
  BillingStore,
  LrnClearanceStore,
  Subject,
  isValidStatus,
} from './applicationStatus.js';

/** Event names sent by ParentStatusState.notify() */
export const ParentEvents = Object.freeze({
  STATUS_CHANGED: 'status:changed',
});

/* ===========================================================================
 * ParentDataSource — SRP: data reading + mapping only (no DOM)
 * ======================================================================== */
export class ParentDataSource {
  /**
   * Sample data from the Figma frame. Used when no application has been
   * submitted on this browser yet, so the portal is never empty in a demo.
   */
  static SAMPLE = Object.freeze({
    guardian_name: 'Mrs. Dela Cruz',
    guardian_email: 'maria.delacruz@email.com',
    student_name: 'Juan Dela Cruz Jr.',
    grade_level: 'Nursery',
    application_reference: 'CDS-2026-8942-REG',
    lrn: '109283746512',
  });

  static CLASSROOM = 'Classroom St. Nicholas (Room 102)';

  /**
   * @param {DraftSessionManager} draftManager - the Singleton instance
   * @param {BillingStore} billingStore - cashier receipts recorded by the Registrar
   * @param {LrnClearanceStore} lrnStore - LRNs cleared on admin-deped.html
   */
  constructor(draftManager, billingStore = new BillingStore(), lrnStore = new LrnClearanceStore()) {
    this.draftManager = draftManager;
    this.billingStore = billingStore;
    this.lrnStore = lrnStore;
  }

  /** @returns {object} plain view model */
  load() {
    const saved = this.draftManager.getPaymentRecord(); // SINGLETON read
    const sample = ParentDataSource.SAMPLE;
    const reference = saved?.application_reference || sample.application_reference;

    // Registrar-side data written in admin-tuition.html / admin-deped.html.
    const cashierPayments = this.billingStore.paymentsFor(reference);
    const record = saved ? ParentDataSource.applyCashierPayments(saved, cashierPayments) : null;
    const lrnClearance = this.lrnStore.get(reference);

    return {
      hasRecord: Boolean(record),
      cashierPayments,
      lrnCleared: Boolean(lrnClearance?.cleared),
      hasDraft: this.draftManager.hasDraft(),
      record, // raw snake_case record (tuition.html needs the numbers)
      guardianName: record?.guardian_name || sample.guardian_name,
      guardianEmail: record?.guardian_email || sample.guardian_email,
      studentName: record?.student_name || sample.student_name,
      gradeLevel: record?.grade_level || sample.grade_level,
      cohort: `${record?.grade_level || sample.grade_level} (Morning Cohort)`,
      applicationReference: record?.application_reference || sample.application_reference,
      submittedAt: record?.issued_at || record?.saved_at || null,
      classroom: ParentDataSource.CLASSROOM,
      // LRN: cleared by the Registrar → sample (demo family) → awaiting DepEd.
      lrn: lrnClearance?.lrn || (saved ? 'For DepEd assignment' : sample.lrn),
      payment: record ? ParentDataSource.mapPayment(record) : null,
    };
  }

  /**
   * Add the Registrar's cashier receipts on top of what was paid in
   * enroll.html and upgrade the payment status when the balance is covered.
   * Returns a NEW object — the saved record is never modified here.
   */
  static applyCashierPayments(record, payments) {
    const extra = payments.reduce((sum, p) => sum + p.amount, 0);
    if (!extra) return record;

    const net = Number(record.total_fee); // tuition + ₱7,300.00 Misc./Other Fees
    const paid = (Number(record.amount_paid) || 0) + extra;
    return {
      ...record,
      amount_paid: paid,
      remaining_balance: Math.max(0, net - paid),
      payment_status: paid >= net ? PaymentStatus.FULLY_PAID : PaymentStatus.DOWNPAYMENT_PAID,
    };
  }

  /** The installment due-date reminder shown on tuition.html and the order slip. */
  static describeReminder(assessment, { nextDue }) {
    if (!nextDue) return 'All payments are settled — thank you!';
    if (!nextDue.due) return `${formatPeso(nextDue.amount)} is due upon enrollment. ${assessment.scheduleNote}`.trim();

    const date = new Date(`${nextDue.due}T00:00:00`).toLocaleDateString('en-PH', { month: 'long', day: 'numeric', year: 'numeric' });
    return `${assessment.scheduleNote} Next: ${nextDue.term} of ${formatPeso(nextDue.amount)} due ${date}.`;
  }

  /** Turn the raw snake_case payment record into display text + numbers. */
  static mapPayment(record) {
    const isOnline = record.payment_method === PaymentMethods.ONLINE;

    // Outstanding balance = total fee (tuition + Misc.) − what has actually been paid.
    // (For an on-site order nothing is paid yet, so the whole amount is due.)
    const hasNumbers = [record.total_fee, record.amount_paid].every(Number.isFinite);
    const netTuition = hasNumbers ? record.total_fee : null;
    const balance = hasNumbers
      ? Math.max(0, Math.round((netTuition - record.amount_paid) * 100) / 100)
      : Number(record.remaining_balance) || 0;

    // Official fee breakdown + installment progress for the saved level/plan.
    const assessment = isKnownPlan(record.payment_plan) && record.fee_level
      ? assessFees(record.fee_level, record.payment_plan)
      : null;
    const progress = assessment ? trackSchedule(assessment, record.amount_paid) : null;

    const statusText = {
      [PaymentStatus.FULLY_PAID]: 'Fully Paid',
      [PaymentStatus.DOWNPAYMENT_PAID]: 'Downpayment Paid',
      [PaymentStatus.PENDING_CASHIER]: 'Awaiting Cashier Payment',
    }[record.payment_status] ?? '—';

    const pill = {
      [PaymentStatus.FULLY_PAID]: { label: 'Paid', tone: '' },
      [PaymentStatus.DOWNPAYMENT_PAID]: { label: 'Active', tone: '' },
      [PaymentStatus.PENDING_CASHIER]: { label: 'Unpaid', tone: 'pending' },
    }[record.payment_status] ?? { label: 'Active', tone: '' };

    let note = '';
    if (record.payment_status === PaymentStatus.PENDING_CASHIER && record.payment_deadline) {
      const deadline = new Date(record.payment_deadline).toLocaleDateString('en-PH', { month: 'long', day: 'numeric', year: 'numeric' });
      note = `Please settle ${formatPeso(record.amount_due)} at the Finance Office on or before ${deadline} to keep your child's slot.`;
    }

    return {
      method: isOnline ? `Online • ${record.channel_label ?? 'e-Wallet'}` : 'On-site Cashier',
      plan: assessment ? `${assessment.planLabel} (${assessment.levelLabel})` : (PLAN_DEFINITIONS[record.payment_plan]?.label ?? 'Installment'),
      assessment,                                  // { tuitionFee, miscFees, totalFee, uponEnrollment, … } | null
      progress,                                    // { enrollmentDue, rows, nextDue } | null
      reminder: assessment ? ParentDataSource.describeReminder(assessment, progress) : '',
      status: statusText,
      balance: balance <= 0 ? `${formatPeso(0)} (Settled)` : formatPeso(balance),
      balanceAmount: balance,
      netTuition,
      amountPaid: Number(record.amount_paid) || 0,
      referenceNumber: record.reference_number ?? '—',
      pill,
      note,
    };
  }
}

/* ===========================================================================
 * ParentStatusState — OBSERVER PATTERN: the Subject
 * ======================================================================== */
export class ParentStatusState extends Subject {
  #status;
  #remarks = '';
  #updatedAt = null;

  /**
   * @param {ApplicationStatusStore} store - shared with admin.html
   * @param {string} reference - this family's application reference
   * @param {string} fallbackStatus - used when the registrar hasn't acted yet
   */
  constructor(store, reference, fallbackStatus) {
    super();
    this.store = store;
    this.reference = reference;

    const saved = store.get(reference);
    this.#status = saved?.status ?? fallbackStatus;
    this.#remarks = saved?.remarks ?? '';
    this.#updatedAt = saved?.updated_at ?? null;
  }

  get snapshot() {
    return { status: this.#status, remarks: this.#remarks, updatedAt: this.#updatedAt };
  }

  /** Change the status (Demo switcher / document re-upload), save, notify. */
  setStatus(status, remarks) {
    if (!isValidStatus(status)) return;
    if (status === this.#status && remarks === undefined) return;
    this.#status = status;
    this.#remarks = remarks ?? (status === ApplicationStatus.RESUBMIT ? this.#remarks : '');
    this.#updatedAt = this.store.set(this.reference, status, this.#remarks).updated_at;
    this.notify(ParentEvents.STATUS_CHANGED, this.snapshot);
  }

  /** Called when the Registrar changes the status in another tab. */
  syncFromStore() {
    const saved = this.store.get(this.reference);
    if (!saved) return;
    this.#status = saved.status;
    this.#remarks = saved.remarks ?? '';
    this.#updatedAt = saved.updated_at ?? null;
    this.notify(ParentEvents.STATUS_CHANGED, this.snapshot);
  }

  /** Push the current state to every observer once (first paint). */
  broadcast() {
    this.notify(ParentEvents.STATUS_CHANGED, this.snapshot);
  }
}

/* ===========================================================================
 * getParentContext — FACTORY FUNCTION used by every parent page
 *   Memoised: ES modules load once per page, so portalShell.js and the page
 *   script receive the SAME state object (one Subject, many observers).
 * ======================================================================== */
let sharedContext = null;

export function getParentContext() {
  sharedContext ??= buildParentContext();
  return sharedContext;
}

function buildParentContext() {
  const draftManager = DraftSessionManager.getInstance(); // SINGLETON
  const model = new ParentDataSource(draftManager).load();
  const store = new ApplicationStatusStore();

  // A freshly submitted application waits for review; with no application on
  // this device we show the verified Figma sample family.
  const fallbackStatus = model.hasRecord ? ApplicationStatus.PENDING : ApplicationStatus.VERIFIED;
  const state = new ParentStatusState(store, model.applicationReference, fallbackStatus);

  // Live sync: Registrar clicks "Approve" in admin.html → this tab updates.
  store.onExternalChange(() => state.syncFromStore());

  return { draftManager, model, store, state };
}

/* ===========================================================================
 * Big status badge (dashboard + status page) — one definition, reused
 *   size = the icon's native [width, height] so it is never stretched
 * ======================================================================== */
export const ENROLL_BADGES = Object.freeze({
  [ApplicationStatus.VERIFIED]: { modifier: 'verified', label: 'Officially Enrolled', icon: 'assets/icons/icon-dash-enrolled.svg', size: [16.275, 16.275] },
  [ApplicationStatus.PENDING]: { modifier: 'pending', label: 'Pending Verification', icon: 'assets/icons/icon-dash-clock.svg', size: [13.333, 13.333] },
  [ApplicationStatus.RESUBMIT]: { modifier: 'resubmit', label: 'Action Required', icon: 'assets/icons/icon-exclaim.svg', size: [2.333, 10.5] },
});

/**
 * OBSERVER used on dashboard.html and status.html. Expects:
 *   <span class="enroll-badge"><img data-badge="icon"><span data-badge="label"></span></span>
 */
export class EnrollBadgeObserver {
  constructor(badgeEl) {
    this.badge = badgeEl;
    this.icon = badgeEl.querySelector('[data-badge="icon"]');
    this.label = badgeEl.querySelector('[data-badge="label"]');
  }

  update(event, { status }) {
    if (event !== ParentEvents.STATUS_CHANGED) return;
    const view = ENROLL_BADGES[status];
    this.badge.className = `enroll-badge enroll-badge--${view.modifier}`;
    this.icon.src = view.icon;
    [this.icon.width, this.icon.height] = view.size;
    this.label.textContent = view.label;
  }
}

/* ===========================================================================
 * Which document did the Registrar flag? (reads the resubmission note)
 * ======================================================================== */
export const DocumentKeys = Object.freeze({
  PSA: 'psa',
  PHOTO: 'photo',
  FORM137: 'form137',
  HEALTH: 'health',
});

export function flaggedDocument(remarks = '') {
  if (/photo|2x2/i.test(remarks)) return DocumentKeys.PHOTO;
  if (/medical|health/i.test(remarks)) return DocumentKeys.HEALTH;
  if (/form\s*137|report card/i.test(remarks)) return DocumentKeys.FORM137;
  return DocumentKeys.PSA; // default: the birth certificate
}
