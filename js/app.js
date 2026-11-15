/* =============================================================================
 * HOMELY · Lógica de la landing (app.js)
 * Cada clase tiene una única responsabilidad (SRP) y se compone al final en un
 * "composition root". Todas las clases degradan con elegancia si su elemento
 * no existe (defensive programming).
 * ========================================================================== */
'use strict';

(() => {
  const { BrowserStorage, EventBus, ThemeController, $, $$ } = window.HomelyCore;

  /* ---------- SRP: menú móvil ---------- */
  class MobileMenu {
    constructor({ button, panel }) {
      this.button = button;
      this.panel = panel;
      this.open = false;

      button.addEventListener('click', () => this.toggle());
      panel.querySelectorAll('a').forEach((a) => a.addEventListener('click', () => this.close()));
      document.addEventListener('keydown', (e) => { if (e.key === 'Escape') this.close(); });
      window.addEventListener('resize', () => { if (window.innerWidth >= 1024) this.close(); });
    }
    toggle() { this.open ? this.close() : this._openMenu(); }
    _openMenu() {
      this.open = true;
      this.panel.classList.add('is-open');
      this.button.setAttribute('aria-expanded', 'true');
      this.button.setAttribute('aria-label', 'Cerrar menú');
      $('#menu-icon-open').classList.add('hidden');
      $('#menu-icon-close').classList.remove('hidden');
    }
    close() {
      if (!this.open) return;
      this.open = false;
      this.panel.classList.remove('is-open');
      this.button.setAttribute('aria-expanded', 'false');
      this.button.setAttribute('aria-label', 'Abrir menú');
      $('#menu-icon-open').classList.remove('hidden');
      $('#menu-icon-close').classList.add('hidden');
    }
  }

  /* ---------- SRP: sombra del navbar al hacer scroll (con rAF throttle) ---------- */
  class HeaderState {
    constructor(el) {
      let ticking = false;
      const update = () => { el.classList.toggle('is-scrolled', window.scrollY > 10); ticking = false; };
      window.addEventListener('scroll', () => {
        if (!ticking) { ticking = true; requestAnimationFrame(update); }
      }, { passive: true });
      update();
    }
  }

  /* ---------- SRP: resalta la sección activa en la navegación ---------- */
  class ScrollSpy {
    constructor(navLinks) {
      this.links = [...navLinks];
      const targets = this.links
        .map((l) => document.querySelector(l.getAttribute('href')))
        .filter(Boolean);
      if (!targets.length) return;
      const io = new IntersectionObserver((entries) => {
        entries.forEach((entry) => {
          if (!entry.isIntersecting) return;
          this.links.forEach((l) =>
            l.classList.toggle('active', l.getAttribute('href') === `#${entry.target.id}`)
          );
        });
      }, { rootMargin: '-45% 0px -50% 0px' });
      targets.forEach((t) => io.observe(t));
    }
  }

  /* ---------- SRP: tabs del mockup del producto ----------
     OCP: funciona con cualquier par data-tab / data-tab-panel dentro del root,
     sin necesidad de modificar la clase para añadir pantallas nuevas. */
  class TabsController {
    constructor(root) {
      this.root = root;
      root.querySelectorAll('[data-tab]').forEach((btn) =>
        btn.addEventListener('click', () => this.activate(btn.dataset.tab))
      );
    }
    activate(id) {
      this.root.querySelectorAll('[data-tab]').forEach((btn) => {
        const on = btn.dataset.tab === id;
        btn.classList.toggle('active-tab', on);
        btn.setAttribute('aria-selected', String(on));
      });
      this.root.querySelectorAll('[data-tab-panel]').forEach((panel) => {
        panel.classList.toggle('active', panel.dataset.tabPanel === id);
      });
    }
  }

  /* ---------- SRP: acordeón de preguntas frecuentes ---------- */
  class AccordionController {
    constructor(root, { singleOpen = true } = {}) {
      this.singleOpen = singleOpen;
      this.items = $$('[data-acc-item]', root);
      this.items.forEach((item) =>
        item.querySelector('[data-acc-trigger]').addEventListener('click', () => this.toggle(item))
      );
    }
    toggle(item) {
      const isOpen = item.classList.contains('open');
      if (this.singleOpen && !isOpen) this.items.forEach((i) => this._close(i));
      isOpen ? this._close(item) : this._open(item);
    }
    _open(item) {
      item.classList.add('open');
      item.querySelector('.acc-panel').classList.add('open');
      item.querySelector('[data-acc-trigger]').setAttribute('aria-expanded', 'true');
    }
    _close(item) {
      item.classList.remove('open');
      item.querySelector('.acc-panel').classList.remove('open');
      item.querySelector('[data-acc-trigger]').setAttribute('aria-expanded', 'false');
    }
  }

  /* ---------- SRP: animaciones de aparición al hacer scroll ---------- */
  class ScrollReveal {
    constructor() {
      const els = $$('.reveal');
      if (!('IntersectionObserver' in window) || !els.length) {
        els.forEach((el) => el.classList.add('is-visible'));
        return;
      }
      const io = new IntersectionObserver((entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add('is-visible');
            io.unobserve(entry.target);
          }
        });
      }, { threshold: 0.12 });
      els.forEach((el) => io.observe(el));
    }
  }

  /* ---------- SRP: barra CTA fija en móvil ---------- */
  class StickyCTA {
    constructor(el) {
      let ticking = false;
      const update = () => { el.classList.toggle('is-shown', window.scrollY > 520); ticking = false; };
      window.addEventListener('scroll', () => {
        if (!ticking) { ticking = true; requestAnimationFrame(update); }
      }, { passive: true });
    }
  }

  /* =========================================================================
   * Composition root: instanciación y cableado de dependencias (DIP).
   * ====================================================================== */
  document.addEventListener('DOMContentLoaded', () => {
    const bus = new EventBus();
    const storage = new BrowserStorage();
    new ThemeController({ storage, bus }).init();

    const menuBtn = $('#menu-btn');
    const menuPanel = $('#menu-panel');
    if (menuBtn && menuPanel) new MobileMenu({ button: menuBtn, panel: menuPanel });

    const navShell = $('#nav-shell');
    if (navShell) new HeaderState(navShell);

    const navLinks = $$('.nav-link[href^="#"]');
    if (navLinks.length) new ScrollSpy(navLinks);

    const productDemo = $('#product-demo');
    if (productDemo) new TabsController(productDemo);

    const faq = $('#faq-accordion');
    if (faq) new AccordionController(faq);

    new ScrollReveal();

    const sticky = $('#sticky-cta');
    if (sticky) new StickyCTA(sticky);

    const year = $('#year');
    if (year) year.textContent = new Date().getFullYear();
  });
})();
