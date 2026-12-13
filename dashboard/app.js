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
      deriv: r[18], low: r[19], high: r[20], block: r[21],
      // Fixed-seed refit band, wired from out/board.json rows: the rank span
      // the 200 refits give the row and the P25/P75 of their implied values.
      rankLow: r[22], rankHigh: r[23], bandP25: r[24], bandP75: r[25]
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
    var h = DATA.honesty;
    document.getElementById("as-of").textContent = DATA.as_of;
    // WHY (13 Dec 2026, ride 7): every card now carries a denominator and a
    // scope, because a bare number is an adjective. The denominators and the
    // scopes below are the payload's own fields, not copy.
    document.getElementById("metrics").innerHTML =
      metric("Value held-out", "x" + Number(v.median_mult).toFixed(2), "P25 x" + Number(v.p25_mult).toFixed(2) + " / P75 x" + Number(v.p75_mult).toFixed(2) + " · lower is better", true) +
      metric("Launch odds", Number(o.auc).toFixed(3) + " / " + Number(o.brier).toFixed(3), "AUC / Brier · 5-fold · " + DATA.model.odds.training_rows + " peer rows", true) +
      metric("Pre-token ranked", String(a.pre_token), a.safe_pre + " safe + " + a.quarantine + " quarantined, of " + a.total) +
      metric("Live verified", String(a.live), "token already trades · below all pre-token") +
      metric("Board total", short(DATA.totals.board_total_usd), a.total + " rows, once each · median " + short(medianValue())) +
      metric("Watchlist", a.watchlist_covered + "/" + a.watchlist, "$" + (DATA.floor_usd / 1e6).toFixed(1) + "M floor · of " + a.total + " ranked") ;

    document.getElementById("account-total").textContent =
      a.total + " = " + a.ranked + " ranked + " + a.live + " live-verified + " + a.set_aside + " set aside · pile TVL " + short(h.quarantine_tvl_usd);

    document.getElementById("buckets").innerHTML = a.buckets.map(function (b, i) {
      return '<div class="bucket t' + i + '"><span class="swatch"></span><div><span class="name">' +
        esc(b.label) + '</span><span class="note">' + esc(b.note) + '</span></div><span class="n">' +
        b.count + '</span></div>';
    }).join("");

    // The set-aside pile, itemised with dollars: the five largest quarantined
    // rows, straight from the payload's set_aside_named.
    document.getElementById("pile-tvl").textContent = short(h.quarantine_tvl_usd) + " TVL in pile";
    document.getElementById("set-aside").innerHTML = (a.set_aside_named || []).map(function (item) {
      return '<div class="line"><span>' + esc(item.name) + ' · ' + esc(item.kind) + '</span><b>' +
        short(item.tvl_usd) + '</b></div>';
    }).join("");

    document.getElementById("never").innerHTML =
      '<div class="line"><span>Quarantined pre-token</span><b>' + a.quarantine + '</b></div>' +
      '<div class="line"><span>Set aside</span><b>' + a.set_aside + '</b></div>' +
      '<div class="line"><span>Unranked</span><b>0</b></div>' +
      '<div class="line"><span>Watchlist on board</span><b>' + a.watchlist_covered + '/' + a.watchlist + '</b></div>';

    document.getElementById("proof").innerHTML = DATA.proof.checks.map(function (line) {
      return '<span class="tick">' + esc(line) + '</span>';
    }).join("");
  }

  function medianValue() {
    var sorted = ROWS.map(function (r) { return r.value; }).sort(function (x, y) { return y - x; });
    return sorted[(sorted.length >> 1)] || 0;
  }

  // Range honesty, measured: what the printed bands actually cover, read
  // from the model's own held-out fold errors, plus what the 200 refits' rank
  // spans cover, and the measured reading sentence.
  function renderHonesty() {
    var h = DATA.honesty;
    var v = DATA.model.value.honesty;
    document.getElementById("honesty").innerHTML =
      '<div class="hon-head"><h2>Range honesty — measured</h2>' +
      '<span>bands that are printed are bands that are counted</span></div>' +
      '<div class="hon-body">' +
      '<span class="fig">P25–P75 covers <b>' + Math.round(v.p25_p75_cover * 100) + '%</b> of ' + v.band_rows + ' held-out comps</span>' +
      '<span class="fig">P10–P90 covers <b>' + Math.round(v.p10_p90_cover * 100) + '%</b></span>' +
      '<span class="fig">rank ranges <b>' + h.refits + '</b> refits, seed ' + h.seed + '</span>' +
      '<span class="fig">median span <b>' + h.span_median + '</b> places</span>' +
      '<span class="fig">' + h.spans_within_100 + ' of ' + h.rows + ' spans within 100 places</span>' +
      '</div>' +
      '<p class="reading">Reading it: ' + esc(h.reading) +
      '. A row sits higher than the next one for two measured reasons only.</p>';
  }

  // The strip that names the losers: the four largest pre-token rows whose
  // economics say skip, each with its net cash rate and the measured reason.
  function renderNeverFarm() {
    var w = DATA.wage;
    var rows = DATA.never_farm || [];
    document.getElementById("never-farm").innerHTML =
      '<div class="nf-head"><h2>NEVER FARM</h2>' +
      '<span>worth farming: <b>' + w.clear + '</b> of ' + w.of + ' pre-token rows clear the $' + w.bar_usd_per_hour + '/h bar · <b>' +
      w.clear_high + '</b> clear the $' + w.bar_high_usd_per_hour + '/h FARM line</span></div>' +
      '<div class="nf-body">' + rows.map(function (row) {
        return '<span class="nf"><b>' + esc(row.name) + '</b> ' + short(row.tvl_usd) + ' TVL · ' +
          cashRate(row.net_per_hour) + ' net · ' + esc(row.reason) + '</span>';
      }).join("") + "</div>";
  }

  function cashRate(value) {
    return (value >= 0 ? "" : "−") + "$" + Math.abs(value).toFixed(2) + "/h";
  }

  function renderModel() {
    var v = DATA.model.value;
    var o = DATA.model.odds;
    // WHY (13 Dec 2026, ride 7): the tables now carry the dropped-term
    // evidence the leaders print — four numbers and a verdict per row — and
    // a footnote that names the two weakest terms with their coefficients.
    document.getElementById("value-terms").innerHTML = v.terms.map(function (t) {
      return '<tr><td>' + esc(t.term) + '</td><td class="num">' + Number(t.coefficient).toFixed(4) +
        '</td><td class="num">x' + Number(t.drop_mult).toFixed(2) + '</td><td class="num">x' +
        Number(t.delta_mult).toFixed(2) + '</td><td><span class="status ' +
        statusClass(t.status) + '">' + esc(t.status) + '</span></td></tr>';
    }).join("");
    document.getElementById("value-note").textContent =
      "Full held-out median x" + Number(v.held_out.median_mult).toFixed(2) + " (P25 x" +
      Number(v.held_out.p25_mult).toFixed(2) + ", P75 x" + Number(v.held_out.p75_mult).toFixed(2) +
      "), rank IC " + Number(v.held_out.rank_ic).toFixed(3) + ". Target: " + v.target + ".";
    document.getElementById("value-weakest").textContent =
      "The two weakest evidence rows: " + (v.weakest || []).map(function (weak) {
        return weak.term + " (coeff " + Number(weak.coefficient).toFixed(4) + "; " + weak.note + ")";
      }).join("; ") + ". The two name-shaped placebos were both rejected.";
    document.getElementById("value-placebos").innerHTML = v.placebos.map(function (p) {
      return '<span class="chip ' + statusClass(p.status) + '">' + esc(p.term) + " · " + esc(p.status) +
        " · rank IC " + Number(p.rank_ic).toFixed(3) + "</span>";
    }).join("");

    document.getElementById("odds-terms").innerHTML = o.terms.map(function (t) {
      return '<tr><td>' + esc(t.term) + '</td><td class="num">' + Number(t.coefficient).toFixed(3) +
        '</td><td class="num">' + Number(t.uniAuc).toFixed(3) + '</td><td class="num">' +
        Number(t.uniBrier).toFixed(3) + '</td><td class="num">' + (t.deltaAuc >= 0 ? "+" : "−") +
        Math.abs(Number(t.deltaAuc)).toFixed(3) + '</td><td><span class="status ' + statusClass(t.status) +
        '">' + esc(t.status) + '</span></td></tr>';
    }).join("");
    document.getElementById("odds-note").textContent =
      "Full held-out AUC " + Number(o.held_out.auc).toFixed(3) + " / Brier " +
      Number(o.held_out.brier).toFixed(3) + " on " + o.training_rows + " peer rows. " + o.note;
    document.getElementById("odds-weakest").textContent =
      "The two weakest evidence rows: " + (o.weakest || []).map(function (weak) {
        return weak.term + " (coeff " + Number(weak.coefficient).toFixed(3) + "; " + weak.note + ")";
      }).join("; ") + ".";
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

  function bandText(row) {
    if (row.rankLow == null || row.bandP25 == null) return "—";
    return "#" + row.rankLow + "-" + row.rankHigh + " · " + short(row.bandP25) + "-" + short(row.bandP75);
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
      '<span class="num bandcell hide-sm">' + esc(bandText(row)) + '</span>' +
      '<span class="num">' + Math.round(row.odds * 100) + '%</span>' +
      '<span><span class="verdict ' + esc(row.econ.verdict) + '">' + esc(row.econ.verdict) + '</span></span>' +
      '<span class="num hide-sm">' + cashRate(row.econ.drop_per_hour) + '</span>' +
      '<span class="num">' + cashRate(row.econ.net_per_hour) + '</span>' +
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
      '<tr><td>P25 / P75 residual band</td><td>' + short(row.low) + ' / ' + short(row.high) + '</td></tr>' +
      '<tr><td>refit rank span</td><td>' + (row.rankLow == null ? "—" : "#" + row.rankLow + "-" + row.rankHigh + " of " + TOTAL + " (" + (row.rankHigh - row.rankLow + 1) + " places)") + '</td></tr>' +
      '<tr><td>refit value P25 / P75</td><td>' + (row.bandP25 == null ? "—" : short(row.bandP25) + " / " + short(row.bandP75) + " (x" + Number(row.bandP75 / row.bandP25).toFixed(2) + ")") + '</td></tr>' +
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
      '<tr><td>drop per hour</td><td>' + cashRate(e.drop_per_hour) + '</td></tr>' +
      '<tr><td>net per hour</td><td>' + cashRate(e.net_per_hour) + '</td></tr>' +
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
    var head = ["slug", "name", "category", "tier", "rank", "implied_value_usd", "tvl_usd", "change_7d", "launch_odds", "verdict", "net_per_hour", "drop_per_hour", "p25_usd", "p75_usd", "rank_low", "rank_high", "refit_p25_usd", "refit_p75_usd"];
    var lines = [head.join(",")].concat(rows.map(function (row) {
      return [row.slug, row.name, row.category, row.tier, row.rank, row.value, row.tvl, row.change == null ? "" : row.change, row.odds, row.econ.verdict, row.econ.net_per_hour, row.econ.drop_per_hour, row.low, row.high, row.rankLow, row.rankHigh, row.bandP25, row.bandP75]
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
  renderNeverFarm();
  renderHonesty();
  renderModel();
  render();
})();
