const $ = (id) => document.getElementById(id);

function send(msg) {
  return new Promise((resolve) => chrome.runtime.sendMessage(msg, resolve));
}

function mins(seconds) {
  if (seconds < 60) return `${seconds}s`;
  const m = Math.round(seconds / 60);
  return m < 60 ? `${m}m` : `${Math.floor(m / 60)}h ${m % 60}m`;
}

async function render() {
  const state = await send({ type: "GET_STATE" });
  const day = await send({ type: "GET_DAY" });

  $("pause").textContent = state.paused ? "Paused — resume" : "Pause";
  $("blocklist").value = (state.blocklist ?? []).join("\n");

  const pages = day.pages ?? [];
  const total = pages.reduce((n, p) => n + (p.activeSeconds ?? 0), 0);
  $("total").textContent = pages.length
    ? `${pages.length} pages · ${mins(total)} focused today`
    : "Nothing recorded yet today";

  $("list").innerHTML = pages.length
    ? pages
        .map((p) => {
          const marks = [];
          if (p.selections?.length) marks.push(`${p.selections.length} highlighted`);
          if (p.queries?.length) marks.push(`${p.queries.length} searched`);
          if (p.clicks?.length) marks.push(`${p.clicks.length} clicks`);
          return `
        <div class="row">
          <div class="mins">${mins(p.activeSeconds ?? 0)}</div>
          <div style="min-width:0">
            <div class="t" title="${escapeHtml(p.title)}">${escapeHtml(p.title)}</div>
            <div class="h">${escapeHtml(p.archetype ?? "page")} · ${escapeHtml(p.host)}${
              marks.length ? " · " + escapeHtml(marks.join(", ")) : ""
            }</div>
          </div>
        </div>`;
        })
        .join("")
    : `<div class="empty">Browse for a bit and come back.<br/>Idle time and quick glances are ignored.</div>`;
}

function escapeHtml(s) {
  return String(s ?? "").replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c],
  );
}

$("pause").onclick = async () => {
  const state = await send({ type: "GET_STATE" });
  await send({ type: "SET_PAUSED", paused: !state.paused });
  render();
};

$("clear").onclick = async () => {
  if (!confirm("Delete everything recorded today?")) return;
  await send({ type: "CLEAR_DAY" });
  render();
};

$("saveBlock").onclick = async () => {
  const list = $("blocklist")
    .value.split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
  await send({ type: "SET_BLOCKLIST", blocklist: list });
  $("saveBlock").textContent = "Saved";
  setTimeout(() => ($("saveBlock").textContent = "Save list"), 1200);
};

$("open").onclick = async () => {
  const { appUrl } = await chrome.storage.local.get("appUrl");
  chrome.tabs.create({ url: (appUrl ?? "http://localhost:3000") + "/tonight" });
};

render();
