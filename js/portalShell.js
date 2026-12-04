
/**
 * portalShell.js — top bar, sidebar and footer for EVERY portal page
 * ---------------------------------------------------------------------------
 * Each portal page only contains empty placeholders:
 *     <body data-portal="parent" data-page="schedule">
 *       <header class="portal-topbar" data-shell="topbar"></header>
 *       <aside class="sidebar" data-shell="sidebar"></aside>
 *       <footer class="portal-footer" data-shell="footer"></footer>
 * and this module fills them from ONE navigation config (NAV below).
 *
 * WHY? DRY + OPEN/CLOSED: adding a page = adding one line to NAV.
 *
 * SOLID — SRP:
 *   PortalShell        → draws the shared chrome + handles Log Out
 *   PupilChipObserver  → OBSERVER: "Enrolled Pupil" / "Applicant Pupil" chip
 *
 * Security: static markup comes from this file; user names are written with
 *   textContent only.
 * ---------------------------------------------------------------------------
 */

import { SessionManager, Roles } from './session.js';
import { ApplicationStatus } from './applicationStatus.js';
import { ParentEvents, getParentContext } from './parentData.js';

const ICONS = 'assets/icons/';

/** Inline monochrome line-art icons (stroke = currentColor, so CSS colours them). */
const SVG_ICONS = Object.freeze({
  'clipboard-check': '<svg class="sidebar__svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="8" y="2" width="8" height="4" rx="1" ry="1"></rect><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"></path><path d="m9 14 2 2 4-4"></path></svg>',
});

/**
 * Navigation config. `page` must match <body data-page="…">.
 * `idleTint` = icon file is amber, so tint it brown when NOT active.
 */
const NAV = {
  [Roles.PARENT]: [
    {
      label: 'Information',
      items: [
        { page: 'dashboard', href: 'dashboard.html', text: 'Dashboard', icon: 'icon-nav-dashboard.svg', w: 15, h: 15, idleTint: true },
        { page: 'schedule', href: 'schedule.html', text: 'Class Schedule', icon: 'icon-nav-schedule.svg', w: 15, h: 16.667 },
        { page: 'status', href: 'status.html', text: 'Application Status', icon: 'icon-nav-application.svg', w: 15, h: 16.667 },
        { page: 'documents', href: 'documents.html', text: 'Document Records', icon: 'icon-nav-documents.svg', w: 16.667, h: 13.333 },
        { page: 'profile', href: 'profile.html', text: 'My Profile', icon: 'icon-nav-profile.svg', w: 16.667, h: 16.667 },
      ],
    },
    {
      label: 'Others',
      items: [
        { page: 'tuition', href: 'tuition.html', text: 'Tuition Balance', icon: 'icon-nav-tuition.svg', w: 15.833, h: 15 },
        { page: 'announcements', href: 'announcements.html', text: 'Announcements', icon: 'icon-nav-announcements.svg', w: 16.667, h: 13.333 },
        { page: 'faqs', href: 'faqs.html', text: 'FAQs', icon: 'icon-nav-faqs.svg', w: 16.667, h: 16.667 },
      ],
    },
  ],

  [Roles.ADMIN]: [
    {
      label: 'Registrar Desk',
      items: [
        { page: 'applicants', href: 'admin.html', text: 'Student Applicants', icon: 'icon-admin-users.svg', w: 16.5, h: 12 },
        { page: 'records', href: 'admin-records.html', text: 'Application Records', svg: 'clipboard-check' },
        { page: 'deped', href: 'admin-deped.html', text: 'DepEd Document Desk', icon: 'icon-id-card.svg', w: 13.333, h: 15.333 },
        { page: 'tuition', href: 'admin-tuition.html', text: 'Tuition Billing', icon: 'icon-wallet.svg', w: 14.25, h: 13.5 },
      ],
    },
  ],
};

/* ===========================================================================
 * PortalShell — SRP: shared page chrome
 * ======================================================================== */
class PortalShell {
  /**
   * @param {HTMLElement} body
   * @param {SessionManager} session - SINGLETON
   */
  constructor(body, session) {
    this.body = body;
    this.session = session;
    this.portal = body.dataset.portal === Roles.ADMIN ? Roles.ADMIN : Roles.PARENT;
    this.page = body.dataset.page;
    this.isAdmin = this.portal === Roles.ADMIN;
  }

  render() {
    this.#renderTopbar(this.body.querySelector('[data-shell="topbar"]'));
    this.#renderSidebar(this.body.querySelector('[data-shell="sidebar"]'));
    this.#renderFooter(this.body.querySelector('[data-shell="footer"]'));
    this.#bindLogout();
  }

  #renderTopbar(topbar) {
    if (!topbar) return;

    const home = this.isAdmin ? 'admin.html' : 'dashboard.html';
    const tagline = this.isAdmin ? 'Administration Portal' : 'Parent &amp; Student Enrollment Portal';

    topbar.innerHTML = `
      <a href="${home}" class="brand" aria-label="Casa De Soleil portal home">
        <img class="brand__logo" src="assets/casa-de-soleil-logo.png" alt="Casa De Soleil Child Development Center logo" width="48" height="48">
        <div>
          <p class="brand__name">Casa De Soleil</p>
          <p class="brand__tagline">${tagline}</p>
        </div>
      </a>

      <div class="portal-topbar__right">
        <div class="portal-user">
          <div class="portal-user__text">
            <p class="portal-user__name" data-field="guardian_name"></p>
            <p class="portal-user__role"></p>
          </div>
        </div>

        <span class="portal-user__avatar${this.isAdmin ? ' portal-user__avatar--outline' : ''}">
          <img src="${ICONS}icon-dash-user.svg" alt="" width="12" height="12">
        </span>

        <span class="portal-topbar__divider" aria-hidden="true"></span>

        <a href="index.html?reason=signed_out" class="portal-logout" data-logout>
          <img src="${ICONS}icon-dash-logout.svg" alt="" width="13.5" height="13.5">
          <span>Log Out</span>
        </a>
      </div>`;

    // Dynamic text → textContent only.
    const name = topbar.querySelector('.portal-user__name');
    const role = topbar.querySelector('.portal-user__role');

    if (this.isAdmin) {
      name.removeAttribute('data-field');

      name.textContent = 'Registrar Office';
      role.textContent = 'Admin@casadesoleil.edu.ph';
    } else {
      name.textContent = getParentContext().model.guardianName;
      role.textContent = 'Guardian Account';
    }
  }

  #renderSidebar(sidebar) {
    if (!sidebar) return;

    const nav = document.createElement('nav');
    nav.className = 'sidebar__nav';

    NAV[this.portal].forEach((group) => {
      const groupEl = document.createElement('div');
      groupEl.className = 'sidebar__group';
      groupEl.innerHTML = `<p class="sidebar__label">${group.label}</p><ul class="sidebar__list"></ul>`;

      const list = groupEl.querySelector('ul');

      group.items.forEach((item) => {
        const isActive = item.page === this.page;
        const li = document.createElement('li');

        li.innerHTML = `
          <a class="sidebar__link${isActive ? ' is-active' : ''}" href="${item.href}"${isActive ? ' aria-current="page"' : ''}>
            <span class="sidebar__icon">${item.svg ? SVG_ICONS[item.svg] : `<img src="${ICONS}${item.icon}" alt="" width="${item.w}" height="${item.h}" ${item.idleTint ? 'data-tint-idle' : 'data-tint'}>`}</span>${item.text}
          </a>`;

        list.append(li);
      });

      nav.append(groupEl);
    });

    const footer = document.createElement('div');
    footer.className = 'sidebar__footer';

    footer.innerHTML = this.isAdmin
      ? `<div class="pupil-chip">
           <span class="pupil-chip__icon"><img src="${ICONS}icon-dash-shield.svg" alt="" width="10.667" height="13.333"></span>
           <div><p class="pupil-chip__title">Registrar Workspace</p><p class="pupil-chip__sub">SY 2026–2027</p></div>
         </div>`
      : `<div class="pupil-chip">
           <span class="pupil-chip__icon"><img src="${ICONS}icon-dash-gradcap.svg" alt="" width="14.667" height="12"></span>
           <div><p class="pupil-chip__title" data-observer="pupil_title"></p><p class="pupil-chip__sub">SY 2026–2027</p></div>
         </div>`;

    sidebar.replaceChildren(nav, footer);

    // OBSERVER: the parent chip follows the verification status.
    if (!this.isAdmin) {
      const { state } = getParentContext();
      const chip = new PupilChipObserver(footer.querySelector('[data-observer="pupil_title"]'));
      chip.update(ParentEvents.STATUS_CHANGED, state.snapshot);
      state.subscribe(chip);
    }
  }

  #renderFooter(footer) {
    if (!footer) return;

    footer.classList.toggle('portal-footer--admin', this.isAdmin);

    const copyright = '<p>&copy; 2026–2027 Casa De Soleil Child Development Center. All administrative rights reserved.</p>';

    footer.innerHTML = this.isAdmin
      ? `${copyright}
         <p class="portal-footer__meta">
           <img src="${ICONS}icon-admin-sync.svg" alt="" width="9.333" height="9.333">
           DepEd LIS Portal Synced <span aria-hidden="true">•</span> Data Privacy Act Compliant
         </p>`
      : `${copyright}
         <nav class="portal-footer__links" aria-label="Help">
           <a href="faqs.html">Admissions Helpdesk</a>
           <span class="bullet" aria-hidden="true">•</span>
           <a href="faqs.html#fees">Fee Terms &amp; Refunds</a>
         </nav>`;
  }

  /** Log Out ends the session BEFORE leaving, so Back can't re-enter. */
  #bindLogout() {
    this.body.querySelectorAll('[data-logout]').forEach((link) => {
      link.addEventListener('click', (event) => {
        event.preventDefault();
        this.session.end();
        window.location.replace(link.getAttribute('href'));
      });
    });
  }
}

/* ===========================================================================
 * PupilChipObserver — OBSERVER: sidebar chip wording
 * ======================================================================== */
class PupilChipObserver {
  constructor(titleEl) {
    this.title = titleEl;
  }

  update(event, { status }) {
    if (event !== ParentEvents.STATUS_CHANGED) return;

    this.title.textContent = status === ApplicationStatus.VERIFIED
      ? 'Enrolled Pupil'
      : 'Applicant Pupil';
  }
}

/* ---------- Bootstrap ---------- */
new PortalShell(document.body, SessionManager.getInstance()).render();
