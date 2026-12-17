import type { VercelRequest, VercelResponse } from "@vercel/node";
import { cleanId, cleanName, db } from "./_db.js";

const KINDS = new Set(["profile", "race"]);
const MAX_BYTES = 60_000;

/** GET /api/save?playerId=..&kind=profile|race  ->  { data }
 *  PUT /api/save  { playerId, kind?, name?, data }  ->  { ok } */
export default async function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader("Cache-Control", "no-store");
  try {
    const col = (await db()).collection("saves");
    if (req.method === "GET") {
      const playerId = cleanId(req.query.playerId);
      const kind = String(req.query.kind || "profile");
      if (!playerId || !KINDS.has(kind)) return res.status(400).json({ error: "bad request" });
      const doc = await col.findOne({ playerId, kind }, { projection: { _id: 0, data: 1 } });
      return res.status(200).json({ data: doc?.data ?? null });
    }
    if (req.method === "PUT") {
      const body = typeof req.body === "string" ? JSON.parse(req.body) : req.body;
      const playerId = cleanId(body?.playerId);
      const kind = String(body?.kind || "profile");
      if (!playerId || !KINDS.has(kind) || typeof body?.data !== "object" || body.data === null) return res.status(400).json({ error: "bad request" });
      if (JSON.stringify(body.data).length > MAX_BYTES) return res.status(413).json({ error: "too large" });
      await col.updateOne(
        { playerId, kind },
        { $set: { data: body.data, name: cleanName(body.name), updatedAt: new Date() }, $setOnInsert: { createdAt: new Date() } },
        { upsert: true },
      );
      return res.status(200).json({ ok: true });
    }
    res.setHeader("Allow", "GET, PUT");
    return res.status(405).json({ error: "method not allowed" });
  } catch {
    return res.status(500).json({ error: "server error" });
  }
}
