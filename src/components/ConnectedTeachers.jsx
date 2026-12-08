import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, CalendarDays, GraduationCap, Search } from 'lucide-react';
import { authApi, readPublicCache, sessionApi, teacherApi } from '../lib/api.js';
import { formatDateTime, formatTime } from '../lib/date.js';

function Feedback({ error, loading }) {
  if (error) return <p className="api-error" role="alert">{error}</p>;
  if (loading) return <p role="status">جارٍ تحميل بيانات المحفظين...</p>;
  return null;
}

export function ConnectedTeachers() {
  const cached = readPublicCache('teachers');
  const [teachers, setTeachers] = useState(cached?.teachers || []);
  const [query, setQuery] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(!cached);
  useEffect(() => {
    let active = true;
    teacherApi.list().then((result) => { if (active) setTeachers(result.teachers); })
      .catch((requestError) => { if (active) setError(requestError.message); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);
  const filtered = teachers.filter((teacher) =>
    `${teacher.full_name} ${teacher.specialization || ''} ${teacher.bio || ''}`.toLowerCase().includes(query.trim().toLowerCase()));
  return <main className="teachers-page">
    <section className="teachers-hero"><div className="container teachers-hero-inner"><div><span className="section-kicker">رفقاء رحلتك القرآنية</span><h1>محفظون يرافقونك<br/><em>بخطوة تناسبك.</em></h1><p>ملفات المحفظين المعتمدين من قاعدة بيانات المنصة.</p></div><div className="teachers-hero-mark" aria-hidden="true"><GraduationCap size={60}/></div></div></section>
    <section className="container teachers-list-section"><div className="teachers-list-heading"><div><span className="section-kicker">المحفظون المعتمدون</span><h2>تعرّف على المحفظين</h2></div><label className="teacher-search"><Search size={18}/><span className="sr-only">ابحث باسم المحفظ أو التخصص</span><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="ابحث باسم المحفظ أو التخصص"/></label></div>
      <Feedback error={error} loading={loading}/>
      {!loading && !error && filtered.length === 0 && <div className="teachers-empty"><GraduationCap size={24}/><strong>{query ? 'لا توجد نتائج مطابقة' : 'لا توجد ملفات محفظين معتمدين بعد'}</strong><span>{query ? 'جرّب اسمًا أو تخصصًا آخر.' : 'ستظهر الملفات بعد اعتماد المحفظ وإضافة بياناته.'}</span></div>}
      {filtered.length > 0 && <div className="teacher-grid">{filtered.map((teacher) => <Link className="teacher-card" to={`/teachers/${teacher.id}`} key={teacher.id}><div className="teacher-card-top"><div className="teacher-avatar">{teacher.full_name?.[0] || 'م'}</div><span className="teacher-tag">{teacher.specialization || 'محفظ معتمد'}</span></div><h3>{teacher.full_name}</h3><p>{teacher.bio || 'محفظ معتمد في منصة نور.'}</p>{teacher.experience_years !== null && <small>{teacher.experience_years} سنوات خبرة</small>}<span className="teacher-more">عرض الملف <ArrowLeft size={16}/></span></Link>)}</div>}
    </section>
  </main>;
}

export function ConnectedTeacherProfile() {
  const { id } = useParams();
  const [teacher, setTeacher] = useState(null);
  const [slots, setSlots] = useState([]);
  const [error, setError] = useState('');
  const [booking, setBooking] = useState('');
  const [message, setMessage] = useState('');
  useEffect(() => {
    let active = true;
    Promise.all([teacherApi.get(id), teacherApi.availability(id)])
      .then(([profile, availability]) => { if (active) { setTeacher(profile.teacher); setSlots(availability.availability); } })
      .catch((requestError) => { if (active) setError(requestError.message); });
    return () => { active = false; };
  }, [id]);
  const book = async (slotId) => {
    setBooking(slotId);
    setMessage('');
    try {
      await sessionApi.book(slotId);
      setSlots((current) => current.filter((slot) => slot.id !== slotId));
      setMessage('تم حجز الموعد.');
    } catch (requestError) { setMessage(requestError.message); }
    finally { setBooking(''); }
  };
  const checkSession = async () => {
    try {
      const { user } = await authApi.me();
      if (!['student', 'child'].includes(user.role)) setMessage('حجز الجلسة متاح للطالب فقط.');
      else setMessage('تأكد من أن حسابك مرتبط بهذا المحفظ قبل الحجز.');
    } catch { setMessage('سجّل الدخول بحساب الطالب لحجز موعد.'); }
  };
  return <main className="public-page container">
    {error ? <p className="api-error" role="alert">{error}</p> : !teacher ? <p role="status">جارٍ تحميل الملف...</p> : <>
      <div className="page-intro"><span className="section-kicker">محفظ معتمد</span><h1>{teacher.full_name}</h1><p>{teacher.specialization || 'تحفيظ القرآن الكريم'}</p></div>
      <section className="panel"><div className="profile-public"><div className="teacher-avatar big">{teacher.full_name?.[0] || 'م'}</div><div><h2>{teacher.full_name}</h2><p>{teacher.bio || 'محفظ معتمد في منصة نور.'}</p>{teacher.experience_years !== null && <p>{teacher.experience_years} سنوات خبرة</p>}</div></div></section>
      <section className="panel"><div className="panel-head"><div><h3>المواعيد المتاحة</h3><p>اختر موعدًا منشورًا من قبل المحفظ.</p></div><CalendarDays size={19}/></div>
        {message && <p role="status">{message}</p>}
        {!slots.length ? <p>لا توجد مواعيد متاحة حاليًا.</p> : <div className="availability-list">{slots.map((slot) => <div className="availability-item" key={slot.id}><span>{formatDateTime(slot.starts_at)} — {formatTime(slot.ends_at)}</span><button className="btn btn-primary" disabled={!!booking} onClick={() => book(slot.id)}>{booking === slot.id ? 'جارٍ الحجز...' : 'احجز الموعد'}</button></div>)}</div>}
        <button className="btn btn-outline" onClick={checkSession}>مساعدة في الحجز</button>
      </section>
      <Link to="/teachers" className="text-link">العودة إلى قائمة المحفظين <ArrowLeft size={16}/></Link>
    </>}
  </main>;
}
