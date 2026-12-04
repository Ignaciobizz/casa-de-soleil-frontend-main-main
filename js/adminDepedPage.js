/**
 * adminDepedPage.js — DepEd Learner Record & LRN Clearinghouse (admin-deped.html)
 * ---------------------------------------------------------------------------
 * SOLID — SRP:
 *   LrnRules              → PURE: which LRN state an applicant is in
 *   LrnStatsObserver      → OBSERVER: the four stat cards
 *   LrnTableObserver      → OBSERVER: learner table + "Confirm Match" buttons
 *   AssignOptionsObserver → OBSERVER: keeps the learner <select> current
 *   DocumentDeskObserver  → OBSERVER: active-applicant summary + 3 document cards
 *   DocumentReviewDialog  → preview a document and approve it
 *   ApprovalModal         → "Document Approved & Verified" (approvalModal.js)
 *   LrnLookupController   → LRN search form
 *   LrnAssignController   → assign / clear form (Registrar action)
 *
 * DESIGN PATTERNS
 *   - OBSERVER: ApplicantRegistry → all widgets; clearing an LRN updates the
 *     stats, table and dropdown at once (and the parent's dashboard LRN).
 *   - STRATEGY: LRN format checked by PatternStrategy(/^\d{12}$/).
 * ---------------------------------------------------------------------------
 */

import { FieldValidator, RequiredStrategy, PatternStrategy } from './validators.js';
import { el, showToast, ApplicationStatus } from './applicationStatus.js';
import { paintBadge, getAdminContext, isFullyApproved, isDocApproved } from './applicantData.js';
import { FormFeedback } from './formFeedback.js';
import { DocumentPreview, DEPED_DOCUMENTS } from './documentPreview.js';
import { ApprovalModal } from './approvalModal.js';

/** Shown in the summary card when the registry has no applicants yet. */
const FALLBACK_APPLICANT = Object.freeze({
  name: 'DELA CRUZ, Juan A.', grade: 'Nursery', cohort: '(Morning Cohort)', lrn: '',
});

/** The DepEd LRN is exactly 12 digits. */
const LRN_RULE = new FieldValidator([
  new RequiredStrategy('Enter the 12-digit LRN.'),
  new PatternStrategy(/^\d{12}$/, 'An LRN has exactly 12 digits (numbers only).'),
]);

/* ===========================================================================
 * LrnRules — SRP: LRN state rules only
 * ======================================================================== */
const LrnState = Object.freeze({ CLEARED: 'cleared', PENDING: 'pending', MISSING: 'missing' });

class LrnRules {
  static stateOf(applicant) {
    if (applicant.lrnCleared && applicant.lrn) return LrnState.CLEARED;
    return applicant.lrn ? LrnState.PENDING : LrnState.MISSING;
  }

  static LOOKS = {
    [LrnState.CLEARED]: ['attached', 'Matched in LIS'],
    [LrnState.PENDING]: ['review', 'For Matching'],
    [LrnState.MISSING]: ['missing', 'No LRN'],
  };
}

/* ===========================================================================
 * Observers
 * ======================================================================== */
class LrnStatsObserver {
  constructor(root) {
    this.root = root;
  }

  update(event, { all }) {
    const count = (state) => all.filter((a) => LrnRules.stateOf(a) === state).length;
    const cleared = count(LrnState.CLEARED);
    this.#set('cleared', cleared);
    this.#set('pending', count(LrnState.PENDING));
    this.#set('missing', count(LrnState.MISSING));
    this.#set('rate', `${all.length ? Math.round((cleared / all.length) * 100) : 0}%`);
  }

  #set(key, value) {
    this.root.querySelector(`[data-stat="${key}"]`).textContent = value;
  }
}

class LrnTableObserver {
  /** @param {(id: string) => void} onAssign - prefill the assign form */
  constructor(tbody, registry, onAssign, onReview) {
    this.tbody = tbody;
    this.registry = registry;
    this.onAssign = onAssign;
    this.onReview = onReview;

    // Event delegation for the row buttons.
    tbody.addEventListener('click', (event) => {
      const button = event.target.closest('button[data-action]');
      if (!button) return;
      const applicant = this.registry.findById(button.dataset.id);
      if (!applicant) return;

      if (button.dataset.action === 'review') {
        this.onReview(applicant.id);
      } else if (button.dataset.action === 'confirm') {
        const { promoted } = this.registry.clearLrn(applicant.id, applicant.lrn);
        showToast(promoted
          ? `LRN matched — ${applicant.name} is now Verified & Enrolled`
          : `LRN ${applicant.lrn} matched for ${applicant.name}`, promoted ? 3200 : 2000);
      } else {
        this.onAssign(applicant.id);
      }
    });
  }

  update(event, { all }) {
    this.tbody.replaceChildren(...all.map((a) => this.#row(a)));
  }

  #row(applicant) {
    const state = LrnRules.stateOf(applicant);
    const [tone, label] = LrnRules.LOOKS[state];
    const tr = document.createElement('tr');

    const learner = el('td');
    learner.append(el('span', 'data-table__strong', applicant.name), el('span', 'data-table__sub', applicant.reference));

    const docs = el('td');
    const badge = el('span');
    paintBadge(badge, applicant.status);
    docs.append(badge);

    const lrnStatus = el('td');
    lrnStatus.append(el('span', `status-badge status-badge--${tone}`, label));

    const action = el('td', 'lrn-action-cell');
    const slots = el('div', 'lrn-actions');
    if (state === LrnState.PENDING) {
      slots.append(this.#button('confirm', applicant.id, 'Confirm Match', false, 'lrn-btn lrn-btn--primary'));
    } else if (state === LrnState.MISSING) {
      slots.append(this.#button('assign', applicant.id, 'Assign LRN', true, 'lrn-btn lrn-btn--assign'));
    } else {
      slots.append(el('span', 'lrn-btn lrn-btn--cleared', '✓ LIS Cleared'));
    }
    slots.append(this.#button('review', applicant.id, 'Review Docs', true, 'lrn-btn lrn-btn--review'));
    action.append(slots);

    tr.append(learner, el('td', '', applicant.grade), el('td', '', applicant.lrn || '—'), docs, lrnStatus, action);
    return tr;
  }

  #button(action, id, text, soft = false, extra = '') {
    const button = el('button', `btn-mini${soft ? ' btn-mini--soft' : ''} ${extra}`.trim(), text);
    button.type = 'button';
    button.dataset.action = action;
    button.dataset.id = id;
    return button;
  }
}

/** Keeps the "Learner" dropdown limited to learners whose LRN is not cleared. */
class AssignOptionsObserver {
  constructor(select) {
    this.select = select;
  }

  update(event, { all }) {
    const keep = this.select.value;
    const open = all.filter((a) => LrnRules.stateOf(a) !== LrnState.CLEARED);
    const placeholder = el('option', '', open.length ? 'Select a learner…' : 'All LRNs are cleared');
    placeholder.value = '';
    const options = open.map((a) => {
      const option = el('option', '', `${a.name} — ${a.lrn || 'no LRN'}`);
      option.value = a.id;
      return option;
    });
    this.select.replaceChildren(placeholder, ...options);
    if (open.some((a) => a.id === keep)) this.select.value = keep;
  }
}

/* ===========================================================================
 * DocumentDeskObserver — SRP: the active-applicant summary card and the three
 *   document cards. OBSERVER of the registry; also lets the table pick which
 *   learner is "active" via select(id).
 * ======================================================================== */
class DocumentDeskObserver {
  #all = [];
  #activeId = null;

  /**
   * @param {HTMLElement} root - [data-observer="document_desk"]
   * @param {(applicantId: string, docKey: string, trigger: HTMLElement) => void} onReview
   */
  constructor(root, onReview) {
    this.root = root;
    this.onReview = onReview;
    this.docsHost = root.querySelector('[data-desk="docs"]');

    // Event delegation for the three "View …" buttons.
    this.docsHost.addEventListener('click', (event) => {
      const button = event.target.closest('button[data-doc]');
      const active = this.#active();
      if (button && active) this.onReview(active.id, button.dataset.doc, button);
    });
  }

  update(event, { all }) {
    this.#all = all;
    this.#render();
  }

  /** Make a learner the active one (called from the table's "Review Docs"). */
  select(id) {
    this.#activeId = id;
    this.#render();
    this.root.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  /** Chosen learner → else the first one still awaiting approval → else the first. */
  #active() {
    return this.#all.find((a) => a.id === this.#activeId)
      ?? this.#all.find((a) => !isFullyApproved(a))
      ?? this.#all[0]
      ?? null;
  }

  #render() {
    const applicant = this.#active();
    const shown = applicant ?? FALLBACK_APPLICANT;
    const set = (key, value) => { this.root.querySelector(`[data-desk="${key}"]`).textContent = value; };

    set('name', shown.name);
    set('grade', shown.grade);
    set('cohort', shown.cohort);
    set('lrn', shown.lrn || 'No LRN yet');

    const approved = applicant ? (isFullyApproved(applicant) || DEPED_DOCUMENTS.every((d) => isDocApproved(applicant, d.key))) : false;
    const badge = this.root.querySelector('[data-desk="badge"]');
    badge.className = `applicant-badge applicant-badge--${approved ? 'verified' : 'pending'}`;
    badge.textContent = approved ? 'APPROVED / VERIFIED' : '⏳ PENDING REVIEW';

    this.docsHost.replaceChildren(...DEPED_DOCUMENTS.map((doc) => this.#card(doc, applicant)));
  }

  #card(doc, applicant) {
    const done = isDocApproved(applicant, doc.key);

    const badge = el('span', `applicant-badge applicant-badge--${done ? 'verified' : 'pending'}`,
      done ? '✓ Approved & Verified' : '⏳ Pending Review');

    const text = el('div', 'deped-doc__text');
    text.append(el('h3', 'deped-doc__title', doc.title), el('p', 'deped-doc__desc', doc.description));

    const button = el('button', 'btn btn--maroon deped-doc__button', doc.button);
    button.type = 'button';
    button.dataset.doc = doc.key;
    button.disabled = !applicant;

    const actions = el('div', 'deped-doc__actions');
    actions.append(badge, button);

    const row = el('article', 'deped-doc');
    row.append(text, actions);
    return row;
  }
}

/* ===========================================================================
 * DocumentReviewDialog — SRP: preview ONE document and approve it.
 *   Saving goes through registry.approveDocument(); the confirmation is the
 *   shared ApprovalModal (DIP: injected).
 * ======================================================================== */
class DocumentReviewDialog {
  #applicantId = null;
  #docKey = null;
  #trigger = null;

  constructor(modal, registry, approvalModal) {
    this.modal = modal;
    this.registry = registry;
    this.approvalModal = approvalModal;
    this.title = modal.querySelector('#doc_review_title');
    this.approveButton = modal.querySelector('[data-review="approve"]');
    this.preview = new DocumentPreview(
      modal.querySelector('[data-review="paper"]'),
      modal.querySelector('[data-review="doc_label"]'),
      modal.querySelector('[data-review="doc_file"]'),
    );
  }

  init() {
    const close = () => this.close();
    this.modal.querySelector('[data-review="close"]').addEventListener('click', close);
    this.modal.querySelector('[data-review="cancel"]').addEventListener('click', close);
    this.modal.addEventListener('click', (event) => { if (event.target === this.modal) this.close(); });
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && !this.modal.hidden) this.close();
    });
    this.approveButton.addEventListener('click', () => this.#approve());
  }

  open(applicantId, docKey, trigger) {
    const applicant = this.registry.findById(applicantId);
    const doc = DEPED_DOCUMENTS.find((d) => d.key === docKey);
    if (!applicant || !doc) return;

    this.#applicantId = applicantId;
    this.#docKey = docKey;
    this.#trigger = trigger ?? null;

    this.title.textContent = doc.title;
    this.modal.querySelector('[data-review="applicant"]').textContent =
      `${applicant.name} • ${applicant.reference}`;
    this.preview.render(docKey, applicant);

    const done = isDocApproved(applicant, docKey);
    const state = this.modal.querySelector('[data-review="doc_state"]');
    state.className = `status-badge status-badge--${done ? 'attached' : 'review'}`;
    state.textContent = done ? 'Approved & Verified' : 'Pending Review';
    this.approveButton.disabled = done;
    this.approveButton.textContent = done ? '✓ Already Approved' : 'Approve & Verify Document';

    this.modal.hidden = false;
    document.body.classList.add('has-modal');
    this.title.focus();
  }

  close() {
    if (this.modal.hidden) return;
    this.modal.hidden = true;
    document.body.classList.remove('has-modal');
    this.#trigger?.focus();
  }

  #approve() {
    const applicant = this.registry.findById(this.#applicantId);
    if (!applicant) return;

    const trigger = this.#trigger;
    const approvedAt = this.registry.approveDocument(applicant.id, this.#docKey, 'deped'); // saved to localStorage
    this.close();

    this.approvalModal.show({
      name: applicant.name,
      reference: applicant.reference,
      cohortLrn: `${applicant.grade} ${applicant.cohort} • ${applicant.lrn || 'LRN pending'}`,
      verifiedAt: approvedAt,
      trigger,
    });
  }
}

/* ===========================================================================
 * LrnLookupController — SRP: the LRN search form
 * ======================================================================== */
class LrnLookupController {
  /** @param {(id: string) => boolean} onLoad - hands a learner to the Assign & Clear form */
  constructor(form, registry, onLoad = () => false) {
    this.form = form;
    this.registry = registry;
    this.onLoad = onLoad;
    this.feedback = new FormFeedback(form);
    this.result = form.querySelector('[data-render="lookup_result"]');
  }

  init() {
    this.feedback.clearOnEdit('lrn_query');
    this.#idle();
    this.form.addEventListener('submit', (event) => {
      event.preventDefault();
      this.#idle();
      if (!this.feedback.check('lrn_query', LRN_RULE)) return;

      // BACKEND HOOK: query the real DepEd LIS here.
      const lrn = this.form.elements.lrn_query.value.trim();
      const match = this.registry.snapshot().all.find((a) => a.lrn === lrn);
      this.result.replaceChildren(match ? this.#found(match) : this.#missing());
    });
    this.result.addEventListener('click', (event) => {
      const button = event.target.closest('[data-load-clear]');
      if (button) this.onLoad(button.dataset.loadClear);
    });
  }

  #idle() {
    const panel = el('div', 'lis-result lis-result--idle');
    panel.append(
      el('span', 'lis-result__icon', 'ⓘ'),
      el('span', '', 'Enter a 12-digit DepEd LRN above to verify learner status in the LIS registry.'),
    );
    this.result.replaceChildren(panel);
  }

  #missing() {
    return el('div', 'lis-result lis-result--miss', 'No applicant record matched that 12-digit LRN.');
  }

  #found(match) {
    const cleared = LrnRules.stateOf(match) === LrnState.CLEARED;
    const niceName = match.name.toLowerCase().replace(/(^|[\s,.-])([a-zñ])/g, (m, a, b) => a + b.toUpperCase());
    const panel = el('div', 'lis-result lis-result--found');
    const info = el('div', 'lis-result__info');
    const nameRow = el('div', 'lis-result__name-row');
    nameRow.append(
      el('strong', 'lis-result__name', niceName),
      el('span', `status-badge status-badge--${cleared ? 'attached' : 'review'}`, cleared ? 'Matched in LIS' : 'For Matching'),
    );
    info.append(
      el('span', 'lis-result__eyebrow', '✓ LIS RECORD FOUND'),
      nameRow,
      el('span', 'lis-result__sub', `${match.grade} • Ref: ${match.reference}`),
    );
    panel.append(info);
    if (!cleared) {
      const load = el('button', 'lis-result__load', 'Load to Clear →');
      load.type = 'button';
      load.dataset.loadClear = match.id;
      panel.append(load);
    }
    return panel;
  }
}
/* ===========================================================================
 * LrnAssignController — SRP: the assign / clear form
 * ======================================================================== */
class LrnAssignController {
  constructor(form, alertEl, registry) {
    this.form = form;
    this.registry = registry;
    this.feedback = new FormFeedback(form, alertEl);
    this.rules = {
      applicant_id: new FieldValidator([new RequiredStrategy('Choose a learner.')]),
      assigned_lrn: LRN_RULE,
    };
  }

  init() {
    this.feedback.clearOnEdit('applicant_id', 'assigned_lrn');
    // Pre-fill the LRN field with the learner's existing number, if any.
    this.form.elements.applicant_id.addEventListener('change', () => {
      this.form.elements.assigned_lrn.value = this.registry.findById(this.form.elements.applicant_id.value)?.lrn ?? '';
    });
    this.form.addEventListener('submit', (event) => this.#submit(event));
  }


  /** Deep link (?learner=): select the learner in the dropdown without stealing the scroll position. */
  preselect(id) {
    const select = this.form.elements.applicant_id;
    select.value = id;
    if (select.value !== id) return; // learner's LRN already cleared → not in the dropdown
    this.form.elements.assigned_lrn.value = this.registry.findById(id)?.lrn ?? '';
  }

  /** Lookup result → \"Load to Clear →\": select + pre-fill, then flash this card's border. */
  loadFromLookup(id) {
    const select = this.form.elements.applicant_id;
    select.value = id;
    if (select.value !== id) return false;
    this.form.elements.assigned_lrn.value = this.registry.findById(id)?.lrn ?? '';
    const card = this.form.closest('.workspace');
    card?.classList.add('is-handoff');
    setTimeout(() => card?.classList.remove('is-handoff'), 1600);
    this.form.elements.assigned_lrn.focus({ preventScroll: true });
    return true;
  }

  /** Called from a table row's "Assign LRN" button. */
  prefill(id) {
    this.form.elements.applicant_id.value = id;
    this.form.elements.assigned_lrn.value = this.registry.findById(id)?.lrn ?? '';
    this.form.scrollIntoView({ behavior: 'smooth', block: 'center' });
    this.form.elements.assigned_lrn.focus({ preventScroll: true });
  }

  #submit(event) {
    event.preventDefault();
    this.feedback.hideAlert();
    const okLearner = this.feedback.check('applicant_id', this.rules.applicant_id);
    const okLrn = this.feedback.check('assigned_lrn', this.rules.assigned_lrn);
    if (!okLearner || !okLrn) {
      this.feedback.focusFirstInvalid();
      return;
    }

    const id = this.form.elements.applicant_id.value;
    const lrn = this.form.elements.assigned_lrn.value.trim();
    // Business rule: one LRN belongs to one learner only.
    const duplicate = this.registry.snapshot().all.find((a) => a.lrn === lrn && a.id !== id);
    if (duplicate) {
      this.feedback.showAlert(`LRN ${lrn} already belongs to ${duplicate.name}.`);
      return;
    }

    const name = this.registry.findById(id)?.name;
    // Saves the LRN; if all 3 Audit Desk documents are already approved, the learner is
    // promoted to Verified & Enrolled automatically (enrollment gate lives in the registry).
    const { promoted } = this.registry.clearLrn(id, lrn);
    this.form.reset();
    if (promoted) {
      this.feedback.showAlert(`✓ LRN ${lrn} cleared for ${name}. All 3 Audit Desk documents are verified — ${name} is now Verified & Enrolled (Officially Enrolled).`, 'success');
      showToast(`${name} is now Officially Enrolled`, 3200);
    } else {
      this.feedback.showAlert(`LRN ${lrn} cleared for ${name}.`, 'success');
      showToast('LRN saved and cleared');
    }
  }
}

/* ---------- Bootstrap ---------- */
const { registry } = getAdminContext();

const assignController = new LrnAssignController(
  document.getElementById('lrn_assignment_form'),
  document.getElementById('lrn_assignment_alert'),
  registry,
);

const approvalModal = new ApprovalModal();
const reviewDialog = new DocumentReviewDialog(document.getElementById('doc_review_modal'), registry, approvalModal);
reviewDialog.init();

const deskObserver = new DocumentDeskObserver(
  document.querySelector('[data-observer="document_desk"]'),
  (applicantId, docKey, trigger) => reviewDialog.open(applicantId, docKey, trigger),
);

registry.subscribe(new LrnStatsObserver(document.querySelector('[data-observer="lrn_stats"]')));
registry.subscribe(deskObserver);
registry.subscribe(new LrnTableObserver(
  document.querySelector('[data-observer="lrn_table"]'),
  registry,
  (id) => assignController.prefill(id),
  (id) => deskObserver.select(id),
));
registry.subscribe(new AssignOptionsObserver(document.getElementById('applicant_id')));

assignController.init();
new LrnLookupController(document.getElementById('lrn_lookup_form'), registry, (id) => assignController.loadFromLookup(id)).init();
registry.load();

// Deep link from the record modal / Audit Desk: admin-deped.html?learner=<id or reference>
const learnerParam = new URLSearchParams(window.location.search).get('learner')?.trim().toLowerCase();
if (learnerParam) {
  const target = registry.snapshot().all.find((a) => a.id.toLowerCase() === learnerParam || a.reference.toLowerCase() === learnerParam);
  if (target) {
    deskObserver.select(target.id);          // top verification card
    assignController.preselect(target.id);   // "Assign & Clear LRN" dropdown
  }
}
