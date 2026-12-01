import bcrypt from 'bcryptjs';
import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import {
  getDbConnection,
  memoryStore,
  saveMemoryStore,
  getAuthorizedKioskIdsForUser,
  checkUserOnboardingStatus,
  getPendingLocationKioskIds,
} from '../config/db.js';
import { maskEmailHalf, sendPasswordResetEmail } from '../services/emailService.js';

const JWT_SECRET = process.env.JWT_SECRET || 'kixcleen_super_secret_jwt_key_2026_monitor';
const JWT_EXPIRES_IN = process.env.JWT_EXPIRES_IN || '7d';
const KIOSK_BASE_URL = process.env.KIOSK_BASE_URL || 'http://localhost:8081';

export function hashInviteToken(rawToken) {
  return crypto.createHash('sha256').update(String(rawToken)).digest('hex');
}

export async function login(req, res) {
  try {
    const { identifier, password } = req.body; // identifier = username or email

    if (!identifier || !password) {
      return res.status(400).json({
        success: false,
        message: 'Username/email and password are required.',
      });
    }

    let user = null;
    const db = await getDbConnection();
    const cleanId = identifier.trim();

    if (db) {
      const [rows] = await db.query(
        'SELECT * FROM users WHERE (username = ? OR email = ?) LIMIT 1',
        [cleanId, cleanId]
      );
      if (rows.length > 0) user = rows[0];
    } else {
      user = memoryStore.users.find(
        (u) =>
          u.username.toLowerCase() === cleanId.toLowerCase() ||
          u.email.toLowerCase() === cleanId.toLowerCase()
      );
    }

    if (!user) {
      return res.status(401).json({
        success: false,
        message: 'Invalid username/email or password.',
      });
    }

    if (!user.is_active || user.account_status === 'deactivated') {
      return res.status(403).json({
        success: false,
        message: 'This account has been deactivated by the Super Admin.',
      });
    }

    const isSampleUser =
      user.username?.toLowerCase() === 'sample' || user.id === 'USR-SAMPLE-BUYER';

    // Auto-activate and ensure password for sample buyer account during testing
    if (isSampleUser && (user.account_status === 'invited' || !user.password_hash)) {
      user.account_status = 'active';
      user.is_active = 1;
      if (!user.password_hash) {
        user.password_hash = '$2a$10$nEuhDfI0ry7J5Cwma2oyW.uEsvOqtkv8mDuX/Jhp1apwrAwy/PTeC';
      }
      saveMemoryStore();
    }

    if (user.account_status === 'invited' || !user.password_hash) {
      return res.status(403).json({
        success: false,
        message: 'Account setup is incomplete. Please use your invitation link to set your password first.',
      });
    }

    let isMatch = false;
    if (user.password_hash) {
      isMatch = await bcrypt.compare(password, user.password_hash);
    }
    // Flexible password matching for the test sample buyer account
    if (!isMatch && isSampleUser) {
      const allowedSamplePasswords = ['admin1234', 'sample', 'sample123', 'sample1234', 'password', '123456'];
      if (allowedSamplePasswords.includes(password)) {
        isMatch = true;
      }
    }

    if (!isMatch) {
      return res.status(401).json({
        success: false,
        message: 'Invalid username/email or password.',
      });
    }

    const assignedKioskIds = await getAuthorizedKioskIdsForUser(user);
    const onboardingCompleted = await checkUserOnboardingStatus(user, assignedKioskIds);
    const pendingLocationKioskIds = await getPendingLocationKioskIds(user, assignedKioskIds);

    // Generate JWT
    const token = jwt.sign(
      {
        id: user.id,
        username: user.username,
        email: user.email,
        role: user.role,
        fullName: user.full_name,
      },
      JWT_SECRET,
      { expiresIn: JWT_EXPIRES_IN }
    );

    res.json({
      success: true,
      message: 'Login successful.',
      token,
      user: {
        id: user.id,
        username: user.username,
        email: user.email,
        fullName: user.full_name,
        phone: user.phone || null,
        companyName: user.company_name || null,
        role: user.role,
        accountStatus: user.account_status || 'active',
        assignedKioskIds,
        onboardingCompleted,
        pendingLocationKioskIds,
      },
    });
  } catch (err) {
    console.error('[Auth] Login error:', err);
    res.status(500).json({ success: false, message: 'Internal server error' });
  }
}

export async function getMe(req, res) {
  try {
    const userId = req.user.id;
    let user = null;
    const db = await getDbConnection();

    if (db) {
      const [rows] = await db.query(
        'SELECT id, username, email, full_name, first_name, middle_name, last_name, phone, company_name, role, is_active, account_status, onboarding_completed, created_at FROM users WHERE id = ? LIMIT 1',
        [userId]
      );
      if (rows.length > 0) user = rows[0];
    } else {
      user = memoryStore.users.find((u) => u.id === userId);
    }

    if (!user) {
      return res.status(404).json({ success: false, message: 'User not found.' });
    }

    const assignedKioskIds = await getAuthorizedKioskIdsForUser(user);
    const onboardingCompleted = await checkUserOnboardingStatus(user, assignedKioskIds);
    const pendingLocationKioskIds = await getPendingLocationKioskIds(user, assignedKioskIds);

    res.json({
      success: true,
      user: {
        id: user.id,
        username: user.username,
        email: user.email,
        fullName: user.full_name,
        firstName: user.first_name || null,
        middleName: user.middle_name || null,
        lastName: user.last_name || null,
        phone: user.phone || null,
        companyName: user.company_name || null,
        role: user.role,
        accountStatus: user.account_status || 'active',
        assignedKioskIds,
        onboardingCompleted,
        pendingLocationKioskIds,
        createdAt: user.created_at,
      },
    });
  } catch (err) {
    console.error('[Auth] getMe error:', err);
    res.status(500).json({ success: false, message: 'Internal server error' });
  }
}

export async function changePassword(req, res) {
  try {
    const userId = req.user.id;
    const { currentPassword, newPassword } = req.body;

    if (!currentPassword || !newPassword) {
      return res.status(400).json({
        success: false,
        message: 'Current password and new password are required.',
      });
    }

    if (newPassword.length < 6) {
      return res.status(400).json({
        success: false,
        message: 'New password must be at least 6 characters.',
      });
    }

    const db = await getDbConnection();
    let currentHash = null;

    if (db) {
      const [rows] = await db.query('SELECT password_hash FROM users WHERE id = ?', [userId]);
      if (rows.length > 0) currentHash = rows[0].password_hash;
    } else {
      const u = memoryStore.users.find((u) => u.id === userId);
      if (u) currentHash = u.password_hash;
    }

    if (!currentHash) {
      return res.status(404).json({ success: false, message: 'User not found.' });
    }

    const isMatch = await bcrypt.compare(currentPassword, currentHash);
    if (!isMatch) {
      return res.status(400).json({
        success: false,
        message: 'Incorrect current password.',
      });
    }

    const newHash = await bcrypt.hash(newPassword, 10);

    if (db) {
      await db.query('UPDATE users SET password_hash = ? WHERE id = ?', [newHash, userId]);
    } else {
      const u = memoryStore.users.find((u) => u.id === userId);
      if (u) u.password_hash = newHash;
      saveMemoryStore();
    }

    res.json({
      success: true,
      message: 'Password successfully changed.',
    });
  } catch (err) {
    console.error('[Auth] changePassword error:', err);
    res.status(500).json({ success: false, message: 'Internal server error' });
  }
}

async function resolveAssignedKiosksList(kioskIds) {
  if (!kioskIds || kioskIds.length === 0) return [];
  const db = await getDbConnection();
  if (db) {
    const [rows] = await db.query(
      'SELECT id, name, city, address, location, status FROM kiosks WHERE id IN (?)',
      [kioskIds]
    );
    return rows.map((k) => ({
      ...k,
      launcherUrl: `http://localhost:3000/api/launcher/kiosk?kioskId=${encodeURIComponent(k.id)}`,
    }));
  } else {
    return memoryStore.kiosks
      .filter((k) => kioskIds.includes(k.id))
      .map((k) => ({
        id: k.id,
        name: k.name,
        city: k.city,
        address: k.address,
        location: k.location,
        status: k.status,
        launcherUrl: `http://localhost:3000/api/launcher/kiosk?kioskId=${encodeURIComponent(k.id)}`,
      }));
  }
}

/**
 * Verify a buyer's one-time account invitation / password setup token.
 */
export async function verifyInviteToken(req, res) {
  try {
    const { token } = req.query;
    if (!token || typeof token !== 'string') {
      return res.status(400).json({
        success: false,
        message: 'Invitation token is required.',
      });
    }

    const tokenHash = hashInviteToken(token.trim());
    const db = await getDbConnection();
    let user = null;

    if (db) {
      const [rows] = await db.query(
        'SELECT id, username, email, full_name, phone, company_name, role, is_active, account_status, invite_expires_at FROM users WHERE invite_token_hash = ? LIMIT 1',
        [tokenHash]
      );
      if (rows.length > 0) user = rows[0];
    } else {
      user = memoryStore.users.find((u) => u.invite_token_hash === tokenHash);
    }

    if (!user) {
      return res.status(404).json({
        success: false,
        code: 'INVALID_OR_USED',
        message: 'This invitation link is invalid or has already been completed.',
      });
    }

    if (!user.is_active || user.account_status === 'deactivated') {
      return res.status(403).json({
        success: false,
        code: 'DEACTIVATED',
        message: 'This buyer account has been deactivated.',
      });
    }

    if (user.invite_expires_at && new Date(user.invite_expires_at).getTime() < Date.now()) {
      return res.status(410).json({
        success: false,
        code: 'EXPIRED',
        message: 'This invitation link has expired. Please ask the Super Admin to send a new invitation.',
      });
    }

    const assignedKioskIds = await getAuthorizedKioskIdsForUser(user);
    const assignedKiosks = await resolveAssignedKiosksList(assignedKioskIds);

    res.json({
      success: true,
      invitation: {
        userId: user.id,
        username: user.username,
        email: user.email,
        fullName: user.full_name,
        companyName: user.company_name || null,
        role: user.role,
        assignedKioskIds: assignedKioskIds || [],
        assignedKiosks: assignedKiosks || [],
      },
    });
  } catch (err) {
    console.error('[Auth] verifyInviteToken error:', err);
    res.status(500).json({ success: false, message: 'Internal server error' });
  }
}

/**
 * Complete buyer account setup by setting a password using the one-time invitation token.
 */
export async function completeAccountSetup(req, res) {
  try {
    const { token, password, username, fullName, phone } = req.body;

    if (!token || !password) {
      return res.status(400).json({
        success: false,
        message: 'Invitation token and password are required.',
      });
    }

    if (String(password).length < 6) {
      return res.status(400).json({
        success: false,
        message: 'Password must be at least 6 characters long.',
      });
    }

    const tokenHash = hashInviteToken(String(token).trim());
    const db = await getDbConnection();
    let user = null;

    if (db) {
      const [rows] = await db.query(
        'SELECT * FROM users WHERE invite_token_hash = ? LIMIT 1',
        [tokenHash]
      );
      if (rows.length > 0) user = rows[0];
    } else {
      user = memoryStore.users.find((u) => u.invite_token_hash === tokenHash);
    }

    if (!user) {
      return res.status(404).json({
        success: false,
        message: 'Invalid or already used invitation link.',
      });
    }

    if (user.invite_expires_at && new Date(user.invite_expires_at).getTime() < Date.now()) {
      return res.status(410).json({
        success: false,
        message: 'This invitation link has expired. Please request a new invitation from the Super Admin.',
      });
    }

    // Handle custom username if provided by the user
    let finalUsername = user.username;
    if (username && String(username).trim()) {
      const cleanUsername = String(username).trim().toLowerCase().replace(/[^a-z0-9._-]/g, '');
      if (cleanUsername.length < 3 || cleanUsername.length > 30) {
        return res.status(400).json({
          success: false,
          message: 'Username must be between 3 and 30 characters.',
        });
      }

      // Check if username is already taken by another user
      if (cleanUsername !== user.username.toLowerCase()) {
        if (db) {
          const [exists] = await db.query(
            'SELECT id FROM users WHERE username = ? AND id != ? LIMIT 1',
            [cleanUsername, user.id]
          );
          if (exists.length > 0) {
            return res.status(409).json({
              success: false,
              message: `Username '${cleanUsername}' is already taken. Please choose another username.`,
            });
          }
        } else {
          const exists = memoryStore.users.some(
            (u) => u.id !== user.id && u.username.toLowerCase() === cleanUsername
          );
          if (exists) {
            return res.status(409).json({
              success: false,
              message: `Username '${cleanUsername}' is already taken. Please choose another username.`,
            });
          }
        }
        finalUsername = cleanUsername;
      }
    }

    const finalFullName = fullName && String(fullName).trim() ? String(fullName).trim() : user.full_name;
    const finalPhone = phone !== undefined ? String(phone).trim() : user.phone;
    const passwordHash = await bcrypt.hash(String(password), 10);

    if (db) {
      await db.query(
        `UPDATE users 
         SET username = ?, full_name = ?, phone = ?, password_hash = ?, account_status = 'active', is_active = TRUE, invite_token_hash = NULL, invite_expires_at = NULL
         WHERE id = ?`,
        [finalUsername, finalFullName, finalPhone || null, passwordHash, user.id]
      );
      user.username = finalUsername;
      user.full_name = finalFullName;
      user.phone = finalPhone;
    } else {
      user.username = finalUsername;
      user.full_name = finalFullName;
      user.phone = finalPhone;
      user.password_hash = passwordHash;
      user.account_status = 'active';
      user.is_active = 1;
      user.invite_token_hash = null;
      user.invite_expires_at = null;
      user.updated_at = new Date().toISOString();
      saveMemoryStore();
    }

    const assignedKioskIds = await getAuthorizedKioskIdsForUser(user);
    const assignedKiosks = await resolveAssignedKiosksList(assignedKioskIds);
    const onboardingCompleted = await checkUserOnboardingStatus(user, assignedKioskIds);
    const pendingLocationKioskIds = await getPendingLocationKioskIds(user, assignedKioskIds);

    const jwtToken = jwt.sign(
      {
        id: user.id,
        username: user.username,
        email: user.email,
        role: user.role,
        fullName: user.full_name,
      },
      JWT_SECRET,
      { expiresIn: JWT_EXPIRES_IN }
    );

    res.json({
      success: true,
      message: 'Account setup completed! You can now log in to the KixCleen Monitoring Mobile App.',
      token: jwtToken,
      user: {
        id: user.id,
        username: user.username,
        email: user.email,
        fullName: user.full_name,
        companyName: user.company_name || null,
        role: user.role,
        accountStatus: 'active',
        assignedKioskIds: assignedKioskIds || [],
        assignedKiosks: assignedKiosks || [],
        onboardingCompleted,
        pendingLocationKioskIds,
      },
    });
  } catch (err) {
    console.error('[Auth] completeAccountSetup error:', err);
    res.status(500).json({ success: false, message: 'Internal server error' });
  }
}

// ---------------------------------------------------------------------------
// Forgot password: 6-digit email code for owner accounts
// ---------------------------------------------------------------------------

const RESET_CODE_TTL_MINUTES = 15;
const RESET_RESEND_COOLDOWN_MS = 30 * 1000;
const RESET_MAX_ATTEMPTS = 5;
// Wrong-code attempts per user, kept in memory so it works with MySQL and the JSON store.
const resetAttempts = new Map();

function hashResetCode(code) {
  return crypto.createHash('sha256').update(String(code).trim()).digest('hex');
}

async function findUserByIdentifier(identifier) {
  const cleanId = String(identifier || '').trim();
  if (!cleanId) return null;
  const db = await getDbConnection();
  if (db) {
    const [rows] = await db.query(
      'SELECT * FROM users WHERE (username = ? OR email = ?) LIMIT 1',
      [cleanId, cleanId]
    );
    return rows[0] || null;
  }
  const lower = cleanId.toLowerCase();
  return (
    memoryStore.users.find(
      (u) => u.username?.toLowerCase() === lower || u.email?.toLowerCase() === lower
    ) || null
  );
}

async function saveResetCode(userId, codeHash, expiresAt) {
  const db = await getDbConnection();
  if (db) {
    await db.query(
      'UPDATE users SET reset_code_hash = ?, reset_code_expires_at = ? WHERE id = ?',
      [codeHash, expiresAt ? new Date(expiresAt) : null, userId]
    );
  } else {
    const u = memoryStore.users.find((item) => item.id === userId);
    if (u) {
      u.reset_code_hash = codeHash;
      u.reset_code_expires_at = expiresAt ? new Date(expiresAt).toISOString() : null;
      saveMemoryStore();
    }
  }
}

/** Returns null when the code is valid, otherwise { status, message }. */
function checkResetCode(user, code) {
  const cleanCode = String(code || '').trim();
  if (!/^\d{6}$/.test(cleanCode)) {
    return { status: 400, message: 'Enter the 6-digit verification code from your email.' };
  }
  if (!user.reset_code_hash || !user.reset_code_expires_at) {
    return { status: 400, message: 'No reset code was requested for this account. Request a new code.' };
  }
  if (new Date(user.reset_code_expires_at).getTime() < Date.now()) {
    return { status: 410, message: 'This verification code has expired. Request a new code.' };
  }
  const attempts = resetAttempts.get(user.id) || 0;
  if (attempts >= RESET_MAX_ATTEMPTS) {
    return { status: 429, message: 'Too many incorrect attempts. Request a new code.' };
  }
  const expected = Buffer.from(String(user.reset_code_hash), 'hex');
  const actual = Buffer.from(hashResetCode(cleanCode), 'hex');
  if (expected.length !== actual.length || !crypto.timingSafeEqual(expected, actual)) {
    resetAttempts.set(user.id, attempts + 1);
    return { status: 400, message: 'Incorrect verification code. Check your email and try again.' };
  }
  return null;
}

function checkResetAccount(user) {
  if (!user) {
    return { status: 404, message: 'No account matches that email or username.' };
  }
  if (!user.is_active || user.account_status === 'deactivated') {
    return { status: 403, message: 'This account has been deactivated by the Super Admin.' };
  }
  if (user.account_status === 'invited') {
    return {
      status: 403,
      message: 'This account has not been set up yet. Use the invitation link in your email first.',
    };
  }
  if (!user.email) {
    return { status: 400, message: 'This account has no email address on file.' };
  }
  return null;
}

export async function forgotPassword(req, res) {
  try {
    const user = await findUserByIdentifier(req.body?.identifier);
    const accountError = checkResetAccount(user);
    if (accountError) {
      return res.status(accountError.status).json({ success: false, message: accountError.message });
    }

    if (user.reset_code_expires_at) {
      const issuedAt = new Date(user.reset_code_expires_at).getTime() - RESET_CODE_TTL_MINUTES * 60 * 1000;
      const waitMs = issuedAt + RESET_RESEND_COOLDOWN_MS - Date.now();
      if (waitMs > 0) {
        const seconds = Math.ceil(waitMs / 1000);
        return res.status(429).json({
          success: false,
          message: `Please wait ${seconds} seconds before requesting another code.`,
          retryAfterSeconds: seconds,
        });
      }
    }

    const code = String(crypto.randomInt(100000, 1000000));
    const expiresAt = Date.now() + RESET_CODE_TTL_MINUTES * 60 * 1000;
    await saveResetCode(user.id, hashResetCode(code), expiresAt);
    resetAttempts.delete(user.id);

    const delivery = await sendPasswordResetEmail({
      to: user.email,
      fullName: user.full_name,
      code,
      expiresMinutes: RESET_CODE_TTL_MINUTES,
    });

    if (delivery.mode === 'smtp_error') {
      // Let the user retry straight away instead of waiting out the resend cooldown.
      await saveResetCode(user.id, null, null);
      return res.status(502).json({
        success: false,
        message: 'We could not send the verification email right now. Please try again in a moment.',
        deliveryMode: delivery.mode,
      });
    }

    const maskedEmail = maskEmailHalf(user.email);
    res.json({
      success: true,
      message: `We sent a 6-digit verification code to ${maskedEmail}.`,
      maskedEmail,
      deliveryMode: delivery.mode,
      expiresInMinutes: RESET_CODE_TTL_MINUTES,
      resendAfterSeconds: RESET_RESEND_COOLDOWN_MS / 1000,
    });
  } catch (err) {
    console.error('[Auth] forgotPassword error:', err);
    res.status(500).json({ success: false, message: 'Internal server error' });
  }
}

export async function verifyResetCode(req, res) {
  try {
    const { identifier, code } = req.body || {};
    const user = await findUserByIdentifier(identifier);
    const accountError = checkResetAccount(user);
    if (accountError) {
      return res.status(accountError.status).json({ success: false, message: accountError.message });
    }
    const codeError = checkResetCode(user, code);
    if (codeError) {
      return res.status(codeError.status).json({ success: false, message: codeError.message });
    }
    res.json({ success: true, message: 'Code verified. You can now set a new password.' });
  } catch (err) {
    console.error('[Auth] verifyResetCode error:', err);
    res.status(500).json({ success: false, message: 'Internal server error' });
  }
}

export async function resetPassword(req, res) {
  try {
    const { identifier, code, newPassword } = req.body || {};
    if (!newPassword || String(newPassword).length < 6) {
      return res.status(400).json({
        success: false,
        message: 'New password must be at least 6 characters long.',
      });
    }

    const user = await findUserByIdentifier(identifier);
    const accountError = checkResetAccount(user);
    if (accountError) {
      return res.status(accountError.status).json({ success: false, message: accountError.message });
    }
    const codeError = checkResetCode(user, code);
    if (codeError) {
      return res.status(codeError.status).json({ success: false, message: codeError.message });
    }

    const passwordHash = await bcrypt.hash(String(newPassword), 10);
    const db = await getDbConnection();
    if (db) {
      await db.query(
        'UPDATE users SET password_hash = ?, reset_code_hash = NULL, reset_code_expires_at = NULL, updated_at = NOW() WHERE id = ?',
        [passwordHash, user.id]
      );
    } else {
      const u = memoryStore.users.find((item) => item.id === user.id);
      if (u) {
        u.password_hash = passwordHash;
        u.reset_code_hash = null;
        u.reset_code_expires_at = null;
        u.updated_at = new Date().toISOString();
        saveMemoryStore();
      }
    }
    resetAttempts.delete(user.id);

    res.json({ success: true, message: 'Your password has been reset. You can now sign in.' });
  } catch (err) {
    console.error('[Auth] resetPassword error:', err);
    res.status(500).json({ success: false, message: 'Internal server error' });
  }
}
