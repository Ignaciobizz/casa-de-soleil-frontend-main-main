/**
 * routeGuard.js — ROUTE GUARD for every protected portal page
 * ---------------------------------------------------------------------------
 * HOW TO USE: put this in <head> BEFORE the stylesheet, and mark the page:
 *     <html lang="en" data-required-role="admin">     (or "parent")
 *     <script src="js/routeGuard.js"></script>
 *
 * WHY A CLASSIC (non-module) SCRIPT?
 *   ES modules are deferred — they run only after the whole page is parsed,
 *   so the admin page would flash on screen before redirecting. A classic
 *   script in <head> runs immediately and blocks rendering until it decides.
 *   (That is also why it cannot `import` from session.js; the storage key and
 *   role homes below must stay in sync with session.js.)
 *
 * RULES
 *   - No session at all           → index.html?reason=signin_required
 *   - Signed in with another role → that role's own home page
 *     (a parent typing /admin.html lands back on dashboard.html)
 *   - Correct role                → page loads normally
 *
 * ⚠ This is a front-end guard for the prototype. The backend must still
 *   check the role on every request — never trust the browser alone.
 * ---------------------------------------------------------------------------
 */
(function guardRoute() {
  var SESSION_KEY = 'cds_session';
  var ROLE_HOME = { admin: 'admin.html', parent: 'dashboard.html' };

  var requiredRole = document.documentElement.getAttribute('data-required-role');
  if (!requiredRole) return; // public page — nothing to check

  var session = null;
  try {
    session = JSON.parse(window.sessionStorage.getItem(SESSION_KEY));
  } catch (error) {
    session = null; // storage blocked or corrupted → treat as signed out
  }

  if (session && session.role === requiredRole) return; // allowed

  var target = session && ROLE_HOME[session.role]
    ? ROLE_HOME[session.role]
    : 'index.html?reason=signin_required';

  // Hide the page instantly, then replace the history entry so the Back
  // button cannot return to the protected page.
  document.documentElement.style.visibility = 'hidden';
  window.location.replace(target);
}());
