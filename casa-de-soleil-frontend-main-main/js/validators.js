/**
 * validators.js
 * ---------------------------------------------------------------------------
 * DESIGN PATTERN: STRATEGY
 *   Each validation rule is its own interchangeable "strategy" class that
 *   shares one interface: validate(value) -> { valid, message }.
 *   The FieldValidator (the "context") doesn't know HOW a rule works — it just
 *   runs whichever strategies it was given. To add a new rule we write a new
 *   class; we never edit existing ones (Open/Closed Principle).
 *
 * SOLID — SINGLE RESPONSIBILITY PRINCIPLE (SRP):
 *   This module ONLY decides whether data is valid. It never touches the DOM,
 *   never shows error messages on screen, and never talks to the server.
 *   (UI work lives in auth.js; later, file uploads will reuse these too.)
 * ---------------------------------------------------------------------------
 */

/* ===========================================================================
 * Strategy interface (abstract base class)
 * ======================================================================== */
export class ValidationStrategy {
  /**
   * @param {string} message - Error message shown when validation fails.
   */
  constructor(message) {
    if (new.target === ValidationStrategy) {
      throw new TypeError('ValidationStrategy is abstract; extend it instead.');
    }
    this.message = message;
  }

  /**
   * @param {*} value - The value to check.
   * @returns {{ valid: boolean, message: string }}
   */
  validate(value) {
    throw new Error('validate() must be implemented by the subclass.');
  }

  /** Helper so every subclass returns results in the same shape. */
  result(isValid) {
    return { valid: isValid, message: isValid ? '' : this.message };
  }
}

/* ===========================================================================
 * Concrete strategies — TEXT INPUTS
 * ======================================================================== */

/** Field must not be empty (whitespace counts as empty). */
export class RequiredStrategy extends ValidationStrategy {
  constructor(message = 'This field is required.') {
    super(message);
  }

  validate(value) {
    return this.result(String(value ?? '').trim().length > 0);
  }
}

/** Value must look like an e-mail address (name@domain.tld). */
export class EmailStrategy extends ValidationStrategy {
  constructor(message = 'Please enter a valid email address.') {
    super(message);
  }

  validate(value) {
    const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
    return this.result(EMAIL_PATTERN.test(String(value).trim()));
  }
}

/** Value must have at least `min` characters. */
export class MinLengthStrategy extends ValidationStrategy {
  constructor(min, message = `Must be at least ${min} characters.`) {
    super(message);
    this.min = min;
  }

  validate(value) {
    return this.result(String(value ?? '').length >= this.min);
  }
}

/** Value must match a custom regular expression (e.g., phone, LRN). */
export class PatternStrategy extends ValidationStrategy {
  constructor(pattern, message = 'Invalid format.') {
    super(message);
    this.pattern = pattern;
  }

  validate(value) {
    return this.result(this.pattern.test(String(value ?? '')));
  }
}

/** Philippine mobile number: 09XXXXXXXXX or +639XXXXXXXXX (spaces/dashes OK). */
export class PhoneNumberStrategy extends ValidationStrategy {
  constructor(message = 'Enter a valid PH mobile number (e.g., +63 917 123 4567).') {
    super(message);
  }

  validate(value) {
    const digitsOnly = String(value ?? '').replace(/[\s-]/g, '');
    return this.result(/^(\+63|0)9\d{9}$/.test(digitsOnly));
  }
}

/** Date (YYYY-MM-DD) must be today or earlier — e.g., a date of birth. */
export class PastDateStrategy extends ValidationStrategy {
  constructor(message = 'Date cannot be in the future.') {
    super(message);
  }

  validate(value) {
    const date = new Date(value);
    return this.result(!Number.isNaN(date.getTime()) && date <= new Date());
  }
}

/**
 * Value must equal another field's CURRENT value (e.g. "Confirm Password").
 * Added for signup.html / forgot-password.html as a NEW class — no existing
 * strategy was edited (Open/Closed Principle).
 * @param {() => string} getOtherValue - read lazily, at validation time
 */
export class MatchFieldStrategy extends ValidationStrategy {
  constructor(getOtherValue, message = 'Values do not match.') {
    super(message);
    this.getOtherValue = getOtherValue;
  }

  validate(value) {
    return this.result(String(value ?? '') === String(this.getOtherValue() ?? ''));
  }
}

/* ===========================================================================
 * Concrete strategies — FILE ATTACHMENTS (used by the enrollment form, Step 3)
 * ======================================================================== */

/** File must be one of the allowed MIME types (e.g., PDF, JPG, PNG). */
export class FileTypeStrategy extends ValidationStrategy {
  constructor(allowedTypes, message = 'File type is not allowed.') {
    super(message);
    this.allowedTypes = allowedTypes;
  }

  validate(file) {
    return this.result(Boolean(file) && this.allowedTypes.includes(file.type));
  }
}

/** File must not be larger than `maxMB` megabytes. */
export class FileSizeStrategy extends ValidationStrategy {
  constructor(maxMB, message = `File must be ${maxMB} MB or smaller.`) {
    super(message);
    this.maxBytes = maxMB * 1024 * 1024;
  }

  validate(file) {
    return this.result(Boolean(file) && file.size <= this.maxBytes);
  }
}

/* ===========================================================================
 * Context — runs a list of strategies against one value
 * ======================================================================== */
export class FieldValidator {
  /**
   * @param {ValidationStrategy[]} strategies - Rules checked in order.
   * @param {{ optional?: boolean }} options - optional: an EMPTY value is
   *        accepted without running the rules (e.g., the LRN field).
   */
  constructor(strategies = [], { optional = false } = {}) {
    this.strategies = strategies;
    this.optional = optional;
  }

  /** Swap strategies at runtime (the key benefit of the Strategy pattern). */
  setStrategies(strategies) {
    this.strategies = strategies;
    return this;
  }

  /**
   * Runs each strategy; stops at the FIRST failure so the user sees one
   * clear message at a time.
   * @returns {{ valid: boolean, message: string }}
   */
  validate(value) {
    const isEmpty = value === null || value === undefined || String(value).trim() === '';
    if (this.optional && isEmpty) return { valid: true, message: '' };

    for (const strategy of this.strategies) {
      const outcome = strategy.validate(value);
      if (!outcome.valid) return outcome;
    }
    return { valid: true, message: '' };
  }
}
