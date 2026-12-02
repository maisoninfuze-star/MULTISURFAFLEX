/* Receives the quote form and stores it.
 *
 * There is no CRM behind this any more, so the blob write IS the lead.
 * It is the only copy, and a failed write has to fail the request so the
 * visitor is told to phone instead of being thanked for nothing.
 */
const { put } = require("@vercel/blob");
const nodemailer = require("nodemailer");

const ADMIN_URL = "https://www.multisurfaflex.com/admin.html";

function esc(v){
  return String(v == null ? "" : v)
    .replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;");
}

/* Emails the owner. Best-effort by design: the lead is already saved before
 * this runs, so a mail failure must never fail the submission. */
async function notify(rec){
  const user = process.env.GMAIL_USER;
  const pass = process.env.GMAIL_APP_PASSWORD;
  const to   = process.env.NOTIFY_TO || user;
  if (!user || !pass){ console.warn("notify skipped: GMAIL_USER / GMAIL_APP_PASSWORD not set"); return false; }

  const rows = [
    ["T\u00e9l\u00e9phone", rec.phone],
    ["Courriel",   rec.email],
    ["Ville",      rec.city],
    ["Langue",     rec.language],
    ["Service",    rec.application],
    ["Superficie", rec.area_sqft ? rec.area_sqft + " pi\u00b2" : ""],
    ["Couleur",    rec.colour]
  ].filter(function(r){ return r[1]; });

  const html =
    '<div style="font-family:-apple-system,Segoe UI,Roboto,sans-serif;font-size:15px;color:#0F2437;line-height:1.5">'
    + '<p style="margin:0 0 4px;font-size:13px;color:#77889A">Nouvelle demande de soumission</p>'
    + '<h2 style="margin:0 0 14px;font-size:21px">' + esc(rec.name) + '</h2>'
    + (rec.phone
        ? '<p style="margin:0 0 16px"><a href="tel:' + esc(String(rec.phone).replace(/[^0-9+]/g,""))
          + '" style="display:inline-block;background:#005187;color:#fff;text-decoration:none;'
          + 'padding:12px 20px;border-radius:4px;font-weight:600">Appeler ' + esc(rec.phone) + '</a></p>'
        : "")
    + '<table cellpadding="0" cellspacing="0" style="border-collapse:collapse;margin:0 0 16px">'
    + rows.map(function(r){
        return '<tr><td style="padding:4px 18px 4px 0;color:#77889A;font-size:12px;'
             + 'text-transform:uppercase;letter-spacing:.06em;vertical-align:top">' + esc(r[0]) + '</td>'
             + '<td style="padding:4px 0;font-weight:600">' + esc(r[1]) + '</td></tr>';
      }).join("")
    + '</table>'
    + (rec.notes ? '<p style="margin:0 0 16px;padding:12px 14px;background:#F4F8FB;border-radius:4px;'
                 + 'white-space:pre-wrap">' + esc(rec.notes) + '</p>' : "")
    + '<p style="margin:0;font-size:13px"><a href="' + ADMIN_URL + '" style="color:#0064AD">'
    + 'Voir toutes les demandes \u2192</a></p></div>';

  const text = "Nouvelle demande de soumission\n\n" + rec.name + "\n"
    + rows.map(function(r){ return r[0] + ": " + r[1]; }).join("\n")
    + (rec.notes ? "\n\nNotes:\n" + rec.notes : "")
    + "\n\n" + ADMIN_URL;

  const subject = "Demande \u2014 " + (rec.name || "sans nom")
    + (rec.city ? " \u00b7 " + rec.city : "")
    + (rec.application ? " \u00b7 " + rec.application : "");

  const tx = nodemailer.createTransport({
    service:"gmail", auth:{ user, pass },
    connectionTimeout:8000, greetingTimeout:8000, socketTimeout:8000
  });
  await tx.sendMail({
    from: '"Multisurfaflex \u2014 site web" <' + user + '>',
    to, subject, text, html,
    replyTo: rec.email || undefined
  });
  return true;
}

const FIELDS = ["name","phone","email","city","application","application_key",
                "area_sqft","colour","notes","language","source","page",
                "notify_email","submitted_at"];

function clean(body){
  const out = {};
  for (const k of FIELDS){
    const v = body[k];
    out[k] = typeof v === "string" ? v.slice(0, 2000) : (v == null ? "" : String(v).slice(0,2000));
  }
  return out;
}

module.exports = async function handler(req, res){
  if (req.method !== "POST") { res.status(405).json({error:"method"}); return; }

  let body = req.body;
  if (typeof body === "string") { try { body = JSON.parse(body); } catch(e){ body = {}; } }
  if (!body || typeof body !== "object") body = {};

  /* honeypot: silently accept so a bot learns nothing */
  if (body.website) { res.status(200).json({ok:true}); return; }

  if (!String(body.name||"").trim() || !String(body.phone||"").trim()){
    res.status(400).json({error:"name and phone are required"}); return;
  }

  const rec = clean(body);
  rec.received_at = new Date().toISOString();
  rec.ip_country  = req.headers["x-vercel-ip-country"] || "";

  try {
    /* newest-first ordering for free: blob list is lexicographic by pathname,
       so store a descending timestamp key */
    const inv = (1e13 - Date.now()).toString().padStart(14,"0");
    const rand = Math.random().toString(36).slice(2,8);
    await put("requests/" + inv + "-" + rand + ".json", JSON.stringify(rec, null, 1), {
      access:"private", contentType:"application/json", addRandomSuffix:false
    });
  } catch(e){
    /* the only copy failed to save — say so, so the form shows the phone
       number instead of a false thank-you */
    console.error("blob write failed:", e && e.message);
    res.status(502).json({error:"not stored"}); return;
  }

  /* saved — the lead is safe from here. Mail is a courtesy on top. */
  let notified = false;
  try { notified = await notify(rec); }
  catch(e){ console.error("notify failed:", e && e.message); }

  res.status(200).json({ok:true, stored:true, notified});
};
