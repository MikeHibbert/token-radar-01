(function () {
  "use strict";

  var DATA = window.RADAR;
  if (!DATA || !Array.isArray(DATA.rows)) return;

  var rows = DATA.rows.map(function (raw, index) {
    return {
      slug: String(raw[0]),
      name: String(raw[1]),
      category: raw[2] ? String(raw[2]) : "",
      chains: raw[3] ? String(raw[3]).split("|").filter(Boolean) : [],
      tvl: Number(raw[4]),
      change: raw[5] === null ? null : Number(raw[5]),
      mcap: raw[6] === null ? null : Number(raw[6]),
      listed: raw[7] === null ? null : String(raw[7]),
      hasToken: Boolean(raw[8]),
      value: Number(raw[9]),
      symbol: raw[10] === null ? null : String(raw[10]),
      rank: index + 1
    };
  });

  var watchSet = new Set(DATA.watchlist || []);
  var bySlug = new Map(rows.map(function (row) { return [row.slug, row]; }));
  var maxValue = rows.length > 0 ? rows[0].value : 1;
  var state = {
    q: "",
    status: "all",
    category: "all",
    watch: false,
    sort: "rank",
    selected: null,
    detailOnly: false
  };

  var board = document.getElementById("board");
  var detail = document.getElementById("detail");
  var count = document.getElementById("count");
  var empty = document.getElementById("empty");
  var search = document.getElementById("search");
  var status = document.getElementById("status");
  var category = document.getElementById("category");
  var watch = document.getElementById("watch");
  var sort = document.getElementById("sort");
  var reset = document.getElementById("reset");
  var footerDate = document.getElementById("footer-date");
  var snapshotMeta = document.getElementById("snapshot-meta");

  function esc(value) {
    return String(value).replace(/[&<>"']/g, function (character) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[character];
    });
  }

  function fmt(value) {
    if (!Number.isFinite(value)) return "—";
    var absolute = Math.abs(value);
    if (absolute >= 1e9) return "$" + (value / 1e9).toFixed(2) + "B";
    if (absolute >= 1e6) return "$" + (value / 1e6).toFixed(2) + "M";
    if (absolute >= 1e3) return "$" + Math.round(value).toLocaleString("en-US");
    return "$" + Math.round(value);
  }

  function pct(value) {
    if (value === null || !Number.isFinite(value)) return "—";
    return (value >= 0 ? "+" : "") + value.toFixed(2) + "%";
  }

  function ageYears(row) {
    if (!row.listed) return 0;
    var listed = Date.parse(row.listed + "T00:00:00Z");
    var asOf = Date.parse(DATA.as_of + "T00:00:00Z");
    if (!Number.isFinite(listed) || !Number.isFinite(asOf)) return 0;
    return Math.max(0, Math.min(15, (asOf - listed) / (365.25 * 86400000)));
  }

  function momentum(change) {
    if (change === null || !Number.isFinite(change)) return 1;
    var bounded = Math.max(-80, Math.min(80, change));
    return 1 + 0.55 * Math.tanh(bounded / 18);
  }

  function ageFactor(years) {
    return 1 + 0.09 * Math.min(years, 8);
  }

  function plan(row) {
    var categoryName = row.category || "protocol";
    var chains = row.chains.length > 0 ? row.chains.slice(0, 2).join(", ") : "its main chain";
    var tvl = fmt(row.tvl);
    var change = row.change === null
      ? "no 7-day print"
      : (row.change >= 0 ? "+" : "") + row.change.toFixed(2) + "% over 7 days";
    var listed = row.listed || "an unrecorded first-seen date";
    var years = ageYears(row);
    var age = years < 0.08
      ? "under a month"
      : years < 1
        ? Math.max(1, Math.round(years * 12)) + " months"
        : years.toFixed(1) + " years";
    var testSize = Math.max(25, Math.min(500, Math.round(row.tvl / 250000) * 5));
    var gasBand = row.chains.indexOf("Ethereum") >= 0 ? "$8–$25" : "$1–$6";
    var mcap = row.mcap === null ? "no recorded market cap" : fmt(row.mcap);
    var exitFloor = fmt(Math.max(1000000, Math.round(row.tvl * 0.6)));
    var steps = [
      "Open " + row.name + "'s " + categoryName + " app on " + chains + " and read the deposit, withdrawal and fee terms before connecting a wallet. Cost: $0; time: 15–20 minutes.",
      "Fund a " + fmt(testSize) + " test position in the deposit asset and keep a separate " + gasBand + " gas budget; use a fresh wallet so this farm stays isolated. Cost: " + fmt(testSize) + " plus gas; time: 20–40 minutes.",
      "Make the deposit, save the pool or contract address, then withdraw a small amount to prove the exit path works. Cost: under $10 in fees; time: 15–30 minutes.",
      row.hasToken
        ? "The token already trades" + (row.symbol === null ? "" : " as " + row.symbol) + "; compare its " + mcap + " market cap with " + tvl + " TVL and size the farm around emissions and unlock dates. Cost: $0; time: 10 minutes."
        : "No token is recorded after " + age + " on the " + listed + " record; log the " + change + " move and set a weekly check for points, governance or launch posts. Cost: $0; time: 5 minutes a week.",
      "Keep the position below 10% of the test budget, review the " + change + " trend each Friday, and exit if TVL falls under " + exitFloor + ". Cost: $0; time: 10 minutes a week."
    ];
    return steps.map(function (step) { return step.trim(); });
  }

  function readQuery() {
    var params = new URLSearchParams(window.location.search);
    if (params.get("q")) state.q = params.get("q");
    var requestedStatus = params.get("status");
    if (requestedStatus === "pre" || requestedStatus === "live" || requestedStatus === "all") state.status = requestedStatus;
    if (params.get("category")) state.category = params.get("category");
    if (params.get("watch") === "1") state.watch = true;
    if (params.get("slug")) state.selected = params.get("slug");
    if (params.get("view") === "detail") state.detailOnly = true;
  }

  function syncQuery() {
    var params = new URLSearchParams();
    if (state.q) params.set("q", state.q);
    if (state.status !== "all") params.set("status", state.status);
    if (state.category !== "all") params.set("category", state.category);
    if (state.watch) params.set("watch", "1");
    if (state.selected) params.set("slug", state.selected);
    if (state.detailOnly) params.set("view", "detail");
    var query = params.toString();
    try {
      window.history.replaceState(null, "", query ? "?" + query : window.location.pathname);
    } catch (error) {
      /* file:// pages may refuse history writes; the page state still works */
    }
  }

  function populateCategories() {
    var seen = new Set();
    var names = [];
    rows.forEach(function (row) {
      if (!row.category || seen.has(row.category)) return;
      seen.add(row.category);
      names.push(row.category);
    });
    names.sort(function (a, b) { return a.localeCompare(b); });
    names.forEach(function (name) {
      var option = document.createElement("option");
      option.value = name;
      option.textContent = name;
      category.appendChild(option);
    });
  }

  function applyControls() {
    search.value = state.q;
    status.value = state.status;
    category.value = state.category;
    watch.checked = state.watch;
    sort.value = state.sort;
  }

  function filterRows() {
    var q = state.q.trim().toLowerCase();
    return rows.filter(function (row) {
      if (state.status === "pre" && row.hasToken) return false;
      if (state.status === "live" && !row.hasToken) return false;
      if (state.category !== "all" && row.category !== state.category) return false;
      if (state.watch && !watchSet.has(row.slug)) return false;
      if (q) {
        var haystack = (row.name + " " + row.slug + " " + row.category + " " + row.chains.join(" ")).toLowerCase();
        if (haystack.indexOf(q) < 0) return false;
      }
      return true;
    });
  }

  function rowHtml(row) {
    var selected = row.slug === state.selected;
    var width = Math.max(2, Math.round((row.value / maxValue) * 100));
    var changeClass = row.change === null ? "" : row.change > 0 ? "up" : row.change < 0 ? "down" : "";
    var badges = '<span class="badge ' + (row.hasToken ? "live" : "pre") + '">' + (row.hasToken ? "token live" : "no token") + "</span>";
    if (watchSet.has(row.slug)) badges += '<span class="badge watch">watch</span>';
    var chains = row.chains.slice(0, 2).join(", ");
    return '<li class="row' + (selected ? " is-selected" : "") + '">' +
      '<button type="button" class="row-button" data-slug="' + esc(row.slug) + '">' +
        '<span class="rank">' + String(row.rank).padStart(3, "0") + "</span>" +
        '<span class="identity"><strong>' + esc(row.name) + badges + "</strong><small>" + esc(row.category || "Uncategorised") + " · " + esc(chains) + "</small></span>" +
        '<span class="tvl">' + fmt(row.tvl) + "</span>" +
        '<span class="change ' + changeClass + '">' + pct(row.change) + "</span>" +
        '<span class="value"><span class="value-fill" style="--w:' + width + '%"></span><b>' + fmt(row.value) + "</b></span>" +
      "</button></li>";
  }

  function detailHtml(row) {
    if (!row) {
      return '<div class="detail-empty">Select a protocol on the board to see its model inputs, token status and farm plan.</div>';
    }
    var years = ageYears(row);
    var steps = plan(row);
    var changeClass = row.change === null ? "" : row.change > 0 ? "up" : row.change < 0 ? "down" : "";
    var tokenText = row.hasToken ? (row.symbol === null ? "trading" : row.symbol) : "not yet";
    var mcapText = row.mcap === null ? "—" : fmt(row.mcap);
    var listedText = row.listed === null ? "unknown" : row.listed;
    var note = row.hasToken
      ? "TVL " + fmt(row.tvl) + " × momentum " + momentum(row.change).toFixed(2) + " × 0.18 launch discount × token-age " + (1 + 0.04 * Math.min(years, 10)).toFixed(2) + ". This row sits below every tokenless row."
      : "TVL " + fmt(row.tvl) + " × momentum " + momentum(row.change).toFixed(2) + " × age " + ageFactor(years).toFixed(2) + ". No token is recorded, so the row is in the tokenless block.";
    var back = state.detailOnly ? '<button class="back" id="back-to-board" type="button">← Back to board</button>' : "";
    return '<article class="detail-card">' +
      back +
      '<div class="detail-top"><span class="rank-badge">#' + row.rank + '</span><span class="badge ' + (row.hasToken ? "live" : "pre") + '">' + (row.hasToken ? "token live" : "no token") + "</span></div>" +
      "<h2>" + esc(row.name) + "</h2>" +
      '<p class="detail-sub">' + esc(row.category || "Uncategorised") + " · " + esc(row.chains.join(", ") || "chain not recorded") + "</p>" +
      '<div class="hero-value"><span>Implied value</span><strong>' + fmt(row.value) + "</strong></div>" +
      '<div class="stat-grid">' +
        "<div><span>TVL</span><b>" + fmt(row.tvl) + "</b></div>" +
        '<div><span>7-day change</span><b class="' + changeClass + '">' + pct(row.change) + "</b></div>" +
        "<div><span>On record</span><b>" + (years < 0.08 ? "under a month" : years < 1 ? Math.max(1, Math.round(years * 12)) + " months" : years.toFixed(1) + " years") + "</b></div>" +
        "<div><span>Token</span><b>" + esc(tokenText) + "</b></div>" +
        "<div><span>Market cap</span><b>" + mcapText + "</b></div>" +
        "<div><span>Listed</span><b>" + esc(listedText) + "</b></div>" +
      "</div>" +
      '<div class="model-note"><p class="eyebrow">Why this rank</p><p>' + esc(note) + "</p></div>" +
      '<div class="farm"><div class="farm-head"><p class="eyebrow">Farm plan</p><span>' + steps.length + " steps</span></div><ol class=\"steps\">" +
        steps.map(function (step, index) {
          return "<li><span>" + (index + 1) + "</span><p>" + esc(step) + "</p></li>";
        }).join("") +
      "</ol></div>" +
      '<p class="detail-foot">Scores are relative, not investment advice. The snapshot is frozen at ' + esc(DATA.as_of) + ".</p>" +
    "</article>";
  }

  // The sort half of the page: the ranked board is a view over the data, so any
  // control that reorders it must run inside render(), after filterRows() and
  // before board.innerHTML. "rank" leaves the board as shipped; the other keys
  // reorder it in place while each row keeps its model rank badge.
  function sortRows(filtered) {
    if (state.sort === "tvl") return filtered.sort(function (a, b) { return b.tvl - a.tvl || a.rank - b.rank; });
    if (state.sort === "change") return filtered.sort(function (a, b) { return (b.change === null ? -1e9 : b.change) - (a.change === null ? -1e9 : a.change) || a.rank - b.rank; });
    if (state.sort === "age") return filtered.sort(function (a, b) { return ageYears(b) - ageYears(a) || a.rank - b.rank; });
    if (state.sort === "name") return filtered.sort(function (a, b) { return a.name.localeCompare(b.name); });
    return filtered;
  }

  function render() {
    var filtered = filterRows();
    sortRows(filtered);
    if (!state.selected || !filtered.some(function (row) { return row.slug === state.selected; })) {
      state.selected = filtered.length > 0 ? filtered[0].slug : null;
    }
    document.body.classList.toggle("detail-only", state.detailOnly);
    count.textContent = filtered.length + " of " + rows.length + " protocols";
    empty.hidden = filtered.length !== 0;
    board.innerHTML = filtered.map(rowHtml).join("");
    detail.innerHTML = detailHtml(bySlug.get(state.selected));
  }

  function changeFilter(mutator) {
    mutator();
    state.selected = null;
    state.detailOnly = false;
    syncQuery();
    render();
  }

  search.addEventListener("input", function (event) {
    var value = event.target.value;
    changeFilter(function () { state.q = value; });
  });

  status.addEventListener("change", function (event) {
    var value = event.target.value;
    changeFilter(function () { state.status = value; });
  });

  category.addEventListener("change", function (event) {
    var value = event.target.value;
    changeFilter(function () { state.category = value; });
  });

  watch.addEventListener("change", function (event) {
    var value = event.target.checked;
    changeFilter(function () { state.watch = value; });
  });

  sort.addEventListener("change", function (event) {
    var value = event.target.value;
    changeFilter(function () { state.sort = value; });
  });

  reset.addEventListener("click", function () {
    changeFilter(function () {
      state.q = "";
      state.status = "all";
      state.category = "all";
      state.watch = false;
      state.sort = "rank";
      applyControls();
    });
  });

  board.addEventListener("click", function (event) {
    var button = event.target.closest("[data-slug]");
    if (!button) return;
    state.selected = button.getAttribute("data-slug");
    state.detailOnly = false;
    syncQuery();
    render();
  });

  detail.addEventListener("click", function (event) {
    if (!event.target.closest("#back-to-board")) return;
    state.detailOnly = false;
    syncQuery();
    render();
  });

  readQuery();
  populateCategories();
  if (state.category !== "all" && !Array.from(category.options).some(function (option) { return option.value === state.category; })) {
    state.category = "all";
  }
  applyControls();
  footerDate.textContent = DATA.as_of;
  snapshotMeta.innerHTML = "Snapshot <b>" + esc(DATA.as_of) + "</b><br>Floor <b>" + fmt(DATA.floor_usd) + "</b><br>" + rows.length + " ranked protocols";
  render();
})();
