/* Clone motion harness — loaded AFTER script.js so live throws cannot kill transitions */


/* Clone pipeline — sticky scroll-card stack (dashboard movement) */
(function () {
  if (window.__zaCloneStickyInit) return;
  window.__zaCloneStickyInit = true;
  function initStickyStack() {
    var fort = document.querySelector('.sticky-section .each-box-fort');
    if (!fort) return;
    var cards = fort.querySelectorAll('.scroll-card');
    var count = cards.length;
    if (!count) return;
    var starts = [];
    cards.forEach(function (card, i) {
      card.style.top = (i + 1) * 18 + 100 + 'px';
      starts.push(card.getBoundingClientRect().top + window.scrollY);
    });
    function applyScale(index1, amount) {
      var t = index1 !== count ? 1 - (count - index1) * amount : 1;
      cards[index1 - 1].style.transform = 'scale(' + t + ', 1)';
    }
    window.addEventListener('scroll', function () {
      var scrollY = window.scrollY || window.pageYOffset;
      for (var i = 0; i < count; i++) {
        var dist = starts[i] - scrollY;
        var h = cards[i].offsetHeight;
        var cursor = h;
        var n = count > 6 ? 0.0002 : 0.0007;
        while (dist < cursor) {
          applyScale(i + 1, n);
          cursor -= 50;
          n += count > 6 ? 0.0002 : 0.0007;
        }
        if (dist > h + 50) cards[i].style.transform = 'scale(1, 1)';
      }
    }, { passive: true });
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initStickyStack);
  } else {
    initStickyStack();
  }
})();



/* Clone pipeline — spreadsheet progress accordion image swap */
(function () {
  if (window.__zaCloneProgressInit) return;
  window.__zaCloneProgressInit = true;
  function initProgressAcc() {
    var root = document.querySelector('.progress-section');
    if (!root) return;
    var wraps = root.querySelectorAll('.acc-wrap');
    var images = root.querySelectorAll('.step-image');
    if (!wraps.length || !images.length) return;
    var timer = null;
    function show(index) {
      wraps.forEach(function (w, i) { w.classList.toggle('current', i === index); });
      images.forEach(function (img, i) { img.classList.toggle('active', i === index); });
    }
    function next() {
      var cur = root.querySelector('.acc-wrap.current');
      var idx = cur ? Array.prototype.indexOf.call(wraps, cur) : 0;
      show((idx + 1) % wraps.length);
    }
    function start() {
      clearInterval(timer);
      timer = setInterval(next, 8000);
    }
    wraps.forEach(function (wrap, idx) {
      wrap.addEventListener('click', function () {
        clearInterval(timer);
        show(idx);
        start();
      });
    });
    if (!root.querySelector('.acc-wrap.current')) show(0);
    if (!root.querySelector('.step-image.active') && images[0]) {
      images[0].classList.add('active');
    }
    if ('IntersectionObserver' in window) {
      var obs = new IntersectionObserver(function (entries) {
        entries.forEach(function (entry) {
          if (entry.isIntersecting) start();
          else clearInterval(timer);
        });
      }, { threshold: 0.1 });
      obs.observe(root);
    } else {
      start();
    }
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initProgressAcc);
  } else {
    initProgressAcc();
  }
})();



/* Clone pipeline — how-it-works timeline reveal (opacity 0 until .hiw-visible) */
(function () {
  if (window.__zaCloneHiwRevealInit) return;
  window.__zaCloneHiwRevealInit = true;
  function revealHiw() {
    var steps = document.querySelectorAll('.how-it-works-section .hiw-step');
    if (!steps.length) return;
    function show(el) { el.classList.add('hiw-visible'); }
    // Always force-reveal quickly — live rootMargin often never fires in local preview
    steps.forEach(show);
    if (!('IntersectionObserver' in window)) return;
    var obs = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (entry.isIntersecting) {
          show(entry.target);
          obs.unobserve(entry.target);
        }
      });
    }, { rootMargin: '0px 0px -8% 0px', threshold: 0.08 });
    steps.forEach(function (step) { obs.observe(step); });
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', revealHiw);
  } else {
    revealHiw();
  }
  // Second pass after layout / late CSS
  setTimeout(revealHiw, 200);
  setTimeout(revealHiw, 1200);
})();



/* Clone pipeline — data-onscroll → zwe-om (dashboard zigzag slide-in) */
(function () {
  if (window.__zaCloneScrollRevealInit) return;
  window.__zaCloneScrollRevealInit = true;
  function revealOnscroll() {
    var nodes = document.querySelectorAll('[data-onscroll]');
    if (!nodes.length) return;
    function mark(el) {
      el.classList.add('zwe-ot', 'zwe-om', 'zwe-ob');
    }
    // Mark near-viewport immediately so zigzag images aren't stuck translated
    nodes.forEach(function (n) {
      var rect = n.getBoundingClientRect();
      if (rect.top < window.innerHeight * 1.15) mark(n);
    });
    if (!('IntersectionObserver' in window)) {
      nodes.forEach(mark);
      return;
    }
    var obs = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (entry.isIntersecting) {
          mark(entry.target);
          obs.unobserve(entry.target);
        }
      });
    }, { rootMargin: '0px 0px -8% 0px', threshold: 0.1 });
    nodes.forEach(function (n) { obs.observe(n); });
    setTimeout(function () {
      nodes.forEach(function (n) {
        if (!n.classList.contains('zwe-om')) mark(n);
      });
    }, 800);
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', revealOnscroll);
  } else {
    revealOnscroll();
  }
})();



/* Clone pipeline — hydrate empty .report-slider + re-init slick after sticky sanitize */
(function () {
  if (window.__zaCloneReportSliderInit) return;
  window.__zaCloneReportSliderInit = true;
  var ZOHO = 'https://www.zohowebstatic.com';
  function absSites(html) {
    return String(html || '').replace(
      /(src|href)=(["'])\/sites\//g,
      function (_, attr, q) { return attr + '=' + q + ZOHO + '/sites/'; }
    ).replace(
      /(src|href)=(["'])\/analytics\//g,
      function (_, attr, q) { return attr + '=' + q + 'https://www.zoho.com/analytics/'; }
    );
  }
  function ensureReportSlides(slider) {
    if (!slider || slider.children.length) return false;
    slider.innerHTML = absSites(
      '<!-- Gartner quotes -->' +
      '<div class="aem-report report3">' +
      '<h3>2026 Gartner® Magic Quadrant™</h3>' +
      '<p>Zoho Analytics has been recognized in the 2026 Gartner® Magic Quadrant™ for ABI Platforms.</p>' +
      '<a href="https://www.zoho.com/analytics/2026-gartner-mq-report.html" target="_blank" class="read-more-link nonlang">Read more</a>' +
      '</div>' +
      '<!-- Barc quotes -->' +
      '<div class="aem-report report1">' +
      '<h3>BARC - The BI &amp; Analytics Survey 24</h3>' +
      '<p>91% of surveyed users recommend Zoho Analytics. Leader in Business Value, Advanced &amp; Predictive Analytics and Ease of Use category in Analysis Focus peer group</p>' +
      '<a href="https://www.zoho.com/analytics/bi-analytics-survey-2024.html" target="_blank" class="read-more-link nonlang">Read more</a>' +
      '</div>' +
      '<!-- Dresner Quotes -->' +
      '<div class="aem-report report1">' +
      '<h3>Dresner Advisory Wisdom of Crowds® Business Intelligence Market Study</h3>' +
      '<p>Zoho yet again rated as a Leader for both customer experience and vendor credibility by Dresner Advisory</p>' +
      '<a href="https://www.zoho.com/analytics/dresner-report-2024.html" target="_blank" class="read-more-link nonlang">Read more</a>' +
      '</div>'
    );
    return true;
  }
  function initSlick(slider) {
    if (!slider || !slider.children.length) return;
    var $ = window.jQuery || window.$;
    if (!$ || !$.fn || !$.fn.slick) return;
    var $el = $(slider);
    try {
      if ($el.hasClass('slick-initialized')) $el.slick('unslick');
    } catch (e) { /* ignore */ }
    $el.slick({
      infinite: true,
      slidesToShow: 1,
      slidesToScroll: 1,
      centerPadding: '60px',
      autoplay: true,
      dots: true,
      arrows: false,
      speed: 1000,
      fade: true,
      adaptiveHeight: true
    });
  }
  function run() {
    var slider = document.querySelector('.reported-section .report-slider') ||
      document.querySelector('.report-slider');
    ensureReportSlides(slider);
    initSlick(slider);
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function () { setTimeout(run, 50); });
  } else {
    setTimeout(run, 50);
  }
  // Live zohoanalytics may fill later; re-check once
  setTimeout(run, 1500);
})();
