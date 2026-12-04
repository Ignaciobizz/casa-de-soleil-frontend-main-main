/**
 * adminRecordsPage.js — Application Records / Admissions Stage Tracking
 * (admin-records.html)
 * ---------------------------------------------------------------------------
 * SOLID — SRP:
 *   PipelineStages        → PURE rules: which column an applicant belongs to
 *   RecordsTableObserver  → OBSERVER: draws the stage tabs + applicant table
 *   FilterController      → shared (applicantData.js): search + grade filter
 *
 * OPEN/CLOSED: adding another stage tab = one new entry in PipelineStages.LIST;
 *   the table code does not change.
 *
 * Each "View Details" button links to admin.html?open=<id>, which opens that applicant's
 * Full Student Record modal directly (enrolled learners get a "View COR" button instead).
 * ---------------------------------------------------------------------------
 */

import { ApplicationStatus, el } from './applicationStatus.js';
import { DocumentViewer, AuditDeskModal } from './documentPreview.js';
import {
  TuitionStatus,
  paintBadge,
  getAdminContext,
  FilterController,
} from './applicantData.js';

/* ===========================================================================
 * PipelineStages — SRP: stage rules only (no DOM)
 * ======================================================================== */
class PipelineStages {
  /** Order = left-to-right tabs. `match` decides membership. */
  static LIST = [
    { key: 'all', title: 'All Applicants', match: () => true },
    {
      key: 'intake',
      title: 'Initial Intake',
      match: (a) => a.status === ApplicationStatus.PENDING && a.tuition === TuitionStatus.UNPAID,
    },
    {
      key: 'review',
      title: 'Document Review',
      match: (a) =>
        (a.status === ApplicationStatus.PENDING && a.tuition !== TuitionStatus.UNPAID)
        || a.status === ApplicationStatus.RESUBMIT,
    },
    {
      key: 'enrolled',
      title: 'Verified & Enrolled',
      match: (a) => a.status === ApplicationStatus.VERIFIED,
    },
  ];

  static byKey(key) {
    return PipelineStages.LIST.find((s) => s.key === key) ?? PipelineStages.LIST[0];
  }
}

/** The three requirements shown on every Document Review card (SRP: data only). */
const REQUIREMENTS = Object.freeze([
  { key: 'psa', title: 'PSA Birth Certificate', detail: 'SECPA Original Copy • 1.8 MB' },
  { key: 'health', title: 'Health Clearance', detail: 'Pediatrician Sign-off • 1.2 MB' },
  { key: 'photo', title: '2×2 Studio Photo', detail: 'White Background • 2.4 MB' },
]);

/* ===========================================================================
 * RecordsTableObserver — OBSERVER: stage tabs + applicant table
 * ======================================================================== */
class RecordsTableObserver {
  #expanded = new Set(); // applicant ids whose requirements drawer is open (collapsed by default)

  constructor(tabsEl, cardsEl, totalEl, viewer, auditDesk) {
    this.viewer = viewer;
    this.auditDesk = auditDesk;
    this.tabs = tabsEl;
    this.cards = cardsEl;
    this.total = totalEl;
    this.activeKey = PipelineStages.LIST[0].key;
    this.last = null;

    cardsEl.addEventListener('click', (event) => {
      // "View COR" opens the print-ready Certificate of Registration.
      const cor = event.target.closest('[data-cor]');
      const enrolled = cor && this.last?.all.find((a) => a.id === cor.dataset.cor);
      if (enrolled) { this.viewer.open('cor', enrolled, cor); return; }

      // "Audit Desk →" opens the interactive 3-tab document verification modal.
      const audit = event.target.closest('[data-audit-open]');
      if (audit) { this.auditDesk.open(audit.dataset.auditOpen, audit); return; }

      // Collapsible "SUBMITTED REQUIREMENTS STATUS" section.
      const toggle = event.target.closest('[data-reqs-toggle]');
      if (toggle) {
        const id = toggle.dataset.reqsToggle;
        const open = !this.#expanded.has(id);
        if (open) this.#expanded.add(id); else this.#expanded.delete(id);
        this.#setReqsOpen(toggle, open);
      }
    });

    tabsEl.addEventListener('click', (event) => {
      const tab = event.target.closest('[data-stage]');
      if (!tab) return;
      this.activeKey = tab.dataset.stage;
      if (this.last) this.#render(this.last);
    });
  }

  update(event, state) {
    this.last = state;
    this.total.textContent = `${state.all.length} application${state.all.length === 1 ? '' : 's'}`;
    this.#render(state);
  }

  #render({ visible }) {
    this.tabs.replaceChildren(...PipelineStages.LIST.map((stage) => this.#tab(stage, visible)));
    const rows = visible.filter(PipelineStages.byKey(this.activeKey).match);
    if (!rows.length) {
      this.cards.replaceChildren(el('p', 'records-table__empty', 'No applicants in this stage.'));
      return;
    }
    this.cards.replaceChildren(...rows.map((a) => this.#cardRow(a)));
  }

  #tab(stage, visible) {
    const active = stage.key === this.activeKey;
    const tab = el('button', `stage-tab${active ? ' is-active' : ''}`);
    tab.type = 'button';
    tab.setAttribute('role', 'tab');
    tab.setAttribute('aria-selected', String(active));
    tab.dataset.stage = stage.key;
    tab.append(el('span', '', stage.title), el('span', 'stage-tab__count', String(visible.filter(stage.match).length)));
    return tab;
  }

  /** Document Review card — full-width row with the requirements status + "Audit Desk →". */
  #cardRow(applicant) {
    const resubmit = applicant.status === ApplicationStatus.RESUBMIT;

    const avatar = el('span', 'student-cell__avatar review-card__avatar', (applicant.name.replace(/[^A-Za-z ]/g, '').trim()[0] || '?').toUpperCase());
    avatar.setAttribute('aria-hidden', 'true');
    const enrolled = applicant.status === ApplicationStatus.VERIFIED;
    const pill = el('span', `review-card__pill${resubmit ? ' is-resubmit' : ''}${enrolled ? ' is-enrolled' : ''}`, enrolled ? '✓ ENROLLED' : resubmit ? `⚠️ ACTION REQUIRED: RESUBMIT ${applicant.flaggedDoc.code.toUpperCase()}` : (applicant.awaitingLrn ? '⏳ AWAITING DEPED LRN' : '⏳ PENDING AUDIT DESK REVIEW'));
    const nameRow = el('div', 'review-card__name-row');
    nameRow.append(el('strong', 'review-card__name', applicant.name.toUpperCase()), pill);
    const text = el('div', 'review-card__text');
    text.append(nameRow, el('p', 'review-card__sub', `${applicant.grade} • Ref: ${applicant.reference} • DepEd LRN: ${applicant.lrn || '—'}`));
    const open = el('button', 'review-card__action', enrolled ? '🖨️ View COR' : 'Audit Desk →');
    open.type = 'button';
    if (enrolled) {
      open.dataset.cor = applicant.id;
      open.setAttribute('aria-label', `View Certificate of Registration of ${applicant.name}`);
    } else {
      open.dataset.auditOpen = applicant.id;
      open.setAttribute('aria-label', `Open Audit Desk for ${applicant.name}`);
    }
    const top = el('div', 'review-card__top');
    top.append(avatar, text, open);

    const panelId = `reqs_${applicant.id}`;
    const toggle = el('button', 'review-card__toggle');
    toggle.type = 'button';
    toggle.dataset.reqsToggle = applicant.id;
    toggle.setAttribute('aria-controls', panelId);
    toggle.append(el('span', '', `SUBMITTED REQUIREMENTS STATUS (${applicant.grade.toUpperCase()} INTAKE)`), el('span', 'review-card__chevron', '⌄'));

    const reqs = el('ul', 'review-card__reqs');
    reqs.id = panelId;
    REQUIREMENTS.forEach((req) => {
      const flagged = resubmit && applicant.flaggedDoc.key === req.key;
      const li = el('li', `req-box${flagged ? ' is-flagged' : ''}`);
      const info = el('div', 'req-box__info');
      info.append(el('strong', 'req-box__title', req.title), el('span', 'req-box__detail', req.detail));
      li.append(info, flagged ? el('span', 'req-box__flag', '⚠️ Flagged') : el('span', 'req-box__status', '✓ Attached'));
      reqs.append(li);
    });
    this.#setReqsOpen(toggle, this.#expanded.has(applicant.id), reqs); // collapsed by default

    const card = el('div', 'review-card');
    card.append(top, toggle, reqs);
    return card;
  }

  #setReqsOpen(toggle, open, panel = document.getElementById(toggle.getAttribute('aria-controls'))) {
    toggle.setAttribute('aria-expanded', String(open));
    toggle.classList.toggle('is-open', open);
    if (panel) panel.hidden = !open;
  }
}

/* ---------- Bootstrap ---------- */
const { registry } = getAdminContext();
const repository = registry.repository;
const auditDesk = new AuditDeskModal(registry);
registry.subscribe(new RecordsTableObserver(
  document.querySelector('[data-observer="tabs"]'),
  document.querySelector('[data-observer="cards"]'),
  document.querySelector('[data-render="total"]'),
  new DocumentViewer(),
  auditDesk,
));
registry.subscribe(auditDesk);
const filterForm = document.getElementById('records_filter_form');
if (filterForm) new FilterController(filterForm, registry).init();

// Seed records render immediately (never an empty page) ...
registry.load();
// ... then live Supabase applicants replace them when the table returns rows.
const refreshRemote = () => repository.loadRemote().then((count) => { if (count) registry.load(); });
refreshRemote();
// Re-sync with the shared (Supabase) state on every tab switch.
document.querySelector('[data-observer="tabs"]').addEventListener('click', refreshRemote);
