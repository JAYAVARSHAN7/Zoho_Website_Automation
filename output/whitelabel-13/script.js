(function () {
  'use strict';

  /* How-it-works timeline — reveal steps on scroll */
  document.addEventListener('DOMContentLoaded', function () {
    const steps = document.querySelectorAll('.how-it-works-section .hiw-step');
    if (!steps.length || !window.IntersectionObserver) {
      steps.forEach(function (step) {
        step.classList.add('hiw-visible');
      });
      return;
    }
    const observer = new IntersectionObserver(
      function (entries) {
        entries.forEach(function (entry) {
          if (entry.isIntersecting) {
            entry.target.classList.add('hiw-visible');
            observer.unobserve(entry.target);
          }
        });
      },
      { rootMargin: '0px 0px -15% 0px', threshold: 0 }
    );
    steps.forEach(function (step) {
      observer.observe(step);
    });
  });

  /* Build vs Buy accordion + image swap */
  document.addEventListener('DOMContentLoaded', function () {
    const items = document.querySelectorAll('.bvb-acc-item');
    if (!items.length) {
      return;
    }
    items.forEach(function (item, index) {
      const trigger = item.querySelector('.bvb-acc-trigger');
      if (!trigger) {
        return;
      }
      trigger.addEventListener('click', function () {
        const wasOpen = item.classList.contains('open');
        items.forEach(function (el) {
          el.classList.remove('open');
        });
        document.querySelectorAll('.bvb-img').forEach(function (img) {
          img.classList.remove('active');
        });
        if (!wasOpen) {
          item.classList.add('open');
          const img = document.querySelector('.bvb-img[data-index="' + index + '"]');
          if (img) {
            img.classList.add('active');
          }
        } else {
          items[0].classList.add('open');
          const first = document.querySelector('.bvb-img[data-index="0"]');
          if (first) {
            first.classList.add('active');
          }
        }
      });
    });
  });

  /* FAQ accordion */
  document.addEventListener('DOMContentLoaded', function () {
    document.querySelectorAll('.z-accordianBox h4').forEach(function (heading) {
      heading.setAttribute('tabindex', '0');
      heading.setAttribute('role', 'button');

      function toggleFaq() {
        const isActive = heading.classList.contains('active');
        document.querySelectorAll('.z-accordianBox h4').forEach(function (h) {
          h.classList.remove('active');
        });
        document.querySelectorAll('.z-accordianBox > ul').forEach(function (ul) {
          ul.style.display = 'none';
        });
        if (!isActive) {
          heading.classList.add('active');
          const list = heading.parentElement.querySelector('ul');
          if (list) {
            list.style.display = 'block';
          }
        }
      }

      heading.addEventListener('click', toggleFaq);
      heading.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          toggleFaq();
        }
      });
    });

    const firstFaq = document.querySelector('.z-accordianBox h4.active');
    if (firstFaq) {
      const firstList = firstFaq.parentElement.querySelector('ul');
      if (firstList) {
        firstList.style.display = 'block';
      }
    }
  });
})();
