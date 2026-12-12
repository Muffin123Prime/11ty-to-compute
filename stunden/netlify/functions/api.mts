import { createHash, timingSafeEqual } from "node:crypto"
import { getStore } from "@netlify/blobs"
import type { Config, Context } from "@netlify/functions"

// Die Seite läuft auch unter GitHub Pages und ruft diese Funktion von dort aus auf
const ORIGINS = ["https://muffin123prime.github.io", "https://stunden-timer.netlify.app"]
const MAX_PHOTO = 4_000_000
const MAX_NOTE = 20_000

const cors = (req: Request) => {
  const origin = req.headers.get("origin") ?? ""
  return {
    "access-control-allow-origin": ORIGINS.includes(origin) ? origin : ORIGINS[0],
    "access-control-allow-headers": "authorization, content-type",
    "access-control-allow-methods": "GET, POST, PUT, DELETE, OPTIONS",
    "access-control-max-age": "86400",
    vary: "origin",
    "cache-control": "no-store",
  }
}

const allowed = (req: Request) => {
  const expected = Netlify.env.get("STUNDEN_KEY_HASH") ?? ""
  const key = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "")
  if (!expected || key.length < 20) return false
  const given = createHash("sha256").update(key).digest()
  const wanted = Buffer.from(expected, "hex")
  return wanted.length === given.length && timingSafeEqual(given, wanted)
}

const ids = (blobs: { key: string }[]) => blobs.map((b) => Number(b.key.slice(2)))

export default async (req: Request, context: Context) => {
  const headers = cors(req)
  const json = (body: unknown, status = 200) => Response.json(body, { status, headers })

  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers })
  if (!allowed(req)) return json({ error: "unauthorized" }, 401)

  // e/<id> Eintrag, p/<id> Foto, x/<id> gelöschter Eintrag (bleibt als Kopie liegen)
  const store = getStore({ name: Netlify.env.get("STUNDEN_STORE") || "stunden", consistency: "strong" })
  const [what, id] = new URL(req.url).pathname.replace(/^\/api\//, "").split("/")
  const validId = /^\d{10,15}$/.test(id ?? "")

  try {
    if (what === "ping" && req.method === "GET") return json({ ok: true })

    if (what === "entries" && !id && req.method === "GET") {
      const [live, gone] = await Promise.all([store.list({ prefix: "e/" }), store.list({ prefix: "x/" })])
      return json({ ids: ids(live.blobs), deleted: ids(gone.blobs) })
    }

    if (what === "entries" && id === "get" && req.method === "POST") {
      const body = await req.json()
      const wanted: unknown[] = Array.isArray(body?.ids) ? body.ids.slice(0, 100) : []
      const found = await Promise.all(
        wanted.filter((n) => Number.isSafeInteger(n)).map((n) => store.get(`e/${n}`, { type: "json" })),
      )
      return json({ entries: found.filter(Boolean) })
    }

    if (what === "entries" && validId && req.method === "PUT") {
      const body = await req.json()
      const { start, end } = body ?? {}
      const note = typeof body?.note === "string" ? body.note.slice(0, MAX_NOTE) : ""
      const photo = typeof body?.photo === "string" ? body.photo : ""
      if (!Number.isFinite(start) || !Number.isFinite(end) || end < start || String(start) !== id) {
        return json({ error: "invalid entry" }, 400)
      }
      if (photo && (!photo.startsWith("data:image/") || photo.length > MAX_PHOTO)) {
        return json({ error: "invalid photo" }, 400)
      }
      if (await store.getMetadata(`x/${id}`)) return json({ error: "deleted" }, 410)
      // Foto zuerst, damit ein Eintrag nie auf ein fehlendes Foto zeigt
      if (photo) await store.set(`p/${id}`, photo)
      await store.setJSON(`e/${id}`, { id: start, start, end, note, hasPhoto: Boolean(photo), saved: Date.now() })
      return json({ ok: true })
    }

    if (what === "entries" && validId && req.method === "DELETE") {
      const entry = await store.get(`e/${id}`, { type: "json" })
      await store.setJSON(`x/${id}`, { ...(entry ?? { id: Number(id) }), deleted: Date.now() })
      await store.delete(`e/${id}`)
      return json({ ok: true })
    }

    if (what === "photos" && validId && req.method === "GET") {
      const photo = await store.get(`p/${id}`)
      return photo ? json({ photo }) : json({ error: "not found" }, 404)
    }

    return json({ error: "not found" }, 404)
  } catch (err) {
    console.error(err)
    return json({ error: "server error" }, 500)
  }
}

export const config: Config = { path: "/api/*" }
