import cors from 'cors';
import dotenv from 'dotenv';
import express from 'express';
import { rateLimit } from 'express-rate-limit';
import helmet from 'helmet';
import pg from 'pg';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import bcrypt from 'bcryptjs';

const serverDirectory = path.dirname(fileURLToPath(import.meta.url));
const clientDirectory = path.resolve(serverDirectory, '..', 'dist');
dotenv.config({ path: path.join(serverDirectory, '.env') });
if (!process.env.GEMINI_API_KEY) {
  dotenv.config({ path: path.join(serverDirectory, '.env.gemini'), override: true });
}

if (!process.env.DATABASE_URL) {
  throw new Error('DATABASE_URL is missing. Add it to server/.env.');
}
if (!process.env.JWT_SECRET) {
  throw new Error('JWT_SECRET is missing. Add it to server/.env.');
}

const { Pool } = pg;
export const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: true },
  max: 10,
  idleTimeoutMillis: 30_000,
  // Cross-region links to Neon can be slow; give the handshake room to finish.
  connectionTimeoutMillis: 20_000,
  // Neon's pooler drops idle serverless connections; TCP keepalive avoids dead sockets.
  keepAlive: true,
  keepAliveInitialDelayMillis: 10_000,
  allowExitOnIdle: true,
});
// An idle client dying with ECONNRESET must never crash the whole API process.
pool.on('error', (error) => {
  console.error('Idle PostgreSQL client error (connection reused on next query):', error.message);
});

const publicCache = new Map();
const PUBLIC_CACHE_TTL_MS = 30_000;
async function getCachedPublicJson(key, load) {
  const cached = publicCache.get(key);
  if (cached && cached.expiresAt > Date.now()) return cached.value;
  const value = await load();
  publicCache.set(key, { value, expiresAt: Date.now() + PUBLIC_CACHE_TTL_MS });
  return value;
}
function invalidatePublicCache(...keys) {
  keys.forEach((key) => publicCache.delete(key));
}

// The link to Neon is occasionally flaky: connections die mid-handshake or
// mid-query with ECONNRESET/timeouts. A single retry recovers these because a
// dropped connection means the statement never reached the server.
const isTransientDbError = (error) => ['ECONNRESET', 'EPIPE', 'ETIMEDOUT', 'ECONNREFUSED', 'ENOTFOUND'].includes(error?.code)
  || /connection terminated|timeout exceeded|connection timeout/i.test(error?.message || '');
const poolQueryOriginal = pool.query.bind(pool);
pool.query = async (...args) => {
  try {
    return await poolQueryOriginal(...args);
  } catch (error) {
    if (!isTransientDbError(error)) throw error;
    console.warn('Transient database error, retrying once:', error.message);
    await new Promise((resolve) => setTimeout(resolve, 400));
    return poolQueryOriginal(...args);
  }
};

const app = express();
const port = Number(process.env.PORT || 3000);
const sessionCookie = 'noor_session';
const sessionLifetimeMs = 14 * 24 * 60 * 60 * 1000;
const allowedOrigins = new Set(
  String(process.env.CLIENT_URL || '')
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean),
);
// Outside production, always trust local dev servers on any port (Vite picks 5173, 5174, ...).
const devOriginPattern = process.env.NODE_ENV === 'production'
  ? null
  : /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;
const roleValues = new Set(['student', 'child', 'parent', 'teacher', 'admin']);
const studentRoles = new Set(['student', 'child']);

app.disable('x-powered-by');
app.use(helmet());
app.use(cors({
  origin(origin, callback) {
    if (!origin || allowedOrigins.has(origin) || devOriginPattern?.test(origin)) {
      return callback(null, true);
    }
    return callback(Object.assign(new Error('Origin is not allowed by CORS'), { status: 403 }));
  },
  credentials: true,
}));
app.use(express.json({ limit: '100kb' }));

const hash = (value) => createHash('sha256').update(value).digest('hex');
const encodeJwtPart = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
function signJwt(userId) {
  const issuedAt = Math.floor(Date.now() / 1000);
  const header = encodeJwtPart({ alg: 'HS256', typ: 'JWT' });
  const payload = encodeJwtPart({
    sub: userId,
    jti: randomBytes(16).toString('hex'),
    iat: issuedAt,
    exp: issuedAt + Math.floor(sessionLifetimeMs / 1000),
  });
  const content = `${header}.${payload}`;
  const signature = createHmac('sha256', process.env.JWT_SECRET).update(content).digest('base64url');
  return `${content}.${signature}`;
}

function verifyJwt(token) {
  const parts = token.split('.');
  if (parts.length !== 3) fail(401, 'رمز الدخول غير صالح أو منتهي.');
  const [headerPart, payloadPart, signaturePart] = parts;
  let header;
  let payload;
  try {
    header = JSON.parse(Buffer.from(headerPart, 'base64url').toString('utf8'));
    payload = JSON.parse(Buffer.from(payloadPart, 'base64url').toString('utf8'));
  } catch {
    fail(401, 'رمز الدخول غير صالح أو منتهي.');
  }
  if (!header || typeof header !== 'object'
    || !payload || typeof payload !== 'object'
    || header.alg !== 'HS256' || header.typ !== 'JWT'
    || typeof payload.sub !== 'string'
    || !Number.isInteger(payload.exp)
    || payload.exp <= Math.floor(Date.now() / 1000)) {
    fail(401, 'رمز الدخول غير صالح أو منتهي.');
  }
  const expected = createHmac('sha256', process.env.JWT_SECRET)
    .update(`${headerPart}.${payloadPart}`)
    .digest();
  let actual;
  try {
    actual = Buffer.from(signaturePart, 'base64url');
  } catch {
    fail(401, 'رمز الدخول غير صالح أو منتهي.');
  }
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) {
    fail(401, 'رمز الدخول غير صالح أو منتهي.');
  }
  return payload;
}

const isUuid = (value) => typeof value === 'string'
  && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
const isDateOnly = (value) => {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
};

function readCookie(request, name) {
  const cookieHeader = request.headers.cookie || '';
  const entry = cookieHeader.split(';').map((part) => part.trim())
    .find((part) => part.startsWith(`${name}=`));
  return entry ? entry.slice(name.length + 1) : null;
}

function readAuthToken(request) {
  const authorization = request.get('authorization') || '';
  const bearer = authorization.match(/^Bearer\s+(.+)$/i);
  return bearer ? bearer[1] : readCookie(request, sessionCookie);
}

function setSessionCookie(response, token, expiresAt) {
  const options = [
    `${sessionCookie}=${encodeURIComponent(token)}`,
    'HttpOnly',
    'SameSite=Lax',
    'Path=/',
    `Expires=${expiresAt.toUTCString()}`,
  ];
  if (process.env.NODE_ENV === 'production') options.push('Secure');
  response.setHeader('Set-Cookie', options.join('; '));
}

function clearSessionCookie(response) {
  const options = [`${sessionCookie}=`, 'HttpOnly', 'SameSite=Lax', 'Path=/', 'Max-Age=0'];
  if (process.env.NODE_ENV === 'production') options.push('Secure');
  response.setHeader('Set-Cookie', options.join('; '));
}

function fail(status, message) {
  const error = new Error(message);
  error.status = status;
  throw error;
}

function requiredString(value, name, { min = 1, max = 500 } = {}) {
  if (typeof value !== 'string' || value.trim().length < min || value.trim().length > max) {
    fail(400, `قيمة ${name} غير صالحة.`);
  }
  return value.trim();
}

async function transaction(callback) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await callback(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

async function recordAudit(userId, action, entityType, entityId, metadata = {}) {
  await pool.query(
    `INSERT INTO audit_logs (user_id, action, entity_type, entity_id, metadata)
     VALUES ($1, $2, $3, $4, $5::JSONB)`,
    [userId, action, entityType, entityId || null, JSON.stringify(metadata)],
  );
}

async function requireAuth(request, _response, next) {
  try {
    const token = readAuthToken(request);
    if (!token) return fail(401, 'يرجى تسجيل الدخول أولًا.');
    const claims = verifyJwt(token);
    const result = await pool.query(
      `SELECT u.id, u.full_name, u.email, u.role, u.phone, u.avatar, u.is_active
       FROM auth_sessions s JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = $1 AND s.user_id = $2 AND s.expires_at > NOW()`,
      [hash(token), claims.sub],
    );
    if (!result.rows[0] || !result.rows[0].is_active) {
      return fail(401, 'انتهت الجلسة أو أن الحساب غير نشط. سجّل الدخول مجددًا.');
    }
    request.user = result.rows[0];
    next();
  } catch (error) {
    next(error);
  }
}

function requireRole(...roles) {
  return (request, _response, next) => {
    if (!request.user) return next(Object.assign(new Error('يرجى تسجيل الدخول أولًا.'), { status: 401 }));
    if (!roles.includes(request.user.role)) {
      return next(Object.assign(new Error('ليس لديك صلاحية لتنفيذ هذه العملية.'), { status: 403 }));
    }
    return next();
  };
}

const authenticate = requireAuth;
const authorize = requireRole;

async function canAccessStudent(user, studentId) {
  if (user.role === 'admin' || (studentRoles.has(user.role) && user.id === studentId)) return true;
  if (user.role === 'parent') {
    const result = await pool.query(
      'SELECT 1 FROM parent_child_links WHERE parent_id = $1 AND child_id = $2',
      [user.id, studentId],
    );
    return result.rowCount > 0;
  }
  if (user.role === 'teacher') {
    const result = await pool.query(
      `SELECT 1 FROM student_teachers
       WHERE teacher_id = $1 AND student_id = $2 AND ended_at IS NULL`,
      [user.id, studentId],
    );
    return result.rowCount > 0;
  }
  return false;
}

async function requireStudentAccess(request, studentId) {
  if (!isUuid(studentId)) fail(400, 'معرّف الطالب غير صالح.');
  if (!await canAccessStudent(request.user, studentId)) {
    fail(403, 'ليس لديك صلاحية الوصول إلى بيانات هذا الطالب.');
  }
}

function asyncRoute(handler) {
  return (request, response, next) => Promise.resolve(handler(request, response, next)).catch(next);
}

async function generateAssistantReply(message, history = []) {
  if (!process.env.GEMINI_API_KEY) {
    fail(503, 'خدمة المساعد الذكي غير مهيأة؛ أضف GEMINI_API_KEY إلى إعدادات الخادم.');
  }
  // The primary model, followed by fallbacks tried when a model is unavailable or overloaded.
  const models = [
    process.env.GEMINI_MODEL || 'gemini-3.8-flash',
    'gemini-3.1-flash-lite-preview',
    'gemini-3-flash-preview',
  ];
  let lastError;
  for (const model of models) {
    try {
      const aiResponse = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': process.env.GEMINI_API_KEY,
          },
          signal: AbortSignal.timeout(30_000),
          body: JSON.stringify({
            systemInstruction: {
              parts: [{
                text: 'أنت مساعد تعليمي في منصة نور. أجب ضمن تعليم القرآن والتدبر العام فقط، ولا تصدر فتاوى أو أحكامًا شرعية؛ أحِل الأسئلة الشرعية إلى عالم مؤهل.',
              }],
            },
            contents: [...history, { role: 'user', parts: [{ text: message }] }],
            generationConfig: { maxOutputTokens: 512 },
          }),
        },
      );
      if (aiResponse.status === 503 || aiResponse.status === 429 || aiResponse.status === 404) {
        lastError = new Error(`Gemini model ${model} unavailable (status ${aiResponse.status}).`);
        continue;
      }
      if (!aiResponse.ok) {
        console.error(`Gemini request failed with status ${aiResponse.status}.`);
        fail(502, 'تعذر الحصول على إجابة من المساعد الذكي.');
      }
      const result = await aiResponse.json();
      const assistantMessage = result.candidates?.[0]?.content?.parts
        ?.map((part) => part.text || '')
        .join('')
        .trim();
      if (!assistantMessage) fail(502, 'لم يُرجع المساعد الذكي إجابة صالحة.');
      return assistantMessage;
    } catch (error) {
      if (error.status) throw error;
      lastError = error;
    }
  }
  console.error('Gemini request failed:', lastError?.message);
  fail(502, 'تعذر الاتصال بالمساعد الذكي.');
}

async function fetchPublicJson(url, sourceName) {
  let upstream;
  try {
    upstream = await fetch(url, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(10_000),
    });
  } catch (error) {
    if (['AbortError', 'TimeoutError'].includes(error.name) || error instanceof TypeError) {
      fail(502, `تعذر الاتصال بمصدر ${sourceName}. حاول مرة أخرى.`);
    }
    throw error;
  }
  if (!upstream.ok) fail(502, `تعذر تحميل البيانات من مصدر ${sourceName}.`);
  let payload;
  try {
    payload = await upstream.json();
  } catch (error) {
    if (error instanceof SyntaxError) fail(502, `استجاب مصدر ${sourceName} ببيانات غير صالحة.`);
    throw error;
  }
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    fail(502, `استجاب مصدر ${sourceName} ببيانات غير صالحة.`);
  }
  return payload;
}

const quranApiBase = 'https://api.quran.com/api/v4';
const hisnApiBase = 'https://www.hisnmuslim.com/api/ar';
const adhkarCategoryIds = {
  morning: 27,
  evening: 27,
  morning_evening: 27,
  after_prayer: 25,
};

function normalizeAdhkar(category, payload) {
  const section = Object.entries(payload).find(([, entries]) => Array.isArray(entries));
  if (!section) fail(502, 'استجاب مصدر حصن المسلم بتنسيق أذكار غير متوقع.');
  const [, entries] = section;
  return entries.map((entry, index) => {
    const repetitionCount = entry.REPEAT;
    if (!entry || typeof entry !== 'object' || !Number.isInteger(entry.ID) || typeof entry.ARABIC_TEXT !== 'string'
      || !Number.isInteger(repetitionCount) || repetitionCount < 1) {
      fail(502, 'استجاب مصدر حصن المسلم بذكر غير مكتمل.');
    }
    return {
      id: `${category}-${entry.ID}`,
      title: `ذكر ${index + 1}`,
      content: entry.ARABIC_TEXT,
      category,
      repetition_count: repetitionCount,
    };
  });
}

app.use((request, response, next) => {
  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(request.method)) {
    const origin = request.get('origin');
    if (origin && !allowedOrigins.has(origin) && !devOriginPattern?.test(origin)) {
      return response.status(403).json({ message: 'مصدر الطلب غير مسموح.' });
    }
  }
  next();
});

app.get('/api/health', (_request, response) => response.json({ status: 'ok' }));

app.get('/api/health/db', asyncRoute(async (_request, response) => {
  try {
    await pool.query('SELECT 1');
    response.json({ status: 'ok', database: 'connected' });
  } catch (error) {
    console.error('Neon database connection check failed:', error.message);
    response.status(503).json({
      status: 'error',
      message: 'تعذر الاتصال بقاعدة البيانات. تحقق من إعدادات الخادم.',
    });
  }
}));

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { message: 'محاولات كثيرة. يرجى الانتظار قليلًا ثم المحاولة.' },
});

const publicChatLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { message: 'أرسلت أسئلة كثيرة. يرجى الانتظار قليلًا ثم المحاولة.' },
});

const reviewLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { message: 'أرسلت تقييمات كثيرة. يرجى الانتظار قليلًا ثم المحاولة.' },
});

app.post('/api/auth/register', authLimiter, asyncRoute(async (request, response) => {
  const fullName = requiredString(request.body?.full_name, 'الاسم', { max: 200 });
  const email = requiredString(request.body?.email, 'البريد الإلكتروني', { max: 320 }).toLowerCase();
  const password = requiredString(request.body?.password, 'كلمة المرور', { min: 8, max: 200 });
  const phone = request.body?.phone ?? null;
  const requestedRole = request.body?.role || 'student';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail(400, 'البريد الإلكتروني غير صالح.');
  if (phone !== null && typeof phone !== 'string') fail(400, 'رقم الهاتف غير صالح.');
  if (!roleValues.has(requestedRole) || requestedRole === 'admin' || requestedRole === 'child') {
    fail(400, 'نوع الحساب المطلوب غير متاح للتسجيل العام.');
  }

  const passwordHash = await bcrypt.hash(password, 12);
  const user = await transaction(async (client) => {
    const inserted = await client.query(
      `INSERT INTO users (full_name, email, password_hash, role, phone)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING id, full_name, email, role, phone, avatar`,
      [fullName, email, passwordHash, requestedRole, phone || null],
    );
    const created = inserted.rows[0];
    if (studentRoles.has(requestedRole)) {
      await client.query('INSERT INTO student_profiles (user_id) VALUES ($1)', [created.id]);
      if (requestedRole === 'child') await client.query('INSERT INTO child_profiles (user_id) VALUES ($1)', [created.id]);
    } else if (requestedRole === 'teacher') {
      await client.query('INSERT INTO teacher_profiles (user_id) VALUES ($1)', [created.id]);
    }
    return created;
  });
  const token = await createSession(response, user.id);
  response.status(201).json({ user, token });
}));

async function createSession(response, userId) {
  const token = signJwt(userId);
  const expiresAt = new Date(Date.now() + sessionLifetimeMs);
  await pool.query('DELETE FROM auth_sessions WHERE expires_at <= NOW()');
  await pool.query(
    'INSERT INTO auth_sessions (user_id, token_hash, expires_at) VALUES ($1, $2, $3)',
    [userId, hash(token), expiresAt],
  );
  setSessionCookie(response, token, expiresAt);
  return token;
}

app.post('/api/auth/login', authLimiter, asyncRoute(async (request, response) => {
  const email = requiredString(request.body?.email, 'البريد الإلكتروني', { max: 320 }).toLowerCase();
  const password = requiredString(request.body?.password, 'كلمة المرور', { max: 200 });
  const result = await pool.query(
    `SELECT id, full_name, email, password_hash, role, phone, avatar, is_active
     FROM users WHERE LOWER(email) = $1`,
    [email],
  );
  const user = result.rows[0];
  if (!user || !user.is_active || !await bcrypt.compare(password, user.password_hash)) {
    fail(401, 'البريد الإلكتروني أو كلمة المرور غير صحيحة.');
  }
  const token = await createSession(response, user.id);
  delete user.password_hash;
  delete user.is_active;
  response.json({ user, token });
}));

app.post('/api/auth/logout', authenticate, asyncRoute(async (request, response) => {
  const token = readAuthToken(request);
  await pool.query('DELETE FROM auth_sessions WHERE token_hash = $1', [hash(token)]);
  clearSessionCookie(response);
  response.json({ message: 'تم تسجيل الخروج.' });
}));

app.get('/api/auth/me', authenticate, (request, response) => response.json({ user: request.user }));

app.post('/api/auth/forgot-password', authLimiter, asyncRoute(async (request, response) => {
  const email = requiredString(request.body?.email, 'البريد الإلكتروني', { max: 320 }).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail(400, 'البريد الإلكتروني غير صالح.');
  if (!process.env.SENDGRID_API_KEY || !process.env.EMAIL_FROM || allowedOrigins.size === 0) {
    fail(503, 'استعادة كلمة المرور غير مهيأة. تحقق من SENDGRID_API_KEY وEMAIL_FROM وCLIENT_URL.');
  }

  const userResult = await pool.query(
    'SELECT id, email FROM users WHERE LOWER(email) = $1 AND is_active',
    [email],
  );
  const user = userResult.rows[0];
  if (user) {
    const resetToken = randomBytes(32).toString('base64url');
    const expiresAt = new Date(Date.now() + 60 * 60 * 1000);
    await transaction(async (client) => {
      await client.query(
        'UPDATE password_reset_requests SET used_at = NOW() WHERE user_id = $1 AND used_at IS NULL',
        [user.id],
      );
      await client.query(
        `INSERT INTO password_reset_requests (user_id, token_hash, expires_at)
         VALUES ($1, $2, $3)`,
        [user.id, hash(resetToken), expiresAt],
      );
    });

    const resetUrl = new URL('/reset-password', `${allowedOrigins.values().next().value}/`);
    resetUrl.searchParams.set('token', resetToken);
    try {
      const emailResponse = await fetch('https://api.sendgrid.com/v3/mail/send', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${process.env.SENDGRID_API_KEY}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          personalizations: [{ to: [{ email: user.email }] }],
          from: { email: process.env.EMAIL_FROM },
          subject: 'إعادة تعيين كلمة المرور',
          content: [
            {
              type: 'text/plain',
              value: `لاستعادة كلمة المرور، افتح الرابط التالي خلال ساعة واحدة: ${resetUrl}`,
            },
            {
              type: 'text/html',
              value: `<p>لاستعادة كلمة المرور، افتح الرابط التالي خلال ساعة واحدة:</p><p><a href="${resetUrl}">إعادة تعيين كلمة المرور</a></p>`,
            },
          ],
        }),
      });
      if (!emailResponse.ok) {
        console.error(`SendGrid request failed with status ${emailResponse.status}.`);
        await pool.query(
          'UPDATE password_reset_requests SET used_at = NOW() WHERE token_hash = $1',
          [hash(resetToken)],
        );
        fail(502, 'تعذر إرسال رسالة الاستعادة. حاول مرة أخرى لاحقًا.');
      }
    } catch (error) {
      if (error.status) throw error;
      console.error('SendGrid request failed:', error.message);
      await pool.query(
        'UPDATE password_reset_requests SET used_at = NOW() WHERE token_hash = $1',
        [hash(resetToken)],
      );
      fail(502, 'تعذر الاتصال بخدمة البريد لإرسال رسالة الاستعادة.');
    }
  }

  response.status(202).json({
    message: 'إذا كان البريد مرتبطًا بحساب نشط، فستصلك رسالة استعادة قريبًا.',
  });
}));

app.post('/api/auth/reset-password', authLimiter, asyncRoute(async (request, response) => {
  const resetToken = requiredString(request.body?.token, 'رمز الاستعادة', { max: 200 });
  const password = requiredString(request.body?.password, 'كلمة المرور', { min: 8, max: 200 });
  const passwordHash = await bcrypt.hash(password, 12);
  await transaction(async (client) => {
    const resetRequest = await client.query(
      `SELECT id, user_id FROM password_reset_requests
       WHERE token_hash = $1 AND used_at IS NULL AND expires_at > NOW()
       FOR UPDATE`,
      [hash(resetToken)],
    );
    if (!resetRequest.rows[0]) fail(400, 'رمز الاستعادة غير صالح أو منتهي.');
    const { id, user_id: userId } = resetRequest.rows[0];
    const updatedUser = await client.query(
      'UPDATE users SET password_hash = $2, updated_at = NOW() WHERE id = $1 AND is_active RETURNING id',
      [userId, passwordHash],
    );
    if (!updatedUser.rowCount) fail(400, 'تعذر تحديث الحساب باستخدام رمز الاستعادة.');
    await client.query(
      'UPDATE password_reset_requests SET used_at = NOW() WHERE id = $1',
      [id],
    );
    await client.query('DELETE FROM auth_sessions WHERE user_id = $1', [userId]);
  });
  clearSessionCookie(response);
  response.json({ message: 'تم تحديث كلمة المرور. سجّل الدخول مجددًا.' });
}));

app.get('/api/students/me', authenticate, authorize('student', 'child'), asyncRoute(async (request, response) => {
  const result = await pool.query(
    `SELECT u.id, u.full_name, u.email, u.role, u.phone, u.avatar, c.date_of_birth
     FROM users u LEFT JOIN child_profiles c ON c.user_id = u.id WHERE u.id = $1`,
    [request.user.id],
  );
  response.json({ student: result.rows[0] });
}));

app.put('/api/students/me', authenticate, authorize('student', 'child'), asyncRoute(async (request, response) => {
  const fullName = request.body?.full_name === undefined
    ? request.user.full_name
    : requiredString(request.body.full_name, 'الاسم', { max: 200 });
  const phone = request.body?.phone === undefined ? request.user.phone : request.body.phone;
  const avatar = request.body?.avatar === undefined ? request.user.avatar : request.body.avatar;
  if (phone !== null && phone !== undefined && typeof phone !== 'string') fail(400, 'رقم الهاتف غير صالح.');
  if (avatar !== null && avatar !== undefined && typeof avatar !== 'string') fail(400, 'الصورة غير صالحة.');
  const result = await pool.query(
    `UPDATE users SET full_name = $2, phone = $3, avatar = $4, updated_at = NOW()
     WHERE id = $1 RETURNING id, full_name, email, role, phone, avatar`,
    [request.user.id, fullName, phone || null, avatar || null],
  );
  response.json({ student: result.rows[0] });
}));

app.get('/api/students/:id', authenticate, asyncRoute(async (request, response) => {
  await requireStudentAccess(request, request.params.id);
  const result = await pool.query(
    `SELECT u.id, u.full_name, u.role, u.phone, u.avatar, c.date_of_birth
     FROM users u LEFT JOIN child_profiles c ON c.user_id = u.id WHERE u.id = $1`,
    [request.params.id],
  );
  if (!result.rows[0]) fail(404, 'الطالب غير موجود.');
  response.json({ student: result.rows[0] });
}));

app.get('/api/students/:id/progress', authenticate, asyncRoute(async (request, response) => {
  await requireStudentAccess(request, request.params.id);
  const result = await pool.query(
    `SELECT p.*, t.full_name AS teacher_name
     FROM progress_records p LEFT JOIN users t ON t.id = p.teacher_id
     WHERE p.student_id = $1 ORDER BY p.created_at DESC`,
    [request.params.id],
  );
  response.json({ progress: result.rows });
}));

app.get('/api/students/:id/sessions', authenticate, asyncRoute(async (request, response) => {
  await requireStudentAccess(request, request.params.id);
  const result = await pool.query(
    `SELECT s.*, teacher.full_name AS teacher_name, a.status AS attendance_status
     FROM sessions s JOIN users teacher ON teacher.id = s.teacher_id
     LEFT JOIN attendance a ON a.session_id = s.id
     WHERE s.student_id = $1 ORDER BY s.scheduled_at DESC`,
    [request.params.id],
  );
  response.json({ sessions: result.rows });
}));

app.get('/api/students/:id/session-balance', authenticate, asyncRoute(async (request, response) => {
  await requireStudentAccess(request, request.params.id);
  const result = await pool.query('SELECT * FROM session_balances WHERE student_id = $1', [request.params.id]);
  response.json({ balance: result.rows[0] || { student_id: request.params.id, total_sessions: 0, used_sessions: 0, remaining_sessions: 0 } });
}));

app.get('/api/students/me/qr', authenticate, authorize('student', 'child'), asyncRoute(async (request, response) => {
  const active = await pool.query(
    'SELECT id FROM student_qr_codes WHERE student_id = $1 AND is_active AND (expires_at IS NULL OR expires_at > NOW())',
    [request.user.id],
  );
  let token;
  if (active.rowCount > 0) {
    // QR secrets are stored as hashes, so return a new secret rather than expose a stored credential.
    token = randomBytes(32).toString('base64url');
    await pool.query(
      'UPDATE student_qr_codes SET is_active = FALSE, updated_at = NOW() WHERE student_id = $1 AND is_active',
      [request.user.id],
    );
  } else {
    token = randomBytes(32).toString('base64url');
  }
  await pool.query(
    'INSERT INTO student_qr_codes (student_id, token_hash) VALUES ($1, $2)',
    [request.user.id, hash(token)],
  );
  response.json({ token });
}));

app.post('/api/students/:id/qr/regenerate', authenticate, asyncRoute(async (request, response) => {
  const studentId = request.params.id;
  if (request.user.role !== 'admin'
    && (!studentRoles.has(request.user.role) || request.user.id !== studentId)) {
    fail(403, 'ليس لديك صلاحية لإعادة إصدار هذا الرمز.');
  }
  if (!isUuid(studentId)) fail(400, 'معرّف الطالب غير صالح.');
  const token = randomBytes(32).toString('base64url');
  await transaction(async (client) => {
    await client.query(
      'UPDATE student_qr_codes SET is_active = FALSE, updated_at = NOW() WHERE student_id = $1 AND is_active',
      [studentId],
    );
    await client.query(
      'INSERT INTO student_qr_codes (student_id, token_hash) VALUES ($1, $2)',
      [studentId, hash(token)],
    );
  });
  response.json({ token });
}));

app.post('/api/wirds', authenticate, authorize('student', 'child'), asyncRoute(async (request, response) => {
  const description = requiredString(request.body?.wird_description, 'وصف الورد', { max: 2000 });
  const start = requiredString(request.body?.start_reference, 'بداية الورد', { max: 200 });
  const end = requiredString(request.body?.end_reference, 'نهاية الورد', { max: 200 });
  const created = await transaction(async (client) => {
    await client.query('UPDATE daily_wirds SET is_active = FALSE WHERE student_id = $1 AND is_active', [request.user.id]);
    return client.query(
      `INSERT INTO daily_wirds (student_id, wird_description, start_reference, end_reference)
       VALUES ($1, $2, $3, $4) RETURNING *`,
      [request.user.id, description, start, end],
    );
  });
  response.status(201).json({ wird: created.rows[0] });
}));

app.get('/api/wirds/me', authenticate, authorize('student', 'child'), asyncRoute(async (request, response) => {
  const result = await pool.query(
    'SELECT * FROM daily_wirds WHERE student_id = $1 AND is_active',
    [request.user.id],
  );
  response.json({ wird: result.rows[0] || null });
}));

app.put('/api/wirds/:id', authenticate, authorize('student', 'child'), asyncRoute(async (request, response) => {
  if (!isUuid(request.params.id)) fail(400, 'معرّف الورد غير صالح.');
  const fields = {
    wird_description: request.body?.wird_description,
    start_reference: request.body?.start_reference,
    end_reference: request.body?.end_reference,
  };
  const updates = [];
  const values = [request.params.id, request.user.id];
  for (const [column, value] of Object.entries(fields)) {
    if (value !== undefined) {
      values.push(requiredString(value, column, { max: column === 'wird_description' ? 2000 : 200 }));
      updates.push(`${column} = $${values.length}`);
    }
  }
  if (!updates.length) fail(400, 'أرسل حقلًا واحدًا على الأقل للتعديل.');
  const result = await pool.query(
    `UPDATE daily_wirds SET ${updates.join(', ')}
     WHERE id = $1 AND student_id = $2 AND is_active RETURNING *`,
    values,
  );
  if (!result.rows[0]) fail(404, 'الورد النشط غير موجود.');
  response.json({ wird: result.rows[0] });
}));

app.post('/api/wirds/:id/complete', authenticate, authorize('student', 'child'), asyncRoute(async (request, response) => {
  if (!isUuid(request.params.id)) fail(400, 'معرّف الورد غير صالح.');
  const result = await pool.query(
    `INSERT INTO daily_wird_completions (student_id, wird_id, completion_date, is_completed, completed_at)
     SELECT $1, id, CURRENT_DATE, TRUE, NOW()
     FROM daily_wirds WHERE id = $2 AND student_id = $1 AND is_active
     ON CONFLICT (student_id, completion_date)
     DO UPDATE SET wird_id = EXCLUDED.wird_id, is_completed = TRUE, completed_at = NOW()
     RETURNING *`,
    [request.user.id, request.params.id],
  );
  if (!result.rows[0]) fail(404, 'الورد النشط غير موجود.');
  response.json({ completion: result.rows[0] });
}));

app.get('/api/wirds/me/history', authenticate, authorize('student', 'child'), asyncRoute(async (request, response) => {
  const result = await pool.query(
    `SELECT c.*, w.wird_description, w.start_reference, w.end_reference
     FROM daily_wird_completions c JOIN daily_wirds w ON w.id = c.wird_id
     WHERE c.student_id = $1 ORDER BY c.completion_date DESC`,
    [request.user.id],
  );
  response.json({ history: result.rows });
}));

app.get('/api/baqarah/me/today', authenticate, authorize('student', 'child'), asyncRoute(async (request, response) => {
  const result = await pool.query(
    'SELECT * FROM baqarah_daily_completions WHERE student_id = $1 AND completion_date = CURRENT_DATE',
    [request.user.id],
  );
  response.json({ reading: result.rows[0] || { student_id: request.user.id, is_completed: false } });
}));

app.post('/api/baqarah/me/complete', authenticate, authorize('student', 'child'), asyncRoute(async (request, response) => {
  const lastAyah = request.body?.last_ayah ?? null;
  const lastPage = request.body?.last_page ?? null;
  if (lastAyah !== null && (!Number.isInteger(lastAyah) || lastAyah < 1 || lastAyah > 286)) fail(400, 'رقم الآية غير صالح.');
  if (lastPage !== null && (!Number.isInteger(lastPage) || lastPage < 1 || lastPage > 604)) fail(400, 'رقم الصفحة غير صالح.');
  const result = await pool.query(
    `INSERT INTO baqarah_daily_completions
      (student_id, completion_date, last_ayah, last_page, notes, is_completed, completed_at)
     VALUES ($1, CURRENT_DATE, $2, $3, $4, TRUE, NOW())
     ON CONFLICT (student_id, completion_date)
     DO UPDATE SET last_ayah = COALESCE(EXCLUDED.last_ayah, baqarah_daily_completions.last_ayah),
       last_page = COALESCE(EXCLUDED.last_page, baqarah_daily_completions.last_page),
       notes = COALESCE(EXCLUDED.notes, baqarah_daily_completions.notes),
       is_completed = TRUE, completed_at = NOW()
     RETURNING *`,
    [request.user.id, lastAyah, lastPage, request.body?.notes || null],
  );
  response.json({ reading: result.rows[0] });
}));

app.get('/api/baqarah/me/history', authenticate, authorize('student', 'child'), asyncRoute(async (request, response) => {
  const result = await pool.query(
    'SELECT * FROM baqarah_daily_completions WHERE student_id = $1 ORDER BY completion_date DESC',
    [request.user.id],
  );
  response.json({ history: result.rows });
}));

app.get('/api/students/:id/baqarah/history', authenticate, asyncRoute(async (request, response) => {
  await requireStudentAccess(request, request.params.id);
  const result = await pool.query(
    'SELECT * FROM baqarah_daily_completions WHERE student_id = $1 ORDER BY completion_date DESC',
    [request.params.id],
  );
  response.json({ history: result.rows });
}));

app.get('/api/teachers', asyncRoute(async (_request, response) => {
  const payload = await getCachedPublicJson('teachers', async () => {
    const result = await pool.query(
      `SELECT u.id, u.full_name, u.avatar, t.bio, t.specialization, t.experience_years
       FROM teacher_profiles t JOIN users u ON u.id = t.user_id
       WHERE u.is_active AND t.is_approved ORDER BY u.full_name`,
    );
    return { teachers: result.rows };
  });
  response.set('Cache-Control', 'public, max-age=30, stale-while-revalidate=300');
  response.json(payload);
}));

app.get('/api/teachers/:id', asyncRoute(async (request, response) => {
  if (!isUuid(request.params.id)) fail(400, 'معرّف المحفظ غير صالح.');
  const result = await pool.query(
    `SELECT u.id, u.full_name, u.avatar, t.bio, t.specialization, t.experience_years
     FROM teacher_profiles t JOIN users u ON u.id = t.user_id
     WHERE u.id = $1 AND u.is_active AND t.is_approved`,
    [request.params.id],
  );
  if (!result.rows[0]) fail(404, 'المحفظ غير موجود.');
  response.json({ teacher: result.rows[0] });
}));

app.get('/api/teachers/:id/availability', asyncRoute(async (request, response) => {
  if (!isUuid(request.params.id)) fail(400, 'معرّف المحفظ غير صالح.');
  const result = await pool.query(
    `SELECT id, teacher_id, starts_at, ends_at FROM teacher_availability_slots
     WHERE teacher_id = $1 AND is_open AND starts_at > NOW() ORDER BY starts_at`,
    [request.params.id],
  );
  response.json({ availability: result.rows });
}));

app.get('/api/teacher/profile', authenticate, authorize('teacher'), asyncRoute(async (request, response) => {
  const result = await pool.query(
    `SELECT u.id, u.full_name, u.email, u.phone, u.avatar, u.is_active,
       t.bio, t.specialization, t.experience_years, t.is_approved
     FROM users u JOIN teacher_profiles t ON t.user_id = u.id
     WHERE u.id = $1`,
    [request.user.id],
  );
  if (!result.rows[0]) fail(404, 'ملف المحفظ غير موجود.');
  await recordAudit(request.user.id, 'teacher_approval_updated', 'teacher', result.rows[0].user_id, { is_approved: result.rows[0].is_approved });
  response.json({ teacher: result.rows[0] });
}));

app.put('/api/teacher/profile', authenticate, authorize('teacher'), asyncRoute(async (request, response) => {
  const bio = request.body?.bio === undefined
    ? undefined : (request.body.bio === '' ? null : requiredString(request.body.bio, 'النبذة', { max: 5000 }));
  const specialization = request.body?.specialization === undefined
    ? undefined : (request.body.specialization === '' ? null : requiredString(request.body.specialization, 'التخصص', { max: 200 }));
  let experienceYears;
  if (request.body?.experience_years !== undefined) {
    experienceYears = request.body.experience_years === '' || request.body.experience_years === null
      ? null : Number(request.body.experience_years);
    if (experienceYears !== null && (!Number.isInteger(experienceYears) || experienceYears < 0 || experienceYears > 80)) {
      fail(400, 'سنوات الخبرة غير صالحة.');
    }
  }
  if (bio === undefined && specialization === undefined && experienceYears === undefined) {
    fail(400, 'أرسل حقلًا واحدًا على الأقل للتعديل.');
  }
  const values = [request.user.id];
  const updates = [];
  for (const [field, value] of [['bio', bio], ['specialization', specialization], ['experience_years', experienceYears]]) {
    if (value === undefined) continue;
    values.push(value);
    updates.push(`${field} = $${values.length}`);
  }
  const result = await pool.query(
    `UPDATE teacher_profiles SET ${updates.join(', ')}, updated_at = NOW()
     WHERE user_id = $1 RETURNING user_id, bio, specialization, experience_years, is_approved`,
    values,
  );
  if (!result.rows[0]) fail(404, 'ملف المحفظ غير موجود.');
  response.json({ teacher: { ...result.rows[0], full_name: request.user.full_name, email: request.user.email } });
}));

app.get('/api/teacher/availability', authenticate, authorize('teacher'), asyncRoute(async (request, response) => {
  const result = await pool.query(
    `SELECT id, starts_at, ends_at, is_open FROM teacher_availability_slots
     WHERE teacher_id = $1 AND starts_at > NOW() ORDER BY starts_at`,
    [request.user.id],
  );
  response.json({ availability: result.rows });
}));

app.post('/api/teacher/availability', authenticate, authorize('teacher', 'admin'), asyncRoute(async (request, response) => {
  const teacherId = request.user.role === 'admin' ? request.body?.teacher_id : request.user.id;
  if (!isUuid(teacherId)) fail(400, 'معرّف المحفظ غير صالح.');
  const startsAt = new Date(request.body?.starts_at);
  const endsAt = new Date(request.body?.ends_at);
  if (!Number.isFinite(startsAt.getTime()) || !Number.isFinite(endsAt.getTime())
    || endsAt <= startsAt || endsAt - startsAt < 60_000 || startsAt <= new Date()) {
    fail(400, 'وقت التوفر غير صالح.');
  }
  const slot = await transaction(async (client) => {
    const profile = await client.query(
      `SELECT t.user_id FROM teacher_profiles t JOIN users u ON u.id = t.user_id
       WHERE t.user_id = $1 AND u.is_active AND (t.is_approved OR $2) FOR UPDATE OF t`,
      [teacherId, request.user.role === 'admin'],
    );
    if (!profile.rowCount) fail(403, 'يجب اعتماد حساب المحفظ قبل إضافة المواعيد.');
    const overlap = await client.query(
      `SELECT 1 FROM teacher_availability_slots
       WHERE teacher_id = $1
         AND tstzrange(starts_at, ends_at, '[)') && tstzrange($2::timestamptz, $3::timestamptz, '[)')
       LIMIT 1`,
      [teacherId, startsAt, endsAt],
    );
    if (overlap.rowCount) fail(409, 'يتداخل هذا الموعد مع فترة موجودة للمحفظ.');
    const inserted = await client.query(
      `INSERT INTO teacher_availability_slots (teacher_id, starts_at, ends_at)
       VALUES ($1, $2, $3) RETURNING *`,
      [teacherId, startsAt, endsAt],
    );
    return inserted.rows[0];
  });
  response.status(201).json({ availability: slot });
}));

app.delete('/api/teacher/availability/:id', authenticate, authorize('teacher'), asyncRoute(async (request, response) => {
  if (!isUuid(request.params.id)) fail(400, 'معرّف الموعد غير صالح.');
  const result = await pool.query(
    `UPDATE teacher_availability_slots SET is_open = FALSE
     WHERE id = $1 AND teacher_id = $2 AND is_open
       AND NOT EXISTS (SELECT 1 FROM sessions WHERE availability_slot_id = $1)
     RETURNING id`,
    [request.params.id, request.user.id],
  );
  if (!result.rows[0]) fail(404, 'الموعد غير موجود أو تم حجزه مسبقًا.');
  response.status(204).end();
}));

app.get('/api/teacher/students', authenticate, authorize('teacher', 'admin'), asyncRoute(async (request, response) => {
  const teacherId = request.user.role === 'admin' && request.query.teacher_id
    ? request.query.teacher_id : request.user.id;
  if (!isUuid(teacherId)) fail(400, 'معرّف المحفظ غير صالح.');
  const result = await pool.query(
    `SELECT u.id, u.full_name, u.avatar, u.role
     FROM student_teachers st JOIN users u ON u.id = st.student_id
     WHERE st.teacher_id = $1 AND st.ended_at IS NULL ORDER BY u.full_name`,
    [teacherId],
  );
  response.json({ students: result.rows });
}));

app.get('/api/teacher/sessions', authenticate, authorize('teacher', 'admin'), asyncRoute(async (request, response) => {
  const teacherId = request.user.role === 'admin' && request.query.teacher_id
    ? request.query.teacher_id : request.user.id;
  if (!isUuid(teacherId)) fail(400, 'معرّف المحفظ غير صالح.');
  const result = await pool.query(
    `SELECT s.*, u.full_name AS student_name, a.status AS attendance_status
     FROM sessions s JOIN users u ON u.id = s.student_id LEFT JOIN attendance a ON a.session_id = s.id
     WHERE s.teacher_id = $1 ORDER BY s.scheduled_at DESC`,
    [teacherId],
  );
  response.json({ sessions: result.rows });
}));

app.post('/api/teacher/scan-qr', authenticate, authorize('teacher', 'admin'), asyncRoute(async (request, response) => {
  const token = requiredString(request.body?.token, 'رمز QR', { max: 200 });
  const qr = await pool.query(
    `SELECT student_id FROM student_qr_codes
     WHERE token_hash = $1 AND is_active AND (expires_at IS NULL OR expires_at > NOW())`,
    [hash(token)],
  );
  if (!qr.rows[0]) fail(404, 'رمز QR غير صالح أو منتهي.');
  const studentId = qr.rows[0].student_id;
  if (!await canAccessStudent(request.user, studentId)) fail(403, 'هذا الطالب غير مرتبط بحسابك.');
  response.json({ profile: await getStudentSummary(studentId) });
}));

async function getStudentSummary(studentId) {
  const [profile, progress, sessions, balance, wird, baqarah, notes] = await Promise.all([
    pool.query(
      `SELECT u.id, u.full_name, u.role, u.avatar, c.date_of_birth,
        parent.full_name AS parent_name
       FROM users u LEFT JOIN child_profiles c ON c.user_id = u.id
       LEFT JOIN parent_child_links pcl ON pcl.child_id = u.id
       LEFT JOIN users parent ON parent.id = pcl.parent_id
       WHERE u.id = $1 LIMIT 1`,
      [studentId],
    ),
    pool.query('SELECT * FROM progress_records WHERE student_id = $1 ORDER BY created_at DESC LIMIT 10', [studentId]),
    pool.query(
      `SELECT s.*, a.status AS attendance_status FROM sessions s
       LEFT JOIN attendance a ON a.session_id = s.id
       WHERE s.student_id = $1 ORDER BY s.scheduled_at DESC LIMIT 20`,
      [studentId],
    ),
    pool.query('SELECT * FROM session_balances WHERE student_id = $1', [studentId]),
    pool.query('SELECT * FROM daily_wirds WHERE student_id = $1 AND is_active', [studentId]),
    pool.query(
      'SELECT * FROM baqarah_daily_completions WHERE student_id = $1 AND completion_date = CURRENT_DATE',
      [studentId],
    ),
    pool.query(
      `SELECT tn.id, tn.note, tn.created_at, t.full_name AS teacher_name
       FROM teacher_notes tn JOIN users t ON t.id = tn.teacher_id
       WHERE tn.student_id = $1 ORDER BY tn.created_at DESC LIMIT 20`,
      [studentId],
    ),
  ]);
  return {
    student: profile.rows[0],
    progress: progress.rows,
    sessions: sessions.rows,
    balance: balance.rows[0] || { total_sessions: 0, used_sessions: 0, remaining_sessions: 0 },
    wird: wird.rows[0] || null,
    baqarah: baqarah.rows[0] || { is_completed: false },
    notes: notes.rows,
  };
}

app.get('/api/teacher/students/:id/profile', authenticate, authorize('teacher', 'admin'), asyncRoute(async (request, response) => {
  await requireStudentAccess(request, request.params.id);
  response.json({ profile: await getStudentSummary(request.params.id) });
}));

app.post('/api/teacher/students/:id/notes', authenticate, authorize('teacher', 'admin'), asyncRoute(async (request, response) => {
  const studentId = request.params.id;
  await requireStudentAccess(request, studentId);
  const note = requiredString(request.body?.note, 'الملاحظة', { max: 2000 });
  const teacherId = request.user.role === 'teacher' ? request.user.id : request.body?.teacher_id || request.user.id;
  const result = await pool.query(
    'INSERT INTO teacher_notes (student_id, teacher_id, note) VALUES ($1, $2, $3) RETURNING id, student_id, teacher_id, note, created_at',
    [studentId, teacherId, note],
  );
  await recordAudit(request.user.id, 'teacher_note_added', 'teacher_note', result.rows[0].id, { student_id: studentId });
  response.status(201).json({ note: result.rows[0] });
}));

app.get('/api/teacher/students/:id/notes', authenticate, authorize('teacher', 'admin'), asyncRoute(async (request, response) => {
  await requireStudentAccess(request, request.params.id);
  const result = await pool.query(
    `SELECT tn.id, tn.note, tn.created_at, t.full_name AS teacher_name
     FROM teacher_notes tn JOIN users t ON t.id = tn.teacher_id
     WHERE tn.student_id = $1 ORDER BY tn.created_at DESC LIMIT 50`,
    [request.params.id],
  );
  response.json({ notes: result.rows });
}));

app.get('/api/parent/children/:id/notes', authenticate, authorize('parent'), asyncRoute(async (request, response) => {
  await requireStudentAccess(request, request.params.id);
  const result = await pool.query(
    `SELECT tn.id, tn.note, tn.created_at, t.full_name AS teacher_name
     FROM teacher_notes tn JOIN users t ON t.id = tn.teacher_id
     WHERE tn.student_id = $1 ORDER BY tn.created_at DESC LIMIT 20`,
    [request.params.id],
  );
  response.json({ notes: result.rows });
}));

app.put('/api/teacher/students/:id/progress', authenticate, authorize('teacher', 'admin'), asyncRoute(async (request, response) => {  const studentId = request.params.id;
  await requireStudentAccess(request, studentId);
  const surah = Number(request.body?.surah_number);
  const startAyah = Number(request.body?.start_ayah);
  const endAyah = Number(request.body?.end_ayah);
  const juz = request.body?.juz_number == null ? null : Number(request.body.juz_number);
  const progressType = request.body?.progress_type || 'memorization';
  if (!Number.isInteger(surah) || surah < 1 || surah > 114
    || !Number.isInteger(startAyah) || startAyah < 1
    || !Number.isInteger(endAyah) || endAyah < startAyah
    || (juz !== null && (!Number.isInteger(juz) || juz < 1 || juz > 30))
    || !['memorization', 'revision'].includes(progressType)) {
    fail(400, 'بيانات تقدم الحفظ غير صالحة.');
  }
  const teacherId = request.user.role === 'teacher' ? request.user.id : request.body?.teacher_id || null;
  const result = await pool.query(
    `INSERT INTO progress_records
      (student_id, teacher_id, progress_type, surah_number, start_ayah, end_ayah, juz_number, notes)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING *`,
    [studentId, teacherId, progressType, surah, startAyah, endAyah, juz, request.body?.notes || null],
  );
  await recordAudit(request.user.id, 'progress_recorded', 'progress', result.rows[0].id, { student_id: studentId, progress_type: progressType });
  response.status(201).json({ progress: result.rows[0] });
}));

app.post('/api/sessions', authenticate, authorize('student', 'child', 'admin'), asyncRoute(async (request, response) => {
  const studentId = request.user.role === 'admin' ? request.body?.student_id : request.user.id;
  const slotId = request.body?.availability_slot_id;
  if (!isUuid(studentId) || !isUuid(slotId)) fail(400, 'اختر موعدًا متاحًا صالحًا.');
  const session = await transaction(async (client) => {
    const slot = await client.query(
      `UPDATE teacher_availability_slots s SET is_open = FALSE
       FROM teacher_profiles t JOIN users u ON u.id = t.user_id
       WHERE s.id = $1 AND s.is_open AND s.starts_at > NOW()
         AND t.user_id = s.teacher_id AND t.is_approved AND u.is_active
       RETURNING s.teacher_id, s.starts_at, s.ends_at`,
      [slotId],
    );
    if (!slot.rows[0]) fail(409, 'هذا الموعد لم يعد متاحًا.');
    const teacherId = slot.rows[0].teacher_id;
    await client.query('SELECT user_id FROM teacher_profiles WHERE user_id = $1 FOR UPDATE', [teacherId]);
    await client.query('SELECT user_id FROM student_profiles WHERE user_id = $1 FOR UPDATE', [studentId]);
    const balance = await client.query(
      'SELECT COALESCE(SUM(amount_delta), 0)::INTEGER AS remaining FROM session_credit_transactions WHERE student_id = $1',
      [studentId],
    );
    if (balance.rows[0].remaining < 1) fail(409, 'لا يوجد رصيد كافٍ لحجز جلسة.');
    if (request.user.role !== 'admin') {
      await client.query(
        `INSERT INTO student_teachers (student_id, teacher_id)
         VALUES ($1, $2) ON CONFLICT DO NOTHING`,
        [studentId, teacherId],
      );
    }
    const duration = Math.floor((new Date(slot.rows[0].ends_at) - new Date(slot.rows[0].starts_at)) / 60000);
    const inserted = await client.query(
      `INSERT INTO sessions
        (teacher_id, student_id, availability_slot_id, scheduled_at, duration_minutes)
       VALUES ($1, $2, $3, $4, $5) RETURNING *`,
      [teacherId, studentId, slotId, slot.rows[0].starts_at, duration],
    );
    return inserted.rows[0];
  });
  response.status(201).json({ session });
}));

app.get('/api/sessions/me', authenticate, asyncRoute(async (request, response) => {
  if (!studentRoles.has(request.user.role) && request.user.role !== 'teacher' && request.user.role !== 'admin') {
    fail(403, 'ليس لديك صلاحية عرض الجلسات.');
  }
  const column = studentRoles.has(request.user.role) ? 's.student_id' : 's.teacher_id';
  const result = await pool.query(
    `SELECT s.*, student.full_name AS student_name, teacher.full_name AS teacher_name,
       a.status AS attendance_status
     FROM sessions s JOIN users student ON student.id = s.student_id
     JOIN users teacher ON teacher.id = s.teacher_id
     LEFT JOIN attendance a ON a.session_id = s.id
     WHERE ${column} = $1 ORDER BY s.scheduled_at DESC`,
    [request.user.id],
  );
  response.json({ sessions: result.rows });
}));

app.get('/api/sessions/:id', authenticate, asyncRoute(async (request, response) => {
  if (!isUuid(request.params.id)) fail(400, 'معرّف الجلسة غير صالح.');
  const result = await pool.query(
    `SELECT s.*, a.status AS attendance_status FROM sessions s
     LEFT JOIN attendance a ON a.session_id = s.id WHERE s.id = $1`,
    [request.params.id],
  );
  const session = result.rows[0];
  if (!session) fail(404, 'الجلسة غير موجودة.');
  if (request.user.role !== 'admin'
    && request.user.id !== session.student_id
    && request.user.id !== session.teacher_id
    && !await canAccessStudent(request.user, session.student_id)) {
    fail(403, 'ليس لديك صلاحية الوصول إلى هذه الجلسة.');
  }
  response.json({ session });
}));

app.put('/api/sessions/:id/status', authenticate, asyncRoute(async (request, response) => {
  if (!isUuid(request.params.id)) fail(400, 'معرّف الجلسة غير صالح.');
  const status = request.body?.status;
  if (!['scheduled', 'completed', 'cancelled'].includes(status)) fail(400, 'حالة الجلسة غير صالحة.');
  const result = await transaction(async (client) => {
    const locked = await client.query('SELECT * FROM sessions WHERE id = $1 FOR UPDATE', [request.params.id]);
    const session = locked.rows[0];
    if (!session) fail(404, 'الجلسة غير موجودة.');
    if (request.user.role !== 'admin' && request.user.id !== session.teacher_id) {
      fail(403, 'المحفظ أو المدير فقط يستطيع تعديل حالة الجلسة.');
    }
    if (session.status === 'cancelled' && status !== 'cancelled') fail(409, 'لا يمكن إعادة فتح جلسة ملغاة.');
    if (session.status === 'completed' && status !== 'completed') {
      fail(409, 'لا يمكن إلغاء جلسة مكتملة أو تغيير حالتها.');
    }
    if (status === 'completed') {
      const attendance = await client.query(
        'SELECT 1 FROM attendance WHERE session_id = $1 AND status = $2',
        [session.id, 'present'],
      );
      if (!attendance.rowCount) fail(409, 'سجّل الحضور قبل إنهاء الجلسة.');
    }
    const updated = await client.query(
      'UPDATE sessions SET status = $2, updated_at = NOW() WHERE id = $1 RETURNING *',
      [session.id, status],
    );
    if (status === 'cancelled' && session.availability_slot_id) {
      await client.query(
        'UPDATE teacher_availability_slots SET is_open = TRUE WHERE id = $1 AND starts_at > NOW()',
        [session.availability_slot_id],
      );
    }
    return updated.rows[0];
  });
  response.json({ session: result });
}));

app.post('/api/sessions/:id/attendance', authenticate, authorize('teacher', 'admin'), asyncRoute(async (request, response) => {
  if (!isUuid(request.params.id)) fail(400, 'معرّف الجلسة غير صالح.');
  const status = request.body?.status;
  if (!['present', 'absent'].includes(status)) fail(400, 'حالة الحضور غير صالحة.');
  const attendance = await transaction(async (client) => {
    const result = await client.query('SELECT * FROM sessions WHERE id = $1 FOR UPDATE', [request.params.id]);
    const session = result.rows[0];
    if (!session) fail(404, 'الجلسة غير موجودة.');
    if (request.user.role !== 'admin' && request.user.id !== session.teacher_id) {
      fail(403, 'المحفظ المسؤول أو المدير فقط يستطيع تسجيل الحضور.');
    }
    if (session.status === 'cancelled') fail(409, 'لا يمكن تسجيل حضور جلسة ملغاة.');
    const existing = await client.query('SELECT * FROM attendance WHERE session_id = $1 FOR UPDATE', [session.id]);
    if (existing.rows[0]?.status === 'present' && status === 'absent') {
      fail(409, 'لا يمكن تغيير حضور مسجل إلى غياب؛ راجع المدير لتصحيح السجل.');
    }
    if (status === 'present' && existing.rows[0]?.status !== 'present') {
      await client.query('SELECT user_id FROM student_profiles WHERE user_id = $1 FOR UPDATE', [session.student_id]);
      const balance = await client.query(
        'SELECT COALESCE(SUM(amount_delta), 0)::INTEGER AS remaining FROM session_credit_transactions WHERE student_id = $1',
        [session.student_id],
      );
      if (balance.rows[0].remaining < 1) fail(409, 'لا يوجد رصيد جلسات كافٍ لتسجيل الحضور.');
      await client.query(
        `INSERT INTO session_credit_transactions
          (student_id, amount_delta, reason, session_id, created_by)
         VALUES ($1, -1, 'attendance', $2, $3)`,
        [session.student_id, session.id, request.user.id],
      );
    }
    const saved = await client.query(
      `INSERT INTO attendance (session_id, status, recorded_by)
       VALUES ($1, $2, $3)
       ON CONFLICT (session_id) DO UPDATE SET
         status = EXCLUDED.status, recorded_by = EXCLUDED.recorded_by, recorded_at = NOW()
       RETURNING *`,
      [session.id, status, request.user.id],
    );
    return saved.rows[0];
  });
  await recordAudit(request.user.id, 'attendance_recorded', 'attendance', attendance.id, { status });
  response.json({ attendance });
}));

app.get('/api/students/:id/attendance', authenticate, asyncRoute(async (request, response) => {
  await requireStudentAccess(request, request.params.id);
  const result = await pool.query(
    `SELECT a.*, s.scheduled_at, s.teacher_id, t.full_name AS teacher_name
     FROM attendance a JOIN sessions s ON s.id = a.session_id
     JOIN users t ON t.id = s.teacher_id WHERE s.student_id = $1 ORDER BY s.scheduled_at DESC`,
    [request.params.id],
  );
  response.json({ attendance: result.rows });
}));

app.post('/api/parent/children', authenticate, authorize('parent'), asyncRoute(async (request, response) => {
  const fullName = requiredString(request.body?.full_name, 'اسم الطفل', { max: 200 });
  const email = requiredString(request.body?.email, 'البريد الإلكتروني للطفل', { max: 320 }).toLowerCase();
  const password = requiredString(request.body?.password, 'كلمة المرور', { min: 8, max: 200 });
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail(400, 'البريد الإلكتروني للطفل غير صالح.');
  const dateOfBirth = request.body?.date_of_birth || null;
  if (dateOfBirth && !isDateOnly(dateOfBirth)) {
    fail(400, 'تاريخ الميلاد غير صالح.');
  }
  const child = await transaction(async (client) => {
    const inserted = await client.query(
      `INSERT INTO users (full_name, email, password_hash, role)
       VALUES ($1, $2, $3, 'child') RETURNING id, full_name, email, role`,
      [fullName, email, await bcrypt.hash(password, 12)],
    );
    const user = inserted.rows[0];
    await client.query('INSERT INTO student_profiles (user_id) VALUES ($1)', [user.id]);
    await client.query(
      'INSERT INTO child_profiles (user_id, date_of_birth) VALUES ($1, $2)',
      [user.id, dateOfBirth],
    );
    await client.query(
      'INSERT INTO parent_child_links (parent_id, child_id, relationship) VALUES ($1, $2, $3)',
      [request.user.id, user.id, request.body?.relationship || null],
    );
    return user;
  });
  response.status(201).json({ child });
}));

app.get('/api/parent/children', authenticate, authorize('parent'), asyncRoute(async (request, response) => {
  const result = await pool.query(
    `SELECT u.id, u.full_name, u.avatar, c.date_of_birth
     FROM parent_child_links pcl JOIN users u ON u.id = pcl.child_id
     JOIN child_profiles c ON c.user_id = u.id
     WHERE pcl.parent_id = $1 ORDER BY u.full_name`,
    [request.user.id],
  );
  response.json({ children: result.rows });
}));

app.get('/api/parent/children/:id', authenticate, authorize('parent'), asyncRoute(async (request, response) => {
  await requireStudentAccess(request, request.params.id);
  const result = await pool.query(
    `SELECT u.id, u.full_name, u.avatar, c.date_of_birth
     FROM users u JOIN child_profiles c ON c.user_id = u.id WHERE u.id = $1`,
    [request.params.id],
  );
  if (!result.rows[0]) fail(404, 'ملف الطفل غير موجود.');
  response.json({ child: result.rows[0] });
}));

app.get('/api/parent/children/:id/progress', authenticate, authorize('parent'), asyncRoute(async (request, response) => {
  await requireStudentAccess(request, request.params.id);
  const result = await pool.query('SELECT * FROM progress_records WHERE student_id = $1 ORDER BY created_at DESC', [request.params.id]);
  response.json({ progress: result.rows });
}));

app.get('/api/parent/children/:id/wird', authenticate, authorize('parent'), asyncRoute(async (request, response) => {
  await requireStudentAccess(request, request.params.id);
  const [wird, history] = await Promise.all([
    pool.query('SELECT * FROM daily_wirds WHERE student_id = $1 AND is_active', [request.params.id]),
    pool.query(
      `SELECT c.* FROM daily_wird_completions c
       WHERE c.student_id = $1 ORDER BY c.completion_date DESC LIMIT 90`,
      [request.params.id],
    ),
  ]);
  response.json({ wird: wird.rows[0] || null, history: history.rows });
}));

app.get('/api/parent/children/:id/baqarah', authenticate, authorize('parent'), asyncRoute(async (request, response) => {
  await requireStudentAccess(request, request.params.id);
  const result = await pool.query(
    'SELECT * FROM baqarah_daily_completions WHERE student_id = $1 ORDER BY completion_date DESC',
    [request.params.id],
  );
  response.json({ history: result.rows });
}));

app.get('/api/parent/children/:id/sessions', authenticate, authorize('parent'), asyncRoute(async (request, response) => {
  await requireStudentAccess(request, request.params.id);
  const result = await pool.query(
    `SELECT s.*, t.full_name AS teacher_name, a.status AS attendance_status
     FROM sessions s JOIN users t ON t.id = s.teacher_id
     LEFT JOIN attendance a ON a.session_id = s.id
     WHERE s.student_id = $1 ORDER BY s.scheduled_at DESC`,
    [request.params.id],
  );
  response.json({ sessions: result.rows });
}));

app.post('/api/public/chat', publicChatLimiter, asyncRoute(async (request, response) => {
  const message = requiredString(request.body?.message, 'الرسالة', { max: 2000 });
  const suppliedHistory = request.body?.history ?? [];
  if (!Array.isArray(suppliedHistory) || suppliedHistory.length > 10) {
    fail(400, 'سجل المحادثة غير صالح.');
  }
  const history = suppliedHistory.map((entry) => {
    if (!entry || typeof entry !== 'object'
      || !['user', 'model'].includes(entry.role)
      || typeof entry.text !== 'string'
      || entry.text.trim().length < 1
      || entry.text.trim().length > 2000) {
      fail(400, 'سجل المحادثة غير صالح.');
    }
    return { role: entry.role, parts: [{ text: entry.text.trim() }] };
  });
  const assistantMessage = await generateAssistantReply(message, history);
  response.json({ message: assistantMessage });
}));

app.post('/api/chat/messages', authenticate, authLimiter, asyncRoute(async (request, response) => {
  const message = requiredString(request.body?.message, 'الرسالة', { max: 4000 });
  const conversationId = request.body?.conversation_id || null;
  if (conversationId && !isUuid(conversationId)) fail(400, 'معرّف المحادثة غير صالح.');
  let history = [];
  if (conversationId) {
    const conversation = await pool.query(
      'SELECT id FROM conversations WHERE id = $1 AND user_id = $2',
      [conversationId, request.user.id],
    );
    if (!conversation.rows[0]) fail(404, 'المحادثة غير موجودة.');
    const messages = await pool.query(
      `SELECT sender_type, message FROM chat_messages
       WHERE conversation_id = $1 AND sender_type IN ('user', 'assistant')
       ORDER BY created_at DESC LIMIT 20`,
      [conversationId],
    );
    history = messages.rows.reverse().map((entry) => ({
      role: entry.sender_type === 'assistant' ? 'model' : 'user',
      parts: [{ text: entry.message }],
    }));
  }

  const assistantMessage = await generateAssistantReply(message, history);

  const saved = await transaction(async (client) => {
    let activeConversationId = conversationId;
    if (activeConversationId) {
      const ownedConversation = await client.query(
        'SELECT id FROM conversations WHERE id = $1 AND user_id = $2 FOR UPDATE',
        [activeConversationId, request.user.id],
      );
      if (!ownedConversation.rows[0]) fail(404, 'المحادثة غير موجودة.');
    } else {
      const created = await client.query(
        'INSERT INTO conversations (user_id) VALUES ($1) RETURNING id',
        [request.user.id],
      );
      activeConversationId = created.rows[0].id;
    }
    const inserted = await client.query(
      `INSERT INTO chat_messages (conversation_id, sender_type, message)
       VALUES ($1, 'user', $2), ($1, 'assistant', $3)
       RETURNING id, sender_type, message, created_at`,
      [activeConversationId, message, assistantMessage],
    );
    await client.query('UPDATE conversations SET updated_at = NOW() WHERE id = $1', [activeConversationId]);
    return { conversationId: activeConversationId, messages: inserted.rows };
  });
  response.status(201).json(saved);
}));

app.get('/api/chat/conversations', authenticate, asyncRoute(async (request, response) => {
  const result = await pool.query(
    `SELECT id, created_at, updated_at FROM conversations
     WHERE user_id = $1 ORDER BY updated_at DESC LIMIT 50`,
    [request.user.id],
  );
  response.json({ conversations: result.rows });
}));

app.get('/api/chat/conversations/:id', authenticate, asyncRoute(async (request, response) => {
  if (!isUuid(request.params.id)) fail(400, 'معرّف المحادثة غير صالح.');
  const conversation = await pool.query(
    `SELECT id, created_at, updated_at FROM conversations
     WHERE id = $1 AND user_id = $2`,
    [request.params.id, request.user.id],
  );
  if (!conversation.rows[0]) fail(404, 'المحادثة غير موجودة.');
  const messages = await pool.query(
    `SELECT id, sender_type, message, created_at FROM chat_messages
     WHERE conversation_id = $1 ORDER BY created_at`,
    [request.params.id],
  );
  response.json({ conversation: conversation.rows[0], messages: messages.rows });
}));

app.get('/api/quran/surahs', asyncRoute(async (_request, response) => {
  const payload = await fetchPublicJson(`${quranApiBase}/chapters?language=ar`, 'القرآن الكريم');
  if (!Array.isArray(payload.chapters) || payload.chapters.some((chapter) => (
    !chapter || typeof chapter !== 'object' || !Number.isInteger(chapter.id) || typeof chapter.name_arabic !== 'string'
    || !Number.isInteger(chapter.verses_count)
  ))) {
    fail(502, 'استجاب مصدر القرآن بقائمة سور غير صالحة.');
  }
  response.json({
    surahs: payload.chapters.map((chapter) => ({
      number: chapter.id,
      name: chapter.name_arabic,
      verses_count: chapter.verses_count,
    })),
  });
}));

app.get('/api/quran/surahs/:number', asyncRoute(async (request, response) => {
  const number = Number(request.params.number);
  if (!Number.isInteger(number) || number < 1 || number > 114) fail(404, 'السورة غير موجودة.');
  const payload = await fetchPublicJson(
    `${quranApiBase}/verses/by_chapter/${number}?language=ar&fields=text_uthmani&per_page=300`,
    'القرآن الكريم',
  );
  if (!Array.isArray(payload.verses) || !payload.verses.length
    || payload.verses.some((verse) => (
      !verse || typeof verse !== 'object'
      || !Number.isInteger(verse.verse_number) || typeof verse.text_uthmani !== 'string'
    ))) {
    fail(502, 'استجاب مصدر القرآن بآيات غير صالحة.');
  }
  const chapter = await fetchPublicJson(`${quranApiBase}/chapters/${number}?language=ar`, 'القرآن الكريم');
  if (typeof chapter.chapter?.name_arabic !== 'string') fail(502, 'استجاب مصدر القرآن ببيانات سورة غير صالحة.');
  response.json({
    surah: {
      number,
      name: chapter.chapter.name_arabic,
      content: payload.verses.map((verse) => `${verse.text_uthmani} ﴿${verse.verse_number}﴾`).join(' '),
    },
  });
}));

app.get('/api/quran/reciters', asyncRoute(async (_request, response) => {
  const payload = await fetchPublicJson(`${quranApiBase}/resources/recitations?language=ar`, 'القرآن الكريم');
  if (!Array.isArray(payload.recitations) || payload.recitations.some((reciter) => (
    !reciter || !Number.isInteger(reciter.id) || typeof reciter.reciter_name !== 'string'
  ))) {
    fail(502, 'استجاب مصدر القرآن بقائمة قرّاء غير صالحة.');
  }
  response.json({
    reciters: payload.recitations.map((reciter) => ({
      id: reciter.id,
      name: reciter.translated_name?.name || reciter.reciter_name,
    })),
  });
}));

app.get('/api/quran/surahs/:number/recitations/:reciterId', asyncRoute(async (request, response) => {
  const chapterNumber = Number(request.params.number);
  const reciterId = Number(request.params.reciterId);
  if (!Number.isInteger(chapterNumber) || chapterNumber < 1 || chapterNumber > 114
    || !Number.isInteger(reciterId) || reciterId < 1) {
    fail(400, 'بيانات التلاوة غير صالحة.');
  }
  const payload = await fetchPublicJson(
    `${quranApiBase}/chapter_recitations/${reciterId}/${chapterNumber}`,
    'القرآن الكريم',
  );
  const audioUrl = payload.audio_file?.audio_url;
  let parsedAudioUrl;
  try {
    parsedAudioUrl = new URL(audioUrl);
  } catch {
    fail(502, 'لم يتوفر رابط صوت صالح لهذه التلاوة.');
  }
  if (parsedAudioUrl.protocol !== 'https:') fail(502, 'رابط التلاوة غير آمن.');
  response.json({ audio_url: parsedAudioUrl.toString() });
}));

app.get('/api/adhkar', asyncRoute(async (request, response) => {
  const requestedCategory = request.query.category;
  const category = requestedCategory;
  if (category && !Object.hasOwn(adhkarCategoryIds, category)) fail(400, 'تصنيف الأذكار غير صالح.');
  const categories = category ? [category] : ['morning_evening', 'after_prayer'];
  const adhkar = (await Promise.all(categories.map(async (categoryId) => {
    const payload = await fetchPublicJson(
      `${hisnApiBase}/${adhkarCategoryIds[categoryId]}.json`,
      'حصن المسلم',
    );
    return normalizeAdhkar(categoryId, payload);
  }))).flat();
  response.json({ adhkar });
}));

app.get('/api/adhkar/:id', asyncRoute(async (request, response) => {
  const match = request.params.id.match(/^(morning_evening|morning|evening|after_prayer)-(\d+)$/);
  if (!match) fail(400, 'معرّف الذكر غير صالح.');
  const category = match[1];
  const payload = await fetchPublicJson(
    `${hisnApiBase}/${adhkarCategoryIds[category]}.json`,
    'حصن المسلم',
  );
  const adhkar = normalizeAdhkar(category, payload)
    .find((item) => item.id === `${category}-${match[2]}`);
  if (!adhkar) fail(404, 'الذكر غير موجود.');
  response.json({ adhkar });
}));

app.get('/api/programs', asyncRoute(async (_request, response) => {
  const payload = await getCachedPublicJson('programs', async () => {
    const result = await pool.query(
      `SELECT id, title, description FROM platform_programs
       WHERE is_active ORDER BY sort_order, title`,
    );
    return { programs: result.rows };
  });
  response.set('Cache-Control', 'public, max-age=30, stale-while-revalidate=300');
  response.json(payload);
}));

app.get('/api/reviews', asyncRoute(async (_request, response) => {
  const payload = await getCachedPublicJson('reviews', async () => {
    const [result, summary] = await Promise.all([
      pool.query(
        `SELECT r.id, r.submitted_role, r.rating, r.review_text, r.created_at,
           split_part(u.full_name, ' ', 1) AS first_name
         FROM platform_reviews r
         JOIN users u ON u.id = r.user_id
         WHERE r.status = 'approved'
         ORDER BY r.created_at DESC
         LIMIT 100`,
      ),
      pool.query(
        `SELECT COUNT(*)::INTEGER AS count,
           COALESCE(ROUND(AVG(rating)::NUMERIC, 1), 0) AS average_rating
         FROM platform_reviews WHERE status = 'approved'`,
      ),
    ]);
    return {
      reviews: result.rows,
      summary: {
        count: summary.rows[0].count,
        average_rating: Number(summary.rows[0].average_rating),
      },
    };
  });
  response.set('Cache-Control', 'public, max-age=30, stale-while-revalidate=300');
  response.json(payload);
}));

app.get('/api/reviews/me', authenticate, authorize('student', 'child', 'parent', 'teacher'),
  asyncRoute(async (request, response) => {
    const result = await pool.query(
      `SELECT id, submitted_role, rating, review_text, status, created_at, updated_at
       FROM platform_reviews WHERE user_id = $1`,
      [request.user.id],
    );
    response.json({ review: result.rows[0] || null });
  }));

app.post('/api/reviews', reviewLimiter, authenticate, authorize('student', 'child', 'parent', 'teacher'),
  asyncRoute(async (request, response) => {
    const rating = request.body?.rating;
    if (!Number.isInteger(rating) || rating < 1 || rating > 5) fail(400, 'اختر تقييمًا من نجمة إلى خمس نجوم.');
    const reviewText = requiredString(request.body?.review_text, 'نص التقييم', { min: 10, max: 1200 });
    const result = await pool.query(
      `INSERT INTO platform_reviews (user_id, submitted_role, rating, review_text)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (user_id) DO UPDATE SET
         submitted_role = EXCLUDED.submitted_role,
         rating = EXCLUDED.rating,
         review_text = EXCLUDED.review_text,
         status = 'pending',
         created_at = NOW(),
         updated_at = NOW(),
         reviewed_by = NULL,
         reviewed_at = NULL
       RETURNING id, submitted_role, rating, review_text, status, created_at, updated_at`,
      [request.user.id, request.user.role, rating, reviewText],
    );
    response.status(201).json({ review: result.rows[0] });
  }));

app.get('/api/admin/reviews', authenticate, authorize('admin'), asyncRoute(async (_request, response) => {
  const result = await pool.query(
    `SELECT r.id, r.user_id, r.submitted_role, r.rating, r.review_text, r.status,
       r.created_at, r.updated_at, r.reviewed_at, u.full_name, u.email
     FROM platform_reviews r
     JOIN users u ON u.id = r.user_id
     ORDER BY CASE WHEN r.status = 'pending' THEN 0 ELSE 1 END, r.created_at DESC
     LIMIT 500`,
  );
  response.json({ reviews: result.rows });
}));

app.put('/api/admin/reviews/:id/status', authenticate, authorize('admin'), asyncRoute(async (request, response) => {
  if (!isUuid(request.params.id)) fail(400, 'معرّف التقييم غير صالح.');
  const status = request.body?.status;
  if (!['approved', 'rejected'].includes(status)) fail(400, 'حالة مراجعة التقييم غير صالحة.');
  const result = await pool.query(
    `UPDATE platform_reviews
     SET status = $2, reviewed_by = $3, reviewed_at = NOW(), updated_at = NOW()
     WHERE id = $1 AND status = 'pending'
     RETURNING id, status`,
    [request.params.id, status, request.user.id],
  );
  if (!result.rows[0]) fail(404, 'التقييم غير موجود أو تمت مراجعته مسبقًا.');
  await recordAudit(request.user.id, `platform_review_${status}`, 'platform_review', result.rows[0].id);
  invalidatePublicCache('reviews');
  response.json({ review: result.rows[0] });
}));

app.get('/api/admin/assignments', authenticate, authorize('admin'), asyncRoute(async (_request, response) => {
  const result = await pool.query(
    `SELECT st.id, st.student_id, student.full_name AS student_name,
       st.teacher_id, teacher.full_name AS teacher_name, st.assigned_at
     FROM student_teachers st
     JOIN users student ON student.id = st.student_id
     JOIN users teacher ON teacher.id = st.teacher_id
     WHERE st.ended_at IS NULL
     ORDER BY student.full_name, teacher.full_name`,
  );
  response.json({ assignments: result.rows });
}));

app.post('/api/admin/assignments', authenticate, authorize('admin'), asyncRoute(async (request, response) => {
  const { student_id: studentId, teacher_id: teacherId } = request.body || {};
  if (!isUuid(studentId) || !isUuid(teacherId)) fail(400, 'اختر طالبًا ومحفظًا صالحين.');
  const assignment = await transaction(async (client) => {
    const [student, teacher] = await Promise.all([
      client.query(
        `SELECT u.id FROM student_profiles sp JOIN users u ON u.id = sp.user_id
         WHERE sp.user_id = $1 AND u.is_active`,
        [studentId],
      ),
      client.query(
        `SELECT tp.user_id FROM teacher_profiles tp JOIN users u ON u.id = tp.user_id
         WHERE tp.user_id = $1 AND tp.is_approved AND u.is_active`,
        [teacherId],
      ),
    ]);
    if (!student.rowCount) fail(404, 'الطالب غير موجود أو غير نشط.');
    if (!teacher.rowCount) fail(404, 'المحفظ غير موجود أو غير معتمد.');
    const result = await client.query(
      `INSERT INTO student_teachers (student_id, teacher_id)
       VALUES ($1, $2)
       ON CONFLICT (student_id, teacher_id) WHERE ended_at IS NULL DO NOTHING
       RETURNING id, student_id, teacher_id, assigned_at`,
      [studentId, teacherId],
    );
    if (result.rows[0]) return result.rows[0];
    const existing = await client.query(
      `SELECT id, student_id, teacher_id, assigned_at FROM student_teachers
       WHERE student_id = $1 AND teacher_id = $2 AND ended_at IS NULL`,
      [studentId, teacherId],
    );
    return existing.rows[0];
  });
  await recordAudit(request.user.id, 'teacher_assigned', 'student_teacher', assignment.id, { student_id: studentId, teacher_id: teacherId });
  response.status(201).json({ assignment });
}));

app.delete('/api/admin/assignments/:id', authenticate, authorize('admin'), asyncRoute(async (request, response) => {
  if (!isUuid(request.params.id)) fail(400, 'معرّف الربط غير صالح.');
  const result = await pool.query(
    `UPDATE student_teachers SET ended_at = NOW()
     WHERE id = $1 AND ended_at IS NULL RETURNING id`,
    [request.params.id],
  );
  if (!result.rows[0]) fail(404, 'الربط غير موجود أو تم إنهاؤه مسبقًا.');
  await recordAudit(request.user.id, 'teacher_assignment_ended', 'student_teacher', result.rows[0].id);
  response.status(204).end();
}));

app.get('/api/certificates/me', authenticate, authorize('student', 'child'), asyncRoute(async (request, response) => {
  const result = await pool.query(
    `SELECT id, title, certificate_number, issued_at, file_url
     FROM certificates WHERE student_id = $1 ORDER BY issued_at DESC`,
    [request.user.id],
  );
  response.json({ certificates: result.rows });
}));

app.get('/api/parent/children/:id/certificates', authenticate, authorize('parent'), asyncRoute(async (request, response) => {
  await requireStudentAccess(request, request.params.id);
  const result = await pool.query(
    `SELECT id, title, certificate_number, issued_at, file_url
     FROM certificates WHERE student_id = $1 ORDER BY issued_at DESC`,
    [request.params.id],
  );
  response.json({ certificates: result.rows });
}));

app.get('/api/admin/certificates', authenticate, authorize('admin'), asyncRoute(async (_request, response) => {
  const result = await pool.query(
    `SELECT c.*, u.full_name AS student_name
     FROM certificates c JOIN users u ON u.id = c.student_id
     ORDER BY c.issued_at DESC LIMIT 500`,
  );
  response.json({ certificates: result.rows });
}));

app.post('/api/admin/certificates', authenticate, authorize('admin'), asyncRoute(async (request, response) => {
  const studentId = request.body?.student_id;
  const title = requiredString(request.body?.title, 'عنوان الشهادة', { max: 200 });
  const certificateNumber = requiredString(request.body?.certificate_number, 'رقم الشهادة', { max: 100 });
  const fileUrl = request.body?.file_url == null || request.body.file_url === ''
    ? null : requiredString(request.body.file_url, 'رابط الشهادة', { max: 2000 });
  if (!isUuid(studentId)) fail(400, 'اختر طالبًا صالحًا.');
  const student = await pool.query(
    'SELECT user_id FROM student_profiles WHERE user_id = $1',
    [studentId],
  );
  if (!student.rowCount) fail(404, 'الطالب غير موجود.');
  const result = await pool.query(
    `INSERT INTO certificates (student_id, title, certificate_number, issued_by, file_url)
     VALUES ($1, $2, $3, $4, $5)
     RETURNING id, student_id, title, certificate_number, issued_at, file_url`,
    [studentId, title, certificateNumber, request.user.id, fileUrl],
  );
  await recordAudit(request.user.id, 'certificate_issued', 'certificate', result.rows[0].id, { student_id: studentId });
  response.status(201).json({ certificate: result.rows[0] });
}));

app.get('/api/admin/programs', authenticate, authorize('admin', 'teacher'), asyncRoute(async (_request, response) => {
  const result = await pool.query(
    'SELECT * FROM platform_programs ORDER BY sort_order, title',
  );
  response.json({ programs: result.rows });
}));

app.post('/api/admin/programs', authenticate, authorize('admin', 'teacher'), asyncRoute(async (request, response) => {
  const title = requiredString(request.body?.title, 'اسم البرنامج', { max: 200 });
  const description = request.body?.description == null
    ? '' : requiredString(request.body.description, 'وصف البرنامج', { min: 0, max: 5000 });
  const result = await pool.query(
    `INSERT INTO platform_programs (title, description, created_by)
     VALUES ($1, $2, $3) RETURNING *`,
    [title, description, request.user.id],
  );
  await recordAudit(request.user.id, 'program_created', 'program', result.rows[0].id);
  invalidatePublicCache('programs');
  response.status(201).json({ program: result.rows[0] });
}));

app.put('/api/admin/programs/:id', authenticate, authorize('admin', 'teacher'), asyncRoute(async (request, response) => {
  if (!isUuid(request.params.id)) fail(400, 'معرّف البرنامج غير صالح.');
  const fields = ['title', 'description', 'is_active', 'sort_order'];
  const values = [request.params.id];
  const updates = [];
  for (const field of fields) {
    if (request.body?.[field] === undefined) continue;
    let value = request.body[field];
    if (field === 'title') value = requiredString(value, 'اسم البرنامج', { max: 200 });
    if (field === 'description') {
      if (typeof value !== 'string' || value.length > 5000) fail(400, 'وصف البرنامج غير صالح.');
    }
    if (field === 'is_active' && typeof value !== 'boolean') fail(400, 'حالة البرنامج غير صالحة.');
    if (field === 'sort_order' && (!Number.isInteger(value) || value < 0)) fail(400, 'ترتيب البرنامج غير صالح.');
    values.push(value);
    updates.push(`${field} = $${values.length}`);
  }
  if (!updates.length) fail(400, 'أرسل حقلًا واحدًا على الأقل للتعديل.');
  const result = await pool.query(
    `UPDATE platform_programs SET ${updates.join(', ')}, updated_at = NOW()
     WHERE id = $1 RETURNING *`,
    values,
  );
  if (!result.rows[0]) fail(404, 'البرنامج غير موجود.');
  await recordAudit(request.user.id, 'program_updated', 'program', result.rows[0].id);
  invalidatePublicCache('programs');
  response.json({ program: result.rows[0] });
}));

app.get('/api/admin/adhkar', authenticate, authorize('admin'), asyncRoute(async (_request, response) => {
  const result = await pool.query(
    'SELECT * FROM adhkar_items ORDER BY category, sort_order, created_at DESC LIMIT 500',
  );
  response.json({ adhkar: result.rows });
}));

app.post('/api/admin/adhkar', authenticate, authorize('admin'), asyncRoute(async (request, response) => {
  const title = requiredString(request.body?.title, 'عنوان الذكر', { max: 200 });
  const content = requiredString(request.body?.content, 'نص الذكر', { max: 10000 });
  const { category, repetition_count: repetitionCount } = request.body || {};
  if (!['morning', 'evening', 'after_prayer'].includes(category)
    || !Number.isInteger(repetitionCount) || repetitionCount < 1 || repetitionCount > 1000) {
    fail(400, 'تصنيف الذكر أو عدد التكرار غير صالح.');
  }
  const result = await pool.query(
    `INSERT INTO adhkar_items (title, content, category, repetition_count)
     VALUES ($1, $2, $3, $4) RETURNING *`,
    [title, content, category, repetitionCount],
  );
  await recordAudit(request.user.id, 'adhkar_created', 'adhkar_item', result.rows[0].id, { category });
  response.status(201).json({ adhkar: result.rows[0] });
}));

app.put('/api/admin/adhkar/:id', authenticate, authorize('admin'), asyncRoute(async (request, response) => {
  if (!isUuid(request.params.id)) fail(400, 'معرّف الذكر غير صالح.');
  const fields = ['title', 'content', 'category', 'repetition_count', 'is_active'];
  const values = [request.params.id];
  const updates = [];
  for (const field of fields) {
    if (request.body?.[field] === undefined) continue;
    let value = request.body[field];
    if (field === 'title') value = requiredString(value, 'عنوان الذكر', { max: 200 });
    if (field === 'content') value = requiredString(value, 'نص الذكر', { max: 10000 });
    if (field === 'category' && !['morning', 'evening', 'after_prayer'].includes(value)) fail(400, 'تصنيف الذكر غير صالح.');
    if (field === 'repetition_count' && (!Number.isInteger(value) || value < 1 || value > 1000)) fail(400, 'عدد التكرار غير صالح.');
    if (field === 'is_active' && typeof value !== 'boolean') fail(400, 'حالة الذكر غير صالحة.');
    values.push(value);
    updates.push(`${field} = $${values.length}`);
  }
  if (!updates.length) fail(400, 'أرسل حقلًا واحدًا على الأقل للتعديل.');
  const result = await pool.query(
    `UPDATE adhkar_items SET ${updates.join(', ')}, updated_at = NOW()
     WHERE id = $1 RETURNING *`,
    values,
  );
  if (!result.rows[0]) fail(404, 'الذكر غير موجود.');
  await recordAudit(request.user.id, 'adhkar_updated', 'adhkar_item', result.rows[0].id);
  response.json({ adhkar: result.rows[0] });
}));

app.get('/api/admin/teachers', authenticate, authorize('admin'), asyncRoute(async (_request, response) => {
  const result = await pool.query(
    `SELECT u.id, u.full_name, u.email, u.phone, u.is_active,
       t.bio, t.specialization, t.experience_years, t.is_approved
     FROM teacher_profiles t JOIN users u ON u.id = t.user_id
     ORDER BY u.created_at DESC`,
  );
  response.json({ teachers: result.rows });
}));

app.delete('/api/admin/adhkar/:id', authenticate, authorize('admin'), asyncRoute(async (request, response) => {
  if (!isUuid(request.params.id)) fail(400, 'معرّف الذكر غير صالح.');
  const result = await pool.query(
    'UPDATE adhkar_items SET is_active = FALSE, updated_at = NOW() WHERE id = $1 AND is_active RETURNING id',
    [request.params.id],
  );
  if (!result.rows[0]) fail(404, 'الذكر غير موجود أو معطل مسبقًا.');
  await recordAudit(request.user.id, 'adhkar_deactivated', 'adhkar_item', result.rows[0].id);
  response.status(204).end();
}));

app.get('/api/admin/audit-logs', authenticate, authorize('admin'), asyncRoute(async (_request, response) => {
  const result = await pool.query(
    `SELECT a.id, a.action, a.entity_type, a.entity_id, a.metadata, a.created_at,
       u.full_name AS user_name
     FROM audit_logs a LEFT JOIN users u ON u.id = a.user_id
     ORDER BY a.created_at DESC LIMIT 500`,
  );
  response.json({ logs: result.rows });
}));

app.get('/api/admin/settings', authenticate, authorize('admin'), asyncRoute(async (_request, response) => {
  const result = await pool.query('SELECT key, value, updated_at FROM platform_settings ORDER BY key');
  response.json({ settings: Object.fromEntries(result.rows.map((row) => [row.key, row.value])) });
}));

app.put('/api/admin/settings', authenticate, authorize('admin'), asyncRoute(async (request, response) => {
  const settings = request.body?.settings;
  if (!settings || typeof settings !== 'object' || Array.isArray(settings)) fail(400, 'إعدادات المنصة غير صالحة.');
  const allowed = new Set(['daily_tasks', 'maintenance_mode']);
  const entries = Object.entries(settings);
  if (!entries.length || entries.some(([key]) => !allowed.has(key))) fail(400, 'يتضمن الطلب إعدادًا غير معروف.');
  for (const [key, value] of entries) {
    if (key === 'daily_tasks' && (!value || typeof value !== 'object' || Array.isArray(value)
      || typeof value.wird_enabled !== 'boolean' || typeof value.baqarah_required !== 'boolean')) {
      fail(400, 'إعدادات المهام اليومية غير صالحة.');
    }
    if (key === 'maintenance_mode' && typeof value !== 'boolean') fail(400, 'حالة الصيانة غير صالحة.');
  }
  await transaction(async (client) => {
    for (const [key, value] of entries) {
      await client.query(
        `INSERT INTO platform_settings (key, value, updated_by, updated_at)
         VALUES ($1, $2::JSONB, $3, NOW())
         ON CONFLICT (key) DO UPDATE SET
           value = EXCLUDED.value, updated_by = EXCLUDED.updated_by, updated_at = NOW()`,
        [key, JSON.stringify(value), request.user.id],
      );
    }
  });
  await Promise.all(entries.map(([key]) => recordAudit(request.user.id, 'setting_updated', 'platform_setting', null, { key })));
  const result = await pool.query('SELECT key, value FROM platform_settings ORDER BY key');
  response.json({ settings: Object.fromEntries(result.rows.map((row) => [row.key, row.value])) });
}));

app.get('/api/admin/users', authenticate, authorize('admin'), asyncRoute(async (request, response) => {
  const limit = Math.min(Math.max(Number(request.query.limit) || 50, 1), 100);
  const offset = Math.max(Number(request.query.offset) || 0, 0);
  const result = await pool.query(
    `SELECT id, full_name, email, role, phone, is_active, created_at
     FROM users ORDER BY created_at DESC LIMIT $1 OFFSET $2`,
    [limit, offset],
  );
  response.json({ users: result.rows, limit, offset });
}));

app.put('/api/admin/teachers/:id/approval', authenticate, authorize('admin'), asyncRoute(async (request, response) => {
  if (!isUuid(request.params.id) || typeof request.body?.is_approved !== 'boolean') {
    fail(400, 'بيانات اعتماد المحفظ غير صالحة.');
  }
  const result = await pool.query(
    `UPDATE teacher_profiles SET is_approved = $2, updated_at = NOW()
     WHERE user_id = $1 RETURNING user_id, is_approved`,
    [request.params.id, request.body.is_approved],
  );
  if (!result.rows[0]) fail(404, 'ملف المحفظ غير موجود.');
  invalidatePublicCache('teachers');
  response.json({ teacher: result.rows[0] });
}));

app.post('/api/admin/users', authenticate, authorize('admin'), asyncRoute(async (request, response) => {
  const fullName = requiredString(request.body?.full_name, 'الاسم', { max: 200 });
  const email = requiredString(request.body?.email, 'البريد الإلكتروني', { max: 320 }).toLowerCase();
  const password = requiredString(request.body?.password, 'كلمة المرور', { min: 8, max: 200 });
  const role = request.body?.role;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail(400, 'البريد الإلكتروني غير صالح.');
  if (!roleValues.has(role)) fail(400, 'نوع الحساب غير صالح.');
  const result = await transaction(async (client) => {
    const inserted = await client.query(
      `INSERT INTO users (full_name, email, password_hash, role, phone)
       VALUES ($1, $2, $3, $4, $5) RETURNING id, full_name, email, role, phone, is_active`,
      [fullName, email, await bcrypt.hash(password, 12), role, request.body?.phone || null],
    );
    const user = inserted.rows[0];
    if (studentRoles.has(role)) {
      await client.query('INSERT INTO student_profiles (user_id) VALUES ($1)', [user.id]);
      if (role === 'child') await client.query('INSERT INTO child_profiles (user_id) VALUES ($1)', [user.id]);
    } else if (role === 'teacher') {
      await client.query('INSERT INTO teacher_profiles (user_id) VALUES ($1)', [user.id]);
    }
    return user;
  });
  await recordAudit(request.user.id, 'user_created', 'user', result.id, { role: result.role });
  response.status(201).json({ user: result });
}));

app.put('/api/admin/users/:id', authenticate, authorize('admin'), asyncRoute(async (request, response) => {
  if (!isUuid(request.params.id)) fail(400, 'معرّف الحساب غير صالح.');
  const allowed = ['full_name', 'email', 'phone', 'avatar', 'is_active'];
  const updates = [];
  const values = [request.params.id];
  for (const key of allowed) {
    if (request.body?.[key] === undefined) continue;
    let value = request.body[key];
    if (key === 'full_name') value = requiredString(value, 'الاسم', { max: 200 });
    if (key === 'email') value = requiredString(value, 'البريد الإلكتروني', { max: 320 }).toLowerCase();
    if (key === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) fail(400, 'البريد الإلكتروني غير صالح.');
    if (key === 'phone' && value !== null && typeof value !== 'string') fail(400, 'رقم الهاتف غير صالح.');
    if (key === 'is_active' && typeof value !== 'boolean') fail(400, 'حالة الحساب غير صالحة.');
    values.push(value);
    updates.push(`${key} = $${values.length}`);
  }
  if (!updates.length) fail(400, 'أرسل حقلًا واحدًا على الأقل للتعديل.');
  const result = await pool.query(
    `UPDATE users SET ${updates.join(', ')}, updated_at = NOW()
     WHERE id = $1 RETURNING id, full_name, email, role, phone, avatar, is_active`,
    values,
  );
  if (!result.rows[0]) fail(404, 'الحساب غير موجود.');
  await recordAudit(request.user.id, 'user_updated', 'user', result.rows[0].id);
  response.json({ user: result.rows[0] });
}));

app.delete('/api/admin/users/:id', authenticate, authorize('admin'), asyncRoute(async (request, response) => {
  if (!isUuid(request.params.id)) fail(400, 'معرّف الحساب غير صالح.');
  if (request.params.id === request.user.id) fail(400, 'لا يمكنك تعطيل حسابك الحالي.');
  const result = await pool.query(
    'UPDATE users SET is_active = FALSE, updated_at = NOW() WHERE id = $1 RETURNING id',
    [request.params.id],
  );
  if (!result.rows[0]) fail(404, 'الحساب غير موجود.');
  await recordAudit(request.user.id, 'user_deactivated', 'user', result.rows[0].id);
  response.status(204).end();
}));

app.get('/api/admin/sessions', authenticate, authorize('admin'), asyncRoute(async (_request, response) => {
  const result = await pool.query(
    `SELECT s.*, student.full_name AS student_name, teacher.full_name AS teacher_name,
       a.status AS attendance_status
     FROM sessions s JOIN users student ON student.id = s.student_id
     JOIN users teacher ON teacher.id = s.teacher_id
     LEFT JOIN attendance a ON a.session_id = s.id ORDER BY s.scheduled_at DESC LIMIT 500`,
  );
  response.json({ sessions: result.rows });
}));

app.get('/api/admin/payments', authenticate, authorize('admin'), asyncRoute(async (_request, response) => {
  const result = await pool.query(
    `SELECT p.*, u.full_name AS student_name FROM payments p
     JOIN users u ON u.id = p.student_id ORDER BY p.created_at DESC LIMIT 500`,
  );
  response.json({ payments: result.rows });
}));

app.post('/api/admin/payments', authenticate, authorize('admin'), asyncRoute(async (request, response) => {
  const { student_id: studentId, amount, currency, payment_method: paymentMethod, status = 'succeeded' } = request.body || {};
  const sessionsAdded = Number(request.body?.sessions_added || 0);
  if (!isUuid(studentId)
    || !Number.isFinite(Number(amount)) || Number(amount) <= 0
    || typeof currency !== 'string' || !/^[A-Za-z]{3}$/.test(currency)
    || typeof paymentMethod !== 'string' || !paymentMethod.trim()
    || !['pending', 'succeeded', 'failed', 'refunded'].includes(status)
    || (status === 'succeeded' && (!Number.isInteger(sessionsAdded) || sessionsAdded < 1))
    || (status !== 'succeeded' && sessionsAdded !== 0)) {
    fail(400, 'بيانات الدفع أو عدد الجلسات المضافة غير صالح.');
  }
  const payment = await transaction(async (client) => {
    await client.query('SELECT user_id FROM student_profiles WHERE user_id = $1 FOR UPDATE', [studentId]);
    const created = await client.query(
      `INSERT INTO payments
        (student_id, amount, currency, payment_method, status, transaction_reference)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
      [
        studentId,
        Number(amount),
        currency.toUpperCase(),
        paymentMethod.trim(),
        status,
        request.body?.transaction_reference || null,
      ],
    );
    if (status === 'succeeded') {
      await client.query(
        `INSERT INTO session_credit_transactions
          (student_id, amount_delta, reason, payment_id, created_by)
         VALUES ($1, $2, 'payment', $3, $4)`,
        [studentId, sessionsAdded, created.rows[0].id, request.user.id],
      );
    }
    return created.rows[0];
  });
  await recordAudit(request.user.id, 'payment_recorded', 'payment', payment.id, { status, sessions_added: sessionsAdded });
  response.status(201).json({ payment });
}));

app.post('/api/admin/students/:id/session-credits', authenticate, authorize('admin'), asyncRoute(async (request, response) => {
  const studentId = request.params.id;
  const amountDelta = Number(request.body?.amount_delta);
  if (!isUuid(studentId) || !Number.isInteger(amountDelta) || amountDelta === 0) {
    fail(400, 'قيمة تعديل رصيد الجلسات غير صالحة.');
  }
  const balance = await transaction(async (client) => {
    await client.query('SELECT user_id FROM student_profiles WHERE user_id = $1 FOR UPDATE', [studentId]);
    const current = await client.query(
      'SELECT COALESCE(SUM(amount_delta), 0)::INTEGER AS remaining FROM session_credit_transactions WHERE student_id = $1',
      [studentId],
    );
    if (current.rows[0].remaining + amountDelta < 0) fail(409, 'لا يمكن أن يصبح رصيد الجلسات سالبًا.');
    await client.query(
      `INSERT INTO session_credit_transactions
        (student_id, amount_delta, reason, note, created_by)
       VALUES ($1, $2, 'adjustment', $3, $4)`,
      [studentId, amountDelta, request.body?.note || null, request.user.id],
    );
    const updated = await client.query('SELECT * FROM session_balances WHERE student_id = $1', [studentId]);
    return updated.rows[0];
  });
  response.json({ balance });
}));

app.get('/api/admin/statistics', authenticate, authorize('admin'), asyncRoute(async (_request, response) => {
  const result = await pool.query(
    `SELECT
      (SELECT COUNT(*) FROM users)::INTEGER AS users,
      (SELECT COUNT(*) FROM users WHERE role IN ('student', 'child'))::INTEGER AS students,
      (SELECT COUNT(*) FROM teacher_profiles t JOIN users u ON u.id = t.user_id
        WHERE t.is_approved AND u.is_active)::INTEGER AS teachers,
      (SELECT COUNT(*) FROM sessions WHERE status = 'scheduled')::INTEGER AS upcoming_sessions,
      (SELECT COUNT(*) FROM payments WHERE status = 'succeeded')::INTEGER AS successful_payments`,
  );
  response.json({ statistics: result.rows[0] });
}));

if (process.env.NODE_ENV === 'production') {
  app.use('/api', (_request, response) => {
    response.status(404).json({ message: 'المسار غير موجود.' });
  });
  app.use(express.static(clientDirectory));
  app.get(/.*/, (_request, response) => {
    response.sendFile(path.join(clientDirectory, 'index.html'));
  });
}

app.use((request, response) => response.status(404).json({ message: 'المسار غير موجود.' }));

app.use((error, _request, response, _next) => {
  if (error.type === 'entity.parse.failed') {
    return response.status(400).json({ message: 'صيغة JSON غير صالحة.' });
  }
  if (error.code === '23505') {
    return response.status(409).json({ message: 'القيمة موجودة مسبقًا؛ تحقق من البيانات وأعد المحاولة.' });
  }
  if (error.code === '23503' || error.code === '23514') {
    return response.status(400).json({ message: 'البيانات لا تتوافق مع قيود النظام.' });
  }
  if (error.status) return response.status(error.status).json({ message: error.message });
  console.error('Unhandled API error:', error);
  return response.status(500).json({ message: 'حدث خطأ داخلي. حاول مرة أخرى.' });
});

export const server = app.listen(port, () => {
  console.log(`API server listening on http://localhost:${port}`);
});

async function shutdown() {
  server.close(async () => {
    await pool.end();
    process.exit(0);
  });
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

// Diagnostic safety net: log (but survive) unexpected failures so a transient
// network error can never silently kill the API process again.
process.on('uncaughtException', (error) => {
  console.error('Uncaught exception:', error);
});
process.on('unhandledRejection', (reason) => {
  console.error('Unhandled rejection:', reason);
});

export default app;
