/* =============================================================================
 * HOMELY · Página de pago (checkout.js)
 * -----------------------------------------------------------------------------
 * SOLID en acción:
 *  S — CardBrand/CardUtils (utilidades), ValidationRule (una regla),
 *      FieldValidator (un campo), FormValidator (el formulario),
 *      PaymentStrategy y subclases (un método de pago), CheckoutController (vista).
 *  O — Nuevas reglas = new ValidationRule(...). Nuevas marcas = push a CARD_BRANDS.
 *      Nuevos métodos de pago = controller.registerStrategy(...) sin tocar el controlador.
 *  L — Cualquier subclase de PaymentStrategy sustituye a la base sin romper el flujo.
 *  I — Cada consumidor usa solo la interfaz que necesita (validate/process).
 *  D — CheckoutController depende de la abstracción PaymentStrategy, no de
 *      implementaciones concretas de tarjeta/PayPal/efectivo.
 * ========================================================================== */
'use strict';

(() => {
  const { BrowserStorage, EventBus, ThemeController, Toast, $, $$ } = window.HomelyCore;

  /* ---------- Datos del pedido (editables) ---------- */
  const ORDER = Object.freeze({
    service: 'Reparación de fuga · Lavaplatos',
    total: 33.0,
  });

  /* =============================================================================
   * SRP — CardBrand: conoce el formato de UNA marca de tarjeta.
   * ========================================================================== */
  class CardBrand {
    constructor({ id, label, pattern, lengths, gaps, cvvLength }) {
      Object.assign(this, { id, label, pattern, lengths, gaps, cvvLength });
    }
    /** Formatea dígitos insertando espacios en las posiciones de `gaps`. */
    format(digits) {
      return digits.split('').reduce((acc, d, i) => (this.gaps.includes(i) ? `${acc} ${d}` : acc + d), '');
    }
  }

  /* OCP: añadir una marca nueva es agregar un objeto a este arreglo. */
  const CARD_BRANDS = [
    new CardBrand({ id: 'visa',        label: 'Visa',             pattern: /^4/,                          lengths: [16], gaps: [4, 8, 12],  cvvLength: 3 }),
    new CardBrand({ id: 'mastercard',  label: 'Mastercard',       pattern: /^(5[1-5]|2[2-7])/,            lengths: [16], gaps: [4, 8, 12],  cvvLength: 3 }),
    new CardBrand({ id: 'amex',        label: 'American Express', pattern: /^3[47]/,                      lengths: [15], gaps: [4, 10],     cvvLength: 4 }),
    new CardBrand({ id: 'discover',    label: 'Discover',         pattern: /^(6011|65|64[4-9])/,          lengths: [16], gaps: [4, 8, 12],  cvvLength: 3 }),
  ];

  /* =============================================================================
   * SRP — CardUtils: utilidades puras de tarjetas (sin estado, sin DOM).
   * ========================================================================== */
  class CardUtils {
    static digits(value) { return (value || '').replace(/\D/g, ''); }

    static detectBrand(value) {
      const d = CardUtils.digits(value);
      return CARD_BRANDS.find((b) => b.pattern.test(d)) || null;
    }

    /** Algoritmo de Luhn (validación oficial de números de tarjeta). */
    static luhn(value) {
      const d = CardUtils.digits(value);
      if (!d) return false;
      let sum = 0, double = false;
      for (let i = d.length - 1; i >= 0; i--) {
        let n = Number(d[i]);
        if (double) { n *= 2; if (n > 9) n -= 9; }
        sum += n;
        double = !double;
      }
      return sum % 10 === 0;
    }

    static formatExpiry(value) {
      const d = CardUtils.digits(value).slice(0, 4);
      return d.length >= 3 ? `${d.slice(0, 2)}/${d.slice(2)}` : d;
    }
  }

  /* =============================================================================
   * OCP — ValidationRule: cada regla es un objeto independiente.
   * Crear reglas nuevas NO exige modificar FieldValidator ni FormValidator.
   * ========================================================================== */
  class ValidationRule {
    constructor(message, test) {
      this.message = message;
      this.test = test; // (value, context) => boolean
    }
    passes(value, ctx) {
      try { return this.test(value, ctx); } catch { return false; }
    }
  }

  const Rules = {
    required: (msg) => new ValidationRule(msg || 'Este campo es obligatorio', (v) => v.trim().length > 0),

    fullName: () => new ValidationRule('Escribe el nombre completo como aparece en la tarjeta',
      (v) => v.trim().length >= 5 && /^[a-zA-ZÀ-ÿ'.\- ]+$/.test(v.trim())),

    cardNumber: () => new ValidationRule('Número de tarjeta inválido', (v, ctx) => {
      const d = CardUtils.digits(v);
      if (!ctx.brand) return false;                       // marca no reconocida
      if (!ctx.brand.lengths.includes(d.length)) return false;
      return CardUtils.luhn(d);
    }),

    expiry: () => new ValidationRule('Fecha inválida o vencida', (v) => {
      const m = /^(\d{2})\/(\d{2})$/.exec(v);
      if (!m) return false;
      const month = Number(m[1]);
      const year = 2000 + Number(m[2]);
      if (month < 1 || month > 12) return false;
      const lastDay = new Date(year, month, 0, 23, 59, 59); // fin del mes de expiración
      return lastDay >= new Date();
    }),

    cvv: () => new ValidationRule('CVV inválido', (v, ctx) => {
      const d = CardUtils.digits(v);
      return !!ctx.brand && d.length === ctx.brand.cvvLength && /^\d+$/.test(d);
    }),
  };

  /* =============================================================================
   * SRP — FieldValidator: valida UN campo y muestra su error.
   * SRP — FormValidator: orquesta los campos y enfoca el primero inválido.
   * ========================================================================== */
  class FieldValidator {
    constructor(input, rules, errorEl, context) {
      this.input = input;
      this.rules = rules;
      this.errorEl = errorEl;
      this.context = context; // contexto compartido (marca detectada, etc.)
    }
    clearError() {
      this.errorEl.textContent = '';
      this.input.classList.remove('input-invalid');
      this.input.setAttribute('aria-invalid', 'false');
    }
    showError(msg) {
      this.errorEl.textContent = msg;
      this.input.classList.add('input-invalid');
      this.input.setAttribute('aria-invalid', 'true');
    }
    validate() {
      for (const rule of this.rules) {
        if (!rule.passes(this.input.value, this.context)) {
          this.showError(rule.message);
          return false;
        }
      }
      this.clearError();
      return true;
    }
  }

  class FormValidator {
    constructor(fields) { this.fields = fields; }
    validateAll() {
      let firstInvalid = null;
      let allValid = true;
      this.fields.forEach((f) => {
        if (!f.validate()) {
          allValid = false;
          firstInvalid = firstInvalid || f.input;
        }
      });
      firstInvalid?.focus();
      return allValid;
    }
  }

  /* =============================================================================
   * DIP + LSP + OCP — Estrategias de pago.
   * CheckoutController solo conoce esta abstracción; añadir "Cripto", "Stripe",
   * etc. sería registrar otra estrategia SIN tocar el controlador.
   * ========================================================================== */
  class PaymentStrategy {
    constructor(ui) { this.ui = ui; }
    /** @returns {boolean} */ validate() { return true; }
    /** @returns {Promise<{label: string, note: string}>} */
    async process() { throw new Error('PaymentStrategy.process() debe implementarse'); }
  }

  class CardStrategy extends PaymentStrategy {
    validate() { return this.ui.formValidator.validateAll(); }
    async process() {
      await CheckoutController.delay(1700); // simulación de pasarela
      const last4 = CardUtils.digits(this.ui.inputs.number.value).slice(-4);
      return {
        label: `Tarjeta •••• ${last4}`,
        note: 'El cargo aparecerá como HOMELY SV en tu estado de cuenta. La factura electrónica irá a tu correo.',
      };
    }
  }

  class PayPalStrategy extends PaymentStrategy {
    async process() {
      await CheckoutController.delay(1500);
      return { label: 'PayPal', note: 'Recibirás la confirmación también en el correo vinculado a tu cuenta de PayPal.' };
    }
  }

  class CashStrategy extends PaymentStrategy {
    async process() {
      await CheckoutController.delay(1100);
      return { label: 'Efectivo al finalizar', note: 'Ten listo el importe exacto: el técnico emitirá tu factura electrónica al terminar el trabajo.' };
    }
  }

  /* =============================================================================
   * SRP — CheckoutController: orquesta la vista del checkout.
   * Depende de abstracciones (PaymentStrategy) inyectadas por registro (DIP).
   * ========================================================================== */
  class CheckoutController {
    static delay(ms) { return new Promise((res) => setTimeout(res, ms)); }

    constructor({ bus }) {
      this.bus = bus;
      this.strategies = new Map(); // OCP: registro abierto a nuevos métodos
      this.currentMethod = 'card';
      this.submitting = false;
    }

    /** Registro abierto (OCP): new methods plug-in sin modificar esta clase. */
    registerStrategy(id, StrategyClass) {
      this.strategies.set(id, StrategyClass);
      return this;
    }

    init() {
      this._cacheDom();
      this._buildValidator();
      this._bindMethods();
      this._bindFormatters();
      this._bindSubmit();
      this.setMethod('card');
      return this;
    }

    _cacheDom() {
      this.form = $('#payment-form');
      this.inputs = {
        number: $('#cc-number'),
        name: $('#cc-name'),
        expiry: $('#cc-expiry'),
        cvv: $('#cc-cvv'),
      };
      this.brandLabel = $('#cc-brand-label');
      this.brandTiles = $$('[data-brand]');
      this.methodCards = $$('[data-method]');
      this.methodPanels = $$('[data-method-panel]');
      this.submitBtn = $('#btn-pay');
      this.payLabel = $('#pay-label');
      this.paySpinner = $('#pay-spinner');
      this.stepPayment = $('#step-payment');
      this.stepSuccess = $('#step-success');
      this.summary = $('#order-summary-column');
      this.success = {
        code: $('#success-code'),
        method: $('#success-method'),
        note: $('#success-note'),
      };
    }

    _buildValidator() {
      this.ctx = { brand: null }; // contexto compartido entre reglas
      const make = (key, rules) =>
        new FieldValidator(this.inputs[key], rules, $(`#err-${key}`), this.ctx);

      this.fields = [
        make('number', [Rules.required('Ingresa el número de tu tarjeta'), Rules.cardNumber()]),
        make('name',   [Rules.required('Ingresa el nombre del titular'), Rules.fullName()]),
        make('expiry', [Rules.required('Ingresa la fecha de expiración'), Rules.expiry()]),
        make('cvv',    [Rules.required('Ingresa el código de seguridad'), Rules.cvv()]),
      ];
      this.formValidator = new FormValidator(this.fields);

      // UX: limpiar el error al escribir y re-validar al salir del campo
      Object.values(this.inputs).forEach((input) => {
        const field = this.fields.find((f) => f.input === input);
        input.addEventListener('input', () => field && field.clearError());
        input.addEventListener('blur', () => { if (field && input.value) field.validate(); });
      });
    }

    _bindFormatters() {
      const { number, expiry, cvv } = this.inputs;

      number.addEventListener('input', () => {
        let d = CardUtils.digits(number.value);
        const brand = CardUtils.detectBrand(d);
        this.ctx.brand = brand;
        d = d.slice(0, brand ? Math.max(...brand.lengths) : 16);
        number.value = brand ? brand.format(d) : d.replace(/(.{4})/g, '$1 ').trim();
        this._updateBrandUI(brand);
        // El CVV se adapta a la marca (Amex usa 4 dígitos)
        cvv.maxLength = brand ? brand.cvvLength : 4;
        cvv.placeholder = brand && brand.cvvLength === 4 ? '4 dígitos' : '3 dígitos';
      });

      expiry.addEventListener('input', () => { expiry.value = CardUtils.formatExpiry(expiry.value); });
      cvv.addEventListener('input', () => {
        cvv.value = CardUtils.digits(cvv.value).slice(0, cvv.maxLength || 4);
      });

      // Mostrar/ocultar CVV
      const toggle = $('#cvv-toggle');
      if (toggle) {
        toggle.addEventListener('click', () => {
          const show = cvv.type === 'password';
          cvv.type = show ? 'text' : 'password';
          $('#cvv-eye-on').classList.toggle('hidden', show);
          $('#cvv-eye-off').classList.toggle('hidden', !show);
          toggle.setAttribute('aria-label', show ? 'Ocultar CVV' : 'Mostrar CVV');
        });
      }
    }

    _updateBrandUI(brand) {
      this.brandLabel.textContent = brand ? brand.label : '';
      this.brandTiles.forEach((tile) =>
        tile.classList.toggle('brand-active', !!brand && tile.dataset.brand === brand.id)
      );
    }

    _bindMethods() {
      this.methodCards.forEach((card) => {
        const radio = card.querySelector('input[type="radio"]');
        radio.addEventListener('change', () => this.setMethod(card.dataset.method));
      });
    }

    setMethod(id) {
      this.currentMethod = id;
      this.methodCards.forEach((c) => c.classList.toggle('method-active', c.dataset.method === id));
      this.methodPanels.forEach((p) => p.classList.toggle('hidden', p.dataset.methodPanel !== id));

      const labels = {
        card: `Pagar $${ORDER.total.toFixed(2)}`,
        paypal: `Pagar $${ORDER.total.toFixed(2)} con PayPal`,
        cash: 'Confirmar reserva · pagas al finalizar',
      };
      this.payLabel.textContent = labels[id] || 'Pagar';
      this.bus.emit('checkout:method', id);
    }

    _bindSubmit() {
      this.form.addEventListener('submit', (e) => { e.preventDefault(); this.submit(); });
      const restart = $('#btn-restart');
      if (restart) restart.addEventListener('click', () => window.location.reload());
    }

    async submit() {
      if (this.submitting) return;

      const StrategyClass = this.strategies.get(this.currentMethod);
      if (!StrategyClass) return;

      const strategy = new StrategyClass(this); // DIP: el controlador no sabe cuál es
      if (!strategy.validate()) {
        Toast.show('Revisa los campos marcados en rojo.', 'error');
        return;
      }

      this._setLoading(true);
      try {
        const result = await strategy.process();
        this._showSuccess(result);
      } catch (err) {
        Toast.show('No pudimos procesar el pago. Intenta de nuevo.', 'error');
      } finally {
        this._setLoading(false);
      }
    }

    _setLoading(on) {
      this.submitting = on;
      this.submitBtn.disabled = on;
      this.paySpinner.classList.toggle('hidden', !on);
      if (on) {
        this._lastLabel = this.payLabel.textContent;
        this.payLabel.textContent = 'Procesando pago…';
      } else {
        this.payLabel.textContent = this._lastLabel || 'Pagar';
      }
    }

    _showSuccess(result) {
      const code = `HM-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`;
      this.success.code.textContent = code;
      this.success.method.textContent = result.label;
      this.success.note.textContent = result.note;

      // Actualizar indicador de pasos: 1 y 2 completos, 3 activo
      $$('[data-step]').forEach((step) => {
        const n = Number(step.dataset.step);
        step.classList.toggle('step-done', n <= 2);
        step.classList.toggle('step-current', n === 3);
      });

      this.stepPayment.classList.add('hidden');
      if (this.summary) this.summary.classList.add('hidden');
      this.stepSuccess.classList.remove('hidden');

      // Reiniciar la animación del check clonando el SVG
      const anim = this.stepSuccess.querySelector('.success-anim');
      if (anim) anim.replaceWith(anim.cloneNode(true));

      this.stepSuccess.scrollIntoView({ behavior: 'smooth', block: 'center' });
      Toast.show('¡Pago confirmado! Tu técnico queda reservado.', 'success');
    }
  }

  /* =========================================================================
   * Composition root (DIP): se crean las dependencias y se inyectan.
   * ====================================================================== */
  document.addEventListener('DOMContentLoaded', () => {
    const bus = new EventBus();
    const storage = new BrowserStorage();
    new ThemeController({ storage, bus }).init();

    const controller = new CheckoutController({ bus });
    controller
      .registerStrategy('card', CardStrategy)
      .registerStrategy('paypal', PayPalStrategy)
      .registerStrategy('cash', CashStrategy)
      .init();
  });
})();
