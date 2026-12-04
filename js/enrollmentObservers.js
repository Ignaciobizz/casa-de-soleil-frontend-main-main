/**
 * enrollmentObservers.js
 * ---------------------------------------------------------------------------
 * DESIGN PATTERN: OBSERVER — the concrete Observers
 *   Each class below subscribes to EnrollmentApplicationBuilder (the Subject,
 *   see enrollmentBuilder.js). They all share ONE method: update(event, snapshot).
 *   When the parent types or attaches a file, the builder calls notify() and
 *   these classes refresh their part of the page automatically.
 *
 * SOLID — SRP: one observer = one piece of UI.
 *   StepperObserver       → 4-step progress bar + "STEP 0X / 04" chip
 *   DocumentBadgeObserver → Step 3 "ATTACHED" badges and file chips
 *   SummaryObserver       → Step 4 Summary Review boxes
 *   AutoSaveObserver      → saves the draft and updates "Auto-Save Active"
 *
 * Security note: all user text is written with textContent (never innerHTML)
 *   so typed values can't inject HTML into the page.
 * ---------------------------------------------------------------------------
 */

import { EnrollmentEvents } from './enrollmentBuilder.js';

/* ---------- Small shared helpers ---------- */

/** 2516582 → "2.4 MB", 870400 → "850 KB" */
export function formatFileSize(bytes) {
  if (!bytes) return '';
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.round(bytes / 1024)} KB`;
}

/** Label text for a <select> value, read from the form's own <option>. */
function optionLabel(selectId, value) {
  const option = document.querySelector(`#${selectId} option[value="${CSS.escape(value)}"]`);
  return option && value ? option.textContent.trim() : '';
}

const ICONS = {
  attached: 'assets/icons/icon-badge-check.svg',
  notApplicable: 'assets/icons/icon-badge-na.svg',
};

/* ===========================================================================
 * 1. StepperObserver — progress bar, step chip, page subtitle
 * ======================================================================== */
export class StepperObserver {
  static SUBTITLES = {
    1: 'School Year 2026–2027 • Please fill in the details below to register your child.',
    2: 'School Year 2026–2027 • Please fill in the details below to register your child.',
    3: "School Year 2026–2027 • Upload clear scanned copies or digital photos of your child's documents.",
    4: 'School Year 2026–2027 • Please review all entered details and confirm your application prior to submission.',
  };

  constructor(stepperEl, stepChipEl, subtitleEl) {
    this.steps = [...stepperEl.querySelectorAll('[data-step]')];
    this.fill = stepperEl.querySelector('.stepper__fill');
    this.stepChip = stepChipEl;
    this.subtitle = subtitleEl;
  }

  update(event, { currentStep }) {
    if (event !== EnrollmentEvents.STEP_CHANGED && event !== EnrollmentEvents.DRAFT_RESTORED) return;

    const total = this.steps.length;

    this.steps.forEach((stepEl) => {
      const stepNumber = Number(stepEl.dataset.step);
      const isComplete = stepNumber < currentStep;
      const isActive = stepNumber === currentStep;

      stepEl.classList.toggle('is-complete', isComplete);
      stepEl.classList.toggle('is-active', isActive);
      if (isActive) stepEl.setAttribute('aria-current', 'step');
      else stepEl.removeAttribute('aria-current');

      // Swap the circle icon: check mark / active icon / idle icon.
      const icon = stepEl.querySelector('.stepper__icon');
      const key = isComplete ? 'iconDone' : isActive ? 'iconActive' : 'iconIdle';
      icon.src = stepEl.dataset[key];

      // Optional alternate caption for the active state (Step 4).
      const caption = stepEl.querySelector('.stepper__caption');
      if (stepEl.dataset.captionActive) {
        caption.textContent = isActive ? stepEl.dataset.captionActive : stepEl.dataset.captionIdle;
      }
    });

    // Progress line fills between the first and the current circle.
    this.fill.style.width = `${((currentStep - 1) / (total - 1)) * 100}%`;

    this.stepChip.textContent = `Step 0${currentStep} / 0${total}`;
    this.stepChip.classList.toggle('is-final', currentStep === total);
    this.subtitle.textContent = StepperObserver.SUBTITLES[currentStep];
  }
}

/* ===========================================================================
 * 2. DocumentBadgeObserver — Step 3 dropzone cards
 * ======================================================================== */
export class DocumentBadgeObserver {
  constructor(containerEl) {
    this.cards = [...containerEl.querySelectorAll('[data-doc-key]')];
  }

  update(event, { documents }) {
    if (event !== EnrollmentEvents.DOCUMENT_CHANGED && event !== EnrollmentEvents.DRAFT_RESTORED) return;

    this.cards.forEach((card) => {
      const doc = documents[card.dataset.docKey];
      const badge = card.querySelector('[data-doc-badge]');
      const badgeText = badge.querySelector('[data-badge-text]');
      const badgeIcon = badge.querySelector('[data-badge-icon]');
      const chip = card.querySelector('[data-file-chip]');

      card.classList.toggle('is-attached', doc.attached);
      badge.classList.toggle('doc-badge--attached', doc.attached);
      badgeIcon.hidden = !doc.attached;
      badgeText.textContent = doc.attached ? 'Attached' : badge.dataset.defaultText;

      chip.hidden = !doc.attached;
      chip.querySelector('[data-file-name]').textContent = doc.name;
      chip.querySelector('[data-file-size]').textContent = doc.attached ? `(${formatFileSize(doc.size)})` : '';
    });
  }
}

/* ===========================================================================
 * 3. SummaryObserver — Step 4 Summary Review
 * ======================================================================== */
export class SummaryObserver {
  constructor(summaryEl) {
    this.root = summaryEl;
  }

  update(event, snapshot) {
    // The summary shows everything, so it refreshes on EVERY event.
    this.#renderFields(snapshot);
    this.#renderDocuments(snapshot.documents);
  }

  #renderFields({ student: s, guardian: g, residence: r, emergency: e }) {
    const values = {
      student_full_name: this.#studentName(s),
      grade_level: optionLabel('grade_level', s.grade_level || ''),
      lrn: s.lrn || 'Not provided',
      date_of_birth: this.#formatDate(s.date_of_birth),
      age: s.date_of_birth ? `(Age: ${this.#age(s.date_of_birth)} yrs)` : '',
      gender: s.gender ? s.gender.charAt(0).toUpperCase() + s.gender.slice(1) : '',
      home_language: s.home_language,
      special_notes: s.special_notes || 'None',

      primary_guardian_name: g.primary_guardian_name,
      primary_guardian_occupation: g.primary_guardian_occupation ? `(${g.primary_guardian_occupation})` : '',
      primary_guardian_contact: g.primary_guardian_contact,
      primary_guardian_email: g.primary_guardian_email,
      secondary_guardian_name: g.secondary_guardian_name,
      secondary_guardian_occupation: g.secondary_guardian_occupation ? `(${g.secondary_guardian_occupation})` : '',
      secondary_guardian_contact: g.secondary_guardian_contact,
      secondary_guardian_email: g.secondary_guardian_email || 'Not provided',

      residential_address: [r.address_street, r.address_barangay, r.address_city, r.address_province]
        .filter(Boolean).join(', '),
      emergency_contact: this.#emergencyLine(e),
    };

    this.root.querySelectorAll('[data-summary]').forEach((el) => {
      const value = values[el.dataset.summary];
      el.textContent = value || (el.dataset.optional !== undefined ? '' : '—');
    });
  }

  #renderDocuments(documents) {
    this.root.querySelectorAll('[data-summary-doc]').forEach((row) => {
      const doc = documents[row.dataset.summaryDoc];
      const fileText = row.querySelector('[data-doc-file]');
      const sizeText = row.querySelector('[data-doc-size]');
      const status = row.querySelector('[data-doc-status]');

      let state;
      if (doc.attached) state = 'attached';
      else if (doc.required) state = 'missing';
      else state = 'na';

      fileText.textContent = doc.attached ? doc.name : row.dataset.emptyText;
      fileText.classList.toggle('is-empty', !doc.attached);
      sizeText.textContent = doc.attached ? `(${formatFileSize(doc.size)})` : '';

      status.className = `status-badge status-badge--${state}`;
      status.querySelector('img').src = state === 'attached' ? ICONS.attached : ICONS.notApplicable;
      status.querySelector('span').textContent =
        { attached: 'Attached', missing: 'Missing', na: 'Not Applicable' }[state];
    });
  }

  /* "DELA CRUZ, Juan A. Jr." */
  #studentName({ first_name, middle_name, last_name, name_extension }) {
    if (!first_name && !last_name) return '';
    const middleInitial = middle_name ? ` ${middle_name.trim().charAt(0).toUpperCase()}.` : '';
    const ext = name_extension && name_extension !== 'none' ? ` ${optionLabel('name_extension', name_extension)}` : '';
    return `${(last_name || '').toUpperCase()}, ${first_name || ''}${middleInitial}${ext}`;
  }

  #emergencyLine({ emergency_contact_name, emergency_contact_relationship, emergency_contact_number }) {
    if (!emergency_contact_name) return '';
    const relation = emergency_contact_relationship ? ` (${emergency_contact_relationship})` : '';
    const phone = emergency_contact_number ? ` • ${emergency_contact_number}` : '';
    return `${emergency_contact_name}${relation}${phone}`;
  }

  /* "2023-08-14" → "August 14, 2023" (parsed as local date, no timezone shift) */
  #formatDate(isoDate) {
    if (!isoDate) return '';
    const [y, m, d] = isoDate.split('-').map(Number);
    return new Date(y, m - 1, d).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
  }

  #age(isoDate) {
    const [y, m, d] = isoDate.split('-').map(Number);
    const today = new Date();
    let age = today.getFullYear() - y;
    const hadBirthday = today.getMonth() + 1 > m || (today.getMonth() + 1 === m && today.getDate() >= d);
    if (!hadBirthday) age -= 1;
    return Math.max(age, 0);
  }
}

/* ===========================================================================
 * 4. AutoSaveObserver — keeps the Singleton draft in sync
 * ======================================================================== */
export class AutoSaveObserver {
  /**
   * @param {import('./draftSingleton.js').DraftSessionManager} draftManager
   * @param {HTMLElement} statusEl - the "Unsubmitted session draft" line
   */
  constructor(draftManager, statusEl) {
    this.draft = draftManager;
    this.statusEl = statusEl;
  }

  update(event, { student, guardian, residence, emergency, currentStep }) {
    // Restoring a draft or attaching files doesn't change typed values.
    if (event === EnrollmentEvents.DRAFT_RESTORED || event === EnrollmentEvents.DOCUMENT_CHANGED) return;

    const fields = { ...student, ...guardian, ...residence, ...emergency };
    const hasTypedSomething = Object.values(fields).some((value) => value !== '');
    if (!hasTypedSomething) return; // nothing worth saving yet

    this.statusEl.textContent = 'Saving draft…';
    this.draft.scheduleSave(fields, currentStep, (savedAt) => this.showSavedTime(savedAt));
  }

  showSavedTime(isoTime) {
    const time = new Date(isoTime).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    this.statusEl.textContent = `Draft saved at ${time}`;
  }
}
