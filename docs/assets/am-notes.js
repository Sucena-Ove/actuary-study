(() => {
  'use strict';
  const input = document.getElementById('an-search');
  const status = document.getElementById('an-status');
  const links = Array.from(document.querySelectorAll('.an-menu a'));
  const norm = s => s.normalize('NFKC').toLowerCase().replace(/[\s‐‑–—-]/g,'');
  const units = links.map(link => {
    const unit = document.getElementById(link.hash.slice(1));
    return {link, unit, text:norm(unit.textContent)};
  });
  function filter() {
    const words = input.value.trim().split(/\s+/).map(norm).filter(Boolean);
    let n = 0;
    for (const {link,unit,text} of units) {
      const show = words.every(w=>text.includes(w));
      unit.hidden = link.hidden = !show;
      if (show) n++;
    }
    status.textContent = !words.length ? '' : n ? '找到 '+n+' 个专题，保留完整公式和例题。' : '没有匹配的专题，请尝试更短的词。';
    document.getElementById('an-print').disabled = !n;
  }
  input.addEventListener('input',filter);
  document.getElementById('an-reset').onclick=()=>{input.value=''; filter(); input.focus();};
  document.getElementById('an-print').onclick=()=>window.print();
  function activate(){
    links.forEach(link=>link.hash===location.hash ? link.setAttribute('aria-current','location') : link.removeAttribute('aria-current'));
  }
  window.addEventListener('hashchange',activate);
  activate();
  filter();
})();
