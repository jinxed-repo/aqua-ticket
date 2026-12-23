// Aqua Ticket voice server: a Cloudflare Worker that turns one short reply into speech with ElevenLabs.
// It exists so the ElevenLabs key stays private: the app on GitHub Pages is public, so a key inside it could be copied.
//
// Set these in Cloudflare (Worker → Settings → Variables and Secrets):
//   ELEVENLABS_API_KEY   Secret. The ElevenLabs API key. Never put it in this file or in the app.
//   VOICE_ID             Text, optional. The ElevenLabs voice to use; DEFAULT_VOICE below is used when it is not set.
//   ALLOWED_ORIGINS      Text, optional. Comma-separated pages that may use this server; DEFAULT_ORIGINS when not set.
//
// The app sends POST with a JSON body {"text": "..."} and gets back MP3 audio.
// On an ElevenLabs refusal it answers 502 with {"error": <status>, "detail": "..."} so the app can show why.

const DEFAULT_VOICE = "JBFqnCBsd6RMkjVDRZzb";      // a stock ElevenLabs voice; replace it with VOICE_ID
const DEFAULT_ORIGINS = "https://jinxed-repo.github.io";
const MODEL = "eleven_flash_v2_5";                  // the fast model, so a reply starts quickly
const MAX_CHARS = 300;                              // app replies are short; this caps what a stranger could spend

export default {
  async fetch(req, env) {
    const origin = req.headers.get("Origin") || "";
    const allowed = (env.ALLOWED_ORIGINS || DEFAULT_ORIGINS).split(",").map(s => s.trim()).filter(Boolean);
    const ok = allowed.includes(origin);
    const cors = ok ? {
      "Access-Control-Allow-Origin": origin,
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
      "Access-Control-Max-Age": "86400",
      "Vary": "Origin",
    } : { "Vary": "Origin" };
    const reply = (status, body, type = "text/plain; charset=utf-8") =>
      new Response(body, { status, headers: { ...cors, "Content-Type": type, "Cache-Control": "no-store" } });

    if (req.method === "OPTIONS") return new Response(null, { status: ok ? 204 : 403, headers: cors });
    if (!ok) return reply(403, "This page is not allowed to use the voice.");
    if (req.method !== "POST") return reply(405, "Use POST.");
    if (!env.ELEVENLABS_API_KEY) return reply(503, JSON.stringify({ error: "no-key", detail: "ELEVENLABS_API_KEY is not set" }), "application/json");

    let text = "";
    try { text = String((await req.json()).text || "").replace(/\s+/g, " ").trim(); } catch {}
    if (!text) return reply(400, "No text.");
    if (text.length > MAX_CHARS) return reply(413, "Text too long.");

    const voice = (env.VOICE_ID || DEFAULT_VOICE).trim();
    const up = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voice)}?output_format=mp3_44100_64`, {
      method: "POST",
      headers: { "xi-api-key": env.ELEVENLABS_API_KEY, "Content-Type": "application/json", "Accept": "audio/mpeg" },
      body: JSON.stringify({ text, model_id: MODEL }),
    });
    if (!up.ok) {
      let detail = "";
      try { const j = await up.json(); detail = (j.detail && (j.detail.status || j.detail.message)) || JSON.stringify(j).slice(0, 200); } catch {}
      return reply(502, JSON.stringify({ error: up.status, detail }), "application/json");
    }
    return new Response(up.body, { status: 200, headers: { ...cors, "Content-Type": "audio/mpeg", "Cache-Control": "no-store" } });
  },
};
