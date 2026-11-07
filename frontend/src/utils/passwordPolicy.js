// Password policy based on NIST SP 800-63B-4 (Digital Identity Guidelines),
// section 3.1.1.2 "Password Verifiers".
//
// BRIDGE always requires a second factor (the emailed 6-digit code) on top of
// the password, so the password is only ONE factor of a multi-factor login.
// For that case NIST says:
//   - SHALL be at least 8 characters (15 only if the password were the sole factor)
//   - SHALL permit at least 64 characters (we allow up to 128), spaces and Unicode
//   - SHALL NOT impose composition rules (no "must have a symbol / uppercase")
//   - SHALL check against a blocklist of commonly used, expected or compromised
//     passwords, including repetitive/sequential strings and context-specific
//     words (the service name, the username/email, the user's name) and
//     simple derivatives of them
//
// This file is the single source of truth: the same file lives in
// frontend/src/utils/ (live checklist on the Sign Up page) and
// backend/src/utils/ (the check that cannot be bypassed). Keep them identical.

export const MIN_LENGTH = 8;
export const MAX_LENGTH = 128;

// Words tied to this app. A password may not lean on them for its length.
const SERVICE_TERMS = ['bridge', 'mtc', 'tytana', 'matatag', 'deped', 'talon', 'pamplona'];

// Commonly used / breached passwords. NIST wants a blocklist; this is a compact
// built-in one. A leading-edge deployment can add a breach-corpus lookup
// (e.g. Have I Been Pwned's k-anonymity range API) on top of it.
const COMMON_PASSWORDS = new Set([
  'password', 'passw0rd', 'p@ssword', 'p@ssw0rd', 'pass', 'passcode', 'letmein', 'welcome', 'login',
  'admin', 'administrator', 'root', 'user', 'guest', 'test', 'testing', 'default', 'master', 'secret',
  'qwerty', 'qwertyuiop', 'qwertyui', 'qwerty123', 'qwertyuiopasdfghjkl', 'asdfgh', 'asdfghjkl', 'asdfghjk',
  'zxcvbn', 'zxcvbnm', 'azerty', 'qazwsx', 'qazwsxedc', '1qaz2wsx', '1q2w3e', '1q2w3e4r', '1q2w3e4r5t',
  'abc123', 'abcd1234', 'abcdefgh', 'abcdefg', 'abcdef', 'abc', 'aaaaaa', 'aaaaaaaa',
  '123456', '1234567', '12345678', '123456789', '1234567890', '12345', '1234', '123123', '123321',
  '111111', '000000', '121212', '654321', '666666', '696969', '112233', '987654321', '147258369', '159753',
  'iloveyou', 'iloveu', 'loveyou', 'lovely', 'princess', 'sunshine', 'flower', 'butterfly', 'angel', 'angels',
  'monkey', 'dragon', 'football', 'baseball', 'basketball', 'soccer', 'hockey', 'batman', 'superman',
  'spiderman', 'starwars', 'pokemon', 'naruto', 'shadow', 'michael', 'jordan', 'jennifer', 'charlie',
  'daniel', 'jessica', 'ashley', 'nicole', 'hannah', 'thomas', 'robert', 'andrew', 'joshua', 'matthew',
  'liverpool', 'chelsea', 'arsenal', 'barcelona', 'lakers', 'ranger', 'tigger', 'hunter', 'buster',
  'whatever', 'trustno1', 'freedom', 'ninja', 'mustang', 'access', 'cheese', 'computer', 'internet',
  'samsung', 'google', 'facebook', 'myspace', 'summer', 'winter', 'spring', 'autumn', 'monday',
  'password1', 'password12', 'password123', 'welcome1', 'welcome123', 'changeme', 'letmein1',
  'school', 'teacher', 'student', 'deped', 'matatag', 'philippines', 'pilipinas', 'manila', 'maynila',
  'bridge', 'mtcbridge', 'bridge123', 'tytana', 'talon', 'pamplona',
  'kapatid', 'mahalkita', 'iloveyou1', 'anghel', 'jesus', 'jesuschrist', 'godisgood', 'blessed', 'maganda',
]);

const LEET = { '0': 'o', '1': 'i', '3': 'e', '4': 'a', '5': 's', '7': 't', '@': 'a', '$': 's', '!': 'i' };

const SEQUENCES = ['abcdefghijklmnopqrstuvwxyz', '0123456789', 'qwertyuiop', 'asdfghjkl', 'zxcvbnm'];

const len = (s) => [...s].length;
const norm = (s) => String(s ?? '').normalize('NFKC').toLowerCase();
const deLeet = (s) => [...s].map((c) => LEET[c] ?? c).join('');
// "password2026!" -> "password": trailing digits/symbols are the classic
// way to dodge a blocklist, so they are stripped before the lookup.
const stripTail = (s) => s.replace(/[0-9!@#$%^&*._\-+=?]{1,6}$/u, '');

function isOnBlocklist(password) {
  const base = norm(password);
  const variants = [base, deLeet(base)];
  for (const v of variants) {
    if (COMMON_PASSWORDS.has(v) || COMMON_PASSWORDS.has(stripTail(v))) return true;
  }
  return false;
}

function direction(a, b) {
  for (const seq of SEQUENCES) {
    const i = seq.indexOf(a);
    const j = seq.indexOf(b);
    if (i !== -1 && j !== -1) {
      if (j - i === 1) return 1;
      if (i - j === 1) return -1;
    }
  }
  return 0;
}

// True when the WHOLE password is made of repeated chunks ("abababab",
// "11111111") or of ascending/descending runs ("12345678", "abcd1234", "87654321",
// "qwertyui").
function isRepetitiveOrSequential(password) {
  const p = norm(password);
  if (/^(.{1,4})\1+$/su.test(p)) return true;

  const chars = [...p];
  const n = chars.length;
  const covered = new Array(n).fill(false);
  let i = 0;
  while (i < n) {
    let j = i;
    let dir = 0;
    while (j + 1 < n) {
      const d = direction(chars[j], chars[j + 1]);
      if (d === 0 || (dir !== 0 && d !== dir)) break;
      dir = d;
      j++;
    }
    if (j - i + 1 >= 3) for (let k = i; k <= j; k++) covered[k] = true;
    i = j + 1;
  }
  return n > 0 && covered.every(Boolean);
}

function contextTerms({ email, firstName, middleName, lastName } = {}) {
  const terms = new Set(SERVICE_TERMS);
  const local = norm(email).split('@')[0] ?? '';
  if (len(local) >= 3) terms.add(local);
  for (const piece of local.split(/[._+-]/u)) if (len(piece) >= 4) terms.add(piece);
  for (const name of [firstName, middleName, lastName]) {
    for (const piece of norm(name).split(/\s+/u)) if (len(piece) >= 3) terms.add(piece);
  }
  return [...terms].sort((a, b) => len(b) - len(a));
}

// The service name / the user's own name / email may not be what gives the
// password its length: after removing them, what is left must still reach the minimum.
function leansOnContext(password, context) {
  const terms = contextTerms(context);
  const base = norm(password);
  for (const variant of [base, deLeet(base)]) {
    let rest = variant;
    let hit = false;
    for (const term of terms) {
      if (rest.includes(term)) {
        hit = true;
        rest = rest.split(term).join('');
      }
    }
    if (hit && len(rest) < MIN_LENGTH) return true;
  }
  return false;
}

/**
 * Evaluate a password against the NIST-based policy.
 * Returns { valid, checks } where every check is
 * { id, label, message, passed }.  `label` is for the live checklist,
 * `message` is the error shown/returned when that check fails.
 */
export function evaluatePassword(password, context = {}) {
  const pw = String(password ?? '');
  const hasInput = pw.length > 0;
  const checks = [
    {
      id: 'length',
      label: `At least ${MIN_LENGTH} characters`,
      message: `Password must be at least ${MIN_LENGTH} characters.`,
      passed: len(pw) >= MIN_LENGTH,
    },
    {
      id: 'max',
      label: `No more than ${MAX_LENGTH} characters`,
      message: `Password must be at most ${MAX_LENGTH} characters.`,
      passed: len(pw) <= MAX_LENGTH,
    },
    {
      id: 'common',
      label: 'Not a commonly used or breached password',
      message:
        'That password is too common or appears in known password lists. Choose a longer, less predictable password or a passphrase of several words.',
      passed: !hasInput || !isOnBlocklist(pw),
    },
    {
      id: 'context',
      label: 'Not built from your name, email, or "BRIDGE"',
      message: 'Password must not be built from your name, your email, or the name of this service ("BRIDGE").',
      passed: !hasInput || !leansOnContext(pw, context),
    },
    {
      id: 'pattern',
      label: 'Not repetitive or sequential (e.g. "aaaaaaaa", "12345678")',
      message: 'Password must not be repetitive or sequential (for example "aaaaaaaa", "12345678" or "abcd1234").',
      passed: !hasInput || !isRepetitiveOrSequential(pw),
    },
  ];
  return { valid: hasInput && checks.every((c) => c.passed), checks };
}

/** First failing message, or null when the password is acceptable. */
export function firstPasswordError(password, context = {}) {
  const failed = evaluatePassword(password, context).checks.find((c) => !c.passed);
  return failed ? failed.message : null;
}
