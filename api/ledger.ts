import type { VercelRequest, VercelResponse } from "@vercel/node";

type LedgerItem = {
  id: string;
  kind: "quote" | "invoice";
  name: string;
  address: string;
  trackers: number;
  currency: string;
  rate: number;
  unitPriceUsd: number;
  createdAt: string;
  seal: string;
};

const ADMIN_HASH =
  process.env.ADMIN_CREDENTIAL_HASH || "7f0d555253b5b0dce93a99a4034d2f499e494b55313346b601a86a32fd96d678";
const TOKEN = process.env.GITHUB_TOKEN || "";
const REPO = process.env.GITHUB_REPO || "devMunyaradziMatindike/mufudzi";
const PATH = "data/quote-ledger.json";
const BRANCH = process.env.GITHUB_BRANCH || "main";

function unauthorized(res: VercelResponse) {
  return res.status(401).json({ error: "Unauthorized" });
}

function isAuthed(req: VercelRequest) {
  const header = String(req.headers["x-mufudzi-auth"] || "");
  return header.length > 0 && header === ADMIN_HASH;
}

async function githubFile(): Promise<{ items: LedgerItem[]; sha: string | null }> {
  const url = `https://api.github.com/repos/${REPO}/contents/${PATH}?ref=${encodeURIComponent(BRANCH)}`;
  const response = await fetch(url, {
    headers: {
      Accept: "application/vnd.github+json",
      Authorization: `Bearer ${TOKEN}`,
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "mufudzi-ledger",
    },
  });

  if (response.status === 404) return { items: [], sha: null };
  if (!response.ok) throw new Error(`GitHub read failed (${response.status})`);

  const body = (await response.json()) as { content?: string; encoding?: string; sha?: string };
  const raw = Buffer.from(body.content || "", (body.encoding as BufferEncoding) || "base64").toString("utf8");
  const parsed = JSON.parse(raw || "[]") as LedgerItem[];
  return { items: Array.isArray(parsed) ? parsed : [], sha: body.sha || null };
}

async function githubWrite(items: LedgerItem[], sha: string | null, message: string) {
  const content = Buffer.from(`${JSON.stringify(items, null, 2)}\n`, "utf8").toString("base64");
  const response = await fetch(`https://api.github.com/repos/${REPO}/contents/${PATH}`, {
    method: "PUT",
    headers: {
      Accept: "application/vnd.github+json",
      Authorization: `Bearer ${TOKEN}`,
      "Content-Type": "application/json",
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "mufudzi-ledger",
    },
    body: JSON.stringify({
      message,
      content,
      branch: BRANCH,
      ...(sha ? { sha } : {}),
    }),
  });
  if (!response.ok) {
    const text = await response.text();
    throw new Error(`GitHub write failed (${response.status}): ${text}`);
  }
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method === "DELETE" || req.method === "PUT" || req.method === "PATCH") {
    return res.status(405).json({ error: "Ledger records are sealed and cannot be changed or deleted." });
  }

  if (!isAuthed(req)) return unauthorized(res);

  if (!TOKEN) {
    return res.status(503).json({ error: "Shared ledger is not configured (missing GITHUB_TOKEN)." });
  }

  try {
    if (req.method === "GET") {
      const { items } = await githubFile();
      return res.status(200).json({ items });
    }

    if (req.method === "POST") {
      const item = req.body as LedgerItem;
      if (
        !item ||
        typeof item.id !== "string" ||
        (item.kind !== "quote" && item.kind !== "invoice") ||
        typeof item.name !== "string" ||
        typeof item.address !== "string" ||
        typeof item.trackers !== "number" ||
        typeof item.currency !== "string" ||
        typeof item.rate !== "number" ||
        typeof item.unitPriceUsd !== "number" ||
        typeof item.createdAt !== "string" ||
        typeof item.seal !== "string"
      ) {
        return res.status(400).json({ error: "Invalid ledger item." });
      }

      const { items, sha } = await githubFile();
      if (items.some((existing) => existing.id === item.id || existing.seal === item.seal)) {
        return res.status(200).json({ item, items });
      }

      const next = [item, ...items];
      await githubWrite(next, sha, `Seal ${item.kind} ${item.id}`);
      return res.status(201).json({ item, items: next });
    }

    return res.status(405).json({ error: "Method not allowed" });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Ledger error";
    return res.status(500).json({ error: message });
  }
}
