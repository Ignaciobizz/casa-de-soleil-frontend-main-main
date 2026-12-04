/**
 * accountShared.js — pieces shared by signup.html and forgot-password.html
 * ---------------------------------------------------------------------------
 * SOLID — SRP (one job per export):
 *   createPasswordRule()     → FACTORY: builds the password FieldValidator
 *   createConfirmRule()      → FACTORY: "must match the password" validator
 *   PasswordStrengthMeter    → draws the weak / fair / strong bar
 *   PasswordVisibilityToggle → the eye button (same behaviour as index.html)
 *
 * DESIGN PATTERN: STRATEGY — the password rule is a list of strategies from
 *   validators.js. The same rule is reused by BOTH pages, so the policy
 *   lives in one place (DRY): change it here and signup + reset follow.
 * ---------------------------------------------------------------------------
 */

import {
  FieldValidator,
  RequiredStrategy,
  MinLengthStrategy,
  PatternStrategy,
  MatchFieldStrategy,
} from './validators.js';

/** Portal password policy (login also requires 8+ characters). */
export function createPasswordRule() {
  return new FieldValidator([
    new RequiredStrategy('Please create a password.'),
    new MinLengthStrategy(8, 'Use at least 8 characters.'),
    new PatternStrategy(/^(?=.*[A-Za-z])(?=.*\d)/, 'Use at least one letter and one number.'),
  ]);
}

/** @param {HTMLInputElement} passwordInput - the field to compare against */
export function createConfirmRule(passwordInput) {
  return new FieldValidator([
    new RequiredStrategy('Please type the password again.'),
    new MatchFieldStrategy(() => passwordInput.value, 'Passwords do not match.'),
  ]);
}

/* ===========================================================================
 * PasswordStrengthMeter — SRP: show how strong the password is
 *   Markup: <div class="strength" data-level="0"> … .strength__label </div>
 * ======================================================================== */
export class PasswordStrengthMeter {
  static LABELS = ['', 'Weak', 'Fair', 'Strong'];

  constructor(input, meter) {
    this.input = input;
    this.meter = meter;
    this.label = meter.querySelector('.strength__label');
  }

  init() {
    this.input.addEventListener('input', () => this.render());
    this.render();
  }

  /** @returns {0|1|2|3} */
  static score(password) {
    if (!password) return 0;
    const checks = [
      password.length >= 8,
      /[A-Za-z]/.test(password) && /\d/.test(password),
      /[A-Z]/.test(password) && /[a-z]/.test(password),
      /[^A-Za-z0-9]/.test(password) || password.length >= 12,
    ].filter(Boolean).length;
    if (checks <= 1) return 1;
    return checks === 4 ? 3 : 2;
  }

  render() {
    const level = PasswordStrengthMeter.score(this.input.value);
    this.meter.dataset.level = String(level);
    this.label.textContent = PasswordStrengthMeter.LABELS[level];
  }
}

/* ===========================================================================
 * PasswordVisibilityToggle — SRP: show / hide one password field
 * ======================================================================== */
export class PasswordVisibilityToggle {
  constructor(input, button) {
    this.input = input;
    this.button = button;
  }

  init() {
    this.button.addEventListener('click', () => {
      const isHidden = this.input.type === 'password';
      this.input.type = isHidden ? 'text' : 'password';
      this.button.setAttribute('aria-pressed', String(isHidden));
      this.button.setAttribute('aria-label', isHidden ? 'Hide password' : 'Show password');
    });
  }

  /** Wire every [data-toggle-for="<input id>"] button inside a root. */
  static wireAll(root) {
    root.querySelectorAll('[data-toggle-for]').forEach((button) => {
      new PasswordVisibilityToggle(root.querySelector(`#${button.dataset.toggleFor}`), button).init();
    });
  }
}
