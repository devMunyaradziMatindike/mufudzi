/** Client-side gate only — not a substitute for a real backend. */

const SESSION_KEY = "mufudzi.admin.session.v1";
const ATTEMPTS_KEY = "mufudzi.admin.attempts.v1";
const SESSION_MS = 8 * 60 * 60 * 1000;
const MAX_ATTEMPTS = 5;
const LOCK_MS = 60 * 1000;

/** SHA-256 of `admin@mufudzitracker.com:mufudzi2027!` (normalized email). */
const CREDENTIAL_HASH = "7f0d555253b5b0dce93a99a4034d2f499e494b55313346b601a86a32fd96d678";

/** Shared with the ledger API — same proof the login gate verifies. */
export const ADMIN_AUTH_PROOF = CREDENTIAL_HASH;

type Session = { exp: number };
type Attempts = { count: number; lockedUntil: number };

async function sha256Hex(value: string) {
  const data = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function timingSafeEqual(a: string, b: string) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function readAttempts(): Attempts {
  try {
    const raw = sessionStorage.getItem(ATTEMPTS_KEY);
    if (!raw) return { count: 0, lockedUntil: 0 };
    const parsed = JSON.parse(raw) as Attempts;
    if (typeof parsed.count !== "number" || typeof parsed.lockedUntil !== "number") {
      return { count: 0, lockedUntil: 0 };
    }
    return parsed;
  } catch {
    return { count: 0, lockedUntil: 0 };
  }
}

function writeAttempts(next: Attempts) {
  sessionStorage.setItem(ATTEMPTS_KEY, JSON.stringify(next));
}

export function lockRemainingMs() {
  const { lockedUntil } = readAttempts();
  return Math.max(0, lockedUntil - Date.now());
}

export function isAdminSessionValid() {
  try {
    const raw = sessionStorage.getItem(SESSION_KEY);
    if (!raw) return false;
    const session = JSON.parse(raw) as Session;
    if (typeof session.exp !== "number" || session.exp <= Date.now()) {
      sessionStorage.removeItem(SESSION_KEY);
      return false;
    }
    return true;
  } catch {
    sessionStorage.removeItem(SESSION_KEY);
    return false;
  }
}

export function clearAdminSession() {
  sessionStorage.removeItem(SESSION_KEY);
}

export async function verifyAdminLogin(email: string, password: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const remaining = lockRemainingMs();
  if (remaining > 0) {
    return { ok: false, error: `Too many attempts. Try again in ${Math.ceil(remaining / 1000)}s.` };
  }

  const normalizedEmail = email.trim().toLowerCase();
  const hash = await sha256Hex(`${normalizedEmail}:${password}`);
  const matched = timingSafeEqual(hash, CREDENTIAL_HASH);

  if (!matched) {
    const attempts = readAttempts();
    const count = attempts.count + 1;
    if (count >= MAX_ATTEMPTS) {
      writeAttempts({ count: 0, lockedUntil: Date.now() + LOCK_MS });
      return { ok: false, error: "Too many attempts. Try again in 60s." };
    }
    writeAttempts({ count, lockedUntil: 0 });
    return { ok: false, error: "Incorrect email or password." };
  }

  writeAttempts({ count: 0, lockedUntil: 0 });
  const session: Session = { exp: Date.now() + SESSION_MS };
  sessionStorage.setItem(SESSION_KEY, JSON.stringify(session));
  return { ok: true };
}
