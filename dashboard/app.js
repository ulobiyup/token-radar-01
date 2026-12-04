'use strict';
/* Launch Radar dashboard: renders window.RADAR (written by main.ts beside this page).
   Three views behind hash routes, so a screenshot can name its view:
     #/board?category=Lending&chain=Ethereum&tier=early&q=morpho&sort=tvl
     #/p/<slug>            one protocol's detail: facts, model working, farm plan
     #/method              the model, its constants, the comparables table, a live sandbox
     #/live                the tokenised protocols the model prices from
   No fetch, no framework: the page renders from data.js alone. */

const R = window.RADAR;
const app = document.getElementById('app');
const bySlug = new Map(R.rows.map((r) => [r.slug, r]));

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const money = (n) => (n === null || n === undefined ? '—' : '$' + Math.round(n).toLocaleString('en-US'));
const num = (n, d = 2) => (n === null || n === undefined ? '—' : Number(n).toFixed(d));
const pct = (n) => (n === null || n === undefined ? '—' : `<span class="${n >= 0 ? 'pos' : 'neg'}">${n >= 0 ? '+' : ''}${num(n, 1)}%</span>`);
const age = (d) => (d === null || d === undefined ? 'unknown' : d >= 730 ? `${(d / 365).toFixed(1)}y` : `${d}d`);
const chains = (list, max = 3) => list.slice(0, max).map((c) => `<span class="chip">${esc(c)}</span>`).join('') + (list.length > max ? `<span class="sub">+${list.length - max}</span>` : '');

function route() {
  const hash = location.hash || '#/board';
  const [path, query] = hash.slice(2).split('?');
  const params = new URLSearchParams(query || '');
  const parts = path.split('/');
  document.querySelectorAll('[data-nav]').forEach((a) => a.classList.toggle('on', a.dataset.nav === parts[0]));
  if (parts[0] === 'p' && bySlug.has(parts[1])) return detail(bySlug.get(parts[1]));
  if (parts[0] === 'method') return method();
  if (parts[0] === 'live') return live();
  return board(params);
}

function statsBar() {
  const s = [
    [R.board_size.toLocaleString('en-US'), 'pre-token protocols ranked'],
    [`${R.watchlist_size}/${R.watchlist_size}`, 'watchlist protocols covered'],
    [R.early_size.toLocaleString('en-US'), 'early finds beyond the watchlist'],
    [money(R.total_implied_usd), 'aggregate implied value'],
    [num(R.global_multiple, 3) + '×', 'global median mcap / TVL'],
    [R.live_size.toLocaleString('en-US'), 'tokenised comparables priced in'],
  ];
  return `<section class="stats">${s.map(([v, k]) => `<div class="stat"><div class="v">${v}</div><div class="k">${k}</div></div>`).join('')}</section>`;
}

/* ---------------------------------------------------------------- the board */

function board(params) {
  const q = (params.get('q') || '').toLowerCase();
  const cat = params.get('category') || '';
  const chain = params.get('chain') || '';
  const tier = params.get('tier') || '';
  const sort = params.get('sort') || 'implied';
  const categories = [...new Set(R.rows.map((r) => r.category).filter(Boolean))].sort();
  const chainNames = [...new Set(R.rows.flatMap((r) => r.chains))].sort();
  const opt = (v, cur, label) => `<option value="${esc(v)}"${v === cur ? ' selected' : ''}>${esc(label ?? v)}</option>`;
  let rows = R.rows.filter(
    (r) =>
      (q === '' || r.name.toLowerCase().includes(q) || r.slug.includes(q)) &&
      (cat === '' || r.category === cat) &&
      (chain === '' || r.chains.includes(chain)) &&
      (tier === '' || r.tier === tier),
  );
  const key = { implied: (r) => r.implied_value_usd, tvl: (r) => r.tvl_usd, growth: (r) => r.change_7d ?? -1e9, age: (r) => r.age_days ?? -1, ready: (r) => r.readiness }[sort];
  rows = [...rows].sort((a, b) => key(b) - key(a) || (a.slug < b.slug ? -1 : 1));
  const shown = rows.slice(0, 120);
  app.innerHTML = `
    ${statsBar()}
    <section class="panel">
      <h2>The board — every pre-token protocol, ranked by implied value</h2>
      <p>The house watchlist (TVL ≥ ${money(R.floor_usd)}) is the floor of this board, not its ceiling: the radar ranks
      <strong>every other pre-token protocol the snapshot carries</strong> too — ${R.early_size} early finds beyond the
      watchlist, where a launch is worth the most to an early farmer. Wrapped, staked and bridged products of tokens
      that already trade are left out: they are not launches waiting to happen. Click any row for its detail view and farm plan.</p>
      <form class="controls" id="filters">
        <input type="search" name="q" placeholder="Search name or slug…" value="${esc(params.get('q') || '')}">
        <label>Category <select name="category">${opt('', cat, 'All')}${categories.map((c) => opt(c, cat)).join('')}</select></label>
        <label>Chain <select name="chain">${opt('', chain, 'All')}${chainNames.map((c) => opt(c, chain)).join('')}</select></label>
        <label>Tier <select name="tier">${opt('', tier, 'All')}${opt('watchlist', tier, 'Watchlist')}${opt('early', tier, 'Early')}</select></label>
        <label>Sort <select name="sort">${opt('implied', sort, 'Implied value')}${opt('tvl', sort, 'TVL')}${opt('growth', sort, '7d growth')}${opt('age', sort, 'Age')}${opt('ready', sort, 'Readiness')}</select></label>
      </form>
      <p class="note">${rows.length} of ${R.board_size} protocols match. Showing the first ${shown.length}.</p>
      <table>
        <thead><tr>
          <th class="l">#</th><th class="l">Protocol</th><th class="l">Category</th><th class="l hide-s">Chains</th>
          <th>TVL</th><th>7d</th><th class="hide-s">Age</th><th class="hide-s">Multiple</th><th>Implied value</th><th>Readiness</th>
        </tr></thead>
        <tbody>${shown.map((r) => rowHtml(r)).join('') || '<tr><td colspan="10" class="empty">No protocol matches those filters.</td></tr>'}</tbody>
      </table>
    </section>`;
  app.setAttribute('aria-busy', 'false');
  const form = document.getElementById('filters');
  form.addEventListener('change', () => submitFilters(form));
  form.addEventListener('submit', (e) => { e.preventDefault(); submitFilters(form); });
  const search = form.querySelector('input[type="search"]');
  let timer;
  search.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(() => submitFilters(form), 350); });
  app.querySelectorAll('tbody tr[data-slug]').forEach((tr) => {
    tr.addEventListener('click', () => { location.hash = `#/p/${tr.dataset.slug}`; });
    tr.addEventListener('keydown', (e) => { if (e.key === 'Enter') location.hash = `#/p/${tr.dataset.slug}`; });
  });
}

function rowHtml(r) {
  return `<tr data-slug="${esc(r.slug)}" tabindex="0">
    <td class="l">${r.rank}</td>
    <td class="l"><span class="name">${esc(r.name)}</span> <span class="chip ${r.tier}">${r.tier}</span><br><span class="sub">${esc(r.slug)}</span></td>
    <td class="l">${esc(r.category ?? '—')}</td>
    <td class="l hide-s">${chains(r.chains, 2)}</td>
    <td>${money(r.tvl_usd)}</td><td>${pct(r.change_7d)}</td><td class="hide-s">${age(r.age_days)}</td>
    <td class="hide-s">${num(r.multiple, 3)}×</td><td><strong>${money(r.implied_value_usd)}</strong></td>
    <td><div class="bar"><i style="width:${r.readiness}%"></i></div><span class="sub">${r.readiness}/100</span></td>
  </tr>`;
}

function submitFilters(form) {
  const p = new URLSearchParams(new FormData(form));
  for (const [k, v] of [...p]) if (v === '' || (k === 'sort' && v === 'implied')) p.delete(k);
  location.hash = `#/board${p.toString() ? '?' + p.toString() : ''}`;
}

/* ---------------------------------------------------------------- detail */

function detail(r) {
  const catStat = R.categories.find((c) => c.category === (r.category ?? '(none named)'));
  const peers = R.live.filter((l) => l.category === r.category && l.multiple !== null).slice(0, 5);
  const base = r.tvl_usd * r.multiple;
  app.innerHTML = `
    <a class="back" href="#/board">← Back to the board</a>
    <section class="panel">
      <div class="detail-head">
        <h2>#${r.rank} · ${esc(r.name)}</h2>
        <span class="chip ${r.tier}">${r.tier === 'watchlist' ? 'On the house watchlist' : 'Early find (beyond the watchlist)'}</span>
        <span class="chip">${esc(r.category ?? 'No category named')}</span>
        ${chains(r.chains, 6)}
      </div>
      <p class="sub">${esc(r.slug)} · tracked by DefiLlama since ${esc(r.listed_at ?? 'an unreported date')} · snapshot of ${esc(R.as_of)}</p>
      <div class="kv">
        <div class="stat"><div class="v">${money(r.implied_value_usd)}</div><div class="k">implied token value</div></div>
        <div class="stat"><div class="v">${money(r.tvl_usd)}</div><div class="k">TVL in the snapshot</div></div>
        <div class="stat"><div class="v">${pct(r.change_7d)}</div><div class="k">TVL change, 7 days</div></div>
        <div class="stat"><div class="v">${age(r.age_days)}</div><div class="k">age on the snapshot date</div></div>
        <div class="stat"><div class="v">${r.readiness}/100</div><div class="k">readiness (reading aid only)</div></div>
      </div>
      <h3>How the model prices ${esc(r.name)}</h3>
      <table>
        <tbody>
          <tr><td class="l">TVL</td><td>${money(r.tvl_usd)}</td></tr>
          <tr><td class="l">× category multiple — median mcap/TVL of ${r.peer_count} tokenised ${esc(r.category ?? '')} peer${r.peer_count === 1 ? '' : 's'}${catStat && catStat.peer_count < R.model.min_peers ? ` (thin set: blended with the global median ${num(R.global_multiple, 3)}×)` : ''}</td><td>${num(r.multiple, 4)}×</td></tr>
          <tr><td class="l">= base value</td><td>${money(base)}</td></tr>
          <tr><td class="l">× growth multiplier — 7d TVL change ${num(r.growth_pct, 1)}%, clamped to [${R.model.growth_floor}, ${R.model.growth_cap}], weight ${R.model.growth_weight}</td><td>${num(r.growth_multiplier, 4)}×</td></tr>
          <tr><td class="l">× maturity multiplier — age ${r.age_days ?? 'unknown'} days against a ${R.model.maturity_days}-day runway</td><td>${num(r.maturity_multiplier, 4)}×</td></tr>
          <tr><td class="l"><strong>= implied value</strong></td><td><strong>${money(r.implied_value_usd)}</strong></td></tr>
        </tbody>
      </table>
      ${peers.length ? `<h3>Tokenised peers in ${esc(r.category)}</h3>
      <table><thead><tr><th class="l">Peer</th><th>TVL</th><th>Market cap</th><th>Multiple</th></tr></thead>
      <tbody>${peers.map((l) => `<tr><td class="l"><span class="name">${esc(l.name)}</span></td><td>${money(l.tvl_usd)}</td><td>${money(l.mcap_usd)}</td><td>${num(l.multiple, 3)}×</td></tr>`).join('')}</tbody></table>` : ''}
    </section>
    <section class="panel">
      <h2>Farm plan</h2>
      <p>Six steps, sized from this protocol's own record — its category, main chain, TVL and age. A plan is a checklist for a possible launch, never a promise of one.</p>
      <ol class="steps">${r.farm_steps.map((s) => stepHtml(s)).join('')}</ol>
    </section>`;
  app.setAttribute('aria-busy', 'false');
  window.scrollTo(0, 0);
}

function stepHtml(s) {
  const at = s.indexOf(' Cost: ');
  if (at < 0) return `<li>${esc(s)}</li>`;
  const head = s.slice(0, at);
  const meta = s.slice(at + 1).replace(/\.$/, '');
  return `<li>${esc(head)}<div class="meta">${esc(meta)}</div></li>`;
}

/* ---------------------------------------------------------------- method + sandbox */

let sandbox = { growth_weight: R.model.growth_weight, multiple_scale: 1, maturity_floor: R.model.maturity_floor };

function method() {
  const m = R.model;
  app.innerHTML = `
    <section class="panel">
      <h2>The method — comparables, not guesses</h2>
      <p>A pre-token protocol is worth what the market already pays for the tokenised protocols most like it.
      For each category, the model takes every protocol in the snapshot that already has a token, computes its
      <strong>market cap ÷ TVL</strong>, and prices the category at the <strong>median</strong> of those multiples —
      a median, so one runaway token cannot bend a whole category. Each peer's multiple is winsorised to
      [${m.peer_multiple_min}×, ${m.peer_multiple_max}×] before any median: one small protocol trading at 400× its TVL
      is a fact about that protocol, not a price for a category. A category with fewer than ${m.min_peers} peers is
      blended with the global median (${num(R.global_multiple, 3)}×) in proportion to the peers it lacks — one peer
      means a third category, two thirds global — and a category with none takes the global median.
      The applied multiple is clamped to [${m.multiple_floor}×, ${m.multiple_cap}×].</p>
      <p class="formula">implied = TVL × category multiple × (1 + clamp(7d change, ${m.growth_floor}, ${m.growth_cap})% × ${m.growth_weight}) × (${m.maturity_floor} + min(age, ${m.maturity_days}d)/${m.maturity_days} × ${m.maturity_range})</p>
      <p><strong>Coverage:</strong> the board ranks every pre-token protocol in the snapshot that is not a wrapped, staked or
      bridged product of a token that trades, not an exchange product and not a versioned pool — ${R.board_size} rows,
      the whole ${R.watchlist_size}-protocol watchlist among them.
      <strong>Growth</strong> rewards protocols whose TVL is actually rising this week. <strong>Maturity</strong> pays more for a
      protocol that has survived: a launch by a three-year-old protocol is a different bet from a three-week-old one.
      The <strong>readiness</strong> score on the board blends age, growth, chain breadth, peer coverage and size into 0–100
      as a reading aid; it never moves a rank.</p>
      <p class="note">Model ${esc(R.model_version)} · data: ${esc(R.source)} · everything on this page is computed from that one sealed snapshot, deterministically.</p>
    </section>
    <section class="panel">
      <h2>Sandbox — bend the constants, watch the board move</h2>
      <p>The same formula, recomputed in your browser. The submitted board always uses the stated constants; this is for asking “what if the market paid more for growth?”</p>
      <div class="sandbox">
        <label>Growth weight <span class="val" id="sv-g"></span><input type="range" id="sb-g" min="0" max="1" step="0.05" value="${sandbox.growth_weight}"></label>
        <label>Multiple scale <span class="val" id="sv-m"></span><input type="range" id="sb-m" min="0.25" max="3" step="0.05" value="${sandbox.multiple_scale}"></label>
        <label>Maturity floor <span class="val" id="sv-f"></span><input type="range" id="sb-f" min="0.3" max="0.9" step="0.05" value="${sandbox.maturity_floor}"></label>
      </div>
      <div id="sandbox-out"></div>
    </section>
    <section class="panel">
      <h2>Comparables by category</h2>
      <table>
        <thead><tr><th class="l">Category</th><th>Tokenised peers</th><th>Median multiple</th><th>Applied multiple</th><th>Pre-token ranked</th></tr></thead>
        <tbody>${R.categories.map((c) => `<tr><td class="l"><span class="name">${esc(c.category)}</span></td><td>${c.peer_count}</td><td>${c.median_multiple === null ? '—' : num(c.median_multiple, 3) + '×'}</td><td>${num(c.applied_multiple, 3)}×</td><td>${c.pre_token_count}</td></tr>`).join('')}</tbody>
      </table>
    </section>`;
  app.setAttribute('aria-busy', 'false');
  const draw = () => {
    document.getElementById('sv-g').textContent = num(sandbox.growth_weight, 2);
    document.getElementById('sv-m').textContent = num(sandbox.multiple_scale, 2) + '×';
    document.getElementById('sv-f').textContent = num(sandbox.maturity_floor, 2);
    const rows = R.rows
      .map((r) => ({ r, v: sandboxValue(r) }))
      .sort((a, b) => b.v - a.v || (a.r.slug < b.r.slug ? -1 : 1))
      .slice(0, 15);
    document.getElementById('sandbox-out').innerHTML = `
      <table><thead><tr><th class="l">#</th><th class="l">Protocol</th><th>Submitted implied</th><th>Sandbox implied</th></tr></thead>
      <tbody>${rows.map((x, i) => `<tr data-slug="${esc(x.r.slug)}"><td class="l">${i + 1}</td><td class="l"><span class="name">${esc(x.r.name)}</span></td><td>${money(x.r.implied_value_usd)}</td><td><strong>${money(x.v)}</strong></td></tr>`).join('')}</tbody></table>`;
    document.querySelectorAll('#sandbox-out tr[data-slug]').forEach((tr) => tr.addEventListener('click', () => { location.hash = `#/p/${tr.dataset.slug}`; }));
  };
  const bind = (id, key) => document.getElementById(id).addEventListener('input', (e) => { sandbox[key] = Number(e.target.value); draw(); });
  bind('sb-g', 'growth_weight'); bind('sb-m', 'multiple_scale'); bind('sb-f', 'maturity_floor');
  draw();
}

function sandboxValue(r) {
  const m = R.model;
  const growthPct = Math.min(m.growth_cap, Math.max(m.growth_floor, r.change_7d ?? 0));
  const growth = 1 + (growthPct / 100) * sandbox.growth_weight;
  const ageFor = r.age_days ?? m.unknown_age_days;
  const maturity = sandbox.maturity_floor + (Math.min(Math.max(ageFor, 0), m.maturity_days) / m.maturity_days) * (1 - sandbox.maturity_floor);
  return Math.max(1, Math.round(r.tvl_usd * r.multiple * sandbox.multiple_scale * growth * maturity));
}

/* ---------------------------------------------------------------- live tokens */

function live() {
  app.innerHTML = `
    <section class="panel">
      <h2>Live tokens — the comparables</h2>
      <p>These protocols already trade, so the board never ranks them; it prices <em>from</em> them. Each one's
      market cap ÷ TVL is a vote on what a dollar of TVL is worth in its category, and the category median of
      these votes is the multiple the model applies. Exchanges are set aside: their tokens price a business
      the radar's subjects do not have.</p>
      <table>
        <thead><tr><th class="l">Protocol</th><th class="l">Category</th><th>TVL</th><th>Market cap</th><th>Multiple</th><th>7d</th></tr></thead>
        <tbody>${R.live.map((l) => `<tr><td class="l"><span class="name">${esc(l.name)}</span><br><span class="sub">${esc(l.slug)}</span></td><td class="l">${esc(l.category ?? '—')}</td><td>${money(l.tvl_usd)}</td><td>${money(l.mcap_usd)}</td><td>${l.multiple === null ? '—' : num(l.multiple, 3) + '×'}</td><td>${pct(l.change_7d)}</td></tr>`).join('')}</tbody>
      </table>
    </section>`;
  app.setAttribute('aria-busy', 'false');
}

document.getElementById('foot-data').textContent = `Data: ${R.source}. Snapshot date ${R.as_of}; the watchlist floor is ${money(R.floor_usd)} of TVL.`;
window.addEventListener('hashchange', route);
route();
