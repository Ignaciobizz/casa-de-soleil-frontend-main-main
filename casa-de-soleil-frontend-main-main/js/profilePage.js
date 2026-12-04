/**
 * profilePage.js — My Profile (profile.html)
 * ---------------------------------------------------------------------------
 * SOLID — SRP:
 *   ProfileStore      → saves / loads the guardian contact details
 *   ProfileView       → fills the read-only student details
 *   ProfileController → loads the form, validates, saves
 *
 * DESIGN PATTERNS
 *   - STRATEGY: every field has a FieldValidator built from validators.js
 *     strategies (Required, Email, PhoneNumber, MinLength). Changing a rule
 *     = swapping a strategy; the controller code stays the same.
 *   - SINGLETON: SessionManager (login e-mail), DraftSessionManager (via
 *     getParentContext) for the student data.
 *   - INHERITANCE: ProfileStore extends KeyedRecordStore.
 * ---------------------------------------------------------------------------
 */

import {
  FieldValidator,
  RequiredStrategy,
  EmailStrategy,
  MinLengthStrategy,
  PhoneNumberStrategy,
} from './validators.js';
import { KeyedRecordStore, formatDate, showToast } from './applicationStatus.js';
import { getParentContext } from './parentData.js';
import { SessionManager } from './session.js';
import { FormFeedback } from './formFeedback.js';

/** All editable field names (same as the <form> names = DB columns). */
const FIELDS = [
  'guardian_full_name', 'contact_email', 'mobile_number', 'alternate_number',
  'home_address', 'emergency_contact_name', 'emergency_contact_relationship', 'emergency_contact_number',
];

/* ===========================================================================
 * ProfileStore — SRP: persistence only
 * ======================================================================== */
class ProfileStore extends KeyedRecordStore {
  constructor() {
    super('cds_parent_profile');
  }
}

/* ===========================================================================
 * ProfileView — SRP: read-only student details
 * ======================================================================== */
class ProfileView {
  render(model, loginEmail) {
    const values = {
      student_name: model.studentName,
      cohort: model.cohort,
      lrn: model.lrn,
      application_reference: model.applicationReference,
      classroom: model.classroom,
      login_email: loginEmail,
    };
    document.querySelectorAll('[data-field]').forEach((node) => {
      if (values[node.dataset.field]) node.textContent = values[node.dataset.field];
    });
  }
}

/* ===========================================================================
 * ProfileController — SRP: the editable contact form
 * ======================================================================== */
class ProfileController {
  constructor(form, alertEl, { store, reference, defaults, savedLabel }) {
    this.form = form;
    this.feedback = new FormFeedback(form, alertEl);
    this.store = store;
    this.reference = reference;
    this.defaults = defaults;
    this.savedLabel = savedLabel;

    const phone = new PhoneNumberStrategy();
    // STRATEGY PATTERN: one validator (list of strategies) per field.
    this.rules = {
      guardian_full_name: new FieldValidator([new RequiredStrategy('Full name is required.'), new MinLengthStrategy(3)]),
      contact_email: new FieldValidator([new RequiredStrategy('E-mail is required.'), new EmailStrategy()]),
      mobile_number: new FieldValidator([new RequiredStrategy('Mobile number is required.'), phone]),
      alternate_number: new FieldValidator([phone], { optional: true }),
      home_address: new FieldValidator([new RequiredStrategy('Home address is required.'), new MinLengthStrategy(10, 'Please enter the complete address.')]),
      emergency_contact_name: new FieldValidator([new RequiredStrategy('Emergency contact name is required.')]),
      emergency_contact_relationship: new FieldValidator([new RequiredStrategy('Choose the relationship.')]),
      emergency_contact_number: new FieldValidator([new RequiredStrategy('Emergency number is required.'), phone]),
    };
  }

  init() {
    this.#fill();
    this.feedback.clearOnEdit(...FIELDS);
    this.form.addEventListener('submit', (event) => this.#save(event));
    // "Discard Changes" → back to the last saved values.
    this.form.addEventListener('reset', (event) => {
      event.preventDefault();
      FIELDS.forEach((name) => this.feedback.clear(name));
      this.feedback.hideAlert();
      this.#fill();
    });
  }

  #fill() {
    const saved = this.store.get(this.reference) ?? {};
    const values = { ...this.defaults, ...saved };
    FIELDS.forEach((name) => { this.form.elements[name].value = values[name] ?? ''; });
    this.savedLabel.textContent = saved.updated_at ? `Last saved ${formatDate(saved.updated_at)}` : 'Not yet edited';
  }

  #save(event) {
    event.preventDefault();
    this.feedback.hideAlert();

    // Validate every field (no short-circuit) so all errors show at once.
    const results = FIELDS.map((name) => this.feedback.check(name, this.rules[name]));
    if (results.includes(false)) {
      this.feedback.showAlert('Please correct the highlighted fields.');
      this.feedback.focusFirstInvalid();
      return;
    }

    // BACKEND HOOK: fetch('api/update-profile.php', { method: 'POST', body: new FormData(this.form) })
    const data = Object.fromEntries(FIELDS.map((name) => [name, this.form.elements[name].value.trim()]));
    const saved = this.store.put(this.reference, data);
    this.savedLabel.textContent = `Last saved ${formatDate(saved.updated_at)}`;
    this.feedback.showAlert('Your contact details were saved.', 'success');
    showToast('Profile updated');
  }
}

/* ---------- Bootstrap ---------- */
const { model } = getParentContext();
const loginEmail = SessionManager.getInstance().current()?.email ?? model.guardianEmail;

new ProfileView().render(model, loginEmail);

new ProfileController(
  document.getElementById('profile_form'),
  document.getElementById('profile_alert'),
  {
    store: new ProfileStore(),
    reference: model.applicationReference,
    defaults: { guardian_full_name: model.guardianName, contact_email: loginEmail },
    savedLabel: document.querySelector('[data-field="last_saved"]'),
  },
).init();
