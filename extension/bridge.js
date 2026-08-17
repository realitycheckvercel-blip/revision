/**
 * Runs only on the Revison app's own pages. Relays a fixed set of requests from
 * the page to the extension and posts the reply back, tagged with the request
 * id so several can be in flight at once.
 *
 * The page cannot reach extension storage itself — this allowlist is the whole
 * surface between them.
 */

const ALLOWED = new Set([
  "GET_DAY",
  "GET_STATE",
  "SET_PAUSED",
  "SET_BLOCKLIST",
  "CLEAR_DAY",
]);

function reply(id, ok, data, error) {
  window.postMessage(
    { source: "revison-extension", id, ok, data: data ?? null, error: error ?? null },
    window.location.origin,
  );
}

window.addEventListener("message", (event) => {
  if (event.source !== window) return;

  const msg = event.data;
  if (!msg || msg.source !== "revison-page" || !msg.id) return;
  if (!ALLOWED.has(msg.type)) return;

  const outgoing = { type: msg.type };
  if (msg.date !== undefined) outgoing.date = msg.date;
  if (msg.paused !== undefined) outgoing.paused = msg.paused;
  if (Array.isArray(msg.blocklist)) outgoing.blocklist = msg.blocklist;

  try {
    chrome.runtime.sendMessage(outgoing, (res) => {
      if (chrome.runtime.lastError) {
        return reply(msg.id, false, null, chrome.runtime.lastError.message);
      }
      if (!res?.ok) return reply(msg.id, false, null, res?.error ?? "Request failed.");
      reply(msg.id, true, res);
    });
  } catch (e) {
    reply(msg.id, false, null, String(e));
  }
});
