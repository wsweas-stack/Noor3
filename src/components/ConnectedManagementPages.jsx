import { useEffect, useState } from 'react';
import { ArrowLeft, Award, BookOpen, ClipboardList, Plus, Settings, Users } from 'lucide-react';
import { adminApi, apiRequest, parentApi, readPublicCache, teacherApi } from '../lib/api.js';
import { formatDateTime } from '../lib/date.js';

const roleLabels = {
  student: 'طالب',
  child: 'طالب صغير',
  parent: 'ولي أمر',
  teacher: 'محفظ',
  admin: 'مدير النظام',
};

function PageTitle({ title, description, action }) {
  return <div className="dash-page-title">
    <div><span className="section-kicker">إدارة المنصة</span><h1>{title}</h1><p>{description}</p></div>
    {action}
  </div>;
}

function Feedback({ error, loading }) {
  if (error) return <p className="api-error" role="alert">{error}</p>;
  if (loading) return <p role="status">جارٍ تحميل البيانات...</p>;
  return null;
}

function Empty({ children }) {
  return <div className="empty-state"><strong>{children}</strong></div>;
}

function dateText(value) {
  return formatDateTime(value);
}

export function ConnectedManagementPage({ slug, role, notify }) {
  const [rows, setRows] = useState([]);
  const [students, setStudents] = useState([]);
  const [teachers, setTeachers] = useState([]);
  const [settings, setSettings] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [busy, setBusy] = useState('');
  const [query, setQuery] = useState('');

  const load = async () => {
    setLoading(true);
    try {
      if (slug === 'assignments') {
        const [assignments, users, availableTeachers] = await Promise.all([
          adminApi.assignments(),
          adminApi.users({ limit: 100 }),
          teacherApi.list(),
        ]);
        setRows(assignments.assignments);
        setStudents(users.users.filter((user) => ['student', 'child'].includes(user.role) && user.is_active));
        setTeachers(availableTeachers.teachers);
      } else if (slug === 'certificates') {
        if (role === 'admin') {
          const [certificates, users] = await Promise.all([
            adminApi.certificates(),
            adminApi.users({ limit: 100 }),
          ]);
          setRows(certificates.certificates);
          setStudents(users.users.filter((user) => ['student', 'child'].includes(user.role) && user.is_active));
        } else if (role === 'parent') {
          const { children } = await parentApi.children();
          const records = await Promise.all(children.map(async (child) => {
            const result = await parentApi.childCertificates(child.id);
            return result.certificates.map((certificate) => ({ ...certificate, student_name: child.full_name }));
          }));
          setRows(records.flat());
        } else {
          const { certificates } = await adminApi.studentCertificates();
          setRows(certificates);
        }
      } else if (slug === 'programs') {
        const result = ['admin', 'teacher'].includes(role)
          ? await adminApi.programs()
          : await apiRequest('/api/programs');
        setRows(result.programs);
      } else if (slug === 'content') {
        const { adhkar } = await adminApi.adhkarContent();
        setRows(adhkar);
      } else if (slug === 'settings') {
        const result = await adminApi.settings();
        setSettings(result.settings);
      } else if (slug === 'audit-logs') {
        const { logs } = await adminApi.auditLogs();
        setRows(logs);
      }
      setError('');
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, [slug, role]);

  const submit = async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const values = Object.fromEntries(new FormData(form).entries());
    setSaving(true);
    setError('');
    try {
      if (slug === 'assignments') {
        await adminApi.assignTeacher({ student_id: values.student_id, teacher_id: values.teacher_id });
      } else if (slug === 'certificates') {
        await adminApi.issueCertificate(values);
      } else if (slug === 'programs') {
        await adminApi.createProgram(values);
      } else if (slug === 'content') {
        await adminApi.createAdhkar({
          ...values,
          repetition_count: Number(values.repetition_count),
        });
      } else if (slug === 'settings') {
        await adminApi.updateSettings({
          daily_tasks: {
            wird_enabled: form.elements.wird_enabled.checked,
            baqarah_required: form.elements.baqarah_required.checked,
          },
          maintenance_mode: form.elements.maintenance_mode.checked,
        });
      }
      form.reset();
      await load();
      notify?.('تم حفظ التغييرات.');
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setSaving(false);
    }
  };

  const updateProgram = async (program) => {
    setBusy(program.id);
    try {
      await adminApi.updateProgram(program.id, { is_active: !program.is_active });
      await load();
      notify?.(program.is_active ? 'تم إيقاف البرنامج.' : 'تم تفعيل البرنامج.');
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusy('');
    }
  };

  const removeAssignment = async (id) => {
    setBusy(id);
    try {
      await adminApi.removeAssignment(id);
      await load();
      notify?.('تم إنهاء ربط الطالب بالمحفظ.');
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusy('');
    }
  };

  const filtered = rows.filter((row) => JSON.stringify(row).toLowerCase().includes(query.trim().toLowerCase()));
  const titles = {
    assignments: ['ربط الطلاب بالمحفظين', 'أنشئ روابط تعليمية نشطة أو أنهِ رابطًا قائمًا.'],
    certificates: ['الشهادات', role === 'admin' ? 'إصدار الشهادات ومراجعة السجلات.' : 'الشهادات الصادرة للحسابات المرتبطة بك.'],
    programs: ['البرامج', ['admin', 'teacher'].includes(role) ? 'إدارة البرامج الظاهرة للزوار.' : 'المسارات المتاحة في منصة نور.'],
    content: ['إدارة الأذكار', 'إضافة محتوى الأذكار المنشور وإيقافه عند الحاجة.'],
    settings: ['إعدادات المنصة', 'إدارة مهام المتابعة وحالة الصيانة.'],
    'audit-logs': ['سجلات النظام', 'العمليات الإدارية المسجلة في قاعدة البيانات.'],
  };
  const [title, description] = titles[slug] || ['إدارة المنصة', ''];

  return <>
    <PageTitle title={title} description={description}/>
    <Feedback error={error} loading={loading}/>

    {slug === 'assignments' && <section className="panel">
      <form className="form-grid" onSubmit={submit}>
        <label>الطالب<select name="student_id" required defaultValue=""><option value="" disabled>اختر طالبًا</option>{students.map((student) => <option key={student.id} value={student.id}>{student.full_name} ({roleLabels[student.role]})</option>)}</select></label>
        <label>المحفظ المعتمد<select name="teacher_id" required defaultValue=""><option value="" disabled>اختر محفظًا</option>{teachers.map((teacher) => <option key={teacher.id} value={teacher.id}>{teacher.full_name}</option>)}</select></label>
        <button className="btn btn-primary" disabled={saving || !students.length || !teachers.length}>{saving ? 'جارٍ الحفظ...' : 'إضافة الربط'} <Plus size={16}/></button>
      </form>
      <Table rows={filtered} columns={[['الطالب', 'student_name'], ['المحفظ', 'teacher_name'], ['تاريخ الربط', 'assigned_at']]} empty="لا توجد روابط نشطة." onRemove={removeAssignment} busy={busy} dateColumn="assigned_at"/>
    </section>}

    {slug === 'certificates' && <>
      {role === 'admin' && <section className="panel">
        <h2>إصدار شهادة</h2>
        <form className="form-grid" onSubmit={submit}>
          <label>الطالب<select name="student_id" required defaultValue=""><option value="" disabled>اختر طالبًا</option>{students.map((student) => <option key={student.id} value={student.id}>{student.full_name}</option>)}</select></label>
          <label>عنوان الشهادة<input name="title" required maxLength="200"/></label>
          <label>رقم الشهادة<input name="certificate_number" required maxLength="100"/></label>
          <label>رابط الملف (اختياري)<input name="file_url" type="url" maxLength="2000"/></label>
          <button className="btn btn-primary" disabled={saving}>{saving ? 'جارٍ الإصدار...' : 'إصدار الشهادة'} <Award size={16}/></button>
        </form>
      </section>}
      <Table rows={filtered} columns={[[role === 'admin' || role === 'parent' ? 'الطالب' : 'الشهادة', role === 'admin' || role === 'parent' ? 'student_name' : 'title'], ['عنوان الشهادة', 'title'], ['رقم الشهادة', 'certificate_number'], ['تاريخ الإصدار', 'issued_at']]} empty="لا توجد شهادات صادرة." dateColumn="issued_at" linkColumn="file_url"/>
    </>}

    {slug === 'programs' && <>
      {['admin', 'teacher'].includes(role) && <section className="panel">
        <h2>إضافة برنامج</h2>
        <form className="form-grid" onSubmit={submit}>
          <label>اسم البرنامج<input name="title" required maxLength="200"/></label>
          <label>الوصف<textarea name="description" maxLength="5000"/></label>
          <button className="btn btn-primary" disabled={saving}>{saving ? 'جارٍ الحفظ...' : 'إضافة البرنامج'} <Plus size={16}/></button>
        </form>
      </section>}
      {filtered.length === 0 && !loading && <Empty>لا توجد برامج منشورة بعد.</Empty>}
      <div className="program-grid">{filtered.map((program) => <article className="panel" key={program.id}>
        <BookOpen size={22}/><h2>{program.title}</h2><p>{program.description || 'لا يوجد وصف.'}</p>
        {['admin', 'teacher'].includes(role) && <button className="btn btn-outline" disabled={busy === program.id} onClick={() => updateProgram(program)}>{program.is_active ? 'إيقاف النشر' : 'إعادة النشر'}</button>}
      </article>)}</div>
    </>}

    {slug === 'content' && <section className="panel">
      <h2>إضافة ذكر</h2>
      <form className="form-grid" onSubmit={submit}>
        <label>العنوان<input name="title" required maxLength="200"/></label>
        <label>التصنيف<select name="category" required><option value="morning">الصباح</option><option value="evening">المساء</option><option value="after_prayer">بعد الصلاة</option></select></label>
        <label>عدد التكرار<input name="repetition_count" type="number" min="1" max="1000" defaultValue="1" required/></label>
        <label>نص الذكر<textarea name="content" maxLength="10000" required/></label>
        <button className="btn btn-primary" disabled={saving}>{saving ? 'جارٍ الحفظ...' : 'إضافة الذكر'} <Plus size={16}/></button>
      </form>
      <Table rows={filtered} columns={[[ 'الذكر', 'title'], ['التصنيف', 'category'], ['التكرار', 'repetition_count'], ['الحالة', 'is_active']]} empty="لا يوجد محتوى محلي مُدار."/>
    </section>}

    {slug === 'settings' && settings && <section className="panel">
      <form className="form-grid" onSubmit={submit}>
        <label className="setting-check"><input name="wird_enabled" type="checkbox" defaultChecked={settings.daily_tasks?.wird_enabled}/> تفعيل الورد اليومي</label>
        <label className="setting-check"><input name="baqarah_required" type="checkbox" defaultChecked={settings.daily_tasks?.baqarah_required}/> إلزام متابعة سورة البقرة يوميًا</label>
        <label className="setting-check"><input name="maintenance_mode" type="checkbox" defaultChecked={settings.maintenance_mode}/> وضع الصيانة</label>
        <button className="btn btn-primary" disabled={saving}>{saving ? 'جارٍ الحفظ...' : 'حفظ الإعدادات'} <Settings size={16}/></button>
      </form>
    </section>}

    {slug === 'audit-logs' && <Table rows={filtered} columns={[[ 'العملية', 'action'], ['نوع العنصر', 'entity_type'], ['المستخدم', 'user_name'], ['التاريخ', 'created_at']]} empty="لا توجد عمليات مسجلة." dateColumn="created_at"/>}

    {['assignments', 'certificates', 'content', 'audit-logs'].includes(slug) && !loading && rows.length > 0 && <label className="search-box management-search"><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="ابحث في السجلات..."/></label>}
  </>;
}

export function ConnectedProgramsPage() {
  const cached = readPublicCache('programs');
  const [programs, setPrograms] = useState(cached?.programs || []);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(!cached);
  useEffect(() => {
    let active = true;
    apiRequest('/api/programs', { cacheKey: 'programs', cacheTtlMs: 5 * 60 * 1000 })
      .then(({ programs: result }) => { if (active) setPrograms(result); })
      .catch((requestError) => { if (active) setError(requestError.message); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);
  return <main className="public-page container">
    <div className="page-intro"><span className="section-kicker">مسارات التعلّم</span><h1>برامج نور</h1><p>البرامج المنشورة من إدارة المنصة.</p></div>
    <Feedback error={error} loading={loading}/>
    {!loading && !error && !programs.length && <Empty>لا توجد برامج منشورة حاليًا.</Empty>}
    <div className="program-grid">{programs.map((program) => <article className="panel" key={program.id}>
      <BookOpen size={22}/><h2>{program.title}</h2><p>{program.description || 'لا يوجد وصف.'}</p>
    </article>)}</div>
  </main>;
}

function Table({ rows, columns, empty, onRemove, busy, dateColumn, linkColumn }) {
  if (!rows.length) return <Empty>{empty}</Empty>;
  return <div className="table-wrap"><table><thead><tr>{columns.map(([label, key]) => <th key={key}>{label}</th>)}{onRemove && <th>إجراء</th>}</tr></thead><tbody>
    {rows.map((row) => <tr key={row.id}>{columns.map(([, key]) => <td key={key}>
      {key === dateColumn ? dateText(row[key]) : row[key] ?? '—'}
      {key === linkColumn && row[key] && <> <a href={row[key]} target="_blank" rel="noreferrer">فتح الشهادة <ArrowLeft size={14}/></a></>}
    </td>)}{onRemove && <td><button className="btn btn-outline" disabled={busy === row.id} onClick={() => onRemove(row.id)}>{busy === row.id ? 'جارٍ التحديث...' : 'إنهاء الربط'}</button></td>}</tr>)}
  </tbody></table></div>;
}
