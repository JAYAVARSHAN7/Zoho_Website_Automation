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



/* Clone pipeline — how-it-works: IntersectionObserver → .hiw-visible (slide/fade) */
(function () {
  if (window.__zaCloneHiwRevealInit) return;
  window.__zaCloneHiwRevealInit = true;

  function show(el) {
    if (!el || el.classList.contains('hiw-visible')) return;
    el.classList.add('hiw-visible');
  }

  function initHiw() {
    var steps = document.querySelectorAll('.how-it-works-section .hiw-step');
    if (!steps.length) return;

    if (!('IntersectionObserver' in window)) {
      steps.forEach(show);
      return;
    }

    var obs = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (!entry.isIntersecting) return;
        show(entry.target);
        obs.unobserve(entry.target);
      });
    }, {
      root: null,
      // Trigger when ~20% of the step is in the lower viewport (visible transition)
      rootMargin: '0px 0px -12% 0px',
      threshold: [0, 0.15, 0.35]
    });

    // Double-rAF: paint initial opacity:0 / translated state FIRST, then observe
    requestAnimationFrame(function () {
      requestAnimationFrame(function () {
        steps.forEach(function (step) { obs.observe(step); });
      });
    });

    // Safety only — after many seconds, reveal any still-hidden steps already on screen
    setTimeout(function () {
      steps.forEach(function (step) {
        if (step.classList.contains('hiw-visible')) return;
        var r = step.getBoundingClientRect();
        if (r.top < window.innerHeight && r.bottom > 0) show(step);
      });
    }, 8000);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initHiw);
  } else {
    initHiw();
  }
})();



/* Clone pipeline — [data-onscroll] IntersectionObserver → .zwe-om (zigzag slide-in) */
(function () {
  if (window.__zaCloneScrollRevealInit) return;
  window.__zaCloneScrollRevealInit = true;

  function mark(el) {
    if (!el || el.classList.contains('zwe-om')) return;
    el.classList.add('zwe-ot', 'zwe-om', 'zwe-ob');
  }

  function initScrollReveal() {
    var nodes = document.querySelectorAll('[data-onscroll]');
    if (!nodes.length) return;

    if (!('IntersectionObserver' in window)) {
      nodes.forEach(mark);
      return;
    }

    var obs = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (!entry.isIntersecting) return;
        // Prefer observing the animated unit (main-wrapper / section)
        mark(entry.target);
        obs.unobserve(entry.target);
      });
    }, {
      root: null,
      rootMargin: '0px 0px -15% 0px',
      threshold: [0, 0.12, 0.25]
    });

    // Paint initial translate/opacity, then attach observers (enables visible transition)
    requestAnimationFrame(function () {
      requestAnimationFrame(function () {
        nodes.forEach(function (n) { obs.observe(n); });
      });
    });

    setTimeout(function () {
      nodes.forEach(function (n) {
        if (n.classList.contains('zwe-om')) return;
        var r = n.getBoundingClientRect();
        if (r.top < window.innerHeight && r.bottom > 40) mark(n);
      });
    }, 8000);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initScrollReveal);
  } else {
    initScrollReveal();
  }
})();



/* Clone pipeline — hydrate empty .report-slider + .rating-table (live JS often skips locally) */
(function () {
  if (window.__zaCloneReportSliderInit) return;
  window.__zaCloneReportSliderInit = true;
  var ZOHO = 'https://www.zohowebstatic.com';
  var RATING_HTML = "<div class=\"rating-sec\"><div class=\"rating-left\"><span data-lazy class=\"svg-sprites finance-online\"></span></div><div class=\"rating-right\"><h5 class=\"rating-txt\"><span class=\"rating_count\"><span class=\"count\">4</span>.<span class=\"count\">4</span></span>/ 5</h5><div class=\"star-con\"><span class=\"anim-star svg-sprites rate1 four_half1\"></span><span class=\"gray-star svg-sprites\"></span></div></div></div><div class=\"rating-sec\"><div class=\"rating-left\"><span data-lazy class=\"svg-sprites trust-radius\"></span></div><div class=\"rating-right\"><h5 class=\"rating-txt\"><span class=\"count rating_count\"><span class=\"count\">8</span>.<span class=\"count\">7</span></span>/ 10</h5><div class=\"star-con\"><span class=\"anim-star svg-sprites rate2 four_half1\"></span><span class=\"gray-star svg-sprites\"></span></div></div></div><div class=\"rating-sec\"><div class=\"rating-left\"><span data-lazy class=\"svg-sprites pc\"></span></div><div class=\"rating-right\"><h5 class=\"rating-txt\"><span class=\"count rating_count\"><span class=\"count\">4</span>.<span class=\"count\">4</span></span>/ 5</h5><div class=\"star-con\"><span class=\"anim-star svg-sprites rate3 four_half1\"></span><span class=\"gray-star svg-sprites\"></span></div></div></div><div class=\"rating-sec\"><div class=\"rating-left\"><span data-lazy class=\"svg-sprites get-app\"></span></div><div class=\"rating-right\"><h5 class=\"rating-txt\"><span class=\"count rating_count\"><span class=\"count\">4</span>.<span class=\"count\">3</span></span>/ 5</h5><div class=\"star-con\"><span class=\"anim-star svg-sprites rate4 four_half1\"></span><span class=\"gray-star svg-sprites\"></span></div></div></div><div class=\"rating-sec\"><div class=\"rating-left\"><span data-lazy class=\"svg-sprites capterra\"></span></div><div class=\"rating-right\"><h5 class=\"rating-txt\"><span class=\"count rating_count\"><span class=\"count\">4</span>.<span class=\"count\">6</span></span>/ 5</h5><div class=\"star-con\"><span class=\"anim-star svg-sprites rate5 four_half1\"></span><span class=\"gray-star svg-sprites\"></span></div></div></div><div class=\"rating-sec\"><div class=\"rating-left\"><span data-lazy class=\"svg-sprites google-play\"></span></div><div class=\"rating-right\"><h5 class=\"rating-txt\"><span class=\"count rating_count\"><span class=\"count\">4</span>.<span class=\"count\">4</span></span>/ 5</h5><div class=\"star-con\"><span class=\"anim-star svg-sprites rate6 four_half1\"></span><span class=\"gray-star svg-sprites\"></span></div></div></div><div class=\"rating-sec\"><div class=\"rating-left\"><span data-lazy class=\"svg-sprites app-store\"></span></div><div class=\"rating-right\"><h5 class=\"rating-txt\"><span class=\"count rating_count\"><span class=\"count\">4</span>.<span class=\"count\">4</span></span>/ 5</h5><div class=\"star-con\"><span class=\"anim-star svg-sprites rate7 four_half1\"></span><span class=\"gray-star svg-sprites\"></span></div></div></div><div class=\"rating-sec\"><div class=\"rating-left\"><span data-lazy class=\"svg-sprites softeware-suggest\"></span></div><div class=\"rating-right\"><h5 class=\"rating-txt\"><span class=\"count rating_count\"><span class=\"count\">4</span>.<span class=\"count\">37</span></span>/ 5</h5><div class=\"star-con\"><span class=\"anim-star svg-sprites rate8 four_half1\"></span><span class=\"gray-star svg-sprites\"></span></div></div></div><div class=\"rating-sec\"><div class=\"rating-left\"><span data-lazy class=\"svg-sprites gatner\"></span></div><div class=\"rating-right\"><h5 class=\"rating-txt\"><span class=\"count rating_count\"><span class=\"count\">8</span>.<span class=\"count\">7</span></span>/ 10</h5><div class=\"star-con\"><span class=\"anim-star svg-sprites rate9 four_half1\"></span><span class=\"gray-star svg-sprites\"></span></div></div></div><div style=\"clear:both\"></div>";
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
    if (!slider || slider.querySelector('.aem-report')) return false;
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
  function ensureRatingTable(table) {
    if (!table) return false;
    if (table.querySelector('.rating-sec')) return false;
    table.innerHTML = RATING_HTML;
    return true;
  }
  function animateStars(root) {
    if (!root) return;
    var wrap = root.querySelector('.content-wrap');
    if (!wrap || wrap.classList.contains('animated')) return;
    // Live CSS: .reported-section .content-wrap.animated .anim-star { width: 90% }
    // paint width:0 first, then expand (yellow sprites become visible)
    requestAnimationFrame(function () {
      requestAnimationFrame(function () {
        wrap.classList.add('animated');
      });
    });
  }
  function initStarReveal(root) {
    if (!root || root.__zaStarObs) return;
    root.__zaStarObs = true;
    function kick() { animateStars(root); }
    if (!('IntersectionObserver' in window)) {
      kick();
      return;
    }
    var obs = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (!entry.isIntersecting) return;
        kick();
        obs.unobserve(entry.target);
      });
    }, { root: null, rootMargin: '0px 0px -10% 0px', threshold: 0.2 });
    obs.observe(root);
    // Safety if already on screen
    setTimeout(function () {
      var r = root.getBoundingClientRect();
      if (r.top < window.innerHeight && r.bottom > 0) kick();
    }, 1200);
  }
  function initSlick(slider) {
    if (!slider || !slider.querySelector('.aem-report')) return;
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
    var root = document.querySelector('.reported-section');
    var slider = (root && root.querySelector('.report-slider')) ||
      document.querySelector('.report-slider');
    var table = (root && root.querySelector('.rating-table')) ||
      document.querySelector('.rating-table');
    ensureReportSlides(slider);
    ensureRatingTable(table);
    initSlick(slider);
    initStarReveal(root);
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function () { setTimeout(run, 50); });
  } else {
    setTimeout(run, 50);
  }
  // Live zohoanalytics may clear then fail — re-hydrate once
  setTimeout(run, 800);
  setTimeout(run, 2000);
})();



/* Clone pipeline — article left-tab sticky + scrollspy (cloud-reporting-tools) */
(function () {
  if (window.__zaCloneArticleTocInit) return;
  window.__zaCloneArticleTocInit = true;

  function docTop(el) {
    return el.getBoundingClientRect().top + window.pageYOffset;
  }

  function headerOffset() {
    var header = document.querySelector('.product-header-top');
    return header ? header.offsetHeight : 0;
  }

  function init() {
    var tabs = document.getElementById('tabs');
    var leftTab = document.querySelector('.tabsection .left-tab');
    var rightContent = document.getElementById('right-content');
    if (!tabs || !leftTab || !rightContent) return;

    var isClickScrolling = false;
    var clickScrollTimer = null;
    var ticking = false;

    tabs.querySelectorAll('a[href^="#"]').forEach(function (link) {
      link.addEventListener('click', function (e) {
        var href = link.getAttribute('href');
        if (!href || href.charAt(0) !== '#') return;
        var target = document.querySelector(href);
        if (!target) return;
        e.preventDefault();
        tabs.querySelectorAll('a').forEach(function (a) { a.classList.remove('active'); });
        link.classList.add('active');
        isClickScrolling = true;
        if (clickScrollTimer) clearTimeout(clickScrollTimer);
        window.scrollTo({ top: docTop(target) - 100, behavior: 'smooth' });
        clickScrollTimer = setTimeout(function () { isClickScrolling = false; }, 700);
      });
    });

    function updateStickyNav() {
      if (window.innerWidth <= 1200) {
        leftTab.style.display = 'none';
        return;
      }
      leftTab.style.display = '';
      var tabsection = document.querySelector('.tabsection');
      var contentTop = docTop(rightContent);
      var sectionEnd = tabsection
        ? tabsection.offsetTop + tabsection.offsetHeight - 80
        : Infinity;
      var y = window.pageYOffset;
      if (y >= contentTop - 160 && y < sectionEnd) {
        tabs.classList.add('fixed');
      } else {
        tabs.classList.remove('fixed');
      }
    }

    function updateActiveTab() {
      if (isClickScrolling) return;
      var trigger = window.pageYOffset + headerOffset() + 60;
      var currentId = null;
      tabs.querySelectorAll('a[href^="#"]').forEach(function (a) {
        var id = a.getAttribute('href').slice(1);
        if (!id) return;
        var el = document.getElementById(id);
        if (el && trigger >= docTop(el)) currentId = id;
      });
      if (!currentId) return;
      tabs.querySelectorAll('a').forEach(function (a) {
        a.classList.toggle('active', a.getAttribute('href') === '#' + currentId);
      });
    }

    function onScroll() {
      if (ticking) return;
      ticking = true;
      window.requestAnimationFrame(function () {
        updateStickyNav();
        updateActiveTab();
        ticking = false;
      });
    }

    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', updateStickyNav);
    updateStickyNav();
    updateActiveTab();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();



/* Clone pipeline — Trusted Brands marquee init */
(function () {
  if (window.__zaCloneTrustedBrandsInit) return;
  window.__zaCloneTrustedBrandsInit = true;

  var SLICK_STEP_PX = 261;
  var SLICK_STEP_MS = 3018;
  var COUNT_DURATION = 2000;

  function startMarquee(trustWrap, track) {
    if (!trustWrap || !track || track.classList.contains('tb-track--playing')) return;
    var oneSetWidth = track.scrollWidth / 2;
    if (!oneSetWidth || !isFinite(oneSetWidth)) oneSetWidth = track.scrollWidth || 2400;
    var durationMs = Math.round((oneSetWidth / SLICK_STEP_PX) * SLICK_STEP_MS);
    track.style.setProperty('--tb-scroll-end', '-' + oneSetWidth + 'px');
    track.style.setProperty('--tb-marquee-duration', durationMs + 'ms');
    track.classList.add('tb-track--playing');
  }

  function initMarquee() {
    var trustWrap = document.querySelector('.za-brandsCounts .trusted-icon-wrap')
      || document.querySelector('.za-brandsCounts .trust-icon-wrap');
    var track = document.querySelector('.za-brandsCounts .tb-track')
      || document.querySelector('.za-brandsCounts .trust-icon');
    if (!trustWrap || !track) return;
    if (!track.classList.contains('tb-track')) track.classList.add('tb-track');

    if ('IntersectionObserver' in window) {
      var obs = new IntersectionObserver(function (entries, o) {
        entries.forEach(function (entry) {
          if (!entry.isIntersecting) return;
          startMarquee(trustWrap, track);
          o.disconnect();
        });
      }, { threshold: 0, rootMargin: '0px 0px -10% 0px' });
      obs.observe(trustWrap);
    } else {
      startMarquee(trustWrap, track);
    }
  }

  function animateCount(el, start, end, duration) {
    var startTime = null;
    function step(ts) {
      if (!startTime) startTime = ts;
      var progress = Math.min((ts - startTime) / duration, 1);
      el.textContent = String(Math.floor(progress * (end - start) + start));
      if (progress < 1) window.requestAnimationFrame(step);
    }
    window.requestAnimationFrame(step);
  }

  function initCounts() {
    var countsWrap = document.querySelector('.za-brandsCounts .za-cust-counts[data-onscroll]')
      || document.querySelector('.za-brandsCounts .za-cust-counts');
    if (!countsWrap) return;
    var ran = false;
    function run() {
      if (ran) return;
      ran = true;
      countsWrap.querySelectorAll('.counts').forEach(function (el) {
        var target = parseInt(el.getAttribute('data-target') || el.textContent, 10);
        if (!target || !isFinite(target)) return;
        el.textContent = '1';
        animateCount(el, 1, target, COUNT_DURATION);
      });
    }
    if ('IntersectionObserver' in window) {
      var obs = new IntersectionObserver(function (entries, o) {
        entries.forEach(function (entry) {
          if (!entry.isIntersecting) return;
          run();
          o.disconnect();
        });
      }, { threshold: 0.4 });
      obs.observe(countsWrap);
    } else {
      run();
    }
  }

  function boot() {
    initMarquee();
    initCounts();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
