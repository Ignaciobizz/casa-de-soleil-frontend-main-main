/**
 * enrollmentWizard.js — Enrollment page controller (enroll.html)
 * ---------------------------------------------------------------------------
 * This is the "glue" file. It connects the HTML form to the pattern classes:
 *
 *   SINGLETON  → DraftSessionManager.getInstance()   (draftSingleton.js)
 *   BUILDER    → EnrollmentApplicationBuilder         (enrollmentBuilder.js)
 *   OBSERVER   → Stepper / Badge / Summary / AutoSave (enrollmentObservers.js)
 *   STRATEGY   → FieldValidator + rule strategies     (validators.js)
 *   STRATEGY   → PaymentProcessor + payment strategies (paymentStrategy.js,
 *                driven by PaymentFlowController in paymentFlow.js)
 *
 * SOLID — SRP: two classes, one job each.
 *   EnrollmentService           → sends the finished application to the backend
 *   EnrollmentWizardController  → reacts to clicks/typing and moves between steps
 *
 * Step 4's "Proceed to Payment Options" button validates + builds the
 * application, then hands it to the payment modal. The application is only
 * sent to the server when the parent confirms a payment method there.
 *
 * The controller NEVER updates the stepper, badges or summary directly.
 * It only feeds data into the builder; the observers redraw themselves.
 * ---------------------------------------------------------------------------
 */

import { DraftSessionManager } from './draftSingleton.js';
import { EnrollmentApplicationBuilder, DOCUMENT_TYPES } from './enrollmentBuilder.js';
import {
  StepperObserver,
  DocumentBadgeObserver,
  SummaryObserver,
  AutoSaveObserver,
} from './enrollmentObservers.js';
import {
  FieldValidator,
  RequiredStrategy,
  EmailStrategy,
  PatternStrategy,
  PhoneNumberStrategy,
  PastDateStrategy,
  FileTypeStrategy,
  FileSizeStrategy,
} from './validators.js';
import { PaymentFlowController, PaymentView, PaymentService } from './paymentFlow.js';
import { toApplicationReference } from './paymentStrategy.js';

/* ===========================================================================
 * Configuration — which fields belong to which step, and their rules
 * ======================================================================== */

/** Form field names grouped by builder section (names = DB column names). */
const SECTION_FIELDS = {
  student: [
    'first_name', 'middle_name', 'last_name', 'lrn', 'name_extension',
    'grade_level', 'date_of_birth', 'gender', 'home_language', 'special_notes',
  ],
  guardian: [
    'primary_guardian_name', 'primary_guardian_occupation', 'primary_guardian_contact', 'primary_guardian_email',
    'secondary_guardian_name', 'secondary_guardian_occupation', 'secondary_guardian_contact', 'secondary_guardian_email',
  ],
  residence: ['address_street', 'address_barangay', 'address_city', 'address_province'],
  emergency: ['emergency_contact_name', 'emergency_contact_relationship', 'emergency_contact_number'],
};

/** Which builder sections each wizard step fills in. */
const STEP_SECTIONS = { 1: ['student'], 2: ['guardian', 'residence', 'emergency'], 3: [], 4: [] };

/** Which builder method receives each section (BUILDER PATTERN steps). */
const SECTION_SETTERS = {
  student: 'setStudentInfo',
  guardian: 'setGuardianInfo',
  residence: 'setResidenceInfo',
  emergency: 'setEmergencyContact',
};

/** STRATEGY PATTERN: each field gets its own combination of rule strategies. */
const required = (label) => new RequiredStrategy(`${label} is required.`);

/** Name characters: Latin letters (incl. Ñ/accents), spaces, hyphens, apostrophes, periods. */
const NAME_CHARS = 'A-Za-z\\u00C0-\\u00D6\\u00D8-\\u00F6\\u00F8-\\u017F';
const NAME_VALID = new RegExp(`^(?=.*[${NAME_CHARS}])[${NAME_CHARS}\\s.'\\u2019-]+$`);
const NAME_INVALID_CHARS = new RegExp(`[^${NAME_CHARS}\\s.'\\u2019-]`, 'g');
const NAME_ERROR = 'Please enter a valid name using letters only.';
const nameRule = () => new PatternStrategy(NAME_VALID, NAME_ERROR);

/** Per-field input sanitizers applied in real time (typing and pasting). */
const NAME_FIELDS = [
  'first_name', 'middle_name', 'last_name',
  'primary_guardian_name', 'secondary_guardian_name', 'emergency_contact_name',
];
const PHONE_FIELDS = ['primary_guardian_contact', 'secondary_guardian_contact', 'emergency_contact_number'];
const SANITIZERS = {
  ...Object.fromEntries(NAME_FIELDS.map((n) => [n, (v) => v.replace(NAME_INVALID_CHARS, '')])),
  ...Object.fromEntries(PHONE_FIELDS.map((n) => [n, (v) => v.replace(/[^\d\s+-]/g, '')])),
  lrn: (v) => v.replace(/\D/g, '').slice(0, 12),
};

const FIELD_RULES = {
  first_name: new FieldValidator([required('First name'), nameRule()]),
  middle_name: new FieldValidator([nameRule()], { optional: true }),
  last_name: new FieldValidator([required('Last name'), nameRule()]),
  lrn: new FieldValidator([new PatternStrategy(/^\d{12}$/, 'LRN must be exactly 12 digits.')], { optional: true }),
  grade_level: new FieldValidator([new RequiredStrategy('Please select a grade level.')]),
  date_of_birth: new FieldValidator([required('Date of birth'), new PastDateStrategy()]),
  gender: new FieldValidator([new RequiredStrategy('Please select a gender.')]),
  home_language: new FieldValidator([required('Home language')]),

  primary_guardian_name: new FieldValidator([required('Full name'), nameRule()]),
  primary_guardian_contact: new FieldValidator([required('Contact number'), new PhoneNumberStrategy()]),
  primary_guardian_email: new FieldValidator([required('Email address'), new EmailStrategy()]),
  secondary_guardian_name: new FieldValidator([required('Full name'), nameRule()]),
  secondary_guardian_contact: new FieldValidator([required('Contact number'), new PhoneNumberStrategy()]),
  secondary_guardian_email: new FieldValidator([new EmailStrategy()], { optional: true }),

  address_street: new FieldValidator([required('Street address')]),
  address_barangay: new FieldValidator([required('Barangay')]),
  address_city: new FieldValidator([required('City / Municipality')]),
  address_province: new FieldValidator([required('Province')]),

  emergency_contact_name: new FieldValidator([required('Full name'), nameRule()]),
  emergency_contact_relationship: new FieldValidator([required('Relationship')]),
  emergency_contact_number: new FieldValidator([required('Mobile number'), new PhoneNumberStrategy()]),
};

/** STRATEGY PATTERN (files): type + size strategies per document. */
const DOC_TYPES = ['application/pdf', 'image/jpeg', 'image/png'];
const IMAGE_TYPES = ['image/jpeg', 'image/png'];

const FILE_RULES = {
  doc_psa_birth_certificate: new FieldValidator([
    new FileTypeStrategy(DOC_TYPES, 'Please upload a PDF, JPG, or PNG file.'),
    new FileSizeStrategy(10),
  ]),
  doc_health_card: new FieldValidator([
    new FileTypeStrategy(DOC_TYPES, 'Please upload a PDF, JPG, or PNG file.'),
    new FileSizeStrategy(10),
  ]),
  doc_student_photo: new FieldValidator([
    new FileTypeStrategy(IMAGE_TYPES, 'Please upload a JPG or PNG photo.'),
    new FileSizeStrategy(5),
  ]),
  doc_form_137: new FieldValidator([
    new FileTypeStrategy(DOC_TYPES, 'Please upload a PDF, JPG, or PNG file.'),
    new FileSizeStrategy(10),
  ]),
};

/** Button captions per step (text from the Figma frames). */
const NAV_LABELS = {
  1: { back: 'Back', next: 'Next: Parent Details' },
  2: { back: 'Back', next: 'Next: Upload Documents' },
  3: { back: 'Back to Parent Details', next: 'Next: Review & Submit' },
  4: { back: 'Back to Uploads', next: '' },
};

const ARROW_ICONS = {
  muted: 'assets/icons/icon-arrow-right-muted.svg',
  ready: 'assets/icons/icon-arrow-right-dark.svg',
};

const TOTAL_STEPS = 4;

/* ===========================================================================
 * EnrollmentService — SRP: backend communication only
 * ======================================================================== */
class EnrollmentService {
  /** BACKEND HOOK: flip USE_MOCK to false once api/enroll.php exists. */
  static USE_MOCK = true;

  /**
   * @param {HTMLFormElement} form - provides action URL + text fields
   * @param {object} application - the object returned by builder.build()
   */
  async submit(form, application) {
    if (EnrollmentService.USE_MOCK) {
      const applicationReference = toApplicationReference(application.reference);
      return new Promise((resolve) => setTimeout(() => resolve({
        success: true,
        application_reference: applicationReference,
        message: `Application submitted! Your reference number is ${applicationReference}.`,
      }), 900));
    }

    // multipart/form-data: every text field by its `name` + the 4 files.
    const body = new FormData(form);
    Object.keys(DOCUMENT_TYPES).forEach((key) => {
      body.delete(key);
      if (application.documents[key]) body.append(key, application.documents[key]);
    });

    const response = await fetch(form.action, { method: 'POST', body });
    if (!response.ok) return { success: false, message: 'Submission failed. Please try again.' };
    return response.json();
  }
}

/* ===========================================================================
 * EnrollmentWizardController — SRP: page interaction only
 * ======================================================================== */
class EnrollmentWizardController {
  #currentStep = 1;

  /**
   * Dependencies are injected (Dependency Inversion), not created inside.
   */
  constructor({ form, builder, draft, service, autoSaveObserver, payment }) {
    this.form = form;
    this.builder = builder;
    this.draft = draft;
    this.service = service;
    this.autoSave = autoSaveObserver;
    this.payment = payment;

    this.steps = [...form.querySelectorAll('[data-wizard-step]')];
    this.backBtn = document.getElementById('btn_back');
    this.nextBtn = document.getElementById('btn_next');
    this.submitBtn = document.getElementById('btn_submit');
    this.saveBtn = document.getElementById('btn_save_draft');
    this.alertBox = document.getElementById('wizard_alert');

    // Reverse lookup: field name → section ("first_name" → "student").
    this.fieldSection = {};
    Object.entries(SECTION_FIELDS).forEach(([section, names]) => {
      names.forEach((name) => { this.fieldSection[name] = section; });
    });
  }

  /* ---------------- Province → City → Barangay (PSGC) ---------------- */

  /** Fill a <select> with options, keeping its placeholder first. */
  #fillSelect(select, items, selected = '') {
    const placeholder = select.options[0];
    select.replaceChildren(placeholder);
    const list = [...items];
    // A saved value that is not in the data (older free-text draft) is kept, not lost.
    if (selected && !list.includes(selected)) list.unshift(selected);
    list.forEach((item) => select.add(new Option(item, item)));
    select.value = selected;
    select.disabled = list.length === 0;
  }

  #psgcLists(province, city) {
    const data = (typeof PSGC_DATA !== 'undefined' && PSGC_DATA) || {};
    return {
      provinces: Object.keys(data),
      cities: Object.keys(data[province] ?? {}),
      barangays: data[province]?.[city] ?? [],
    };
  }

  /** Apply province/city/barangay values, populating each level in order. */
  #setAddress({ province = '', city = '', barangay = '' } = {}) {
    const f = this.form.elements;
    const lists = this.#psgcLists(province, city);
    this.#fillSelect(f.address_province, lists.provinces, province);
    this.#fillSelect(f.address_city, province ? lists.cities : [], province ? city : '');
    this.#fillSelect(f.address_barangay, city ? lists.barangays : [], city ? barangay : '');
  }

  #bindAddressSelects() {
    const f = this.form.elements;
    const sync = (select) => select.dispatchEvent(new Event('change', { bubbles: true }));
    f.address_province.addEventListener('change', () => {
      const lists = this.#psgcLists(f.address_province.value, '');
      this.#fillSelect(f.address_city, lists.cities);
      this.#fillSelect(f.address_barangay, []);
      sync(f.address_city);      // keeps the builder/summary in step with the reset
    });
    f.address_city.addEventListener('change', () => {
      const lists = this.#psgcLists(f.address_province.value, f.address_city.value);
      this.#fillSelect(f.address_barangay, lists.barangays);
      sync(f.address_barangay);
    });
  }

  init() {
    this.#setAddress();
    this.#bindAddressSelects();
    const startStep = this.#restoreDraft();
    this.#bindEvents();
    if (startStep === 1 && !this.draft.load()?.fields) this.#prefillGradeFromLink();
    this.goToStep(startStep, { scroll: false });
  }

  /**
   * Public pages link here as enroll.html?grade=nursery (programs.html
   * "Enroll in …" buttons). Only used for a brand-new application, so it
   * never overwrites a saved draft.
   */
  #prefillGradeFromLink() {
    const grade = new URLSearchParams(window.location.search).get('grade');
    const select = this.form.elements.grade_level;
    const isOption = [...select.options].some((option) => option.value === grade && !option.disabled);
    if (!isOption) return;
    select.value = grade;
    // Goes through the normal change handler, so the BUILDER + OBSERVERS update.
    select.dispatchEvent(new Event('change', { bubbles: true }));
  }

  /* ---------------- Navigation ---------------- */

  goToStep(step, { scroll = true } = {}) {
    this.#currentStep = step;
    this.steps.forEach((section) => {
      section.hidden = Number(section.dataset.wizardStep) !== step;
    });

    // OBSERVER: this one call updates the stepper, chip and summary.
    this.builder.setCurrentStep(step);

    this.backBtn.querySelector('[data-label]').textContent = NAV_LABELS[step].back;
    this.nextBtn.querySelector('[data-label]').textContent = NAV_LABELS[step].next;
    this.nextBtn.hidden = step === TOTAL_STEPS;
    this.submitBtn.hidden = step !== TOTAL_STEPS;
    this.#hideAlert();
    this.#refreshNextButton();

    if (scroll) {
      window.scrollTo({ top: 0, behavior: 'smooth' });
      this.steps[step - 1].querySelector('[data-step-heading]')?.focus({ preventScroll: true });
    }
  }

  #handleNext() {
    if (this.#validateStep(this.#currentStep, { showErrors: true })) {
      this.goToStep(this.#currentStep + 1);
    } else {
      this.#showAlert('Please complete the highlighted fields before continuing.', 'error');
      this.#focusFirstError();
    }
  }

  #handleBack() {
    if (this.#currentStep === 1) {
      window.location.href = 'index.html'; // draft is already auto-saved
    } else {
      this.goToStep(this.#currentStep - 1);
    }
  }

  /* ---------------- Typing & files → Builder ---------------- */

  #bindEvents() {
    // Strip disallowed characters first (registered before the handler below,
    // so the builder/draft only ever sees clean values).
    this.form.addEventListener('input', (e) => {
      const sanitize = SANITIZERS[e.target.name];
      if (!sanitize || typeof e.target.value !== 'string') return;
      const before = e.target.value;
      const after = sanitize(before);
      if (after === before) return;
      const caret = e.target.selectionStart;
      e.target.value = after;
      if (caret !== null) {
        const pos = Math.max(0, caret - (before.length - after.length));
        e.target.setSelectionRange(pos, pos);
      }
    });

    // One delegated listener for every text/select/radio field.
    this.form.addEventListener('input', (e) => this.#handleFieldChange(e.target));
    this.form.addEventListener('change', (e) => {
      if (e.target.type === 'file') this.#handleFileInput(e.target);
      else this.#handleFieldChange(e.target);
    });

    // Validate a field when the parent leaves it (only if they typed something).
    this.form.addEventListener('focusout', (e) => {
      const { name, value } = e.target;
      if (FIELD_RULES[name] && value) this.#validateField(name, { showErrors: true });
    });

    // Drag & drop on each dropzone.
    this.form.querySelectorAll('[data-dropzone]').forEach((zone) => {
      zone.addEventListener('dragover', (e) => { e.preventDefault(); zone.classList.add('is-dragover'); });
      zone.addEventListener('dragleave', () => zone.classList.remove('is-dragover'));
      zone.addEventListener('drop', (e) => {
        e.preventDefault();
        zone.classList.remove('is-dragover');
        const key = zone.querySelector('input[type="file"]').name;
        this.#attachFile(key, e.dataTransfer.files[0]);
      });
    });

    // "Remove" buttons on attached files.
    this.form.querySelectorAll('[data-remove-doc]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.builder.removeDocument(btn.dataset.removeDoc);
        this.#refreshNextButton();
      });
    });

    this.nextBtn.addEventListener('click', () => this.#handleNext());
    this.backBtn.addEventListener('click', () => this.#handleBack());
    this.saveBtn.addEventListener('click', () => this.#saveDraftNow());
    this.form.addEventListener('submit', (e) => this.#handleSubmit(e));
  }

  #handleFieldChange(target) {
    const section = this.fieldSection[target.name];
    if (section) {
      this.#clearError(target.name);
      // BUILDER: e.g. builder.setStudentInfo({...}) — observers react.
      this.builder[SECTION_SETTERS[section]](this.#readSection(section));
    }
    if (target.name === 'declaration_confirmed') this.#clearError('declaration_confirmed');
    this.#refreshNextButton();
  }

  #handleFileInput(input) {
    this.#attachFile(input.name, input.files[0]);
    input.value = ''; // lets the parent pick the same file again later
  }

  #attachFile(key, file) {
    if (!file || !FILE_RULES[key]) return;

    // STRATEGY: run the type + size strategies for this document.
    const { valid, message } = FILE_RULES[key].validate(file);
    if (!valid) {
      this.#showError(key, message);
      return;
    }
    this.#clearError(key);
    this.builder.addDocument(key, file); // OBSERVER: badge + summary update
    this.#refreshNextButton();
  }

  #readSection(section) {
    const data = {};
    SECTION_FIELDS[section].forEach((name) => {
      const field = this.form.elements[name];
      // RadioNodeList (gender) also exposes .value = the checked option.
      data[name] = field ? String(field.value ?? '').trim() : '';
    });
    return data;
  }

  /* ---------------- Validation ---------------- */

  #validateStep(step, { showErrors }) {
    let isValid = true;

    STEP_SECTIONS[step].forEach((section) => {
      SECTION_FIELDS[section].forEach((name) => {
        if (FIELD_RULES[name] && !this.#validateField(name, { showErrors })) isValid = false;
      });
    });

    if (step === 3) {
      const { documents } = this.builder.getSnapshot();
      Object.entries(documents).forEach(([key, doc]) => {
        if (doc.required && !doc.attached) {
          isValid = false;
          if (showErrors) this.#showError(key, `${doc.label} is required.`);
        }
      });
    }

    if (step === 4) {
      const confirmed = this.form.elements.declaration_confirmed.checked;
      if (!confirmed) {
        isValid = false;
        if (showErrors) this.#showError('declaration_confirmed', 'Please confirm the declaration to submit.');
      }
    }

    return isValid;
  }

  #validateField(name, { showErrors }) {
    const { valid, message } = FIELD_RULES[name].validate(this.form.elements[name].value);
    if (showErrors) {
      if (valid) this.#clearError(name);
      else this.#showError(name, message);
    }
    return valid;
  }

  /** Grey "muted" Next button until the current step is complete (design state). */
  #refreshNextButton() {
    const ready = this.#validateStep(this.#currentStep, { showErrors: false });
    [this.nextBtn, this.submitBtn].forEach((btn) => btn.classList.toggle('is-muted', !ready));
    this.nextBtn.querySelector('img').src = ready ? ARROW_ICONS.ready : ARROW_ICONS.muted;
  }

  #showError(name, message) {
    const errorEl = document.getElementById(`${name}_error`);
    if (errorEl) errorEl.textContent = message;
    this.#fieldElementsFor(name).forEach((el) => {
      el.classList.add('is-invalid');
      el.setAttribute('aria-invalid', 'true');
    });
  }

  #clearError(name) {
    const errorEl = document.getElementById(`${name}_error`);
    if (errorEl) errorEl.textContent = '';
    this.#fieldElementsFor(name).forEach((el) => {
      el.classList.remove('is-invalid');
      el.removeAttribute('aria-invalid');
    });
  }

  #focusFirstError() {
    const invalid = this.steps[this.#currentStep - 1].querySelector('.is-invalid');
    if (!invalid) return;
    // Radio groups mark their wrapper; focus the first radio inside it.
    const target = invalid.matches('input, select, textarea') ? invalid : invalid.querySelector('input');
    target?.focus();
  }

  /** The element(s) that get the red border for a given field name. */
  #fieldElementsFor(name) {
    const group = this.form.querySelector(`[data-group="${name}"]`);
    if (group) return [group];
    const field = this.form.elements[name];
    return field && field.type !== 'file' ? [field] : [];
  }

  /* ---------------- Draft (SINGLETON) ---------------- */

  /** @returns {number} the step to open on page load */
  #restoreDraft() {
    const reference = this.draft.getReference();
    document.querySelectorAll('[data-reference]').forEach((el) => { el.textContent = `[Ref: ${reference}]`; });
    this.form.elements.draft_reference.value = reference;

    const saved = this.draft.load();
    if (!saved?.fields) return 1;

    // Put saved values back into the inputs.
    const ADDRESS = ['address_province', 'address_city', 'address_barangay'];
    Object.entries(saved.fields).forEach(([name, value]) => {
      if (ADDRESS.includes(name)) return; // restored below, level by level
      const field = this.form.elements[name];
      if (field) field.value = value; // works for radios too (RadioNodeList)
    });
    this.#setAddress({
      province: saved.fields.address_province ?? '',
      city: saved.fields.address_city ?? '',
      barangay: saved.fields.address_barangay ?? '',
    });

    const sections = {};
    Object.keys(SECTION_FIELDS).forEach((section) => { sections[section] = this.#readSection(section); });

    // Files can't be restored from storage, so reopen at Step 3 at the latest.
    const step = Math.min(saved.currentStep || 1, 3);
    this.builder.restore({ ...sections, currentStep: step });
    this.autoSave.showSavedTime(saved.savedAt ?? new Date().toISOString());
    return step;
  }

  #saveDraftNow() {
    const savedAt = this.draft.saveNow(this.builder.getFieldValues(), this.#currentStep);
    this.autoSave.showSavedTime(savedAt);
    this.#showAlert('Draft saved. You can come back and finish anytime on this device.', 'success');
  }

  /* ---------------- Submit (BUILDER.build → payment modal) ---------------- */

  /** "Proceed to Payment Options": validate, build, then open the payment modal. */
  #handleSubmit(event) {
    event.preventDefault();
    this.#hideAlert();

    // Re-check every step; jump to the first one with a problem.
    for (let step = 1; step <= TOTAL_STEPS; step += 1) {
      if (!this.#validateStep(step, { showErrors: true })) {
        if (step !== this.#currentStep) this.goToStep(step);
        this.#showAlert('Some required information is missing. Please review this step.', 'error');
        this.#focusFirstError();
        return;
      }
    }

    let application;
    try {
      application = this.builder.build(); // BUILDER: assemble the final product
    } catch (error) {
      this.#showAlert(error.message, 'error');
      return;
    }

    // The payment modal sends the application only when a method is confirmed.
    this.payment.open(this.#toEnrollee(application), {
      submitApplication: () => this.service.submit(this.form, application),
      onApplicationSubmitted: () => this.#markApplicationSubmitted(),
      onPaymentComplete: () => this.#markPaymentComplete(),
    });
  }

  /** Display data for the payment screens, e.g. "Juan A. Dela Cruz", "Kindergarten 1". */
  #toEnrollee({ reference, student, guardian, feeLevel }) {
    const optionText = (select, value) =>
      [...this.form.elements[select].options].find((o) => o.value === value)?.textContent.trim() ?? '';

    const middleInitial = student.middle_name ? ` ${student.middle_name.charAt(0).toUpperCase()}.` : '';
    const extension = student.name_extension && student.name_extension !== 'none'
      ? ` ${optionText('name_extension', student.name_extension)}` : '';

    return Object.freeze({
      applicationReference: toApplicationReference(reference),
      studentName: `${student.first_name}${middleInitial} ${student.last_name}${extension}`,
      gradeLabel: optionText('grade_level', student.grade_level),
      feeLevel, // 'preschool' | 'grade_school' — picks the fee column in the payment modal
      lrn: student.lrn,
      guardianName: guardian.primary_guardian_name,
      guardianContact: guardian.primary_guardian_contact,
      guardianEmail: guardian.primary_guardian_email,
    });
  }

  /** The enrollment is on the server → the local draft is no longer needed. */
  #markApplicationSubmitted() {
    this.draft.clear();
    this.saveBtn.disabled = true;
    this.backBtn.disabled = true;
    this.autoSave.statusEl.textContent = 'Application submitted • Payment pending';
  }

  /** Payment done → lock the wizard so nothing is submitted twice. */
  #markPaymentComplete() {
    this.submitBtn.disabled = true;
    this.autoSave.statusEl.textContent = 'Application submitted';
    this.#showAlert('Enrollment submitted. Track your application from the Parent Portal Dashboard.', 'success');
  }

  /* ---------------- Alert banner ---------------- */

  #showAlert(message, type) {
    this.alertBox.textContent = message;
    this.alertBox.className = `form-alert form-alert--${type}`;
    this.alertBox.hidden = false;
  }

  #hideAlert() {
    this.alertBox.hidden = true;
  }
}

/* ===========================================================================
 * Bootstrap — create the objects and connect the observers
 * ======================================================================== */
const form = document.getElementById('enrollment_form');

if (form) {
  const draft = DraftSessionManager.getInstance();                  // SINGLETON
  const builder = new EnrollmentApplicationBuilder(draft.getReference()); // BUILDER + SUBJECT

  // OBSERVER: subscribe each UI updater to the builder.
  const autoSaveObserver = new AutoSaveObserver(draft, document.getElementById('autosave_status'));
  builder.subscribe(new StepperObserver(
    document.getElementById('wizard_stepper'),
    document.getElementById('step_chip'),
    document.getElementById('portal_subtitle'),
  ));
  builder.subscribe(new DocumentBadgeObserver(form));
  builder.subscribe(new SummaryObserver(document.getElementById('summary_review')));
  builder.subscribe(autoSaveObserver);

  // STRATEGY (payments): the controller swaps Online / On-Site strategies.
  const payment = new PaymentFlowController({
    view: new PaymentView(document),
    service: new PaymentService(),
    draft, // same SINGLETON instance → saves the payment record for the dashboard
  });

  new EnrollmentWizardController({
    form,
    builder,
    draft,
    service: new EnrollmentService(),
    autoSaveObserver,
    payment,
  }).init();
}
