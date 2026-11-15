/* =============================================================================
 * HOMELY · Núcleo compartido (core.js) — usado por landing y checkout
 * -----------------------------------------------------------------------------
 * Arquitectura aplicando principios SOLID:
 *  S (Single Responsibility): cada clase tiene UNA única responsabilidad.
 *  O (Open/Closed): el comportamiento se extiende registrando oyentes en el
 *      EventBus o estrategias nuevas, sin modificar el código existente.
 *  L (Liskov Substitution): BrowserStorage y MemoryStorage son intercambiables
 *      porque cumplen el mismo contrato (AbstractStorage).
 *  I (Interface Segregation): se exponen contratos mínimos (get/set, on/emit).
 *  D (Dependency Inversion): ThemeController depende de abstracciones
 *      (AbstractStorage, EventBus), nunca de localStorage directamente.
 * ========================================================================== */
'use strict';

/* ---------- Helpers de DOM ---------- */
const $  = (selector, ctx = document) => ctx.querySelector(selector);
const $$ = (selector, ctx = document) => Array.from(ctx.querySelectorAll(selector));

/* =============================================================================
 * DIP + LSP — Abstracción de persistencia.
 * Los consumidores dependen de AbstractStorage, no de localStorage.
 * ========================================================================== */
class AbstractStorage {
  /** @returns {string|null} */
  get(_key) { throw new Error('AbstractStorage.get() debe implementarse'); }
  set(_key, _value) { throw new Error('AbstractStorage.set() debe implementarse'); }
}

/** Implementación sobre localStorage con degradación elegante. */
class BrowserStorage extends AbstractStorage {
  constructor() {
    super();
    this._available = (() => {
      try {
        const probe = '__homely_probe__';
        window.localStorage.setItem(probe, probe);
        window.localStorage.removeItem(probe);
        return true;
      } catch { return false; }
    })();
  }
  get(key) {
    if (!this._available) return null;
    try { return window.localStorage.getItem(key); } catch { return null; }
  }
  set(key, value) {
    if (!this._available) return;
    try { window.localStorage.setItem(key, String(value)); } catch { /* silencioso */ }
  }
}

/** Alternativa en memoria (LSP: sustituye a BrowserStorage sin romper nada). */
class MemoryStorage extends AbstractStorage {
  constructor() { super(); this._map = new Map(); }
  get(key) { return this._map.has(key) ? this._map.get(key) : null; }
  set(key, value) { this._map.set(key, String(value)); }
}

/* =============================================================================
 * OCP + DIP — Bus de eventos: desacopla a los emisores de los oyentes.
 * Cualquier módulo puede reaccionar a 'theme:change' sin acoplarse al emisor.
 * ========================================================================== */
class EventBus {
  constructor() { this._listeners = new Map(); }

  /** Suscribe y devuelve una función para desuscribirse. */
  on(event, callback) {
    if (!this._listeners.has(event)) this._listeners.set(event, new Set());
    this._listeners.get(event).add(callback);
    return () => this.off(event, callback);
  }

  off(event, callback) {
    this._listeners.get(event)?.delete(callback);
  }

  emit(event, payload) {
    this._listeners.get(event)?.forEach((cb) => cb(payload));
  }
}

/* =============================================================================
 * SRP — ThemeController gestiona EXCLUSIVAMENTE el tema visual (claro/oscuro).
 * DIP — recibe sus dependencias (storage, bus) por constructor.
 * ========================================================================== */
class ThemeController {
  static STORAGE_KEY = 'homely:theme';

  /** @param {{storage: AbstractStorage, bus: EventBus}} deps */
  constructor({ storage, bus }) {
    this._storage = storage;
    this._bus = bus;
    this.current = 'light';
  }

  init() {
    const saved = this._storage.get(ThemeController.STORAGE_KEY);
    const systemDark = window.matchMedia?.('(prefers-color-scheme: dark)').matches;
    const initial = saved === 'dark' || saved === 'light' ? saved : (systemDark ? 'dark' : 'light');
    this.apply(initial, { persist: false });

    // OCP: cualquier botón [data-theme-toggle] se conecta sin tocar esta clase.
    $$('[data-theme-toggle]').forEach((btn) =>
      btn.addEventListener('click', () => this.toggle())
    );
    this._bus.emit('theme:ready', this.current);
  }

  toggle() {
    this.apply(this.current === 'dark' ? 'light' : 'dark');
  }

  apply(theme, { persist = true } = {}) {
    this.current = theme;
    document.documentElement.classList.toggle('dark', theme === 'dark');
    document.documentElement.style.colorScheme = theme;
    if (persist) this._storage.set(ThemeController.STORAGE_KEY, theme);
    this._bus.emit('theme:change', theme);
  }
}

/* =============================================================================
 * SRP — Toast: notificaciones efímeras reutilizables.
 * ========================================================================== */
class Toast {
  static show(message, type = 'success', duration = 3600) {
    const icons = { success: '#i-check', error: '#i-alert', info: '#i-alert' };
    const container = Toast._container();
    const toast = document.createElement('div');
    toast.className = `toast toast--${type}`;
    toast.setAttribute('role', 'status');
    toast.innerHTML =
      `<svg class="icon h-4 w-4" aria-hidden="true"><use href="${icons[type] || icons.info}"></use></svg>` +
      `<span>${message}</span>`;
    container.appendChild(toast);
    requestAnimationFrame(() => toast.classList.add('toast--visible'));
    setTimeout(() => {
      toast.classList.remove('toast--visible');
      toast.addEventListener('transitionend', () => toast.remove(), { once: true });
      setTimeout(() => toast.remove(), 450); // red de seguridad
    }, duration);
  }

  static _container() {
    let el = document.getElementById('toast-container');
    if (!el) {
      el = document.createElement('div');
      el.id = 'toast-container';
      document.body.appendChild(el);
    }
    return el;
  }
}

/* Exportación global (sin módulos, compatible con GitHub Pages) */
window.HomelyCore = { AbstractStorage, BrowserStorage, MemoryStorage, EventBus, ThemeController, Toast, $, $$ };
