/**
 * contactPage.js — Admissions inquiry form + FAQ accordion (contact.html)
 * ---------------------------------------------------------------------------
 * SOLID — SRP:
 *   InquiryService          → sends the inquiry (mock now, api/inquiry.php later)
 *   InquiryFormController   → validation + UI of #inquiry_form
 *   CharacterCounter        → "0 / 1000" under the message box
 *   ExclusiveAccordion      → only one FAQ answer open per column
 *
 * DESIGN PATTERN: STRATEGY
 *   Every field's rule is a FieldValidator holding strategy objects from
 *   validators.js (Required, Email, PhoneNumber, MinLength). The controller
 *   never contains regexes itself.
 *
 * SOLID — DIP: the controller receives its service and FormFeedback helper
 *   through the constructor, so the mock can be swapped for the real API
 *   without touching the controller.
 * ---------------------------------------------------------------------------
 */

import {
  FieldValidator,
  RequiredStrategy,
  EmailStrategy,
  PhoneNumberStrategy,
  MinLengthStrategy,
} from './validators.js';
import { FormFeedback } from './formFeedback.js';

/* ===========================================================================
 * InquiryService — SRP: backend communication only
 * ======================================================================== */
class InquiryService {
  /** BACKEND HOOK: set USE_MOCK = false once api/inquiry.php exists. */
  static ENDPOINT = 'api/inquiry.php';
  static USE_MOCK = true;

  /**
   * @param {Record<string, string>} payload - same names as the <form> fields
   * @returns {Promise<{ success: boolean, message: string, ticket?: string }>}
   */
  async send(payload) {
    if (!InquiryService.USE_MOCK) {
      const response = await fetch(InquiryService.ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (!response.ok) return { success: false, message: 'We could not send your message. Please try again.' };
      return response.json();
    }

    const ticket = `INQ-${new Date().getFullYear()}-${String(Math.floor(1000 + Math.random() * 9000))}`;
    return new Promise((resolve) => setTimeout(() => resolve({ success: true, ticket, message: '' }), 700));
  }
}

/* ===========================================================================
 * InquiryFormController — SRP: the inquiry form's behaviour only
 * ======================================================================== */
class InquiryFormController {
  static CONTACT_LABELS = { email: 'email', phone: 'a phone call', sms_viber: 'SMS / Viber' };

  constructor(form, service, feedback) {
    this.form = form;
    this.service = service;
    this.feedback = feedback;
    this.submitButton = form.querySelector('#inquiry_submit');

    // STRATEGY PATTERN: one FieldValidator (list of strategies) per field.
    this.rules = {
      guardian_full_name: new FieldValidator([
        new RequiredStrategy('Please enter your full name.'),
        new MinLengthStrategy(3, 'Please enter your full name.'),
      ]),
      inquiry_email: new FieldValidator([
        new RequiredStrategy('Email address is required.'),
        new EmailStrategy(),
      ]),
      contact_number: new FieldValidator([
        new RequiredStrategy('Mobile number is required.'),
        new PhoneNumberStrategy(),
      ]),
      child_name: new FieldValidator([new MinLengthStrategy(2, 'Name looks too short.')], { optional: true }),
      grade_interest: new FieldValidator([new RequiredStrategy('Please choose a program.')]),
      inquiry_topic: new FieldValidator([new RequiredStrategy('Please choose a topic.')]),
      inquiry_message: new FieldValidator([
        new RequiredStrategy('Please type your message.'),
        new MinLengthStrategy(20, 'Please add a little more detail (at least 20 characters).'),
      ]),
      privacy_consent: new FieldValidator([
        new RequiredStrategy('Please agree so we can reply to your inquiry.'),
      ]),
    };
  }

  init() {
    this.#prefillFromLink();
    this.feedback.clearOnEdit(...Object.keys(this.rules));
    this.form.addEventListener('submit', (event) => this.#submit(event));
  }

  /** "Schedule a Campus Tour" buttons link to contact.html?topic=campus_tour */
  #prefillFromLink() {
    const topic = new URLSearchParams(window.location.search).get('topic');
    const select = this.form.elements.inquiry_topic;
    if ([...select.options].some((option) => option.value && option.value === topic)) select.value = topic;
  }

  /** Checkbox → '1' or '' so RequiredStrategy can judge it like text. */
  #valueOf(name) {
    const field = this.form.elements[name];
    return field.type === 'checkbox' ? (field.checked ? field.value : '') : field.value;
  }

  #validateAll() {
    // Run EVERY rule (no short-circuit) so all errors show at once.
    const results = Object.entries(this.rules)
      .map(([name, rule]) => this.feedback.check(name, rule, this.#valueOf(name)));
    return !results.includes(false);
  }

  async #submit(event) {
    event.preventDefault();
    this.feedback.hideAlert();
    if (!this.#validateAll()) {
      this.feedback.focusFirstInvalid();
      return;
    }

    // Field names = backend column names (backend-ready payload).
    const payload = Object.fromEntries(new FormData(this.form));
    payload.privacy_consent = payload.privacy_consent ? '1' : '0';

    this.#setLoading(true);
    try {
      const response = await this.service.send(payload);
      if (!response.success) {
        this.feedback.showAlert(response.message);
        return;
      }
      const via = InquiryFormController.CONTACT_LABELS[payload.preferred_contact] ?? 'email';
      this.form.reset();
      this.form.dispatchEvent(new Event('input')); // resets the character counter
      this.feedback.showAlert(
        `Thank you! Your inquiry ${response.ticket} was sent. Our admissions team will reply by ${via} within one working day.`,
        'success',
      );
      this.feedback.alertEl?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    } catch {
      this.feedback.showAlert('Unable to reach the server. Please try again, or call 0926 330 4823.');
    } finally {
      this.#setLoading(false);
    }
  }

  #setLoading(isLoading) {
    this.submitButton.disabled = isLoading;
    this.submitButton.firstChild.textContent = isLoading ? 'Sending… ' : 'Send Inquiry Message ';
  }
}

/* ===========================================================================
 * CharacterCounter — SRP: live "n / max" label
 * ======================================================================== */
class CharacterCounter {
  constructor(field, label) {
    this.field = field;
    this.label = label;
  }

  init() {
    const update = () => { this.label.textContent = `${this.field.value.length} / ${this.field.maxLength}`; };
    this.field.form.addEventListener('input', update);
    update();
  }
}

/* ===========================================================================
 * ExclusiveAccordion — SRP: opening one <details> closes its siblings
 * ======================================================================== */
class ExclusiveAccordion {
  constructor(root) {
    this.root = root;
  }

  init() {
    // "toggle" doesn't bubble, so listen in the capture phase.
    this.root.addEventListener('toggle', (event) => {
      const opened = event.target;
      if (!(opened instanceof HTMLDetailsElement) || !opened.open) return;
      opened.parentElement.querySelectorAll(':scope > details[open]').forEach((other) => {
        if (other !== opened) other.open = false;
      });
    }, true);
  }
}

/* ---------- Bootstrap ---------- */
const form = document.getElementById('inquiry_form');
if (form) {
  new InquiryFormController(
    form,
    new InquiryService(),
    new FormFeedback(form, document.getElementById('inquiry_alert')),
  ).init();
  new CharacterCounter(form.elements.inquiry_message, form.querySelector('[data-render="message_count"]')).init();
}

const accordion = document.querySelector('[data-accordion]');
if (accordion) new ExclusiveAccordion(accordion).init();
