/**
 * draftSingleton.js
 * ---------------------------------------------------------------------------
 * DESIGN PATTERN: SINGLETON
 *   DraftSessionManager controls the ONE unsubmitted enrollment draft stored
 *   in the browser ("Auto-Save Active • Unsubmitted session draft").
 *   - The constructor is guarded so `new DraftSessionManager()` throws.
 *   - The only way to get the object is DraftSessionManager.getInstance(),
 *     which creates it the first time and returns the SAME object afterwards.
 *   Why? If two separate managers existed, they could overwrite each other's
 *   draft in localStorage. One shared instance = one source of truth.
 *
 * SOLID — SINGLE RESPONSIBILITY PRINCIPLE (SRP):
 *   This class ONLY reads/writes the draft. It does not validate fields,
 *   build the application, or update the page.
 *
 * NOTE: Browsers cannot store uploaded files in localStorage, so the draft
 *   keeps typed field values only. Parents re-attach documents after reload.
 * ---------------------------------------------------------------------------
 */

export class DraftSessionManager {
  /** The single shared instance (private static field). */
  static #instance = null;

  /** Flag that only getInstance() can switch on — our "private constructor". */
  static #isCreatingInstance = false;

  static STORAGE_KEY = 'cds_enrollment_draft';
  /** Separate key: survives clear() so dashboard.html can read it later. */
  static PAYMENT_KEY = 'cds_payment_record';
  static AUTOSAVE_DELAY_MS = 800;

  /** Pending auto-save timer (debounce). */
  #saveTimer = null;

  constructor() {
    // SINGLETON GUARD: block direct `new DraftSessionManager()` calls.
    if (!DraftSessionManager.#isCreatingInstance) {
      throw new Error('DraftSessionManager is a Singleton. Use DraftSessionManager.getInstance().');
    }
  }

  /**
   * SINGLETON ACCESS POINT
   * @returns {DraftSessionManager} the one shared instance
   */
  static getInstance() {
    if (!DraftSessionManager.#instance) {
      DraftSessionManager.#isCreatingInstance = true;
      DraftSessionManager.#instance = new DraftSessionManager();
      DraftSessionManager.#isCreatingInstance = false;
    }
    return DraftSessionManager.#instance;
  }

  /* ---------------- Public API ---------------- */

  /**
   * Temporary reference shown in the page header, e.g. "CDS-2026-TEMP-4F2A".
   * Created once and kept with the draft until the application is submitted.
   */
  getReference() {
    const draft = this.load();
    if (draft?.reference) return draft.reference;

    const reference = `CDS-${new Date().getFullYear()}-TEMP-${this.#randomCode()}`;
    this.#write({ ...(draft ?? {}), reference });
    return reference;
  }

  /** @returns {object|null} the saved draft, or null when none exists */
  load() {
    return this.#read(DraftSessionManager.STORAGE_KEY);
  }

  /** True when the parent has typed something before. */
  hasDraft() {
    const draft = this.load();
    return Boolean(draft?.fields && Object.keys(draft.fields).length);
  }

  /**
   * Save immediately (used by the "Save Draft" button).
   * @param {object} fields - plain { fieldName: value } pairs (no files)
   * @param {number} currentStep - 1 to 4
   * @returns {string} ISO time the draft was saved
   */
  saveNow(fields, currentStep) {
    clearTimeout(this.#saveTimer);
    const savedAt = new Date().toISOString();
    this.#write({ ...(this.load() ?? {}), fields, currentStep, savedAt });
    return savedAt;
  }

  /**
   * Debounced save (used while typing) — waits until the parent pauses so we
   * don't write to storage on every single keystroke.
   * @param {Function} [onSaved] - called with the saved time
   */
  scheduleSave(fields, currentStep, onSaved) {
    clearTimeout(this.#saveTimer);
    this.#saveTimer = setTimeout(() => {
      const savedAt = this.saveNow(fields, currentStep);
      onSaved?.(savedAt);
    }, DraftSessionManager.AUTOSAVE_DELAY_MS);
  }

  /**
   * Remove the draft (after a successful submission).
   * The payment record is kept on purpose — the dashboard still needs it.
   */
  clear() {
    clearTimeout(this.#saveTimer);
    try { localStorage.removeItem(DraftSessionManager.STORAGE_KEY); } catch { /* storage blocked */ }
  }

  /* ---------------- Payment record (read by dashboard.html) ---------------- */

  /**
   * Save the outcome of the payment step: method, plan, status, amounts and
   * reference number. Never store passwords here (localStorage is readable
   * by any script on the page).
   *
   * Fee fields come from the S.Y. 2026–2027 Marilao Campus schedule
   * (paymentStrategy.js): fee_level ('preschool' | 'grade_school'),
   * payment_plan ('cash' | 'semi_annual' | 'quarterly' | 'monthly' |
   * 'easy_payment'), tuition_fee, misc_fees (₱7,300.00), total_fee,
   * upon_enrollment, amount_due, remaining_balance.
   * @param {object} record - plain data, e.g. { payment_status: 'pending_cashier', fee_level: 'preschool', payment_plan: 'monthly', total_fee: 22126, ... }
   * @returns {object} the record as saved (with saved_at)
   */
  savePaymentRecord(record) {
    const saved = { ...record, saved_at: new Date().toISOString() };
    this.#write(saved, DraftSessionManager.PAYMENT_KEY);
    return saved;
  }

  /** @returns {object|null} the last saved payment record, or null */
  getPaymentRecord() {
    return this.#read(DraftSessionManager.PAYMENT_KEY);
  }

  /* ---------------- Private helpers ---------------- */

  #read(key) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null; // storage blocked or corrupted JSON
    }
  }

  #write(data, key = DraftSessionManager.STORAGE_KEY) {
    try {
      localStorage.setItem(key, JSON.stringify(data));
    } catch { /* storage blocked or full — the form still works without it */ }
  }

  #randomCode() {
    return Math.random().toString(16).slice(2, 6).toUpperCase().padEnd(4, '0');
  }
}
