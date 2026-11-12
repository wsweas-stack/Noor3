import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Award, CalendarCheck, CalendarDays, CheckCircle2, Clock3, FileBadge,
  GraduationCap, Hourglass, Search, UserRound,
} from 'lucide-react';
import { adminApi, authApi, sessionApi, studentApi, teacherApi } from '../lib/api.js';
import { formatDate, formatDateTime, formatTime, parseDate } from '../lib/date.js';

const statusText = (status) => ({
  scheduled: 'مجدولة', completed: 'مكتملة', cancelled: 'ملغاة',
  present: 'حاضر', absent: 'غائب',
})[status] || status || '—';
const statusPill = (status) => ({
  scheduled: 'warning', completed: 'success', cancelled: 'error',
  present: 'success', absent: 'error',
})[status] || 'neutral';

function PageTitle({ kicker, title, desc, action }) {
  return <div className="dash-page-title"><div><span className="section-kicker">{kicker}</span><h1>{title}</h1><p>{desc}</p></div>{action}</div>;
}

function Stat({ icon: Icon, label, value, note, tone = 'teal' }) {
  return <div className="stat-card"><span className={`stat-icon ${tone}`}><Icon size={20}/></span><div><small>{label}</small><strong>{value}</strong><span>{note}</span></div></div>;
}

function Empty({ children }) {
  return <div className="empty-state"><strong>{children}</strong></div>;
}

const dayText = (value) => {
  const date = parseDate(value);
  return date ? new Intl.DateTimeFormat('ar-EG', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' }).format(date) : '—';
};
const timeText = (value) => formatTime(value);

/* ============================ جلساتي — الطالب ============================ */
export function ConnectedStudentSessions() {
  const [state, setState] = useState({ sessions: [], balance: null, name: '' });
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState('');
  const [tab, setTab] = useState('all');

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const { user } = await authApi.me();
        const [sessionResult, balanceResult] = await Promise.all([
          studentApi.sessions(user.id), studentApi.sessionBalance(user.id),
        ]);
        if (!active) return;
        setState({
          sessions: [...sessionResult.sessions].sort((a, b) => new Date(b.scheduled_at) - new Date(a.scheduled_at)),
          balance: balanceResult.balance,
          name: user.full_name,
        });
      } catch (requestError) { if (active) setError(requestError.message); }
      finally { if (active) setLoading(false); }
    })();
    return () => { active = false; };
  }, []);

  const now = Date.now();
  const { upcoming, past } = useMemo(() => {
    const divided = state.sessions.reduce((acc, session) => {
      const isPast = session.status !== 'scheduled' || new Date(session.scheduled_at).getTime() < now;
      (isPast ? acc.past : acc.upcoming).push(session);
      return acc;
    }, { upcoming: [], past: [] });
    return { upcoming: divided.upcoming.reverse(), past: divided.past };
  }, [state.sessions, now]);

  const filter = (list) => list.filter((session) => JSON.stringify(session).toLowerCase().includes(query.trim().toLowerCase()));
  const shown = tab === 'upcoming' ? filter(upcoming) : tab === 'past' ? filter(past) : filter([...upcoming, ...past]);

  return <>
    <PageTitle kicker="طالب" title="الجلسات"
      desc="استعرض الجلسات القادمة والسابقة وحالات الحضور."
      action={<Link className="btn btn-primary" to="/student/bookings"><CalendarCheck size={17}/> احجز جلسة</Link>}/>
    {error && <p className="api-error" role="alert">{error}</p>}
    {loading && <p role="status">جارٍ تحميل جلساتك...</p>}
    {!loading && !error && <>
      <div className="stats-grid">
        <Stat icon={CalendarDays} label="الجلسات القادمة" value={upcoming.length} note="مجدولة في حسابك" tone="blue"/>
        <Stat icon={Hourglass} label="الجلسات المتبقية في رصيدك" value={state.balance?.remaining_sessions ?? '—'} note="محسوبة من حركة الرصيد" tone="peach"/>
        <Stat icon={CheckCircle2} label="الجلسات السابقة" value={past.length} note="حسب سجل الحضور"/>
      </div>
      <section className="panel table-panel">
        <div className="panel-head">
          <div><h3>سجل جلساتي</h3><p>كل الجلسات المرتبطة بحسابك والاستثناءات لا تظهر هنا.</p></div>
          <CalendarDays size={19}/>
        </div>
        <div className="sessions-tabs" role="group" aria-label="تصنيف الجلسات">
          <button className={`session-tab ${tab === 'all' ? 'active' : ''}`} type="button" onClick={() => setTab('all')}>الكل</button>
          <button className={`session-tab ${tab === 'upcoming' ? 'active' : ''}`} type="button" onClick={() => setTab('upcoming')}>القادمة ({upcoming.length})</button>
          <button className={`session-tab ${tab === 'past' ? 'active' : ''}`} type="button" onClick={() => setTab('past')}>السابقة ({past.length})</button>
        </div>
        <label className="search-box"><Search size={15}/><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="ابحث باسم المحفظ أو الحالة..."/></label>
        {shown.length ? <div className="table-wrap"><table>
          <thead><tr><th>الموعد</th><th>المحفظ</th><th>المدة</th><th>الحالة</th><th>الحضور</th></tr></thead>
          <tbody>{shown.map((session) => <tr key={session.id}>
            <td>{formatDateTime(session.scheduled_at)}</td>
            <td>{session.teacher_name || '—'}</td>
            <td>{session.duration_minutes ? `${session.duration_minutes} دقيقة` : '—'}</td>
            <td><span className={`status-pill ${statusPill(session.status)}`}>{statusText(session.status)}</span></td>
            <td>{session.attendance_status ? <span className={`status-pill ${statusPill(session.attendance_status)}`}>{statusText(session.attendance_status)}</span> : '—'}</td>
          </tr>)}</tbody>
        </table></div> : <Empty>{upcoming.length ? 'لا توجد جلسات مطابقة للبحث.' : 'لا توجد جلسات مسجلة في حسابك بعد. احجز أول جلسة من صفحة حجز جلسة.'}</Empty>}
      </section>
      {upcoming.length > 0 && <>
        <div className="dash-section-head"><div><h2>جلساتك القادمة</h2><p>الموعد القادم محفوظ في قاعدة البيانات.</p></div><span className="date-chip"><Clock3 size={15}/> قادمة</span></div>
        <div className="session-card-list">{filter(upcoming).map((session) => <article className="panel session-card" key={session.id}>
          <div className="session-card-date">
            <span className="session-day">{parseDate(session.scheduled_at) ? new Intl.DateTimeFormat('ar-EG', { weekday: 'long' }).format(parseDate(session.scheduled_at)) : '—'}</span>
            <strong>{dayText(session.scheduled_at)}</strong>
            <small>{timeText(session.scheduled_at)} · {session.duration_minutes || '—'} دقيقة</small>
          </div>
          <div className="session-card-body">
            <div className="session-card-meta"><UserRound size={16}/><span>{session.teacher_name || 'محفظ مرتبط بحسابك'}</span></div>
            <span className={`status-pill ${statusPill(session.status)}`}>{statusText(session.status)}</span>
          </div>
        </article>)}</div>
      </>}
    </>}
  </>;
}

/* ============================ حجز جلسة — الطالب ============================ */
export function ConnectedStudentBookings() {
  const [slots, setSlots] = useState([]);
  const [teachers, setTeachers] = useState([]);
  const [balance, setBalance] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState('');
  const [message, setMessage] = useState('');
  const [bookingDone, setBookingDone] = useState(false);
  const [teacherFilter, setTeacherFilter] = useState('all');
  const [query, setQuery] = useState('');

  const load = async () => {
    setLoading(true);
    try {
      const [{ user }, teacherResult] = await Promise.all([authApi.me(), teacherApi.list()]);
      const approved = teacherResult.teachers.filter((teacher) => teacher.is_approved);
      const available = (await Promise.all(approved.map(async (teacher) => {
        const response = await teacherApi.availability(teacher.id);
        return response.availability
          .filter((slot) => slot.is_open && new Date(slot.starts_at).getTime() > Date.now())
          .map((slot) => ({ ...slot, teacher_name: teacher.full_name }));
      }))).flat().sort((a, b) => new Date(a.starts_at) - new Date(b.starts_at));
      const balanceResult = await studentApi.sessionBalance(user.id);
      setSlots(available);
      setTeachers(approved);
      setBalance(balanceResult.balance);
      setError('');
    } catch (requestError) { setError(requestError.message); }
    finally { setLoading(false); }
  };
  useEffect(() => { load(); }, []);

  const book = async (slot) => {
    setBusy(slot.id);
    setMessage('');
    try {
      await sessionApi.book(slot.id);
      setSlots((current) => current.filter((item) => item.id !== slot.id));
      setBalance((current) => ({ ...current, remaining_sessions: Math.max(0, current.remaining_sessions - 1) }));
      setMessage(`تم تأكيد حجزك مع ${slot.teacher_name} في ${dayText(slot.starts_at)} — يمكنك متابعة الجلسة من صفحة جلساتي.`);
      setBookingDone(true);
    } catch (requestError) { setMessage(requestError.message); }
    finally { setBusy(''); }
  };

  const visible = slots
    .filter((slot) => teacherFilter === 'all' || String(slot.teacher_name) === teacherFilter)
    .filter((slot) => `${slot.teacher_name} ${dayText(slot.starts_at)}`.includes(query.trim()));
  const outOfBalance = balance !== null && balance.remaining_sessions <= 0;

  return <>
    <PageTitle kicker="طالب" title="حجز جلسة" desc="استعرض المواعيد المتاحة واحجز جلسة مع محفظك."/>
    {error && <p className="api-error" role="alert">{error}</p>}
    {loading && <p role="status">جارٍ تحميل المواعيد المتاحة...</p>}
    {!loading && !error && <>
      <div className="stats-grid">
        <Stat icon={Hourglass} label="رصيد الجلسات المتبقي" value={balance?.remaining_sessions ?? '—'} note="لكل جلسة مؤكدة يُخصم رصيد"/>
        <Stat icon={CalendarDays} label="المواعيد المنشورة" value={slots.length} note="من محفظيك المعتمدين" tone="blue"/>
        <Stat icon={GraduationCap} label="المحفظون المتاحون" value={new Set(slots.map((slot) => slot.teacher_name)).size} note="بمواعيد مفتوحة" tone="peach"/>
      </div>
      {bookingDone && <p className="form-ok booking-message" role="status"><CheckCircle2 size={16}/> {message} <Link to="/student/sessions" className="booking-link">عرض جلساتي <CalendarDays size={13}/></Link></p>}
      {!bookingDone && message && <p className="api-error" role="alert">{message}</p>}
      {(teachers.length > 0 || slots.length > 0) && <section className="panel booking-filters">
        <label>تصفية حسب المحفظ
          <select value={teacherFilter} onChange={(event) => setTeacherFilter(event.target.value)}>
            <option value="all">كل المحفظين</option>
            {[...new Set(slots.map((slot) => slot.teacher_name))].map((name) => <option key={name} value={name}>{name}</option>)}
          </select>
        </label>
        <label className="search-box"><Search size={15}/><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="ابحث باسم المحفظ أو التاريخ..."/></label>
      </section>}
      {outOfBalance && <p className="api-error" role="alert">لا يتوفر رصيد جلسات في حسابك؛ تواصل مع الإدارة لإضافة رصيد قبل الحجز.</p>}
      {!slots.length && !error && <section className="panel"><Empty>لا توجد مواعيد متاحة الآن.</Empty></section>}
      {visible.map((slot) => <article className="panel slot-card" key={slot.id}>
        <div className="slot-when">
          <span className="session-day">{parseDate(slot.starts_at) ? new Intl.DateTimeFormat('ar-EG', { weekday: 'long' }).format(parseDate(slot.starts_at)) : '—'}</span>
          <strong>{dayText(slot.starts_at)}</strong>
          <small>{timeText(slot.starts_at)}{slot.ends_at ? ` — ${timeText(slot.ends_at)}` : ''}</small>
        </div>
        <div className="slot-teacher"><span className="slot-avatar"><UserRound size={17}/></span><span>{slot.teacher_name}</span></div>
        <button className="btn btn-primary" type="button" disabled={!!busy || outOfBalance} onClick={() => book(slot)}>
          {busy === slot.id ? 'جارٍ تأكيد الحجز...' : outOfBalance ? 'لا يتوفر رصيد' : 'احجز الموعد'}</button>
      </article>)}
    </>}
  </>;
}

/* ============================ شهاداتي — الطالب ============================ */
export function ConnectedStudentCertificates() {
  const [certificates, setCertificates] = useState([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState('');

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const { certificates: records } = await adminApi.studentCertificates();
        if (!active) return;
        setCertificates([...records].sort((a, b) => new Date(b.issued_at) - new Date(a.issued_at)));
      } catch (requestError) { if (active) setError(requestError.message); }
      finally { if (active) setLoading(false); }
    })();
    return () => { active = false; };
  }, []);

  const visible = certificates.filter((certificate) => JSON.stringify(certificate).toLowerCase().includes(query.trim().toLowerCase()));
  const latest = certificates[0];

  return <>
    <PageTitle kicker="طالب" title="الشهادات" desc="الشهادات الصادرة للحسابات المرتبطة بك."/>
    {error && <p className="api-error" role="alert">{error}</p>}
    {loading && <p role="status">جارٍ تحميل شهاداتك...</p>}
    {!loading && !error && <>
      <div className="stats-grid">
        <Stat icon={FileBadge} label="إجمالي الشهادات" value={certificates.length} note="محفوظة في حسابك"/>
        <Stat icon={Award} label="أحدث شهادة" value={latest ? latest.title : 'لا يوجد'} note={latest ? `صدرت في ${formatDate(latest.issued_at)}` : 'لم تُصدر شهادات بعد'} tone="peach"/>
      </div>
      {certificates.length > 0 && <label className="search-box certificates-search"><Search size={15}/><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="ابحث في شهاداتك..."/></label>}
      {!visible.length && <section className="panel"><Empty>{certificates.length ? 'لا توجد شهادات مطابقة للبحث.' : 'لا توجد شهادات صادرة.'}</Empty></section>}
      <div className="certificate-grid">{visible.map((certificate) => <article className="panel certificate-card" key={certificate.id}>
        <span className="certificate-seal"><Award size={24}/></span>
        <h2>{certificate.title}</h2>
        <p className="certificate-number">رقم الشهادة: <strong>{certificate.certificate_number}</strong></p>
        <small>تاريخ الإصدار: {certificate.issued_at ? formatDate(certificate.issued_at) : '—'}</small>
        {certificate.file_url
          ? <a className="btn btn-primary" href={certificate.file_url} target="_blank" rel="noreferrer">فتح الشهادة <Award size={16}/></a>
          : <button className="btn btn-outline" type="button" disabled>لا يوجد ملف مرفق</button>}
      </article>)}</div>
    </>}
  </>;
}
