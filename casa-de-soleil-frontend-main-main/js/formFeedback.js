/**
 * formFeedback.js — shared error display for portal forms
 * ---------------------------------------------------------------------------
 * SOLID — SRP: FormFeedback only SHOWS validation results (red border,
 *   message under the field, form-level alert). The RULES themselves come
 *   from validators.js (STRATEGY pattern), so a page simply says:
 *
 *     const feedback = new FormFeedback(form, alertEl);
 *     feedback.check('mobile_number', new FieldValidator([new PhoneNumberStrategy()]));
 *
 * Convention (same as the login + enrollment forms):
 *   <input id="mobile_number" name="mobile_number" aria-describedby="mobile_number_error">
 *   <p class="form-error" id="mobile_number_error"></p>
 * ---------------------------------------------------------------------------
 */
export class FormFeedback {
  /**
   * @param {HTMLFormElement} form
   * @param {HTMLElement} [alertEl] - optional form-level .form-alert box
   */
  constructor(form, alertEl = null) {
    this.form = form;
    this.alertEl = alertEl;
  }

  /**
   * Validate one field with a FieldValidator and show the result.
   * @param {string} name - field name (also its id)
   * @param {import('./validators.js').FieldValidator} validator
   * @param {*} [value] - defaults to the field's value (pass a File for uploads)
   * @returns {boolean} true when valid
   */
  check(name, validator, value) {
    const input = this.form.elements[name];
    const { valid, message } = validator.validate(value ?? input.value);
    if (valid) this.clear(name);
    else this.#markInvalid(input, message);
    return valid;
  }

  /** Remove the error from one field. */
  clear(name) {
    const input = this.form.elements[name];
    input.classList.remove('is-invalid');
    input.removeAttribute('aria-invalid');
    const errorEl = this.form.querySelector(`#${input.id}_error`);
    if (errorEl) errorEl.textContent = '';
  }

  /** Clear a field's error as soon as the user edits it. */
  clearOnEdit(...names) {
    names.forEach((name) => {
      const input = this.form.elements[name];
      input.addEventListener(input.type === 'file' || input.tagName === 'SELECT' ? 'change' : 'input', () => this.clear(name));
    });
  }

  focusFirstInvalid() {
    this.form.querySelector('.is-invalid')?.focus();
  }

  showAlert(message, type = 'error') {
    if (!this.alertEl) return;
    this.alertEl.textContent = message;
    this.alertEl.className = `form-alert form-alert--${type}`;
    this.alertEl.hidden = false;
  }

  hideAlert() {
    if (this.alertEl) this.alertEl.hidden = true;
  }

  #markInvalid(input, message) {
    input.classList.add('is-invalid');
    input.setAttribute('aria-invalid', 'true');
    const errorEl = this.form.querySelector(`#${input.id}_error`);
    if (errorEl) errorEl.textContent = message;
  }
}
