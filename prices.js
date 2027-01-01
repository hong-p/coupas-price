(() => {
  if (document.documentElement.dataset.view !== 'prices') return;

  const { SB, KEY } = window.COUPAS_CONFIG;
  const CATS = ['전체','육아','장난감','유기농식재료','생필품','식품','기타'];
  const state = { items: [], imgs: new Map(), cat: '전체', q: '', sort: 'disc', open: new Set(),
    lowOnly: false,  // 역대 최저만
    item: null,      // 주소의 ?item= 또는 ?product= (문자열 product_id). 사용자가 필터를 바꾸면 null
    gone: false,     // ?item= 상품이 목록에 없어 역대 최저 목록으로 대신한 상태
    loaded: false };
  const $ = s => document.querySelector(s);
  const won = n => n == null ? '–' : n.toLocaleString('ko-KR') + '원';
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const fmtT = d => `${d.getMonth()+1}/${d.getDate()} ${String(d.getHours()).padStart(2,'0')}:${String(d.getMinutes()).padStart(2,'0')}`;
  // 조건부 가격(price_points.offer_*). price/그래프/최고·최저·평균에는 절대 섞지 않는다.
  const OFFER = {
    normal_coupon: { label: '쿠폰 적용가', cond: '일반 쿠폰 적용 시', before: '쿠폰 적용 전 기록가' },
    wow_coupon:    { label: '와우쿠폰가', cond: '와우 회원 쿠폰 적용 시', before: '기록가' },
    wow_instant:   { label: '와우 회원가', cond: '와우 회원 할인 적용 시', before: '기록가' },
    instant:       { label: '즉시할인가', cond: '즉시 할인 적용 시', before: '기록가' },
  };
  // 주소 쿼리: item, product, cat, filter=lowest, sort=discount|recent|name. 기본값은 주소에 넣지 않는다.
  const SORTS = { discount: 'disc', recent: 'recent', name: 'name' };
  const OWN_PARAMS = ['item', 'product', 'cat', 'filter', 'sort', 'view'];
  const isRootPrices = () => location.pathname === '/' || location.pathname === '/index.html';
  const isLinked = it => !state.gone && state.item === String(it.product_id);
  const allCats = () => [...CATS, ...new Set(state.items.map(i => i.category).filter(c => c && !CATS.includes(c)))];

  function readUrl() {
    const p = new URLSearchParams(location.search), sort = p.get('sort');
    state.item = (p.get('item') || p.get('product') || '').trim() || null;
    state.cat = p.get('cat') || '전체';  // 아는 카테고리인지는 데이터를 읽은 뒤 확인
    state.lowOnly = p.get('filter') === 'lowest';
    state.sort = Object.hasOwn(SORTS, sort) ? SORTS[sort] : 'disc';
    $('#sort').value = state.sort;
  }

  function filterParams(p = new URLSearchParams()) {
    if (state.cat !== '전체') p.set('cat', state.cat);
    if (state.lowOnly) p.set('filter', 'lowest');
    if (state.sort !== 'disc') p.set('sort', Object.keys(SORTS).find(k => SORTS[k] === state.sort));
    if (isRootPrices() && !p.has('cat') && !p.has('filter') && !p.has('sort') && !p.has('item') && !p.has('product')) {
      p.set('view', 'prices');
    }
    return p;
  }

  // 공유용 주소: utm_* 같은 다른 파라미터는 넣지 않는다.
  const shareUrl = p => location.origin + location.pathname + (`${p}` && `?${p}`);

  // 사용자가 카테고리·필터·정렬을 바꿀 때 거치는 곳. 링크로 온 상품 고정과 종료 안내를 풀고 주소를 맞춘다.
  function change(patch) {
    Object.assign(state, patch, { item: null, gone: false });
    const p = new URLSearchParams(location.search);
    OWN_PARAMS.forEach(k => p.delete(k));
    const qs = filterParams(p).toString();
    history.replaceState(history.state, '', location.pathname + (qs ? '?' + qs : '') + location.hash);
    renderChips(); render();
  }

  const dayKey = d => d.toLocaleDateString('ko-KR', {timeZone:'Asia/Seoul'});

  async function getAll(table, select, order, filter = '') {
    const out = []; const page = 1000;
    for (let from = 0; ; from += page) {
      const r = await fetch(`${SB}${table}?select=${select}&order=${order}${filter ? '&' + filter : ''}`, {
        headers: { apikey: KEY, Range: `${from}-${from + page - 1}`, 'Range-Unit': 'items' } });
      if (!r.ok) throw new Error(`${table} ${r.status}`);
      const rows = await r.json(); out.push(...rows);
      if (rows.length < page) break;
    }
    return out;
  }

  // price_points: 상품별 첫 기록, 가격이 바뀐 시점, 마지막 유효 기록(is_latest)만 담긴 뷰
  function build(products, points, posts) {
    const byP = new Map();
    for (const r of points) { (byP.get(r.product_id) || byP.set(r.product_id, []).get(r.product_id)).push(r); }
    const postsBy = new Map();
    for (const p of posts) (postsBy.get(p.product_id) || postsBy.set(p.product_id, []).get(p.product_id)).push(p);
    let lastCheck = 0;
    const items = products.filter(p => p.product_id !== 1 && p.tracking === true).map(p => {
      const pts = (byP.get(p.product_id) || []).filter(r => r.price != null).map(r => ({...r, t: new Date(r.checked_at)})).sort((a,b) => a.t - b.t);
      const latest = pts.find(r => r.is_latest) || pts[pts.length-1];
      if (latest && +latest.t > lastCheck) lastCheck = +latest.t;
      const steps = [];
      for (const r of pts) if (!steps.length || steps[steps.length-1].price !== r.price) steps.push({t: r.t, price: r.price});
      const prices_ = steps.map(r => r.price);
      const cur = latest ? latest.price : null;
      const max = prices_.length ? Math.max(...prices_) : null;
      const min = prices_.length ? Math.min(...prices_) : null;
      const end = latest?.t;
      // 시간 가중 평균: 각 가격이 유지된 시간 × 가격 / 전체 시간 (마지막 구간은 is_latest 시각까지)
      let avg = null;
      if (steps.length) {
        let sum = 0, dur = 0;
        steps.forEach((s, i) => { const d = (i + 1 < steps.length ? +steps[i+1].t : +end) - +s.t; if (d > 0) { sum += s.price * d; dur += d; } });
        avg = Math.round(dur > 0 ? sum / dur : cur);
      }
      const last = steps.length > 1 ? steps[steps.length-1] : null;
      const prev = steps.length > 1 ? steps[steps.length-2] : null;
      return {
        ...p, pts, steps, cur, max, min, avg,
        first: pts[0]?.t, end,
        disc: max ? (max - cur) / max : 0,
        lastChange: last ? { t: last.t, dir: last.price > prev.price ? 1 : -1, diff: last.price - prev.price } : null,
        atLow: cur != null && max > min && cur === min,
        soldOut: !!latest?.sold_out,
        // 최신 기록(is_latest)에 붙은 offer만. 기준가가 다르거나(새 관측) 기록가보다 낮지 않으면 표시하지 않는다.
        offer: latest && latest.is_latest && latest.offer_price != null && latest.offer_price < latest.price && OFFER[latest.offer_kind]
          && (latest.offer_base_price == null || latest.offer_base_price === latest.price)
          ? { price: latest.offer_price, kind: latest.offer_kind, title: latest.offer_title, t: latest.t } : null,
        pending: !pts.length,
        posts: (postsBy.get(p.product_id) || []).sort((a,b) => new Date(b.posted_at) - new Date(a.posted_at)),
      };
    });
    return { items, lastCheck };
  }

  function stepPath(pts, x, y, endT) {
    let d = '';
    pts.forEach((p, i) => { d += i ? `H${x(p.t).toFixed(1)}V${y(p.price).toFixed(1)}` : `M${x(p.t).toFixed(1)},${y(p.price).toFixed(1)}`; });
    if (pts.length) d += `H${x(endT).toFixed(1)}`;
    return d;
  }

  function spark(it) {
    const W = 76, H = 28, P = 3;
    if (!it.steps.length) return `<svg class="spark" viewBox="0 0 ${W} ${H}"></svg>`;
    const t0 = +it.first, t1 = Math.max(+it.end, t0 + 1), lo = it.min, hi = it.max === it.min ? it.min + 1 : it.max;
    const x = t => P + (t - t0) / (t1 - t0) * (W - 2*P);
    const y = v => it.max === it.min ? H/2 : H - P - (v - lo) / (hi - lo) * (H - 2*P);
    const col = it.lastChange ? (it.lastChange.dir < 0 ? 'var(--down)' : 'var(--up)') : 'var(--faint)';
    return `<svg class="spark" viewBox="0 0 ${W} ${H}" aria-hidden="true"><path d="${stepPath(it.steps, x, y, it.end)}" fill="none" stroke="${col}" stroke-width="1.6" stroke-linejoin="round"/></svg>`;
  }

  function niceTicks(lo, hi, n) {
    const span = hi - lo || Math.max(1, hi * 0.1);
    const raw = span / n, mag = Math.pow(10, Math.floor(Math.log10(raw)));
    const step = [1,2,2.5,5,10].map(m => m*mag).find(s => s >= raw);
    const out = []; for (let v = Math.floor(lo/step)*step; v <= hi + step*0.001; v += step) if (v >= lo - step*0.001) out.push(v);
    return out;
  }

  function bigChart(it) {
    const W = Math.min(600, Math.max(320, (document.querySelector('#list').clientWidth || 360) - 26)), H = 220, L = 50, R = 10, T = 12, B = 34;
    if (!it.steps.length) return '<p class="state">유효한 가격 기록이 없습니다.</p>';
    const t0 = +it.first, t1 = Math.max(+it.end, t0 + 3600e3);
    const pad = Math.max((it.max - it.min) * 0.15, it.max * 0.02);
    const lo = it.min - pad, hi = it.max + pad;
    const x = t => L + (t - t0) / (t1 - t0) * (W - L - R);
    const y = v => T + (1 - (v - lo) / (hi - lo)) * (H - T - B);
    const yt = niceTicks(lo, hi, 4).filter(v => v >= lo && v <= hi);
    let g = '';
    for (const v of yt) g += `<line x1="${L}" x2="${W-R}" y1="${y(v)}" y2="${y(v)}" stroke="var(--line)"/><text x="${L-6}" y="${y(v)+3}" text-anchor="end">${v.toLocaleString('ko-KR')}</text>`;
    const days = (t1 - t0) / 864e5, nx = W < 420 ? 3 : 4;
    for (let i = 0; i <= nx; i++) {
      const t = t0 + (t1 - t0) * i / nx, d = new Date(t);
      const hm = `${String(d.getHours()).padStart(2,'0')}:${String(d.getMinutes()).padStart(2,'0')}`;
      const anchor = i===0?'start':i===nx?'end':'middle';
      g += days > 1
        ? `<text x="${x(t)}" y="${H-B+14}" text-anchor="${anchor}">${d.getMonth()+1}/${d.getDate()}<tspan x="${x(t)}" dy="12">${hm}</tspan></text>`
        : `<text x="${x(t)}" y="${H-B+16}" text-anchor="${anchor}">${hm}</text>`;
    }
    const path = stepPath(it.steps, x, y, it.end);
    const area = `${path}V${H-B}H${x(it.first)}Z`;
    const pMax = it.steps.find(s => s.price === it.max), pMin = it.steps.find(s => s.price === it.min);
    let dots = '';
    if (it.max !== it.min) {
      dots += `<circle cx="${x(pMax.t)}" cy="${y(it.max)}" r="4.5" fill="var(--up)" stroke="var(--surface)" stroke-width="2"/>`;
      dots += `<circle cx="${x(pMin.t)}" cy="${y(it.min)}" r="4.5" fill="var(--down)" stroke="var(--surface)" stroke-width="2"/>`;
    }
    dots += `<circle cx="${x(it.end)}" cy="${y(it.cur)}" r="3" fill="var(--chart)"/>`;
    return `<svg class="big" viewBox="0 0 ${W} ${H}" role="img" aria-label="가격 추이 그래프">${g}<path d="${area}" fill="var(--chart-fill)"/><path d="${path}" fill="none" stroke="var(--chart)" stroke-width="2" stroke-linejoin="round"/>${dots}</svg>`;
  }

  function thumb(it, lg) {
    const link = it.partners_link || it.coupang_url, src = state.imgs.get(it.product_id) || it.image_url;
    const img = (src ? `<img src="${esc(src)}" alt="" loading="lazy" decoding="async" width="${lg?96:56}" height="${lg?96:56}">` : '') + (link ? '<span class="adb">광고</span>' : '');
    return link
      ? `<a class="thumb${lg?' lg':''}" href="${esc(link)}" target="_blank" rel="noopener sponsored" aria-label="광고: ${esc(it.name)} 쿠팡에서 보기">${img}</a>`
      : `<span class="thumb${lg?' lg':''}">${img}</span>`;
  }

  function detail(it) {
    const hist = it.steps.slice().reverse().map((s, i, arr) => {
      const prev = arr[i+1]; let c = '<span class="chg none">시작</span>';
      if (prev) { const d = s.price - prev.price; c = `<span class="chg ${d<0?'down':'up'}">${d<0?'↓':'↑'} ${Math.abs(d).toLocaleString('ko-KR')}</span>`; }
      return `<li><span class="t">${fmtT(s.t)}</span><span>${won(s.price)} ${c}</span></li>`;
    }).join('');
    const link = it.partners_link || it.coupang_url;
    const posts = it.posts.length ? `<h3>최저가 알림 게시</h3><ul class="hist posts">${it.posts.map(p => `<li><span class="t">${fmtT(new Date(p.posted_at))}</span><span>${won(p.price)}${p.threads_url ? ` · <a href="${esc(p.threads_url)}" target="_blank" rel="noopener">스레드</a>` : ''}</span></li>`).join('')}</ul>` : '';
    return `<div class="detail">
      <div class="dtop">${thumb(it, true)}<div class="dn">${esc(it.name)}${link ? '<span>사진을 누르면 쿠팡으로 이동</span>' : ''}</div></div>
      ${it.offer ? `<div class="nowbox"><span class="k">현재 구매가 · ${OFFER[it.offer.kind].label}</span><b class="v">${won(it.offer.price)}</b><span class="c">${OFFER[it.offer.kind].cond}${it.offer.title ? ` · 쿠팡 표시 '${esc(it.offer.title)}'` : ''} · ${fmtT(it.offer.t)} 확인</span><span class="r">${OFFER[it.offer.kind].before} ${won(it.cur)} (${won(it.cur - it.offer.price)} 차이) · 실제 적용 여부와 조건은 쿠팡에서 확인</span></div><p class="sect">기록 가격 추이</p>` : ''}
      ${bigChart(it)}
      <p class="basis">그래프·${it.offer ? '기록 ' : ''}현재가·최고/최저/평균은 기존에 수집한 기록 가격 기준이며, 조건부 가격은 포함하지 않습니다.</p>
      <div class="grid">
        <div><span>${it.offer ? '기록 현재가' : '현재가'}</span><b>${won(it.cur)}</b></div>
        <div class="mx"><span>${it.offer ? '기록 최고가' : '최고가'}</span><b>${won(it.max)}</b></div>
        <div class="mn"><span>${it.offer ? '기록 최저가' : '최저가'}</span><b>${won(it.min)}</b></div>
        <div><span>${it.offer ? '기록 평균가' : '평균가'}</span><b>${won(it.avg)}</b></div>
      </div>
      <h3>${it.offer ? '기록 가격 ' : ''}변동 이력 (${Math.max(0, it.steps.length-1)}회)</h3>
      <ul class="hist">${hist}</ul>
      ${posts}
      ${link ? `<div class="btnrow"><a class="btn" href="${esc(link)}" target="_blank" rel="noopener sponsored">쿠팡에서 보기</a><span class="adl">광고</span></div>` : ''}
      <button type="button" class="copy-item" data-label="링크 복사" aria-live="polite">링크 복사</button>
    </div>`;
  }

  function pendingRow(it) {
    return `<li class="item pending${isLinked(it) ? ' linked' : ''}" data-id="${it.product_id}">
      <div class="rowh">${thumb(it)}<div class="head">
        <div><div class="name">${esc(it.name)}</div>
          <div class="meta"><span class="badge wait">기록 대기</span><span class="chg none">다음 확인 때부터 기록</span></div></div>
        <div class="price"><b class="none">–</b></div>
      </div></div>
    </li>`;
  }

  function row(it) {
    const lc = it.lastChange;
    if (it.pending) return pendingRow(it);
    const chg = lc ? `<span class="chg ${lc.dir<0?'down':'up'}">${lc.dir<0?'↓':'↑'}${Math.abs(lc.diff).toLocaleString('ko-KR')} · ${fmtT(lc.t)}</span>` : '<span class="chg none">변동 없음</span>';
    const pct = Math.round(it.disc * 100);
    const open = state.open.has(it.product_id);
    return `<li class="item${isLinked(it) ? ' linked' : ''}" data-id="${it.product_id}">
      <div class="rowh">${thumb(it)}<button class="head" aria-expanded="${open}">
        <div><div class="name">${esc(it.name)}</div>
          <div class="meta">${it.atLow ? (it.offer ? '<span class="badge rec">기록가 역대 최저</span>' : '<span class="badge">역대 최저</span>') : ''}${it.soldOut ? '<span class="badge so">품절</span>' : ''}${chg}</div></div>
        ${spark(it)}
        ${it.offer
          ? `<div class="price"><b class="op">${won(it.offer.price)}</b><div><span class="olab">${OFFER[it.offer.kind].label}</span></div><div class="rec">${it.offer.kind === 'normal_coupon' ? '적용 전' : '기록가'} ${won(it.cur)}</div>${pct ? `<div class="rec">기록가 최고가 -${pct}%</div>` : ''}</div>`
          : `<div class="price"><b>${won(it.cur)}</b><div class="disc ${pct ? '' : 'zero'}">${pct ? `최고가 -${pct}%` : '최고가'}</div></div>`}
      </button></div>
      ${open ? detail(it) : ''}
    </li>`;
  }

  function render() {
    $('#gone').hidden = !state.gone;
    $('#sort').value = state.sort;
    if (!state.loaded) return;  // 불러오는 중·실패 화면을 빈 목록으로 덮지 않는다
    const q = state.q.trim().toLowerCase();
    let list = state.items.filter(it => (isLinked(it) || ((state.cat === '전체' || it.category === state.cat) && (!state.lowOnly || it.atLow))) && (!q || it.name.toLowerCase().includes(q)));
    const cmp = {
      disc: (a,b) => b.disc - a.disc || (+(b.lastChange?.t||0)) - (+(a.lastChange?.t||0)) || a.name.localeCompare(b.name, 'ko'),
      recent: (a,b) => (+(b.lastChange?.t||0)) - (+(a.lastChange?.t||0)) || b.disc - a.disc,
      name: (a,b) => a.name.localeCompare(b.name, 'ko'),
    }[state.sort];
    list.sort((a,b) => (isLinked(b) - isLinked(a)) || (a.pending - b.pending) || cmp(a,b));
    const nPend = list.filter(i => i.pending).length;
    $('#count').textContent = `${list.length}개 상품` + (nPend ? ` · 기록 대기 ${nPend}개` : '');
    $('#list').innerHTML = list.length ? list.map(row).join('') : state.lowOnly && !q
      ? `<li class="state">${state.cat === '전체' ? '' : `${esc(state.cat)} 카테고리에 `}지금 역대 최저인 상품이 없어요.<br>다른 카테고리를 고르거나 ‘역대 최저만’을 꺼 보세요.</li>`
      : '<li class="state">조건에 맞는 상품이 없습니다.</li>';
  }

  function renderChips() {
    const low = $('#lowOnly');
    low.setAttribute('aria-pressed', state.lowOnly);
    if (!state.loaded) return;
    low.textContent = `역대 최저만 ${state.items.filter(i => i.atLow && (state.cat === '전체' || i.category === state.cat)).length}`;
    $('#chips').innerHTML = allCats().map(c => {
      const n = c === '전체' ? state.items.length : state.items.filter(i => i.category === c).length;
      return n || c === '전체' || c === state.cat ? `<button class="chip" data-cat="${c}" aria-pressed="${state.cat===c}">${c} ${n}</button>` : '';
    }).join('');
    // 주소로 고른 카테고리가 가로 스크롤 밖에 있으면 보이게 옮긴다
    const box = $('#chips'), on = box.querySelector('[aria-pressed=true]');
    const b = box.getBoundingClientRect(), o = on.getBoundingClientRect();
    if (o.right > b.right) box.scrollLeft += o.right - b.right; else if (o.left < b.left) box.scrollLeft += o.left - b.left;
  }

  // 상품 카드를 필터 바 바로 아래에 맞추고, 화면이 낮으면 그래프 끝이 쿠팡 버튼 위에 오도록 더 내린다
  function scrollToLinked() {
    const li = $('.item.linked'); if (!li) return;
    const pageY = el => el.getBoundingClientRect().top + scrollY, bar = $('.controls').offsetHeight + 8;
    let y = pageY(li) - bar;
    const chart = li.querySelector('.big');
    if (chart) {
      const btn = li.querySelector('.btnrow')?.offsetHeight || 0;
      const chartEnd = chart.getBoundingClientRect().bottom + scrollY - (innerHeight - btn - 4);
      y = Math.max(y, Math.min(chartEnd, pageY(chart) - bar));
    }
    scrollTo(0, y);
  }

  async function copyLink(btn, url) {
    let ok = false;
    try { await navigator.clipboard.writeText(url); ok = true; } catch {
      const t = document.createElement('textarea');
      t.value = url; t.readOnly = true; t.style.cssText = 'position:fixed;top:0;left:0;opacity:0;font-size:16px';
      document.body.append(t); t.select();
      try { ok = document.execCommand('copy'); } catch {}
      t.remove(); btn.focus({ preventScroll: true });
    }
    btn.textContent = ok ? '복사됐어요 ✓' : '복사 실패 · 직접 복사';
    clearTimeout(btn.timer);
    btn.timer = setTimeout(() => { btn.textContent = btn.dataset.label; }, 1800);
    // 자동 복사가 모두 막힌 브라우저에서는 주소를 직접 복사할 수 있게 보여 준다
    const host = btn.closest('.tools') || btn;
    if (host.nextElementSibling?.matches('.copy-url')) host.nextElementSibling.remove();
    if (!ok) {
      const f = document.createElement('input');
      f.className = 'copy-url'; f.readOnly = true; f.value = url; f.setAttribute('aria-label', '복사할 주소');
      host.after(f); f.select();
    }
  }

  function renderSummary(lastCheck) {
    const today = dayKey(new Date());
    const changed = state.items.filter(i => i.lastChange && dayKey(i.lastChange.t) === today).length;
    const low = state.items.filter(i => i.atLow).length;
    const s = $('#summary').children;
    s[0].querySelector('b').textContent = state.items.length;
    s[1].querySelector('b').textContent = changed;
    s[2].querySelector('b').textContent = low;
    s[3].querySelector('b').textContent = lastCheck ? fmtT(new Date(lastCheck)) : '–';
  }

  async function load() {
    $('#list').innerHTML = '<li class="state"><div class="spin"></div>가격 데이터를 불러오는 중…</li>';
    try {
      const [products, points, posts, imgs] = await Promise.all([
        getAll('products', 'product_id,name,category,delivery,review_count,coupang_url,partners_link,image_url,tracking', 'product_id', 'tracking=eq.true'),
        // offer_* 열은 migration 20261211190000 이후에만 있다. 없으면 기존 5열로 다시 읽는다(호환).
        getAll('price_points', 'product_id,checked_at,price,sold_out,is_latest,offer_price,offer_kind,offer_title,offer_base_price', 'product_id,checked_at')
          .catch(() => getAll('price_points', 'product_id,checked_at,price,sold_out,is_latest', 'product_id,checked_at')),
        getAll('lowest_posts', 'product_id,posted_at,price,threads_url', 'posted_at').catch(() => []),
        getAll('product_images', 'product_id,image_url', 'product_id').catch(() => []),
      ]);
      state.imgs = new Map(imgs.filter(r => r.image_url).map(r => [r.product_id, r.image_url]));
      const { items, lastCheck } = build(products, points, posts);
      state.items = items;
      state.loaded = true;
      if (!allCats().includes(state.cat)) state.cat = '전체';
      if (state.item && items.length) {
        const it = items.find(isLinked);
        if (it) state.open.add(it.product_id);
        else { state.gone = true; state.lowOnly = true; }
      }
      renderSummary(lastCheck); renderChips(); render(); scrollToLinked();
    } catch (e) {
      console.error(e);
      $('#list').innerHTML = `<li class="state err">데이터를 불러오지 못했습니다 (${esc(e.message)}).<br><button id="retry">다시 시도</button></li>`;
    }
  }

  $('#q').addEventListener('input', e => { state.q = e.target.value; render(); });
  $('#sort').addEventListener('change', e => change({ sort: e.target.value }));
  $('#chips').addEventListener('click', e => { const b = e.target.closest('.chip'); if (!b) return; change({ cat: b.dataset.cat }); });
  $('#lowOnly').addEventListener('click', () => change({ lowOnly: !state.lowOnly }));
  $('#copyFilter').addEventListener('click', e => copyLink(e.currentTarget, shareUrl(filterParams())));
  $('#summary').addEventListener('click', e => {
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act === 'lowest') change({ lowOnly: true });
    else if (act === 'recent') change({ sort: 'recent' });
    else if (act === 'all') { $('#q').value = ''; change({ cat: '전체', lowOnly: false, sort: 'disc', q: '' }); }
  });
  $('#list').addEventListener('click', e => {
    if (e.target.id === 'retry') return load();
    const copy = e.target.closest('.copy-item');
    if (copy) {
      const it = state.items.find(i => String(i.product_id) === copy.closest('.item').dataset.id);
      const p = new URLSearchParams({ item: it.product_id });
      if (it.category) p.set('cat', it.category);
      return copyLink(copy, shareUrl(p));
    }
    if (e.target.closest('.thumb')) { e.stopPropagation(); return; }
    const h = e.target.closest('.rowh'); if (!h) return;
    const li = h.closest('.item'), id = +li.dataset.id;
    if (li.classList.contains('pending')) return;
    state.open.has(id) ? state.open.delete(id) : state.open.add(id);
    const it = state.items.find(i => i.product_id === id);
    li.outerHTML = row(it);
  });
  document.addEventListener('error', e => { const t = e.target; if (t.tagName === 'IMG' && t.parentElement?.classList.contains('thumb')) t.remove(); }, true);
  readUrl();
  if (state.item) history.scrollRestoration = 'manual';  // 새로고침해도 링크 상품 위치로
  load();
})();
