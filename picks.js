(() => {
  if (document.documentElement.dataset.view !== 'picks') return;

  const { SB, KEY } = window.COUPAS_CONFIG;
  const $ = s => document.querySelector(s);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const params = new URLSearchParams(location.search);
  const rawExp = (params.get('exp') || '').trim();
  const EXPERIMENT_GROUP = /^[a-zA-Z0-9_-]{1,64}$/.test(rawExp) ? rawExp : 'threads_profile';

  const state = {
    picks: [],
    q: (params.get('q') || '').trim(),
    loaded: false,
  };

  function safeUrl(raw) {
    if (typeof raw !== 'string') return null;
    const s = raw.trim();
    if (!/^https?:\/\//i.test(s)) return null;
    try {
      const u = new URL(s);
      return (u.protocol === 'http:' || u.protocol === 'https:') ? u.href : null;
    } catch {
      return null;
    }
  }

  function formatPrice(item) {
    if (item.price_text && String(item.price_text).trim()) return String(item.price_text).trim();
    if (typeof item.price === 'number' && Number.isFinite(item.price) && item.price >= 0) {
      return item.price.toLocaleString('ko-KR') + '원';
    }
    return '';
  }

  function normalizePicks(rows) {
    if (!Array.isArray(rows)) return [];
    const out = [];
    for (const r of rows) {
      if (!r || r.is_active === false) continue;
      const pickNo = Number(r.pick_no);
      const title = typeof r.title === 'string' ? r.title.trim() : '';
      const partnerUrl = safeUrl(r.partner_url || r.url);
      if (!Number.isInteger(pickNo) || pickNo <= 0 || !title || !partnerUrl) continue;
      const keywords = Array.isArray(r.keywords)
        ? r.keywords.filter(Boolean).map(String)
        : typeof r.keywords === 'string' && r.keywords.trim()
          ? r.keywords.split(/[,\s]+/).filter(Boolean)
          : [];
      const note = typeof r.note === 'string' ? r.note.trim() : '';
      const priceLabel = formatPrice(r);
      const imageUrl = safeUrl(r.image_url);
      const searchText = [
        `${pickNo}`,
        `${pickNo}번`,
        `[${pickNo}번]`,
        title,
        note,
        ...keywords,
      ].join(' ').toLowerCase();
      out.push({
        pick_no: pickNo,
        title,
        note,
        priceLabel,
        image_url: imageUrl,
        partner_url: partnerUrl,
        keywords,
        searchText,
      });
    }
    out.sort((a, b) => b.pick_no - a.pick_no);
    return out;
  }

  function filterPicks(picks, rawQuery) {
    const q = rawQuery.trim();
    if (!q) return picks;

    // Exact numbered query like "4번", "[4번]", "#4"
    const explicitNum = q.match(/^[\[#]\s*(\d+)\s*번?\]?$|^(\d+)\s*번$/);
    if (explicitNum) {
      const target = Number(explicitNum[1] || explicitNum[2]);
      return picks.filter(p => p.pick_no === target);
    }

    // Pure digits like "4": exact pick_no match ranked first, followed by partial matches
    if (/^\d+$/.test(q)) {
      const target = Number(q);
      const matched = picks.filter(p => p.pick_no === target || String(p.pick_no).includes(q) || p.searchText.includes(q));
      return matched.sort((a, b) => (b.pick_no === target) - (a.pick_no === target) || b.pick_no - a.pick_no);
    }

    // General keyword search (all whitespace-separated tokens must match)
    const tokens = q.toLowerCase().split(/\s+/).filter(Boolean);
    return picks.filter(p => tokens.every(tok => {
      const tokNum = tok.match(/^[\[#]?(\d+)번?\]?$/);
      if (tokNum && p.pick_no === Number(tokNum[1])) return true;
      return p.searchText.includes(tok);
    }));
  }

  function logPickClick(pick) {
    try {
      const payload = {
        pick_no: pick.pick_no,
        experiment_group: EXPERIMENT_GROUP,
        target_url: pick.partner_url,
        referrer: document.referrer ? document.referrer.slice(0, 2048) : null,
        clicked_at: new Date().toISOString(),
      };
      fetch(`${SB}profile_pick_clicks`, {
        method: 'POST',
        keepalive: true,
        headers: {
          'Content-Type': 'application/json',
          apikey: KEY,
          Prefer: 'return=minimal',
        },
        body: JSON.stringify(payload),
      }).catch(() => {});
    } catch {
      // Never block or delay opening the target link
    }
  }

  function cardHtml(pick) {
    const thumb = pick.image_url
      ? `<img src="${esc(pick.image_url)}" alt="" loading="lazy" decoding="async" width="72" height="72">`
      : `<span class="hub-thumb-ph">[${pick.pick_no}번]</span>`;
    return `<li>
      <a class="hub-card" href="${esc(pick.partner_url)}" target="_blank" rel="noopener noreferrer" data-pick-no="${pick.pick_no}">
        <span class="hub-thumb" data-pick-no="${pick.pick_no}">${thumb}</span>
        <span class="hub-body">
          <span class="hub-card-top">
            <span class="hub-no">[${pick.pick_no}번]</span>
            ${pick.priceLabel ? `<span class="hub-price">${esc(pick.priceLabel)}</span>` : ''}
          </span>
          <span class="hub-card-title">${esc(pick.title)}</span>
          ${pick.note ? `<span class="hub-note">${esc(pick.note)}</span>` : ''}
        </span>
        <span class="hub-arrow" aria-hidden="true">›</span>
      </a>
    </li>`;
  }

  function render() {
    const listEl = $('#hub-list');
    const countEl = $('#hub-count');
    const clearEl = $('#hub-clear');
    clearEl.hidden = !state.q;

    if (!state.loaded) return;

    if (!state.picks.length) {
      countEl.hidden = true;
      listEl.innerHTML = `<li class="hub-empty">
        <p class="hub-empty-title">아직 등록된 추천템이 없어요</p>
        <p class="hub-empty-desc">곧 @baby_n_me_23 스레드 추천템이 번호별로 올라올 예정이에요.<br>그동안 실시간 쿠팡 최저가 가격추적 목록을 확인해 보세요.</p>
        <a class="hub-empty-btn" href="/prices">최저가 가격추적 보러가기</a>
      </li>`;
      return;
    }

    const filtered = filterPicks(state.picks, state.q);
    countEl.hidden = false;
    countEl.textContent = state.q.trim()
      ? `검색 결과 ${filtered.length}개 · 전체 ${state.picks.length}개`
      : `총 ${state.picks.length}개 추천템`;

    if (!filtered.length) {
      listEl.innerHTML = `<li class="hub-empty">
        <p class="hub-empty-title">‘${esc(state.q.trim())}’에 맞는 추천템이 없어요</p>
        <p class="hub-empty-desc">스레드에 적힌 번호(예: 4, 4번)나 상품 키워드로 다시 찾아보세요.</p>
        <button type="button" class="hub-reset-btn" id="hub-reset">검색어 지우기</button>
      </li>`;
      return;
    }

    listEl.innerHTML = filtered.map(cardHtml).join('');
  }

  async function fetchFromSupabase() {
    const url = `${SB}profile_picks?select=pick_no,title,note,price,price_text,image_url,partner_url,keywords&is_active=eq.true&order=pick_no.desc`;
    const r = await fetch(url, { headers: { apikey: KEY } });
    if (!r.ok) throw new Error(`profile_picks ${r.status}`);
    const rows = await r.json();
    return normalizePicks(rows);
  }

  async function fetchFallback() {
    try {
      const r = await fetch('/picks.json', { cache: 'no-cache' });
      if (!r.ok) return [];
      const rows = await r.json();
      return normalizePicks(rows);
    } catch {
      return [];
    }
  }

  async function load() {
    const listEl = $('#hub-list');
    listEl.innerHTML = '<li class="state"><div class="spin"></div>추천템 목록을 불러오는 중…</li>';
    let picks = [];
    let triedFallback = false;
    try {
      picks = await fetchFromSupabase();
    } catch (e) {
      console.warn('profile_picks fallback:', e.message);
      picks = await fetchFallback();
      triedFallback = true;
    }
    if (!picks.length && !triedFallback) {
      picks = await fetchFallback();
    }
    state.picks = picks;
    state.loaded = true;
    render();
  }

  const qInput = $('#hub-q');
  const clearBtn = $('#hub-clear');
  if (state.q) qInput.value = state.q;

  qInput.addEventListener('input', e => {
    state.q = e.target.value;
    render();
  });

  clearBtn.addEventListener('click', () => {
    state.q = '';
    qInput.value = '';
    render();
    qInput.focus();
  });

  function handleCardClick(e) {
    if (e.type === 'auxclick' && e.button !== 1) return;
    if (e.target.id === 'hub-reset') {
      state.q = '';
      qInput.value = '';
      render();
      qInput.focus();
      return;
    }
    const card = e.target.closest('.hub-card');
    if (!card) return;
    const pickNo = Number(card.dataset.pickNo);
    const pick = state.picks.find(p => p.pick_no === pickNo);
    if (pick) logPickClick(pick);
  }

  $('#hub-list').addEventListener('click', handleCardClick);
  $('#hub-list').addEventListener('auxclick', handleCardClick);

  document.addEventListener('error', e => {
    const t = e.target;
    if (t.tagName === 'IMG' && t.parentElement?.classList.contains('hub-thumb')) {
      const box = t.parentElement;
      const no = box.dataset.pickNo;
      box.innerHTML = `<span class="hub-thumb-ph">[${esc(no)}번]</span>`;
    }
  }, true);

  load();
})();
