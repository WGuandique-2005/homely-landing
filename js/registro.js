/* =============================================================================
 * HOMELY · Registro de técnicos (registro.js)
 * -----------------------------------------------------------------------------
 * SOLID en acción:
 *  S — ValidationRule (una regla), FieldValidator (un campo), SelectionGroup
 *      (un grupo de opciones), WizardController (navegación entre pasos),
 *      RegistrationController (orquesta la vista del formulario).
 *  O — Reglas nuevas = new ValidationRule(...); grupos nuevos = markup con
 *      data-select; pasos nuevos = data-step-panel, sin tocar las clases.
 *  L — Cualquier SelectionGroup (radios o checkboxes) cumple el mismo contrato.
 *  I — Cada clase expone solo lo que el controlador necesita (value/hasSelection).
 *  D — RegistrationController recibe sus grupos y validadores por composición.
 * ========================================================================== */
'use strict';

(() => {
  const { BrowserStorage, EventBus, ThemeController, Toast, $, $$ } = window.HomelyCore;

  /* ---------- Datos de dominio (etiquetas legibles de las opciones) ---------- */
  const LABELS = {
    oficios: { plomeria: 'Plomería', electricidad: 'Electricidad', albanileria: 'Albañilería', carpinteria: 'Carpintería', pintura: 'Pintura', otro: 'Otro oficio' },
    herramientas: { si: 'Sí, equipo completo', no: 'Aún no' },
    disponibilidad: { dias: 'Días (L–V)', tardes: 'Tardes (L–V)', sabados: 'Sábados', domingos: 'Domingos', full: 'Tiempo completo' },
  };
  const REQUIRED_DOCS = ['dui', 'nit', 'antecedentes', 'referencias'];

  /* =============================================================================
   * OCP — ValidationRule: cada regla es un objeto independiente.
   * ========================================================================== */
  class ValidationRule {
    constructor(message, test) {
      this.message = message;
      this.test = test; // (value) => boolean
    }
    passes(value) {
      try { return this.test(value); } catch { return false; }
    }
  }

  const Rules = {
    required: (msg) => new ValidationRule(msg || 'Este campo es obligatorio', (v) => v.trim().length > 0),

    fullName: () => new ValidationRule('Escribe tu nombre y apellido',
      (v) => v.trim().length >= 5 && /^[a-zA-ZÀ-ÿ'.\- ]+$/.test(v.trim())),

    phoneSV: () => new ValidationRule('Celular inválido: 8 dígitos e inicia con 6 o 7',
      (v) => /^[67]\d{7}$/.test(v.replace(/\D/g, ''))),

    age: () => new ValidationRule('La edad debe estar entre 18 y 80 años',
      (v) => { const n = parseInt(v, 10); return Number.isInteger(n) && n >= 18 && n <= 80; }),

    years: () => new ValidationRule('Ingresa entre 0 y 60 años de experiencia',
      (v) => { const n = parseInt(v, 10); return Number.isInteger(n) && n >= 0 && n <= 60; }),
  };

  /* =============================================================================
   * SRP — FieldValidator: valida UN campo y muestra su error.
   * ========================================================================== */
  class FieldValidator {
    constructor(input, rules, errorEl) {
      this.input = input;
      this.rules = rules;
      this.errorEl = errorEl;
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
        if (!rule.passes(this.input.value)) {
          this.showError(rule.message);
          return false;
        }
      }
      this.clearError();
      return true;
    }
  }

  /* =============================================================================
   * SRP + OCP — SelectionGroup: selección visual de un grupo de opciones.
   * Funciona con radios (única) o checkboxes (múltiple) declarados con
   * data-select, sin modificar la clase para agregar opciones.
   * ========================================================================== */
  class SelectionGroup {
    constructor(root, { multiple = false, onChange = null } = {}) {
      this.root = root;
      this.multiple = multiple;
      this.onChange = onChange;
      this.items = $$('[data-select]', root);
      this.items.forEach((item) => {
        const input = item.querySelector('input');
        input?.addEventListener('change', () => this._sync(item, input));
      });
    }
    _sync(item, input) {
      if (this.multiple) {
        item.classList.toggle('selected', input.checked);
      } else {
        this.items.forEach((i) => i.classList.toggle('selected', i === item && input.checked));
      }
      this.onChange?.(this);
    }
    get value() {
      const selected = this.items.filter((i) => i.classList.contains('selected'));
      return this.multiple ? selected.map((i) => i.dataset.select) : (selected[0]?.dataset.select || null);
    }
    get hasSelection() { return this.items.some((i) => i.classList.contains('selected')); }
  }

  /* =============================================================================
   * SRP — WizardController: SOLO la navegación entre pasos.
   * OCP: los pasos se declaran con data-step-panel; onBeforeNext decide si se
   *      puede avanzar (validación), sin que el wizard conozca las reglas.
   * ========================================================================== */
  class WizardController {
    constructor({ prevBtn, total, onBeforeNext, onStepChange }) {
      this.panels = $$('[data-step-panel]');
      this.prevBtn = prevBtn;
      this.total = total;
      this.current = 1;
      this.onBeforeNext = onBeforeNext;
      this.onStepChange = onStepChange;
      prevBtn.addEventListener('click', () => this.prev());
      this.render(true);
    }
    get isLast() { return this.current === this.total; }
    next() {
      if (this.isLast) return false;
      if (this.onBeforeNext && !this.onBeforeNext(this.current)) return false;
      this.current += 1;
      this.render();
      return true;
    }
    prev() {
      if (this.current > 1) { this.current -= 1; this.render(); }
    }
    render(initial = false) {
      this.panels.forEach((p) => p.classList.toggle('hidden', Number(p.dataset.stepPanel) !== this.current));
      this.prevBtn.classList.toggle('invisible', this.current === 1);
      $('#next-label').textContent = this.isLast ? 'Enviar solicitud' : 'Continuar';
      $$('[data-step]').forEach((s) => {
        const n = Number(s.dataset.step);
        s.classList.toggle('step-done', n < this.current);
        s.classList.toggle('step-current', n === this.current);
      });
      if (!initial) this.onStepChange?.(this.current);
    }
    markAllDone() {
      $$('[data-step]').forEach((s) => { s.classList.add('step-done'); s.classList.remove('step-current'); });
    }
  }

  /* =============================================================================
   * SRP — RegistrationController: orquesta la vista del registro.
   * ========================================================================== */
  class RegistrationController {
    static delay(ms) { return new Promise((res) => setTimeout(res, ms)); }

    constructor({ bus }) {
      this.bus = bus;
      this.submitting = false;
    }

    init() {
      this._cacheDom();
      this._buildValidators();
      this._buildGroups();
      this._bindFormatters();
      this._bindSubmit();

      this.wizard = new WizardController({
        prevBtn: $('#btn-prev'),
        total: 3,
        onBeforeNext: (step) => this._validateStep(step),
        onStepChange: (step) => {
          if (step === 3) this._fillSummary();
          $('#tech-form').scrollIntoView({ behavior: 'smooth', block: 'start' });
        },
      });
      return this;
    }

    _cacheDom() {
      this.form = $('#tech-form');
      this.layout = $('#reg-layout');
      this.successSection = $('#reg-success');
      this.nextLabel = $('#next-label');
      this.spinner = $('#next-spinner');
      this.inputs = {
        nombre: $('#reg-nombre'),
        telefono: $('#reg-telefono'),
        edad: $('#reg-edad'),
        colonia: $('#reg-colonia'),
        otro: $('#reg-otro'),
        experiencia: $('#reg-experiencia'),
        descripcion: $('#reg-descripcion'),
      };
    }

    _buildValidators() {
      const make = (input, rules, errId) => new FieldValidator(input, rules, $(errId));
      this.fields = {
        nombre: make(this.inputs.nombre, [Rules.required('Escribe tu nombre completo'), Rules.fullName()], '#err-nombre'),
        telefono: make(this.inputs.telefono, [Rules.required('Ingresa tu número de WhatsApp'), Rules.phoneSV()], '#err-telefono'),
        edad: make(this.inputs.edad, [Rules.required('Ingresa tu edad'), Rules.age()], '#err-edad'),
        colonia: make(this.inputs.colonia, [Rules.required('Ingresa tu colonia o barrio')], '#err-colonia'),
        otro: make(this.inputs.otro, [Rules.required('Escribe tu oficio')], '#err-otro'),
        experiencia: make(this.inputs.experiencia, [Rules.required('Ingresa tus años de experiencia'), Rules.years()], '#err-experiencia'),
      };

      // UX: limpiar el error al escribir y re-validar al salir del campo
      Object.values(this.inputs).forEach((input) => {
        if (!input) return;
        const field = Object.values(this.fields).find((f) => f.input === input);
        if (!field) return;
        input.addEventListener('input', () => field.clearError());
        input.addEventListener('blur', () => { if (input.value) field.validate(); });
      });
    }

    _buildGroups() {
      this.oficioGroup = new SelectionGroup($('#oficio-group'), {
        onChange: (g) => {
          $('#err-oficio').textContent = '';
          $('#otro-oficio-wrap').classList.toggle('hidden', g.value !== 'otro');
        },
      });
      this.herramientasGroup = new SelectionGroup($('#herramientas-group'), {
        onChange: () => { $('#err-herramientas').textContent = ''; },
      });
      this.disponibilidadGroup = new SelectionGroup($('#disponibilidad-group'), { multiple: true });
      this.docsGroup = new SelectionGroup($('#docs-group'), {
        multiple: true,
        onChange: () => { $('#err-docs').textContent = ''; },
      });
    }

    _bindFormatters() {
      // Teléfono salvadoreño: 8 dígitos con espacio (7XXX XXXX)
      const tel = this.inputs.telefono;
      tel.addEventListener('input', () => {
        const d = tel.value.replace(/\D/g, '').slice(0, 8);
        tel.value = d.length > 4 ? `${d.slice(0, 4)} ${d.slice(4)}` : d;
      });
      const onlyDigits = (el, max) =>
        el.addEventListener('input', () => { el.value = el.value.replace(/\D/g, '').slice(0, max); });
      onlyDigits(this.inputs.edad, 2);
      onlyDigits(this.inputs.experiencia, 2);
    }

    _bindSubmit() {
      // Enter / botón: avanza el paso o envía si es el último
      this.form.addEventListener('submit', (e) => {
        e.preventDefault();
        if (this.wizard.isLast) this.submit();
        else this.wizard.next();
      });
      $('#btn-restart')?.addEventListener('click', () => window.location.reload());
    }

    _validateFields(list) {
      let firstInvalid = null;
      let allValid = true;
      list.forEach((f) => {
        if (!f.validate()) { allValid = false; firstInvalid = firstInvalid || f.input; }
      });
      firstInvalid?.focus();
      return allValid;
    }

    _validateStep(step) {
      if (step === 1) {
        return this._validateFields([this.fields.nombre, this.fields.telefono, this.fields.edad, this.fields.colonia]);
      }
      if (step === 2) {
        let ok = this._validateFields([this.fields.experiencia]);
        if (!this.oficioGroup.hasSelection) {
          $('#err-oficio').textContent = 'Selecciona tu oficio principal';
          ok = false;
        }
        if (this.oficioGroup.value === 'otro' && !this.fields.otro.validate()) ok = false;
        if (!this.herramientasGroup.hasSelection) {
          $('#err-herramientas').textContent = 'Indica si tienes herramientas propias';
          ok = false;
        }
        return ok;
      }
      if (step === 3) {
        const missing = REQUIRED_DOCS.filter((d) => !this.docsGroup.value.includes(d));
        if (missing.length) {
          $('#err-docs').textContent = `Confirma los ${REQUIRED_DOCS.length} requisitos de verificación (faltan ${missing.length}).`;
          return false;
        }
        return true;
      }
      return true;
    }

    _collectData() {
      const oficio = this.oficioGroup.value;
      return {
        nombre: this.inputs.nombre.value.trim(),
        telefono: this.inputs.telefono.value.trim(),
        edad: this.inputs.edad.value,
        colonia: this.inputs.colonia.value.trim(),
        oficio,
        otro: oficio === 'otro' ? this.inputs.otro.value.trim() : '',
        experiencia: this.inputs.experiencia.value,
        herramientas: this.herramientasGroup.value,
        disponibilidad: this.disponibilidadGroup.value,
        descripcion: this.inputs.descripcion.value.trim(),
        docs: this.docsGroup.value,
      };
    }

    _fillSummary() {
      const d = this._collectData();
      $('#sum-nombre').textContent = d.nombre || '—';
      $('#sum-telefono').textContent = d.telefono || '—';
      $('#sum-zona').textContent = d.colonia ? `${d.colonia}, San Miguel` : '—';
      $('#sum-oficio').textContent = (LABELS.oficios[d.oficio] || '—') + (d.otro ? ` · ${d.otro}` : '');
      $('#sum-exp').textContent = d.experiencia ? `${d.experiencia} años` : '—';
      $('#sum-herr').textContent = LABELS.herramientas[d.herramientas] || '—';
      $('#sum-disp').textContent = d.disponibilidad.length
        ? d.disponibilidad.map((k) => LABELS.disponibilidad[k]).join(', ')
        : 'Por definir';
    }

    async submit() {
      if (this.submitting) return;
      if (!this._validateStep(3)) {
        Toast.show('Confirma los 4 requisitos de verificación.', 'error');
        return;
      }

      this._setLoading(true);
      try {
        await RegistrationController.delay(1600); // simulación de envío
        this._showSuccess();
      } catch {
        Toast.show('No pudimos enviar tu solicitud. Intenta de nuevo.', 'error');
      } finally {
        this._setLoading(false);
      }
    }

    _setLoading(on) {
      this.submitting = on;
      $('#btn-next').disabled = on;
      this.spinner.classList.toggle('hidden', !on);
      this.nextLabel.textContent = on ? 'Enviando solicitud…' : 'Enviar solicitud';
    }

    _showSuccess() {
      const d = this._collectData();
      const folio = `TC-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`;

      $('#success-name').textContent = d.nombre.split(' ')[0] || d.nombre;
      $('#reg-folio').textContent = folio;
      $('#success-phone').textContent = d.telefono;
      $('#success-oficio').textContent = (LABELS.oficios[d.oficio] || d.oficio) + (d.otro ? ` · ${d.otro}` : '');

      this.wizard.markAllDone();
      this.layout.classList.add('hidden');
      this.successSection.classList.remove('hidden');

      // Reiniciar la animación del check clonando el SVG
      const anim = this.successSection.querySelector('.success-anim');
      if (anim) anim.replaceWith(anim.cloneNode(true));

      this.successSection.scrollIntoView({ behavior: 'smooth', block: 'center' });
      Toast.show('¡Solicitud enviada! Te contactaremos por WhatsApp.', 'success');
      this.bus.emit('registro:success', folio);
    }
  }

  /* =========================================================================
   * Composition root (DIP): creación e inyección de dependencias.
   * ====================================================================== */
  document.addEventListener('DOMContentLoaded', () => {
    const bus = new EventBus();
    const storage = new BrowserStorage();
    new ThemeController({ storage, bus }).init();

    new RegistrationController({ bus }).init();
  });
})();
