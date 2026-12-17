import type { VercelRequest, VercelResponse } from "@vercel/node";
import { cleanId, cleanName, db } from "./_db.js";

const num = (v: unknown, max: number) => (typeof v === "number" && Number.isFinite(v) ? Math.max(0, Math.min(max, Math.floor(v))) : 0);
const tag = (v: unknown) => (typeof v === "string" ? v.replace(/[^a-z0-9_-]/gi, "").slice(0, 24) : "");

/** GET /api/scores -> { scores: top 20 }.  POST /api/scores { playerId, name, realm, mode, score, wave, kills }.
 *  Scores come from the browser, so this board is for fun, not for prizes: it can be faked. */
export default async function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader("Cache-Control", "no-store");
  try {
    const col = (await db()).collection("scores");
    if (req.method === "GET") {
      const rows = await col.find({}, { projection: { _id: 0, name: 1, realm: 1, mode: 1, score: 1, wave: 1, kills: 1, at: 1 } }).sort({ score: -1 }).limit(20).toArray();
      return res.status(200).json({ scores: rows.map((r, i) => ({ id: i + 1, ...r })) });
    }
    if (req.method === "POST") {
      const b = typeof req.body === "string" ? JSON.parse(req.body) : req.body;
      const playerId = cleanId(b?.playerId);
      if (!playerId) return res.status(400).json({ error: "bad request" });
      const score = num(b.score, 5_000_000);
      if (score <= 0) return res.status(400).json({ error: "bad score" });
      const key = { playerId, realm: tag(b.realm), mode: tag(b.mode) };
      const prev = await col.findOne(key, { projection: { score: 1 } });
      if (!prev || score > prev.score)
        await col.updateOne(key, { $set: { name: cleanName(b.name), score, wave: num(b.wave, 999), kills: num(b.kills, 99999), at: new Date() } }, { upsert: true });
      return res.status(200).json({ ok: true });
    }
    res.setHeader("Allow", "GET, POST");
    return res.status(405).json({ error: "method not allowed" });
  } catch {
    return res.status(500).json({ error: "server error" });
  }
}
