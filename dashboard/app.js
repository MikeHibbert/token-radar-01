/* Token Radar page. Reads the payload written by main.ts, never the network. */
(function () {
  "use strict";

  var DATA = window.RADAR;
  if (!DATA || !Array.isArray(DATA.rows)) return;

  var ROWS = DATA.rows.map(function (r) {
    return {
      slug: r[0], name: r[1], category: r[2], chains: r[3], tvl: r[4],
      change: r[5], mcap: r[6], listed: r[7], hasToken: r[8] === 1,
      value: r[9], symbol: r[10], rank: r[11], tier: r[12], age: r[13],
      odds: r[14], watch: r[15] === 1, steps: r[16], econ: r[17],
      deriv: r[18], low: r[19], high: r[20], block: r[21]
    };
  });
  var watchSet = new Set(DATA.watchlist || []);
  var MAX_VALUE = ROWS.length ? ROWS[0].value : 1;
  var TOTAL = ROWS.length;

  var state = {
    search: "",
    status: "all",
    category: "all",
    watch: false,
    tier: "all",
    verdict: "all",
    position: 0,
    sort: "rank",
    selected: ROWS.length ? ROWS[0].slug : ""
  };

  var search = document.getElementById("search");
  var status = document.getElementById("status");
  var category = document.getElementById("category");
  var watch = document.getElementById("watch");
  var tier = document.getElementById("tier");
  var verdict = document.getElementById("verdict");
  var position = document.getElementById("position");
  var sort = document.getElementById("sort");
  var reset = document.getElementById("reset");
  var csv = document.getElementById("csv");
  var count = document.getElementById("count");
  var board = document.getElementById("board");
  var detail = document.getElementById("detail");

  function esc(value) {
    return String(value == null ? "" : value).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  function money(value) {
    return "$" + Math.round(value).toLocaleString("en-US");
  }

  function short(value) {
    var abs = Math.abs(value);
    if (abs >= 1e9) return "$" + (value / 1e9).toFixed(2) + "B";
    if (abs >= 1e6) return "$" + (value / 1e6).toFixed(1) + "M";
    if (abs >= 1e3) return "$" + (value / 1e3).toFixed(1) + "K";
    return "$" + Math.round(value);
  }

  function pct(value) {
    if (value == null) return "—";
    return (value >= 0 ? "+" : "") + Number(value).toFixed(1) + "%";
  }

  function signed(value) {
    return (value >= 0 ? "+" : "") + Number(value).toFixed(1);
  }

  function statusClass(text) {
    var t = String(text).toLowerCase();
    if (t.indexOf("reject") >= 0 || t.indexOf("drop") >= 0) return "rejected";
    if (t.indexOf("thin") >= 0) return "thin";
    if (t.indexOf("kept") >= 0) return "kept";
    return "";
  }

  function metric(label, value, note, accent) {
    return '<div class="metric' + (accent ? " accent" : "") + '">' +
      '<span class="label">' + esc(label) + '</span>' +
      '<span class="value">' + esc(value) + '</span>' +
      '<span class="note">' + esc(note) + '</span></div>';
  }

  function renderCover() {
    var v = DATA.model.value.held_out;
    var o = DATA.model.odds.held_out;
    var a = DATA.accounting;
    document.getElementById("as-of").textContent = DATA.as_of;
    document.getElementById("metrics").innerHTML =
      metric("Value held-out", "x" + Number(v.median_mult).toFixed(2), "P25 x" + Number(v.p25_mult).toFixed(2) + " / P75 x" + Number(v.p75_mult).toFixed(2), true) +
      metric("Launch odds", Number(o.auc).toFixed(3) + " / " + Number(o.brier).toFixed(3), "AUC / Brier, five folds", true) +
      metric("Pre-token ranked", String(a.pre_token), a.safe_pre + " safe + " + a.quarantine + " quarantined") +
      metric("Live verified", String(a.live), "token already trades") +
      metric("Board total", short(DATA.totals.board_total_usd), a.total + " rows, once each") +
      metric("Watchlist", a.watchlist_covered + "/" + a.watchlist, "$" + (DATA.floor_usd / 1e6).toFixed(1) + "M floor") ;

    document.getElementById("account-total").textContent =
      a.total + " = " + a.ranked + " ranked + " + a.live + " live-verified + " + a.set_aside + " set aside";

    document.getElementById("buckets").innerHTML = a.buckets.map(function (b, i) {
      return '<div class="bucket t' + i + '"><span class="swatch"></span><div><span class="name">' +
        esc(b.label) + '</span><span class="note">' + esc(b.note) + '</span></div><span class="n">' +
        b.count + '</span></div>';
    }).join("");

    document.getElementById("never").innerHTML =
      '<div class="line"><span>Quarantined pre-token</span><b>' + a.quarantine + '</b></div>' +
      '<div class="line"><span>Set aside</span><b>' + a.set_aside + '</b></div>' +
      '<div class="line"><span>Unranked</span><b>0</b></div>' +
      '<div class="line"><span>Watchlist on board</span><b>' + a.watchlist_covered + '/' + a.watchlist + '</b></div>';

    document.getElementById("proof").innerHTML = DATA.proof.checks.map(function (line) {
      return '<span class="tick">' + esc(line) + '</span>';
    }).join("");

    renderHeaderPanels();
  }

  /* Header panels: computed only from what the payload already carries. */
  function quant(arr, q) {
    if (!arr.length) return null;
    var a = arr.slice().sort(function (x, y) { return x - y; });
    var pos = (a.length - 1) * q, i = Math.floor(pos), f = pos - i;
    return a[i] + f * (a[i + 1] - a[i]);
  }
  function keptOf(list) {
    if (!Array.isArray(list)) return null;
    var kept = list.filter(function (t) { return statusClass(t.status || "") === "kept"; }).length;
    return { kept: kept, tested: list.length };
  }
  function renderHeaderPanels() {
    var els = { id: "panel-cover", panel: "panel-terms", panel2: "panel-band", panel3: "panel-checksum" };
    var a = DATA.accounting || {};
    var cover = (a.watchlist_covered == null || a.watchlist == null)
      ? "unavailable" : a.watchlist_covered + " of " + a.watchlist;
    var keptOf = function (list) {
      var kept = 0, thin = 0;
      (list || []).forEach(function (t) {
        var s = String(t.status || "").toLowerCase();
        if (s.indexOf("kept") >= 0) { kept += 1; if (s.indexOf("thin") >= 0) thin += 1; }
      });
      return { kept: kept, thin: thin, tested: (list || []).length };
    };
    var vt = keptOf(DATA.model && DATA.model.value && DATA.model.value.terms);
    var ot = keptOf(DATA.model && DATA.model.odds && DATA.model.odds.terms);
    /* The band is the value model's own held-out spread. A multiple of TVL taken
       across all rows mixes live tokens, priced at their market cap, with
       pre-token ones, and says nothing about either. */
    var ho = (DATA.model && DATA.model.value && DATA.model.value.held_out) || {};
    var fmt = function (x) { return x == null ? "unavailable" : "x" + Number(x).toFixed(2); };
    var ranks = ROWS.map(function (r) { return r.rank; }).filter(function (x) { return typeof x === "number"; });
    var rankMin = ranks.length ? Math.min.apply(null, ranks) : null;
    var rankMax = ranks.length ? Math.max.apply(null, ranks) : null;
    document.getElementById(els.id).textContent = "WATCHLIST COVERED " + cover;
    var tLine = function (label, k) {
      return label + " " + k.kept + " of " + k.tested + (k.thin ? " (" + k.thin + " thin)" : "");
    };
    document.getElementById(els.panel).innerHTML =
      esc(tLine("TERMS KEPT — value model:", vt)) + "<br>" + esc(tLine("TERMS KEPT — odds model:", ot));
    document.getElementById(els.panel2).innerHTML =
      esc("HELD-OUT BAND — " + fmt(ho.median_mult) + " median · P25 " + fmt(ho.p25_mult) + " · P75 " + fmt(ho.p75_mult)) +
      "<br><i>rank IC " + (ho.rank_ic == null ? "unavailable" : Number(ho.rank_ic).toFixed(3)) +
      " on five folds; outside this band the implied value is uncovered.</i>";
    document.getElementById(els.panel3).textContent =
      "CHECKSUM " + (DATA.as_of || "unavailable") + " · " + ROWS.length + " rows · rank range " +
      (rankMin == null ? "unavailable" : "#" + rankMin + "–#" + rankMax) +
      " · watchlist " + (a.watchlist == null ? "unavailable" : a.watchlist);
  }

  function renderModel() {
    var v = DATA.model.value;
    var o = DATA.model.odds;
    document.getElementById("value-terms").innerHTML = v.terms.map(function (t) {
      return '<tr><td>' + esc(t.term) + '</td><td class="num">' + Number(t.coefficient).toFixed(4) +
        '</td><td class="num">x' + Number(t.drop_mult).toFixed(2) + '</td><td><span class="status ' +
        statusClass(t.status) + '">' + esc(t.status) + '</span></td></tr>';
    }).join("");
    document.getElementById("value-note").textContent =
      "Full held-out median x" + Number(v.held_out.median_mult).toFixed(2) + " (P25 x" +
      Number(v.held_out.p25_mult).toFixed(2) + ", P75 x" + Number(v.held_out.p75_mult).toFixed(2) +
      "), rank IC " + Number(v.held_out.rank_ic).toFixed(3) + ". Target: " + v.target + ".";
    document.getElementById("value-placebos").innerHTML = v.placebos.map(function (p) {
      return '<span class="chip ' + statusClass(p.status) + '">' + esc(p.term) + " · " + esc(p.status) +
        " · rank IC " + Number(p.rank_ic).toFixed(3) + "</span>";
    }).join("");

    document.getElementById("odds-terms").innerHTML = o.terms.map(function (t) {
      return '<tr><td>' + esc(t.term) + '</td><td class="num">' + Number(t.coefficient).toFixed(3) +
        '</td><td class="num">' + Number(t.uniAuc).toFixed(3) + '</td><td class="num">' +
        Number(t.uniBrier).toFixed(3) + '</td><td><span class="status ' + statusClass(t.status) +
        '">' + esc(t.status) + '</span></td></tr>';
    }).join("");
    document.getElementById("odds-note").textContent =
      "Full held-out AUC " + Number(o.held_out.auc).toFixed(3) + " / Brier " +
      Number(o.held_out.brier).toFixed(3) + " on " + o.training_rows + " peer rows. " + o.note;
    document.getElementById("odds-placebos").innerHTML = o.placebos.map(function (p) {
      return '<span class="chip ' + statusClass(p.status) + '">' + esc(p.term) + " · " + esc(p.status) +
        " · AUC " + Number(p.auc).toFixed(3) + "</span>";
    }).join("");
  }

  function fillCategories() {
    var seen = {};
    ROWS.forEach(function (row) {
      if (row.category) seen[row.category] = true;
    });
    var list = Object.keys(seen).sort();
    category.innerHTML = '<option value="all">All categories</option>' +
      list.map(function (name) { return '<option value="' + esc(name) + '">' + esc(name) + '</option>'; }).join("");
  }

  function filterRows() {
    var q = state.search;
    return ROWS.filter(function (row) {
      if (state.status === "pre" && row.hasToken) return false;
      if (state.status === "live" && !row.hasToken) return false;
      if (state.category !== "all" && row.category !== state.category) return false;
      if (state.watch && !watchSet.has(row.slug)) return false;
      if (state.tier !== "all" && String(row.tier) !== state.tier) return false;
      if (state.verdict !== "all" && row.econ.verdict !== state.verdict) return false;
      if (state.position > 0 && row.econ.position_usd < state.position) return false;
      if (q !== "") {
        var haystack = (row.name + " " + row.slug + " " + row.category + " " + row.chains + " " + (row.symbol || "")).toLowerCase();
        if (haystack.indexOf(q) === -1) return false;
      }
      return true;
    });
  }

  function rowHtml(row) {
    var width = Math.max(2, Math.min(100, (row.value / MAX_VALUE) * 100));
    var selected = state.selected === row.slug ? " is-selected" : "";
    var badge = row.watch ? '<span class="badge">WATCH</span>' : row.tier === 1 ? '<span class="badge q">Q</span>' : row.hasToken ? '<span class="badge live">LIVE</span>' : "";
    var changeClass = row.change == null ? "" : row.change >= 0 ? "up" : "down";
    return '<button type="button" class="row' + selected + '" data-slug="' + esc(row.slug) + '">' +
      '<span class="r">#' + row.rank + '</span>' +
      '<span class="name"><b>' + esc(row.name) + badge + '</b><small>' + esc(row.category || "unclassified") + ' · ' + esc(row.chains || "—") + '</small></span>' +
      '<span class="num">' + short(row.tvl) + '</span>' +
      '<span class="num ' + changeClass + '">' + pct(row.change) + '</span>' +
      '<span><span class="val">' + short(row.value) + '</span><span class="bar" style="--w:' + width.toFixed(1) + '%"></span></span>' +
      '<span class="num">' + Math.round(row.odds * 100) + '%</span>' +
      '<span><span class="verdict ' + esc(row.econ.verdict) + '">' + esc(row.econ.verdict) + '</span></span>' +
      '<span class="num">' + signed(row.econ.net_per_hour) + '</span>' +
      '</button>';
  }

  function detailHtml(row) {
    if (!row) return "<p>No row selected.</p>";
    var d = row.deriv;
    var e = row.econ;
    var peers = ROWS.filter(function (other) {
      return other.slug !== row.slug && other.category === row.category && !other.hasToken;
    }).sort(function (a, b) {
      return Math.abs(Math.log(a.tvl / row.tvl)) - Math.abs(Math.log(b.tvl / row.tvl));
    }).slice(0, 3);
    var peerRows = peers.map(function (p) {
      return '<tr><td>' + esc(p.name) + '</td><td class="num">' + short(p.tvl) + '</td><td class="num">x' +
        (p.value / p.tvl).toFixed(2) + '</td><td class="num">' + short(p.value) + '</td></tr>';
    }).join("");
    return '<div class="detail-head"><span>rank ' + row.rank + ' of ' + TOTAL + ' · ' + esc(row.block) +
      '</span><button type="button" data-clear>close</button></div>' +
      '<h2>' + esc(row.name) + '</h2>' +
      '<p class="detail-meta">' + esc(row.category || "unclassified") + ' · ' + esc(row.chains || "—") +
      ' · TVL ' + money(row.tvl) + ' · 7d ' + pct(row.change) + '<br>' +
      'listed ' + esc(row.listed || "not recorded") + ' · age ' + Number(row.age).toFixed(2) + 'y · ' +
      esc(row.symbol || "no token") + '</p>' +
      '<div class="odds-line">launch odds ' + Math.round(row.odds * 100) + '% · peer-record model</div>' +
      '<h3>How the implied value is built</h3>' +
      '<table><tbody>' +
      '<tr><td>curve at its TVL</td><td>' + short(d.curve_usd) + '</td></tr>' +
      '<tr><td>7-day growth factor</td><td>x' + Number(d.growth_factor).toFixed(3) + '</td></tr>' +
      '<tr><td>age factor (' + Number(row.age).toFixed(2) + 'y)</td><td>x' + Number(d.age_factor).toFixed(3) + '</td></tr>' +
      '<tr><td>tier factor</td><td>x' + Number(d.tier_factor).toFixed(3) + '</td></tr>' +
      '<tr><td><b>implied value</b></td><td><b>' + money(row.value) + '</b></td></tr>' +
      '<tr><td>P25 / P75 band</td><td>' + short(row.low) + ' / ' + short(row.high) + '</td></tr>' +
      '</tbody></table>' +
      '<p class="formula">' + esc(d.formula) + '</p>' +
      '<h3>Farm economics</h3>' +
      '<table><tbody>' +
      '<tr><td>position / horizon</td><td>' + money(e.position_usd) + ' / ' + e.horizon_weeks + ' weeks</td></tr>' +
      '<tr><td>expected airdrop capture</td><td>' + money(e.expected_airdrop_usd) + '</td></tr>' +
      '<tr><td>gas (' + e.tx_count + ' tx)</td><td>' + money(e.gas_usd) + '</td></tr>' +
      '<tr><td>entry cost</td><td>' + money(e.entry_cost_usd) + '</td></tr>' +
      '<tr><td>net fees</td><td>' + money(e.net_fees_usd) + '</td></tr>' +
      '<tr><td>deposit carry at 6.2%</td><td>' + money(e.carry_usd) + '</td></tr>' +
      '<tr><td>net after carry</td><td>' + money(e.net_after_carry_usd) + '</td></tr>' +
      '<tr><td>net per hour</td><td>' + signed(e.net_per_hour) + '</td></tr>' +
      '<tr><td>time the plan takes</td><td>' + Number(e.hours).toFixed(1) + ' h</td></tr>' +
      '<tr><td>break-even drop share</td><td>' + (e.break_even_drop_pct == null ? "n/a" : Number(e.break_even_drop_pct).toFixed(1) + "%") + '</td></tr>' +
      '<tr><td>verdict</td><td><span class="verdict ' + esc(e.verdict) + '">' + esc(e.verdict) + '</span></td></tr>' +
      '</tbody></table>' +
      '<h3>The farm plan</h3><ol>' + row.steps.map(function (step) { return '<li>' + esc(step) + '</li>'; }).join("") + '</ol>' +
      (peerRows ? '<h3>Nearest pre-token peers</h3><table><thead><tr><th>Protocol</th><th>TVL</th><th>M/TVL</th><th>Value</th></tr></thead><tbody>' + peerRows + '</tbody></table>' : "");
  }

  function render() {
    var filtered = filterRows();
    if (state.sort === "value") filtered.sort(function (a, b) { return b.value - a.value || a.rank - b.rank; });
    else if (state.sort === "tvl") filtered.sort(function (a, b) { return b.tvl - a.tvl || a.rank - b.rank; });
    else if (state.sort === "odds") filtered.sort(function (a, b) { return b.odds - a.odds || a.rank - b.rank; });
    else if (state.sort === "net") filtered.sort(function (a, b) { return b.econ.net_per_hour - a.econ.net_per_hour || a.rank - b.rank; });
    else filtered.sort(function (a, b) { return a.rank - b.rank; });

    if (filtered.length && !filtered.some(function (row) { return row.slug === state.selected; })) {
      state.selected = filtered[0].slug;
    }
    var selected = ROWS.filter(function (row) { return row.slug === state.selected; })[0] || filtered[0];
    board.innerHTML = filtered.map(rowHtml).join("");
    detail.innerHTML = detailHtml(selected);
    count.textContent = filtered.length + " of " + TOTAL + " rows";
  }

  function resetState() {
    state.search = "";
    state.status = "all";
    state.category = "all";
    state.watch = false;
    state.tier = "all";
    state.verdict = "all";
    state.position = 0;
    state.sort = "rank";
    state.selected = ROWS.length ? ROWS[0].slug : "";
    search.value = "";
    status.value = "all";
    category.value = "all";
    watch.value = "all";
    tier.value = "all";
    verdict.value = "all";
    position.value = "0";
    sort.value = "rank";
    render();
  }

  function exportCsv() {
    var rows = filterRows();
    var head = ["slug", "name", "category", "tier", "rank", "implied_value_usd", "tvl_usd", "change_7d", "launch_odds", "verdict", "net_per_hour", "p25_usd", "p75_usd"];
    var lines = [head.join(",")].concat(rows.map(function (row) {
      return [row.slug, row.name, row.category, row.tier, row.rank, row.value, row.tvl, row.change == null ? "" : row.change, row.odds, row.econ.verdict, row.econ.net_per_hour, row.low, row.high]
        .map(function (value) {
          var text = String(value == null ? "" : value);
          return '"' + text.replace(/"/g, '""') + '"';
        }).join(",");
    }));
    var blob = new Blob([lines.join("\n")], { type: "text/csv" });
    var url = URL.createObjectURL(blob);
    var anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "token-radar.csv";
    anchor.click();
    URL.revokeObjectURL(url);
  }

  search.addEventListener("input", function (event) { state.search = event.target.value.trim().toLowerCase(); render(); });
  status.addEventListener("change", function (event) { state.status = event.target.value; render(); });
  category.addEventListener("change", function (event) { state.category = event.target.value; render(); });
  watch.addEventListener("change", function (event) { state.watch = event.target.value === "only"; render(); });
  tier.addEventListener("change", function (event) { state.tier = event.target.value; render(); });
  verdict.addEventListener("change", function (event) { state.verdict = event.target.value; render(); });
  position.addEventListener("change", function (event) { state.position = Math.max(0, Number(event.target.value) || 0); render(); });
  sort.addEventListener("change", function (event) { state.sort = event.target.value; render(); });
  reset.addEventListener("click", resetState);
  csv.addEventListener("click", exportCsv);
  board.addEventListener("click", function (event) {
    var hit = event.target.closest("[data-slug]");
    if (!hit) return;
    state.selected = hit.getAttribute("data-slug");
    render();
  });
  detail.addEventListener("click", function (event) {
    if (event.target.closest("[data-clear]")) {
      var first = filterRows()[0];
      state.selected = first ? first.slug : "";
      render();
    }
  });

  fillCategories();
  renderCover();
  renderModel();
  render();
})();
