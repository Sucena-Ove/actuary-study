(() => {
  'use strict';
  function oldMapLink() {
    if (location.hash === '#knowledge-map') location.replace('probability.html#knowledge-map');
  }
  oldMapLink();
  window.addEventListener('hashchange', oldMapLink);
  const box = document.getElementById('hub-search');
  const status = document.getElementById('hub-status');
  const groups = document.querySelectorAll('.hub-directory');
  const norm = v => v.normalize('NFKC').toLowerCase().trim();
  function search() {
    const words = norm(box.value).split(/\s+/).filter(Boolean);
    let hits = 0;
    for (const group of groups) {
      let found = 0;
      for (const link of group.querySelectorAll('[data-topic]')) {
        const text = norm(link.dataset.topic);
        link.hidden = !words.every(w => text.includes(w));
        if (!link.hidden) found++;
      }
      group.hidden = !found;
      hits += found;
    }
    status.textContent = !words.length ? '' : hits ? '找到 '+hits+' 个相关专题。' : '没有匹配的专题，试试“年金”或“条件概率”。';
  }
  box.addEventListener('input',search);
  search();
})();
