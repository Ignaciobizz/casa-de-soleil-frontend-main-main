/**
 * paymentFlow.js — Payment step after Step 4 (enroll.html)
 * ---------------------------------------------------------------------------
 * Screens handled here (Figma):
 *   2E FP / 2E ONSITE → "Select Payment Method & Option" modal
 *   2F FP             → "Enrollment Payment Successful!" modal + credentials
 *   2F ONSITE         → "Application Submitted – Pending Cashier Payment"
 *   2F receipts       → printable Clearance Order Slip (print / save as PDF)
 *
 * DESIGN PATTERN: STRATEGY (context + strategies live in paymentStrategy.js)
 *   The controller only does:
 *       processor.setStrategy(PAYMENT_STRATEGIES[selectedMethod]);
 *   and then asks the processor for totals, the reference number, the
 *   receipt and the confirmation screen. No if/else on the payment method.
 *
 * SOLID — SRP: three classes, one job each.
 *   PaymentService        → talks to api/payment.php (mocked for now)
 *   PaymentView           → reads/writes the DOM (never decides amounts)
 *   PaymentFlowController → reacts to clicks and runs the checkout steps
 *
 * Security: all values are written with textContent (never innerHTML).
 * ---------------------------------------------------------------------------
 */

import {
  PaymentProcessor,
  PAYMENT_STRATEGIES,
  PaymentMethods,
  PaymentPlans,
  ALL_PLANS,
  formatPeso,
  formatAmount,
} from './paymentStrategy.js';
import { SessionManager, Roles } from './session.js';

/* ---------------------------------------------------------------------------
 * Simulated branded gateways (Screen 2). Colours live in css/style.css
 * ([data-theme="gcash|maya|card"]); this table only holds the wording.
 * ------------------------------------------------------------------------ */
const GATEWAYS = Object.freeze({
  gcash: {
    brand: 'GCash',
    headline: 'Securely complete the payment with your GCash app',
    sub: 'Log in to GCash and scan this QR with the QR Scanner',
    notice: 'Do not close this window until your payment is confirmed.',
    payLabel: 'Pay Now →',
    refLabel: 'GCash Ref. No.',
  },
  maya: {
    brand: 'maya',
    headline: 'Log in to Maya and scan this QR with the QR Scanner',
    sub: '',
    notice: 'Securely complete the payment with your Maya app',
    payLabel: 'Pay Now →',
    refLabel: 'Maya Ref. No.',
  },
  card: {
    brand: 'VISA CHECKOUT',
    headline: '',
    sub: 'Securely complete your tuition payment with Credit or Debit Card',
    notice: '',
    payLabel: null, // "Pay ₱XX,XXX.XX" — built from the amount
    refLabel: 'Card Auth / Ref. No.',
  },
});

const MAYA_QR_SECONDS = 15 * 60 - 2; // shows "14:58" when the gateway opens
const GATEWAY_REDIRECT_MS = 3000;

function randomDigits(length) {
  return Array.from(crypto.getRandomValues(new Uint32Array(length)), (v) => v % 10).join('');
}

/** Provider-style reference numbers for the simulated gateways. */
function makeProviderReference(provider) {
  if (provider === 'gcash') return `${randomDigits(4)} ${randomDigits(3)} ${randomDigits(6)}`;
  if (provider === 'maya') return `MY${randomDigits(10)}`;
  return `VS-${randomDigits(6)}-${randomDigits(4)}`;
}

/**
 * One-line description of what follows the "Upon Enrollment" payment, e.g.
 * "Balance ₱16,594.50 • 9 × ₱1,843.83" (empty when nothing is left).
 */
function describeBalance({ remainingBalance, installmentCount, installmentAmount }) {
  if (remainingBalance <= 0) return 'Paid in full • No remaining balance';
  return `Balance ${formatPeso(remainingBalance)} • ${installmentCount} × ${formatPeso(installmentAmount)}`;
}

/* ===========================================================================
 * PaymentService — SRP: backend communication only
 * ======================================================================== */
export class PaymentService {
  /** BACKEND HOOK: flip USE_MOCK to false once api/payment.php exists. */
  static USE_MOCK = true;

  /**
   * @param {HTMLFormElement} form - #payment_form (hidden fields already filled)
   * @returns {Promise<{success: boolean, message?: string}>}
   */
  async submit(form, extra = {}) {
    if (PaymentService.USE_MOCK) {
      return new Promise((resolve) => setTimeout(() => resolve({ success: true, ...extra }), 1100));
    }

    const response = await fetch(form.action, { method: 'POST', body: new FormData(form) });
    if (!response.ok) return { success: false, message: 'Payment could not be processed. Please try again.' };
    return response.json();
  }
}

/* ===========================================================================
 * PaymentView — SRP: everything the parent sees
 * ======================================================================== */

const DATE_FORMATS = {
  short: { month: 'short', day: 'numeric', year: 'numeric' },   // Sep 27, 2026
  long: { month: 'long', day: '2-digit', year: 'numeric' },     // October 01, 2026
  time: { hour: '2-digit', minute: '2-digit', hour12: true },   // 09:15 PM
};

export class PaymentView {
  #countdownTimer = null;

  constructor(doc = document) {
    this.doc = doc;
    this.modal = doc.getElementById('payment_modal');
    this.form = doc.getElementById('payment_form');
    this.panels = {
      select: this.modal.querySelector('[data-payment-panel="select"]'),
      ewallet: this.modal.querySelector('[data-payment-panel="ewallet"]'),
      success: this.modal.querySelector('[data-payment-panel="success"]'),
    };
    this.options = [...this.modal.querySelectorAll('[data-pay-option]')];
    this.confirmBtn = doc.getElementById('btn_confirm_payment');
    this.alert = doc.getElementById('payment_alert');

    // Modal 1 — Complete Enrollment Payment (GCash / Maya / Card)
    this.ewalletSubmitBtn = doc.getElementById('btn_submit_ewallet');
    this.ewalletAlert = doc.getElementById('ewallet_alert');

    // Screen 2 — simulated gateway overlay
    this.gateway = doc.getElementById('gateway_overlay');
    this.gatewayAlert = doc.getElementById('gateway_alert');
    this.gatewayPayBtn = doc.getElementById('btn_gateway_pay');

    this.wizardView = doc.querySelector('main.wizard');
    this.slipView = doc.getElementById('cashier_slip_view');
    this.clearance = doc.getElementById('clearance_slip');
    this.zoomLabel = doc.getElementById('clearance_zoom_level');
    this.zoom = 1;
  }

  /* ---------------- Reading the parent's choice ---------------- */

  get selectedMethod() {
    return this.form.elements.payment_method.value || PaymentMethods.ONLINE;
  }

  get selectedPlan() {
    return this.doc.querySelector('input[name="payment_plan"]:checked')?.value ?? PaymentPlans.CASH;
  }

  /* ---------------- Modal open / close ---------------- */

  openModal() {
    this.#showPanel('select');
    this.clearError();
    this.modal.hidden = false;
    this.doc.body.classList.add('has-modal');
    this.doc.getElementById('payment_modal_title').focus(); // screen readers announce the dialog
  }

  closeModal() {
    this.modal.hidden = true;
    this.doc.body.classList.remove('has-modal');
  }

  get isModalOpen() {
    return !this.modal.hidden;
  }

  /* ---------------- Rendering ---------------- */

  /** Header line: "Application Ref: … • Student: … (Kindergarten 1)" */
  renderEnrollee(enrollee) {
    this.#fill({
      application_reference: enrollee.applicationReference,
      student_name: enrollee.studentName,
      grade_label: enrollee.gradeLabel,
      grade_paren: enrollee.gradeLabel ? `(${enrollee.gradeLabel})` : '',
      grade_sy: `${enrollee.gradeLabel || 'Grade Level'} • SY 2026–2027`,
      lrn: enrollee.lrn || 'Not provided',
      guardian_name: enrollee.guardianName,
      guardian_contact: enrollee.guardianContact,
      guardian_email: enrollee.guardianEmail,
    });
  }

  /**
   * Prices printed on the five plan cards (Cash, Semi-Annual, Quarterly,
   * Monthly, Easy-Payment) for the enrollee's fee level.
   * @param {Record<string, object>} totalsByPlan - { cash: totals, … }
   */
  renderPlanCards(totalsByPlan) {
    ALL_PLANS.forEach((plan) => {
      const totals = totalsByPlan[plan];
      this.#fill({
        [`plan_${plan}_upon`]: formatPeso(totals.amountDue),
        [`plan_${plan}_total`]: `Total ${formatPeso(totals.totalFee)}`,
        [`plan_${plan}_note`]: describeBalance(totals),
        [`plan_${plan}_schedule`]: totals.scheduleNote, // Cash has no schedule line (no such element)
      });
    });
  }

  /**
   * Redraw the modal for the current strategy's quote:
   * selected card, summary box, fee breakdown and confirm button.
   */
  renderQuote(method, { totals, summary, confirmLabel }) {
    this.options.forEach((card) => card.classList.toggle('is-selected', card.dataset.payOption === method));

    this.#fill({
      fee_level_label: `${totals.levelLabel} • ${totals.planLabel}`,
      total_fee: formatPeso(totals.totalFee, { space: true }),
      fee_breakdown: `Tuition ${formatPeso(totals.tuitionFee)} + Misc. ${formatPeso(totals.miscFees)}`,
      due_label: summary.dueLabel,
      amount_due: formatPeso(totals.amountDue, { space: true }),
      amount_due_compact: formatPeso(totals.amountDue),
      plan_subtitle: `${totals.planLabel} Plan • ${summary.dueNote}`,
      balance_pill: `${formatPeso(totals.remainingBalance)} Balance`,
      due_note: summary.dueNote,
      remaining_balance: formatPeso(totals.remainingBalance, { space: true }),
      balance_note: summary.balanceNote,
    });
    this.modal.querySelector('[data-pay="due_note"]').dataset.tone = summary.dueTone;
    this.modal.querySelector('[data-pay-settled]').hidden = !summary.isSettled;
    this.modal.querySelector('[data-pay="balance_note"]').hidden = summary.isSettled;

    this.confirmBtn.querySelector('[data-label]').textContent = confirmLabel;
    this.confirmBtn.dataset.idleLabel = confirmLabel;
  }

  /** Copy the order into the hidden inputs so api/payment.php receives it. */
  writeOrderFields(order) {
    const { elements } = this.form;
    elements.application_reference.value = order.applicationReference;
    elements.amount_due.value = order.amountDue.toFixed(2);
    elements.reference_number.value = order.referenceNumber;
    elements.fee_level.value = order.level;
  }

  /** Which online provider was used (sent to api/payment.php with its reference). */
  writeProviderFields(provider, reference) {
    const { elements } = this.form;
    elements.payment_provider.value = provider ?? '';
    elements.provider_reference.value = reference ?? '';
  }

  setBusy(isBusy) {
    this.confirmBtn.disabled = isBusy;
    this.confirmBtn.querySelector('[data-label]').textContent =
      isBusy ? 'Processing…' : this.confirmBtn.dataset.idleLabel;

    this.ewalletSubmitBtn.disabled = isBusy;
    const walletLabel = this.ewalletSubmitBtn.querySelector('[data-label]');
    this.ewalletSubmitBtn.dataset.idleLabel ??= walletLabel.textContent;
    walletLabel.textContent = isBusy ? 'Processing…' : this.ewalletSubmitBtn.dataset.idleLabel;
    this.doc.querySelector('[data-ewallet-back]').disabled = isBusy;

    this.modal.querySelectorAll('[data-modal-close]').forEach((btn) => { btn.disabled = isBusy; });
  }

  showError(message) {
    const target = this.isEwalletOpen ? this.ewalletAlert : this.alert;
    target.textContent = message;
    target.hidden = false;
  }

  clearError() {
    this.alert.hidden = true;
    this.ewalletAlert.hidden = true;
  }

  /* ---------------- E-wallet panel (Complete GCash / Maya Payment) ---------------- */

  get isEwalletOpen() {
    return !this.panels.ewallet.hidden;
  }

  showEwallet() {
    this.clearError();
    this.#showPanel('ewallet');
    this.panels.ewallet.querySelector('#ewallet_title').focus();
  }

  showSelect() {
    this.clearError();
    this.#showPanel('select');
    this.panels.select.querySelector('#payment_modal_title').focus();
  }

  /** Selected online method ("gcash" | "maya" | "card"), or null until one is picked. */
  get selectedWallet() {
    return this.doc.querySelector('input[name="ewallet_provider"]:checked')?.value ?? null;
  }

  /** Highlight the chosen method card and enable "Continue to Payment →". */
  renderMethodChoice() {
    const chosen = this.selectedWallet;
    this.doc.querySelectorAll('[data-method-card]').forEach((card) => {
      card.classList.toggle('is-selected', card.dataset.methodCard === chosen);
    });
    this.ewalletSubmitBtn.disabled = !chosen;
    this.clearError();
  }

  /* ---------------- Screen 2: simulated branded gateway ---------------- */

  get isGatewayOpen() {
    return !this.gateway.hidden;
  }

  /**
   * @param {'gcash'|'maya'|'card'} provider
   * @param {{ amount: number, reference: string, cardholder: string }} details
   */
  openGateway(provider, { amount, reference, cardholder }) {
    const copy = GATEWAYS[provider];
    const gw = this.gateway;
    gw.dataset.theme = provider;

    const set = (key, value) => gw.querySelectorAll(`[data-gw="${key}"]`).forEach((el) => { el.textContent = value; });
    set('brand', copy.brand);
    set('headline', copy.headline);
    set('sub', copy.sub);
    set('notice', copy.notice);
    set('amount', formatPeso(amount));
    set('reference', reference);
    this.gatewayPayBtn.textContent = copy.payLabel ?? `Pay ${formatPeso(amount)}`;
    this.gatewayPayBtn.disabled = false;
    gw.querySelector('[data-gw="qr_alt"]').alt = `${copy.brand} payment QR code`;
    this.doc.getElementById('gw_cardholder').value = cardholder || '';

    gw.querySelectorAll('[data-gw-only]').forEach((el) => {
      el.hidden = !el.dataset.gwOnly.split(' ').includes(provider);
    });
    gw.querySelector('[data-gw-view="pay"]').hidden = false;
    gw.querySelector('[data-gw-view="success"]').hidden = true;
    this.gatewayAlert.hidden = true;

    this.#stopCountdown();
    if (provider === 'maya') this.#startCountdown();

    gw.hidden = false;
    gw.scrollTop = 0;
    this.doc.body.classList.add('has-modal');
    this.gatewayPayBtn.focus({ preventScroll: true });
  }

  closeGateway() {
    this.#stopCountdown();
    this.gateway.hidden = true;
  }

  showGatewayError(message) {
    this.gatewayAlert.textContent = message;
    this.gatewayAlert.hidden = false;
  }

  /** Card form values (the gateway is a simulation — nothing is stored or sent). */
  readCardForm() {
    const value = (id) => this.doc.getElementById(id).value.trim();
    return {
      holder: value('gw_cardholder'),
      number: value('gw_cardnumber'),
      expiry: value('gw_expiry'),
      cvv: value('gw_cvv'),
    };
  }

  /** "Payment Successful!" — same colored banner, rows depend on the method. */
  showGatewaySuccess(provider, { amount, reference, applicationReference, cardLast4 }) {
    this.#stopCountdown();
    const copy = GATEWAYS[provider];
    const when = new Date();
    const stamp = `${when.toLocaleDateString('en-US', DATE_FORMATS.short)} • ${when.toLocaleTimeString('en-US', DATE_FORMATS.time)}`;

    const rows = [
      ['Amount Paid', formatPeso(amount), true],
      ['Merchant', 'Casa De Soleil Child Development Center'],
      ...(provider === 'card'
        ? [['Payment Method', `Visa •••• ${cardLast4}`], [copy.refLabel, reference]]
        : [[copy.refLabel, reference]]),
      ['Application Ref', applicationReference],
      ['Date & Time', stamp],
    ];

    const list = this.doc.getElementById('gateway_receipt_rows');
    list.replaceChildren(...rows.map(([label, value, strong]) => {
      const row = this.doc.createElement('div');
      const dt = this.doc.createElement('dt');
      const dd = this.doc.createElement('dd');
      dt.textContent = label;
      dd.textContent = value;
      if (strong) dd.className = 'gateway__amount';
      row.append(dt, dd);
      return row;
    }));

    this.gateway.querySelector('[data-gw-view="pay"]').hidden = true;
    this.gateway.querySelector('[data-gw-view="success"]').hidden = false;
    this.gateway.scrollTop = 0;
    this.doc.getElementById('gateway_success_title').focus({ preventScroll: true });
  }

  #startCountdown() {
    let seconds = MAYA_QR_SECONDS;
    const label = this.gateway.querySelector('[data-gw="countdown"]');
    const draw = () => {
      label.textContent = `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
    };
    draw();
    this.#countdownTimer = setInterval(() => {
      seconds -= 1;
      draw();
      if (seconds <= 0) {
        this.#stopCountdown();
        this.gatewayPayBtn.disabled = true;
        this.showGatewayError('This QR code has expired. Cancel and start the payment again.');
      }
    }, 1000);
  }

  #stopCountdown() {
    clearInterval(this.#countdownTimer);
    this.#countdownTimer = null;
  }
  /* ---------------- Confirmation screens (called BY the strategies) ---------------- */

  /** OnlinePaymentStrategy.showConfirmation() → Screen 2F FP */
  showOnlineSuccess(receipt) {
    const issued = new Date(receipt.issuedAt);
    this.#fill({
      transaction_id: receipt.transactionId,
      amount_paid_plain: formatAmount(receipt.amountPaid),
      channel_label: receipt.channelLabel,
      remaining_balance_compact: formatPeso(receipt.remainingBalance),
      balance_status: receipt.balanceStatus,
      timestamp: `${issued.toLocaleDateString('en-US', DATE_FORMATS.short)} • ${issued.toLocaleTimeString('en-US', DATE_FORMATS.time)}`,
      portal_username: receipt.portalCredentials.username,
      portal_password: receipt.portalCredentials.temporaryPassword,
    });
    this.#showPanel('success');
    this.panels.success.querySelector('#payment_success_title').focus();
  }

  /** OnsiteCashierStrategy.showConfirmation() → Screen 2F ONSITE */
  showCashierSlip(receipt) {
    this.#fill({
      reference_number: receipt.referenceNumber,
      amount_due: formatPeso(receipt.amountDue, { space: true }),
      amount_due_compact: formatPeso(receipt.amountDue),
      fee_level_label: receipt.levelLabel,
      plan_label: receipt.planLabel,
      tuition_fee: formatPeso(receipt.tuitionFee, { space: true }),
      misc_fees: formatPeso(receipt.miscFees, { space: true }),
      total_fee: formatPeso(receipt.totalFee, { space: true }),
      remaining_balance: formatPeso(receipt.remainingBalance, { space: true }),
      balance_breakdown: describeBalance(receipt),
      schedule_note: receipt.remainingBalance > 0 ? receipt.scheduleNote : 'No installments — paid in full upon enrollment.',
      date_issued: new Date(receipt.issuedAt).toLocaleDateString('en-US', DATE_FORMATS.short),
      payment_deadline: new Date(receipt.paymentDeadline).toLocaleDateString('en-US', DATE_FORMATS.long),
      file_name: `Cashier_Order_Slip_${receipt.referenceNumber}.pdf`,
    });

    this.closeModal();
    this.wizardView.hidden = true;
    this.slipView.hidden = false;
    window.scrollTo({ top: 0 });
    this.doc.getElementById('cashier_slip_title').focus({ preventScroll: true });
  }

  /* ---------------- Printable Clearance Order Slip ---------------- */

  openClearanceSlip() {
    this.clearance.hidden = false;
    this.doc.body.classList.add('has-modal', 'is-slip-preview');
    this.clearance.querySelector('[data-clearance-close]').focus();
  }

  closeClearanceSlip() {
    this.clearance.hidden = true;
    this.doc.body.classList.remove('has-modal', 'is-slip-preview');
    this.doc.getElementById('btn_open_clearance').focus();
  }

  get isClearanceOpen() {
    return !this.clearance.hidden;
  }

  /** Zoom the on-screen preview between 50% and 150% (print is always 100%). */
  changeZoom(step) {
    this.zoom = Math.min(1.5, Math.max(0.5, Math.round((this.zoom + step) * 10) / 10));
    this.clearance.style.setProperty('--sheet-zoom', this.zoom);
    this.zoomLabel.textContent = `${Math.round(this.zoom * 100)}%`;
  }

  /**
   * Opens the browser print dialog. Choosing "Save as PDF" there downloads
   * the slip; the temporary document title becomes the suggested file name.
   */
  printClearanceSlip() {
    const originalTitle = this.doc.title;
    this.doc.title = this.clearance.querySelector('[data-pay="file_name"]').textContent.replace(/\.pdf$/, '');
    window.addEventListener('afterprint', () => { this.doc.title = originalTitle; }, { once: true });
    window.print();
  }

  /* ---------------- Clipboard ---------------- */

  async copyFrom(button) {
    const source = this.doc.getElementById(button.dataset.copyTarget);
    if (!source) return;

    const labelEl = button.querySelector('[data-copy-label]') ?? button;
    const original = labelEl.textContent;
    try {
      await navigator.clipboard.writeText(source.textContent.trim());
      labelEl.textContent = labelEl === button ? '✓ Copied' : 'Copied';
    } catch {
      labelEl.textContent = 'Press Ctrl+C';
      this.#selectText(source); // fallback: highlight so the parent can copy manually
    }
    setTimeout(() => { labelEl.textContent = original; }, 1600);
  }

  /* ---------------- Private helpers ---------------- */

  #showPanel(name) {
    Object.entries(this.panels).forEach(([key, panel]) => { panel.hidden = key !== name; });
  }

  /** Write each value into every element marked data-pay="<key>". */
  #fill(values) {
    Object.entries(values).forEach(([key, value]) => {
      this.doc.querySelectorAll(`[data-pay="${key}"]`).forEach((el) => { el.textContent = value ?? ''; });
    });
  }

  #selectText(el) {
    const range = this.doc.createRange();
    range.selectNodeContents(el);
    const selection = window.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
  }
}

/* ===========================================================================
 * PaymentFlowController — SRP: runs the checkout steps
 * ======================================================================== */
export class PaymentFlowController {
  /** CONTEXT of the Strategy pattern — starts with the online strategy. */
  #processor = new PaymentProcessor(PAYMENT_STRATEGIES[PaymentMethods.ONLINE]);
  #enrollee = null;
  #hooks = {};
  #applicationSubmitted = false;
  #isBusy = false;
  #returnFocusTo = null;
  #pendingOrder = null;   // online order shown in the gateway
  #gateway = null;        // { provider, reference, returned, timer } while the gateway is open
  #lastReceipt = null;    // used by "Go to Parent Portal Dashboard"

  /**
   * @param {object} deps - injected (Dependency Inversion)
   * @param {PaymentView} deps.view
   * @param {PaymentService} deps.service
   * @param {import('./draftSingleton.js').DraftSessionManager} deps.draft - SINGLETON
   */
  constructor({ view, service, draft }) {
    this.view = view;
    this.service = service;
    this.draft = draft;
    this.#bindEvents();
  }

  /**
   * Open the payment modal for a finished application.
   * @param {object} enrollee - display data (names, grade, references)
   * @param {object} hooks
   * @param {Function} hooks.submitApplication   - async; sends the enrollment form
   * @param {Function} [hooks.onApplicationSubmitted] - runs once the enrollment is saved
   * @param {Function} [hooks.onPaymentComplete] - runs with the final receipt
   */
  open(enrollee, hooks) {
    this.#enrollee = enrollee;
    this.#hooks = hooks;
    this.#returnFocusTo = document.activeElement;

    // The enrollee's fee level (Pre-School / Grade School) decides every price.
    const online = PAYMENT_STRATEGIES[PaymentMethods.ONLINE];
    const totalsByPlan = Object.fromEntries(ALL_PLANS.map((plan) => [plan, online.computeTotals(plan, enrollee.feeLevel)]));
    this.view.renderEnrollee(enrollee);
    this.view.renderPlanCards(totalsByPlan);
    this.#refreshQuote();
    this.view.openModal();
  }

  /* ---------------- Events ---------------- */

  #bindEvents() {
    const { form, modal } = this.view;

    // Any radio change (method or plan) → swap strategy + redraw.
    form.addEventListener('change', (e) => {
      if (e.target.name === 'payment_method' || e.target.name === 'payment_plan') this.#refreshQuote();
    });

    // Clicking anywhere on a channel card selects it (not just the small radio).
    this.view.options.forEach((card) => {
      card.addEventListener('click', (e) => {
        if (e.target.closest('input, label')) return; // native behaviour already handles these
        const radio = card.querySelector('input[name="payment_method"]');
        if (!radio.checked) {
          radio.checked = true;
          radio.dispatchEvent(new Event('change', { bubbles: true }));
        }
      });
    });

    form.addEventListener('submit', (e) => this.#handleSubmit(e));

    // Modal 1: method cards + back button
    this.view.panels.ewallet.querySelectorAll('input[name="ewallet_provider"]').forEach((radio) => {
      radio.addEventListener('change', () => this.view.renderMethodChoice());
    });
    this.view.doc.querySelector('[data-ewallet-back]').addEventListener('click', () => this.view.showSelect());

    // Screen 2: simulated gateway
    document.getElementById('btn_gateway_pay').addEventListener('click', () => this.#payAtGateway());
    document.getElementById('btn_gateway_cancel').addEventListener('click', () => this.#cancelGateway());
    document.getElementById('btn_gateway_return').addEventListener('click', () => this.#returnToMerchant());

    // Modal 3: sign the new parent in and open the dashboard
    document.getElementById('btn_go_dashboard').addEventListener('click', () => this.#goToDashboard());

    modal.querySelectorAll('[data-modal-close]').forEach((btn) => {
      btn.addEventListener('click', () => this.#close());
    });
    modal.addEventListener('click', (e) => { if (e.target === modal) this.#close(); }); // backdrop click

    document.querySelectorAll('[data-copy-target]').forEach((btn) => {
      btn.addEventListener('click', () => this.view.copyFrom(btn));
    });

    // Clearance slip preview
    document.getElementById('btn_open_clearance').addEventListener('click', () => this.view.openClearanceSlip());
    this.view.clearance.querySelector('[data-clearance-close]').addEventListener('click', () => this.view.closeClearanceSlip());
    this.view.clearance.querySelectorAll('[data-zoom-step]').forEach((btn) => {
      btn.addEventListener('click', () => this.view.changeZoom(Number(btn.dataset.zoomStep)));
    });
    this.view.clearance.querySelectorAll('[data-print-slip]').forEach((btn) => {
      btn.addEventListener('click', () => this.view.printClearanceSlip());
    });

    document.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      if (this.view.isGatewayOpen) return; // the gateway has its own Cancel button
      if (this.view.isClearanceOpen) this.view.closeClearanceSlip();
      else if (this.view.isModalOpen) this.#close();
    });
  }

  /** STRATEGY: choose the algorithm from the selected card, then ask it for a quote. */
  #refreshQuote() {
    if (!this.#enrollee) return; // modal not opened yet
    const method = this.view.selectedMethod;
    this.#processor.setStrategy(PAYMENT_STRATEGIES[method]);
    this.view.renderQuote(method, this.#processor.quote(this.view.selectedPlan, this.#enrollee.feeLevel));
    this.view.clearError();
  }

  #close() {
    if (this.#isBusy) return; // don't close while a payment is in flight
    this.view.closeModal();
    this.#returnFocusTo?.focus?.();
  }

  /* ---------------- Checkout ---------------- */

  /**
   * One submit handler for both screens:
   *   select panel + Online  → open Modal 1 (Complete Enrollment Payment)
   *   Modal 1                → open the branded gateway for the chosen method
   *   select panel + On-Site → run checkout directly
   */
  async #handleSubmit(event) {
    event.preventDefault();
    if (this.#isBusy) return;

    if (this.view.isEwalletOpen) {
      this.#openGateway();
      return;
    }
    if (this.view.selectedMethod === PaymentMethods.ONLINE) {
      this.view.renderMethodChoice();
      this.view.showEwallet();
      return;
    }
    await this.#handleConfirm();
  }

  /* ---------------- Screen 2: simulated gateway ---------------- */

  #openGateway() {
    const provider = this.view.selectedWallet;
    if (!provider) return;

    // The order (and its TXN reference) exists BEFORE the gateway opens so both agree.
    this.#pendingOrder = this.#processor.prepareOrder(this.#enrollee, this.view.selectedPlan);
    this.#gateway = { provider, reference: makeProviderReference(provider), returned: false, timer: null };

    this.view.openGateway(provider, {
      amount: this.#pendingOrder.amountDue,
      reference: this.#pendingOrder.referenceNumber,
      cardholder: this.#enrollee.guardianName,
    });
  }

  #cancelGateway() {
    if (this.#gateway?.timer) return; // already paid — redirect is under way
    this.view.closeGateway();
    this.#gateway = null;
  }

  /** "Pay Now →" / "Pay ₱XX,XXX.XX": the simulated payment succeeds. */
  #payAtGateway() {
    const gw = this.#gateway;
    if (!gw || gw.timer) return;

    let cardLast4 = '';
    if (gw.provider === 'card') {
      const card = this.view.readCardForm();
      const digits = card.number.replace(/\D/g, '');
      const problem = !card.holder ? 'Enter the cardholder name.'
        : digits.length < 4 ? 'Enter a valid card number.'
          : !/^\d{2}\s*\/\s*\d{2}$/.test(card.expiry) ? 'Enter the expiry date as MM / YY.'
            : !/^\d{3,4}$/.test(card.cvv) ? 'Enter the 3 or 4-digit CVV / CVC.'
              : '';
      if (problem) { this.view.showGatewayError(problem); return; }
      cardLast4 = digits.slice(-4);
    }

    this.view.showGatewaySuccess(gw.provider, {
      amount: this.#pendingOrder.amountDue,
      reference: gw.reference,
      applicationReference: this.#enrollee.applicationReference,
      cardLast4,
    });
    gw.timer = setTimeout(() => this.#returnToMerchant(), GATEWAY_REDIRECT_MS);
  }

  /** Auto (3 s) or immediate: leave the gateway and submit the application. */
  async #returnToMerchant() {
    const gw = this.#gateway;
    if (!gw || gw.returned) return;
    gw.returned = true;
    clearTimeout(gw.timer);

    this.view.closeGateway();
    this.#gateway = null;
    await this.#handleConfirm({ provider: gw.provider, provider_reference: gw.reference });
  }

  /* ---------------- Modal 3 → Parent Portal ---------------- */

  /** Create the parent account (no password stored), sign in and open dashboard.html. */
  #goToDashboard() {
    const receipt = this.#lastReceipt;
    const email = receipt?.portalCredentials?.username;
    if (!email) return;

    const KEY = 'cds_parent_accounts'; // auto-provisioned parent accounts
    try {
      const accounts = JSON.parse(localStorage.getItem(KEY)) ?? [];
      const key = email.trim().toLowerCase();
      if (!accounts.some((a) => a.email === key)) {
        accounts.push({
          email: key,
          full_name: receipt.enrollee.guardianName,
          mobile_number: receipt.enrollee.guardianContact,
          created_at: new Date().toISOString(),
        });
        localStorage.setItem(KEY, JSON.stringify(accounts));
      }
    } catch { /* storage blocked — the session below still lets the demo continue */ }

    SessionManager.getInstance().start({ role: Roles.PARENT, email: email.trim().toLowerCase() });
    window.location.href = 'dashboard.html';
  }

  async #handleConfirm(gatewayExtra = null) {

    // 1. STRATEGY builds the order (amount due + reference number).
    //    Online: reuse the order the gateway already showed to the parent.
    const order = gatewayExtra && this.#pendingOrder
      ? this.#pendingOrder
      : this.#processor.prepareOrder(this.#enrollee, this.view.selectedPlan);
    this.view.writeOrderFields(order);
    this.view.writeProviderFields(gatewayExtra?.provider, gatewayExtra?.provider_reference);

    this.#setBusy(true);
    try {
      // 2. Send the enrollment application once (skip on a payment retry).
      if (!this.#applicationSubmitted) {
        const result = await this.#hooks.submitApplication();
        if (!result?.success) throw new Error(result?.message || 'The application could not be submitted.');
        this.#applicationSubmitted = true;
        this.#hooks.onApplicationSubmitted?.(result);
      }

      // 3. Send the payment request.
      const gatewayResult = await this.service.submit(this.view.form, gatewayExtra ?? {});
      if (!gatewayResult?.success) throw new Error(gatewayResult?.message || 'Payment could not be processed.');

      // 4. STRATEGY turns the answer into a receipt.
      const receipt = this.#processor.finalize(order, gatewayResult);

      // 5. SINGLETON saves status + reference for dashboard.html.
      this.#lastReceipt = receipt;
      this.draft.savePaymentRecord(this.#toPaymentRecord(receipt));
      this.#hooks.onPaymentComplete?.(receipt);

      // 6. STRATEGY opens its own confirmation screen.
      this.#setBusy(false);
      this.#processor.showConfirmation(this.view, receipt);
    } catch (error) {
      this.#setBusy(false);
      this.view.showError(error.message || 'Unable to reach the server. Please try again.');
    }
  }

  #setBusy(isBusy) {
    this.#isBusy = isBusy;
    this.view.setBusy(isBusy);
  }

  /**
   * Plain, storage-safe record for the dashboard (snake_case = DB columns).
   * The temporary password is deliberately NOT stored.
   */
  #toPaymentRecord(receipt) {
    return {
      application_reference: receipt.applicationReference,
      reference_number: receipt.referenceNumber,
      transaction_id: receipt.transactionId,
      payment_method: receipt.paymentMethod,
      fee_level: receipt.level,
      payment_plan: receipt.plan,
      payment_status: receipt.paymentStatus,
      tuition_fee: receipt.tuitionFee,
      misc_fees: receipt.miscFees,
      total_fee: receipt.totalFee,
      upon_enrollment: receipt.uponEnrollment,
      amount_due: receipt.amountDue,
      amount_paid: receipt.amountPaid,
      remaining_balance: receipt.remainingBalance,
      channel_label: receipt.channelLabel,
      payment_provider: receipt.paymentProvider ?? null,
      provider_reference: receipt.providerReference ?? null,
      guardian_contact: receipt.enrollee.guardianContact,
      issued_at: receipt.issuedAt,
      payment_deadline: receipt.paymentDeadline ?? null,
      student_name: receipt.enrollee.studentName,
      // Step 1 LRN, kept under both names so every admin page reads the same value
      // (kept for any grade level, including Nursery). Blank only if the parent left it blank.
      lrn: String(receipt.enrollee.lrn ?? '').replace(/\D/g, '').slice(0, 12),
      deped_lrn: String(receipt.enrollee.lrn ?? '').replace(/\D/g, '').slice(0, 12),
      grade_level: receipt.enrollee.gradeLabel,
      guardian_name: receipt.enrollee.guardianName,
      guardian_email: receipt.enrollee.guardianEmail,
      portal_username: receipt.portalCredentials?.username ?? null,
    };
  }
}
