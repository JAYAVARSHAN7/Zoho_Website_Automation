/**
 * reporting-software-revamp-6 — Fresh Compose behaviors
 * Feature accordion + FAQ accordion (one open at a time)
 */
(function () {
  'use strict';

  function initAccordion(root, triggerSel, itemSel) {
    if (!root) return;
    const items = root.querySelectorAll(itemSel);
    items.forEach(function (item) {
      const btn = item.querySelector(triggerSel);
      if (!btn) return;
      btn.addEventListener('click', function () {
        const wasOpen = item.classList.contains('is-open');
        items.forEach(function (other) {
          other.classList.remove('is-open');
          const ob = other.querySelector(triggerSel);
          if (ob) ob.setAttribute('aria-expanded', 'false');
        });
        if (!wasOpen) {
          item.classList.add('is-open');
          btn.setAttribute('aria-expanded', 'true');
        }
      });
    });
  }

  document.addEventListener('DOMContentLoaded', function () {
    initAccordion(
      document.querySelector('[data-accordion="features"]'),
      '.box-icon-section__trigger',
      '.box-icon-section__item'
    );
    initAccordion(
      document.querySelector('[data-accordion="faq"]'),
      '.faq-section__q',
      '.faq-section__item'
    );
  });
})();
