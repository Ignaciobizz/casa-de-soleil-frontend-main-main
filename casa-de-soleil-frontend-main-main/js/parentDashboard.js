/**
 * parentDashboard.js — Parent Portal Dashboard (dashboard.html)
 * ---------------------------------------------------------------------------
 * SOLID — SINGLE RESPONSIBILITY PRINCIPLE (SRP): each class has ONE job.
 *   1. DashboardView         → writes the one-time data (names, payment)
 *   2. Observers (one per widget):
 *        EnrollBadgeObserver   → big status badge (shared, from parentData.js)
 *        StatusAlertObserver   → red / amber alert banner
 *        MetricsObserver       → Documents + DepEd LRN metric boxes
 *        SubtitleObserver      → welcome subtitle wording
 *        DemoSwitcherObserver  → keeps the Demo State radios in sync
 *   3. DemoStateController   → turns radio clicks into setStatus() calls
 *   Data + the Subject come from parentData.js (shared by all parent pages).
 *
 * DESIGN PATTERNS USED HERE
 *   - SINGLETON: DraftSessionManager (inside getParentContext()) is the only
 *     way to read the payment record saved by enroll.html.
 *   - OBSERVER: ParentStatusState (Subject) → many observers. One status
 *     change updates every widget, so the three demo states need only ONE
 *     HTML file.
 *
 * SOLID — DEPENDENCY INVERSION (DIP): classes receive their DOM elements and
 *   state through the constructor, so each can be tested or reused.
 *
 * Security: user-entered text is always written with textContent.
 * ---------------------------------------------------------------------------
 */

import { ApplicationStatus, isValidStatus, showToast } from './applicationStatus.js';
import { ParentEvents, EnrollBadgeObserver, getParentContext } from './parentData.js';

/* ===========================================================================
 * 1. DashboardView — SRP: one-time rendering of static data
 * ======================================================================== */
class DashboardView {
  constructor(root) {
    this.root = root;
  }

  render(model) {
    this.#setAll('guardian_name', model.guardianName);
    this.#setAll('student_name', model.studentName);
    this.#setAll('cohort', model.cohort);
    this.#setAll('application_reference', model.applicationReference);
    this.#setAll('classroom', model.classroom);
    this.#setAll('lrn', model.lrn);

    this.#renderCta(model.hasDraft);
    this.#renderPayment(model.payment);
  }

  /** "Start New Enrollment" vs "Continue Draft" (both open enroll.html). */
  #renderCta(hasDraft) {
    const cta = this.root.getElementById('enrollment_cta');
    cta.textContent = hasDraft ? 'Continue Draft' : 'Start New Enrollment';
    cta.title = hasDraft
      ? 'Resume the unsubmitted application saved on this device'
      : 'Begin a new enrollment application';
  }

  #renderPayment(payment) {
    const note = this.root.querySelector('[data-field="payment_note"]');

    if (!payment) {
      // Keep the Figma sample text in the tuition box; explain the empty strip.
      note.textContent = 'No payment has been submitted on this device yet. Complete the enrollment form to see your payment details here.';
      note.hidden = false;
      return;
    }

    this.#setAll('payment_plan', payment.plan);
    this.#setAll('payment_method', payment.method);
    this.#setAll('payment_status', payment.status);
    this.#setAll('remaining_balance', payment.balance);
    this.#setAll('reference_number', payment.referenceNumber);
    this.#setAll('tuition_pill', payment.pill.label);

    const pill = this.root.getElementById('tuition_pill');
    pill.className = `metric-pill${payment.pill.tone ? ` metric-pill--${payment.pill.tone}` : ''}`;

    note.textContent = payment.note;
    note.hidden = !payment.note;
  }

  /** Same value can appear in several places (e.g. guardian name). */
  #setAll(field, value) {
    this.root.querySelectorAll(`[data-field="${field}"]`).forEach((el) => {
      el.textContent = value;
    });
  }
}

/* ===========================================================================
 * 2. Concrete Observers — each owns ONE widget and implements update()
 * ======================================================================== */

/** Alert banner above the student card (hidden when verified). */
class StatusAlertObserver {
  static VIEWS = {
    [ApplicationStatus.PENDING]: {
      modifier: 'status-alert--pending',
      icon: '◷',
      title: 'Your application is being reviewed by the Registrar',
      text: 'We are matching your documents with DepEd records. This usually takes 1–3 school days. No action is needed right now.',
      showAction: false,
    },
    [ApplicationStatus.RESUBMIT]: {
      modifier: '',
      icon: '!',
      title: 'Action required: please resubmit a requirement',
      text: 'The Registrar could not verify one of your uploaded documents. Please upload a clearer copy so we can complete your enrollment.',
      showAction: true,
    },
  };

  constructor(alertEl) {
    this.alert = alertEl;
    this.icon = alertEl.querySelector('[data-alert="icon"]');
    this.title = alertEl.querySelector('[data-alert="title"]');
    this.text = alertEl.querySelector('[data-alert="text"]');
    this.action = alertEl.querySelector('[data-alert="action"]');
  }

  update(event, { status, remarks }) {
    if (event !== ParentEvents.STATUS_CHANGED) return;
    const view = StatusAlertObserver.VIEWS[status];

    this.alert.hidden = !view;
    if (!view) return;

    this.alert.className = `status-alert ${view.modifier}`.trim();
    this.icon.textContent = view.icon;
    this.title.textContent = view.title;
    // Show the registrar's own note when one was written on admin.html.
    this.text.textContent = remarks ? `Registrar's note: ${remarks}` : view.text;
    this.action.hidden = !view.showAction;
  }
}

/** Documents + DepEd LRN metric boxes. */
class MetricsObserver {
  static DOCUMENTS = {
    [ApplicationStatus.VERIFIED]: { value: '3/3 Verified', pill: 'Complete', tone: '', alert: false },
    [ApplicationStatus.PENDING]: { value: '3/3 Submitted', pill: 'Pending', tone: 'pending', alert: false },
    [ApplicationStatus.RESUBMIT]: { value: '2/3 Verified', pill: 'Action Required', tone: 'danger', alert: true },
  };

  static LRN = {
    [ApplicationStatus.VERIFIED]: { pill: 'Valid', tone: '' },
    [ApplicationStatus.PENDING]: { pill: 'Pending', tone: 'pending' },
    [ApplicationStatus.RESUBMIT]: { pill: 'Pending', tone: 'pending' },
  };

  constructor(documentsBox, lrnBox) {
    this.documentsBox = documentsBox;
    this.lrnBox = lrnBox;
  }

  update(event, { status }) {
    if (event !== ParentEvents.STATUS_CHANGED) return;

    const docs = MetricsObserver.DOCUMENTS[status];
    this.documentsBox.classList.toggle('is-alert', docs.alert);
    this.documentsBox.querySelector('[data-metric="value"]').textContent = docs.value;
    this.#setPill(this.documentsBox, docs);

    this.#setPill(this.lrnBox, MetricsObserver.LRN[status]);
  }

  #setPill(box, { pill, tone }) {
    const pillEl = box.querySelector('[data-metric="pill"]');
    pillEl.className = `metric-pill${tone ? ` metric-pill--${tone}` : ''}`;
    pillEl.querySelector('[data-metric="pill_label"]').textContent = pill;
  }
}

/** Welcome subtitle wording ("official enrollment" vs "application"). */
class SubtitleObserver {
  constructor(subtitleEl) {
    this.subtitle = subtitleEl;
  }

  update(event, { status }) {
    if (event !== ParentEvents.STATUS_CHANGED) return;
    this.subtitle.textContent = status === ApplicationStatus.VERIFIED
      ? "Here is your child's official enrollment summary for Academic Year 2026–2027."
      : "Here is your child's application summary for Academic Year 2026–2027.";
  }
}

/** Keeps the Demo State radios matching the real state (e.g. after an admin change). */
class DemoSwitcherObserver {
  constructor(form) {
    this.form = form;
  }

  update(event, { status }) {
    if (event !== ParentEvents.STATUS_CHANGED) return;
    const radio = this.form.querySelector(`input[name="demo_state"][value="${status}"]`);
    if (radio) radio.checked = true;
  }
}

/* ===========================================================================
 * 3. DemoStateController — SRP: user input → state change
 * ======================================================================== */
class DemoStateController {
  /** Short names accepted in the URL: dashboard.html?state=resubmit */
  static URL_ALIASES = {
    pending: ApplicationStatus.PENDING,
    resubmit: ApplicationStatus.RESUBMIT,
    verified: ApplicationStatus.VERIFIED,
  };

  constructor(form, state) {
    this.form = form;
    this.state = state;
  }

  init() {
    this.form.addEventListener('change', (event) => {
      if (event.target.name === 'demo_state') this.state.setStatus(event.target.value);
    });
    // The switcher never submits anywhere.
    this.form.addEventListener('submit', (event) => event.preventDefault());

    const fromUrl = new URLSearchParams(window.location.search).get('state');
    const status = DemoStateController.URL_ALIASES[fromUrl] ?? fromUrl;
    if (isValidStatus(status)) this.state.setStatus(status);
  }
}

/* ===========================================================================
 * Bootstrap — wire everything together (Composition Root)
 * ======================================================================== */
const { model, state } = getParentContext(); // FACTORY (shared with portalShell.js)

new DashboardView(document).render(model);

const demoForm = document.getElementById('demo_state_form');

// OBSERVER PATTERN: register every widget with the Subject.
state.subscribe(new EnrollBadgeObserver(document.querySelector('[data-observer="badge"]')));
state.subscribe(new StatusAlertObserver(document.querySelector('[data-observer="alert"]')));
state.subscribe(new MetricsObserver(
  document.querySelector('[data-observer="metric_documents"]'),
  document.querySelector('[data-observer="metric_lrn"]'),
));
state.subscribe(new SubtitleObserver(document.querySelector('[data-observer="subtitle"]')));
state.subscribe(new DemoSwitcherObserver(demoForm));

state.broadcast();
new DemoStateController(demoForm, state).init();

// Copy-to-clipboard for the reference pill.
document.getElementById('copy_reference').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(model.applicationReference);
    showToast('Reference number copied');
  } catch {
    showToast('Copy not allowed — please select the text manually');
  }
});
