/**
 * faqsPage.js — FAQ search & topic filter (faqs.html)
 * ---------------------------------------------------------------------------
 * The accordion itself is native HTML (<details>/<summary>), so it works
 * without JavaScript. This file only adds searching.
 *
 * SOLID — SRP: FaqFilter reads the form and shows/hides questions. It never
 *   changes the FAQ content (that lives in the HTML).
 * PROGRESSIVE ENHANCEMENT: if this script fails, every FAQ is still visible.
 * ---------------------------------------------------------------------------
 */

class FaqFilter {
  constructor(form, root) {
    this.form = form;
    this.sections = [...root.querySelectorAll('[data-topic]')];
    this.count = root.querySelector('[data-render="count"]');
    this.empty = root.querySelector('[data-render="empty"]');
    this.total = root.querySelectorAll('.faq-item').length;
  }

  init() {
    const apply = () => this.#apply();
    this.form.addEventListener('input', apply);
    this.form.addEventListener('change', apply);
    this.form.addEventListener('submit', (event) => { event.preventDefault(); apply(); });
    this.form.addEventListener('reset', () => setTimeout(apply));

    // footer link "Fee Terms & Refunds" → faqs.html#fees opens that topic
    if (window.location.hash === '#fees') this.form.elements.faq_topic.value = 'fees';
    apply();
  }

  #apply() {
    const query = this.form.elements.faq_search.value.trim().toLowerCase();
    const topic = this.form.elements.faq_topic.value;
    let shown = 0;

    this.sections.forEach((section) => {
      const topicMatch = topic === 'all' || section.dataset.topic === topic;
      let visibleInSection = 0;

      section.querySelectorAll('.faq-item').forEach((item) => {
        const match = topicMatch && (!query || item.textContent.toLowerCase().includes(query));
        item.hidden = !match;
        // Open matching answers while searching so the parent sees them.
        item.open = Boolean(query) && match;
        if (match) visibleInSection += 1;
      });

      section.hidden = visibleInSection === 0;
      shown += visibleInSection;
    });

    this.empty.hidden = shown > 0;
    this.count.textContent = `Showing ${shown} of ${this.total} questions`;
  }
}

new FaqFilter(document.getElementById('faq_search_form'), document).init();
