/**
 * statusPage.js — Official Enrollment Status tracker (status.html)
 * ---------------------------------------------------------------------------
 * Synced with js/applicationStatus.js: when the Registrar clicks Approve or
 * Request Resubmission in admin.html, this tab updates by itself (the shared
 * store fires a `storage` event → ParentStatusState.syncFromStore()).
 *
 * SOLID — SRP:
 *   StageCalculator     → PURE logic: status + payment → list of stages
 *                         (no DOM, easy to unit-test)
 *   TimelineObserver    → OBSERVER: draws the five-step timeline
 *   RemarksObserver     → OBSERVER: Registrar's resubmission note
 *   LastUpdatedObserver → OBSERVER: "Last updated" pill
 *   EnrollBadgeObserver → OBSERVER (shared, parentData.js): big badge
 * ---------------------------------------------------------------------------
 */

import { ApplicationStatus, el, formatDate } from './applicationStatus.js';
import { PaymentStatus } from './paymentStrategy.js';
import { ParentEvents, EnrollBadgeObserver, getParentContext } from './parentData.js';

/** Visual state of one stage. */
const Stage = Object.freeze({ DONE: 'is-done', CURRENT: 'is-current', ACTION: 'is-action', TODO: '' });

/* ===========================================================================
 * StageCalculator — SRP: business rules only
 * ======================================================================== */
class StageCalculator {
  /**
   * @param {string} status - ApplicationStatus value
   * @param {object|null} record - raw payment record (null = demo family)
   * @returns {{ title: string, text: string, state: string }[]}
   */
  static compute(status, record) {
    const verified = status === ApplicationStatus.VERIFIED;
    const resubmit = status === ApplicationStatus.RESUBMIT;
    // Demo family (no record) is shown as already paid.
    const paid = !record || record.payment_status !== PaymentStatus.PENDING_CASHIER;

    return [
      {
        title: 'Application Submitted',
        text: record ? `Received on ${formatDate(record.issued_at || record.saved_at)}.` : 'Your online enrollment form was received.',
        state: Stage.DONE,
      },
      {
        title: 'Reservation Payment',
        text: paid ? 'Downpayment / tuition payment confirmed by the Finance Office.' : 'Please pay at the Cashier to reserve your child\'s slot.',
        state: paid ? Stage.DONE : Stage.CURRENT,
      },
      {
        title: 'Document Verification',
        text: {
          [ApplicationStatus.PENDING]: 'The Registrar is checking your PSA, health and photo uploads.',
          [ApplicationStatus.RESUBMIT]: 'A document needs to be re-uploaded. See the Registrar\'s message above.',
          [ApplicationStatus.VERIFIED]: 'All required documents were verified.',
        }[status],
        state: verified ? Stage.DONE : resubmit ? Stage.ACTION : (paid ? Stage.CURRENT : Stage.TODO),
      },
      {
        title: 'DepEd LRN Matching',
        text: verified ? 'Learner record matched in the DepEd LIS.' : 'Starts after documents are verified.',
        state: verified ? Stage.DONE : Stage.TODO,
      },
      {
        title: 'Officially Enrolled',
        text: verified ? 'Welcome to Casa De Soleil! See your Class Schedule for the first day.' : 'Final step — you will be notified here.',
        state: verified ? Stage.DONE : Stage.TODO,
      },
    ];
  }
}

/* ===========================================================================
 * Observers
 * ======================================================================== */
class TimelineObserver {
  constructor(listEl, record) {
    this.list = listEl;
    this.record = record;
  }

  update(event, { status }) {
    if (event !== ParentEvents.STATUS_CHANGED) return;
    const items = StageCalculator.compute(status, this.record).map((stage, index) => {
      const li = el('li', `timeline__step ${stage.state}`.trim());
      if (stage.state === Stage.CURRENT || stage.state === Stage.ACTION) li.setAttribute('aria-current', 'step');

      const marker = el('span', 'timeline__marker', stage.state === Stage.DONE ? '✓' : stage.state === Stage.ACTION ? '!' : String(index + 1));
      marker.setAttribute('aria-hidden', 'true');

      const body = el('div', 'timeline__body');
      const title = el('p', 'timeline__title', stage.title);
      const label = { [Stage.DONE]: 'Completed', [Stage.CURRENT]: 'In progress', [Stage.ACTION]: 'Action needed' }[stage.state];
      if (label) {
        const tone = { [Stage.DONE]: 'attached', [Stage.CURRENT]: 'review', [Stage.ACTION]: 'missing' }[stage.state];
        title.append(el('span', `status-badge status-badge--${tone}`, label));
      }
      body.append(title, el('p', 'timeline__text', stage.text));
      li.append(marker, body);
      return li;
    });
    this.list.replaceChildren(...items);
  }
}

class RemarksObserver {
  constructor(boxEl) {
    this.box = boxEl;
    this.text = boxEl.querySelector('[data-remarks="text"]');
  }

  update(event, { status, remarks }) {
    if (event !== ParentEvents.STATUS_CHANGED) return;
    const show = status === ApplicationStatus.RESUBMIT;
    this.box.hidden = !show;
    if (show) this.text.textContent = remarks || 'Please re-upload a clearer copy of the flagged document.';
  }
}

class LastUpdatedObserver {
  constructor(pillEl) {
    this.pill = pillEl;
  }

  update(event, { updatedAt }) {
    if (event !== ParentEvents.STATUS_CHANGED) return;
    this.pill.textContent = `Last updated: ${updatedAt ? formatDate(updatedAt) : 'awaiting review'}`;
  }
}

/* ---------- Bootstrap ---------- */
const { model, state } = getParentContext();

document.querySelectorAll('[data-field]').forEach((node) => {
  const value = {
    student_name: model.studentName,
    cohort: model.cohort,
    application_reference: model.applicationReference,
  }[node.dataset.field];
  if (value) node.textContent = value;
});

state.subscribe(new EnrollBadgeObserver(document.querySelector('[data-observer="badge"]')));
state.subscribe(new RemarksObserver(document.querySelector('[data-observer="remarks"]')));
state.subscribe(new TimelineObserver(document.querySelector('[data-observer="timeline"]'), model.record));
state.subscribe(new LastUpdatedObserver(document.querySelector('[data-observer="last_updated"]')));
state.broadcast();
