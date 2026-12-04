/**
 * applicationStatus.js — shared by dashboard.html and admin.html
 * ---------------------------------------------------------------------------
 * DESIGN PATTERN: OBSERVER — the reusable Subject
 *   `Subject` keeps a list of observers and calls `update(event, snapshot)`
 *   on each of them whenever `notify()` runs. Both portals extend it:
 *     - DashboardState   (parentDashboard.js) → parent page widgets observe it
 *     - ApplicantRegistry (adminDashboard.js) → masterlist widgets observe it
 *   The Subject never knows WHAT an observer draws — it only knows that every
 *   observer has an update() method (loose coupling).
 *
 * SOLID — SINGLE RESPONSIBILITY PRINCIPLE (SRP):
 *   ApplicationStatusStore ONLY saves / loads the verification status of each
 *   application (keyed by reference number). It never touches the DOM.
 *
 *   Shared stores (all extend KeyedRecordStore — INHERITANCE):
 *     ApplicationStatusStore → verification status      (cds_application_status)
 *     LrnClearanceStore      → DepEd LRN clearances     (cds_lrn_clearance)
 *     BillingStore           → cashier receipts (ORs)   (cds_billing_ledger)
 *
 * SOLID — OPEN/CLOSED PRINCIPLE (OCP):
 *   New screens (e.g. application-status.html) can subscribe their own
 *   observers without editing this file.
 *
 * WHY localStorage?  There is no backend yet. Because the Registrar page and
 *   the Parent page share the same storage, clicking "Approve" on admin.html
 *   instantly updates an open dashboard.html tab (via the `storage` event).
 *   BACKEND HOOK: replace load()/save() with fetch() calls later.
 * ---------------------------------------------------------------------------
 */

/** The three verification states used across the portal (DB enum values). */
export const ApplicationStatus = Object.freeze({
  PENDING: 'pending_review',
  RESUBMIT: 'resubmit_requirement',
  VERIFIED: 'verified',
});

/** Labels shown on badges — one place to edit wording. */
export const StatusLabels = Object.freeze({
  [ApplicationStatus.PENDING]: 'Pending Review',
  [ApplicationStatus.RESUBMIT]: 'Resubmit Requirement',
  [ApplicationStatus.VERIFIED]: 'Verified Account',
});

/** True when the value is one of the three known states. */
export function isValidStatus(value) {
  return Object.values(ApplicationStatus).includes(value);
}

/* ===========================================================================
 * OBSERVER PATTERN — Subject base class
 * ======================================================================== */
export class Subject {
  #observers = new Set();

  /**
   * @param {{ update: (event: string, snapshot: object) => void }} observer
   * @returns {Function} call it to unsubscribe
   */
  subscribe(observer) {
    this.#observers.add(observer);
    return () => this.#observers.delete(observer);
  }

  /** Tell every observer that something changed. */
  notify(event, snapshot) {
    this.#observers.forEach((observer) => observer.update(event, snapshot));
  }
}

/* ===========================================================================
 * KeyedRecordStore — reusable base: { reference: record } in localStorage
 *   INHERITANCE / OCP: ApplicationStatusStore, LrnClearanceStore and
 *   BillingStore (applicantData.js) all extend this class and only add
 *   their own rules — the read/write code is written once.
 * ======================================================================== */
export class KeyedRecordStore {
  /** @param {string} storageKey - localStorage key */
  constructor(storageKey) {
    this.storageKey = storageKey;
  }

  /** @returns {Record<string, object>} */
  loadAll() {
    try {
      return JSON.parse(localStorage.getItem(this.storageKey)) ?? {};
    } catch {
      return {}; // storage blocked or corrupted JSON
    }
  }

  /** @returns {object|null} */
  get(reference) {
    return this.loadAll()[reference] ?? null;
  }

  /** Save one record (adds updated_at). Subclasses call this. */
  put(reference, data) {
    const all = this.loadAll();
    all[reference] = { ...data, updated_at: new Date().toISOString() };
    try {
      localStorage.setItem(this.storageKey, JSON.stringify(all));
    } catch { /* storage blocked — the page still works for this session */ }
    return all[reference];
  }

  /**
   * Run `callback` when ANOTHER tab changes this store (the browser fires the
   * `storage` event only in other tabs, never in the tab that wrote it).
   */
  onExternalChange(callback) {
    window.addEventListener('storage', (event) => {
      if (event.key === this.storageKey) callback(this.loadAll());
    });
  }
}

/* ===========================================================================
 * ApplicationStatusStore — SRP: persistence of verification status only
 * ======================================================================== */
export class ApplicationStatusStore extends KeyedRecordStore {
  static KEY = 'cds_application_status';

  constructor() {
    super(ApplicationStatusStore.KEY);
  }

  /**
   * Save one application's status.
   * @param {string} reference - e.g. "CDS-2026-APP-8942"
   * @param {string} status    - one of ApplicationStatus
   * @param {string} [remarks] - registrar note (shown to the parent on resubmit)
   */
  set(reference, status, remarks = '', extra = {}) {
    if (!isValidStatus(status)) throw new Error(`Unknown status: ${status}`);
    // `extra` carries the resubmission notice: { flaggedDoc: { key, name, code }, docVersion: 'v2' }
    return this.put(reference, { status, remarks, ...extra });
  }
}

/* ===========================================================================
 * LrnClearanceStore — SRP: DepEd LRN assignments / clearances (admin-deped.html)
 * ======================================================================== */
export class LrnClearanceStore extends KeyedRecordStore {
  static KEY = 'cds_lrn_clearance';

  constructor() {
    super(LrnClearanceStore.KEY);
  }

  /** Registrar confirms the LRN matches the DepEd LIS record. */
  clear(reference, lrn) {
    return this.put(reference, { lrn, cleared: true });
  }
}

/* ===========================================================================
 * DocumentReviewStore — SRP: per-document approvals made on the DepEd
 *   Document Desk (admin-deped.html). Shape per applicant:
 *   { docs: { psa: { approved_at }, form137: { approved_at }, … } }
 * ======================================================================== */
export class DocumentReviewStore extends KeyedRecordStore {
  static KEY = 'cds_document_review';

  constructor() {
    super(DocumentReviewStore.KEY);
  }

  /** @returns {Record<string, { approved_at: string }>} */
  docsFor(reference) {
    return this.get(reference)?.docs ?? {};
  }

  /** Mark one document approved. @returns {string} ISO verification time */
  approve(reference, docKey) {
    const approvedAt = new Date().toISOString();
    this.put(reference, { docs: { ...this.docsFor(reference), [docKey]: { approved_at: approvedAt } } });
    return approvedAt;
  }

  /** Withdraw one approval (the document was flagged for resubmission). */
  revoke(reference, docKey) {
    const { [docKey]: removed, ...rest } = this.docsFor(reference);
    this.put(reference, { docs: rest });
  }
}

/* ===========================================================================
 * BillingStore — SRP: cashier payments recorded by the Registrar
 *   (admin-tuition.html writes, tuition.html + dashboard.html read)
 * ======================================================================== */
export class BillingStore extends KeyedRecordStore {
  static KEY = 'cds_billing_ledger';

  constructor() {
    super(BillingStore.KEY);
  }

  /** @returns {{ amount: number, or_number: string, payment_date: string, payment_mode: string }[]} */
  paymentsFor(reference) {
    return this.get(reference)?.payments ?? [];
  }

  totalFor(reference) {
    return this.paymentsFor(reference).reduce((sum, p) => sum + p.amount, 0);
  }

  /** Append one Official Receipt to the applicant's ledger. */
  recordPayment(reference, { amount, or_number, payment_date, payment_mode = 'cash' }) {
    const payments = [...this.paymentsFor(reference), { amount, or_number, payment_date, payment_mode }];
    return this.put(reference, { payments });
  }
}

/* ---------- Tiny shared helpers ---------- */

/** "2026-11-24" or ISO → "November 24, 2026" ('—' when empty/invalid). */
export function formatDate(value) {
  if (!value) return '—';
  const date = new Date(/^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T00:00:00` : value);
  return Number.isNaN(date.getTime())
    ? '—'
    : date.toLocaleDateString('en-PH', { month: 'long', day: 'numeric', year: 'numeric' });
}

/** Create an element with an optional class and text (always textContent). */
export function el(tag, className = '', text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = text;
  return node;
}

/** Show a short toast message at the bottom of the screen. */
export function showToast(message, ms = 2000) {
  const toast = document.createElement('div');
  toast.className = 'toast';
  toast.setAttribute('role', 'status');
  toast.textContent = message;
  document.body.append(toast);
  setTimeout(() => toast.remove(), ms);
}
