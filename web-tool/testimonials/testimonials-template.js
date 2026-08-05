// testimonials/testimonials-template.js
// Customer-stories marquee — content placeholders (real quotes/names + prezohoweb photos).
// Source: running-tesimonials.html · fixed peach/mint/blue card palette (Rulesbook §2.2.2).

export const TESTIMONIALS_START_MARKER =
  '<!-- CUSTOMER STORIES / TESTIMONIALS — auto-injected by Web Page Builder -->';
export const TESTIMONIALS_END_MARKER =
  '<!-- /end CUSTOMER STORIES / TESTIMONIALS -->';

const PHOTO = 'https://prezohoweb.zoho.com/';

/** One card — photo is prezohoweb placeholder; quote/name kept as content scaffold. */
function card({ name, role, quote, scroll }) {
  return `
                    <div class="zwc-nav-box" data-scroll-section="${scroll}">
                        <div class="profile-wrappper">
                            <div>
                                <!-- TODO: replace with final asset -->
                                <img src="${PHOTO}" alt="Photo of ${name}, ${role}" width="58" height="58">
                            </div>
                            <div>
                                <h6>${name}</h6>
                                <span class="designation">${role}</span>
                            </div>
                        </div>
                        <div class="descriptions-wrapper">
                            <p>${quote}</p>
                        </div>
                    </div>`;
}

const CARDS = [
  {
    name: 'Rupendra Nigam',
    role: 'Vice President of IT, Spykar Lifestyles',
    quote:
      '"We have good visibility on the exact stock levels in each of the leading multi-branded stores across India on any typical day. These were not possible before."',
    scroll: 1
  },
  {
    name: 'Daniel Franey',
    role: 'Director & Shareholder, Courier Logistics Limited',
    quote:
      '"With Zoho Analytics, the ability to visualize things became easy. Most of my managers now use Zoho dashboards and quickly create reports themselves."',
    scroll: 2
  },
  {
    name: 'Filip Goossens',
    role: 'CEO & MD of ON TIME Logistics',
    quote:
      '"Zoho Analytics is very easy to set up and easy to learn. It got us quick results and it has a very intuitive user interface."',
    scroll: 3
  },
  {
    name: 'Greg Szabo',
    role: 'Co-founder and Operations Manager, Package Mate',
    quote:
      '"Zoho Analytics integration is very smooth. I found no hindrance while integrating other apps with Zoho Analytics."',
    scroll: 4
  },
  {
    name: 'Ben Smith',
    role: 'advisor and former COO of Sugarfina',
    quote:
      '"Zoho Analytics is the only product with the right mix of cost and value—with features like data visualization, integration, data blending, collaboration, user filters, drag and drop, geomaps, and much more at an affordable price."',
    scroll: 5
  },
  {
    name: 'ED Levis',
    role: 'Head of IT, NYC Navigator',
    quote:
      '"Data visualization is important for any BI tool. It\'s great to present data in a way that is meaningful to the audience, helping them quickly grasp the content. That\'s where Zoho Analytics is very strong. We now analyze our sales, operations, and finance using Zoho Analytics."',
    scroll: 6
  }
];

function wrapRow() {
  return `
                <div class="zwc-nav-box-wrap">
${CARDS.map((c) => card(c)).join('\n')}
                </div>`;
}

/**
 * Full testimonials-section with header + dual marquee rows (content placeholders).
 * Not an empty overall shell — cards have real copy; photos are prezohoweb TODOs.
 */
export function buildTestimonialsSnippet({ heading = 'Hear from our happy customers' } = {}) {
  return `
<!-- ═══════════════════════════════════════════════════════════════
     CUSTOMER STORIES / TESTIMONIALS — auto-injected by Web Page Builder
     Content placeholders: real quotes/names · photos = prezohoweb + TODO
     Replaces empty za-custories / overall placeholder shells.
     To remove: delete everything between these comment markers.
     ═══════════════════════════════════════════════════════════════ -->
${TESTIMONIALS_START_MARKER}
<section class="testimonials-section" id="customer-stories" aria-label="Customer testimonials">
    <div class="content-wrap">
        <h2>${heading}</h2>
        <a href="/analytics/customers.html">See all testimonials <span class="arrow"></span></a>
    </div>
    <div class="zwc-nav-scroll-section">
        <div>
${wrapRow()}
${wrapRow()}
        </div>
    </div>
</section>

<style>
/* ── Customer stories marquee (fixed extracted palette — not page theme) ── */
.testimonials-section {
    padding: 0 0 110px;
}
.testimonials-section .content-wrap {
    display: flex;
    align-items: center;
    justify-content: space-between;
}
.testimonials-section .content-wrap h2 {
    font-size: 35px;
    margin: 0 0 15px;
    text-align: left;
}
.testimonials-section .content-wrap a {
    color: var(--primary-btn-color, #e42527);
    font-size: 22px;
    font-family: var(--zf-primary-semibold), Zoho_Puvi_SemiBold, sans-serif;
    line-height: 35px;
    display: flex;
    align-items: center;
    text-decoration: none;
}
.testimonials-section .content-wrap a .arrow {
    border: solid var(--primary-btn-color, #e42527);
    border-width: 0 3px 3px 0;
    display: inline-block;
    padding: 3px;
    transform: rotate(-45deg);
    margin-left: 10px;
}
.zwc-nav-scroll-section {
    overflow: hidden;
    position: relative;
    z-index: 2;
    margin-top: 60px;
}
.zwc-nav-scroll-section > div:first-child {
    display: flex;
}
@keyframes za-testimonial-marquee {
    0% { transform: translateX(0); }
    100% { transform: translateX(-100%); }
}
.zwc-nav-box-wrap {
    display: flex;
    gap: 20px;
    animation: 45s linear 0s infinite normal none running za-testimonial-marquee;
    padding-right: 20px;
    flex: 1;
}
.zwc-nav-scroll-section > div:hover .zwc-nav-box-wrap {
    animation-play-state: paused;
}
.zwc-nav-box {
    padding: 25px;
    min-width: 384px;
    cursor: pointer;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    border-radius: 8px;
    flex: 1;
    border-width: 1px;
    border-style: solid;
}
/* Fixed peach / mint / blue / cream — Rulesbook §2.2.2 */
.zwc-nav-box:nth-child(1),
.zwc-nav-box:nth-child(5) {
    background-color: #FFF4E8;
    border-color: #F0DCC8;
}
.zwc-nav-box:nth-child(2),
.zwc-nav-box:nth-child(6) {
    background-color: #EEF8F4;
    border-color: #C8E8D8;
}
.zwc-nav-box:nth-child(3),
.zwc-nav-box:nth-child(7) {
    background-color: #EEF4FC;
    border-color: #D4E4F5;
}
.zwc-nav-box:nth-child(4),
.zwc-nav-box:nth-child(8) {
    background-color: #FFFAEC;
    border-color: #F2E9D0;
}
.zwc-nav-box:nth-child(1) .descriptions-wrapper,
.zwc-nav-box:nth-child(5) .descriptions-wrapper {
    background-color: rgba(240, 220, 200, 0.43);
    border: 1px solid rgba(240, 220, 200, 0.43);
}
.zwc-nav-box:nth-child(2) .descriptions-wrapper,
.zwc-nav-box:nth-child(6) .descriptions-wrapper {
    background-color: rgba(200, 232, 216, 0.45);
    border: 1px solid rgba(200, 232, 216, 0.45);
}
.zwc-nav-box:nth-child(3) .descriptions-wrapper,
.zwc-nav-box:nth-child(7) .descriptions-wrapper {
    background-color: rgba(212, 228, 245, 0.42);
    border: 1px solid rgba(212, 228, 245, 0.42);
}
.zwc-nav-box:nth-child(4) .descriptions-wrapper,
.zwc-nav-box:nth-child(8) .descriptions-wrapper {
    background-color: rgba(242, 233, 208, 0.4);
    border: 1px solid rgba(242, 233, 208, 0.4);
}
.testimonials-section .profile-wrappper {
    display: flex;
    gap: 15px;
}
.testimonials-section .profile-wrappper > div > img {
    width: 58px;
    height: 58px;
    object-fit: cover;
    border-radius: 50%;
    max-width: unset;
    background: #f3f4f6;
}
.testimonials-section .profile-wrappper > div > h6 {
    font-size: 20px;
    margin: 0 0 8px;
    font-family: var(--zf-primary-semibold), Zoho_Puvi_SemiBold, sans-serif;
}
.testimonials-section .profile-wrappper > div > .designation {
    font-size: 17px;
    font-family: var(--zf-primary-regular), Zoho_Puvi_Regular, sans-serif;
}
.testimonials-section .descriptions-wrapper {
    padding: 30px;
    margin-top: 50px;
    border-radius: 6px;
}
.testimonials-section .descriptions-wrapper p {
    font-size: 17px;
    margin: 0;
}
@media (max-width: 1080px) {
    .testimonials-section .content-wrap h2 { font-size: 25px; }
    .testimonials-section .content-wrap a { font-size: 18px; }
}
@media (max-width: 991px) {
    .testimonials-section .content-wrap { flex-wrap: wrap; gap: 12px; }
}
@media (max-width: 565px) {
    .testimonials-section .content-wrap h2 {
        font-size: 25px;
        line-height: 33px;
        width: 100%;
    }
    .testimonials-section .descriptions-wrapper p { font-size: 15px; }
    .testimonials-section { padding: 0 0 70px; }
    .zwc-nav-scroll-section { margin-top: 30px; }
    .zwc-nav-box { min-width: 300px; }
}
</style>
${TESTIMONIALS_END_MARKER}
`.trim();
}

/** Remove a previously auto-injected block. */
export function stripTestimonialsBlock(html) {
  const start = html.indexOf(TESTIMONIALS_START_MARKER);
  if (start === -1) {
    // Also strip banner comment block if present without marker (retry)
    const banner = html.indexOf('CUSTOMER STORIES / TESTIMONIALS — auto-injected');
    if (banner === -1) return html;
    const from = html.lastIndexOf('<!--', banner);
    const end = html.indexOf(TESTIMONIALS_END_MARKER, banner);
    if (from === -1 || end === -1) return html;
    return html.slice(0, from) + html.slice(end + TESTIMONIALS_END_MARKER.length);
  }
  // Walk back to opening ═══ comment if present
  const from = html.lastIndexOf('<!--', start);
  const end = html.indexOf(TESTIMONIALS_END_MARKER, start);
  if (end === -1) {
    const styleEnd = html.indexOf('</style>', start);
    if (styleEnd === -1) return html;
    return html.slice(0, from === -1 ? start : from) + html.slice(styleEnd + '</style>'.length);
  }
  return html.slice(0, from === -1 ? start : from) + html.slice(end + TESTIMONIALS_END_MARKER.length);
}

/** Remove agent-composed empty za-custories or hollow testimonials shells. */
export function stripAgentCustomerStories(html) {
  let out = html;
  out = out.replace(
    /<section[^>]*class=["'][^"']*\bza-custories-section\b[^"']*["'][^>]*>[\s\S]*?<\/section>/gi,
    ''
  );
  out = out.replace(
    /<section[^>]*class=["'][^"']*\btestimonials-section\b[^"']*["'][^>]*>[\s\S]*?<\/section>/gi,
    (block) => {
      if (block.includes('auto-injected by Web Page Builder')) return block;
      if (/zwc-nav-box/i.test(block) && /descriptions-wrapper/i.test(block) && !/&nbsp;/.test(block)) {
        return block;
      }
      return '';
    }
  );
  return out;
}
