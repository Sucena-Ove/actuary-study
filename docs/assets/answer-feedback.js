// The result illustration lives in the feedback strip. It follows the question
// through scrolling and disappears with it, without obscuring the explanation.
(() => {
  'use strict';
  let active;

  const sparkle = (x, y, scale, color, delay) =>
    `<g transform="translate(${x} ${y}) scale(${scale})">
      <path class="af-spark" style="--wait:${delay}ms" fill="${color}"
        d="M0-9C1-2.5 2-1 7 0 2 1 1 2.5 0 9-1 2.5-2 1-7 0-2-1-1-2.5 0-9Z"/>
    </g>`;

  function leaf(x, y, angle, size, colors, delay, motion='af-fly') {
    const [top, shade, vein]=colors;
    return `<g transform="translate(${x} ${y})"><g class="${motion}" style="--wait:${delay}ms">
      <g transform="rotate(${angle}) scale(${size})">
        <path fill="${top}" d="M-20 6C-15-11-3-16 21-10 14 10 0 18-20 6Z"/>
        <path fill="${shade}" d="M-20 6Q5 4 21-10C14 10 0 18-20 6Z"/>
        <path d="M-23 7Q3 4 19-9M-10 5Q-9 0-4-5M-2 3Q0-2 5-6M-7 5L1 9M2 1L9 4"
          stroke="${vein}" stroke-width="1.3" stroke-linecap="round" fill="none"/>
        <path d="M-27 9L-20 6" stroke="${shade}" stroke-width="2" stroke-linecap="round"/>
      </g>
    </g></g>`;
  }

  const spring=['#72cd80','#279465','#d7ffc1'];
  const moss=['#b3dc62','#65ae48','#f4ffc3'];
  const pine=['#46b490','#137960','#c7f8d3'];
  const amber=['#fccc75','#df8a42','#fff4c4'];
  const wind = `<g fill="none" stroke-linecap="round" stroke-width="2.4">
    <path class="af-wind" stroke="#fff" pathLength="1" d="M3 39C55 22 75 75 132 51S196 20 219 24"/>
    <path class="af-wind" stroke="#7bc69e" opacity=".8" pathLength="1" style="--wait:100ms"
      d="M14 63C62 89 98 53 75 42 51 31 40 78 109 75Q168 73 200 46"/>
    <path class="af-wind" stroke="#fff" pathLength="1" style="--wait:260ms"
      d="M69 96C111 90 151 52 183 64T224 64"/>
  </g>`;

  const meadow=() => `
    <circle cx="134" cy="55" r="45" fill="#f5ffd7" opacity=".65"/>
    ${wind}
    ${leaf(50,32,51,.51,moss,0)}
    ${leaf(99,65,14,.83,pine,160)}
    ${leaf(131,31,-9,1.19,spring,245)}
    ${leaf(161,79,44,.61,moss,340)}
    ${leaf(189,34,-30,.46,pine,440)}
    ${sparkle(81,19,.7,'#eab34b',720)}
    ${sparkle(137,64,.9,'#fff',1020)}
    ${sparkle(186,55,.58,'#fff',1210)}`;

  const meadowMiss=() => `
    <path fill="#ffeccc" opacity=".8" d="M86 86A49 49 0 1 1 180 86Z"/>
    <path class="af-wind" pathLength="1" d="M19 28C60 16 139 45 126 23S71 25 118 50L133 58"
      stroke="#bcaa78" stroke-width="1.8" stroke-linecap="round" stroke-dasharray="4 6" fill="none"/>
    <path d="M46 87Q111 80 202 88" stroke="#ca936b" stroke-width="2" fill="none" stroke-linecap="round"/>
    <ellipse class="af-shadow" cx="132" cy="84" rx="35" ry="3.6" fill="#b37752" opacity=".27"/>
    ${leaf(78,51,62,.5,spring,0,'af-fall')}
    ${leaf(138,69,35,1.23,amber,120,'af-fall')}
    <g class="af-bump" fill="none" stroke="#d47d4e" stroke-width="2.4" stroke-linecap="round">
      <path d="M99 78L92 73M105 71L101 63M171 80L179 76M165 74L169 68"/>
    </g>`;

  const dolphin = `<g transform="translate(126 45)"><g class="af-leap">
    <path fill="#25779c" d="M-48 13Q-54 3-64 7L-55 20Q-60 26-60 35-49 32-45 24L-35 15Z"/>
    <path fill="#1e749f" d="M-22-18Q-23-28-34-30-21-35-5-26Z"/>
    <path fill="#499cbe" d="M11-5Q13 9 29 14L27-5Z"/>
    <path fill="#228ab7" d="M-53 21C-46-10-32-27-5-29 15-32 32-22 37-12 46-10 56-6 54-2
      53 3 34 2 29 2 4 3-17-11-45 22Q-51 27-53 21Z"/>
    <path fill="#49b9d5" d="M-51 20C-45-9-25-23-7-24 12-25 24-17 34-10 39-7 52-6 51-3
      Q49 0 36-1C12-4-14-20-45 21Z"/>
    <path fill="#eafcff" d="M-46 22C-23-10-3-15 19-7L32-3Q40-2 53-3C53 2 41 3 29 2
      10 3-14-11-44 23Z"/>
    <path d="M28-6Q36-1 46-3" stroke="#156285" fill="none" stroke-width="1.5" stroke-linecap="round"/>
    <path fill="#197ca8" d="M-2-8C-5 5-10 10-17 13Q4 16 12-5Z"/>
    <path fill="#176e96" d="M-47 21Q-58 23-60 35-50 33-46 25L-38 17Z"/>
    <path d="M-33-12Q-19-28 2-26" stroke="#9cebf6" fill="none" stroke-width="2.1" stroke-linecap="round"/>
    <circle cx="21" cy="-11.5" r="3.5" fill="#103e60"/>
    <circle cx="22" cy="-12.5" r="1.25" fill="#fff"/>
  </g></g>`;

  const waves = `<g class="af-water">
    <path fill="#fff" d="M-20 80Q13 66 53 75T114 75T170 72T240 71V108H-20Z"/>
    <path fill="#75d5e9" d="M-20 85C18 72 42 74 73 80S131 66 165 73 212 81 240 71V108H-20Z"/>
    <path fill="#31b6d6" d="M-20 86C30 74 57 96 98 87S147 72 196 81Q217 84 240 76V108H-20Z"/>
    <path fill="#2694c0" d="M-20 104Q5 90 41 97T115 95T175 90T240 82V108H-20Z"/>
    <path d="M24 85Q45 85 59 90M170 83L182 85M192 87H196M97 95L119 91M126 89L132 88"
      stroke="#edffff" stroke-width="2.5" fill="none" stroke-linecap="round"/>
  </g>`;
  const spray = (x,y,delay) => `<g transform="translate(${x} ${y})">
    ${[[-23,-14,3],[-10,-22,2.7],[5,-23,1.8],[18,-11,2.3],[27,-18,1.5]].map(([dx,dy,r],i)=>
      `<circle class="af-spray" fill="${i%2?'#fff':'#3db7d7'}" r="${r}" style="--dx:${dx}px;--dy:${dy}px;--wait:${delay+i*36}ms"/>`).join('')}
    <path class="af-foam" style="--wait:${delay}ms" fill="#fff" d="M-24 2Q-18 0-10 2Q-13-7-19-10-7-10-1-1L5-12 10-1Q17-9 23-6L14 1Q23 0 30 4Q0 7-24 2"/>
  </g>`;
  const sea=()=>`
    <circle cx="159" cy="40" r="27" fill="#fff3c9"/>
    <path fill="#fff" opacity=".82" d="M122 42Q140 39 145 42Q158 39 183 44H126Z"/>
    ${dolphin}
    ${waves}
    ${spray(67,77,240)}
    ${spray(186,76,1270)}
    ${sparkle(66,28,.9,'#fff',580)}
    ${sparkle(152,61,.7,'#fff',870)}
    ${sparkle(196,28,.75,'#edb855',1030)}`;
  const seaMiss=()=>`
    <circle cx="127" cy="59" r="48" fill="#ffedd9"/>
    <g fill="#fdfdff" opacity=".92">
      <path d="M42 48Q43 44 49 44C48 31 70 27 74 40Q82 36 90 48Z"/>
      <path d="M151 26Q154 21 161 22Q170 7 180 22Q189 21 191 26Z"/>
    </g>
    ${waves}
    <g transform="translate(126 81)" fill="none" stroke="#fff" stroke-width="2">
      <ellipse class="af-ring" rx="39" ry="7" style="--wait:680ms"/>
      <ellipse class="af-ring" rx="39" ry="7" style="--wait:910ms"/>
      <ellipse rx="16" ry="3.5" stroke-width="1.6"/>
    </g>
    ${spray(126,78,700)}
    <g transform="translate(126 53)">
      <g class="af-drop">
        <path fill="#228ebe" d="M0-32C-4-20-20-8-20 4A20 20 0 0 0 20 4C20-8 4-20 0-32Z"/>
        <path fill="#56cbe8" d="M0-29Q-3-22-10-13C-33 16 3 32 14 6Q18-5 0-29"/>
        <path d="M-7-10Q-13-2-13 3" stroke="#d1fbff" stroke-linecap="round" stroke-width="3" fill="none"/>
        <circle cx="-11" cy="9" r="1.6" fill="white"/>
      </g>
    </g>`;

  function stop() {
    if (!active) return;
    const {host, scene, observer}=active;
    observer?.disconnect();
    scene.remove();
    host.classList.remove('af-note','af-hit','af-miss','af-sea','af-meadow','af-playing');
    active=null;
  }
  function play(subject, correct, host) {
    if (!host?.isConnected || !['probability','am'].includes(subject)) return;
    if (active?.host===host && active.correct===correct && active.subject===subject) return;
    stop();
    const ocean=subject==='am';
    const scene=document.createElement('div');
    scene.setAttribute('aria-hidden','true');
    scene.className='af-scene';
    const art=ocean ? (correct?sea:seaMiss) : (correct?meadow:meadowMiss);
    scene.innerHTML='<svg viewBox="0 0 216 104" focusable="false">'+art()+'</svg>';
    host.classList.add('af-note',ocean?'af-sea':'af-meadow',correct?'af-hit':'af-miss');
    host.appendChild(scene);
    const state=active={host,scene,correct,subject};
    // No animation for reduced motion. The static vignette stays, so neither
    // playback nor the end of the effect shifts the text or the explanation.
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    function begin() {
      state.observer?.disconnect();
      if (active!==state) return;
      if (!host.isConnected) return stop();
      host.classList.add('af-playing');
    }
    if (!window.IntersectionObserver) return begin();
    state.observer=new IntersectionObserver(records=>{
      if (records.some(entry=>entry.isIntersecting && entry.intersectionRatio>=.35)) begin();
    },{threshold:.35,rootMargin:'0px 0px -10% 0px'});
    state.observer.observe(host);
  }
  window.StudyFeedback=Object.freeze({play,stop});
  window.addEventListener('pagehide',stop);
})();
