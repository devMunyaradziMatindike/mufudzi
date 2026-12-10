import { useEffect, useMemo, useState, type FormEvent } from "react";
import { PRICING } from "../data/content";
import { clearAdminSession, isAdminSessionValid, lockRemainingMs, verifyAdminLogin } from "../lib/admin-auth";
import {
  historyToDetails,
  listQuoteHistory,
  saveQuoteHistory,
  shortSeal,
  type LedgerMode,
  type QuoteHistoryItem,
} from "../lib/quote-history";
import {
  QUOTE_CURRENCIES,
  downloadQuote,
  fetchUsdRates,
  money,
  previewQuote,
  rateFor,
  type DocumentKind,
  type QuoteCurrency,
} from "../lib/quote-pdf";

const field =
  "mt-1.5 w-full rounded-xl border border-line bg-white px-3 py-2.5 text-sm font-medium outline-none focus:border-green focus:ring-2 focus:ring-green/20";

function LoginGate({ onSuccess }: { onSuccess: () => void }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [lockMs, setLockMs] = useState(() => lockRemainingMs());

  useEffect(() => {
    if (lockMs <= 0) return;
    const id = window.setInterval(() => setLockMs(lockRemainingMs()), 250);
    return () => window.clearInterval(id);
  }, [lockMs]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      const result = await verifyAdminLogin(email, password);
      if (!result.ok) {
        setError(result.error);
        setLockMs(lockRemainingMs());
        return;
      }
      onSuccess();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex min-h-[100dvh] items-center justify-center bg-surface px-4 py-10">
      <form onSubmit={submit} className="card w-full max-w-[420px] p-6 sm:p-8">
        <p className="eyebrow">Admin</p>
        <h1 className="mt-2 text-2xl font-bold tracking-tight text-ink">Quotations & invoices</h1>
        <p className="mt-2 text-sm leading-relaxed text-grey">Sign in to create documents and open history on this device.</p>

        <label className="mt-6 block text-sm font-semibold text-ink">
          Email
          <input
            required
            type="email"
            autoComplete="username"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className={field}
          />
        </label>
        <label className="mt-4 block text-sm font-semibold text-ink">
          Password
          <input
            required
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className={field}
          />
        </label>

        {error ? <p className="mt-4 text-sm font-medium text-orange">{error}</p> : null}

        <button
          type="submit"
          className="btn btn-green mt-6 w-full justify-center disabled:cursor-not-allowed disabled:opacity-50"
          disabled={busy || lockMs > 0}
        >
          {busy ? "Signing in…" : lockMs > 0 ? `Locked ${Math.ceil(lockMs / 1000)}s` : "Sign in"}
        </button>
        <a href="/" className="mt-4 block text-center text-sm font-semibold text-grey hover:text-ink">
          Back to Mufudzi
        </a>
      </form>
    </div>
  );
}

function Workspace({ onSignOut }: { onSignOut: () => void }) {
  const [kind, setKind] = useState<DocumentKind>("quote");
  const [trackers, setTrackers] = useState("1");
  const [unitPrice, setUnitPrice] = useState(String(PRICING.tracker));
  const [name, setName] = useState("");
  const [address, setAddress] = useState("");
  const [currency, setCurrency] = useState<QuoteCurrency>("USD");
  const [rates, setRates] = useState<Record<string, number> | null | undefined>(undefined);
  const [history, setHistory] = useState<QuoteHistoryItem[]>([]);
  const [ledgerMode, setLedgerMode] = useState<LedgerMode>("local");
  const [historyLoading, setHistoryLoading] = useState(true);
  const [filter, setFilter] = useState<"all" | DocumentKind>("all");
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState("");
  const [activeId, setActiveId] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    fetchUsdRates().then((next) => {
      if (active) setRates(next);
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    setHistoryLoading(true);
    listQuoteHistory().then((result) => {
      if (!active) return;
      setHistory(result.items);
      setLedgerMode(result.mode);
      setHistoryLoading(false);
    });
    return () => {
      active = false;
    };
  }, []);

  const qty = Math.floor(Number(trackers));
  const unitPriceUsd = Number(unitPrice);
  const rate = rateFor(currency, rates ?? null);
  const hardware = rate != null && qty > 0 && Number.isFinite(unitPriceUsd) && unitPriceUsd >= 0 ? qty * unitPriceUsd * rate : null;
  const ready =
    Number.isFinite(qty) &&
    qty > 0 &&
    Number.isFinite(unitPriceUsd) &&
    unitPriceUsd >= 0 &&
    name.trim().length > 0 &&
    address.trim().length > 0 &&
    rate != null;

  const visible = useMemo(
    () => history.filter((item) => (filter === "all" ? true : item.kind === filter)),
    [history, filter],
  );

  const refreshHistory = async () => {
    const result = await listQuoteHistory();
    setHistory(result.items);
    setLedgerMode(result.mode);
  };

  const loadItem = (item: QuoteHistoryItem) => {
    setActiveId(item.id);
    setKind(item.kind);
    setTrackers(String(item.trackers));
    setUnitPrice(String(item.unitPriceUsd));
    setName(item.name);
    setAddress(item.address);
    setCurrency(item.currency);
  };

  const previewItem = async (item: QuoteHistoryItem) => {
    loadItem(item);
    setSaving(true);
    setStatus("");
    try {
      await previewQuote(historyToDetails(item));
      setStatus(`Preview opened for ${item.name}`);
    } catch {
      setStatus("Could not open the PDF preview. Allow pop-ups for this site, then try again.");
    } finally {
      setSaving(false);
    }
  };

  const resetForm = () => {
    setActiveId(null);
    setKind("quote");
    setTrackers("1");
    setUnitPrice(String(PRICING.tracker));
    setName("");
    setAddress("");
    setCurrency("USD");
    setStatus("");
  };

  const generate = async () => {
    if (!ready || rate == null) return;
    setSaving(true);
    setStatus("");
    try {
      const details = {
        name: name.trim(),
        address: address.trim(),
        trackers: qty,
        currency,
        rate,
        unitPriceUsd,
        kind,
        issued: new Date(),
      };
      await downloadQuote(details);
      const saved = await saveQuoteHistory(details);
      setActiveId(saved.item.id);
      await refreshHistory();
      setStatus(
        saved.mode === "shared"
          ? `${kind === "invoice" ? "Invoice" : "Quote"} sealed to the shared ledger (stamp ${shortSeal(saved.item.seal)}).`
          : `${kind === "invoice" ? "Invoice" : "Quote"} sealed on this device (shared ledger offline). Stamp ${shortSeal(saved.item.seal)}.`,
      );
    } catch {
      setStatus("Could not prepare the PDF. Try again.");
    } finally {
      setSaving(false);
    }
  };

  const redownload = async (item: QuoteHistoryItem) => {
    setSaving(true);
    setStatus("");
    try {
      await downloadQuote(historyToDetails(item));
      setStatus(`Downloaded again: ${item.name}`);
    } catch {
      setStatus("Could not prepare the PDF. Try again.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="min-h-[100dvh] bg-surface">
      <header className="border-b border-line bg-white">
        <div className="mx-auto flex max-w-[1100px] flex-wrap items-center justify-between gap-3 px-4 py-4 sm:px-6">
          <div>
            <p className="eyebrow">Mufudzi admin</p>
            <h1 className="text-xl font-bold tracking-tight text-ink sm:text-2xl">Generate quotations & invoices</h1>
          </div>
          <div className="flex flex-wrap gap-2">
            <a href="/" className="btn btn-ghost">
              Site
            </a>
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => {
                clearAdminSession();
                onSignOut();
              }}
            >
              Sign out
            </button>
          </div>
        </div>
      </header>

      <div className="mx-auto grid max-w-[1100px] gap-6 px-4 py-6 sm:px-6 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)]">
        <section className="card p-5 sm:p-7">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-lg font-bold text-ink">New document</h2>
            <button type="button" className="text-sm font-semibold text-green hover:text-green-dark" onClick={resetForm}>
              Clear form
            </button>
          </div>

          <div className="mt-4 grid grid-cols-2 gap-2">
            {(["quote", "invoice"] as const).map((value) => (
              <button
                key={value}
                type="button"
                onClick={() => setKind(value)}
                className={`rounded-xl border px-3 py-3 text-sm font-semibold capitalize transition ${
                  kind === value ? "border-green bg-green-soft text-ink" : "border-line bg-white text-grey hover:border-green"
                }`}
              >
                {value}
              </button>
            ))}
          </div>

          <form
            className="mt-5 space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              void generate();
            }}
          >
            <label className="block text-sm font-semibold text-ink">
              Customer name
              <input required value={name} onChange={(e) => setName(e.target.value)} className={field} />
            </label>
            <label className="block text-sm font-semibold text-ink">
              Address
              <textarea required rows={3} value={address} onChange={(e) => setAddress(e.target.value)} className={field} />
            </label>
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="block text-sm font-semibold text-ink">
                Trackers
                <input
                  required
                  inputMode="numeric"
                  value={trackers}
                  onChange={(e) => setTrackers(e.target.value.replace(/[^\d]/g, ""))}
                  className={field}
                />
              </label>
              <label className="block text-sm font-semibold text-ink">
                Unit amount (USD)
                <input
                  required
                  inputMode="decimal"
                  value={unitPrice}
                  onChange={(e) => setUnitPrice(e.target.value.replace(/[^\d.]/g, "").replace(/(\..*)\./g, "$1"))}
                  className={field}
                />
              </label>
              <label className="block text-sm font-semibold text-ink sm:col-span-2">
                Currency
                <select value={currency} onChange={(e) => setCurrency(e.target.value as QuoteCurrency)} className={field}>
                  {QUOTE_CURRENCIES.map((item) => (
                    <option key={item.code} value={item.code}>
                      {item.code} — {item.label}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            {hardware != null ? (
              <p className="rounded-xl border border-line bg-surface px-3 py-3 text-sm font-semibold text-ink">
                {qty} {qty === 1 ? "tracker" : "trackers"} · {money(hardware, currency)}
                <span className="mt-1 block font-normal text-grey">
                  Unit USD {unitPriceUsd.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}.
                </span>
              </p>
            ) : (
              <p className="text-sm text-grey">
                {rates === undefined
                  ? "Loading exchange rates…"
                  : "Exchange rates could not be loaded. US dollars and Zimbabwe Gold are still available."}
              </p>
            )}

            <div className="flex flex-wrap gap-3">
              <button type="submit" className="btn btn-green disabled:cursor-not-allowed disabled:opacity-50" disabled={!ready || saving}>
                {saving ? "Preparing PDF…" : `Download ${kind} PDF`}
              </button>
              {activeId ? (
                <button
                  type="button"
                  className="btn btn-ghost disabled:cursor-not-allowed disabled:opacity-50"
                  disabled={saving}
                  onClick={() => {
                    const item = history.find((h) => h.id === activeId);
                    if (item) void redownload(item);
                  }}
                >
                  Download saved PDF again
                </button>
              ) : null}
            </div>
            {status ? <p className="text-sm font-medium text-ink">{status}</p> : null}
          </form>
        </section>

        <section className="card p-5 sm:p-7">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-lg font-bold text-ink">Sealed history</h2>
            <span className="rounded-full border border-line bg-surface px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.12em] text-grey">
              {ledgerMode === "shared" ? "Shared ledger" : "Device cache"}
            </span>
          </div>
          <p className="mt-2 text-sm text-grey">
            Records are read-only digital stamps. They cannot be edited or deleted from this panel.
          </p>

          <div className="mt-4 flex flex-wrap gap-2">
            {(["all", "quote", "invoice"] as const).map((value) => (
              <button
                key={value}
                type="button"
                onClick={() => setFilter(value)}
                className={`rounded-full border px-3 py-1.5 text-xs font-semibold capitalize ${
                  filter === value ? "border-green bg-green-soft text-ink" : "border-line bg-white text-grey"
                }`}
              >
                {value}
              </button>
            ))}
          </div>

          <ul className="mt-4 max-h-[70vh] space-y-3 overflow-auto pr-1">
            {historyLoading ? (
              <li className="rounded-xl border border-dashed border-line px-4 py-8 text-center text-sm text-grey">
                Loading sealed records…
              </li>
            ) : visible.length === 0 ? (
              <li className="rounded-xl border border-dashed border-line px-4 py-8 text-center text-sm text-grey">
                No sealed documents yet. Create a quote or invoice to stamp one.
              </li>
            ) : (
              visible.map((item) => (
                <li
                  key={item.id}
                  className={`rounded-2xl border px-4 py-3 ${
                    activeId === item.id ? "border-green bg-green-soft/50" : "border-line bg-white"
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-green">
                        {item.kind} · sealed
                      </p>
                      <p className="mt-1 font-bold text-ink">{item.name}</p>
                      <p className="mt-0.5 text-xs text-grey">
                        {item.trackers} {item.trackers === 1 ? "tracker" : "trackers"} · USD {item.unitPriceUsd}/ea ·{" "}
                        {item.currency} · {new Date(item.createdAt).toLocaleString()}
                      </p>
                      <p className="mt-1 font-mono text-[10px] text-grey-2">Stamp {shortSeal(item.seal)}</p>
                    </div>
                  </div>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <button
                      type="button"
                      className="rounded-full border border-line bg-white px-3 py-1.5 text-xs font-semibold hover:border-green disabled:opacity-50"
                      disabled={saving}
                      onClick={() => void previewItem(item)}
                    >
                      Preview
                    </button>
                    <button
                      type="button"
                      className="rounded-full border border-green bg-green-soft px-3 py-1.5 text-xs font-semibold text-ink hover:bg-green hover:text-white disabled:opacity-50"
                      disabled={saving}
                      onClick={() => void redownload(item)}
                    >
                      Download PDF
                    </button>
                  </div>
                </li>
              ))
            )}
          </ul>
          <p className="mt-4 text-xs leading-relaxed text-grey">
            {ledgerMode === "shared"
              ? "Anyone signed into this admin panel sees the same sealed ledger. New documents can be created; existing stamps stay read-only."
              : "Shared ledger is offline or not configured (needs GITHUB_TOKEN on the host). Sealed copies are cached on this device until sync is available."}
          </p>
        </section>
      </div>
    </div>
  );
}

export function QuoteAdmin() {
  const [authed, setAuthed] = useState(() => isAdminSessionValid());

  useEffect(() => {
    const onStorage = () => setAuthed(isAdminSessionValid());
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  if (!authed) return <LoginGate onSuccess={() => setAuthed(true)} />;
  return <Workspace onSignOut={() => setAuthed(false)} />;
}
