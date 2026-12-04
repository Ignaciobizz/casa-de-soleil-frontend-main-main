/**
 * publicShell.js — shared navbar + footer for the public website
 * (home.html, about.html, programs.html, requirements.html, contact.html)
 * ---------------------------------------------------------------------------
 * SOLID — SRP:
 *   PUBLIC_NAV / FOOTER_COLUMNS → DATA only (what links exist)
 *   PublicNavbar               → draws the top navigation bar
 *   PublicFooter               → draws the dark maroon footer
 *   MobileMenuToggle           → opens / closes the menu on phones
 *
 * SOLID — OCP: adding a page = adding ONE entry to PUBLIC_NAV. No page's
 *   HTML changes, because every page only has two placeholders:
 *     <header data-shell="public-nav"></header>
 *     <footer data-shell="public-footer"></footer>
 *   The current page is highlighted from <body data-page="home">.
 *
 * DESIGN PATTERN: SINGLETON (reused) — SessionManager.getInstance() tells the
 *   navbar whether someone is already signed in, so "Log In" becomes
 *   "My Portal" and points to that role's home page.
 * ---------------------------------------------------------------------------
 */

import { SessionManager, ROLE_HOME } from './session.js';

/* ---------- Data ---------- */
const PUBLIC_NAV = Object.freeze([
  { key: 'home', label: 'Home', href: 'home.html' },
  { key: 'about', label: 'About Us', href: 'about.html' },
  { key: 'programs', label: 'Programs', href: 'programs.html' },
  { key: 'requirements', label: 'Requirements', href: 'requirements.html' },
  { key: 'contact', label: 'Contact Us', href: 'contact.html' },
]);

// Official school identity & contact details (single source for the public footer).
// BACKEND HOOK: may later be loaded from a school-settings endpoint.
const SCHOOL = Object.freeze({
  founded: 1992,
  depedSchoolId: '410312',
  address: 'Blk 14 Lot 18 to 21, Estrella Homes, Sta. Rosa 2, Marilao, Bulacan',
  phone: '0926 330 4823',
  email: 'admissions@casadesoleil.edu.ph',
  hours: 'Mon–Fri, 8:00 AM – 4:00 PM',
});

const FOOTER_COLUMNS = Object.freeze([
  {
    title: 'Admissions & Enrollment',
    links: [
      { label: 'Online Enrollment', href: 'enroll.html' },
      { label: 'Enrollment Requirements', href: 'requirements.html' },
      { label: 'Age Cut-Off Guide', href: 'requirements.html#age_cutoff' },
      { label: 'Register a Parent Account (via Enrollment)', href: 'enroll.html' },
      { label: 'Parent Portal Log In', href: 'index.html' },
    ],
  },
  {
    title: 'Accreditation & Standards',
    links: [
      { label: 'DepEd-Aligned Kindergarten Curriculum', href: 'programs.html#curriculum_matrix' },
      { label: 'ECCD Council Standards', href: 'about.html#montessori' },
      { label: 'Montessori-Inspired Approach', href: 'about.html#montessori' },
      { label: 'Data Privacy (RA 10173)', href: 'about.html#privacy' },
    ],
  },
]);

/* ---------- Small DOM helper (same idea as el() in applicationStatus.js) ---------- */
function make(tag, className = '', text = '') {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

function link(href, text, className = '') {
  const a = make('a', className, text);
  a.href = href;
  return a;
}

function brand(tagline) {
  const a = link('home.html', '', 'brand');
  a.setAttribute('aria-label', 'Casa De Soleil — home');
  const logo = make('img', 'brand__logo');
  Object.assign(logo, { src: 'assets/casa-de-soleil-logo.png', alt: '', width: 48, height: 48 });
  const text = make('div');
  text.append(make('p', 'brand__name', 'Casa De Soleil'), make('p', 'brand__tagline', tagline));
  a.append(logo, text);
  return a;
}

/* ===========================================================================
 * PublicNavbar — SRP: the top bar only
 * ======================================================================== */
class PublicNavbar {
  /**
   * @param {HTMLElement} host - <header data-shell="public-nav">
   * @param {string} activePage - body[data-page]
   * @param {SessionManager} session - SINGLETON (Dependency Inversion: passed in)
   */
  constructor(host, activePage, session) {
    this.host = host;
    this.activePage = activePage;
    this.session = session;
  }

  render() {
    this.host.className = 'public-nav';
    const inner = make('div', 'public-nav__inner');

    const toggle = make('button', 'public-nav__toggle');
    toggle.type = 'button';
    toggle.setAttribute('aria-controls', 'public_menu');
    toggle.setAttribute('aria-expanded', 'false');
    toggle.setAttribute('aria-label', 'Open menu');
    toggle.append(make('span'), make('span'), make('span'));

    const menu = make('div', 'public-nav__menu');
    menu.id = 'public_menu';
    menu.append(this.#links(), this.#actions());

    inner.append(brand('Child Development Center'), toggle, menu);
    this.host.replaceChildren(inner);
    return toggle;
  }

  #links() {
    const nav = make('nav', 'public-nav__links');
    nav.setAttribute('aria-label', 'Main');
    PUBLIC_NAV.forEach(({ key, label, href }) => {
      const a = link(href, label, 'public-nav__link');
      if (key === this.activePage) {
        a.classList.add('is-active');
        a.setAttribute('aria-current', 'page');
      }
      nav.append(a);
    });
    return nav;
  }

  #actions() {
    const box = make('div', 'public-nav__actions');
    const user = this.session.current();
    // Already signed in → go straight to the right portal.
    const portal = user
      ? link(ROLE_HOME[user.role] ?? 'index.html', 'My Portal', 'btn btn--nav-ghost')
      : link('index.html', 'Log In', 'btn btn--nav-ghost');
    box.append(portal, link('enroll.html', 'Enroll Now', 'btn btn--nav-cta'));
    return box;
  }
}

/* ===========================================================================
 * MobileMenuToggle — SRP: phone menu open/close only
 * ======================================================================== */
class MobileMenuToggle {
  constructor(header, button) {
    this.header = header;
    this.button = button;
  }

  init() {
    this.button.addEventListener('click', () => this.#set(!this.header.classList.contains('is-open')));
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && this.header.classList.contains('is-open')) {
        this.#set(false);
        this.button.focus();
      }
    });
  }

  #set(open) {
    this.header.classList.toggle('is-open', open);
    this.button.setAttribute('aria-expanded', String(open));
    this.button.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
  }
}

/* ===========================================================================
 * PublicFooter — SRP: the dark maroon footer only
 * ======================================================================== */
class PublicFooter {
  constructor(host) {
    this.host = host;
  }

  render() {
    this.host.className = 'public-footer';
    const grid = make('div', 'public-footer__grid');
    grid.append(this.#about(), ...FOOTER_COLUMNS.map((col) => this.#column(col)), this.#office());

    const bottom = make('div', 'public-footer__bottom');
    const legal = make('nav', 'public-footer__legal');
    legal.setAttribute('aria-label', 'Legal');
    legal.append(
      link('about.html#privacy', 'Privacy Policy'),
      link('about.html#terms', 'Terms of Use'),
      link('contact.html', 'Contact Admissions'),
    );
    bottom.append(
      make('p', '', `© ${new Date().getFullYear()} Casa De Soleil Child Development Center. All rights reserved.`),
      legal,
    );

    this.host.replaceChildren(grid, bottom);
  }

  #about() {
    const col = make('div', 'public-footer__about');
    col.append(
      brand('Child Development Center'),
      make('p', 'public-footer__text',
        `Since ${SCHOOL.founded}, a Montessori-inspired early childhood center nurturing curious, kind and confident learners from Nursery to Preparatory.`),
      make('p', 'public-footer__text', `DepEd School ID: ${SCHOOL.depedSchoolId}`),
    );
    return col;
  }

  #column({ title, links }) {
    const col = make('div');
    const list = make('ul', 'public-footer__list');
    links.forEach(({ label, href }) => {
      const li = make('li');
      li.append(link(href, label));
      list.append(li);
    });
    col.append(make('h2', 'public-footer__title', title), list);
    return col;
  }

  #office() {
    const col = make('div');
    const list = make('ul', 'public-footer__list public-footer__list--plain');
    [SCHOOL.address, SCHOOL.phone, SCHOOL.email, SCHOOL.hours]
      .forEach((line) => list.append(make('li', '', line)));
    col.append(make('h2', 'public-footer__title', 'Main Office'), list);
    return col;
  }
}

/* ---------- Bootstrap ---------- */
const page = document.body.dataset.page ?? '';
const navHost = document.querySelector('[data-shell="public-nav"]');
const footerHost = document.querySelector('[data-shell="public-footer"]');

if (navHost) {
  const toggle = new PublicNavbar(navHost, page, SessionManager.getInstance()).render();
  new MobileMenuToggle(navHost, toggle).init();
}
if (footerHost) new PublicFooter(footerHost).render();

export { SCHOOL };
