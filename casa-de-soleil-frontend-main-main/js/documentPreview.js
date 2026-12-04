/**
 * documentPreview.js — shared "scanned document" renderer + document catalogue
 * ---------------------------------------------------------------------------
 * Used by admin.html (Audit Desk modal) and admin-deped.html (DepEd Document
 * Desk review dialog).
 *
 * SOLID — SRP:   DocumentPreview ONLY draws a simulated scan into a <div>.
 *                DocumentViewer ONLY shows the full-screen, print-ready COR /
 *                Official Payment Slip (window.print() = Print / Download PDF).
 * SOLID — OCP:   a new document type = one new entry in DOCS + one builder.
 *                No existing code changes.
 * ---------------------------------------------------------------------------
 */

import { ApplicationStatus, el, formatDate, showToast } from './applicationStatus.js';
import { formatPeso, paymentSchedule } from './paymentStrategy.js';

/** The three documents reviewed on the DepEd Document Desk (admin-deped.html). */
export const DEPED_DOCUMENTS = Object.freeze([
  {
    key: 'psa',
    title: 'PSA Birth Certificate (SECPA)',
    description: 'Philippine Statistics Authority Security Paper with QR Barcode',
    button: 'View PSA PDF',
    icon: 'assets/icons/icon-doc-psa.svg',
  },
  {
    key: 'form137',
    title: "Form 137 / SF10 (Learner's Permanent Academic Record)",
    description: 'Permanent record / DepEd Nursery exemption applied',
    button: 'View Record',
    icon: 'assets/icons/icon-doc-form137.svg',
  },
  {
    key: 'eccd',
    title: 'Early Childhood Care & Development (ECCD) Checklist',
    description: 'Developmental milestone assessment checklist',
    button: 'View Checklist',
    icon: 'assets/icons/icon-checklist.svg',
  },
]);

export class DocumentPreview {
  static DOCS = {
    psa: { label: 'PSA Birth Certificate', file: 'psa_birth_certificate.pdf' },
    health: { label: 'Health / Medical Certificate', file: 'medical_certificate.pdf' },
    photo: { label: '2x2 Studio ID Photo', file: '2x2_id_photo.jpg' },
    form137: { label: 'Form 137 / SF10', file: 'form137_sf10.pdf' },
    eccd: { label: 'ECCD Checklist', file: 'eccd_checklist.pdf' },
  };

  constructor(paperEl, labelEl, fileEl) {
    this.paper = paperEl;
    this.label = labelEl;
    this.file = fileEl;
  }

  render(docKey, applicant) {
    const doc = DocumentPreview.DOCS[docKey];
    this.label.textContent = doc.label;
    this.file.textContent = doc.file;

    const builders = {
      psa: () => this.#sheet('Philippine Statistics Authority • Republic of the Philippines', 'Certificate of Live Birth', [
        ['Name of Child', applicant.name], ['Sex', applicant.sex],
        ['Date of Birth', formatDate(applicant.birthDate)], ['Place of Birth', applicant.birthPlace],
        ['Mother', applicant.mother], ['Father', applicant.father],
      ], 'Civil Registrar Seal • SECPA'),
      health: () => this.#sheet('Barangay Health Center • Medical Clearance', 'Medical Certificate', [
        ['Patient', applicant.name], ['Date of Birth', formatDate(applicant.birthDate)],
        ['Immunization', 'Complete (EPI)'], ['Assessment', 'Physically fit for school'],
        ['Examined On', formatDate(applicant.submittedAt)], ['Physician', 'Dr. R. Mendoza, MD'],
      ], 'PRC Lic. No. 0123456'),
      photo: () => this.#photoSheet(applicant),
      form137: () => this.#sheet('Department of Education • Learner Information System', "Learner's Permanent Academic Record", [
        ['Learner', applicant.name], ['LRN', applicant.lrn || 'For DepEd assignment'],
        ['Grade Level', applicant.grade], ['School Year', '2026–2027'],
        ['Previous School', 'None — DepEd Nursery exemption applied'], ['Eligibility', 'Admitted for enrollment'],
      ], 'School ID 410312 • SF10'),
      eccd: () => this.#sheet('Early Childhood Care & Development Council', 'ECCD Developmental Checklist', [
        ['Child', applicant.name], ['Date of Birth', formatDate(applicant.birthDate)],
        ['Gross Motor', 'Age-appropriate'], ['Fine Motor', 'Age-appropriate'],
        ['Language', 'Age-appropriate'], ['Socio-emotional', 'Age-appropriate'],
      ], 'Milestone assessment • ECCD'),
    };

    this.paper.replaceChildren(...builders[docKey]());
  }

  #sheet(agency, title, rows, sealText) {
    const agencyEl = el('p', 'doc-paper__agency', agency);
    const titleEl = el('p', 'doc-paper__title', title);
    const grid = el('dl', 'doc-paper__grid');
    rows.forEach(([term, value]) => {
      const item = document.createElement('div');
      item.append(el('dt', '', term), el('dd', '', value || '—'));
      grid.append(item);
    });
    const seal = el('div', 'doc-paper__seal');
    seal.append(el('span', '', sealText), el('span', 'doc-paper__barcode'));
    return [agencyEl, titleEl, grid, seal];
  }

  #photoSheet(applicant) {
    const frame = el('div', 'student-avatar doc-paper__photo');
    const icon = document.createElement('img');
    icon.src = 'assets/icons/icon-dash-avatar.svg';
    icon.alt = '';
    icon.width = 56;
    icon.height = 56;
    frame.append(icon);
    return [
      el('p', 'doc-paper__agency', 'Studio Photo Upload • White Background'),
      frame,
      el('p', 'doc-paper__title', applicant.name),
      el('p', 'text-center', '2 x 2 in • Name tag below photo'),
    ];
  }
}

/* ===========================================================================
 * DocumentViewer — full-screen, print-ready COR + Official Payment Slip
 *   (SRP: layout + viewer chrome only; it never saves anything.)
 *   Every value is written with textContent (never innerHTML).
 * ======================================================================== */
const SCHOOL = Object.freeze({ name: 'Casa De Soleil Child Development Center, Inc.', id: '410312', campus: 'Marilao Campus, Bulacan', sy: 'SY 2026–2027' });

const SUBJECTS = Object.freeze({
  early: ['Language & Literacy', 'Numeracy & Early Math', 'Science & Environment', 'Values Formation', 'Music, Arts & Movement', 'Physical Development'],
  grade: ['English', 'Filipino', 'Mathematics', 'Science', 'Araling Panlipunan', 'MAPEH', 'Edukasyon sa Pagpapakatao'],
});

/** Official Receipt no. of the first posted payment (derived from the reference for the demo learners). */
export function orNumberFor(a) {
  return a.receipts?.[0]?.or_number || `OR-2026-${(a.reference.match(/\d{4}/g)?.pop() ?? '0001')}`;
}

/**
 * Temporary portal password in the Figma format "CDS-2026-8942": year + trailing digits of the
 * reference (same rule paymentStrategy.js uses when the payment is issued). The real password is
 * never stored, so the slip shows an explicit one only if the record carries it.
 */
export function temporaryPasswordFor(a) {
  if (a.temporaryPassword) return a.temporaryPassword;
  const groups = a.reference.match(/\d+/g) ?? [];
  const year = groups.find((g) => g.length === 4) ?? '2026';
  const digits = [...groups].reverse().find((g) => g.length >= 4) ?? groups.at(-1) ?? '00000';
  return `CDS-${year}-${digits}`;
}

export class DocumentViewer {
  static ZOOM = [0.6, 0.75, 0.9, 1, 1.15, 1.3];
  #root = null;
  #paper = null;
  #zoomLabel = null;
  #nameEl = null;
  #zoomIndex = 3;
  #trigger = null;
  #onKey = (event) => { if (event.key === 'Escape') this.close(); };

  /** @param {'cor'|'slip'} kind  @param {object} applicant (registry applicant) */
  open(kind, applicant, trigger = null) {
    this.#build();
    this.#trigger = trigger;
    const isCor = kind === 'cor';
    const slug = applicant.reference.replace(/[^A-Za-z0-9-]/g, '');
    this.#nameEl.textContent = isCor ? `COR_${slug}.pdf` : `Official_Payment_Slip_${slug}.pdf`;
    this.#paper.replaceChildren(...(isCor ? this.#cor(applicant) : this.#slip(applicant)));
    document.title = isCor ? `COR ${slug}` : `Payment Slip ${slug}`; // suggested PDF file name
    this.#zoomIndex = 3;
    this.#applyZoom();
    this.#root.hidden = false;
    document.body.classList.add('has-modal', 'has-docviewer');
    document.addEventListener('keydown', this.#onKey);
    this.#root.querySelector('[data-docv="back"]').focus();
  }

  close() {
    if (!this.#root || this.#root.hidden) return;
    this.#root.hidden = true;
    document.body.classList.remove('has-docviewer');
    // The record modal underneath may still be open — keep its scroll lock.
    if (!document.querySelector('.modal:not([hidden])')) document.body.classList.remove('has-modal');
    document.removeEventListener('keydown', this.#onKey);
    document.title = this.#originalTitle;
    this.#trigger?.focus?.();
  }

  #originalTitle = document.title;

  /* ---------------- chrome ---------------- */

  #build() {
    if (this.#root) return;
    const button = (cls, text, attr) => {
      const b = el('button', cls, text);
      b.type = 'button';
      b.dataset.docv = attr;
      return b;
    };
    const back = button('docv__back', '← Back to Application', 'back');
    this.#nameEl = el('span', 'docv__file');
    const verified = el('span', 'docv__verified', '● Official Verified');
    const left = el('div', 'docv__group');
    left.append(back, this.#nameEl, verified);

    const minus = button('docv__zoom-btn', '−', 'zoom-out');
    minus.setAttribute('aria-label', 'Zoom out');
    const plus = button('docv__zoom-btn', '+', 'zoom-in');
    plus.setAttribute('aria-label', 'Zoom in');
    this.#zoomLabel = el('span', 'docv__zoom-level', '100%');
    this.#zoomLabel.setAttribute('aria-live', 'polite');
    const zoom = el('div', 'docv__zoom');
    zoom.append(minus, this.#zoomLabel, plus);

    const print = button('docv__print', '🖨️ Print Document', 'print');
    const download = button('docv__download', '📥 Download PDF', 'download');
    const right = el('div', 'docv__group');
    right.append(zoom, print, download);

    const bar = el('header', 'docv__bar');
    bar.append(left, right);

    this.#paper = el('article', 'docv__paper');
    const stage = el('div', 'docv__stage');
    stage.append(this.#paper);

    const root = el('div', 'docv');
    root.hidden = true;
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-modal', 'true');
    root.setAttribute('aria-label', 'Print-ready document viewer');
    root.append(bar, stage);

    root.addEventListener('click', (event) => {
      const action = event.target.closest('[data-docv]')?.dataset.docv;
      if (action === 'back') this.close();
      else if (action === 'zoom-in') this.#zoom(1);
      else if (action === 'zoom-out') this.#zoom(-1);
      else if (action === 'print' || action === 'download') window.print(); // "Save as PDF" in the print dialog
      const copy = event.target.closest('[data-copy]');
      if (copy) this.#copy(copy);
    });
    document.body.append(root);
    this.#root = root;
  }

  #zoom(step) {
    this.#zoomIndex = Math.min(DocumentViewer.ZOOM.length - 1, Math.max(0, this.#zoomIndex + step));
    this.#applyZoom();
  }

  #applyZoom() {
    const scale = DocumentViewer.ZOOM[this.#zoomIndex];
    this.#paper.style.setProperty('--docv-scale', String(scale));
    this.#zoomLabel.textContent = `${Math.round(scale * 100)}%`;
  }

  async #copy(button) {
    const original = button.textContent;
    try {
      await navigator.clipboard.writeText(button.dataset.copy);
      button.textContent = '✓ Copied!';
      button.classList.add('is-copied');
    } catch {
      button.textContent = 'Press Ctrl+C';
    }
    setTimeout(() => { button.textContent = original; button.classList.remove('is-copied'); }, 1500);
  }

  /* ---------------- shared paper pieces ---------------- */

  #letterhead(title, subtitle) {
    const logo = document.createElement('img');
    logo.src = 'assets/casa-de-soleil-logo.png'; // same file as the portal navbar (portalShell.js)
    logo.alt = 'Casa De Soleil logo';
    logo.className = 'sheet__logo';
    const badge = el('span', 'sheet__logo-badge');
    badge.append(logo);
    const text = el('div');
    text.append(el('p', 'sheet__school', SCHOOL.name), el('p', 'sheet__campus', `${SCHOOL.campus} • DepEd-recognized`));
    const brand = el('div', 'sheet__brand');
    brand.append(badge, text);
    const heading = el('div', 'sheet__heading');
    heading.append(el('p', 'sheet__title', title), el('p', 'sheet__subtitle', subtitle));
    const head = el('header', 'sheet__head');
    head.append(brand, heading);
    return head;
  }

  #metaStrip(items) {
    const strip = el('dl', 'sheet__meta');
    items.forEach(([term, value]) => {
      const cell = el('div');
      cell.append(el('dt', '', term), el('dd', '', value || '—'));
      strip.append(cell);
    });
    return strip;
  }

  #section(title, rows, cols = 2) {
    const wrap = el('section', 'sheet__section');
    wrap.append(el('h3', 'sheet__section-title', title));
    const grid = el('dl', `sheet__grid sheet__grid--${cols}`);
    rows.forEach(([term, value, mono]) => {
      const cell = el('div');
      cell.append(el('dt', '', term), el('dd', mono ? 'is-mono' : '', value || '—'));
      grid.append(cell);
    });
    wrap.append(grid);
    return wrap;
  }

  #footer(applicant, lead) {
    const seal = el('div', 'sheet__stamp');
    seal.append(el('span', 'sheet__stamp-icon', '✓'), el('span', '', 'VERIFIED'), el('small', '', SCHOOL.sy));
    const text = el('div');
    text.append(
      el('p', 'sheet__foot-lead', lead),
      el('p', 'sheet__foot-note', `Electronically verified by the Casa De Soleil Registrar on ${formatDate(new Date().toISOString())}. Ref ${applicant.reference}. No signature required.`),
    );
    const foot = el('footer', 'sheet__foot');
    foot.append(text, seal);
    return foot;
  }

  /* ---------------- Certificate of Registration ---------------- */

  #cor(a) {
    const isGrade = a.grade === 'Grade School';
    const afternoon = /afternoon/i.test(a.cohort);
    const time = afternoon ? '1:00 PM – 4:30 PM' : '8:00 AM – 11:30 AM';
    const subjects = isGrade ? SUBJECTS.grade : SUBJECTS.early;

    const table = el('table', 'sheet__table');
    const head = document.createElement('tr');
    ['Code', 'Subject / Learning Area', 'Schedule', 'Status'].forEach((h) => head.append(el('th', '', h)));
    const thead = document.createElement('thead');
    thead.append(head);
    const tbody = document.createElement('tbody');
    subjects.forEach((subject, i) => {
      const tr = document.createElement('tr');
      const code = `${isGrade ? 'GS' : 'EC'}-${String(i + 1).padStart(2, '0')}`;
      tr.append(el('td', 'is-mono', code), el('td', '', subject), el('td', '', `Mon – Fri • ${time}`), el('td', 'is-ok', '✓ Cleared'));
      tbody.append(tr);
    });
    table.append(thead, tbody);

    const subjectsSection = el('section', 'sheet__section');
    subjectsSection.append(el('h3', 'sheet__section-title', 'Cleared Subjects & Class Schedule'), table);

    return [
      this.#letterhead('Certificate of Registration', 'Official proof of enrollment'),
      this.#metaStrip([['School ID', SCHOOL.id], ['School Year', SCHOOL.sy], ['Registration No.', a.reference], ['Date Issued', formatDate(a.statusUpdatedAt || new Date().toISOString())]]),
      this.#section('Learner Information', [
        ['Learner Name', a.name], ['DepEd LRN', a.lrn || 'For DepEd assignment', true],
        ['Birthdate', formatDate(a.birthDate)], ['Sex', a.sex],
        ['Parent / Guardian', a.guardian], ['Contact', a.mobile],
      ]),
      this.#section('Enrollment Details', [
        ['Grade Level', a.grade], ['Cohort', a.cohort.replace(/[()]/g, '')],
        ['Enrollment Status', 'Officially Enrolled'], ['Tuition Status', a.balance <= 0 ? 'Fully Settled' : 'Installment Active'],
      ]),
      subjectsSection,
      this.#footer(a, 'This certifies that the learner above is officially enrolled at Casa De Soleil for the stated school year.'),
    ];
  }

  /* ---------------- Official Payment / Order Slip ---------------- */

  #slip(a) {
    const orNumber = orNumberFor(a);
    const cleared = a.amountPaid > 0;

    const status = el('div', 'slip__status');
    status.append(
      el('span', `slip__badge${cleared ? '' : ' is-pending'}`, cleared ? '● CLEARED / POSTED' : '● AWAITING PAYMENT'),
      el('span', 'slip__or', `OFFICIAL RECEIPT NO. ${cleared ? orNumber : '—'}`),
    );

    const credentials = this.#credentials(a);
    const billing = this.#billing(a);
    const guide = this.#guide();

    return [
      this.#letterhead('Official Payment / Order Slip', 'Enrollment billing & receipt'),
      this.#metaStrip([['School ID', SCHOOL.id], ['School Year', SCHOOL.sy], ['Reference', a.reference], ['Learner', a.name]]),
      status,
      credentials,
      billing,
      guide,
      this.#footer(a, 'Present this slip at the Cashier for any installment payment.'),
    ];
  }

  #credentials(a) {
    const section = el('section', 'sheet__section slip__creds');
    section.append(el('h3', 'sheet__section-title', '🔑 Parent Portal Login Credentials (Issued Upon Payment)'));
    const box = (label, value, copyable) => {
      const wrap = el('div', 'slip__cred');
      const text = el('div');
      text.append(el('span', 'slip__cred-label', label), el('span', 'slip__cred-value is-mono', value));
      wrap.append(text);
      if (copyable) {
        const copy = el('button', 'copy-btn', '📋 Copy');
        copy.type = 'button';
        copy.dataset.copy = value;
        wrap.append(copy);
      }
      return wrap;
    };
    const username = a.portalUsername || a.email;
    const row = el('div', 'slip__cred-row');
    row.append(
      box('Portal Email / Username', username && username !== '—' ? username : 'Issued after payment', Boolean(username && username !== '—')),
      box('Temporary Password', temporaryPasswordFor(a), true),
    );
    section.append(row, el('p', 'slip__note', 'Use these credentials for the first Parent Portal login. The parent must change the temporary password after signing in.'));
    return section;
  }

  #billing(a) {
    const section = el('section', 'sheet__section');
    section.append(el('h3', 'sheet__section-title', 'Billing Summary & Installment Schedule'));
    const plan = a.assessment?.planLabel ?? String(a.plan ?? '—');
    section.append(this.#kv([
      ['Total Assessment', formatPeso(a.netTuition)],
      ['Amount Paid / Downpayment', formatPeso(a.amountPaid)],
      ['Remaining Balance', formatPeso(a.balance)],
      ['Selected Plan', plan],
    ]));

    const table = el('table', 'sheet__table');
    const head = document.createElement('tr');
    ['Installment', 'Due Date', 'Amount', 'Status'].forEach((h) => head.append(el('th', '', h)));
    const thead = document.createElement('thead');
    thead.append(head);
    const tbody = document.createElement('tbody');
    const addRow = (term, due, amount, paid) => {
      const tr = document.createElement('tr');
      tr.append(el('td', '', term), el('td', '', due), el('td', '', formatPeso(amount)), el('td', paid ? 'is-ok' : '', paid ? '✓ Paid' : 'Pending'));
      tbody.append(tr);
    };
    if (a.assessment) {
      let credit = Math.round(a.amountPaid * 100) / 100;
      const upon = a.assessment.uponEnrollment;
      addRow('Upon Enrollment', 'At enrollment', upon, credit >= upon);
      credit = Math.max(0, credit - upon);
      paymentSchedule(a.assessment).forEach((r) => {
        const paid = credit + 0.001 >= r.amount;
        if (paid) credit -= r.amount;
        addRow(r.term, r.due, r.amount, paid);
      });
    } else {
      addRow('Full assessment', '—', a.netTuition, a.balance <= 0);
    }
    table.append(thead, tbody);
    section.append(table);
    if (a.assessment?.scheduleNote) section.append(el('p', 'slip__note', a.assessment.scheduleNote));
    return section;
  }

  #kv(rows) {
    const grid = el('dl', 'sheet__grid sheet__grid--4');
    rows.forEach(([term, value]) => {
      const cell = el('div');
      cell.append(el('dt', '', term), el('dd', '', value));
      grid.append(cell);
    });
    return grid;
  }

  #guide() {
    const section = el('section', 'sheet__section');
    section.append(el('h3', 'sheet__section-title', 'How the Installment Process Works'));
    const steps = [
      ['1. Pay at the Cashier', 'Bring this slip on or before each due date and pay the exact installment amount.'],
      ['2. Receive your OR', 'Every payment is posted to your ledger and an Official Receipt (OR) is issued.'],
      ['3. Track in the Portal', 'Log in to the Parent Portal to see your balance and the next due date.'],
    ];
    const grid = el('div', 'slip__guide');
    steps.forEach(([title, body]) => {
      const card = el('div', 'slip__guide-step');
      card.append(el('strong', '', title), el('p', '', body));
      grid.append(card);
    });
    section.append(grid);
    return section;
  }
}

/* ===========================================================================
 * AuditDeskModal — "AUDIT DESK • DOCUMENT REVIEW" (3-tab verification)
 *   Used by admin.html (Full Student Record → "Open Audit Desk →") and
 *   admin-records.html (Document Review cards → "Audit Desk →").
 *
 *   SRP: the modal owns its own DOM + per-session checklist state; every
 *        persisted change goes through the registry (DIP):
 *          registry.approveDocument()  → localStorage (DocumentReviewStore)
 *          registry.updateStatus()     → localStorage (ApplicationStatusStore)
 *   OBSERVER: subscribe it to the registry so it redraws on any change.
 *   Security: every value is written with textContent (never innerHTML).
 * ======================================================================== */
export const AUDIT_DOCS = Object.freeze([
  {
    key: 'psa',
    tab: 'PSA Birth Certificate',
    size: '1.8 MB',
    fileStem: 'SECPA_PSA',
    ext: 'pdf',
    scan: 'Page 1 of 1 • High-Res Scan 300 DPI',
    uploaded: 'Uploaded Copy • 1.8 MB • PSA SECPA Stock',
    crossRef: 'DepEd LIS Cross-Reference Verified • Score: 98% Match',
    checks: ['Legal Name & Birthdate', 'SECPA Security Texture & Serial No.', 'Official Barcode Legibility'],
  },
  {
    key: 'health',
    tab: 'Health Clearance',
    size: '1.2 MB',
    fileStem: 'HEALTH_CLEARANCE',
    ext: 'pdf',
    scan: 'Page 1 of 1 • High-Res Scan 300 DPI',
    uploaded: 'Uploaded Copy • 1.2 MB • Pediatrician Sign-off',
    crossRef: 'Clinic Letterhead & License No. Cross-Checked',
    checks: [
      'Child Immunization Record Complete',
      'Attending Physician Signature & License No. Visible',
      'Physical & Health Fitness Clearance Provided',
    ],
  },
  {
    key: 'photo',
    tab: '2×2 Studio Photo',
    size: '2.4 MB',
    fileStem: 'ID_PHOTO',
    ext: 'jpg',
    scan: '2 × 2 in • 600 × 600 px • JPEG',
    uploaded: 'Uploaded Photo • 2.4 MB • White Background',
    crossRef: 'Portrait Framing Auto-Check • Face Detected',
    checks: ['Plain White Background Quality', 'Learner Headshot Framing & Lighting', 'Student Full Name Tag Attached'],
  },
]);

export class AuditDeskModal {
  static ZOOM = [50, 75, 100, 125, 150, 200];

  #registry;
  #root = null;
  #ui = {};
  #id = null;
  #tab = 0;
  #checks = {};
  #zoom = 2;
  #rotation = 0;
  #notice = '';
  #noticeTimer = 0;
  #trigger = null;
  #onKey = (event) => { if (event.key === 'Escape') this.close(); };

  /** @param {import('./applicantData.js').ApplicantRegistry} registry */
  constructor(registry) {
    this.#registry = registry;
  }

  /** True while the Audit Desk is on screen (other modals ignore Escape then). */
  get isOpen() {
    return Boolean(this.#root) && !this.#root.hidden;
  }

  open(id, trigger = null) {
    const applicant = this.#registry.findById(id);
    if (!applicant) return;
    this.#build();
    this.#id = id;
    this.#trigger = trigger;
    // A flagged learner opens on the flagged document; otherwise on the first unapproved one.
    const flaggedKey = applicant.status === ApplicationStatus.RESUBMIT ? applicant.flaggedDoc?.key : null;
    const flaggedIndex = AUDIT_DOCS.findIndex((d) => d.key === flaggedKey);
    this.#tab = flaggedIndex >= 0
      ? flaggedIndex
      : Math.max(0, AUDIT_DOCS.findIndex((d) => !this.#isApproved(applicant, d.key)));
    this.#checks = Object.fromEntries(AUDIT_DOCS.map((d) => [d.key, d.checks.map(() => false)]));
    this.#zoom = 2;
    this.#rotation = 0;
    this.#notice = '';
    this.#ui.remarks.value = applicant.status === ApplicationStatus.RESUBMIT ? applicant.auditRemarks : (applicant.remarks || '');
    this.#renderAll();
    this.#root.hidden = false;
    document.body.classList.add('has-modal', 'has-auditdesk');
    document.addEventListener('keydown', this.#onKey);
    this.#ui.title.focus();
  }

  close() {
    if (!this.isOpen) return;
    this.#root.hidden = true;
    this.#root.classList.remove('is-expanded');
    clearTimeout(this.#noticeTimer);
    document.body.classList.remove('has-auditdesk');
    if (!document.querySelector('.modal:not([hidden])')) document.body.classList.remove('has-modal');
    document.removeEventListener('keydown', this.#onKey);
    this.#id = null;
    this.#trigger?.focus?.();
  }

  /** OBSERVER: stay in sync with registry changes (e.g. another tab). */
  update(event, snapshot) {
    if (!this.isOpen || !this.#id) return;
    if (snapshot?.changedId && snapshot.changedId !== this.#id) return;
    const applicant = this.#registry.findById(this.#id);
    if (!applicant) return;
    if (applicant.status === ApplicationStatus.VERIFIED) { this.close(); return; }
    this.#renderHeader(applicant);
    this.#renderTabs(applicant);
    this.#syncChecklist(applicant);
  }

  /* ---------------- state helpers ---------------- */

  #applicant() { return this.#registry.findById(this.#id); }

  #isApproved(applicant, key) {
    // Verified & Enrolled, or the DepEd desk already approved all 3 documents -> every tab is verified.
    return applicant.status === ApplicationStatus.VERIFIED || Boolean(applicant.docReview?.[key])
      || ['psa', 'form137', 'eccd'].every((k) => applicant.docReview?.[k]);
  }

  #doc() { return AUDIT_DOCS[this.#tab]; }

  #lastName(applicant) {
    return applicant.name.split(',')[0].trim().toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_|_$/g, '') || 'STUDENT';
  }

  #fileName(applicant, doc) { return `${doc.fileStem}_${this.#lastName(applicant)}.${doc.ext}`; }

  /* ---------------- DOM construction (once) ---------------- */

  #build() {
    if (this.#root) return;
    const button = (cls, text, action, label) => {
      const b = el('button', cls, text);
      b.type = 'button';
      b.dataset.ad = action;
      if (label) b.setAttribute('aria-label', label);
      return b;
    };
    const u = this.#ui;

    // Header (dark maroon)
    u.title = el('h2', 'auditdesk__title');
    u.title.id = 'auditdesk_title';
    u.title.tabIndex = -1;
    const icon = el('span', 'auditdesk__icon', '🛡️');
    icon.setAttribute('aria-hidden', 'true');
    const headRow = el('div', 'auditdesk__heading');
    headRow.append(icon, u.title, el('span', 'auditdesk__live', 'INSPECTION ACTIVE'));
    u.subtitle = el('span', 'auditdesk__sub');
    u.payment = el('span', 'auditdesk__pay');
    const subRow = el('div', 'auditdesk__subrow');
    subRow.append(u.subtitle, u.payment);
    const headText = el('div', 'auditdesk__headtext');
    headText.append(headRow, subRow);
    const header = el('header', 'auditdesk__header');
    header.append(headText, button('auditdesk__close', '×', 'close', 'Close audit desk'));

    // Left: document preview
    u.zoomLabel = el('span', 'auditdesk__zoom-level', '100%');
    u.zoomLabel.setAttribute('aria-live', 'polite');
    const zoom = el('div', 'auditdesk__zoom');
    zoom.append(button('auditdesk__tool', '−', 'zoom-out', 'Zoom out'), u.zoomLabel, button('auditdesk__tool', '+', 'zoom-in', 'Zoom in'));
    const toolbar = el('div', 'auditdesk__toolbar');
    const toolRight = el('div', 'auditdesk__toolgroup');
    toolRight.append(
      button('auditdesk__tool', '⟳', 'rotate', 'Rotate document'),
      button('auditdesk__tool', '⛶', 'expand', 'Toggle fullscreen preview'),
      button('auditdesk__download', '📥 Download PDF', 'download'),
    );
    toolbar.append(zoom, toolRight);
    u.paper = el('article', 'auditdesk__paper');
    u.stage = el('div', 'auditdesk__stage');
    u.stage.append(u.paper);
    u.fileMeta = el('div', 'auditdesk__filemeta');
    const preview = el('section', 'auditdesk__preview');
    preview.setAttribute('aria-label', 'Document preview');
    preview.append(toolbar, u.stage, u.fileMeta);

    // Right: compliance audit checklist
    u.tabs = el('div', 'auditdesk__tabs');
    u.tabs.setAttribute('role', 'tablist');
    u.tabs.setAttribute('aria-label', 'Submitted documents');
    u.info = el('div', 'auditdesk__info');
    u.counter = el('span', 'auditdesk__counter');
    u.counter.setAttribute('aria-live', 'polite');
    const cardHead = el('div', 'auditdesk__cardhead');
    cardHead.append(el('h3', 'auditdesk__cardtitle', 'MANDATORY COMPLIANCE AUDIT CHECKLIST'), u.counter);
    u.list = el('ul', 'auditdesk__checks');
    const card = el('div', 'auditdesk__card');
    card.append(cardHead, u.list);
    u.banner = el('p', 'auditdesk__banner');
    u.banner.setAttribute('role', 'status');
    // Shown when all 3 documents are approved but the learner has no valid 12-digit DepEd LRN yet.
    u.lrnAlert = el('div', 'auditdesk__lrn-alert');
    u.lrnAlert.setAttribute('role', 'alert');
    u.lrnAlert.hidden = true;
    u.lrnAlertText = el('p', 'auditdesk__lrn-alert-text',
      '⚠️ DepEd LRN Required: All 3 documents are verified, but a 12-digit DepEd LRN must be assigned in DepEd Document Desk before official enrollment.');
    u.lrnLink = el('a', 'auditdesk__lrn-link', 'Assign LRN in DepEd Desk →');
    u.lrnAlert.append(u.lrnAlertText, u.lrnLink);
    u.verify = button('auditdesk__verify', '✓ Verify & Approve', 'verify');
    const flag = button('auditdesk__flag', '🚩 Flag for Resubmission', 'flag');
    const actions = el('div', 'auditdesk__actions');
    actions.append(u.verify, flag);
    const remarksLabel = el('label', 'auditdesk__remarks-label');
    remarksLabel.htmlFor = 'auditdesk_remarks';
    remarksLabel.append('AUDITOR VERIFICATION REMARKS ', el('small', '', '(Visible to Parent in Admissions Portal)'));
    u.remarks = document.createElement('textarea');
    u.remarks.id = 'auditdesk_remarks';
    u.remarks.className = 'auditdesk__remarks';
    u.remarks.rows = 3;
    u.remarks.maxLength = 500;
    u.remarks.placeholder = 'Add notes for the parent. Left blank when flagging, a default remark is saved.';
    const checklist = el('section', 'auditdesk__panel');
    checklist.setAttribute('aria-label', 'Compliance audit checklist');
    checklist.append(u.tabs, u.info, card, u.banner, u.lrnAlert, actions, remarksLabel, u.remarks);

    const body = el('div', 'auditdesk__body');
    body.append(preview, checklist);
    const dialog = el('div', 'auditdesk__dialog');
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-modal', 'true');
    dialog.setAttribute('aria-labelledby', 'auditdesk_title');
    dialog.append(header, body);

    const root = el('div', 'modal auditdesk');
    root.hidden = true;
    root.append(dialog);

    root.addEventListener('click', (event) => {
      if (event.target === root) { this.close(); return; }
      const tab = event.target.closest('[data-ad-tab]');
      if (tab) { this.#selectTab(Number(tab.dataset.adTab)); return; }
      const action = event.target.closest('[data-ad]')?.dataset.ad;
      if (action === 'close') this.close();
      else if (action === 'zoom-in') this.#setZoom(1);
      else if (action === 'zoom-out') this.#setZoom(-1);
      else if (action === 'rotate') { this.#rotation = (this.#rotation + 90) % 360; this.#applyTransform(); }
      else if (action === 'expand') {
        const on = root.classList.toggle('is-expanded');
        root.querySelector('[data-ad="expand"]').setAttribute('aria-pressed', String(on));
      } else if (action === 'download') this.#download();
      else if (action === 'verify') this.#verify();
      else if (action === 'flag') this.#flag();
    });
    root.addEventListener('change', (event) => {
      const box = event.target.closest('input[data-ad-check]');
      if (!box) return;
      this.#checks[this.#doc().key][Number(box.dataset.adCheck)] = box.checked;
      this.#syncChecklist(this.#applicant());
    });

    document.body.append(root);
    this.#root = root;
  }

  /* ---------------- rendering ---------------- */

  #renderAll() {
    const applicant = this.#applicant();
    this.#renderHeader(applicant);
    this.#renderTabs(applicant);
    this.#renderDocument(applicant);
  }

  #renderHeader(a) {
    const u = this.#ui;
    u.title.textContent = `AUDIT DESK • DOCUMENT REVIEW: ${a.name.toUpperCase()}`;
    u.subtitle.textContent = `${a.grade} • Ref #${a.reference} • DepEd LIS LRN: ${a.lrn || 'Not yet assigned'}`;
    const paid = a.amountPaid > 0;
    u.payment.className = `auditdesk__pay${paid ? '' : ' is-due'}`;
    u.payment.textContent = paid ? '💳 Payment Cleared' : '💳 Awaiting Cashier Payment';
  }

  #renderTabs(a) {
    const pills = AUDIT_DOCS.map((doc, i) => {
      const approved = this.#isApproved(a, doc.key);
      const active = i === this.#tab;
      const flagged = !approved && a.status === ApplicationStatus.RESUBMIT && a.flaggedDoc?.key === doc.key;
      const pill = el('button', `auditdesk__tabpill${active ? ' is-active' : ''}${approved ? ' is-approved' : ''}${flagged ? ' is-flagged' : ''}`,
        `${approved ? '✓ ' : ''}${flagged ? '⚠️ ' : ''}${i + 1}. ${doc.tab}`);
      pill.type = 'button';
      pill.setAttribute('role', 'tab');
      pill.setAttribute('aria-selected', String(active));
      pill.dataset.adTab = String(i);
      return pill;
    });
    this.#ui.tabs.replaceChildren(...pills);
  }

  /** Redraw everything that depends on the active tab (preview, info strip, checklist rows). */
  #renderDocument(a) {
    const u = this.#ui;
    const doc = this.#doc();
    const file = this.#fileName(a, doc);

    u.paper.replaceChildren(...this.#paperFor(doc.key, a));
    u.fileMeta.textContent = `${file} (${doc.size}) • ${doc.scan}`;
    this.#applyTransform();

    const strip = el('div', 'auditdesk__info-text');
    strip.append(el('strong', '', doc.uploaded), el('span', '', doc.crossRef));
    u.info.replaceChildren(strip, el('span', 'auditdesk__batch', 'Batch #NCR-771'));

    u.list.replaceChildren(...doc.checks.map((text, i) => {
      const id = `auditdesk_check_${doc.key}_${i}`;
      const input = document.createElement('input');
      input.type = 'checkbox';
      input.id = id;
      input.dataset.adCheck = String(i);
      const label = el('label', 'auditdesk__check-label');
      label.htmlFor = id;
      label.append(input, el('span', 'auditdesk__check-text', text));
      const badge = el('span', 'auditdesk__check-badge');
      const li = el('li', 'auditdesk__check');
      li.append(label, badge);
      return li;
    }));
    this.#syncChecklist(a);
  }

  /** Update checkbox states, badges, counter, banner and the Verify button in place. */
  #syncChecklist(a) {
    const u = this.#ui;
    const doc = this.#doc();
    const approved = this.#isApproved(a, doc.key);
    const flags = approved ? doc.checks.map(() => true) : this.#checks[doc.key];
    const done = flags.filter(Boolean).length;
    const all = done === doc.checks.length;

    u.list.querySelectorAll('.auditdesk__check').forEach((li, i) => {
      const input = li.querySelector('input');
      input.checked = flags[i];
      input.disabled = approved;
      li.classList.toggle('is-checked', flags[i]);
      const badge = li.querySelector('.auditdesk__check-badge');
      badge.textContent = flags[i] ? '✓ VERIFIED' : 'PENDING CHECK';
      badge.classList.toggle('is-verified', flags[i]);
    });

    u.counter.textContent = `${done}/${doc.checks.length} Verified`;
    u.counter.classList.toggle('is-complete', all);

    const flagged = !approved && a.status === ApplicationStatus.RESUBMIT && a.flaggedDoc?.key === doc.key;
    const message = approved
      ? `✓ ${doc.tab} Approved & Validated by Registrar Office`
      : flagged ? `⚠️ ${doc.tab} Flagged for Resubmission — Notice Sent to Parent` : this.#notice;
    u.banner.textContent = message;
    u.banner.hidden = !message;
    u.banner.classList.toggle('is-flagged', flagged);

    u.lrnAlert.hidden = !a.awaitingLrn;
    u.lrnLink.href = `admin-deped.html?learner=${encodeURIComponent(a.id)}`;

    u.verify.disabled = approved || !all;
    u.verify.classList.toggle('is-ready', !approved && all);
    u.verify.textContent = approved ? '✓ Approved' : '✓ Verify & Approve';
  }

  /* ---------------- interactions ---------------- */

  #selectTab(index) {
    if (index === this.#tab || !AUDIT_DOCS[index]) return;
    this.#tab = index;
    this.#notice = '';
    clearTimeout(this.#noticeTimer);
    const a = this.#applicant();
    this.#renderTabs(a);
    this.#renderDocument(a);
  }

  #setZoom(step) {
    this.#zoom = Math.min(AuditDeskModal.ZOOM.length - 1, Math.max(0, this.#zoom + step));
    this.#applyTransform();
  }

  #applyTransform() {
    const percent = AuditDeskModal.ZOOM[this.#zoom];
    this.#ui.paper.style.setProperty('--ad-scale', String(percent / 100));
    this.#ui.paper.style.setProperty('--ad-rotate', `${this.#rotation}deg`);
    this.#ui.zoomLabel.textContent = `${percent}%`;
  }

  /** "Download PDF" = the browser's print dialog limited to the document (Save as PDF). */
  #download() {
    const a = this.#applicant();
    const previousTitle = document.title;
    document.title = this.#fileName(a, this.#doc()).replace(/\.\w+$/, '');
    document.body.classList.add('printing-auditdoc');
    window.print();
    document.body.classList.remove('printing-auditdoc');
    document.title = previousTitle;
  }

  #verify() {
    const a = this.#applicant();
    const doc = this.#doc();
    if (!a || this.#isApproved(a, doc.key) || !this.#checks[doc.key].every(Boolean)) return;

    this.#registry.approveDocument(a.id, doc.key); // persists + notifies observers
    const fresh = this.#applicant();
    if (!fresh) return;

    if (AUDIT_DOCS.every((d) => this.#isApproved(fresh, d.key))) {
      // All three documents approved → "Verified & Enrolled" — but ONLY with a valid,
      // matched 12-digit DepEd LRN (the registry enforces the gate).
      // Every document (including the flagged one) is now approved → the resubmission is resolved.
      if (fresh.status === ApplicationStatus.RESUBMIT) this.#registry.updateStatus(fresh.id, ApplicationStatus.PENDING, '');
      if (this.#registry.promoteIfReady(fresh.id, this.#ui.remarks.value.trim())) {
        showToast(`✓ ${fresh.name} verified & enrolled`, 3200);
        this.close();
        return;
      }
      // No valid LRN yet: stay in Document Review as "Awaiting DepEd LRN" and show the alert.
      this.#notice = `✓ ${doc.tab} Approved & Validated by Registrar Office`;
      this.#renderTabs(this.#applicant());
      this.#syncChecklist(this.#applicant());
      this.#ui.lrnAlert.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      return;
    }

    const next = [1, 2].map((n) => (this.#tab + n) % AUDIT_DOCS.length).find((i) => !this.#isApproved(fresh, AUDIT_DOCS[i].key));
    this.#notice = `✓ ${doc.tab} Approved & Validated by Registrar Office`;
    this.#tab = next ?? this.#tab;
    this.#renderTabs(fresh);
    this.#renderDocument(fresh);
    clearTimeout(this.#noticeTimer);
    this.#noticeTimer = setTimeout(() => {
      this.#notice = '';
      if (this.isOpen && this.#id) this.#syncChecklist(this.#applicant());
    }, 5000);
  }

  #flag() {
    const a = this.#applicant();
    if (!a) return;
    const doc = this.#doc();
    // Saves status, flagged document, remarks (default text when blank) and the next doc version.
    this.#registry.requestResubmission(a.id, doc.key, this.#ui.remarks.value);
    // Stay on the document: un-approve it, clear its checklist (0/3), turn the tab red and show
    // the flagged banner. The stage-tracking list behind the modal re-renders via the registry.
    this.#checks[doc.key] = doc.checks.map(() => false);
    this.#notice = '';
    clearTimeout(this.#noticeTimer);
    const fresh = this.#applicant();
    this.#ui.remarks.value = fresh.auditRemarks;
    this.#renderTabs(fresh);
    this.#syncChecklist(fresh);
    showToast(`🚩 ${doc.tab} flagged — notice sent to parent`, 3000);
  }

  /* ---------------- realistic document previews ---------------- */

  #paperFor(key, a) {
    return { psa: () => this.#psaPaper(a), health: () => this.#healthPaper(a), photo: () => this.#photoPaper(a) }[key]();
  }

  #field(term, value) {
    const cell = el('div', 'adp__field');
    cell.append(el('dt', '', term), el('dd', '', value || '—'));
    return cell;
  }

  #serial(a) {
    return `${(a.reference.match(/\d+/g) ?? ['0']).join('').padStart(8, '0').slice(-8)}`;
  }

  #psaPaper(a) {
    const grid = el('dl', 'adp__grid');
    grid.append(
      this.#field('Name of Child', a.name), this.#field('Sex', a.sex),
      this.#field('Date of Birth', formatDate(a.birthDate)), this.#field('Place of Birth', a.birthPlace),
      this.#field("Mother's Maiden Name", a.mother), this.#field("Father's Name", a.father),
    );
    const seal = el('div', 'adp__seal');
    seal.append(el('span', 'adp__stamp', 'PSA'), el('span', '', 'Civil Registrar General • SECPA'));
    const foot = el('div', 'adp__foot');
    foot.append(el('span', 'adp__serial', `SECPA No. ${this.#serial(a)}`), el('span', 'adp__barcode'));
    return [
      el('p', 'adp__agency', 'Republic of the Philippines'),
      el('p', 'adp__agency adp__agency--strong', 'Philippine Statistics Authority'),
      el('h4', 'adp__title', 'CERTIFICATE OF LIVE BIRTH'),
      el('p', 'adp__agency', `Registry No. ${this.#serial(a)}-${new Date(a.birthDate || Date.now()).getFullYear()}`),
      grid, seal, foot,
    ];
  }

  #healthPaper(a) {
    const vaccines = ['BCG', 'Hepatitis B', 'DPT-HepB-Hib (Pentavalent)', 'OPV / IPV', 'Measles-Mumps-Rubella'];
    const rows = el('ul', 'adp__vaccines');
    vaccines.forEach((v) => {
      const li = el('li');
      li.append(el('span', '', v), el('b', '', '✓ Complete'));
      rows.append(li);
    });
    const grid = el('dl', 'adp__grid');
    grid.append(
      this.#field('Patient', a.name), this.#field('Date of Birth', formatDate(a.birthDate)),
      this.#field('Examined On', formatDate(a.submittedAt)), this.#field('Assessment', 'Physically fit for school'),
    );
    const sign = el('div', 'adp__sign');
    sign.append(el('span', 'adp__signature', 'R. Mendoza'), el('span', '', 'Dr. R. Mendoza, MD — Pediatrician'), el('small', '', 'PRC Lic. No. 0123456 • PTR No. 8841203'));
    return [
      el('p', 'adp__agency adp__agency--strong', 'Little Sprouts Pediatric Clinic'),
      el('p', 'adp__agency', 'Marilao, Bulacan • Tel. (044) 555-0147'),
      el('h4', 'adp__title', 'HEALTH & IMMUNIZATION CLEARANCE'),
      grid,
      el('p', 'adp__section', 'Immunization Record (EPI)'),
      rows,
      el('p', 'adp__note', 'This certifies that the child above has been examined and is physically and mentally fit to attend preschool / school.'),
      sign,
    ];
  }

  #photoPaper(a) {
    const icon = document.createElement('img');
    icon.src = 'assets/icons/icon-dash-avatar.svg';
    icon.alt = '';
    icon.width = 84;
    icon.height = 84;
    const portrait = el('div', 'adp__portrait');
    portrait.append(icon);
    const tag = el('p', 'adp__nametag', a.name);
    const card = el('div', 'adp__idcard');
    card.append(
      el('p', 'adp__idhead', 'CASA DE SOLEIL • STUDENT ID'),
      portrait, tag,
      el('p', 'adp__idmeta', `${a.grade} ${a.cohort}`.trim()),
      el('p', 'adp__idmeta', `S.Y. 2026–2027 • 2 × 2 in`),
    );
    return [card];
  }
}
