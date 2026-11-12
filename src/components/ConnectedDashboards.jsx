import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowLeft, BookMarked, BookOpen, Bot, CalendarDays, Camera, CheckCircle2, ClipboardList,
  GraduationCap, Heart, Moon, Pencil, Plus, QrCode, RotateCcw, Send, Sun, Users, Wallet, X,
} from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import {
  adminApi, adhkarApi, authApi, baqarahApi, parentApi, sessionApi, studentApi, teacherApi, wirdApi,
} from '../lib/api.js';

const surahs = [
  'الفاتحة','البقرة','آل عمران','النساء','المائدة','الأنعام','الأعراف','الأنفال','التوبة','يونس',
  'هود','يوسف','الرعد','إبراهيم','الحجر','النحل','الإسراء','الكهف','مريم','طه',
  'الأنبياء','الحج','المؤمنون','النور','الفرقان','الشعراء','النمل','القصص','العنكبوت','الروم',
  'لقمان','السجدة','الأحزاب','سبأ','فاطر','يس','الصافات','ص','الزمر','غافر',
  'فصلت','الشورى','الزخرف','الدخان','الجاثية','الأحقاف','محمد','الفتح','الحجرات','ق',
  'الذاريات','الطور','النجم','القمر','الرحمن','الواقعة','الحديد','المجادلة','الحشر','الممتحنة',
  'الصف','الجمعة','المنافقون','التغابن','الطلاق','التحريم','الملك','القلم','الحاقة','المعارج',
  'نوح','الجن','المزمل','المدثر','القيامة','الإنسان','المرسلات','النبأ','النازعات','عبس',
  'التكوير','الانفطار','المطففين','الانشقاق','البروج','الطارق','الأعلى','الغاشية','الفجر','البلد',
  'الشمس','الليل','الضحى','الشرح','التين','العلق','القدر','البينة','الزلزلة','العاديات',
  'القارعة','التكاثر','العصر','الهمزة','الفيل','قريش','الماعون','الكوثر','الكافرون','النصر',
  'المسد','الإخلاص','الفلق','الناس',
];

function PageTitle({ kicker, title, desc, action }) {
  return <div className="dash-page-title"><div><span className="section-kicker">{kicker}</span><h1>{title}</h1><p>{desc}</p></div>{action}</div>;
}

function Stat({ icon: Icon, label, value, note, tone = 'teal' }) {
  return <div className="stat-card"><span className={`stat-icon ${tone}`}><Icon size={20}/></span><div><small>{label}</small><strong>{value}</strong><span>{note}</span></div></div>;
}

function Feedback({ error, loading }) {
  if (error) return <p className="api-error" role="alert">{error}</p>;
  if (loading) return <p role="status">جارٍ تحميل البيانات من المنصة...</p>;
  return null;
}

function statusText(status) {
  return ({ scheduled: 'مجدولة', completed: 'مكتملة', cancelled: 'ملغاة', present: 'حاضر', absent: 'غائب' })[status] || status || '—';
}

function parseDate(value) {
  if (value === null || value === undefined || value === '') return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function displayDate(value) {
  const date = parseDate(value);
  if (!date) return '—';
  return new Intl.DateTimeFormat('ar-EG', { dateStyle: 'medium', timeStyle: 'short' }).format(date);
}

function TableEmpty({ children }) {
  return <div className="empty-state"><strong>{children}</strong></div>;
}

export function ConnectedStudentDashboard({ notify }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const load = async () => {
    try {
      const { user } = await authApi.me();
      const [progress, sessions, balance, wird, wirdHistory, baqarah, baqarahHistory] = await Promise.all([
        studentApi.progress(user.id), studentApi.sessions(user.id), studentApi.sessionBalance(user.id),
        wirdApi.current(), wirdApi.history(), baqarahApi.today(), baqarahApi.history(),
      ]);
      setData({ user, progress: progress.progress, sessions: sessions.sessions, balance: balance.balance,
        wird: wird.wird, wirdHistory: wirdHistory.history, baqarah: baqarah.reading, baqarahHistory: baqarahHistory.history });
      setError('');
    } catch (requestError) { setError(requestError.message); }
  };
  useEffect(() => { load(); }, []);
  const complete = async (kind) => {
    if (busy) return;
    if (kind === 'wird' && !data?.wird) {
      notify('أنشئ وردك أولًا من صفحة الورد اليومي.');
      return;
    }
    setBusy(true);
    try {
      if (kind === 'wird') await wirdApi.complete(data.wird.id);
      else await baqarahApi.completeToday();
      await load();
      notify('تم حفظ الإنجاز.');
    } catch (requestError) { notify(requestError.message); }
    finally { setBusy(false); }
  };
  const today = new Date().toLocaleDateString('en-CA');
  const lastProgress = data?.progress?.[0];
  const nextSession = data?.sessions?.find((session) => {
    const scheduledAt = parseDate(session.scheduled_at);
    return session.status === 'scheduled' && scheduledAt && scheduledAt >= new Date();
  });
  const completionsThisMonth = [...(data?.wirdHistory || []), ...(data?.baqarahHistory || [])]
    .filter((entry) => {
      const completedAt = parseDate(entry.completion_date);
      return completedAt && completedAt >= new Date(new Date().getFullYear(), new Date().getMonth(), 1);
    }).length;
  return <>
    <PageTitle kicker="لوحة الطالب" title={`أهلًا ${data?.user?.full_name || 'بك'}، نكمل رحلتنا اليوم`} desc="ملخص تقدمك ومهامك المحفوظة في حسابك." action={<Link className="btn btn-primary" to="/student/bookings">احجز جلسة <Plus size={17}/></Link>}/>
    <Feedback error={error} loading={!data && !error}/>
    {data && <>
      <div className="stats-grid">
        <Stat icon={BookOpen} label="آخر موضع حفظ" value={lastProgress ? `سورة ${surahs[lastProgress.surah_number - 1]}، آية ${lastProgress.end_ayah}` : 'لا يوجد سجل'} note="من سجلات المحفظ"/>
        <Stat icon={CalendarDays} label="الجلسات المتبقية" value={data.balance.remaining_sessions} note="محسوبة من حركة الرصيد" tone="peach"/>
        <Stat icon={CheckCircle2} label="إنجازات هذا الشهر" value={completionsThisMonth} note="الورد وسورة البقرة" tone="blue"/>
      </div>
      <div className="dash-section-head"><div><h2>مهام اليوم</h2><p>يسجل كل نوع من الإنجاز بشكل مستقل.</p></div><span className="date-chip"><CalendarDays size={15}/> اليوم</span></div>
      <div className="tasks-grid">
        <article className="task-card"><div className="task-card-top"><span className="task-icon"><BookMarked size={21}/></span><span className={`status-pill ${data.wirdHistory.some((entry) => entry.completion_date === today) ? 'success' : 'warning'}`}>{data.wirdHistory.some((entry) => entry.completion_date === today) ? 'مكتمل' : 'لم يسجّل بعد'}</span></div><h3>وردي اليوم</h3><p>{data.wird?.wird_description || 'أنشئ وردك اليومي أولًا.'}</p><small>{data.wird ? `${data.wird.start_reference} — ${data.wird.end_reference}` : 'اختَر مقدارًا يناسبك من صفحة الورد'}</small><Link className="btn btn-outline" to="/student/wird">إدارة الورد</Link><button className="btn btn-primary" disabled={busy || !data.wird || data.wirdHistory.some((entry) => entry.completion_date === today)} onClick={() => complete('wird')}>تسجيل الإنجاز <ArrowLeft size={15}/></button></article>
        <article className="task-card peach"><div className="task-card-top"><span className="task-icon"><BookOpen size={21}/></span><span className={`status-pill ${data.baqarah.is_completed ? 'success' : 'warning'}`}>{data.baqarah.is_completed ? 'مكتمل' : 'لم يسجّل بعد'}</span></div><h3>قراءة سورة البقرة</h3><p>مهمة يومية مستقلة عن الورد.</p><small>{data.baqarah.is_completed ? 'أُنجزت قراءة اليوم' : 'لم تسجل قراءة اليوم بعد'}</small><Link className="btn btn-outline" to="/student/baqarah">عرض السجل</Link><button className="btn btn-primary" disabled={busy || data.baqarah.is_completed} onClick={() => complete('baqarah')}>تسجيل الإنجاز <ArrowLeft size={15}/></button></article>
      </div>
      {busy && <p role="status">جارٍ حفظ الإنجاز...</p>}
      <div className="dashboard-lower">
        <section className="panel"><div className="panel-head"><div><h3>جلستك القادمة</h3><p>من سجل الجلسات المرتبط بحسابك.</p></div><CalendarDays size={19}/></div>{nextSession ? <p>{displayDate(nextSession.scheduled_at)} · {nextSession.duration_minutes} دقيقة</p> : <TableEmpty>لا توجد جلسة قادمة مسجلة</TableEmpty>}</section>
        <section className="panel"><div className="panel-head"><div><h3>تقدمي في الحفظ</h3><p>آخر تحديث مسجل من المحفظ.</p></div><ClipboardList size={19}/></div>{lastProgress ? <p>سورة {surahs[lastProgress.surah_number - 1]}، من آية {lastProgress.start_ayah} إلى {lastProgress.end_ayah}</p> : <TableEmpty>لم يسجل تقدم بعد</TableEmpty>}</section>
      </div>
    </>}
  </>;
}

export function ConnectedChildDashboard(props) {
  return <><div className="child-welcome"><h2>رحلتك مع القرآن جميلة</h2><p>هذه مهامك وتقدمك المحفوظان في حسابك.</p></div><ConnectedStudentDashboard {...props}/></>;
}

export function ConnectedParentDashboard() {
  const [children, setChildren] = useState([]);
  const [selected, setSelected] = useState('');
  const [summary, setSummary] = useState(null);
  const [error, setError] = useState('');
  const [loadingChildren, setLoadingChildren] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [saving, setSaving] = useState(false);
  const loadChildren = async () => {
    setLoadingChildren(true);
    try { const result = await parentApi.children(); setChildren(result.children); setSelected((value) => result.children.some((child) => child.id === value) ? value : result.children[0]?.id || ''); setError(''); }
    catch (requestError) { setError(requestError.message); }
    finally { setLoadingChildren(false); }
  };
  useEffect(() => { loadChildren(); }, []);
  useEffect(() => {
    if (!selected) { setSummary(null); return undefined; }
    let active = true;
    Promise.all([
      parentApi.child(selected),
      parentApi.childProgress(selected),
      parentApi.childSessions(selected),
      parentApi.childWird(selected),
      parentApi.childBaqarah(selected),
      parentApi.childNotes(selected),
      studentApi.sessionBalance(selected),
    ])
      .then(([child, progress, sessions, wird, baqarah, notes, balance]) => {
        if (active) setSummary({
          child: child.child, progress: progress.progress, sessions: sessions.sessions,
          wird: wird.wird, wirdHistory: wird.history, baqarahHistory: baqarah.history,
          notes: notes.notes, balance: balance.balance,
        });
      })
      .catch((requestError) => { if (active) setError(requestError.message); });
    return () => { active = false; };
  }, [selected]);
  const createChild = async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    setSaving(true);
    setError('');
    try {
      await parentApi.addChild(Object.fromEntries(new FormData(form).entries()));
      form.reset();
      setShowForm(false);
      setSelected('');
      await loadChildren();
    } catch (requestError) { setError(requestError.message); }
    finally { setSaving(false); }
  };
  const upcoming = summary?.sessions.filter((item) => item.status === 'scheduled' && new Date(item.scheduled_at) >= new Date()).length || 0;
  return <>
    <PageTitle kicker="لوحة ولي الأمر" title="متابعة الأبناء" desc="تعرض اللوحة سجلات الأطفال المرتبطين بحسابك." action={<button className="btn btn-primary" onClick={() => setShowForm((value) => !value)}><Plus size={16}/> إضافة طفل</button>}/>
    <Feedback error={error} loading={loadingChildren}/>
    {showForm && <form className="panel form-grid" onSubmit={createChild}><label>اسم الطفل<input name="full_name" required maxLength="200"/></label><label>البريد الإلكتروني للطفل<input name="email" type="email" required/></label><label>كلمة مرور أولية<input name="password" type="password" minLength="8" required/></label><label>تاريخ الميلاد<input name="date_of_birth" type="date"/></label><button className="btn btn-primary" disabled={saving}>{saving ? 'جارٍ الحفظ...' : 'إنشاء وربط الحساب'}</button></form>}
    <div className="stats-grid"><Stat icon={Users} label="الأبناء المرتبطون" value={children.length} note="في حسابك"/><Stat icon={CalendarDays} label="جلسات الطفل المحدد القادمة" value={upcoming} note={summary?.child.full_name || 'اختر طفلًا'} tone="peach"/><Stat icon={BookOpen} label="سجلات تقدم الحفظ" value={summary?.progress.length ?? '—'} note="للطالب المحدد" tone="blue"/></div>
    {children.length > 0 && <label className="dashboard-child-select">الطفل المحدد<select value={selected} onChange={(event) => setSelected(event.target.value)}>{children.map((child) => <option value={child.id} key={child.id}>{child.full_name}</option>)}</select></label>}
    {summary && <>
      <div className="stats-grid"><Stat icon={Wallet} label="الجلسات المتبقية" value={summary.balance.remaining_sessions} note={summary.child.full_name}/><Stat icon={BookMarked} label="الورد اليومي" value={summary.wird?.wird_description || 'غير محدد'} note="اختيار الطفل" tone="blue"/><Stat icon={CheckCircle2} label="سورة البقرة اليوم" value={summary.baqarahHistory.some((item) => item.completion_date === new Date().toLocaleDateString('en-CA')) ? 'مكتملة' : 'غير مكتملة'} note="تسجيل الطفل" tone="peach"/></div>
      <section className="panel"><div className="panel-head"><div><h3>{summary.child.full_name} — الجلسات</h3><p>الجلسات والحضور والغياب المسجل.</p></div><Users size={19}/></div><div className="table-wrap"><table><thead><tr><th>التاريخ</th><th>المحفظ</th><th>الحالة</th></tr></thead><tbody>{summary.sessions.map((session) => <tr key={session.id}><td>{displayDate(session.scheduled_at)}</td><td>{session.teacher_name}</td><td>{statusText(session.attendance_status || session.status)}</td></tr>)}</tbody></table></div>{summary.sessions.length === 0 && <TableEmpty>لا توجد جلسات مسجلة لهذا الطفل.</TableEmpty>}</section>
      {summary.notes?.length > 0 && <section className="panel"><div className="panel-head"><div><h3>ملاحظات المحفظ</h3><p>آخر ملاحظات المسجل بواسطة المحفظ.</p></div><ClipboardList size={19}/></div>{summary.notes.map((note) => <p className="teacher-note-entry" key={note.id}>{note.note}<small> — {note.teacher_name} · {new Intl.DateTimeFormat('ar-EG', { dateStyle: 'medium' }).format(parseDate(note.created_at) || new Date())}</small></p>)}</section>}
    </>}
    {!children.length && !error && <section className="panel empty-state"><Users size={24}/><strong>لا توجد ملفات أبناء مرتبطة بحسابك.</strong><button className="btn btn-primary" onClick={() => setShowForm(true)}>إضافة طفل <Plus size={16}/></button></section>}
  </>;
}

export function ConnectedTeacherDashboard({ notify }) {
  const [students, setStudents] = useState([]);
  const [sessions, setSessions] = useState([]);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState('');
  const [loading, setLoading] = useState(true);
  const load = async () => {
    setLoading(true);
    try { const [studentResult, sessionResult] = await Promise.all([teacherApi.students(), teacherApi.sessions()]); setStudents(studentResult.students); setSessions(sessionResult.sessions); setError(''); }
    catch (requestError) { setError(requestError.message); }
    finally { setLoading(false); }
  };
  useEffect(() => { load(); }, []);
  const attendance = async (id, status) => {
    setSaving(id);
    try { await sessionApi.attendance(id, status); await load(); notify(status === 'present' ? 'تم تسجيل الحضور.' : 'تم تسجيل الغياب دون خصم رصيد.'); }
    catch (requestError) { notify(requestError.message); }
    finally { setSaving(''); }
  };
  const today = sessions.filter((session) => new Date(session.scheduled_at).toDateString() === new Date().toDateString());
  return <>
    <PageTitle kicker="مساحة المحفظ" title="مرحبًا بك" desc="قائمة طلابك وجلساتك المسجلة في المنصة." action={<Link className="btn btn-primary" to="/teacher/scan"><QrCode size={17}/> مسح QR</Link>}/>
    <Feedback error={error} loading={loading}/>
    <div className="stats-grid"><Stat icon={Users} label="الطلاب المرتبطون" value={students.length} note="روابط نشطة"/><Stat icon={CalendarDays} label="جلسات اليوم" value={today.length} note="من جدول الجلسات" tone="peach"/><Stat icon={ClipboardList} label="بانتظار الحضور" value={sessions.filter((session) => session.status === 'scheduled' && !session.attendance_status).length} note="تحتاج تسجيل الحضور" tone="blue"/></div>
    <section className="panel"><div className="panel-head"><div><h3>جلساتي</h3><p>الغياب لا يخصم رصيد الجلسات.</p></div><CalendarDays size={19}/></div>
      {!sessions.length && !error ? <TableEmpty>لا توجد جلسات مسجلة.</TableEmpty> : <div className="table-wrap"><table><thead><tr><th>الطالب</th><th>الموعد</th><th>الحالة</th><th>الإجراء</th></tr></thead><tbody>{sessions.map((session) => <tr key={session.id}><td>{session.student_name}</td><td>{displayDate(session.scheduled_at)}</td><td>{statusText(session.attendance_status || session.status)}</td><td>{session.status === 'cancelled' ? 'ملغاة' : <><button className="btn btn-outline" disabled={!!saving} onClick={() => attendance(session.id, 'present')}>{saving === session.id ? 'جارٍ الحفظ...' : 'حاضر'}</button> <button className="btn btn-outline" disabled={!!saving} onClick={() => attendance(session.id, 'absent')}>غائب</button></>}</td></tr>)}</tbody></table></div>}
    </section>
  </>;
}

export function ConnectedAdminDashboard() {
  const [stats, setStats] = useState(null);
  const [userCount, setUserCount] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const { statistics } = await adminApi.statistics();
        if (!active) return;
        setStats(statistics);
        if (statistics.users !== undefined && statistics.users !== null) {
          setUserCount(statistics.users);
          return;
        }
        const { users } = await adminApi.users({ limit: 100 });
        if (active) setUserCount(users.length === 100 ? '100+' : users.length);
      } catch (requestError) {
        if (active) setError(requestError.message);
      }
    };
    load();
    return () => { active = false; };
  }, []);
  return <>
    <PageTitle kicker="إدارة المنصة" title="لوحة الإدارة" desc="ملخص مباشر من قاعدة البيانات."/>
    <Feedback error={error} loading={!stats && !error}/>
    {stats && <div className="stats-grid"><Stat icon={Users} label="إجمالي المستخدمين" value={userCount ?? 'غير متاح'} note="حساب مسجل"/><Stat icon={GraduationCap} label="المحفظون المعتمدون" value={stats.teachers} note="حسابات نشطة" tone="peach"/><Stat icon={CalendarDays} label="الجلسات القادمة" value={stats.upcoming_sessions} note="مجدولة" tone="blue"/><Stat icon={Wallet} label="المدفوعات الناجحة" value={stats.successful_payments} note="مسجلة" tone="peach"/></div>}
    <div className="admin-grid"><section className="panel"><div className="panel-head"><div><h3>إدارة المستخدمين</h3><p>الحسابات المسجلة في المنصة.</p></div><Users size={19}/></div><Link className="btn btn-primary" to="/admin/users">عرض المستخدمين</Link></section><section className="panel"><div className="panel-head"><div><h3>الجلسات والمدفوعات</h3><p>السجلات المسجلة.</p></div><CalendarDays size={19}/></div><Link className="btn btn-outline" to="/admin/sessions">الجلسات</Link> <Link className="btn btn-outline" to="/admin/payments">المدفوعات</Link></section></div>
  </>;
}

export function ConnectedDailyTask({ kind, notify }) {
  const isWird = kind === 'wird';
  const [record, setRecord] = useState(null);
  const [history, setHistory] = useState([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [editing, setEditing] = useState(false);
  const load = async () => {
    setLoading(true);
    try {
      if (isWird) {
        const [current, completed] = await Promise.all([wirdApi.current(), wirdApi.history()]);
        setRecord(current.wird);
        setHistory(completed.history);
      } else {
        const [today, completed] = await Promise.all([baqarahApi.today(), baqarahApi.history()]);
        setRecord(today.reading);
        setHistory(completed.history);
      }
      setError('');
    } catch (requestError) { setError(requestError.message); }
    finally { setLoading(false); }
  };
  useEffect(() => { load(); }, [kind]);
  const submit = async (event) => {
    event.preventDefault();
    setSaving(true);
    setError('');
    const form = event.currentTarget;
    const values = Object.fromEntries(new FormData(form).entries());
    try {
      if (isWird) {
        if (record?.id) await wirdApi.update(record.id, values);
        else await wirdApi.create(values);
        setEditing(false);
        notify('تم حفظ الورد.');
      } else {
        const data = {};
        if (values.last_ayah) data.last_ayah = Number(values.last_ayah);
        if (values.last_page) data.last_page = Number(values.last_page);
        if (values.notes) data.notes = values.notes;
        await baqarahApi.completeToday(data);
        notify('تم تسجيل قراءة اليوم.');
      }
      await load();
    } catch (requestError) { setError(requestError.message); }
    finally { setSaving(false); }
  };
  const today = new Date().toLocaleDateString('en-CA');
  const todayDone = isWird
    ? history.some((item) => item.completion_date === today)
    : record?.is_completed;
  return <>
    <Feedback error={error} loading={loading}/>
    <div className="task-detail-layout">
      <section className="panel task-detail"><span className="section-kicker">{isWird ? 'وردك المحفوظ' : 'سجل سورة البقرة'}</span><div className="detail-symbol"><BookOpen size={25}/></div>
        <h2>{isWird ? (record?.wird_description || 'أنشئ وردك اليومي') : 'قراءة سورة البقرة'}</h2>
        <p>{isWird ? 'يُحفظ الورد في حسابك ويمكن تعديله لاحقًا.' : 'سجّل إنجاز القراءة ومقدار التقدم الاختياري لهذا اليوم.'}</p>
        {isWird && (!record || editing) && <form className="form-grid" onSubmit={submit}>
          <label>وصف الورد<input name="wird_description" required defaultValue={record?.wird_description || ''} placeholder="مثال: قراءة جزء يوميًا"/></label>
          <label>بداية الورد<input name="start_reference" required defaultValue={record?.start_reference || ''} placeholder="مثال: البقرة، الآية ١"/></label>
          <label>نهاية الورد<input name="end_reference" required defaultValue={record?.end_reference || ''} placeholder="مثال: البقرة، الآية ٢٠"/></label>
          <button className="btn btn-primary" disabled={saving}>{saving ? 'جارٍ الحفظ...' : 'حفظ الورد'}</button>
        </form>}
        {!isWird && <form className="form-grid" onSubmit={submit}>
          <label>آخر آية وصلت إليها<input name="last_ayah" type="number" min="1" max="286" defaultValue={record?.last_ayah || ''}/></label>
          <label>آخر صفحة<input name="last_page" type="number" min="1" max="604" defaultValue={record?.last_page || ''}/></label>
          <label>ملاحظة<textarea name="notes" defaultValue={record?.notes || ''}/></label>
          <button className="btn btn-primary" disabled={saving || todayDone}>{saving ? 'جارٍ الحفظ...' : todayDone ? 'تم تسجيل إنجاز اليوم' : 'تسجيل إنجاز اليوم'} <CheckCircle2 size={17}/></button>
        </form>}
        {isWird && record && !editing && <div className="task-action-row"><button className="btn btn-outline" onClick={() => setEditing(true)}>تعديل الورد</button><button className="btn btn-primary" disabled={saving || todayDone} onClick={async () => { setSaving(true); try { await wirdApi.complete(record.id); await load(); notify('تم تسجيل إنجاز الورد.'); } catch (e) { setError(e.message); } finally { setSaving(false); } }}>{todayDone ? 'تم إنجاز ورد اليوم' : 'تسجيل إنجاز اليوم'}</button></div>}
      </section>
      <section className="panel history-panel"><div className="panel-head"><div><h3>سجل الإنجاز</h3><p>سجلات محفوظة في قاعدة البيانات.</p></div><CalendarDays size={18}/></div>
        {!history.length ? <TableEmpty>لا توجد إنجازات مسجلة بعد.</TableEmpty> : <div className="table-wrap"><table><thead><tr><th>التاريخ</th><th>الحالة</th><th>المقدار</th></tr></thead><tbody>{history.map((item) => <tr key={item.id}><td>{parseDate(item.completion_date) ? new Intl.DateTimeFormat('ar-EG', { dateStyle: 'medium' }).format(parseDate(item.completion_date)) : '—'}</td><td>{item.is_completed ? 'مكتمل' : 'غير مكتمل'}</td><td>{isWird ? item.wird_description : item.last_page ? `صفحة ${item.last_page}` : item.last_ayah ? `آية ${item.last_ayah}` : '—'}</td></tr>)}</tbody></table></div>}
      </section>
    </div>
  </>;
}

export function ConnectedScanPage() {
  const [token, setToken] = useState('');
  const [profile, setProfile] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [noteDraft, setNoteDraft] = useState('');
  const [noteSaving, setNoteSaving] = useState(false);
  const [cameraError, setCameraError] = useState('');
  const [scanning, setScanning] = useState(false);
  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const intervalRef = useRef(null);
  const detectorRef = useRef(null);
  const verifyingRef = useRef(false);
  const stopCamera = () => {
    if (intervalRef.current) window.clearInterval(intervalRef.current);
    intervalRef.current = null;
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    setScanning(false);
  };
  useEffect(() => () => {
    if (intervalRef.current) window.clearInterval(intervalRef.current);
    streamRef.current?.getTracks().forEach((track) => track.stop());
  }, []);
  const verifyToken = async (value) => {
    if (!value || verifyingRef.current) return;
    verifyingRef.current = true;
    setLoading(true);
    setProfile(null);
    setNoteDraft('');
    setError('');
    try { const result = await teacherApi.scanQr(value); setProfile(result.profile); setToken(value); }
    catch (requestError) { setError(requestError.message); }
    finally { setLoading(false); verifyingRef.current = false; }
  };
  const saveNote = async (event) => {
    event.preventDefault();
    if (!profile?.student?.id || !noteDraft.trim() || noteSaving) return;
    setNoteSaving(true);
    setError('');
    try {
      await teacherApi.addStudentNote(profile.student.id, noteDraft.trim());
      const result = await teacherApi.studentNotes(profile.student.id);
      setProfile((current) => ({ ...current, notes: result.notes }));
      setNoteDraft('');
    } catch (requestError) { setError(requestError.message); }
    finally { setNoteSaving(false); }
  };
  const submit = async (event) => {
    event.preventDefault();
    stopCamera();
    await verifyToken(token.trim());
  };
  const startCamera = async () => {
    setCameraError('');
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError('المتصفح لا يدعم الوصول إلى الكاميرا. أدخل الرمز يدويًا.');
      return;
    }
    if (typeof window.BarcodeDetector !== 'function') {
      setCameraError('ميزة قراءة QR غير مدعومة في هذا المتصفح. أدخل الرمز يدويًا.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
      streamRef.current = stream;
      detectorRef.current = new window.BarcodeDetector({ formats: ['qr_code'] });
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      setScanning(true);
      intervalRef.current = window.setInterval(async () => {
        if (!videoRef.current || videoRef.current.readyState < 2 || verifyingRef.current) return;
        try {
          const codes = await detectorRef.current.detect(videoRef.current);
          if (codes[0]?.rawValue) {
            const value = codes[0].rawValue.trim();
            stopCamera();
            await verifyToken(value);
          }
        } catch (requestError) {
          setCameraError(requestError.message || 'تعذر قراءة الرمز من الكاميرا.');
          stopCamera();
        }
      }, 400);
    } catch (requestError) {
      stopCamera();
      setCameraError(requestError.name === 'NotAllowedError'
        ? 'لم يُسمح بالوصول إلى الكاميرا. تحقق من أذونات المتصفح أو أدخل الرمز يدويًا.'
        : 'تعذر تشغيل الكاميرا. أدخل الرمز يدويًا.');
    }
  };
  return <>
    <PageTitle kicker="مساحة المحفظ" title="التحقق من رمز الطالب" desc="أدخل الرمز الذي حصلت عليه من QR؛ سيُتحقق من صلاحية وصولك قبل عرض البيانات."/>
    <div className="scan-layout"><section className="panel scan-frame">
      {scanning ? <><video className="scan-video" ref={videoRef} muted playsInline aria-label="معاينة كاميرا مسح QR"/><button className="btn btn-outline" type="button" onClick={stopCamera}><X size={16}/> إيقاف الكاميرا</button></> : <><QrCode size={64}/><button className="btn btn-outline" type="button" onClick={startCamera}><Camera size={17}/> تشغيل الكاميرا</button></>}
      {cameraError && <p className="api-error" role="alert">{cameraError}</p>}
      <form className="form-grid" onSubmit={submit}><label>رمز QR<input value={token} onChange={(event) => setToken(event.target.value)} required autoComplete="off"/></label><button className="btn btn-primary" disabled={loading}>{loading ? 'جارٍ التحقق...' : 'التحقق وعرض الملف'}</button></form>{error && <p className="api-error" role="alert">{error}</p>}</section>
      {profile && <section className="panel"><div className="panel-head"><div><h3>{profile.student.full_name}</h3><p>ملف الطالب المرتبط بصلاحيات حسابك.</p></div><Users size={19}/></div><p>ولي الأمر: {profile.student.parent_name || '—'}</p><p>الرصيد المتبقي: {profile.balance.remaining_sessions}</p><p>الورد: {profile.wird?.wird_description || 'لا يوجد ورد نشط'}</p><p>سورة البقرة اليوم: {profile.baqarah.is_completed ? 'مكتملة' : 'غير مكتملة'}</p><h4>آخر تقدم</h4>{profile.progress.slice(0,5).map((item) => <p key={item.id}>سورة {item.surah_number}، الآيات {item.start_ayah}–{item.end_ayah}</p>)}<h4>الجلسات السابقة</h4>{profile.sessions.slice(0,5).map((session) => <p key={session.id}>{displayDate(session.scheduled_at)} · {statusText(session.attendance_status || session.status)}</p>)}<h4>ملاحظات المحفظ</h4>
        <form className="form-grid teacher-note-form" onSubmit={saveNote}><textarea value={noteDraft} onChange={(event) => setNoteDraft(event.target.value)} maxLength={2000} placeholder="أضف ملاحظة عن الطالب بعد الحصة..." aria-label="ملاحظة جديدة"/>{noteDraft.trim() && <button className="btn btn-primary" type="submit" disabled={noteSaving}>{noteSaving ? 'جارٍ الحفظ...' : 'إضافة ملاحظة'}</button>}</form>
        {(profile.notes || []).slice(0,5).map((note) => <p className="teacher-note-entry" key={note.id}>{note.note}<small> — {note.teacher_name} · {parseDate(note.created_at) ? new Intl.DateTimeFormat('ar-EG', { dateStyle: 'medium' }).format(parseDate(note.created_at)) : '—'}</small></p>)}
      </section>}
    </div>
  </>;
}

export function ConnectedStudentQrPage() {
  const [token, setToken] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const requested = useRef(false);
  const load = async () => {
    setLoading(true);
    setError('');
    try {
      const result = await studentApi.qr();
      setToken(result.token);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => {
    if (requested.current) return;
    requested.current = true;
    load();
  }, []);
  return <>
    <PageTitle kicker="ملف الطالب" title="رمز QR الخاص بك" desc="اعرض الرمز للمحفظ المرتبط بحسابك ليصل إلى ملفك بعد التحقق من الصلاحية."/>
    <section className="panel student-qr-panel">
      {loading && <p role="status">جارٍ إنشاء رمز آمن...</p>}
      {error && <p className="api-error" role="alert">{error}</p>}
      {token && <><QRCodeSVG value={token} size={240} level="Q" includeMargin title="رمز الطالب الآمن"/><p>لا تشارك هذا الرمز إلا مع محفظك. يتطلب الوصول تسجيل الدخول والارتباط النشط.</p><button className="btn btn-outline" type="button" onClick={load} disabled={loading}>إصدار رمز جديد</button></>}
    </section>
  </>;
}

export function ConnectedAdhkarPage({ embedded = false }) {
  const categories = [
    { id: 'morning', label: 'أذكار الصباح', title: 'أذكار الصباح', description: 'ابدأ يومك بذكر الله.', icon: Sun },
    { id: 'evening', label: 'أذكار المساء', title: 'أذكار المساء', description: 'اختم يومك بذكر الله.', icon: Moon },
    { id: 'after_prayer', label: 'بعد الصلاة', title: 'أذكار ما بعد الصلاة', description: 'الأذكار بعد السلام من الصلاة من كتاب حصن المسلم.', icon: Heart },
  ];
  const [category, setCategory] = useState('morning');
  const [items, setItems] = useState([]);
  const [counts, setCounts] = useState({});
  const [countsLoaded, setCountsLoaded] = useState(false);
  const [error, setError] = useState('');
  const [storageError, setStorageError] = useState('');
  const [loading, setLoading] = useState(true);
  const selected = categories.find((item) => item.id === category) || categories[0];
  const now = new Date();
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const storageKey = 'noor_adhkar_counts_v1';

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(storageKey);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          setCounts(Object.fromEntries(Object.entries(parsed).filter(([key, value]) => (
            key.includes(`:${today}:`) && Number.isInteger(value) && value >= 0
          ))));
        }
      }
    } catch (storageError) {
      setStorageError(`تعذر استعادة عدّاد الأذكار من هذا الجهاز: ${storageError.message}`);
    } finally {
      setCountsLoaded(true);
    }
  }, []);

  useEffect(() => {
    if (!countsLoaded) return;
    try {
      window.localStorage.setItem(storageKey, JSON.stringify(counts));
      setStorageError('');
    } catch (storageError) {
      setStorageError(`تعذر حفظ تقدّم العدّاد على هذا الجهاز: ${storageError.message}`);
    }
  }, [counts, countsLoaded]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    adhkarApi.list(category).then(({ adhkar }) => {
      if (active) { setItems(adhkar); setError(''); }
    }).catch((requestError) => {
      if (active) setError(requestError.message);
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [category]);
  const countKey = (item) => `${category}:${today}:${item.id}`;
  const totalTarget = items.reduce((total, item) => total + item.repetition_count, 0);
  const totalCompleted = items.reduce((total, item) => (
    total + Math.min(counts[countKey(item)] || 0, item.repetition_count)
  ), 0);
  const progress = totalTarget ? Math.round((totalCompleted / totalTarget) * 100) : 0;
  const increment = (item) => {
    const key = countKey(item);
    setCounts((current) => ({
      ...current,
      [key]: Math.min((current[key] || 0) + 1, item.repetition_count),
    }));
  };
  const resetCategory = () => {
    const prefix = `${category}:${today}:`;
    setCounts((current) => Object.fromEntries(
      Object.entries(current).filter(([key]) => !key.startsWith(prefix)),
    ));
  };
  const content = <section className="adhkar-content" aria-label={selected.label}>
    <div className="adhkar-welcome">
      <div className="adhkar-welcome-copy"><span className="adhkar-kicker">{selected.label}</span><h2>{selected.title}</h2><p>{selected.description} <a href="https://www.hisnmuslim.com/" target="_blank" rel="noreferrer">المصدر: حصن المسلم</a></p></div>
      <div className="adhkar-progress-card">
        <div className="adhkar-progress-top"><span>إنجاز هذا القسم اليوم</span><strong>{totalCompleted} / {totalTarget}</strong></div>
        <div className="adhkar-progress-track" role="progressbar" aria-label="إنجاز الأذكار" aria-valuenow={progress} aria-valuemin="0" aria-valuemax="100"><span style={{ width: `${progress}%` }}/></div>
        <small>{progress}% من أذكار اليوم</small>
      </div>
    </div>
    <div className="adhkar-tabs" role="group" aria-label="أقسام الأذكار">{categories.map((item) => {
      const Icon = item.icon;
      return <button key={item.id} type="button" aria-pressed={category === item.id} className={`adhkar-tab ${category === item.id ? 'active' : ''}`} onClick={() => setCategory(item.id)}><Icon size={18}/><span>{item.label}</span></button>;
    })}</div>
    <figure className="adhkar-verse" lang="ar">
      <span className="adhkar-verse-label">﴿ آية ﴾</span>
      <p>أَلَا بِذِكْرِ اللَّهِ تَطْمَئِنُّ الْقُلُوبُ</p>
      <small>سورة الرعد – الآية 28</small>
    </figure>
    {error && <p className="api-error" role="alert">{error}</p>}
    {storageError && <p className="api-error" role="alert">{storageError}</p>}
    {loading && <p role="status">جارٍ تحميل الأذكار...</p>}
    {!loading && !error && !items.length && <div className="empty-state"><strong>لا توجد أذكار متاحة لهذا القسم حاليًا.</strong></div>}
    {!loading && !error && items.length > 0 && <>
      <div className="adhkar-list-heading"><div><span className="section-kicker">{selected.label}</span><h3>ورد اليوم</h3></div><button className="adhkar-reset" type="button" onClick={resetCategory}><RotateCcw size={15}/> إعادة عدّ القسم</button></div>
      <div className="adhkar-list">{items.map((item, index) => {
        const count = Math.min(counts[countKey(item)] || 0, item.repetition_count);
        const complete = count >= item.repetition_count;
        return <article className={`adhkar-item ${complete ? 'is-complete' : ''}`} key={item.id}>
          <div className="adhkar-item-top"><span className="adhkar-number">{String(index + 1).padStart(2, '0')}</span><span className={`adhkar-status ${complete ? 'complete' : ''}`}>{complete ? 'اكتمل' : `المطلوب ${item.repetition_count}`}</span></div>
          <h4>{item.title}</h4><p className="adhkar-text" lang="ar">{item.content}</p>
          <div className="adhkar-item-footer"><small>{complete ? 'أحسنت، اكتمل التكرار.' : 'اضغط بعد كل مرة تردد فيها الذكر.'}</small><button className={`adhkar-counter ${complete ? 'complete' : ''}`} type="button" onClick={() => increment(item)} disabled={complete} aria-label={`عدّ تكرار الذكر ${index + 1}: ${count} من ${item.repetition_count}`}><span>{count}</span><small>/ {item.repetition_count}</small></button></div>
        </article>;
      })}</div>
    </>}
  </section>;
  return embedded ? <div className="adhkar-embedded">{content}</div> : <main className="public-page container"><div className="page-intro"><span className="section-kicker">طمأنينة اليوم</span><h1>الأذكار</h1><p>تُجلب الأذكار من واجهة حصن المسلم.</p></div>{content}</main>;
}

export function ConnectedResourcePage({ slug, role, notify }) {
  const [rows, setRows] = useState([]);
  const [studentOptions, setStudentOptions] = useState([]);
  const [availability, setAvailability] = useState([]);
  const [editingUser, setEditingUser] = useState(null);
  const [showCreateUser, setShowCreateUser] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState('');
  const [teachers, setTeachers] = useState([]);
  const [slots, setSlots] = useState([]);
  const [busy, setBusy] = useState('');
  const [message, setMessage] = useState('');
  const [profile, setProfile] = useState(null);
  const [savingProfile, setSavingProfile] = useState(false);
  const [editingProfile, setEditingProfile] = useState(false);
  const [studentProfile, setStudentProfile] = useState(null);
  const [openingProfile, setOpeningProfile] = useState('');
  const load = async () => {
    setLoading(true);
    try {
      let result = [];
      if (slug === 'students') {
        if (role === 'teacher') result = (await teacherApi.students()).students;
        else result = (await adminApi.users({ limit: 100 })).users.filter((user) => ['student', 'child'].includes(user.role));
      } else if (slug === 'users') result = (await adminApi.users({ limit: 100 })).users;
      else if (slug === 'payments') {
        const [payments, users] = await Promise.all([adminApi.payments(), adminApi.users({ limit: 100 })]);
        result = payments.payments;
        setStudentOptions(users.users.filter((user) => ['student', 'child'].includes(user.role) && user.is_active));
      }
      else if (slug === 'sessions' && role === 'parent') {
        const children = (await parentApi.children()).children;
        const sessions = await Promise.all(children.map(async (child) => {
          const response = await parentApi.childSessions(child.id);
          return response.sessions.map((session) => ({ ...session, student_name: child.full_name }));
        }));
        result = sessions.flat();
      } else if (slug === 'sessions') result = role === 'admin'
        ? (await adminApi.sessions()).sessions
        : role === 'teacher' ? (await teacherApi.sessions()).sessions : (await sessionApi.mine()).sessions;
      else if (slug === 'children') result = (await parentApi.children()).children;
      else if (slug === 'profile') {
        const account = role === 'teacher'
          ? (await teacherApi.profile()).teacher
          : ['student', 'child'].includes(role)
            ? (await studentApi.me()).student
            : (await authApi.me()).user;
        setProfile(account);
        if (role === 'teacher') setAvailability((await teacherApi.availabilityForMe()).availability);
      } else if (slug === 'progress' && role === 'parent') {
        const children = (await parentApi.children()).children;
        const progress = await Promise.all(children.map(async (child) => {
          const response = await parentApi.childProgress(child.id);
          return response.progress.map((entry) => ({ ...entry, student_name: child.full_name }));
        }));
        result = progress.flat();
      } else if (slug === 'progress') {
        if (role === 'teacher') {
          const students = (await teacherApi.students()).students;
          setStudentOptions(students);
          const progress = await Promise.all(students.map(async (student) => {
            const response = await studentApi.progress(student.id);
            return response.progress.map((entry) => ({ ...entry, student_name: student.full_name }));
          }));
          result = progress.flat();
        } else if (role === 'admin') {
          const students = (await adminApi.users({ limit: 100 })).users.filter((user) => ['student', 'child'].includes(user.role));
          setStudentOptions(students);
          const progress = await Promise.all(students.map(async (student) => {
            const response = await studentApi.progress(student.id);
            return response.progress.map((entry) => ({ ...entry, student_name: student.full_name }));
          }));
          result = progress.flat();
        } else {
          const { user } = await authApi.me();
          result = (await studentApi.progress(user.id)).progress;
        }
      } else if (slug === 'teachers') result = role === 'admin'
        ? (await adminApi.teachers()).teachers
        : (await teacherApi.list()).teachers;
      else if (slug === 'bookings') result = [];
      else throw new Error('هذا القسم لا يملك نقطة API متصلة حتى الآن؛ لم نعرض بيانات تجريبية بدلًا منها.');
      setRows(result);
      setError('');
      if (slug === 'bookings') {
        const teacherResult = await teacherApi.list();
        setTeachers(teacherResult.teachers);
        const available = await Promise.all(teacherResult.teachers.map(async (teacher) => {
          const response = await teacherApi.availability(teacher.id);
          return response.availability.map((slot) => ({ ...slot, teacher_name: teacher.full_name }));
        }));
        setSlots(available.flat());
      }
    } catch (requestError) { setError(requestError.message); }
    finally { setLoading(false); }
  };
  useEffect(() => { load(); }, [slug, role]);
  const deactivate = async (id) => {
    setBusy(id);
    try { await adminApi.deactivateUser(id); await load(); notify('تم تعطيل الحساب.'); }
    catch (requestError) { setError(requestError.message); }
    finally { setBusy(''); }
  };
  const bookSlot = async (id) => {
    setBusy(id);
    setMessage('');
    try { await sessionApi.book(id); setSlots((current) => current.filter((slot) => slot.id !== id)); setMessage('تم حجز الجلسة.'); }
    catch (requestError) { setMessage(requestError.message); }
    finally { setBusy(''); }
  };
  const saveProfile = async (event) => {
    event.preventDefault();
    setSavingProfile(true);
    setError('');
    const formData = new FormData(event.currentTarget);
    try {
      if (role === 'teacher') {
        const { teacher } = await teacherApi.updateProfile({
          bio: formData.get('bio'),
          specialization: formData.get('specialization'),
          experience_years: formData.get('experience_years') || null,
        });
        setProfile((current) => ({ ...current, ...teacher }));
      } else {
        const { student } = await studentApi.updateMe({
          full_name: formData.get('full_name'),
          phone: formData.get('phone') || null,
        });
        setProfile(student);
        setEditingProfile(false);
      }
      notify('تم حفظ بيانات الحساب.');
    } catch (requestError) { setError(requestError.message); }
    finally { setSavingProfile(false); }
  };
  const saveUser = async (event) => {
    event.preventDefault();
    const values = Object.fromEntries(new FormData(event.currentTarget).entries());
    setSavingProfile(true);
    setError('');
    try {
      if (editingUser) {
        await adminApi.updateUser(editingUser.id, {
          full_name: values.full_name,
          email: values.email,
          phone: values.phone || null,
          is_active: values.is_active === 'true',
        });
        setEditingUser(null);
        notify('تم تحديث الحساب.');
      } else {
        await adminApi.createUser(values);
        setShowCreateUser(false);
        notify('تم إنشاء الحساب.');
      }
      await load();
    } catch (requestError) { setError(requestError.message); }
    finally { setSavingProfile(false); }
  };
  const recordPayment = async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const values = Object.fromEntries(new FormData(form).entries());
    setSavingProfile(true);
    setError('');
    try {
      await adminApi.recordPayment({
        ...values,
        amount: Number(values.amount),
        sessions_added: values.status === 'succeeded' ? Number(values.sessions_added) : 0,
      });
      form.reset();
      await load();
      notify('تم تسجيل الدفعة وتحديث الرصيد عند نجاحها.');
    } catch (requestError) { setError(requestError.message); }
    finally { setSavingProfile(false); }
  };
  const addAvailability = async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const values = Object.fromEntries(new FormData(form).entries());
    setSavingProfile(true);
    setError('');
    try {
      await teacherApi.addAvailability({
        starts_at: new Date(values.starts_at).toISOString(),
        ends_at: new Date(values.ends_at).toISOString(),
      });
      form.reset();
      setAvailability((await teacherApi.availabilityForMe()).availability);
      notify('تم نشر الموعد.');
    } catch (requestError) { setError(requestError.message); }
    finally { setSavingProfile(false); }
  };
  const removeAvailability = async (id) => {
    setBusy(id);
    try {
      await teacherApi.removeAvailability(id);
      setAvailability((current) => current.filter((slot) => slot.id !== id));
      notify('تم إلغاء الموعد.');
    } catch (requestError) { setError(requestError.message); }
    finally { setBusy(''); }
  };
  const approveTeacher = async (teacher) => {
    setBusy(teacher.id);
    try {
      await teacherApi.approve(teacher.id, !teacher.is_approved);
      await load();
      notify(teacher.is_approved ? 'تم إلغاء اعتماد المحفظ.' : 'تم اعتماد المحفظ.');
    } catch (requestError) { setError(requestError.message); }
    finally { setBusy(''); }
  };
  const cancelSession = async (session) => {
    setBusy(session.id);
    try {
      await sessionApi.updateStatus(session.id, 'cancelled');
      await load();
      notify('تم إلغاء الجلسة.');
    } catch (requestError) { setError(requestError.message); }
    finally { setBusy(''); }
  };
  const recordProgress = async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const values = Object.fromEntries(new FormData(form).entries());
    setSavingProfile(true);
    setError('');
    try {
      await teacherApi.updateStudentProgress(values.student_id, {
        surah_number: Number(values.surah_number),
        start_ayah: Number(values.start_ayah),
        end_ayah: Number(values.end_ayah),
        juz_number: values.juz_number ? Number(values.juz_number) : null,
        progress_type: values.progress_type,
        notes: values.notes || null,
      });
      form.reset();
      await load();
      notify('تم حفظ تقدم الطالب.');
    } catch (requestError) { setError(requestError.message); }
    finally { setSavingProfile(false); }
  };
  const openStudentProfile = async (id) => {
    setOpeningProfile(id);
    setStudentProfile(null);
    setError('');
    try {
      const result = await teacherApi.studentProfile(id);
      setStudentProfile(result.profile);
    } catch (requestError) { setError(requestError.message); }
    finally { setOpeningProfile(''); }
  };
  const markAttendance = async (session, status) => {
    setBusy(session.id);
    setError('');
    try {
      await sessionApi.attendance(session.id, status);
      await load();
      notify(status === 'present' ? 'تم تسجيل الحضور.' : 'تم تسجيل الغياب دون خصم رصيد.');
    } catch (requestError) { setError(requestError.message); }
    finally { setBusy(''); }
  };
  if (slug === 'bookings') return <>
    <PageTitle kicker="حجز جلسة" title="المواعيد المتاحة" desc="المواعيد المنشورة من المحفظين المعتمدين."/>
    <Feedback error={error} loading={loading}/>
    {message && <p role="status">{message}</p>}
    {!loading && !error && !slots.length && <TableEmpty>لا توجد مواعيد متاحة الآن.</TableEmpty>}
    {slots.map((slot) => <div className="panel availability-item" key={slot.id}><span>{slot.teacher_name} · {displayDate(slot.starts_at)}</span><button className="btn btn-primary" disabled={!!busy} onClick={() => bookSlot(slot.id)}>{busy === slot.id ? 'جارٍ الحجز...' : 'احجز الموعد'}</button></div>)}
  </>;
  if (slug === 'profile') return <>
    <section className="panel table-panel profile-panel"><div className="panel-head"><div><h3>بيانات الحساب</h3><p>البيانات الحالية محمّلة من حسابك.</p></div>{profile && ['student', 'child'].includes(role) && !editingProfile && <button className="btn btn-outline btn-small" onClick={() => setEditingProfile(true)}><Pencil size={15}/> تعديل</button>}</div><Feedback error={error} loading={loading}/>
      {profile && ['student', 'child'].includes(role) && !editingProfile && <div className="profile-view">
        <div className="profile-avatar">{(profile.full_name || 'ط').trim().charAt(0)}</div>
        <div className="profile-info-grid">
          <div className="profile-info-item"><small>الاسم الكامل</small><strong>{profile.full_name || '—'}</strong></div>
          <div className="profile-info-item"><small>البريد الإلكتروني</small><strong dir="ltr">{profile.email || '—'}</strong></div>
          <div className="profile-info-item"><small>رقم الهاتف</small><strong dir="ltr">{profile.phone || 'لا يوجد رقم مسجّل'}</strong></div>
        </div>
      </div>}
      {profile && ['student', 'child'].includes(role) && editingProfile && <form className="form-grid" onSubmit={saveProfile}><label>الاسم الكامل<input name="full_name" required defaultValue={profile.full_name}/></label><label>البريد الإلكتروني<input value={profile.email || ''} disabled readOnly/></label><label>رقم الهاتف<input name="phone" type="tel" dir="ltr" defaultValue={profile.phone || ''}/></label><div className="form-actions"><button className="btn btn-primary" disabled={savingProfile}>{savingProfile ? 'جارٍ الحفظ...' : 'حفظ'}</button><button type="button" className="btn btn-outline" onClick={() => setEditingProfile(false)}>إلغاء</button></div></form>}
      {profile && role === 'teacher' && <form className="form-grid" onSubmit={saveProfile}><label>الاسم الكامل<input value={profile.full_name || ''} disabled readOnly/></label><label>البريد الإلكتروني<input value={profile.email || ''} disabled readOnly/></label><label>التخصص<input name="specialization" maxLength="200" defaultValue={profile.specialization || ''}/></label><label>سنوات الخبرة<input name="experience_years" type="number" min="0" max="80" defaultValue={profile.experience_years ?? ''}/></label><label>نبذة تعريفية<textarea name="bio" maxLength="5000" defaultValue={profile.bio || ''}/></label><button className="btn btn-primary" disabled={savingProfile}>{savingProfile ? 'جارٍ الحفظ...' : 'حفظ الملف'}</button><p>{profile.is_approved ? 'ملفك معتمد ويظهر للطلاب.' : 'ملفك بانتظار اعتماد الإدارة.'}</p></form>}
      {profile && role === 'parent' && <div className="profile-public"><div><h3>{profile.full_name}</h3><p>{profile.email}</p><p>{profile.phone || 'لا يوجد رقم هاتف مسجّل'}</p><p>{role}</p></div></div>}
    </section>
    {role === 'teacher' && <section className="panel">
      <div className="panel-head"><div><h3>إضافة موعد متاح</h3><p>يظهر الموعد للطلاب بعد نشره.</p></div><CalendarDays size={19}/></div>
      <form className="form-grid" onSubmit={addAvailability}><label>البداية<input name="starts_at" type="datetime-local" required/></label><label>النهاية<input name="ends_at" type="datetime-local" required/></label><button className="btn btn-primary" disabled={savingProfile}>{savingProfile ? 'جارٍ النشر...' : 'نشر الموعد'}</button></form>
      {!availability.length ? <TableEmpty>لا توجد مواعيد مستقبلية.</TableEmpty> : <div className="availability-list">{availability.map((slot) => <div className="availability-item" key={slot.id}><span>{displayDate(slot.starts_at)} — {new Intl.DateTimeFormat('ar-EG', { hour: '2-digit', minute: '2-digit' }).format(parseDate(slot.ends_at) || new Date())}</span><button className="btn btn-outline" disabled={!slot.is_open || busy === slot.id} onClick={() => removeAvailability(slot.id)}>{slot.is_open ? busy === slot.id ? 'جارٍ الإلغاء...' : 'إلغاء الموعد' : 'محجوز'}</button></div>)}</div>}
    </section>}
  </>;
  const filtered = rows.filter((row) => JSON.stringify(row).toLowerCase().includes(query.trim().toLowerCase()));
  if (slug === 'students' && role === 'teacher') return <>
    <PageTitle kicker="مساحة المحفظ" title="الطلاب" desc="قائمة الطلاب المرتبطين بحسابك فقط؛ افتح ملف كل طالب لعرض رصيده وورده وتقدمه وجلساته."/>
    <section className="panel table-panel"><div className="panel-head"><div><h3>الطلاب</h3><p>النتائج محمّلة من واجهة الخادم.</p></div><Users size={19}/></div>
      <Feedback error={error} loading={loading}/>
      {!loading && !error && <label className="search-box"><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="ابحث عن طالب..."/></label>}
      {!loading && !error && !filtered.length && <TableEmpty>لا يوجد طلاب مرتبطون بحسابك بعد.</TableEmpty>}
      {filtered.map((row) => <div className="availability-item" key={row.id}><span>{row.full_name}</span><button className="btn btn-primary" disabled={openingProfile === row.id} onClick={() => openStudentProfile(row.id)}>{openingProfile === row.id ? 'جارٍ الفتح...' : 'عرض الملف'}</button></div>)}
    </section>
    {openingProfile && !studentProfile && <p role="status">جارٍ تحميل ملف الطالب...</p>}
    {studentProfile && <section className="panel">
      <div className="panel-head"><div><h3>ملف {studentProfile.student?.full_name}</h3><p>ولي الأمر: {studentProfile.student?.parent_name || '—'}</p></div><GraduationCap size={19}/></div>
      <div className="stats-grid">
        <Stat icon={Wallet} label="الرصيد المتبقي" value={studentProfile.balance?.remaining_sessions ?? 0} note="جلسات متاحة"/>
        <Stat icon={BookMarked} label="ورد الطالب" value={studentProfile.wird?.wird_description || 'لا يوجد ورد نشط'} note={studentProfile.wird ? `${studentProfile.wird.start_reference} — ${studentProfile.wird.end_reference}` : 'لم يحدد وردًا بعد'} tone="blue"/>
        <Stat icon={CheckCircle2} label="سورة البقرة اليوم" value={studentProfile.baqarah?.is_completed ? 'مكتملة' : 'غير مكتملة'} note="تسجيل الطالب" tone="peach"/>
      </div>
      <h4>آخر سجلات التقدم</h4>
      {studentProfile.progress?.length ? <div className="table-wrap"><table><thead><tr><th>النوع</th><th>السورة</th><th>الآيات</th><th>التاريخ</th></tr></thead><tbody>{studentProfile.progress.map((item) => <tr key={item.id}><td>{item.progress_type === 'revision' ? 'مراجعة' : 'حفظ جديد'}</td><td>{surahs[item.surah_number - 1] || item.surah_number}</td><td>{item.start_ayah}–{item.end_ayah}</td><td>{displayDate(item.created_at)}</td></tr>)}</tbody></table></div> : <TableEmpty>لا توجد سجلات تقدم بعد.</TableEmpty>}
      <h4>الجلسات السابقة</h4>
      {studentProfile.sessions?.length ? <div className="table-wrap"><table><thead><tr><th>الموعد</th><th>الحالة</th><th>الحضور</th></tr></thead><tbody>{studentProfile.sessions.map((session) => <tr key={session.id}><td>{displayDate(session.scheduled_at)}</td><td>{statusText(session.status)}</td><td>{statusText(session.attendance_status)}</td></tr>)}</tbody></table></div> : <TableEmpty>لا توجد جلسات مسجلة.</TableEmpty>}
      <Link className="btn btn-primary" to="/teacher/progress">تسجيل تقدم جديد <ClipboardList size={16}/></Link>
    </section>}
  </>;
  const columns = {
    users: [['الاسم', 'full_name'], ['البريد الإلكتروني', 'email'], ['الدور', 'role'], ['الحالة', 'is_active']],
    students: [['الاسم', 'full_name'], ['الدور', 'role']],
    teachers: [['الاسم', 'full_name'], ['البريد الإلكتروني', 'email'], ['التخصص', 'specialization'], ['سنوات الخبرة', 'experience_years'], ['الاعتماد', 'is_approved']],
    sessions: [['الطالب', 'student_name'], ['المحفظ', 'teacher_name'], ['الموعد', 'scheduled_at'], ['الحالة', 'status'], ...(['teacher', 'admin'].includes(role) ? [['الحضور', 'attendance_status']] : [])],
    payments: [['الطالب', 'student_name'], ['المبلغ', 'amount'], ['العملة', 'currency'], ['الحالة', 'status']],
    children: [['الاسم', 'full_name'], ['تاريخ الميلاد', 'date_of_birth']],
    progress: [['الطالب', 'student_name'], ['السورة', 'surah_number'], ['من آية', 'start_ayah'], ['إلى آية', 'end_ayah'], ['النوع', 'progress_type'], ['التاريخ', 'created_at']],
  }[slug] || [];
  return <section className="panel table-panel"><div className="panel-head"><div><h3>{slug === 'users' ? 'المستخدمون' : slug === 'sessions' ? 'الجلسات المسجلة' : slug === 'payments' ? 'المدفوعات' : slug === 'children' ? 'الأبناء المرتبطون' : slug === 'progress' ? 'سجلات التقدم' : slug === 'teachers' ? 'المحفظون' : 'السجلات'}</h3><p>النتائج محمّلة من واجهة الخادم.</p></div>
    {slug === 'users' && <button className="btn btn-primary" onClick={() => { setEditingUser(null); setShowCreateUser((value) => !value); }}><Plus size={16}/> إضافة مستخدم</button>}</div>
    <Feedback error={error} loading={loading}/>
    {slug === 'users' && (showCreateUser || editingUser) && <form className="form-grid management-form" onSubmit={saveUser}>
      <label>الاسم الكامل<input name="full_name" required maxLength="200" defaultValue={editingUser?.full_name || ''}/></label>
      <label>البريد الإلكتروني<input name="email" type="email" required maxLength="320" defaultValue={editingUser?.email || ''}/></label>
      {!editingUser && <><label>كلمة المرور<input name="password" type="password" minLength="8" maxLength="200" required/></label><label>نوع الحساب<select name="role" defaultValue="student"><option value="student">طالب</option><option value="child">طالب صغير</option><option value="parent">ولي أمر</option><option value="teacher">محفظ</option><option value="admin">مدير النظام</option></select></label></>}
      <label>رقم الهاتف<input name="phone" defaultValue={editingUser?.phone || ''}/></label>
      {editingUser && <label>حالة الحساب<select name="is_active" defaultValue={String(editingUser.is_active)}><option value="true">نشط</option><option value="false">معطل</option></select></label>}
      <button className="btn btn-primary" disabled={savingProfile}>{savingProfile ? 'جارٍ الحفظ...' : editingUser ? 'حفظ التعديلات' : 'إنشاء الحساب'}</button>
      <button className="btn btn-outline" type="button" onClick={() => { setEditingUser(null); setShowCreateUser(false); }}>إلغاء</button>
    </form>}
    {slug === 'payments' && <form className="form-grid management-form" onSubmit={recordPayment}>
      <label>الطالب<select name="student_id" required defaultValue=""><option value="" disabled>اختر طالبًا</option>{studentOptions.map((student) => <option key={student.id} value={student.id}>{student.full_name}</option>)}</select></label>
      <label>المبلغ<input name="amount" type="number" step="0.01" min="0.01" required/></label>
      <label>العملة<input name="currency" defaultValue="USD" pattern="[A-Za-z]{3}" required/></label>
      <label>طريقة الدفع<input name="payment_method" maxLength="50" required/></label>
      <label>الحالة<select name="status" defaultValue="succeeded"><option value="succeeded">ناجحة</option><option value="pending">معلقة</option><option value="failed">فاشلة</option><option value="refunded">مستردة</option></select></label>
      <label>الجلسات المضافة عند النجاح<input name="sessions_added" type="number" min="1" defaultValue="1" required/></label>
      <label>مرجع العملية (اختياري)<input name="transaction_reference" maxLength="255"/></label>
      <button className="btn btn-primary" disabled={savingProfile || !studentOptions.length}>{savingProfile ? 'جارٍ التسجيل...' : 'تسجيل الدفعة'} <Wallet size={16}/></button>
    </form>}
    {slug === 'progress' && ['admin', 'teacher'].includes(role) && <form className="form-grid management-form progress-entry-form" onSubmit={recordProgress}>
      <div className="progress-form-heading">
        <span className="progress-form-mark"><ClipboardList size={22}/></span>
        <div><h4>تسجيل تقدم الطالب</h4><p>حدّد موضع الحفظ أو المراجعة الذي أنجزه الطالب.</p></div>
      </div>
      <label>الطالب<select name="student_id" required defaultValue=""><option value="" disabled>اختر طالبًا</option>{studentOptions.map((student) => <option key={student.id} value={student.id}>{student.full_name}</option>)}</select></label>
      <label>السورة (رقم)<input name="surah_number" type="number" min="1" max="114" required/></label>
      <label>من آية<input name="start_ayah" type="number" min="1" required/><small>أول آية تمت متابعتها</small></label>
      <label>إلى آية<input name="end_ayah" type="number" min="1" required/><small>آخر آية تمت متابعتها</small></label>
      <label>الجزء (اختياري)<input name="juz_number" type="number" min="1" max="30"/></label>
      <label>نوع السجل<select name="progress_type"><option value="memorization">حفظ جديد</option><option value="revision">مراجعة</option></select></label>
      <label className="progress-form-notes">ملاحظة (اختيارية)<textarea name="notes" maxLength="2000" placeholder="أضف ملاحظة تساعد على متابعة إنجاز الطالب..."/></label>
      <div className="progress-form-actions">
        <span>تأكد من صحة نطاق الآيات قبل حفظ السجل.</span>
        <button className="btn btn-primary" disabled={savingProfile || !studentOptions.length}>{savingProfile ? 'جارٍ الحفظ...' : 'تسجيل التقدم'} <ClipboardList size={16}/></button>
      </div>
    </form>}
    {!loading && !error && <label className="search-box"><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="ابحث في السجلات..."/></label>}
    {!loading && !error && !filtered.length && <TableEmpty>{slug === 'certificates' ? 'لا يوجد سجل API للشهادات حتى الآن.' : 'لا توجد سجلات مطابقة في قاعدة البيانات.'}</TableEmpty>}
    {filtered.length > 0 && <div className="table-wrap"><table><thead><tr>{columns.map(([label]) => <th key={label}>{label}</th>)}{['users', 'teachers'].includes(slug) || (slug === 'sessions' && ['admin', 'teacher'].includes(role)) ? <th>إجراء</th> : null}</tr></thead><tbody>{filtered.map((row) => <tr key={row.id}>{columns.map(([, key]) => <td key={key}>{key === 'is_active' ? (row[key] ? 'نشط' : 'معطل') : key === 'is_approved' ? (row[key] ? 'معتمد' : 'بانتظار الاعتماد') : key === 'surah_number' ? (surahs[row[key] - 1] || row[key]) : key === 'progress_type' ? (row[key] === 'revision' ? 'مراجعة' : 'حفظ جديد') : key === 'status' || key === 'attendance_status' ? statusText(row[key]) : key === 'scheduled_at' || key === 'created_at' ? (row[key] ? displayDate(row[key]) : '—') : row[key] ?? '—'}</td>)}{slug === 'users' && <td><button className="btn btn-outline" onClick={() => { setShowCreateUser(false); setEditingUser(row); }}>تعديل</button> <button className="btn btn-outline" disabled={!!busy || !row.is_active} onClick={() => deactivate(row.id)}>{busy === row.id ? 'جارٍ التحديث...' : row.is_active ? 'تعطيل' : 'معطل'}</button></td>}{slug === 'teachers' && role === 'admin' && <td><button className="btn btn-outline" disabled={busy === row.id} onClick={() => approveTeacher(row)}>{row.is_approved ? 'إلغاء الاعتماد' : 'اعتماد المحفظ'}</button></td>}{slug === 'sessions' && role === 'admin' && <td><button className="btn btn-outline" disabled={busy === row.id || row.status === 'cancelled' || row.status === 'completed'} onClick={() => cancelSession(row)}>{busy === row.id ? 'جارٍ الإلغاء...' : row.status === 'cancelled' ? 'ملغاة' : row.status === 'completed' ? 'مكتملة' : 'إلغاء الجلسة'}</button></td>}{slug === 'sessions' && role === 'teacher' && <td>{row.status === 'cancelled' ? 'ملغاة' : row.status === 'completed' ? 'مكتملة' : <>{!row.attendance_status && row.status === 'scheduled' && <><button className="btn btn-outline" disabled={!!busy} onClick={() => markAttendance(row, 'present')}>{busy === row.id ? 'جارٍ الحفظ...' : 'حاضر'}</button> <button className="btn btn-outline" disabled={!!busy} onClick={() => markAttendance(row, 'absent')}>غائب</button> <button className="btn btn-outline" disabled={!!busy} onClick={() => cancelSession(row)}>إلغاء</button></>}{row.attendance_status && statusText(row.attendance_status)}</>}</td>}</tr>)}</tbody></table></div>}
  </section>;
}
