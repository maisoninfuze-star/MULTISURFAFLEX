/* Receives the quote form and stores it.
 *
 * There is no CRM behind this any more, so the blob write IS the lead.
 * It is the only copy, and a failed write has to fail the request so the
 * visitor is told to phone instead of being thanked for nothing.
 */
const { put } = require("@vercel/blob");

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

  res.status(200).json({ok:true, stored:true});
};
