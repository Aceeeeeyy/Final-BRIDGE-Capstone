import { describe, it, expect } from 'vitest';
import { evaluatePassword, firstPasswordError, MIN_LENGTH, MAX_LENGTH } from '../passwordPolicy.js';
import { signupSchema, resetPasswordSchema } from '../../validation/schemas.js';

const ctx = { email: 'ace.santos@gmail.com', firstName: 'Ace', lastName: 'Santos' };

describe('NIST SP 800-63B-4 password policy (password as one factor of MFA)', () => {
  it('uses the MFA minimum of 8 and allows long passwords', () => {
    expect(MIN_LENGTH).toBe(8);
    expect(MAX_LENGTH).toBeGreaterThanOrEqual(64);
    expect(firstPasswordError('short1', ctx)).toMatch(/at least 8/);
    expect(firstPasswordError('the quick brown fox jumps over the lazy dog while eating fresh mango slices', ctx)).toBeNull(); // 75 chars
  });

  it('accepts passphrases and does NOT require composition (symbols, uppercase, digits)', () => {
    expect(evaluatePassword('correct horse battery staple', ctx).valid).toBe(true);
    expect(evaluatePassword('maple-river-lantern', ctx).valid).toBe(true);
    expect(evaluatePassword('onlylowercaseletters', ctx).valid).toBe(true);
  });

  it('rejects common / breached passwords, including simple derivatives', () => {
    for (const pw of ['password', 'Password123!', 'qwerty101', 'p@ssw0rd2026', 'iloveyou2025', '123456789']) {
      expect(evaluatePassword(pw, ctx).valid, pw).toBe(false);
    }
  });

  it('rejects repetitive and sequential strings', () => {
    for (const pw of ['aaaaaaaa', 'abababab', '12345678', '87654321', 'abcd1234', '1234abcd']) {
      expect(evaluatePassword(pw, ctx).valid, pw).toBe(false);
    }
  });

  it('rejects passwords built from the name, email or service name', () => {
    for (const pw of ['acesantos99', 'Santos12345', 'bridge2026!']) {
      expect(evaluatePassword(pw, ctx).valid, pw).toBe(false);
    }
    // a context word inside a genuinely long passphrase is fine
    expect(evaluatePassword('my dog loves the bridge in manila', ctx).valid).toBe(true);
  });

  it('rejects over-long input', () => {
    expect(firstPasswordError('q'.repeat(MAX_LENGTH + 1), ctx)).toMatch(/at most/);
  });
});

describe('server-side enforcement', () => {
  const base = {
    firstName: 'Ace', lastName: 'Santos', email: 'ace.santos@gmail.com',
    role: 'Teacher', schoolName: 'Talon Elementary School',
  };

  it('signup refuses a password that fails NIST rules', () => {
    const r = signupSchema.safeParse({ ...base, password: 'Password123!' });
    expect(r.success).toBe(false);
    expect(r.error.issues[0].path).toEqual(['password']);
  });

  it('signup accepts a compliant password', () => {
    expect(signupSchema.safeParse({ ...base, password: 'maple river lantern 42' }).success).toBe(true);
  });

  it('reset-password applies the same rules', () => {
    const code = '123456';
    expect(resetPasswordSchema.safeParse({ email: base.email, code, newPassword: 'qwerty123' }).success).toBe(false);
    expect(resetPasswordSchema.safeParse({ email: base.email, code, newPassword: 'maple river lantern 42' }).success).toBe(true);
  });
});
