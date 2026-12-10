import { PRICING } from "../data/content";
import { ADMIN_AUTH_PROOF } from "./admin-auth";
import type { DocumentKind, QuoteCurrency, QuoteDetails } from "./quote-pdf";

const HISTORY_KEY = "mufudzi.quote.history.v1";
const MAX_ITEMS = 500;

export type QuoteHistoryItem = {
  id: string;
  kind: DocumentKind;
  name: string;
  address: string;
  trackers: number;
  currency: QuoteCurrency;
  rate: number;
  unitPriceUsd: number;
  createdAt: string;
  /** Integrity stamp — records are sealed and read-only. */
  seal: string;
};

export type LedgerMode = "shared" | "local";

async function sha256Hex(value: string) {
  const data = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export async function makeSeal(input: Omit<QuoteHistoryItem, "seal">) {
  const material = [
    input.id,
    input.kind,
    input.name,
    input.address,
    String(input.trackers),
    input.currency,
    String(input.rate),
    String(input.unitPriceUsd),
    input.createdAt,
  ].join("|");
  return sha256Hex(material);
}

function normalize(item: Partial<QuoteHistoryItem>): QuoteHistoryItem | null {
  if (
    !item ||
    typeof item.id !== "string" ||
    (item.kind !== "quote" && item.kind !== "invoice") ||
    typeof item.name !== "string" ||
    typeof item.address !== "string" ||
    typeof item.trackers !== "number" ||
    typeof item.currency !== "string" ||
    typeof item.rate !== "number" ||
    typeof item.createdAt !== "string"
  ) {
    return null;
  }

  return {
    id: item.id,
    kind: item.kind,
    name: item.name,
    address: item.address,
    trackers: item.trackers,
    currency: item.currency as QuoteCurrency,
    rate: item.rate,
    unitPriceUsd:
      typeof item.unitPriceUsd === "number" && Number.isFinite(item.unitPriceUsd) ? item.unitPriceUsd : PRICING.tracker,
    createdAt: item.createdAt,
    seal: typeof item.seal === "string" && item.seal.length > 0 ? item.seal : "legacy-unsealed",
  };
}

function readLocal(): QuoteHistoryItem[] {
  try {
    const raw = localStorage.getItem(HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as Partial<QuoteHistoryItem>[];
    if (!Array.isArray(parsed)) return [];
    return parsed.map(normalize).filter((item): item is QuoteHistoryItem => item != null);
  } catch {
    return [];
  }
}

function writeLocal(items: QuoteHistoryItem[]) {
  const sealedOnly = items.slice(0, MAX_ITEMS);
  localStorage.setItem(HISTORY_KEY, JSON.stringify(sealedOnly));
}

function mergeLedgers(remote: QuoteHistoryItem[], local: QuoteHistoryItem[]) {
  const map = new Map<string, QuoteHistoryItem>();
  for (const item of [...remote, ...local]) {
    if (!map.has(item.id)) map.set(item.id, item);
  }
  return [...map.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

async function fetchShared(): Promise<QuoteHistoryItem[] | null> {
  try {
    const response = await fetch("/api/ledger", {
      headers: { "x-mufudzi-auth": ADMIN_AUTH_PROOF },
    });
    if (!response.ok) return null;
    const body = (await response.json()) as { items?: Partial<QuoteHistoryItem>[] };
    if (!Array.isArray(body.items)) return null;
    return body.items.map(normalize).filter((item): item is QuoteHistoryItem => item != null);
  } catch {
    return null;
  }
}

export async function listQuoteHistory(): Promise<{ items: QuoteHistoryItem[]; mode: LedgerMode }> {
  const local = readLocal();
  const remote = await fetchShared();
  if (!remote) {
    return { items: local.sort((a, b) => b.createdAt.localeCompare(a.createdAt)), mode: "local" };
  }
  const merged = mergeLedgers(remote, local);
  writeLocal(merged);
  return { items: merged, mode: "shared" };
}

export async function saveQuoteHistory(details: QuoteDetails): Promise<{ item: QuoteHistoryItem; mode: LedgerMode }> {
  const issued = details.issued ?? new Date();
  const base: Omit<QuoteHistoryItem, "seal"> = {
    id: crypto.randomUUID(),
    kind: details.kind ?? "quote",
    name: details.name.trim(),
    address: details.address.trim(),
    trackers: details.trackers,
    currency: details.currency,
    rate: details.rate,
    unitPriceUsd:
      typeof details.unitPriceUsd === "number" && Number.isFinite(details.unitPriceUsd)
        ? details.unitPriceUsd
        : PRICING.tracker,
    createdAt: issued.toISOString(),
  };
  const item: QuoteHistoryItem = { ...base, seal: await makeSeal(base) };

  const local = [item, ...readLocal().filter((x) => x.id !== item.id)];
  writeLocal(local);

  try {
    const response = await fetch("/api/ledger", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-mufudzi-auth": ADMIN_AUTH_PROOF,
      },
      body: JSON.stringify(item),
    });
    if (!response.ok) return { item, mode: "local" };
    const body = (await response.json()) as { items?: Partial<QuoteHistoryItem>[] };
    if (Array.isArray(body.items)) {
      const remote = body.items.map(normalize).filter((x): x is QuoteHistoryItem => x != null);
      writeLocal(mergeLedgers(remote, local));
    }
    return { item, mode: "shared" };
  } catch {
    return { item, mode: "local" };
  }
}

export function historyToDetails(item: QuoteHistoryItem): QuoteDetails {
  return {
    name: item.name,
    address: item.address,
    trackers: item.trackers,
    currency: item.currency,
    rate: item.rate,
    unitPriceUsd: item.unitPriceUsd,
    kind: item.kind,
    issued: new Date(item.createdAt),
  };
}

export function shortSeal(seal: string) {
  return seal.slice(0, 12);
}
