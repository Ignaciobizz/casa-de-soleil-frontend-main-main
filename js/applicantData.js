/**
 * applicantData.js — shared data layer for every Registrar / Admin page
 * ---------------------------------------------------------------------------
 * Used by admin.html, admin-records.html, admin-deped.html, admin-tuition.html.
 *
 * SOLID — SRP:
 *   ApplicantRepository → WHERE applicant data comes from (sample data, the
 *                         application submitted on this device, and the three
 *                         shared stores)
 *   ApplicantRegistry   → OBSERVER Subject: holds applicants + filters and
 *                         performs Registrar actions (verify, clear LRN,
 *                         record cashier payment), then notifies observers
 *   getAdminContext()   → FACTORY FUNCTION: builds the registry once per page,
 *                         already wired to live cross-tab updates
 *
 * DESIGN PATTERNS
 *   - OBSERVER  (ApplicantRegistry → page widgets)
 *   - SINGLETON (DraftSessionManager — the latest parent submission)
 *   - INHERITANCE / OCP (the three stores extend KeyedRecordStore)
 *
 * BACKEND HOOK: replace ApplicantRepository.loadAll() with a fetch() to
 *   api/applicants.php and the store writes with POST requests.
 * ---------------------------------------------------------------------------
 */

import { DraftSessionManager } from './draftSingleton.js';
import {
  FeeLevels,
  PaymentPlans,
  assessFees,
  isKnownPlan,
  trackSchedule,
} from './paymentStrategy.js';
import {
  ApplicationStatus,
  ApplicationStatusStore,
  BillingStore,
  DocumentReviewStore,
  LrnClearanceStore,
  Subject,
} from './applicationStatus.js';

/** Event names sent by ApplicantRegistry.notify() */
export const RegistryEvents = Object.freeze({
  LOADED: 'registry:loaded',
  FILTERS_CHANGED: 'registry:filters-changed',
  STATUS_CHANGED: 'registry:status-changed',
  RECORD_CHANGED: 'registry:record-changed', // LRN cleared / payment recorded
});

/** Tuition clearance states (derived from amounts — never typed by hand). */
export const TuitionStatus = Object.freeze({
  CLEARED: 'cleared',
  PARTIAL: 'partial',
  UNPAID: 'unpaid',
});

export const TUITION_LABELS = Object.freeze({
  [TuitionStatus.CLEARED]: 'Fully Settled',
  [TuitionStatus.PARTIAL]: 'Installment Active',
  [TuitionStatus.UNPAID]: 'Awaiting Cashier',
});

/** Badge look for each verification status (rows, modal, board cards). */
export const BADGES = Object.freeze({
  [ApplicationStatus.VERIFIED]: { modifier: 'verified', label: '✓ Officially Enrolled' },
  [ApplicationStatus.PENDING]: { modifier: 'pending', label: 'Pending Review' },
  [ApplicationStatus.RESUBMIT]: { modifier: 'resubmit', label: 'Resubmission Requested' },
});

/** The three documents the Registrar approves in the Audit Desk (documentPreview.js → AuditDeskModal). */
export const AUDIT_DOC_KEYS = Object.freeze(['psa', 'health', 'photo']);

/** Name + short code of each Audit Desk document (used on flags, notices and pills). */
export const AUDIT_DOC_INFO = Object.freeze({
  psa: { key: 'psa', name: 'PSA Birth Certificate', code: 'PSA', shortCode: 'PSA' },
  health: { key: 'health', name: 'Health Clearance', code: 'Health Clearance', shortCode: 'Health Clearance' },
  photo: { key: 'photo', name: '2×2 Studio Photo', code: '2×2 Photo', shortCode: '2×2 Photo' },
});

/** Remark saved when the Registrar flags a document without typing one. */
export const DEFAULT_AUDIT_REMARK = 'Official document scan is unclear or incomplete. Please upload a clear full-page copy.';

/** A DepEd LRN is exactly 12 digits. */
/** The three DepEd Document Desk checklist items. */
export const DEPED_DOC_KEYS = Object.freeze(['psa', 'form137', 'eccd']);

/** Every document key used by either desk (DepEd Document Desk + Audit Desk). */
export const ALL_DOC_KEYS = Object.freeze([...new Set([...DEPED_DOC_KEYS, 'health', 'photo'])]);

export const LRN_PATTERN = /^\d{12}$/;

/**
 * ENROLLMENT GATE — an applicant may become "Officially Enrolled" only with a valid
 * 12-digit DepEd LRN that is matched / cleared in the DepEd LIS. Pure rule (no DOM).
 */
export function hasValidLrn(applicant) {
  return LRN_PATTERN.test(applicant?.lrn ?? '') && Boolean(applicant?.lrnCleared);
}

/** Write a status into any `.applicant-badge` element. */
export function paintBadge(element, status) {
  const badge = BADGES[status];
  element.className = `applicant-badge applicant-badge--${badge.modifier}`;
  element.textContent = badge.label;
}

/**
 * Sample billing for the demo learners, taken from the official S.Y. 2026–2027
 * Marilao Campus schedule (paymentStrategy.js) — never typed by hand.
 * @param {string} feeLevel - FeeLevels value
 * @param {string} plan - PaymentPlans value
 * @param {'upon'|'total'|'none'} paid - how much the family already paid
 */
function sampleBilling(feeLevel, plan, paid) {
  const fees = assessFees(feeLevel, plan);
  const basePaid = { upon: fees.uponEnrollment, total: fees.totalFee, none: 0 }[paid];
  return { feeLevel, plan, netTuition: fees.totalFee, basePaid };
}

/* ===========================================================================
 * ApplicantRepository — SRP: where applicant data comes from
 * ======================================================================== */
export class ApplicantRepository {
  /** Sample records (names taken from the Figma audit-desk frames). */
  static SAMPLE = [
    {
      id: 'app-8942', reference: 'CDS-2026-8942-REG', name: 'DELA CRUZ, Juan A.', grade: 'Nursery', cohort: '(Morning Cohort)',
      lrn: '109283746512', birthDate: '2022-03-14', birthPlace: 'Quezon City, Metro Manila', sex: 'Male',
      mother: 'Maria L. Dela Cruz', father: 'Juan P. Dela Cruz Sr.', guardian: 'Mrs. Dela Cruz', relation: 'Mother', mobile: '0917 555 0142', email: 'maria.delacruz@example.com', address: '24 Mabini St., Brgy. Loma de Gato, Marilao, Bulacan',
      ...sampleBilling(FeeLevels.PRESCHOOL, PaymentPlans.MONTHLY, 'upon'),
      submittedAt: '2026-11-24', status: ApplicationStatus.PENDING,
    },
    {
      id: 'app-9011', reference: 'CDS-2026-APP-9011', name: 'SANTOS, Maria Sofia', grade: 'Kinder 1', cohort: '(Morning Cohort)',
      lrn: '109283746601', birthDate: '2021-07-02', birthPlace: 'Marikina City, Metro Manila', sex: 'Female',
      mother: 'Andrea R. Santos', father: 'Paolo M. Santos', guardian: 'Mrs. Santos', relation: 'Mother', mobile: '0918 555 0187', email: 'andrea.santos@example.com', address: '58 Rizal Ave., Brgy. Abangan Norte, Marilao, Bulacan',
      ...sampleBilling(FeeLevels.PRESCHOOL, PaymentPlans.EASY_PAYMENT, 'none'),
      submittedAt: '2026-11-27', status: ApplicationStatus.PENDING,
    },
    {
      id: 'app-9014', reference: 'CDS-2026-APP-9014', name: 'TAN, Lucas Gabriel', grade: 'Kinder 2', cohort: '(Afternoon Cohort)',
      lrn: '', birthDate: '2020-11-19', birthPlace: 'Pasig City, Metro Manila', sex: 'Male',
      mother: 'Grace C. Tan', father: 'Vincent L. Tan', guardian: 'Mr. Tan', relation: 'Father', mobile: '0927 555 0231', email: 'vincent.tan@example.com', address: '9 Sampaguita Lane, Brgy. Ibayo, Marilao, Bulacan',
      ...sampleBilling(FeeLevels.PRESCHOOL, PaymentPlans.QUARTERLY, 'upon'),
      submittedAt: '2026-11-28', status: ApplicationStatus.RESUBMIT,
    },
    {
      id: 'app-8841', reference: 'CDS-2026-APP-8841', name: 'VILLANUEVA, Mateo', grade: 'Nursery', cohort: '(Afternoon Cohort)',
      lrn: '109283746455', birthDate: '2022-01-08', birthPlace: 'Antipolo City, Rizal', sex: 'Male',
      mother: 'Carla D. Villanueva', father: 'Ramon S. Villanueva', guardian: 'Mrs. Villanueva', relation: 'Mother', mobile: '0915 555 0176', email: 'carla.villanueva@example.com', address: '112 Bonifacio St., Brgy. Prenza I, Marilao, Bulacan',
      ...sampleBilling(FeeLevels.PRESCHOOL, PaymentPlans.CASH, 'total'),
      submittedAt: '2026-11-18', status: ApplicationStatus.VERIFIED,
    },
    {
      id: 'app-8730', reference: 'CDS-2026-APP-8730', name: 'ALVAREZ, Elena Joy', grade: 'Grade School', cohort: '(Morning Cohort)',
      lrn: '109283746390', birthDate: '2019-04-25', birthPlace: 'Cainta, Rizal', sex: 'Female',
      mother: 'Joy P. Alvarez', father: 'Miguel T. Alvarez', guardian: 'Mr. Alvarez', relation: 'Father', mobile: '0929 555 0119', email: 'miguel.alvarez@example.com', address: '7 Narra Drive, Brgy. Santa Rosa I, Marilao, Bulacan',
      ...sampleBilling(FeeLevels.GRADE_SCHOOL, PaymentPlans.SEMI_ANNUAL, 'total'),
      submittedAt: '2026-11-15', status: ApplicationStatus.VERIFIED,
    },
  ];

  /**
   * DEPENDENCY INVERSION: every source is passed in.
   * @param {DraftSessionManager} draftManager - SINGLETON (latest submission)
   * @param {{ status: ApplicationStatusStore, lrn: LrnClearanceStore, billing: BillingStore }} stores
   */
  constructor(draftManager, stores) {
    this.draftManager = draftManager;
    this.stores = stores;
  }

  /** Supabase table holding applications (assumed name - change here if yours differs). */
  static REMOTE_TABLE = 'applicants';
  #remote = null;

  /**
   * Fetch live applicants from Supabase. Any error or an empty table leaves the
   * built-in SAMPLE records in use. @returns {Promise<number>} rows loaded
   */
  async loadRemote() {
    try {
      const { supabase } = await import('./supabaseClient.js');
      const { data, error } = await supabase.from(ApplicantRepository.REMOTE_TABLE).select('*');
      if (error || !Array.isArray(data) || !data.length) return 0;
      this.#remote = data.map((row, i) => this.#fromRemoteRow(row, i));
      // Restore DepEd approvals saved on the learner's row (shows on any browser).
      data.forEach((row, i) => {
        const checklist = row.doc_checklist;
        if (!checklist || typeof checklist !== 'object') return;
        const reference = this.#remote[i].reference;
        const local = this.stores.docs?.docsFor(reference) ?? {};
        ALL_DOC_KEYS.forEach((key) => { if (checklist[key] && !local[key]) this.stores.docs?.approve(reference, key); });
        if (DEPED_DOC_KEYS.every((key) => checklist[key])) ALL_DOC_KEYS.forEach((key) => { if (!local[key]) this.stores.docs?.approve(reference, key); });
      });
      return this.#remote.length;
    } catch (err) {
      console.warn('Supabase applicants unavailable - using seed records.', err);
      return 0;
    }
  }

  #fromRemoteRow(r, i) {
    const reference = r.reference ?? r.application_reference ?? `CDS-2026-APP-${r.id ?? i}`;
    const grade = r.grade ?? r.grade_level ?? 'Nursery';
    const feeLevel = r.fee_level ?? (grade === 'Grade School' ? FeeLevels.GRADE_SCHOOL : FeeLevels.PRESCHOOL);
    const plan = r.payment_plan ?? r.plan ?? PaymentPlans.MONTHLY;
    const known = isKnownPlan(plan);
    const status = Object.values(ApplicationStatus).includes(r.status) ? r.status : ApplicationStatus.PENDING;
    return {
      id: `app-${r.id ?? reference}`, reference, name: r.student_name ?? r.name ?? 'New Applicant', grade,
      cohort: r.cohort ?? '(Morning Cohort)', lrn: String(r.deped_lrn ?? r.lrn ?? ''), birthDate: r.birth_date ?? '',
      birthPlace: r.birth_place ?? '—', sex: r.sex ?? '—', mother: r.mother ?? '—', father: r.father ?? '—',
      guardian: r.guardian_name ?? '—', relation: r.relation ?? '—', mobile: r.guardian_contact ?? '—',
      email: r.guardian_email ?? '—', address: r.address ?? '—', feeLevel, plan,
      netTuition: known ? assessFees(feeLevel, plan).totalFee : Number(r.total_fee) || 0,
      basePaid: Number(r.amount_paid) || 0,
      submittedAt: String(r.submitted_at ?? r.created_at ?? '').slice(0, 10), status,
    };
  }

  /** Mirror an approval to the applicant's Supabase row (best effort - local storage stays the source of truth offline). */
  async saveApproval(reference, patch) {
    try {
      const { supabase } = await import('./supabaseClient.js');
      const { error } = await supabase.from(ApplicantRepository.REMOTE_TABLE).update(patch).eq('reference', reference);
      if (error) console.warn('Could not save approval to Supabase:', error.message);
    } catch (err) {
      console.warn('Could not save approval to Supabase.', err);
    }
  }
  /** @returns {object[]} fresh copies with every saved Registrar action applied */
  loadAll() {
    const applicants = (this.#remote ?? ApplicantRepository.SAMPLE).map((a) => ({ ...a }));

    // The application submitted on this device appears at the top.
    const submitted = this.#fromPaymentRecord(this.draftManager.getPaymentRecord());
    if (submitted && !applicants.some((a) => a.reference === submitted.reference)) {
      applicants.unshift(submitted);
    }

    return applicants.map((a) => this.#applyStores(a));
  }

  #applyStores(applicant) {
    const saved = this.stores.status.get(applicant.reference);
    const lrn = this.stores.lrn.get(applicant.reference);
    const receipts = this.stores.billing.paymentsFor(applicant.reference);
    const storedDocs = this.stores.docs?.docsFor(applicant.reference) ?? {};
    const amountPaid = applicant.basePaid + receipts.reduce((sum, r) => sum + r.amount, 0);

    // Official fee breakdown + what is due next (null for an unrecognised legacy record).
    const assessment = isKnownPlan(applicant.plan) && applicant.feeLevel ? assessFees(applicant.feeLevel, applicant.plan) : null;
    const progress = assessment ? trackSchedule(assessment, amountPaid) : null;

    let tuition = TuitionStatus.UNPAID;
    if (amountPaid >= applicant.netTuition) tuition = TuitionStatus.CLEARED;
    else if (amountPaid > 0) tuition = TuitionStatus.PARTIAL;

    const status = saved?.status ?? applicant.status;
    const finalLrn = String(lrn?.lrn || applicant.depedLrn || applicant.lrn || '').trim();
    const lrnCleared = Boolean(lrn?.cleared) || status === ApplicationStatus.VERIFIED;
    // LIS status: matched by the registrar, submitted but unconfirmed, or none provided.
    const lisStatus = LRN_PATTERN.test(finalLrn) && lrnCleared ? 'Matched in LIS'
      : LRN_PATTERN.test(finalLrn) ? 'For Matching' : 'No LRN';
    // Resubmission notice (only meaningful while status = RESUBMIT). A record with no recorded
    // flagged document (e.g. pre-seeded) is treated as the PSA Birth Certificate.
    const flaggedDoc = status === ApplicationStatus.RESUBMIT ? (saved?.flaggedDoc ?? AUDIT_DOC_INFO.psa) : null;
    // A flagged document can never count as approved while the resubmission is active.
    const docReview = { ...storedDocs };
    if (flaggedDoc) delete docReview[flaggedDoc.key];
    const docsApproved = AUDIT_DOC_KEYS.every((key) => docReview[key]);
    const lrnValid = hasValidLrn({ lrn: finalLrn, lrnCleared });
    return {
      ...applicant,
      status,
      flaggedDoc,
      docVersion: saved?.docVersion ?? 'v2',
      auditRemarks: saved?.remarks || DEFAULT_AUDIT_REMARK,
      docsApproved,                                 // all 3 Audit Desk documents approved
      awaitingLrn: status === ApplicationStatus.PENDING && docsApproved && !lrnValid, // "Awaiting DepEd LRN"
      remarks: saved?.remarks ?? '',
      statusUpdatedAt: saved?.updated_at ?? null,
      lrn: finalLrn,
      depedLrn: finalLrn,
      lisStatus,
      // An LRN counts as cleared when the DepEd desk confirmed it, or the
      // applicant is already fully verified.
      lrnCleared,
      docReview, // { psa: { approved_at }, … } from the DepEd Document Desk
      receipts,
      assessment,                              // { tuitionFee, miscFees, totalFee, uponEnrollment, scheduleNote, … } | null
      nextDue: progress?.nextDue ?? null,      // { term, due, amount } the cashier should collect next
      amountPaid,
      balance: Math.max(0, Math.round((applicant.netTuition - amountPaid) * 100) / 100),
      tuition,
    };
  }

  #fromPaymentRecord(record) {
    if (!record?.application_reference) return null;
    // Total fee = tuition + ₱7,300.00 Misc. — recomputed from the official schedule when possible.
    const known = isKnownPlan(record.payment_plan) && record.fee_level;
    const net = known ? assessFees(record.fee_level, record.payment_plan).totalFee : Number(record.total_fee);

    const submittedLrn = String(record.deped_lrn || record.lrn || '').trim();

    return {
      id: `app-${record.application_reference}`,
      reference: record.application_reference,
      name: record.student_name || 'New Applicant',
      grade: record.fee_level === FeeLevels.GRADE_SCHOOL ? 'Grade School' : (record.grade_level || 'Nursery'),
      cohort: '(Morning Cohort)',
      lrn: submittedLrn,
      depedLrn: submittedLrn,
      birthDate: '',
      birthPlace: '—',
      sex: '—',
      mother: '—',
      father: '—',
      guardian: record.guardian_name || '—',
      relation: '—',
      mobile: record.guardian_contact || '—',
      email: record.guardian_email || '—',
      address: '—',
      portalUsername: record.portal_username || '',
      feeLevel: record.fee_level,
      plan: record.payment_plan,
      netTuition: Number.isFinite(net) ? net : 0,
      basePaid: Number(record.amount_paid) || 0,
      submittedAt: (record.issued_at || record.saved_at || '').slice(0, 10),
      status: ApplicationStatus.PENDING,
      isNew: true,
    };
  }
}

/* ===========================================================================
 * ApplicantRegistry — OBSERVER PATTERN: the Subject
 * ======================================================================== */
export class ApplicantRegistry extends Subject {
  #applicants = [];
  #filters = { query: '', status: 'all', grade: 'all' };

  constructor(repository, stores) {
    super();
    this.repository = repository;
    this.stores = stores;
  }

  load() {
    this.#applicants = this.repository.loadAll();
    this.notify(RegistryEvents.LOADED, this.snapshot());
  }

  /** @param {{ query?: string, status?: string, grade?: string }} filters */
  setFilters(filters) {
    this.#filters = { ...this.#filters, ...filters };
    this.notify(RegistryEvents.FILTERS_CHANGED, this.snapshot());
  }

  /** Approve or request resubmission (parent's dashboard updates too). */
  updateStatus(id, status, remarks = '') {
    const applicant = this.findById(id);
    if (!applicant) return false;
    // ENROLLMENT GATE: never "Officially Enrolled" without a valid, matched 12-digit LRN.
    if (status === ApplicationStatus.VERIFIED && !hasValidLrn(applicant)) return false;
    this.stores.status.set(applicant.reference, status, remarks);
    this.#reload(RegistryEvents.STATUS_CHANGED, id);
    return true;
  }

  /**
   * Audit Desk "🚩 Flag for Resubmission": persists status RESUBMISSION REQUESTED, the flagged
   * document, the auditor remarks (default text when blank) and the next document version (v2, v3…).
   * The flagged document's approval, if any, is withdrawn.
   */
  requestResubmission(id, docKey, remarks = '') {
    const applicant = this.findById(id);
    const doc = AUDIT_DOC_INFO[docKey];
    if (!applicant || !doc) return false;
    const current = Number((applicant.docVersion ?? 'v1').replace(/\D/g, '')) || 1;
    const alreadyFlagged = applicant.status === ApplicationStatus.RESUBMIT;
    const next = alreadyFlagged ? current + 1 : 2; // first flag → v2
    this.stores.docs.revoke(applicant.reference, docKey);
    this.stores.status.set(applicant.reference, ApplicationStatus.RESUBMIT, remarks.trim() || DEFAULT_AUDIT_REMARK, {
      flaggedDoc: doc,
      docVersion: `v${next}`,
    });
    this.#reload(RegistryEvents.STATUS_CHANGED, id);
    return true;
  }

  /**
   * Promote to "Verified & Enrolled" when ALL 3 Audit Desk documents are approved AND the
   * learner has a valid matched LRN. Otherwise nothing changes ("Awaiting DepEd LRN").
   * @returns {boolean} true when the learner was promoted just now
   */
  promoteIfReady(id, remarks = '') {
    const applicant = this.findById(id);
    if (!applicant || applicant.status !== ApplicationStatus.PENDING) return false;
    if (!applicant.docsApproved || !hasValidLrn(applicant)) return false;
    return this.updateStatus(id, ApplicationStatus.VERIFIED, remarks || applicant.remarks);
  }

  /**
   * DepEd desk: confirm (or assign) the learner's 12-digit LRN. If the Audit Desk documents
   * are already all approved, the learner is promoted to Verified & Enrolled automatically.
   * @returns {{ saved: boolean, promoted: boolean }}
   */
  clearLrn(id, lrn) {
    const applicant = this.findById(id);
    if (!applicant || !LRN_PATTERN.test(lrn ?? '')) return { saved: false, promoted: false };
    this.stores.lrn.clear(applicant.reference, lrn);
    this.#reload(RegistryEvents.RECORD_CHANGED, id);
    return { saved: true, promoted: this.promoteIfReady(id) };
  }

  /**
   * DepEd Document Desk: approve one document (psa | form137 | eccd).
   * @returns {string|null} ISO time the approval was logged
   */
  approveDocument(id, docKey, scope = 'audit') {
    const applicant = this.findById(id);
    if (!applicant) return null;
    const { reference } = applicant;
    const approvedAt = this.stores.docs.approve(reference, docKey);
    const docs = () => this.stores.docs.docsFor(reference);

    // DepEd Document Desk: one approval verifies the whole checklist (all DepEd + Audit Desk items).
    if (scope === 'deped') ALL_DOC_KEYS.forEach((key) => { if (!docs()[key]) this.stores.docs.approve(reference, key); });
    // Audit Desk: once its three documents are done, the DepEd checklist is verified too.
    const auditDone = AUDIT_DOC_KEYS.every((key) => docs()[key]);
    if (scope === 'deped' || auditDone) DEPED_DOC_KEYS.forEach((key) => { if (!docs()[key]) this.stores.docs.approve(reference, key); });

    const allDone = DEPED_DOC_KEYS.every((key) => docs()[key]) && AUDIT_DOC_KEYS.every((key) => docs()[key]);
    // Approving the flagged document (or finishing everything) resolves the resubmission request.
    if (applicant.status === ApplicationStatus.RESUBMIT && (allDone || applicant.flaggedDoc?.key === docKey)) {
      this.stores.status.set(reference, ApplicationStatus.PENDING, '');
    }
    // A valid 12-digit LRN counts as matched once the documents are verified (DepEd desk approval).
    if (scope === 'deped' && allDone && LRN_PATTERN.test(applicant.lrn ?? '') && !applicant.lrnCleared) {
      this.stores.lrn.clear(reference, applicant.lrn);
    }
    this.#reload(RegistryEvents.RECORD_CHANGED, id);
    if (scope === 'deped' && allDone) this.promoteIfReady(id);

    // Mirror to Supabase.
    const fresh = this.findById(id);
    if (fresh && DEPED_DOC_KEYS.every((key) => docs()[key])) {
      const enrolled = fresh.status === ApplicationStatus.VERIFIED;
      this.repository.saveApproval?.(reference, {
        doc_checklist: Object.fromEntries(ALL_DOC_KEYS.map((key) => [key, Boolean(docs()[key])])),
        status: fresh.status,
        deped_lrn: fresh.lrn || null,
        lis_status: enrolled || fresh.lrnCleared ? 'Matched in LIS' : fresh.lisStatus,
      });
    }
    return approvedAt;
  }
  /** Billing desk: add an Official Receipt to the ledger. */
  recordPayment(id, receipt) {
    const applicant = this.findById(id);
    if (!applicant) return;
    this.stores.billing.recordPayment(applicant.reference, receipt);
    this.#reload(RegistryEvents.RECORD_CHANGED, id);
  }

  findById(id) {
    return this.#applicants.find((a) => a.id === id) ?? null;
  }

  /** Everything observers need, as a read-only copy. */
  snapshot() {
    return {
      all: [...this.#applicants],
      visible: this.#applyFilters(),
      filters: { ...this.#filters },
    };
  }

  /** Re-read every source so derived values (tuition, balance) stay correct. */
  #reload(event, changedId) {
    this.#applicants = this.repository.loadAll();
    this.notify(event, { ...this.snapshot(), changedId });
  }

  #applyFilters() {
    const query = this.#filters.query.trim().toLowerCase();
    return this.#applicants.filter((a) => {
      const matchesQuery = !query || [a.name, a.lrn, a.reference].some((v) => String(v).toLowerCase().includes(query));
      const matchesStatus = this.#filters.status === 'all' || a.status === this.#filters.status;
      const matchesGrade = this.#filters.grade === 'all' || a.grade === this.#filters.grade;
      return matchesQuery && matchesStatus && matchesGrade;
    });
  }
}

/* ===========================================================================
 * FilterController — SRP: a search/filter <form> → registry.setFilters()
 *   Works with any subset of these fields: search_query, status_filter,
 *   grade_filter (each admin page includes the ones it needs).
 * ======================================================================== */
export class FilterController {
  constructor(form, registry) {
    this.form = form;
    this.registry = registry;
  }

  init() {
    const { search_query: query, status_filter: status, grade_filter: grade } = this.form.elements;
    const apply = () => this.registry.setFilters({
      query: query?.value ?? '',
      status: status?.value ?? 'all',
      grade: grade?.value ?? 'all',
    });

    this.form.addEventListener('input', apply);
    this.form.addEventListener('change', apply);
    // Filtering happens live — pressing Enter must not reload the page.
    this.form.addEventListener('submit', (event) => { event.preventDefault(); apply(); });
    // "Clear" resets the fields first, then we re-apply.
    this.form.addEventListener('reset', () => setTimeout(apply));
  }
}

/* ===========================================================================
 * getAdminContext — FACTORY FUNCTION used by every admin page
 * ======================================================================== */
export function getAdminContext() {
  const stores = {
    status: new ApplicationStatusStore(),
    lrn: new LrnClearanceStore(),
    billing: new BillingStore(),
    docs: new DocumentReviewStore(),
  };
  const repository = new ApplicantRepository(DraftSessionManager.getInstance(), stores);
  const registry = new ApplicantRegistry(repository, stores);

  // Live sync: a change made in another tab (parent re-upload, another
  // Registrar page) reloads this page's data automatically.
  Object.values(stores).forEach((store) => store.onExternalChange(() => registry.load()));

  return { registry, stores };
}

/** Applicant is fully approved: enrolled, or every DepEd desk document approved. */
export function isFullyApproved(applicant, requiredDocs = DEPED_DOC_KEYS) {
  return applicant.status === ApplicationStatus.VERIFIED
    || requiredDocs.every((key) => applicant.docReview?.[key]);
}

/** One DepEd document counts as approved when it was, or the learner is verified / cleared in the LIS. */
export function isDocApproved(applicant, docKey) {
  return Boolean(applicant?.docReview?.[docKey])
    || (applicant ? isFullyApproved(applicant) || (applicant.lrnCleared && Boolean(applicant.lrn)) : false);
}

/** "₱21,712.00" helper re-exported for admin pages. */
export { formatPeso } from './paymentStrategy.js';
