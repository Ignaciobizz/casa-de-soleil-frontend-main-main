/**
 * announcementsPage.js — School Advisories & Events (announcements.html)
 * ---------------------------------------------------------------------------
 * SOLID — SRP:
 *   AnnouncementFeed       → the data + filtering rules (no DOM)
 *   AnnouncementListView   → draws the event cards
 *   AnnouncementFilter     → reads the filter <form> and asks for a redraw
 *
 * BACKEND HOOK: AnnouncementFeed.ITEMS → fetch('api/announcements.php').
 * ---------------------------------------------------------------------------
 */

import { el, formatDate } from './applicationStatus.js';

/* ===========================================================================
 * AnnouncementFeed — SRP: data + filter rules
 * ======================================================================== */
class AnnouncementFeed {
  /** Category → tag colour (event-tag modifier) + label */
  static CATEGORIES = {
    event: { label: 'School Event', tone: '' },
    academic: { label: 'Academic', tone: 'teal' },
    enrollment: { label: 'Enrollment', tone: '' },
    finance: { label: 'Finance', tone: 'teal' },
    health: { label: 'Health & Safety', tone: 'teal' },
  };

  static ITEMS = [
    { id: 1, date: '2026-08-14', time: '9:00 AM', place: 'Main Campus', category: 'event', pinned: true, title: 'Parent-Teacher Orientation',
      body: 'Mandatory assembly for all parents of incoming pupils. Meet your child\'s adviser and get the classroom handbook.' },
    { id: 2, date: '2026-08-18', time: '8:00 AM', place: 'Registrar Desk', category: 'enrollment', pinned: true, title: 'Learning Kit & Uniform Distribution',
      body: 'Bring your printed Order Slip or the portal reference number to claim books, art kit and two sets of uniforms.' },
    { id: 3, date: '2026-08-24', time: '7:30 AM', place: 'All Classrooms', category: 'academic', pinned: false, title: 'First Day of Classes (SY 2026–2027)',
      body: 'Morning cohort starts at 8:00 AM, afternoon cohort at 1:00 PM. Please arrive 15 minutes early for the welcome program.' },
    { id: 4, date: '2026-08-15', time: '4:00 PM', place: 'Finance Office', category: 'finance', pinned: false, title: 'Term 1 Installment Due',
      body: 'Parents on the installment plan: the first term payment is due. Pay online or at the cashier (Room 102).' },
    { id: 5, date: '2026-09-05', time: '8:30 AM', place: 'School Clinic', category: 'health', pinned: false, title: 'Annual Health & Dental Check-up',
      body: 'Free check-up by our partner barangay health center. Kindly sign the consent slip sent home with your child.' },
    { id: 6, date: '2026-09-26', time: '9:00 AM', place: 'Covered Court', category: 'event', pinned: false, title: 'Family Day & Sunflower Fair',
      body: 'Games, food booths and a short program by the pupils. Wear yellow!' },
    { id: 7, date: '2026-10-10', time: '10:00 AM', place: 'Online (Portal)', category: 'academic', pinned: false, title: 'First Quarter Progress Reports',
      body: 'Progress reports will be posted under Document Records. A parent conference schedule follows.' },
  ];

  /** Pinned first, then by date (soonest first). */
  static filter({ query = '', category = 'all' }) {
    const q = query.trim().toLowerCase();
    return AnnouncementFeed.ITEMS
      .filter((item) => category === 'all' || item.category === category)
      .filter((item) => !q || `${item.title} ${item.body} ${item.place}`.toLowerCase().includes(q))
      .sort((a, b) => (b.pinned - a.pinned) || a.date.localeCompare(b.date));
  }
}

/* ===========================================================================
 * AnnouncementListView — SRP: drawing only
 * ======================================================================== */
class AnnouncementListView {
  constructor(listEl, countEl, emptyEl) {
    this.list = listEl;
    this.count = countEl;
    this.empty = emptyEl;
  }

  render(items) {
    this.list.replaceChildren(...items.map((item) => this.#card(item)));
    this.empty.hidden = items.length > 0;
    this.count.textContent = `Showing ${items.length} of ${AnnouncementFeed.ITEMS.length} announcements`;
  }

  #card(item) {
    const date = new Date(`${item.date}T00:00:00`);
    const category = AnnouncementFeed.CATEGORIES[item.category];

    const li = el('li', `event-card${item.pinned ? ' event-card--pinned' : ''}`);

    const tile = el('div', 'date-tile');
    tile.setAttribute('aria-hidden', 'true');
    tile.append(
      el('span', 'date-tile__month', date.toLocaleDateString('en-PH', { month: 'short' })),
      el('span', 'date-tile__day', String(date.getDate())),
    );

    const body = el('div', 'event-card__body');
    const tag = el('span', `event-tag${category.tone ? ` event-tag--${category.tone}` : ''}`, item.pinned ? `📌 ${category.label}` : category.label);
    const when = el('p', 'event-card__when');
    const icon = document.createElement('img');
    icon.src = 'assets/icons/icon-dash-clock.svg';
    icon.alt = '';
    icon.width = 13.333;
    icon.height = 13.333;
    const time = el('time', '', `${formatDate(item.date)} | ${item.time} | ${item.place}`);
    time.dateTime = item.date;
    when.append(icon, time);

    body.append(tag, el('h2', 'event-card__title', item.title), when, el('p', 'event-card__text', item.body));
    li.append(tile, body);
    return li;
  }
}

/* ===========================================================================
 * AnnouncementFilter — SRP: form → redraw
 * ======================================================================== */
class AnnouncementFilter {
  constructor(form, view) {
    this.form = form;
    this.view = view;
  }

  init() {
    const apply = () => this.view.render(AnnouncementFeed.filter({
      query: this.form.elements.announcement_search.value,
      category: this.form.elements.announcement_category.value,
    }));
    this.form.addEventListener('input', apply);
    this.form.addEventListener('change', apply);
    this.form.addEventListener('submit', (event) => { event.preventDefault(); apply(); });
    this.form.addEventListener('reset', () => setTimeout(apply));
    apply();
  }
}

/* ---------- Bootstrap ---------- */
new AnnouncementFilter(
  document.getElementById('announcement_filter_form'),
  new AnnouncementListView(
    document.querySelector('[data-render="announcements"]'),
    document.querySelector('[data-render="count"]'),
    document.querySelector('[data-render="empty"]'),
  ),
).init();
