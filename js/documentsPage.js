/**
 * documentsPage.js — Document Records (documents.html)
 * ---------------------------------------------------------------------------
 * SOLID — SRP:
 *   UploadLogStore           → remembers re-uploaded file names (storage only)
 *   DocumentStatusObserver   → OBSERVER: badge + file chip on each doc card
 *   ResubmitSectionObserver  → OBSERVER: shows the upload form only in the
 *                              "Resubmit Requirement" state
 *   ResubmissionController   → validates + "uploads" the replacement file
 *
 * DESIGN PATTERNS
 *   - OBSERVER: all widgets follow ParentStatusState (parentData.js).
 *   - STRATEGY: the file is checked by FieldValidator + FileTypeStrategy +
 *     FileSizeStrategy (validators.js) — the same rules as enroll.html Step 3.
 *   - INHERITANCE: UploadLogStore extends KeyedRecordStore.
 *
 * Demo flow: Registrar requests resubmission (admin.html) → this page shows
 *   the form → parent uploads → status returns to "Pending Review" and the
 *   Registrar's masterlist updates in the other tab.
 * ---------------------------------------------------------------------------
 */

import { FieldValidator, RequiredStrategy, FileTypeStrategy, FileSizeStrategy } from './validators.js';
import { ApplicationStatus, KeyedRecordStore, formatDate, showToast } from './applicationStatus.js';
import { ParentEvents, DocumentKeys, flaggedDocument, getParentContext } from './parentData.js';
import { FormFeedback } from './formFeedback.js';

/** 2516582 → "2.4 MB", 870400 → "850 KB" */
function formatFileSize(bytes) {
  if (!bytes) return '';
  return bytes >= 1024 * 1024 ? `${(bytes / (1024 * 1024)).toFixed(1)} MB` : `${Math.round(bytes / 1024)} KB`;
}

/** Required documents (Form 137 is optional for Nursery / Kinder 1). */
const REQUIRED = [DocumentKeys.PSA, DocumentKeys.PHOTO, DocumentKeys.HEALTH];

/* ===========================================================================
 * UploadLogStore — SRP: which replacement files were uploaded
 *   BACKEND HOOK: the real file goes to api/resubmit-document.php; browsers
 *   cannot keep files in localStorage, so only the name/size are logged.
 * ======================================================================== */
class UploadLogStore extends KeyedRecordStore {
  constructor() {
    super('cds_document_uploads');
  }

  logUpload(reference, docKey, file) {
    const docs = { ...(this.get(reference)?.docs ?? {}) };
    docs[docKey] = { file_name: file.name, size: file.size, uploaded_at: new Date().toISOString() };
    return this.put(reference, { docs });
  }

  uploadsFor(reference) {
    return this.get(reference)?.docs ?? {};
  }
}

/* ===========================================================================
 * DocumentStatusObserver — OBSERVER: the four document cards
 * ======================================================================== */
class DocumentStatusObserver {
  /** [badge modifier, label] for each card state */
  static LOOKS = {
    verified: ['attached', 'Verified'],
    review: ['review', 'Under Review'],
    resubmit: ['missing', 'Resubmit'],
    optional: ['na', 'Optional'],
  };

  /** @param {() => object} getUploads - returns { docKey: { file_name, size, uploaded_at } } */
  constructor(root, summaryEl, getUploads) {
    this.cards = [...root.querySelectorAll('.doc-card[data-doc]')];
    this.summary = summaryEl;
    this.getUploads = getUploads; // read fresh on every update
  }

  update(event, { status, remarks }) {
    if (event !== ParentEvents.STATUS_CHANGED) return;
    const flagged = status === ApplicationStatus.RESUBMIT ? flaggedDocument(remarks) : null;
    this.uploads = this.getUploads();
    let verifiedCount = 0;

    this.cards.forEach((card) => {
      const key = card.dataset.doc;
      const look = this.#lookFor(key, status, flagged);
      if (look === 'verified' && REQUIRED.includes(key)) verifiedCount += 1;

      const [modifier, label] = DocumentStatusObserver.LOOKS[look];
      const badge = card.querySelector('[data-doc-badge]');
      badge.className = `status-badge status-badge--${modifier}`;
      badge.textContent = label;
      card.classList.toggle('is-attached', look === 'verified');

      // Show the re-uploaded file instead of the original, when there is one.
      const upload = this.uploads[key];
      if (upload) {
        card.querySelector('[data-doc-file]').textContent = upload.file_name;
        card.querySelector('[data-doc-size]').textContent = `${formatFileSize(upload.size)} • re-uploaded ${formatDate(upload.uploaded_at)}`;
      }
    });

    this.summary.textContent = `${verifiedCount} of ${REQUIRED.length} required verified`;
  }

  #lookFor(key, status, flagged) {
    if (!REQUIRED.includes(key) && !this.uploads[key]) return 'optional';
    if (key === flagged) return 'resubmit';
    if (status === ApplicationStatus.PENDING) return 'review';
    return 'verified'; // verified account, or a document that was not flagged
  }
}

/* ===========================================================================
 * ResubmitSectionObserver — OBSERVER: show/hide the upload form
 * ======================================================================== */
class ResubmitSectionObserver {
  constructor(sectionEl) {
    this.section = sectionEl;
    this.remarks = sectionEl.querySelector('[data-resubmit="remarks"]');
    this.select = sectionEl.querySelector('#document_type');
  }

  update(event, { status, remarks }) {
    if (event !== ParentEvents.STATUS_CHANGED) return;
    const show = status === ApplicationStatus.RESUBMIT;
    this.section.hidden = !show;
    if (!show) return;
    this.remarks.textContent = remarks
      ? `Registrar's note: ${remarks}`
      : 'The Registrar asked you to re-upload a document. Please choose the document and attach a clearer copy.';
    this.select.value = flaggedDocument(remarks); // pre-select the flagged document
  }
}

/* ===========================================================================
 * ResubmissionController — SRP: the upload form
 * ======================================================================== */
class ResubmissionController {
  constructor(form, alertEl, { state, model, uploadLog }) {
    this.form = form;
    this.feedback = new FormFeedback(form, alertEl);
    this.state = state;
    this.model = model;
    this.uploadLog = uploadLog;

    // STRATEGY PATTERN: rule lists per field.
    this.rules = {
      document_type: new FieldValidator([new RequiredStrategy('Choose which document you are replacing.')]),
      resubmission_file: new FieldValidator([
        new FileTypeStrategy(['application/pdf', 'image/jpeg', 'image/png'], 'Upload a PDF, JPG or PNG file.'),
        new FileSizeStrategy(5, 'The file must be 5 MB or smaller.'),
      ]),
    };
  }

  init() {
    this.feedback.clearOnEdit('document_type', 'resubmission_file');
    this.form.addEventListener('submit', (event) => this.#submit(event));
  }

  #submit(event) {
    event.preventDefault();
    this.feedback.hideAlert();

    const file = this.form.elements.resubmission_file.files[0] ?? null;
    const okType = this.feedback.check('document_type', this.rules.document_type);
    const okFile = file
      ? this.feedback.check('resubmission_file', this.rules.resubmission_file, file)
      : this.feedback.check('resubmission_file', new FieldValidator([new RequiredStrategy('Attach the new file.')]), '');
    if (!okType || !okFile) {
      this.feedback.focusFirstInvalid();
      return;
    }

    // BACKEND HOOK: fetch('api/resubmit-document.php', { method: 'POST', body: new FormData(this.form) })
    const docKey = this.form.elements.document_type.value;
    this.uploadLog.logUpload(this.model.applicationReference, docKey, file);

    // Back to the Registrar's queue → every observer (and admin.html) updates.
    this.state.setStatus(ApplicationStatus.PENDING, '');
    this.form.reset();
    showToast('Document uploaded — your application is back in review');
  }
}

/* ---------- Bootstrap ---------- */
const { model, state } = getParentContext();
const uploadLog = new UploadLogStore();

document.querySelectorAll('[data-field="student_name"]').forEach((node) => { node.textContent = model.studentName; });

state.subscribe(new DocumentStatusObserver(
  document,
  document.querySelector('[data-observer="doc_summary"]'),
  () => uploadLog.uploadsFor(model.applicationReference),
));
state.subscribe(new ResubmitSectionObserver(document.querySelector('[data-observer="resubmit_section"]')));
state.broadcast();

new ResubmissionController(
  document.getElementById('resubmission_form'),
  document.getElementById('resubmission_alert'),
  { state, model, uploadLog },
).init();
