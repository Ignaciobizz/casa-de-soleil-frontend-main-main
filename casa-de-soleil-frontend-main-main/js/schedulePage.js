/**
 * schedulePage.js — Class Schedule & Enrolled Subjects (schedule.html)
 * ---------------------------------------------------------------------------
 * SOLID — SRP:
 *   ScheduleCatalog        → the timetable + learning-area DATA only
 *   ScheduleView           → draws the table and subject cards (no data rules)
 *   ScheduleNoticeObserver → OBSERVER: "Provisional schedule" banner until the
 *                            Registrar verifies the account
 *
 * BACKEND HOOK: ScheduleCatalog.forCohort() would become
 *   fetch(`api/schedule.php?cohort=…`).
 * ---------------------------------------------------------------------------
 */

import { ApplicationStatus, el } from './applicationStatus.js';
import { ParentEvents, getParentContext } from './parentData.js';

/* ===========================================================================
 * ScheduleCatalog — SRP: data only
 * ======================================================================== */
class ScheduleCatalog {
  /** Learning areas → CSS colour key + details. */
  static AREAS = {
    literacy: { name: 'Language & Early Literacy', code: 'LIT', teacher: 'Teacher Anne Reyes', hours: 5 },
    numeracy: { name: 'Mathematics & Numeracy', code: 'NUM', teacher: 'Teacher Anne Reyes', hours: 4 },
    science: { name: 'Understanding the World (Science)', code: 'SCI', teacher: 'Teacher Paolo Cruz', hours: 2 },
    arts: { name: 'Creative Arts & Music', code: 'ART', teacher: 'Teacher Bea Santos', hours: 2 },
    values: { name: 'Values & Character Formation', code: 'VAL', teacher: 'Teacher Anne Reyes', hours: 2 },
  };

  /** Each row: [time, mon, tue, wed, thu, fri] — a cell is [areaKey, label]. */
  static WEEK = [
    ['8:00 – 8:30', ['routine', 'Arrival & Circle Time'], ['routine', 'Arrival & Circle Time'], ['routine', 'Arrival & Circle Time'], ['routine', 'Arrival & Circle Time'], ['values', 'Flag Ceremony & Values']],
    ['8:30 – 9:15', ['literacy', 'Phonics & Story'], ['numeracy', 'Counting Games'], ['literacy', 'Phonics & Story'], ['numeracy', 'Shapes & Patterns'], ['literacy', 'Show & Tell']],
    ['9:15 – 9:45', ['routine', 'Snack & Play'], ['routine', 'Snack & Play'], ['routine', 'Snack & Play'], ['routine', 'Snack & Play'], ['routine', 'Snack & Play']],
    ['9:45 – 10:30', ['numeracy', 'Number Sense'], ['science', 'Nature Discovery'], ['numeracy', 'Number Sense'], ['science', 'Little Scientists'], ['arts', 'Music & Movement']],
    ['10:30 – 11:15', ['arts', 'Art Studio'], ['literacy', 'Writing Readiness'], ['values', 'Good Manners & Right Conduct'], ['literacy', 'Writing Readiness'], ['literacy', 'Library Hour']],
    ['11:15 – 11:30', ['routine', 'Wrap-up & Dismissal'], ['routine', 'Wrap-up & Dismissal'], ['routine', 'Wrap-up & Dismissal'], ['routine', 'Wrap-up & Dismissal'], ['routine', 'Wrap-up & Dismissal']],
  ];
}

/* ===========================================================================
 * ScheduleView — SRP: drawing only
 * ======================================================================== */
class ScheduleView {
  constructor(root) {
    this.root = root;
  }

  render(model) {
    this.root.querySelectorAll('[data-field]').forEach((node) => {
      const value = { student_name: model.studentName, cohort: model.cohort, classroom: model.classroom }[node.dataset.field];
      if (value) node.textContent = value;
    });
    this.#renderTimetable(this.root.querySelector('[data-render="timetable"]'));
    this.#renderSubjects(this.root.querySelector('[data-render="subjects"]'));
  }

  #renderTimetable(tbody) {
    const rows = ScheduleCatalog.WEEK.map(([time, ...days]) => {
      const tr = document.createElement('tr');
      const th = el('th', '', time);
      th.scope = 'row';
      tr.append(th);
      days.forEach(([area, label]) => {
        const td = document.createElement('td');
        td.append(el('span', `slot slot--${area}`, label));
        tr.append(td);
      });
      return tr;
    });
    tbody.replaceChildren(...rows);
  }

  #renderSubjects(grid) {
    const cards = Object.values(ScheduleCatalog.AREAS).map((area) => {
      const card = el('article', 'metric-box');
      const head = el('div', 'metric-box__head');
      head.append(el('p', 'metric-box__label', area.code), el('span', 'metric-pill', `${area.hours} sessions / week`));
      card.append(head, el('p', 'metric-box__value', area.name), el('p', 'metric-box__note', area.teacher));
      return card;
    });
    grid.replaceChildren(...cards);
  }
}

/* ===========================================================================
 * ScheduleNoticeObserver — OBSERVER: provisional banner
 * ======================================================================== */
class ScheduleNoticeObserver {
  constructor(noticeEl) {
    this.notice = noticeEl;
  }

  update(event, { status }) {
    if (event !== ParentEvents.STATUS_CHANGED) return;
    this.notice.hidden = status === ApplicationStatus.VERIFIED;
  }
}

/* ---------- Bootstrap ---------- */
const { model, state } = getParentContext();
new ScheduleView(document).render(model);
state.subscribe(new ScheduleNoticeObserver(document.querySelector('[data-observer="schedule_notice"]')));
state.broadcast();

document.getElementById('print_schedule').addEventListener('click', () => window.print());
