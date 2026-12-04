/**
 * enrollmentBuilder.js
 * ---------------------------------------------------------------------------
 * Contains TWO design patterns that work together:
 *
 * 1) DESIGN PATTERN: OBSERVER  (class FormStateSubject)
 *    The "Subject" keeps a list of "Observers". Whenever the enrollment data
 *    changes it calls notify(), and every observer's update() runs on its own.
 *    The stepper bar, ATTACHED badges, Step 4 summary and auto-save are all
 *    observers (see enrollmentObservers.js). The builder never has to know
 *    which UI parts exist — they simply subscribe.
 *
 * 2) DESIGN PATTERN: BUILDER  (class EnrollmentApplicationBuilder)
 *    An enrollment application is a big object with many parts. Instead of
 *    one giant constructor, we assemble it step-by-step, matching the wizard:
 *        Step 1 → setStudentInfo()
 *        Step 2 → setGuardianInfo(), setResidenceInfo(), setEmergencyContact()
 *        Step 3 → addDocument() / removeDocument()
 *        Step 4 → build()  ← checks the parts and returns the finished product
 *    Every setter returns `this`, so calls can be chained (fluent interface).
 *
 * SOLID — SRP: this file only HOLDS and ASSEMBLES data. It never reads the
 *   DOM, never validates field formats (validators.js does), and never saves
 *   to storage (draftSingleton.js does).
 * ---------------------------------------------------------------------------
 */

import { FeeLevels } from './paymentStrategy.js';

/**
 * Grade levels offered in Step 1 and the official fee tier each one belongs
 * to (S.Y. 2026–2027 Marilao Campus schedule):
 *   Pre-School   → Nursery, Kindergarten 1 & 2, Preparatory
 *   Grade School → Grade School / Elementary
 * Keys = the <option value> of #grade_level in enroll.html.
 */
export const GRADE_LEVELS = Object.freeze({
  nursery: FeeLevels.PRESCHOOL,
  kindergarten_1: FeeLevels.PRESCHOOL,
  kindergarten_2: FeeLevels.PRESCHOOL,
  preparatory: FeeLevels.PRESCHOOL,
  grade_school: FeeLevels.GRADE_SCHOOL,
});

/** @returns {string} the fee tier for a grade value (defaults to Pre-School) */
export function feeLevelForGrade(gradeLevel) {
  return GRADE_LEVELS[gradeLevel] ?? FeeLevels.PRESCHOOL;
}

/* ===========================================================================
 * OBSERVER PATTERN — Subject
 * ======================================================================== */

/** Event names sent to observers (one constant per kind of change). */
export const EnrollmentEvents = Object.freeze({
  STUDENT_UPDATED: 'student:updated',
  GUARDIAN_UPDATED: 'guardian:updated',
  RESIDENCE_UPDATED: 'residence:updated',
  EMERGENCY_UPDATED: 'emergency:updated',
  DOCUMENT_CHANGED: 'document:changed',
  STEP_CHANGED: 'step:changed',
  DRAFT_RESTORED: 'draft:restored',
});

export class FormStateSubject {
  #observers = new Set();

  /**
   * Register an observer. It must have an update(event, snapshot) method.
   * @returns {Function} call it to unsubscribe
   */
  subscribe(observer) {
    if (typeof observer?.update !== 'function') {
      throw new TypeError('Observer must implement update(event, snapshot).');
    }
    this.#observers.add(observer);
    return () => this.unsubscribe(observer);
  }

  unsubscribe(observer) {
    this.#observers.delete(observer);
  }

  /** Push the latest state to EVERY subscribed observer. */
  notify(event, snapshot) {
    this.#observers.forEach((observer) => observer.update(event, snapshot));
  }
}

/* ===========================================================================
 * BUILDER PATTERN — EnrollmentApplicationBuilder
 * (extends the Subject so every build step automatically notifies the UI)
 * ======================================================================== */

/** The four Step 3 documents and whether each one is mandatory. */
export const DOCUMENT_TYPES = Object.freeze({
  doc_psa_birth_certificate: { label: 'PSA Birth Certificate', required: true },
  doc_health_card: { label: 'Child Immunization & Health Clearance', required: true },
  doc_student_photo: { label: '2x2 Student Studio Photo', required: true },
  doc_form_137: { label: 'DepEd Form 137 / SF10', required: false },
});

export class EnrollmentApplicationBuilder extends FormStateSubject {
  #reference = '';
  #currentStep = 1;
  #student = {};
  #guardian = {};
  #residence = {};
  #emergency = {};
  #documents = new Map(); // key → File

  constructor(reference = '') {
    super();
    this.#reference = reference;
  }

  /* ---------------- Build steps (each returns `this`) ---------------- */

  /** Step 1 — Student Personal Information */
  setStudentInfo(studentInfo) {
    this.#student = { ...studentInfo };
    this.notify(EnrollmentEvents.STUDENT_UPDATED, this.getSnapshot());
    return this;
  }

  /** Step 2 — Primary & Secondary Guardian Information */
  setGuardianInfo(guardianInfo) {
    this.#guardian = { ...guardianInfo };
    this.notify(EnrollmentEvents.GUARDIAN_UPDATED, this.getSnapshot());
    return this;
  }

  /** Step 2 — Residential Address */
  setResidenceInfo(residenceInfo) {
    this.#residence = { ...residenceInfo };
    this.notify(EnrollmentEvents.RESIDENCE_UPDATED, this.getSnapshot());
    return this;
  }

  /** Step 2 — Emergency Contact */
  setEmergencyContact(emergencyContact) {
    this.#emergency = { ...emergencyContact };
    this.notify(EnrollmentEvents.EMERGENCY_UPDATED, this.getSnapshot());
    return this;
  }

  /** Step 3 — attach (or replace) one document */
  addDocument(key, file) {
    if (!DOCUMENT_TYPES[key]) throw new Error(`Unknown document type: ${key}`);
    this.#documents.set(key, file);
    this.notify(EnrollmentEvents.DOCUMENT_CHANGED, this.getSnapshot());
    return this;
  }

  /** Step 3 — detach one document */
  removeDocument(key) {
    this.#documents.delete(key);
    this.notify(EnrollmentEvents.DOCUMENT_CHANGED, this.getSnapshot());
    return this;
  }

  /** Wizard position (also saved with the draft). */
  setCurrentStep(step) {
    this.#currentStep = step;
    this.notify(EnrollmentEvents.STEP_CHANGED, this.getSnapshot());
    return this;
  }

  /**
   * Load a saved draft in one go. Sends a single DRAFT_RESTORED event
   * instead of four separate update events.
   */
  restore({ student = {}, guardian = {}, residence = {}, emergency = {}, currentStep = 1 }) {
    this.#student = { ...student };
    this.#guardian = { ...guardian };
    this.#residence = { ...residence };
    this.#emergency = { ...emergency };
    this.#currentStep = currentStep;
    this.notify(EnrollmentEvents.DRAFT_RESTORED, this.getSnapshot());
    return this;
  }

  /* ---------------- Read-only views ---------------- */

  /**
   * A copy of the current state for observers. Documents are described by
   * metadata (name, size, type) — observers never get the File objects.
   */
  getSnapshot() {
    const documents = {};
    for (const [key, type] of Object.entries(DOCUMENT_TYPES)) {
      const file = this.#documents.get(key);
      documents[key] = {
        ...type,
        attached: Boolean(file),
        name: file?.name ?? '',
        size: file?.size ?? 0,
        type: file?.type ?? '',
      };
    }

    return {
      reference: this.#reference,
      currentStep: this.#currentStep,
      student: { ...this.#student },
      guardian: { ...this.#guardian },
      residence: { ...this.#residence },
      emergency: { ...this.#emergency },
      documents,
    };
  }

  /** Flat { fieldName: value } object — what the draft stores. */
  getFieldValues() {
    return { ...this.#student, ...this.#guardian, ...this.#residence, ...this.#emergency };
  }

  /* ---------------- Final step ---------------- */

  /**
   * BUILD — checks every part is present, then returns the finished,
   * frozen (read-only) application object.
   * @throws {Error} listing what is still missing
   */
  build() {
    const missing = [];
    if (!this.#student.first_name || !this.#student.last_name) missing.push('Student information');
    if (!this.#guardian.primary_guardian_name) missing.push('Guardian information');
    if (!this.#residence.address_street) missing.push('Residential address');
    if (!this.#emergency.emergency_contact_name) missing.push('Emergency contact');

    for (const [key, type] of Object.entries(DOCUMENT_TYPES)) {
      if (type.required && !this.#documents.has(key)) missing.push(type.label);
    }

    if (missing.length) {
      throw new Error(`Application is incomplete: ${missing.join(', ')}.`);
    }

    return Object.freeze({
      reference: this.#reference,
      feeLevel: feeLevelForGrade(this.#student.grade_level), // decides which fee column applies
      student: Object.freeze({ ...this.#student }),
      guardian: Object.freeze({ ...this.#guardian }),
      residence: Object.freeze({ ...this.#residence }),
      emergency: Object.freeze({ ...this.#emergency }),
      documents: Object.freeze(Object.fromEntries(this.#documents)),
      builtAt: new Date().toISOString(),
    });
  }
}
