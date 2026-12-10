import { PRICING } from "../data/content";
import type { DocumentKind, QuoteCurrency, QuoteDetails } from "./quote-pdf";

const HISTORY_KEY = "mufudzi.quote.history.v1";
const MAX_ITEMS = 200;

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
};

function readRaw(): QuoteHistoryItem[] {
  try {
    const raw = localStorage.getItem(HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as Partial<QuoteHistoryItem>[];
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item) =>
          item &&
          typeof item.id === "string" &&
          (item.kind === "quote" || item.kind === "invoice") &&
          typeof item.name === "string" &&
          typeof item.address === "string" &&
          typeof item.trackers === "number" &&
          typeof item.currency === "string" &&
          typeof item.rate === "number" &&
          typeof item.createdAt === "string",
      )
      .map((item) => ({
        id: item.id!,
        kind: item.kind!,
        name: item.name!,
        address: item.address!,
        trackers: item.trackers!,
        currency: item.currency as QuoteCurrency,
        rate: item.rate!,
        unitPriceUsd:
          typeof item.unitPriceUsd === "number" && Number.isFinite(item.unitPriceUsd) ? item.unitPriceUsd : PRICING.tracker,
        createdAt: item.createdAt!,
      }));
  } catch {
    return [];
  }
}

function writeRaw(items: QuoteHistoryItem[]) {
  localStorage.setItem(HISTORY_KEY, JSON.stringify(items.slice(0, MAX_ITEMS)));
}

export function listQuoteHistory(): QuoteHistoryItem[] {
  return readRaw().sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function saveQuoteHistory(details: QuoteDetails): QuoteHistoryItem {
  const issued = details.issued ?? new Date();
  const item: QuoteHistoryItem = {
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
  const next = [item, ...readRaw().filter((x) => x.id !== item.id)];
  writeRaw(next);
  return item;
}

export function deleteQuoteHistory(id: string) {
  writeRaw(readRaw().filter((item) => item.id !== id));
}

export function clearQuoteHistory() {
  localStorage.removeItem(HISTORY_KEY);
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
