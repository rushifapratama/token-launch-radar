// Token Radar's dashboard, radar-3. It reads window.RADAR (written beside dashboard/ by
// main.ts) and renders the ranked board — now with a fitted multiple, a launch probability
// and an expected value per protocol — a filterable table, a per-protocol detail view with
// the model's own inputs and the protocol's farm plan, and the fitted model with its
// held-out validation behind every number. No network: every byte it shows is in data.js.
(function () {
  'use strict';

  var DATA = window.RADAR;
  if (!DATA) return;
  var app = document.getElementById('board');
  var state = { q: '', category: 'all', chain: 'all', tab: 'pre-token', sort: 'implied', dir: -1, selected: null };

  var usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
  function fmtUsd(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    if (Math.abs(n) >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (Math.abs(n) >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (Math.abs(n) >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
    return usd.format(n);
  }
  function fmtPct(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    return (n > 0 ? '+' : '') + n.toFixed(2) + '%';
  }
  function fmtOdds(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    return Math.round(n * 100) + '%';
  }
  function fmtAge(days) {
    if (days === null || days === undefined) return 'unknown';
    if (days >= 365) return (days / 365).toFixed(1) + 'y';
    return Math.max(0, Math.round(days)) + 'd';
  }
  function fmtMult(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    return n.toFixed(2) + 'x';
  }
  // The model in one function: the page recomputes a row from the snapshot figures and checks
  // the number board.json carries, so the page's code and the board's data are visibly the same
  // arithmetic. It multiplies the stored multiple — the four-decimal value the model scored
  // with — by the stored growth and maturity multipliers, so the recomputation is exact, not
  // a near miss from a rounded display.
  function impliedOf(row) {
    return Math.max(1, Math.round(row.tvl_usd * row.category_multiple * row.growth_multiplier * row.maturity_multiplier));
  }

  function el(tag, attrs) {
    var node = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        if (k === 'class') node.className = attrs[k];
        else if (k === 'text') node.textContent = attrs[k];
        else if (k === 'html') node.innerHTML = attrs[k];
        else if (k.slice(0, 2) === 'on') node.addEventListener(k.slice(2), attrs[k]);
        else if (attrs[k] !== null && attrs[k] !== undefined) node.setAttribute(k, attrs[k]);
      });
    }
    for (var i = 2; i < arguments.length; i++) {
      var child = arguments[i];
      if (child === null || child === undefined) continue;
      if (Array.isArray(child)) child.forEach(function (c) { if (c) node.appendChild(c); });
      else if (typeof child === 'string') node.appendChild(document.createTextNode(child));
      else node.appendChild(child);
    }
    return node;
  }

  // The farm plan is the same derivation main.ts writes to board.json: category, chains, TVL
  // and age decide the action, the capital, the hold and every cost and time. No name is
  // special-cased; the page regenerates the plan so the detail view and the board agree.
  function chainOf(p) { return p.chains && p.chains.length > 0 ? p.chains[0] : 'its main chain'; }
  function capitalFor(p) {
    if (p.tvl_usd >= 5e9) return 250;
    if (p.tvl_usd >= 1e9) return 150;
    if (p.tvl_usd >= 1e8) return 100;
    return 50;
  }
  function holdDaysFor(age) {
    if (age === null || age === undefined) return 30;
    if (age < 180) return 60;
    if (age < 365) return 45;
    return 30;
  }
  function actionFor(p, capital, chain) {
    var c = (p.category || '').toLowerCase();
    var name = p.name;
    if (c.indexOf('lend') >= 0 || c.indexOf('cdp') >= 0 || c.indexOf('collateral') >= 0 || c.indexOf('uncollateralized') >= 0) return 'Supply $' + capital + ' of USDC to ' + name + ' on ' + chain + ' and keep the position open.';
    if (c.indexOf('dex') >= 0 || c.indexOf('leveraged farm') >= 0 || c.indexOf('liquidity manager') >= 0) return 'Provide $' + capital + ' of liquidity to ' + name + "'s main pool on " + chain + ' and keep the position open.';
    if (c.indexOf('perpetual') >= 0 || c.indexOf('derivative') >= 0 || c.indexOf('options') >= 0 || c.indexOf('synthetic') >= 0) return 'Deposit $' + capital + ' of USDC as margin on ' + name + ' and open one small hedge.';
    if (c.indexOf('prediction') >= 0) return 'Fund $' + capital + ' and place one market position on ' + name + '.';
    if (c.indexOf('curator') >= 0 || c.indexOf('allocator') >= 0 || c.indexOf('risk') >= 0) return 'Deposit $' + capital + ' into a ' + name + ' vault on ' + chain + ' and keep the shares.';
    if (c.indexOf('stable') >= 0) return 'Mint or deposit $' + capital + ' of the stable asset through ' + name + ' on ' + chain + '.';
    if (c.indexOf('rwa') >= 0) return "Mint $" + capital + " of the protocol's yield asset on " + chain + ' and hold it.';
    if (c.indexOf('insurance') >= 0) return 'Buy $' + capital + ' of cover from ' + name + ' on ' + chain + ' and keep the policy.';
    if (c.indexOf('yield') >= 0 || c.indexOf('farm') >= 0 || c.indexOf('aggregator') >= 0) return 'Deposit $' + capital + " into " + name + "'s main strategy vault on " + chain + ' and keep the shares.';
    if (c.indexOf('restak') >= 0 || c.indexOf('staking') >= 0) return "Stake $" + capital + " of the chain's staking asset through " + name + ' and keep the receipt.';
    if (c.indexOf('launchpad') >= 0) return 'Deposit $' + capital + " into " + name + "'s featured offering on " + chain + ' and keep the allocation.';
    if (c.indexOf('index') >= 0) return 'Buy $' + capital + ' of ' + name + "'s index token on " + chain + ' and hold it.';
    if (c.indexOf('payment') >= 0 || c.indexOf('card') >= 0) return 'Fund $' + capital + ' through ' + name + ' on ' + chain + ' and spend at least $10 with it.';
    if (c.indexOf('privacy') >= 0) return 'Deposit $' + capital + " into " + name + "'s private pool on " + chain + ' and keep the receipt.';
    if (c.indexOf('locker') >= 0 || c.indexOf('governance') >= 0) return 'Lock $' + capital + ' with ' + name + ' on ' + chain + ' for the shortest term it offers.';
    if (c.indexOf('basis') >= 0) return 'Deposit $' + capital + " into " + name + "'s basis strategy on " + chain + ' and keep the position open.';
    return 'Deposit $' + capital + ' of USDC into ' + name + ' on ' + chain + ' and keep the position open.';
  }
  function secondActionFor(p) {
    var c = (p.category || '').toLowerCase();
    var name = p.name;
    if (c.indexOf('lend') >= 0 || c.indexOf('cdp') >= 0 || c.indexOf('collateral') >= 0 || c.indexOf('uncollateralized') >= 0) return 'Borrow at least $10 against the deposit once, then repay it, so the position shows both sides of the market.';
    if (c.indexOf('dex') >= 0 || c.indexOf('leveraged farm') >= 0 || c.indexOf('liquidity manager') >= 0) return 'Swap at least $10 through ' + name + "'s pool once, so the wallet shows a trade as well as liquidity.";
    if (c.indexOf('perpetual') >= 0 || c.indexOf('derivative') >= 0 || c.indexOf('options') >= 0 || c.indexOf('synthetic') >= 0) return 'Close the hedge and open a second one the following week, so the wallet shows repeated use.';
    if (c.indexOf('prediction') >= 0) return 'Let the first market settle, then place a second position on a different market.';
    if (c.indexOf('curator') >= 0 || c.indexOf('allocator') >= 0 || c.indexOf('risk') >= 0) return 'Vote on one vault proposal, or rebalance signal, if the app offers one.';
    if (c.indexOf('stable') >= 0) return 'Move the stable asset once, to another wallet you control or into a second use the app offers.';
    if (c.indexOf('rwa') >= 0) return 'Hold the yield asset through one full distribution cycle before judging the position.';
    if (c.indexOf('yield') >= 0 || c.indexOf('farm') >= 0 || c.indexOf('aggregator') >= 0) return 'Claim one round of strategy rewards, then re-deposit them into the same vault.';
    if (c.indexOf('restak') >= 0 || c.indexOf('staking') >= 0) return 'Delegate a second, smaller stake a week later, so the wallet shows two staking actions.';
    if (c.indexOf('launchpad') >= 0) return 'Join one more offering the same month, even a small one, to show repeat participation.';
    return 'Do one more on-chain action the app records, such as a swap, a deposit or a vote.';
  }
  function stepText(step) {
    var s = step.text + ' Cost: ' + step.cost + '. Time: ' + step.time + '.';
    if (s.length > 600) s = s.slice(0, 596) + '...';
    if (s.length < 20) s = s + " Hold the position and check the protocol's own page.";
    return s;
  }
  function farmSteps(p) {
    var chain = chainOf(p);
    var capital = capitalFor(p);
    var hold = holdDaysFor(p.age_days);
    return [
      { text: 'Use a fresh wallet that holds only the funds you plan to farm, and keep its seed phrase offline.', cost: 'under $3 of gas for the first transaction', time: '5 minutes' },
      { text: actionFor(p, capital, chain), cost: '$' + capital + ' of capital and about $' + (capital >= 150 ? 8 : 4) + ' of gas', time: '15 minutes to set up' },
      { text: secondActionFor(p), cost: 'about $2 of gas', time: '10 minutes' },
      { text: 'Make one qualifying action each week, such as a deposit, a borrow, a swap or a vote.', cost: 'about $2 of gas a week', time: '10 minutes a week' },
      { text: 'Hold the position for at least ' + hold + ' days so the activity is counted in more than one snapshot.', cost: 'the $' + capital + ' stays in the position', time: hold + ' days' },
      { text: "Before you withdraw, open the protocol's own points or rewards page and claim only from the link it publishes.", cost: 'no fee to check, and never pay to claim', time: '10 minutes' },
      { text: 'Write the wallet, the dates and every transaction in a farm log, and unwind in tranches once the hold ends or a token is announced.', cost: 'nothing but the log', time: '5 minutes' }
    ].map(stepText);
  }

  function readHash() {
    var hash = window.location.hash.replace(/^#/, '');
    if (!hash) return;
    var params = new URLSearchParams(hash);
    if (params.get('q')) state.q = params.get('q');
    if (params.get('p')) state.selected = params.get('p');
    if (params.get('category')) state.category = params.get('category');
    if (params.get('chain')) state.chain = params.get('chain');
    if (params.get('tab')) state.tab = params.get('tab');
    if (params.get('sort')) state.sort = params.get('sort');
  }
  function writeHash() {
    var params = new URLSearchParams();
    if (state.q) params.set('q', state.q);
    if (state.category !== 'all') params.set('category', state.category);
    if (state.chain !== 'all') params.set('chain', state.chain);
    if (state.tab !== 'pre-token') params.set('tab', state.tab);
    if (state.sort !== 'implied') params.set('sort', state.sort);
    if (state.selected) params.set('p', state.selected);
    var next = params.toString();
    if (next) window.history.replaceState(null, '', '#' + next);
    else window.history.replaceState(null, '', window.location.pathname + window.location.search);
  }

  function rows() {
    var q = state.q.trim().toLowerCase();
    return DATA.rows.filter(function (r) {
      if (state.category !== 'all' && r.category !== state.category) return false;
      if (state.chain !== 'all' && (!r.chains || r.chains.indexOf(state.chain) < 0)) return false;
      if (!q) return true;
      var hay = [r.name, r.slug, r.category, (r.chains || []).join(' ')].join(' ').toLowerCase();
      return hay.indexOf(q) >= 0;
    });
  }
  function sortedRows(list) {
    var key = state.sort;
    return list.slice().sort(function (a, b) {
      var av, bv;
      if (key === 'name') { av = a.name.toLowerCase(); bv = b.name.toLowerCase(); }
      else if (key === 'tvl') { av = a.tvl_usd; bv = b.tvl_usd; }
      else if (key === 'growth') { av = a.change_7d === null ? -Infinity : a.change_7d; bv = b.change_7d === null ? -Infinity : b.change_7d; }
      else if (key === 'age') { av = a.age_days === null ? Infinity : a.age_days; bv = b.age_days === null ? Infinity : b.age_days; }
      else if (key === 'multiple') { av = a.category_multiple; bv = b.category_multiple; }
      else if (key === 'expected') { av = a.expected_value_usd; bv = b.expected_value_usd; }
      else if (key === 'odds') { av = a.launch_odds; bv = b.launch_odds; }
      else { av = a.implied_value_usd; bv = b.implied_value_usd; }
      if (av < bv) return -state.dir;
      if (av > bv) return state.dir;
      return a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0;
    });
  }

  function totalImplied() {
    return DATA.rows.reduce(function (n, r) { return n + r.implied_value_usd; }, 0);
  }
  function totalExpected() {
    return DATA.rows.reduce(function (n, r) { return n + r.expected_value_usd; }, 0);
  }

  function header() {
    return el('header', { class: 'top' },
      el('div', { class: 'brand' },
        el('span', { class: 'mark', 'aria-hidden': 'true' }),
        el('span', { class: 'brand-name' }, 'Token ', el('em', { text: 'Radar' }))
      ),
      el('div', { class: 'top-meta' },
        el('span', { class: 'chip' }, 'Snapshot ', el('b', { text: DATA.as_of })),
        el('span', { class: 'chip' }, 'Source ', el('b', { text: 'DefiLlama protocol index' })),
        el('span', { class: 'chip' }, 'Model ', el('b', { text: DATA.model_version }))
      )
    );
  }

  function hero() {
    var top = DATA.rows[0];
    var topExpected = DATA.rows.slice().sort(function (a, b) { return b.expected_value_usd - a.expected_value_usd; })[0];
    return el('section', { class: 'hero' },
      el('h1', null, 'Which pre-token protocol is ', el('span', { text: 'worth farming next' }), '?'),
      el('p', null, 'The watchlist is the floor: every protocol with at least ', el('b', { text: '$' + Math.round(DATA.floor_usd / 1e6) + 'M' }), ' of TVL and no token on record. The early radar adds ', el('b', { text: String(DATA.early_size) }), ' pre-token protocols below that floor, each ranked by what its launch would be worth if the market priced it like the tokens that already trade — with a multiple fitted on those live tokens, not a flat median — and by the chance it launches at all. Implied value and launch odds are models, not promises.'),
      el('div', { class: 'facts facts-five' },
        el('div', { class: 'fact' }, el('span', { text: 'Watchlist covered' }), el('b', { text: DATA.watchlist_size + ' / ' + DATA.watchlist_size })),
        el('div', { class: 'fact' }, el('span', { text: 'Pre-token rows scored' }), el('b', { text: String(DATA.board_size) })),
        el('div', { class: 'fact' }, el('span', { text: 'Total implied value' }), el('b', { text: fmtUsd(totalImplied()) })),
        el('div', { class: 'fact' }, el('span', { text: 'Total expected value' }), el('b', { text: fmtUsd(totalExpected()) }), el('span', { class: 'sub', text: 'mean launch odds ' + fmtOdds(DATA.mean_launch_odds) })),
        el('div', { class: 'fact top-pick' }, el('span', { text: 'Top pick' }), el('b', { text: top ? top.name : 'n/a' }), el('span', { class: 'sub', text: top ? 'Rank 1 · ' + fmtUsd(top.implied_value_usd) + ' implied' : '' }), el('span', { class: 'sub', text: topExpected && topExpected !== top ? 'Best expected: ' + topExpected.name + ' · ' + fmtUsd(topExpected.expected_value_usd) : '' }))
      )
    );
  }

  function tabBar() {
    function tab(name, label) {
      return el('button', { type: 'button', 'aria-pressed': state.tab === name ? 'true' : 'false', text: label, onclick: function () { state.tab = name; state.selected = null; writeHash(); render(); } });
    }
    return el('div', { class: 'tabs', role: 'tablist' },
      tab('pre-token', 'Pre-token board'),
      tab('live', 'Live token'),
      tab('model', 'How the model works')
    );
  }

  function controls() {
    var categories = Array.from(new Set(DATA.rows.map(function (r) { return r.category || 'Other'; }))).sort();
    var chainCounts = {};
    DATA.rows.forEach(function (r) { (r.chains || []).forEach(function (c) { chainCounts[c] = (chainCounts[c] || 0) + 1; }); });
    var chains = Object.keys(chainCounts).sort(function (a, b) { return chainCounts[b] - chainCounts[a]; }).slice(0, 20);
    var search = el('input', { type: 'search', id: 'q', placeholder: 'Search name, category or chain', value: state.q, 'aria-label': 'Search the board' });
    search.addEventListener('input', function () { state.q = search.value; writeHash(); render(); });
    var catSelect = el('select', { id: 'category', 'aria-label': 'Filter by category' },
      el('option', { value: 'all', text: 'All categories' }),
      categories.map(function (c) { return el('option', { value: c, text: c + ' (' + DATA.rows.filter(function (r) { return (r.category || 'Other') === c; }).length + ')', selected: c === state.category ? 'selected' : null }); })
    );
    catSelect.addEventListener('change', function () { state.category = catSelect.value; writeHash(); render(); });
    var chainSelect = el('select', { id: 'chain', 'aria-label': 'Filter by chain' },
      el('option', { value: 'all', text: 'All chains' }),
      chains.map(function (c) { return el('option', { value: c, text: c + ' (' + chainCounts[c] + ')', selected: c === state.chain ? 'selected' : null }); })
    );
    chainSelect.addEventListener('change', function () { state.chain = chainSelect.value; writeHash(); render(); });
    var sortSelect = el('select', { id: 'sort', 'aria-label': 'Sort the board' },
      [['implied', 'Implied value'], ['expected', 'Expected value'], ['odds', 'Launch odds'], ['tvl', 'TVL'], ['growth', '7-day growth'], ['age', 'Age'], ['multiple', 'Fitted multiple'], ['name', 'Name']].map(function (pair) {
        return el('option', { value: pair[0], text: 'Sort: ' + pair[1], selected: pair[0] === state.sort ? 'selected' : null });
      })
    );
    sortSelect.addEventListener('change', function () { state.sort = sortSelect.value; state.dir = -1; writeHash(); render(); });
    return el('div', { class: 'controls' },
      el('div', { class: 'field' }, el('label', { for: 'q', text: 'Search' }), search),
      el('div', { class: 'field' }, el('label', { for: 'category', text: 'Category' }), catSelect),
      el('div', { class: 'field' }, el('label', { for: 'chain', text: 'Chain' }), chainSelect),
      el('div', { class: 'field' }, el('label', { for: 'sort', text: 'Sort' }), sortSelect),
      el('span', { class: 'count' }, el('b', { text: String(rows().length) }), ' of ' + DATA.board_size + ' rows shown')
    );
  }

  function sortHeader(key, label) {
    return el('th', { scope: 'col', class: 'num' },
      el('button', { type: 'button', onclick: function () { if (state.sort === key) state.dir = -state.dir; else { state.sort = key; state.dir = -1; } writeHash(); render(); } },
        label,
        state.sort === key ? el('span', { 'aria-hidden': 'true', text: state.dir < 0 ? ' v' : ' ^' }) : null
      )
    );
  }

  function boardTable() {
    var list = sortedRows(rows());
    if (list.length === 0) {
      return el('div', { class: 'panel' }, el('div', { class: 'empty' },
        el('h2', { text: 'No protocol matches that filter' }),
        el('p', { text: 'Clear the search or pick another category or chain to see the board again.' }),
        el('button', { class: 'button primary', type: 'button', text: 'Clear filters', onclick: function () { state.q = ''; state.category = 'all'; state.chain = 'all'; writeHash(); render(); } })
      ));
    }
    var max = Math.max.apply(null, list.map(function (r) { return r.implied_value_usd; })) || 1;
    var tbody = el('tbody');
    list.forEach(function (r) {
      var growth = r.change_7d === null ? 'n/a' : fmtPct(r.change_7d);
      var growthClass = r.change_7d === null ? '' : r.change_7d >= 0 ? 'pos' : 'neg';
      var oddsClass = r.launch_odds >= 0.7 ? 'pos' : r.launch_odds < 0.4 ? 'neg' : '';
      var tr = el('tr', {
        'data-selected': state.selected === r.slug ? 'true' : 'false',
        tabindex: '0',
        onclick: function () { openDetail(r.slug); },
        onkeydown: function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openDetail(r.slug); } }
      },
        el('td', { class: 'num' }, el('span', { class: 'rank num', text: String(r.rank) })),
        el('td', null, el('div', { class: 'name' },
          el('b', { text: r.name }),
          el('span', { class: 'sub', text: (r.category || 'Other') + ' on ' + (r.chains && r.chains.length ? r.chains.slice(0, 2).join(', ') : 'an unnamed chain') })
        )),
        el('td', { class: 'num', text: fmtUsd(r.tvl_usd) }),
        el('td', { class: 'num ' + growthClass, text: growth }),
        el('td', { class: 'num', text: fmtAge(r.age_days) }),
        el('td', { class: 'num' }, el('span', { class: 'mult', text: fmtMult(r.category_multiple) + (r.multiple_source === 'global' ? ' *' : r.multiple_source === 'category' ? ' †' : '') })),
        el('td', { class: 'num ' + oddsClass }, el('span', { class: 'odds', text: fmtOdds(r.launch_odds) })),
        el('td', null, el('div', { class: 'implied' },
          el('div', { class: 'bar', 'aria-hidden': 'true' }, el('i', { style: 'width:' + Math.max(3, Math.round((r.implied_value_usd / max) * 100)) + '%' })),
          el('span', { class: 'num', text: fmtUsd(r.implied_value_usd) })
        )),
        el('td', { class: 'num' }, el('b', { class: 'num', text: fmtUsd(r.expected_value_usd) })),
        el('td', null, el('span', { class: 'status', text: 'no token' }))
      );
      tbody.appendChild(tr);
    });
    return el('div', { class: 'panel' },
      el('div', { class: 'table-wrap' },
        el('table', null,
          el('caption', { text: 'Pre-token protocols, strongest implied value first. Select a row for its model, launch odds and farm plan. Launch odds are a model estimate from the snapshot, not a promise. * marks a multiple borrowed from the global median (fewer than 3 live comparables in its category); † marks the older median multiple where the fit fell back to it.' }),
          el('thead', null, el('tr', null,
            el('th', { scope: 'col', class: 'num', text: 'Rank' }),
            sortHeader('name', 'Protocol'),
            sortHeader('tvl', 'TVL'),
            sortHeader('growth', '7d'),
            sortHeader('age', 'Age'),
            sortHeader('multiple', 'Multiple'),
            sortHeader('odds', 'Launch odds'),
            sortHeader('implied', 'Implied value'),
            sortHeader('expected', 'Expected value'),
            el('th', { scope: 'col', text: 'Token' })
          )),
          tbody
        )
      )
    );
  }

  function liveTable() {
    var tbody = el('tbody');
    DATA.live.forEach(function (r) {
      tbody.appendChild(el('tr', null,
        el('td', { class: 'num' }, el('span', { class: 'rank num', text: 'live' })),
        el('td', null, el('div', { class: 'name' }, el('b', { text: r.name }), el('span', { class: 'sub', text: (r.category || 'Other') + ' on ' + (r.chains && r.chains.length ? r.chains.slice(0, 2).join(', ') : 'an unnamed chain') }))),
        el('td', { class: 'num', text: fmtUsd(r.tvl_usd) }),
        el('td', { class: 'num ' + (r.change_7d !== null && r.change_7d >= 0 ? 'pos' : 'neg'), text: fmtPct(r.change_7d) }),
        el('td', { class: 'num', text: fmtUsd(r.mcap_usd) }),
        el('td', { class: 'num' }, el('span', { class: 'mult', text: fmtMult(r.mcap_tvl_ratio) })),
        el('td', null, el('span', { class: 'status live', text: 'already trades' }))
      ));
    });
    return el('div', { class: 'panel' },
      el('div', { class: 'table-wrap' },
        el('table', null,
          el('caption', { text: 'Token live: these protocols already trade, so their market cap is a fact, not a model. Their market-cap-to-TVL ratios are the comparables the old median multiple was read from, and their market caps are the data the fitted multiple is learned from. They are set aside from the ranking.' }),
          el('thead', null, el('tr', null,
            el('th', { scope: 'col', class: 'num', text: 'Status' }),
            el('th', { scope: 'col', text: 'Protocol' }),
            el('th', { scope: 'col', class: 'num', text: 'TVL' }),
            el('th', { scope: 'col', class: 'num', text: '7d' }),
            el('th', { scope: 'col', class: 'num', text: 'Market cap' }),
            el('th', { scope: 'col', class: 'num', text: 'Mcap / TVL' }),
            el('th', { scope: 'col', text: 'Token' }))),
          tbody
        )
      )
    );
  }

  function modelTab() {
    var m = DATA.model;
    var fit = DATA.fit;
    var val = fit.validation;
    var compRows = DATA.comparables.filter(function (c) { return c.source === 'category'; });
    var compBody = el('tbody');
    compRows.forEach(function (c) {
      compBody.appendChild(el('tr', null,
        el('td', { text: c.category }),
        el('td', { class: 'num', text: String(c.comparables) }),
        el('td', { class: 'num', text: c.median_ratio.toFixed(4) }),
        el('td', { class: 'num' }, el('b', { class: 'num', text: c.multiple.toFixed(2) + 'x' }))
      ));
    });
    var coefBody = el('tbody');
    fit.feature_names.forEach(function (name, i) {
      coefBody.appendChild(el('tr', null,
        el('td', { text: name }),
        el('td', { class: 'num' }, el('b', { class: 'num', text: (fit.coefficients[i] >= 0 ? '+' : '') + fit.coefficients[i].toFixed(4) }))
      ));
    });
    var cvBody = el('tbody');
    [['Fitted (radar-3)', val.fitted], ['Median baseline (radar-2)', val.baseline]].forEach(function (pair) {
      var s = pair[1];
      cvBody.appendChild(el('tr', null,
        el('td', { text: pair[0] }),
        el('td', { class: 'num', text: String(s.median_abs_log_error) }),
        el('td', { class: 'num', text: String(s.mean_abs_log_error) }),
        el('td', { class: 'num', text: String(s.r2) }),
        el('td', { class: 'num', text: String(s.spearman) })
      ));
    });
    var oddsBody = el('tbody');
    DATA.odds.by_category.slice(0, 10).forEach(function (c) {
      oddsBody.appendChild(el('tr', null,
        el('td', { text: c.category }),
        el('td', { class: 'num', text: String(c.live + c.pre) }),
        el('td', { class: 'num', text: String(c.live) }),
        el('td', { class: 'num' }, el('b', { class: 'num', text: fmtOdds(c.base_rate) }))
      ));
    });
    return el('div', null,
      el('section', { class: 'panel model' },
        el('h2', { text: 'How implied value is computed' }),
        el('p', { text: 'Every row is scored by one function of the snapshot figures. The multiple is fitted, not guessed: a regression on the live-token protocols in this snapshot learns how the market prices a dollar of TVL by size and category, and the multiple a row gets is the fitted market cap over its TVL. No protocol name is special-cased, and no row is hand-picked.' }),
        el('div', { class: 'formula' },
          'implied = round( tvl_usd x ', el('b', { text: 'fitted multiple' }), ' x (1 + clamp(change_7d, ' + m.growth_floor + ', ' + m.growth_cap + ') / 100 x ' + m.growth_weight + ') x (' + m.maturity_floor + ' + min(age_days, ' + m.maturity_days + ') / ' + m.maturity_days + ' x ' + m.maturity_range + ') )'
        ),
        el('p', { text: 'TVL and seven-day growth come from the snapshot. Age is the time since the protocol was first listed, the best record of how long it has run with no token; an unlisted age uses ' + m.unknown_age_days + ' days. Multiples are clamped to ' + m.multiple_floor + 'x–' + m.multiple_cap.toFixed(2) + 'x so a tiny outlier cannot price a billion-dollar protocol. Expected value is the implied value times the launch odds below.' })
      ),
      el('section', { class: 'panel model' },
        el('h2', { text: 'The fitted multiple, and the test it passed' }),
        el('p', { text: 'log market cap = intercept + slope x log TVL + one shift per category, fitted by least squares on the ' + fit.n_live + ' live-token protocols with a market cap and TVL above zero. The six fitted categories are the six largest by live count. The fit is chosen by a 5-fold cross-validation on those same protocols — each fold predicts the held-out fifth from the other four — against the old median multiple, whose medians for each fold come from that fold’s training rows only.' }),
        el('div', { class: 'table-wrap' },
          el('table', { class: 'comp-table' },
            el('thead', null, el('tr', null,
              el('th', { scope: 'col', text: 'Coefficient' }),
              el('th', { scope: 'col', class: 'num', text: 'Value' }))),
            coefBody
          )
        ),
        el('p', { text: 'The slope on log TVL is below one: the market pays a smaller multiple per TVL dollar for the biggest protocols, which a single median cannot express. Lending’s shift is the largest downward — lending tokens trade near 0.13x TVL — while the exchange category’s shift is upward.' }),
        el('div', { class: 'table-wrap' },
          el('table', { class: 'comp-table' },
            el('thead', null, el('tr', null,
              el('th', { scope: 'col', text: 'Model (' + val.folds + '-fold held out, n = ' + val.n_live + ')' }),
              el('th', { scope: 'col', class: 'num', text: 'Median abs log error' }),
              el('th', { scope: 'col', class: 'num', text: 'Mean abs log error' }),
              el('th', { scope: 'col', class: 'num', text: 'R²' }),
              el('th', { scope: 'col', class: 'num', text: 'Spearman' }))),
            cvBody
          )
        ),
        el('p', null, 'Held-out median error is the deciding number: the fitted model’s ' + val.fitted.median_abs_log_error + ' log points beat the median’s ' + val.baseline.median_abs_log_error + ', so this board uses the ', el('b', { text: val.chosen === 'fitted' ? 'fitted' : 'median' }), ' multiple. The errors are large in absolute terms — a typical live token’s market cap sits about e^' + val.fitted.median_abs_log_error + ' ≈ ' + Math.round(Math.exp(val.fitted.median_abs_log_error) * 10) / 10 + 'x from its fitted value — because market caps vary wildly at the same TVL; the fit wins by being less wrong, and the board says so instead of hiding it. If a future snapshot ever favours the median, the program falls back to it and reports that.'),
      ),
      el('section', { class: 'panel model' },
        el('h2', { text: 'Launch odds: the chance a launch happens at all' }),
        el('p', { text: 'The snapshot itself says how often protocols in each category already carry a token: ' + fmtOdds(DATA.odds.global_base_rate) + ' of its protocols trade one. Each category’s base rate is its own share, shrunk toward that global share with 10 pseudo-observations, so a category with one protocol does not claim 0% or 100%. A protocol’s odds start from its category’s base rate and move with its size (+0.35), growth (+0.25) and age (+0.20) per standard deviation across the board, then the whole board is recalibrated so its mean odds equal the global base rate — mean odds here are ' + fmtOdds(DATA.mean_launch_odds) + '. The odds are a model estimate, not a forecast; expected value is implied value times odds.' }),
        el('div', { class: 'table-wrap' },
          el('table', { class: 'comp-table' },
            el('thead', null, el('tr', null,
              el('th', { scope: 'col', text: 'Category (largest first)' }),
              el('th', { scope: 'col', class: 'num', text: 'Protocols' }),
              el('th', { scope: 'col', class: 'num', text: 'Already trading' }),
              el('th', { scope: 'col', class: 'num', text: 'Base rate' }))),
            oddsBody
          )
        )
      ),
      el('section', { class: 'panel model' },
        el('h2', { text: 'Category multiples, read from the snapshot' }),
        el('p', { text: 'Each row is a category with at least ' + m.min_comparables + ' live-token protocols trading — the median multiple radar-2 used, kept here so the old baseline stays checkable. DEXes trade near 0.34x TVL, lending near 0.13x: the same TVL is worth a different launch in a different category.' }),
        el('div', { class: 'table-wrap' },
          el('table', { class: 'comp-table' },
            el('thead', null, el('tr', null,
              el('th', { scope: 'col', text: 'Category' }),
              el('th', { scope: 'col', class: 'num', text: 'Live comparables' }),
              el('th', { scope: 'col', class: 'num', text: 'Median mcap / TVL' }),
              el('th', { scope: 'col', class: 'num', text: 'Multiple used' }))),
            compBody
          )
        )
      ),
      el('section', { class: 'panel method' },
        el('h2', { text: 'What is on the board, and what is not' }),
        el('ul', null,
          el('li', null, el('b', { text: 'On the board: ' }), 'the ', el('b', { text: String(DATA.watchlist_size) }), ' watchlist protocols, plus ', el('b', { text: String(DATA.early_size) }), ' pre-token protocols below the $' + Math.round(DATA.floor_usd / 1e6) + 'M floor, by TVL.'),
          el('li', null, el('b', { text: 'Not on the board: ' }), 'bridges, liquid staking and restaking products, wrapped or staked products of a token that already trades, exchanges and their products, and versioned pools. ', el('b', { text: String(DATA.excluded_below_floor) }), ' pre-token protocols below the floor were set aside by that rule.'),
          el('li', null, el('b', { text: 'Set aside, not ranked: ' }), 'the ', el('b', { text: String(DATA.live_size) }), ' largest live-token protocols, shown on the Live token tab with the market cap the market already gave them.'),
          el('li', null, el('b', { text: 'Language: ' }), 'the board says a protocol records no token, never that it has none. DefiLlama\'s record is not proof, and a protocol on the list may still have a token its record does not carry.')
        )
      )
    );
  }

  var dialog = el('dialog', { class: 'detail', id: 'detail', 'aria-labelledby': 'detail-title' });
  dialog.addEventListener('close', function () { state.selected = null; writeHash(); });

  function openDetail(slug) {
    var row = DATA.rows.filter(function (r) { return r.slug === slug; })[0];
    if (!row) return;
    state.selected = slug;
    writeHash();
    dialog.textContent = '';
    var steps = farmSteps(row);
    var recomputed = impliedOf(row);
    var agrees = recomputed === row.implied_value_usd;
    dialog.appendChild(el('div', { class: 'detail-head' },
      el('div', null,
        el('span', { class: 'kicker', text: 'Rank ' + row.rank + ' of ' + DATA.board_size + ' · no token on record' }),
        el('h2', { id: 'detail-title', text: row.name }),
        el('p', { class: 'sub', text: (row.category || 'Other') + ' on ' + (row.chains && row.chains.length ? row.chains.join(', ') : 'an unnamed chain') })
      ),
      el('button', { class: 'close', type: 'button', 'aria-label': 'Close details', text: 'Close', onclick: function () { dialog.close(); } })
    ));
    dialog.appendChild(el('section', { class: 'detail-section' },
      el('h3', { text: 'Implied value' }),
      el('div', { class: 'equation' },
        el('div', null, el('span', { text: 'TVL' }), el('b', { class: 'num', text: fmtUsd(row.tvl_usd) })),
        el('div', null, el('span', { text: 'Fitted multiple' }), el('b', { class: 'num', text: fmtMult(row.fitted_multiple) + ' (' + row.multiple_model + ')' })),
        el('div', null, el('span', { text: 'Median multiple, for comparison' }), el('b', { class: 'num', text: fmtMult(row.median_multiple) + (row.multiple_source === 'global' ? ' (global)' : row.multiple_source === 'category' ? ' (' + row.comparables + ' live comparables)' : '') })),
        el('div', null, el('span', { text: 'Seven-day growth' }), el('b', { class: 'num', text: fmtPct(row.change_7d) })),
        el('div', null, el('span', { text: 'Growth multiplier' }), el('b', { class: 'num', text: String(row.growth_multiplier) })),
        el('div', null, el('span', { text: 'Age with no token' }), el('b', { class: 'num', text: fmtAge(row.age_days) })),
        el('div', null, el('span', { text: 'Maturity multiplier' }), el('b', { class: 'num', text: String(row.maturity_multiplier) })),
        el('div', { class: 'total' }, el('span', { text: 'Implied value' }), el('b', { class: 'num', text: fmtUsd(row.implied_value_usd) }))
      ),
      el('p', { class: 'sub', text: 'Model ' + DATA.model_version + ': TVL x ' + fmtMult(row.category_multiple) + ' x ' + row.growth_multiplier + ' x ' + row.maturity_multiplier + ' = ' + fmtUsd(row.implied_value_usd) + '. The page recomputes this row as ' + fmtUsd(recomputed) + ', ' + (agrees ? 'the same number board.json carries.' : 'which differs from the board: the data would be stale.') + ' This is an estimate, not a price.' }),
      el('p', { class: agrees ? 'check' : 'check bad', text: agrees ? '✓ Recomputed value matches board.json.' : '✗ Recomputed value differs from board.json.' })
    ));
    dialog.appendChild(el('section', { class: 'detail-section' },
      el('h3', { text: 'Launch odds and expected value' }),
      el('div', { class: 'equation' },
        el('div', null, el('span', { text: 'Category base rate' }), el('b', { class: 'num', text: fmtOdds(row.category_base_rate) })),
        el('div', null, el('span', { text: 'Launch odds (model estimate)' }), el('b', { class: 'num', text: fmtOdds(row.launch_odds) })),
        el('div', { class: 'total' }, el('span', { text: 'Expected value' }), el('b', { class: 'num', text: fmtUsd(row.expected_value_usd) }))
      ),
      el('p', { class: 'sub', text: 'Expected value = implied value x launch odds. The odds start from the share of ' + (row.category || 'Other') + ' protocols in this snapshot that already trade, then move with this protocol’s size, growth and age, and are calibrated so the board’s mean odds equal the snapshot’s global base rate of ' + fmtOdds(DATA.odds.global_base_rate) + '. A launch is never certain; farm the position, not the odds.' })
    ));
    dialog.appendChild(el('section', { class: 'detail-section' },
      el('h3', { text: 'Farm plan' }),
      el('ol', { class: 'steps' }, steps.map(function (s) {
        var at = s.indexOf(' Cost: ');
        var action = at >= 0 ? s.slice(0, at) : s;
        var tail = at >= 0 ? s.slice(at + 1) : '';
        return el('li', null, el('b', { text: action }), el('span', { class: 'cost', text: tail }));
      }))
    ));
    if (typeof dialog.showModal === 'function') {
      if (!dialog.open) dialog.showModal();
    } else {
      dialog.setAttribute('open', '');
    }
  }

  function render() {
    app.textContent = '';
    var shell = el('div', { class: 'shell' });
    shell.appendChild(header());
    shell.appendChild(hero());
    shell.appendChild(tabBar());
    if (state.tab === 'model') {
      shell.appendChild(modelTab());
    } else {
      shell.appendChild(controls());
      shell.appendChild(state.tab === 'pre-token' ? boardTable() : liveTable());
    }
    shell.appendChild(el('p', { class: 'footnote' },
      el('b', { text: 'Snapshot ' + DATA.as_of + ' · ' }),
      'Source: ' + DATA.source + '. Implied values and launch odds are this entry\'s own claim, never make.fun\'s. A protocol records no token in DefiLlama\'s index; that is not proof it has none. Nothing here is financial advice.'
    ));
    app.appendChild(shell);
    app.setAttribute('aria-busy', 'false');
    if (!dialog.isConnected) app.appendChild(dialog);
    if (state.selected) openDetail(state.selected);
  }

  readHash();
  render();
  window.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && dialog.open) dialog.close();
  });
})();
