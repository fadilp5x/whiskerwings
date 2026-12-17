import { MongoClient, type Db } from "mongodb";

/** One connection per warm serverless instance. MONGODB_URI is set in the Vercel project settings, never in the repo. */
let client: MongoClient | null = null;

export async function db(): Promise<Db> {
  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error("MONGODB_URI is not set");
  if (!client) client = new MongoClient(uri, { maxPoolSize: 5, serverSelectionTimeoutMS: 6000 });
  await client.connect();
  return client.db(process.env.MONGODB_DB || "whiskerwings");
}

export const cleanId = (v: unknown): string | null =>
  typeof v === "string" && /^[A-Za-z0-9_-]{8,64}$/.test(v) ? v : null;

export const cleanName = (v: unknown): string =>
  (typeof v === "string" ? v : "Pilot").replace(/[^\p{L}\p{N} ._'-]/gu, "").trim().slice(0, 20) || "Pilot";
