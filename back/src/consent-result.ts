import { Express, Response } from "express";
import { currentUser, DEFAULT_USER } from "./prisma";
import { handler } from "./portfolio";

// Consent screens (Gmail, Open Banking) open in a small popup window. The provider sends that window back to our
// callback, which stores the outcome here under the one-time state and closes itself; the app, which knows the
// state, polls GET /api/v2/consent/:state and shows the outcome in its own dialog instead of a lone tab.
// A ping by postMessage only makes the app ask sooner; it carries no data (the opener may be cut by the provider).

export type ConsentResult = { ok: boolean; title: string; text: string };

const results = new Map<string, ConsentResult & { user: string; at: number }>();
const TTL = 30 * 60_000;

/** Saves the outcome for the app and answers the popup with a short page that closes itself. */
export function finishConsent(res: Response, state: string, user: string | null, r: ConsentResult, backLink?: { href: string; label: string }): void {
  const now = Date.now();
  for (const [k, v] of results) if (now - v.at > TTL) results.delete(k);
  if (user && state) results.set(state, { ...r, user, at: now });
  const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]!));
  // title and text may hold HTML built by the caller (already escaped there); the link is ours.
  const link = backLink ? `<p><a style="color:#a5b4fc" href="${esc(backLink.href)}">${esc(backLink.label)}</a></p>` : "";
  res.send(`<!doctype html><meta charset="utf-8"><title>${esc(r.title.replace(/<[^>]+>/g, ""))}</title>
    <body style="font-family:system-ui;padding:32px;background:#111;color:#eee;max-width:560px">
    <h2>${r.title}</h2><p>${r.text}</p><p id="hint" style="color:#999">Esta ventana se cierra sola; el resultado aparece en la app.</p>${link}
    <script>
      try { if (window.opener) window.opener.postMessage({ finanzasConsent: true }, "*"); } catch (e) {}
      setTimeout(function () { window.close(); }, 600);
      setTimeout(function () { document.getElementById("hint").textContent = "Ya puedes cerrar esta ventana."; }, 1500);
    </script></body>`);
}

export function registerConsentRoutes(app: Express): void {
  // Answered once: the app shows it and forgets it. Only the user who started the consent sees it.
  app.get("/api/v2/consent/:state", handler(async (req, res) => {
    const user = currentUser() ?? DEFAULT_USER;
    const r = results.get(String(req.params.state));
    if (!r || r.user !== user) return void res.json({ done: false });
    results.delete(String(req.params.state));
    res.json({ done: true, ok: r.ok, title: plain(r.title), text: plain(r.text.replace(/<br>/g, "\n")) });
  }));
}

const plain = (html: string) =>
  html.replace(/<[^>]+>/g, "").replace(/[ \t]*\n[ \t]*/g, "\n").replace(/[ \t]+/g, " ").trim()
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&amp;/g, "&");
