const API_BASE = (import.meta.env.VITE_API_URL || import.meta.env.NEXT_PUBLIC_API_URL || '/api')
  .replace(/\/+$/, '');
export const AUTH_TOKEN_KEY = 'noor_auth_token';

const PUBLIC_CACHE_PREFIX = 'noor_public_cache_v1:';

export function readPublicCache(key) {
  try {
    const entry = JSON.parse(window.sessionStorage.getItem(`${PUBLIC_CACHE_PREFIX}${key}`));
    if (!entry || !Number.isFinite(entry.expiresAt) || entry.expiresAt < Date.now()) return null;
    return entry.value;
  } catch {
    return null;
  }
}

function writePublicCache(key, value, ttlMs = 5 * 60 * 1000) {
  try {
    window.sessionStorage.setItem(`${PUBLIC_CACHE_PREFIX}${key}`, JSON.stringify({
      expiresAt: Date.now() + ttlMs,
      value,
    }));
  } catch {
    // Session storage can be unavailable in privacy modes; network requests still work.
  }
}

export async function apiRequest(path, { method = 'GET', body, headers = {}, timeoutMs = 12_000, cacheKey, cacheTtlMs } = {}) {
  const apiPath = path.replace(/^\/api(?=\/|$)/, '');
  const token = window.sessionStorage.getItem(AUTH_TOKEN_KEY);
  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), timeoutMs);
  let response;
  try {
    response = await fetch(`${API_BASE}${apiPath}`, {
      method,
      credentials: 'include',
      signal: controller.signal,
      headers: {
        ...(body ? { 'Content-Type': 'application/json' } : {}),
        ...headers,
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch (error) {
    if (error?.name === 'AbortError') throw new Error('استغرق تحميل البيانات وقتًا أطول من المعتاد. حاول مرة أخرى.');
    throw error;
  } finally {
    window.clearTimeout(timeoutId);
  }
  const contentType = response.headers.get('content-type') || '';
  const payload = contentType.includes('application/json') ? await response.json() : await response.text();
  if (!response.ok) {
    const message = typeof payload === 'object' && payload?.message ? payload.message : 'حدث خطأ أثناء تنفيذ العملية. حاول مرة أخرى';
    const error = new Error(message);
    error.status = response.status;
    error.payload = payload;
    throw error;
  }
  if (cacheKey) writePublicCache(cacheKey, payload, cacheTtlMs);
  return payload;
}

async function publicJson(url, sourceName) {
  let response;
  try {
    response = await fetch(url, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(10_000),
    });
  } catch (error) {
    if (['AbortError', 'TimeoutError'].includes(error.name) || error instanceof TypeError) {
      throw new Error(`تعذر الاتصال بمصدر ${sourceName}. تحقق من اتصال الإنترنت وحاول مجددًا.`);
    }
    throw error;
  }
  if (!response.ok) throw new Error(`تعذر تحميل البيانات من مصدر ${sourceName}.`);
  try {
    return await response.json();
  } catch (error) {
    if (error instanceof SyntaxError) throw new Error(`استجاب مصدر ${sourceName} ببيانات غير صالحة.`);
    throw error;
  }
}

const QURAN_API_BASE = 'https://api.quran.com/api/v4';
const HISN_API_BASE = 'https://www.hisnmuslim.com/api/ar';
const ADHKAR_SOURCE_IDS = { morning: 27, evening: 27, morning_evening: 27, after_prayer: 25 };

function normalizeReciters(recitations) {
  const recitersByName = new Map();
  for (const reciter of recitations) {
    const name = reciter.translated_name?.name || reciter.reciter_name;
    const key = name.normalize('NFKC').trim().replace(/\s+/g, ' ');
    const priority = reciter.style === 'Murattal' ? 2 : reciter.style === 'Muallim' ? 0 : 1;
    const current = recitersByName.get(key);
    if (!current || priority > current.priority) {
      recitersByName.set(key, {
        priority,
        reciter: { id: String(reciter.id), name },
      });
    }
  }
  return [...recitersByName.values()].map(({ reciter }) => reciter);
}

function normalizeAdhkar(category, payload) {
  const entries = Object.values(payload).find(Array.isArray);
  if (!entries) throw new Error('استجاب مصدر حصن المسلم بتنسيق أذكار غير متوقع.');
  return entries.map((entry, index) => {
    if (!Number.isInteger(entry.ID) || typeof entry.ARABIC_TEXT !== 'string'
      || !Number.isInteger(entry.REPEAT) || entry.REPEAT < 1) {
      throw new Error('استجاب مصدر حصن المسلم بذكر غير مكتمل.');
    }
    return {
      id: `${category}-${entry.ID}`,
      title: `ذكر ${index + 1}`,
      content: entry.ARABIC_TEXT,
      category,
      repetition_count: entry.REPEAT,
    };
  });
}

export const authApi = {
  register: async (data) => {
    const result = await apiRequest('/api/auth/register', { method: 'POST', body: data });
    if (result.token) window.sessionStorage.setItem(AUTH_TOKEN_KEY, result.token);
    return result;
  },
  login: async (data) => {
    const result = await apiRequest('/api/auth/login', { method: 'POST', body: data });
    if (result.token) window.sessionStorage.setItem(AUTH_TOKEN_KEY, result.token);
    return result;
  },
  forgotPassword: (email) => apiRequest('/api/auth/forgot-password', {
    method: 'POST',
    body: { email },
  }),
  resetPassword: (data) => apiRequest('/api/auth/reset-password', {
    method: 'POST',
    body: data,
  }),
  logout: async () => {
    try {
      return await apiRequest('/api/auth/logout', { method: 'POST' });
    } finally {
      window.sessionStorage.removeItem(AUTH_TOKEN_KEY);
    }
  },
  me: () => apiRequest('/api/auth/me'),
};

export const reviewsApi = {
  publicList: () => apiRequest('/api/reviews', { cacheKey: 'reviews', cacheTtlMs: 5 * 60 * 1000 }),
  mine: () => apiRequest('/api/reviews/me'),
  submit: (data) => apiRequest('/api/reviews', { method: 'POST', body: data }),
  adminList: () => apiRequest('/api/admin/reviews'),
  moderate: (id, status) => apiRequest(`/api/admin/reviews/${encodeURIComponent(id)}/status`, {
    method: 'PUT',
    body: { status },
  }),
};

export const studentApi = {
  me: () => apiRequest('/api/students/me'),
  updateMe: (data) => apiRequest('/api/students/me', { method: 'PUT', body: data }),
  progress: (id) => apiRequest(`/api/students/${encodeURIComponent(id)}/progress`),
  sessions: (id) => apiRequest(`/api/students/${encodeURIComponent(id)}/sessions`),
  sessionBalance: (id) => apiRequest(`/api/students/${encodeURIComponent(id)}/session-balance`),
  qr: () => apiRequest('/api/students/me/qr'),
};

export const wirdApi = {
  create: (data) => apiRequest('/api/wirds', { method: 'POST', body: data }),
  current: () => apiRequest('/api/wirds/me'),
  update: (id, data) => apiRequest(`/api/wirds/${encodeURIComponent(id)}`, { method: 'PUT', body: data }),
  complete: (id) => apiRequest(`/api/wirds/${encodeURIComponent(id)}/complete`, { method: 'POST' }),
  history: () => apiRequest('/api/wirds/me/history'),
};

export const baqarahApi = {
  today: () => apiRequest('/api/baqarah/me/today'),
  completeToday: (data = {}) => apiRequest('/api/baqarah/me/complete', { method: 'POST', body: data }),
  history: () => apiRequest('/api/baqarah/me/history'),
  studentHistory: (id) => apiRequest(`/api/students/${encodeURIComponent(id)}/baqarah/history`),
};

export const teacherApi = {
  profile: () => apiRequest('/api/teacher/profile'),
  updateProfile: (data) => apiRequest('/api/teacher/profile', { method: 'PUT', body: data }),
  availabilityForMe: () => apiRequest('/api/teacher/availability'),
  removeAvailability: (id) => apiRequest(`/api/teacher/availability/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  list: () => apiRequest('/api/teachers', { cacheKey: 'teachers', cacheTtlMs: 5 * 60 * 1000 }),
  get: (id) => apiRequest(`/api/teachers/${encodeURIComponent(id)}`),
  availability: (id) => apiRequest(`/api/teachers/${encodeURIComponent(id)}/availability`),
  addAvailability: (data) => apiRequest('/api/teacher/availability', { method: 'POST', body: data }),
  updateProfile: (data) => apiRequest('/api/teacher/profile', { method: 'PUT', body: data }),
  students: () => apiRequest('/api/teacher/students'),
  sessions: () => apiRequest('/api/teacher/sessions'),
  scanQr: (token) => apiRequest('/api/teacher/scan-qr', { method: 'POST', body: { token } }),
  studentProfile: (id) => apiRequest(`/api/teacher/students/${encodeURIComponent(id)}/profile`),
  studentNotes: (id) => apiRequest(`/api/teacher/students/${encodeURIComponent(id)}/notes`),
  addStudentNote: (id, note) => apiRequest(`/api/teacher/students/${encodeURIComponent(id)}/notes`, { method: 'POST', body: { note } }),
  updateStudentProgress: (id, data) => apiRequest(`/api/teacher/students/${encodeURIComponent(id)}/progress`, { method: 'PUT', body: data }),
  approve: (id, is_approved) => apiRequest(`/api/admin/teachers/${encodeURIComponent(id)}/approval`, { method: 'PUT', body: { is_approved } }),
};

export const sessionApi = {
  mine: () => apiRequest('/api/sessions/me'),
  book: (availability_slot_id) => apiRequest('/api/sessions', { method: 'POST', body: { availability_slot_id } }),
  updateStatus: (id, status) => apiRequest(`/api/sessions/${encodeURIComponent(id)}/status`, { method: 'PUT', body: { status } }),
  attendance: (id, status) => apiRequest(`/api/sessions/${encodeURIComponent(id)}/attendance`, { method: 'POST', body: { status } }),
  studentAttendance: (id) => apiRequest(`/api/students/${encodeURIComponent(id)}/attendance`),
};

export const parentApi = {
  children: () => apiRequest('/api/parent/children'),
  addChild: (data) => apiRequest('/api/parent/children', { method: 'POST', body: data }),
  child: (id) => apiRequest(`/api/parent/children/${encodeURIComponent(id)}`),
  childProgress: (id) => apiRequest(`/api/parent/children/${encodeURIComponent(id)}/progress`),
  childWird: (id) => apiRequest(`/api/parent/children/${encodeURIComponent(id)}/wird`),
  childBaqarah: (id) => apiRequest(`/api/parent/children/${encodeURIComponent(id)}/baqarah`),
  childNotes: (id) => apiRequest(`/api/parent/children/${encodeURIComponent(id)}/notes`),
  childSessions: (id) => apiRequest(`/api/parent/children/${encodeURIComponent(id)}/sessions`),
  childCertificates: (id) => apiRequest(`/api/parent/children/${encodeURIComponent(id)}/certificates`),
};

export const adminApi = {
  statistics: () => apiRequest('/api/admin/statistics'),
  users: (params = {}) => apiRequest(`/api/admin/users?${new URLSearchParams(params)}`),
  createUser: (data) => apiRequest('/api/admin/users', { method: 'POST', body: data }),
  updateUser: (id, data) => apiRequest(`/api/admin/users/${encodeURIComponent(id)}`, { method: 'PUT', body: data }),
  deactivateUser: (id) => apiRequest(`/api/admin/users/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  sessions: () => apiRequest('/api/admin/sessions'),
  payments: () => apiRequest('/api/admin/payments'),
  recordPayment: (data) => apiRequest('/api/admin/payments', { method: 'POST', body: data }),
  adjustCredits: (id, data) => apiRequest(`/api/admin/students/${encodeURIComponent(id)}/session-credits`, { method: 'POST', body: data }),
  assignments: () => apiRequest('/api/admin/assignments'),
  teachers: () => apiRequest('/api/admin/teachers'),
  assignTeacher: (data) => apiRequest('/api/admin/assignments', { method: 'POST', body: data }),
  removeAssignment: (id) => apiRequest(`/api/admin/assignments/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  certificates: () => apiRequest('/api/admin/certificates'),
  issueCertificate: (data) => apiRequest('/api/admin/certificates', { method: 'POST', body: data }),
  programs: () => apiRequest('/api/admin/programs'),
  createProgram: (data) => apiRequest('/api/admin/programs', { method: 'POST', body: data }),
  updateProgram: (id, data) => apiRequest(`/api/admin/programs/${encodeURIComponent(id)}`, { method: 'PUT', body: data }),
  adhkarContent: () => apiRequest('/api/admin/adhkar'),
  createAdhkar: (data) => apiRequest('/api/admin/adhkar', { method: 'POST', body: data }),
  updateAdhkar: (id, data) => apiRequest(`/api/admin/adhkar/${encodeURIComponent(id)}`, { method: 'PUT', body: data }),
  deleteAdhkar: (id) => apiRequest(`/api/admin/adhkar/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  auditLogs: () => apiRequest('/api/admin/audit-logs'),
  settings: () => apiRequest('/api/admin/settings'),
  updateSettings: (settings) => apiRequest('/api/admin/settings', { method: 'PUT', body: { settings } }),
  studentCertificates: () => apiRequest('/api/certificates/me'),
};

export const adhkarApi = {
  list: async (category) => {
    const sourceCategory = category === 'morning' || category === 'evening'
      ? category
      : category;
    if (sourceCategory && !Object.hasOwn(ADHKAR_SOURCE_IDS, sourceCategory)) {
      throw new Error('تصنيف الأذكار غير صالح.');
    }
    const categories = sourceCategory ? [sourceCategory] : ['morning_evening', 'after_prayer'];
    const adhkar = (await Promise.all(categories.map(async (categoryId) => {
      const payload = await publicJson(
        `${HISN_API_BASE}/${ADHKAR_SOURCE_IDS[categoryId]}.json`,
        'حصن المسلم',
      );
      return normalizeAdhkar(categoryId, payload);
    }))).flat();
    return { adhkar };
  },
  get: async (id) => {
    const match = id.match(/^(morning_evening|morning|evening|after_prayer)-(\d+)$/);
    if (!match) throw new Error('معرّف الذكر غير صالح.');
    const category = match[1];
    const payload = await publicJson(`${HISN_API_BASE}/${ADHKAR_SOURCE_IDS[category]}.json`, 'حصن المسلم');
    const adhkar = normalizeAdhkar(category, payload)
      .find((item) => item.id === `${category}-${match[2]}`);
    if (!adhkar) throw new Error('الذكر غير موجود.');
    return { adhkar };
  },
};

export const quranApi = {
  surahs: async () => {
    const payload = await publicJson(`${QURAN_API_BASE}/chapters?language=ar`, 'القرآن الكريم');
    if (!Array.isArray(payload.chapters) || payload.chapters.some((chapter) => (
      !Number.isInteger(chapter.id) || typeof chapter.name_arabic !== 'string'
      || !Number.isInteger(chapter.verses_count)
    ))) {
      throw new Error('استجاب مصدر القرآن بقائمة سور غير صالحة.');
    }
    return {
      surahs: payload.chapters.map((chapter) => ({
        number: chapter.id,
        name: chapter.name_arabic,
        verses_count: chapter.verses_count,
      })),
    };
  },
  surah: async (number) => {
    if (!Number.isInteger(Number(number)) || number < 1 || number > 114) {
      throw new Error('رقم السورة غير صالح.');
    }
    const [payload, chapter] = await Promise.all([
      publicJson(
        `${QURAN_API_BASE}/verses/by_chapter/${encodeURIComponent(number)}?language=ar&fields=text_uthmani&per_page=300`,
        'القرآن الكريم',
      ),
      publicJson(`${QURAN_API_BASE}/chapters/${encodeURIComponent(number)}?language=ar`, 'القرآن الكريم'),
    ]);
    if (!Array.isArray(payload.verses) || !payload.verses.length
      || payload.verses.some((verse) => (
        !Number.isInteger(verse.verse_number) || typeof verse.text_uthmani !== 'string'
      ))
      || typeof chapter.chapter?.name_arabic !== 'string') {
      throw new Error('استجاب مصدر القرآن ببيانات سورة غير صالحة.');
    }
    return {
      surah: {
        number: Number(number),
        name: chapter.chapter.name_arabic,
        content: payload.verses.map((verse) => `${verse.text_uthmani} ﴿${verse.verse_number}﴾`).join(' '),
      },
    };
  },
  reciters: async () => {
    const payload = await publicJson(`${QURAN_API_BASE}/resources/recitations?language=ar`, 'القرآن الكريم');
    if (!Array.isArray(payload.recitations) || payload.recitations.some((reciter) => (
      !Number.isInteger(reciter.id) || typeof reciter.reciter_name !== 'string'
    ))) {
      throw new Error('استجاب مصدر القرآن بقائمة قراء غير صالحة.');
    }
    return {
      reciters: normalizeReciters(payload.recitations),
    };
  },
  recitation: async (chapter, reciterId) => {
    if (!Number.isInteger(Number(chapter)) || chapter < 1 || chapter > 114
      || !Number.isInteger(Number(reciterId)) || Number(reciterId) < 1) {
      throw new Error('بيانات التلاوة غير صالحة.');
    }
    const payload = await publicJson(
      `${QURAN_API_BASE}/chapter_recitations/${encodeURIComponent(reciterId)}/${encodeURIComponent(chapter)}`,
      'القرآن الكريم',
    );
    if (payload.audio_file?.chapter_id !== Number(chapter)
      || typeof payload.audio_file.audio_url !== 'string'
      || !payload.audio_file.audio_url.startsWith('https://')) {
      throw new Error('لم يتوفر رابط صوت صالح لهذه التلاوة.');
    }
    return { audio_url: payload.audio_file.audio_url };
  },
};

export const publicChatApi = {
  sendMessage: (data) => apiRequest('/api/public/chat', { method: 'POST', body: data }),
};
