/**
 * forgotPassword.js — 3-step password reset (forgot-password.html)
 *   Enter Email  →  Reset Link Sent  →  Create New Password  →  login
 * ---------------------------------------------------------------------------
 * DESIGN PATTERN: STATE
 *   The page behaves differently in each step, so each step is its own STATE
 *   object (RequestState, LinkSentState, NewPasswordState) with the same
 *   interface: { step, panel, title, subtitle, enter() }.
 *   PasswordResetFlow is the CONTEXT: it holds the current state and calls
 *   transitionTo(). There is no big if/else on "which step am I on?" — adding
 *   a step (e.g. an OTP code) = adding one new State class (Open/Closed).
 *
 * Also used:
 *   - STRATEGY: validators.js rules (Email, shared password FACTORY rule).
 *   - SRP: PasswordResetService only talks to the backend; FormFeedback
 *     only shows errors; the States only decide what each step does.
 *
 * SECURITY NOTE: step 1 always answers "if an account exists…" so the page
 *   never reveals which e-mails are registered (prevents account probing).
 * ---------------------------------------------------------------------------
 */

import { FieldValidator, RequiredStrategy, EmailStrategy } from './validators.js';
import { FormFeedback } from './formFeedback.js';
import {
  createPasswordRule,
  createConfirmRule,
  PasswordStrengthMeter,
  PasswordVisibilityToggle,
} from './accountShared.js';

/* ===========================================================================
 * PasswordResetService — SRP: backend communication only
 * ======================================================================== */
class PasswordResetService {
  /** BACKEND HOOK: set USE_MOCK = false once both endpoints exist. */
  static REQUEST_ENDPOINT = 'api/password-reset-request.php';
  static RESET_ENDPOINT = 'api/password-reset.php';
  static USE_MOCK = true;

  /**
   * Real server: e-mails a one-time link (…/forgot-password.html?token=…)
   * and returns NO token. The mock returns one so the demo can continue.
   */
  async requestLink(reset_email) {
    if (!PasswordResetService.USE_MOCK) {
      await fetch(PasswordResetService.REQUEST_ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reset_email }),
      });
      return { success: true };
    }
    const demoToken = Math.random().toString(36).slice(2, 12);
    return PasswordResetService.#delay({ success: true, demoToken });
  }

  async resetPassword({ reset_token, new_password, confirm_new_password }) {
    if (!PasswordResetService.USE_MOCK) {
      const response = await fetch(PasswordResetService.RESET_ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reset_token, new_password, confirm_new_password }),
      });
      return response.json();
    }
    return PasswordResetService.#delay(reset_token
      ? { success: true, message: 'Password updated. Redirecting to log in…' }
      : { success: false, message: 'This reset link is invalid or has expired. Please request a new one.' });
  }

  static #delay(value) {
    return new Promise((resolve) => setTimeout(() => resolve(value), 700));
  }
}

/* ===========================================================================
 * STATE interface (abstract) + the three concrete states
 * ======================================================================== */
class ResetState {
  /** @param {PasswordResetFlow} flow - the CONTEXT */
  constructor(flow) {
    if (new.target === ResetState) throw new TypeError('ResetState is abstract.');
    this.flow = flow;
  }

  /** Called by the context every time this state becomes current. */
  enter() {}
}

/* ---------- Step 1: Enter Email ---------- */
class RequestState extends ResetState {
  step = 1;
  panel = 'request';
  title = 'Forgot Your Password?';
  subtitle = "Enter your account email and we'll send you a reset link.";

  constructor(flow) {
    super(flow);
    this.form = document.getElementById('reset_request_form');
    this.feedback = new FormFeedback(this.form, document.getElementById('reset_request_alert'));
    this.rule = new FieldValidator([new RequiredStrategy('Email address is required.'), new EmailStrategy()]);
    this.button = this.form.querySelector('#reset_request_submit');

    this.feedback.clearOnEdit('reset_email');
    this.form.addEventListener('submit', (event) => this.#submit(event));
  }

  enter() {
    this.form.elements.reset_email.value = this.flow.email;
    this.form.elements.reset_email.focus();
  }

  async #submit(event) {
    event.preventDefault();
    this.feedback.hideAlert();
    if (!this.feedback.check('reset_email', this.rule)) {
      this.feedback.focusFirstInvalid();
      return;
    }

    this.button.disabled = true;
    this.button.textContent = 'Sending…';
    try {
      const email = this.form.elements.reset_email.value.trim();
      const response = await this.flow.service.requestLink(email);
      this.flow.email = email;
      this.flow.token = response.demoToken ?? '';
      this.flow.transitionTo('sent');
    } catch {
      this.feedback.showAlert('Unable to reach the server. Please try again.');
    } finally {
      this.button.disabled = false;
      this.button.textContent = 'Send Reset Link';
    }
  }
}

/* ---------- Step 2: Reset Link Sent ---------- */
class LinkSentState extends ResetState {
  static COOLDOWN_SECONDS = 30;

  step = 2;
  panel = 'sent';
  title = 'Check Your Email';
  subtitle = 'We sent you a secure link to reset your password.';

  #timer = null;

  constructor(flow) {
    super(flow);
    this.root = document.querySelector('[data-state-panel="sent"]');
    this.resendButton = this.root.querySelector('[data-action="resend"]');

    this.root.querySelector('[data-action="open_link"]').addEventListener('click', () => {
      // Same result as clicking the e-mail link: arrive with ?token=…
      this.flow.openResetLink(this.flow.token);
    });
    this.root.querySelector('[data-action="change_email"]').addEventListener('click', () => {
      this.flow.transitionTo('request');
    });
    this.resendButton.addEventListener('click', () => this.#resend());
  }

  enter() {
    this.root.querySelector('[data-render="sent_email"]').textContent = this.flow.email;
    this.#startCooldown();
  }

  async #resend() {
    this.resendButton.disabled = true;
    const response = await this.flow.service.requestLink(this.flow.email);
    this.flow.token = response.demoToken ?? this.flow.token;
    this.#startCooldown();
  }

  /** Stops parents from spamming "Resend" (and the mail server). */
  #startCooldown() {
    clearInterval(this.#timer);
    let left = LinkSentState.COOLDOWN_SECONDS;
    const tick = () => {
      this.resendButton.disabled = left > 0;
      this.resendButton.textContent = left > 0 ? `Resend Email (${left}s)` : 'Resend Email';
      if (left-- <= 0) clearInterval(this.#timer);
    };
    tick();
    this.#timer = setInterval(tick, 1000);
  }
}

/* ---------- Step 3: Create New Password ---------- */
class NewPasswordState extends ResetState {
  static REDIRECT_DELAY_MS = 1200;

  step = 3;
  panel = 'reset';
  title = 'Create a New Password';
  subtitle = 'Choose a strong password you have not used before.';

  constructor(flow) {
    super(flow);
    this.form = document.getElementById('new_password_form');
    this.feedback = new FormFeedback(this.form, document.getElementById('new_password_alert'));
    this.button = this.form.querySelector('#new_password_submit');
    this.rules = {
      new_password: createPasswordRule(),
      confirm_new_password: createConfirmRule(this.form.elements.new_password),
    };

    this.feedback.clearOnEdit('new_password', 'confirm_new_password');
    PasswordVisibilityToggle.wireAll(this.form);
    new PasswordStrengthMeter(this.form.elements.new_password, this.form.querySelector('[data-strength-for="new_password"]')).init();
    this.form.addEventListener('submit', (event) => this.#submit(event));
  }

  enter() {
    this.form.elements.reset_token.value = this.flow.token;
    this.form.elements.new_password.focus();
  }

  async #submit(event) {
    event.preventDefault();
    this.feedback.hideAlert();
    const results = Object.entries(this.rules).map(([name, rule]) => this.feedback.check(name, rule));
    if (results.includes(false)) {
      this.feedback.focusFirstInvalid();
      return;
    }

    this.button.disabled = true;
    this.button.textContent = 'Saving…';
    try {
      const response = await this.flow.service.resetPassword(Object.fromEntries(new FormData(this.form)));
      if (!response.success) {
        this.feedback.showAlert(response.message);
        this.#resetButton();
        return;
      }
      this.feedback.showAlert(response.message, 'success');
      this.flow.markAllDone();
      setTimeout(() => window.location.replace('index.html?reason=password_reset'), NewPasswordState.REDIRECT_DELAY_MS);
    } catch {
      this.feedback.showAlert('Unable to reach the server. Please try again.');
      this.#resetButton();
    }
  }

  #resetButton() {
    this.button.disabled = false;
    this.button.textContent = 'Save New Password';
  }
}

/* ===========================================================================
 * PasswordResetFlow — the STATE pattern's CONTEXT
 * ======================================================================== */
class PasswordResetFlow {
  constructor(service) {
    this.service = service;
    this.email = '';
    this.token = '';
    this.states = {
      request: new RequestState(this),
      sent: new LinkSentState(this),
      reset: new NewPasswordState(this),
    };
    this.current = null;

    this.titleEl = document.querySelector('[data-render="title"]');
    this.subtitleEl = document.querySelector('[data-render="subtitle"]');
    this.panels = document.querySelectorAll('[data-state-panel]');
    this.progress = document.querySelectorAll('[data-progress]');
  }

  /** Arriving from the e-mail link (?token=…) skips straight to step 3. */
  start() {
    const params = new URLSearchParams(window.location.search);
    this.token = params.get('token') ?? '';
    this.email = params.get('email') ?? '';
    this.transitionTo(this.token ? 'reset' : 'request', { focusTitle: false });
  }

  /** Change state: swap panels, title and progress dots, then enter(). */
  transitionTo(name, { focusTitle = true } = {}) {
    this.current = this.states[name];
    this.panels.forEach((panel) => { panel.hidden = panel.dataset.statePanel !== this.current.panel; });
    this.titleEl.textContent = this.current.title;
    this.subtitleEl.textContent = this.current.subtitle;
    this.#paintProgress(this.current.step);
    if (focusTitle) this.titleEl.focus({ preventScroll: true });
    this.current.enter();
  }

  /** Demo stand-in for clicking the link inside the e-mail. */
  openResetLink(token) {
    const url = new URL(window.location.href);
    url.searchParams.set('token', token);
    window.history.replaceState(null, '', url);
    this.token = token;
    this.transitionTo('reset');
  }

  markAllDone() {
    this.#paintProgress(this.progress.length + 1);
  }

  #paintProgress(step) {
    this.progress.forEach((item) => {
      const n = Number(item.dataset.progress);
      item.classList.toggle('is-done', n < step);
      item.classList.toggle('is-current', n === step);
      item.querySelector('.reset-progress__dot').textContent = n < step ? '✓' : String(n);
      if (n === step) item.setAttribute('aria-current', 'step');
      else item.removeAttribute('aria-current');
    });
  }
}

/* ---------- Bootstrap ---------- */
new PasswordResetFlow(new PasswordResetService()).start();
