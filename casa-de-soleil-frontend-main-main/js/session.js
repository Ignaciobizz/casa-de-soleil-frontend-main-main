/**
 * session.js — who is signed in, and with which role
 * ---------------------------------------------------------------------------
 * DESIGN PATTERN: SINGLETON
 *   SessionManager.getInstance() always returns the SAME object, so the login
 *   page, the portal shell and every page agree on one signed-in user.
 *
 * SOLID — SRP: this class only starts, reads and ends the session.
 *   Deciding WHERE a role may go lives in routeGuard.js (runs in <head>).
 *
 * Storage: sessionStorage (cleared when the tab closes). Each tab has its own
 *   session, so during the defense one tab can be "parent" and another
 *   "admin" at the same time.
 *
 * ⚠ SECURITY NOTE FOR THE PANEL: a browser-only check can be bypassed by
 *   anyone who edits sessionStorage in DevTools. It is a UX guard for the
 *   prototype. The real protection is the backend, which must verify the
 *   session/role on EVERY admin request (api/*.php).
 * ---------------------------------------------------------------------------
 */

export const Roles = Object.freeze({
  ADMIN: 'admin',
  PARENT: 'parent',
});

/** Landing page for each role (also used by routeGuard.js — keep in sync). */
export const ROLE_HOME = Object.freeze({
  [Roles.ADMIN]: 'admin.html',
  [Roles.PARENT]: 'dashboard.html',
});

export class SessionManager {
  static #instance = null;
  static #isCreatingInstance = false;

  /** Must match the key in routeGuard.js. */
  static KEY = 'cds_session';

  constructor() {
    if (!SessionManager.#isCreatingInstance) {
      throw new Error('SessionManager is a Singleton. Use SessionManager.getInstance().');
    }
  }

  static getInstance() {
    if (!SessionManager.#instance) {
      SessionManager.#isCreatingInstance = true;
      SessionManager.#instance = new SessionManager();
      SessionManager.#isCreatingInstance = false;
    }
    return SessionManager.#instance;
  }

  /**
   * Begin a session after a successful login. Never stores the password.
   * @param {{ role: string, email: string }} user
   */
  start({ role, email }) {
    if (!Object.values(Roles).includes(role)) throw new Error(`Unknown role: ${role}`);
    const session = { role, email, signed_in_at: new Date().toISOString() };
    try { sessionStorage.setItem(SessionManager.KEY, JSON.stringify(session)); } catch { /* storage blocked */ }
    return session;
  }

  /** @returns {{ role: string, email: string, signed_in_at: string } | null} */
  current() {
    try { return JSON.parse(sessionStorage.getItem(SessionManager.KEY)); } catch { return null; }
  }

  hasRole(role) {
    return this.current()?.role === role;
  }

  /** Log out. */
  end() {
    try { sessionStorage.removeItem(SessionManager.KEY); } catch { /* storage blocked */ }
  }
}
