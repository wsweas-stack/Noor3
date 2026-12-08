import React, { useEffect, useRef, useState } from 'react';
import { Link, NavLink, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import {
  ArrowLeft, BookMarked, BookOpen, BookText, CalendarCheck, CalendarDays, CheckCircle2, ChevronLeft,
  ClipboardList, FileBadge, GraduationCap, Heart, LayoutDashboard, LogOut, Menu,
  Bot, MessageSquareText, QrCode, Send, ShieldCheck, UserRound, Users, Wallet, X,
} from 'lucide-react';
import { Brand } from './components/Brand.jsx';
import BookScene from './components/BookScene.jsx';
import {
  ConnectedAdminDashboard, ConnectedChildDashboard, ConnectedParentDashboard,
  ConnectedStudentDashboard, ConnectedTeacherDashboard, ConnectedDailyTask,
  ConnectedResourcePage, ConnectedScanPage, ConnectedStudentQrPage, ConnectedAdhkarPage,
} from './components/ConnectedDashboards.jsx';
import { ConnectedTeacherProfile, ConnectedTeachers } from './components/ConnectedTeachers.jsx';
import { ConnectedQuranPage } from './components/ConnectedQuran.jsx';
import { ConnectedManagementPage, ConnectedProgramsPage } from './components/ConnectedManagementPages.jsx';
import { ConnectedPublicReviewsPage, ConnectedReviewModerationPage, ConnectedReviewsPage } from './components/ConnectedReviews.jsx';
import { authApi, AUTH_TOKEN_KEY, publicChatApi } from './lib/api.js';
import './adhkar.css';
import './landing-motion.css';

const studentLinks = [
  ['لوحتي','/student',LayoutDashboard],  ['ملفي الشخصي','/student/profile',UserRound],['رمز الطالب','/student/qr',QrCode],['وردي اليومي','/student/wird',BookMarked],['سورة البقرة','/student/baqarah',BookOpen],['المحفظون','/teachers',GraduationCap],['جلساتي','/student/sessions',CalendarDays],['حجز جلسة','/student/bookings',CalendarCheck],['تقدمي','/student/progress',ClipboardList],['شهاداتي','/student/certificates',FileBadge],['تقييم المنصة','/student/reviews',MessageSquareText]
];
const teacherLinks = [['لوحة المحفظ','/teacher',LayoutDashboard],['طلابي','/teacher/students',Users],['مسح QR','/teacher/scan',QrCode],['الجلسات','/teacher/sessions',CalendarDays],['التقدم','/teacher/progress',ClipboardList],['البرامج','/teacher/programs',BookOpen],['تقييم المنصة','/teacher/reviews',MessageSquareText],['ملفي','/teacher/profile',UserRound]];
const parentLinks = [['لوحة ولي الأمر','/parent',LayoutDashboard],['الأبناء','/parent/children',Users],['الجلسات','/parent/sessions',CalendarDays],['التقدم','/parent/progress',ClipboardList],['الشهادات','/parent/certificates',FileBadge],['تقييم المنصة','/parent/reviews',MessageSquareText],['الحساب','/parent/profile',UserRound]];
const adminLinks = [['لوحة الإدارة','/admin',LayoutDashboard],['المستخدمون','/admin/users',Users],['الطلاب','/admin/students',GraduationCap],['المحفظون','/admin/teachers',UserRound],['ربط الطلاب','/admin/assignments',ShieldCheck],['الجلسات','/admin/sessions',CalendarDays],['البرامج','/admin/programs',BookOpen],['الشهادات','/admin/certificates',FileBadge],['المدفوعات','/admin/payments',Wallet],['التقييمات','/admin/reviews',MessageSquareText],['المحتوى','/admin/content',BookText]];
const allRoles = { student: studentLinks, child: [studentLinks[0], studentLinks[1], studentLinks[2], studentLinks[3], studentLinks[4], studentLinks[6], studentLinks[7], studentLinks[8], studentLinks[9], studentLinks[10]], parent: parentLinks, teacher: teacherLinks, admin: adminLinks };
const roleNames = {student:'طالب',child:'طالب صغير',parent:'ولي أمر',teacher:'محفظ',admin:'مدير النظام'};

let validationErrorSequence = 0;

function validationMessage(control) {
  const { validity } = control;
  if (validity.valueMissing) return 'هذا الحقل مطلوب.';
  if (validity.typeMismatch) {
    if (control.type === 'email') return 'يرجى إدخال بريد إلكتروني صحيح.';
    if (control.type === 'url') return 'يرجى إدخال رابط صحيح.';
    return 'يرجى إدخال قيمة صحيحة.';
  }
  if (validity.patternMismatch) return 'تنسيق القيمة غير صحيح.';
  if (validity.tooShort) return `أدخل ${control.minLength} أحرف على الأقل.`;
  if (validity.tooLong) return `الحد الأقصى ${control.maxLength} حرفًا.`;
  if (validity.rangeUnderflow) return `القيمة يجب ألا تقل عن ${control.min}.`;
  if (validity.rangeOverflow) return `القيمة يجب ألا تزيد عن ${control.max}.`;
  if (validity.stepMismatch) return 'يرجى إدخال قيمة مناسبة.';
  return 'يرجى التحقق من قيمة هذا الحقل.';
}

function updateFieldValidation(control) {
  if (!(control instanceof HTMLInputElement)
    && !(control instanceof HTMLSelectElement)
    && !(control instanceof HTMLTextAreaElement)) return;

  const existingId = control.dataset.validationErrorId;
  if (control.validity.valid) {
    if (!existingId) return;
    document.getElementById(existingId)?.remove();
    delete control.dataset.validationErrorId;
    control.removeAttribute('aria-invalid');
    const descriptions = (control.getAttribute('aria-describedby') || '')
      .split(/\s+/)
      .filter((id) => id && id !== existingId);
    if (descriptions.length) control.setAttribute('aria-describedby', descriptions.join(' '));
    else control.removeAttribute('aria-describedby');
    return;
  }

  const errorId = existingId || `field-validation-${++validationErrorSequence}`;
  let error = document.getElementById(errorId);
  if (!error) {
    error = document.createElement('small');
    error.id = errorId;
    error.className = 'inline-validation-error';
    error.setAttribute('role', 'alert');
    control.insertAdjacentElement('afterend', error);
    control.dataset.validationErrorId = errorId;
  }
  error.textContent = validationMessage(control);
  control.setAttribute('aria-invalid', 'true');
  const descriptions = (control.getAttribute('aria-describedby') || '').split(/\s+/).filter(Boolean);
  if (!descriptions.includes(errorId)) {
    control.setAttribute('aria-describedby', [...descriptions, errorId].join(' '));
  }
}

function handleInvalidField(event) {
  event.preventDefault();
  updateFieldValidation(event.target);
}

function App(){
  const [role,setRole] = useState('student');
  const [mobileOpen,setMobileOpen] = useState(false);
  const [notice,setNotice] = useState('');
  const location = useLocation();
  const isPublic = location.pathname === '/student/teachers' || !/^\/(student|child|parent|teacher|admin)(?:\/|$)/.test(location.pathname);
  const notify = (msg) => { setNotice(msg); window.setTimeout(()=>setNotice(''),2600); };
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, [location.pathname]);
  useEffect(() => {
    const root = document.querySelector('.app-shell');
    if (!root) return undefined;
    const selector = '[data-reveal], main > section, .page-intro, .public-page [class*="-grid"] > *, .dashboard-content [class*="-grid"] > *, .dashboard-content .panel';
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches
      || !('IntersectionObserver' in window)) {
      root.querySelectorAll(selector).forEach((target) => target.classList.add('is-visible'));
      return undefined;
    }

    const observer = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        entry.target.classList.add('is-visible');
        observer.unobserve(entry.target);
      });
    }, { threshold: 0.08, rootMargin: '0px 0px -24px 0px' });

    const prepareTargets = () => {
      const targets = [...root.querySelectorAll(selector)]
        .filter((target) => !target.classList.contains('is-visible'));
      targets.forEach((target, index) => {
        if (!target.classList.contains('scroll-reveal')) target.classList.add('scroll-reveal');
        target.style.setProperty('--reveal-delay', `${Math.min(index % 5, 4) * 70}ms`);
        observer.observe(target);
      });
    };

    prepareTargets();
    const mutationObserver = new MutationObserver(prepareTargets);
    mutationObserver.observe(root, { childList: true, subtree: true });
    return () => {
      observer.disconnect();
      mutationObserver.disconnect();
    };
  }, [location.pathname]);
  return <div
    dir="rtl"
    className="app-shell"
    onInvalidCapture={handleInvalidField}
    onInputCapture={(event) => updateFieldValidation(event.target)}
    onChangeCapture={(event) => updateFieldValidation(event.target)}
  >
    {isPublic ? <PublicLayout notify={notify}/> : <DashboardLayout role={role} setRole={setRole} mobileOpen={mobileOpen} setMobileOpen={setMobileOpen} notify={notify}/>}
    {notice && <div className="toast"><CheckCircle2 size={18}/>{notice}</div>}
  </div>;
}

function useAuthUser(){
  const location = useLocation();
  const [user,setUser] = useState(null);
  const [loading,setLoading] = useState(()=>Boolean(window.sessionStorage.getItem(AUTH_TOKEN_KEY)));
  useEffect(()=>{
    let mounted = true;
    if(!window.sessionStorage.getItem(AUTH_TOKEN_KEY)){setUser(null);setLoading(false);return;}
    setLoading(true);
    authApi.me().then(({user:currentUser})=>{if(mounted)setUser(currentUser);}).catch(()=>{if(mounted)setUser(null);}).finally(()=>{if(mounted)setLoading(false);});
    return ()=>{mounted=false;};
  },[location.pathname]);
  return {user,loading};
}

function PublicLayout({notify}){
  const [menu,setMenu] = useState(false);
  const {user,loading} = useAuthUser();
  const showSignup = !user && !loading;
  return <><header className="site-header"><div className="container nav-wrap"><Link to="/" className="brand-link"><Brand/></Link><nav className={menu?'public-nav open':'public-nav'}><NavLink to="/programs">البرامج</NavLink><NavLink to="/teachers">المحفظون</NavLink><NavLink to="/reviews">التقييمات</NavLink><NavLink to="/quran">القرآن الكريم</NavLink><NavLink to="/adhkar">الأذكار</NavLink></nav><div className="nav-actions">{user
    ? <Link to={`/${user.role}`} className="login-link">لوحتي</Link>
    : <><Link to="/login" className="login-link">تسجيل الدخول</Link><Link to="/register" className="btn btn-primary btn-small">ابدأ رحلتك <ArrowLeft size={16}/></Link></>}
    <button className="icon-btn mobile-menu" onClick={()=>setMenu(!menu)} aria-label="القائمة">{menu?<X/>:<Menu/>}</button></div></div></header>
  <Routes><Route path="/" element={<Landing showSignup={showSignup}/>}/><Route path="/programs" element={<ConnectedProgramsPage/>}/><Route path="/teachers" element={<ConnectedTeachers/>}/><Route path="/teachers/:id" element={<ConnectedTeacherProfile/>}/><Route path="/student/teachers" element={<Navigate to="/teachers" replace/>}/><Route path="/reviews" element={<ConnectedPublicReviewsPage/>}/><Route path="/quran" element={<ConnectedQuranPage/>}/><Route path="/adhkar" element={<ConnectedAdhkarPage/>}/><Route path="/login" element={<AuthPage mode="login"/>}/><Route path="/register" element={<AuthPage mode="register"/>}/><Route path="/forgot-password" element={<ForgotPasswordPage/>}/><Route path="/reset-password" element={<ResetPasswordPage/>}/><Route path="*" element={<Landing showSignup={showSignup}/>}/></Routes>
  <PublicFooter showSignup={showSignup}/></>;
}

function Landing({showSignup}){
  const landingRef = useRef(null);
  return <main ref={landingRef} className="landing-page"><section className="hero"><div className="container hero-grid"><div className="hero-copy" data-reveal><h1>﴿نُورٌ عَلَىٰ نُورٍ ۗ<br/><em>يَهْدِي اللَّهُ لِنُورِهِ مَن يَشَاءُ﴾</em></h1><p className="hero-desc">منصة نور تقرّبك من القرآن؛ تعلّمًا وحفظًا ومتابعةً، وتجمع الطالب بمحفظه في رحلة واضحة ومنظّمة.</p><div className="hero-actions"><Link to="/register" className="btn btn-primary btn-large">ابدأ رحلتك مع نور <ArrowLeft size={18}/></Link><Link to="/programs" className="text-link">تعرّف على البرامج <ChevronLeft size={17}/></Link></div><div className="hero-note"><ShieldCheck size={17}/> متابعة منظّمة، وخصوصية تراعي كل مستخدم</div></div><div className="hero-art" data-reveal><div className="art-caption"><span>نُورٌ عَلَى نُورٍ</span><small>رحلتك القرآنية تبدأ بخطوة</small></div><BookScene/><div className="art-stamp">ن</div><div className="art-bottom"><span className="tiny-line"/> قراءة · حفظ · متابعة</div></div></div><div className="hero-foot container"><span data-reveal>منهج واضح لكل مرحلة</span><span data-reveal>تعليم يراعي رحلتك</span><span data-reveal>مساحة هادئة للقراءة</span></div></section>
    <section className="section container"><div className="section-heading" data-reveal><div><span className="section-kicker">ما الذي يقدّمه نور؟</span><h2>كل ما تحتاجه في رحلتك،<br/>في مكان واحد.</h2></div><p>من أول صفحة تقرؤها إلى كل خطوة تحفظها، صُممت نور لتجعل المتابعة أقرب وأسهل.</p></div><div className="feature-grid"><Feature icon={BookOpen} n="01" title="مصحفك بين يديك" desc="قراءة هادئة، وتنقّل بين السور والصفحات، مع الاستماع والبحث والتفسير عند توفره."/><Feature icon={GraduationCap} n="02" title="محفظون في رحلتك" desc="تعرّف على المحفظين، اطّلع على ملفاتهم، واحجز موعدًا يناسب وقتك."/><Feature icon={ClipboardList} n="03" title="تقدّم واضح" desc="تابع موضع الحفظ والمراجعة وسجل الجلسات والإنجازات دون تشتت."/><Feature icon={Heart} n="04" title="وردك وأذكارك" desc="اختر وردك اليومي، وتابع قراءة سورة البقرة اليومية كل واحدة بسجل مستقل."/></div></section>
    <section className="verse-band"><div className="container verse-inner" data-reveal><span className="verse-ornament">۞</span><p>وَقُل رَّبِّ زِدْنِي عِلْمًا</p><small>طه · ١١٤</small></div></section>
    <AssistantChat/>
    <ConnectedPublicReviewsPage compact/>
    <section className="section container"><div className="section-heading" data-reveal><div><span className="section-kicker">خطوات بسيطة</span><h2>ابدأ من حيث أنت.</h2></div><Link to="/register" className="text-link">إنشاء حساب <ArrowLeft size={17}/></Link></div><div className="steps-grid"><Step n="١" title="أنشئ حسابك" desc="اختر نوع الحساب وأكمل بياناتك الأساسية."/><Step n="٢" title="اختر مسارك" desc="تصفّح المحفظين والبرامج المتاحة لك."/><Step n="٣" title="تابع رحلتك" desc="احجز جلساتك وسجّل وردك وتقدّمك."/></div></section>
    <section className="cta-section container"><div data-reveal><span className="section-kicker light-kicker">نور — رفيق رحلتك</span><h2>اجعل للقرآن موعدًا<br/>في يومك.</h2><p>ابدأ بخطوة صغيرة، واترك لكل يوم أثره.</p></div>{showSignup&&<Link to="/register" className="btn btn-white btn-large" data-reveal>إنشاء حساب جديد <ArrowLeft size={18}/></Link>}</section></main>;
}
function AssistantChat(){
  const [messages,setMessages] = useState([{role:'welcome',text:'مرحبًا بك! أنا مساعد نور. كيف أستطيع مساعدتك في رحلتك مع القرآن؟'}]);
  const [draft,setDraft] = useState('');
  const [error,setError] = useState('');
  const [sending,setSending] = useState(false);
  const messagesRef = useRef(null);
  useEffect(()=>{
    const list = messagesRef.current;
    if(list) list.scrollTo({top:list.scrollHeight,behavior:'smooth'});
  },[messages,sending]);
  const send = async (event)=>{
    event.preventDefault();
    const message = draft.trim();
    if(!message||sending)return;
    const history = messages.filter((item)=>item.role!=='welcome').slice(-10)
      .map(({role,text})=>({role:role==='assistant'?'model':'user',text}));
    setMessages((current)=>[...current,{role:'user',text:message}]);
    setDraft('');
    setError('');
    setSending(true);
    try{
      const result = await publicChatApi.sendMessage({message,history});
      setMessages((current)=>[...current,{role:'assistant',text:result.message}]);
    }catch(requestError){
      setError(requestError.message||'تعذر إرسال السؤال. حاول مرة أخرى.');
    }finally{
      setSending(false);
    }
  };
  const suggestions=['كيف أبدأ بحفظ القرآن؟','اقترح لي وردًا يوميًا','كيف أراجع ما حفظت؟'];
  return <section className="assistant-section" aria-labelledby="assistant-title"><div className="container assistant-layout"><div className="assistant-copy" data-reveal><span className="section-kicker">مساعدك في نور</span><h2 id="assistant-title">عندك سؤال؟<br/><em>اسأل نور.</em></h2><p>اسأل مساعد نور مباشرةً، من دون الحاجة إلى إنشاء حساب.</p></div><div className="assistant-card" data-reveal><div className="assistant-header"><span className="assistant-avatar"><Bot size={21}/></span><div className="assistant-presence"><strong>مساعد نور</strong><small><i aria-hidden="true"/>متاح للجميع</small></div></div><div className="assistant-messages" ref={messagesRef} role="log" aria-label="محادثتك مع مساعد نور" aria-live="polite" aria-relevant="additions">{messages.map((item,index)=><div className={`assistant-message ${item.role==='user'?'user-message':'bot-message'}`} key={`${item.role}-${index}`}>{item.role!=='user'&&<span className="assistant-message-avatar"><Bot size={15}/></span>}<p>{item.text}</p></div>)}{sending&&<p role="status">يفكر مساعد نور...</p>}</div><div className="assistant-suggestions" aria-label="أسئلة مقترحة">{suggestions.map((suggestion)=><button type="button" key={suggestion} onClick={()=>setDraft(suggestion)} disabled={sending}>{suggestion}</button>)}</div>{error&&<p className="api-error assistant-error" role="alert">{error}</p>}<form className="assistant-form" onSubmit={send}><label className="sr-only" htmlFor="public-assistant-question">اكتب سؤالك لمساعد نور</label><input id="public-assistant-question" value={draft} onChange={(event)=>setDraft(event.target.value)} maxLength={2000} placeholder="اكتب سؤالك هنا..." autoComplete="off"/><button type="submit" disabled={!draft.trim()||sending} aria-label="إرسال السؤال"><Send size={18}/></button></form><p className="assistant-disclaimer">المحادثة مؤقتة ولا تُحفَظ في حساب. لا تشارك معلومات شخصية، ولا تعتمد على المساعد للفتوى أو الأحكام الشرعية.</p></div></div></section>;
}
function Feature({icon:Icon,n,title,desc}){return <article className="feature-card" data-reveal><div className="feature-top"><span className="feature-icon"><Icon size={23}/></span><small>{n}</small></div><h3>{title}</h3><p>{desc}</p><span className="feature-rule"/></article>}
function Step({n,title,desc}){return <article className="step-card" data-reveal><span>{n}</span><div><h3>{title}</h3><p>{desc}</p></div></article>}
function PublicFooter({showSignup}){return <footer className="site-footer">
  <div className="container footer-grid">
    <div className="footer-brand">
      <Link to="/" className="footer-brand-link" aria-label="نور — الصفحة الرئيسية"><Brand light/></Link>
      <p>منصة تجمع التعلّم والحفظ والمتابعة، لتكون رحلتك مع القرآن أقرب وأسهل.</p>
    </div>
    <nav className="footer-links" aria-label="استكشف نور">
      <h2>استكشف نور</h2>
      <Link to="/programs">البرامج</Link>
      <Link to="/teachers">المحفظون</Link>
      <Link to="/reviews">التقييمات</Link>
      <Link to="/quran">القرآن الكريم</Link>
      <Link to="/adhkar">الأذكار</Link>
    </nav>
    {showSignup&&<div className="footer-cta">
      <span>خطوة صغيرة تصنع فرقًا</span>
      <p>ابدأ رحلتك القرآنية مع نور اليوم.</p>
      <Link to="/register" className="footer-cta-link">أنشئ حسابك <ArrowLeft size={17}/></Link>
    </div>}
  </div>
  <div className="container footer-bottom">
    <span>© {new Date().getFullYear()} نور. جميع الحقوق محفوظة.</span>
    <span>رحلتك القرآنية تبدأ بخطوة.</span>
  </div>
</footer>}
function AuthPage({mode}){const register=mode==='register';const navigate=useNavigate();const [error,setError]=useState('');const [loading,setLoading]=useState(false);useEffect(()=>{let mounted=true;if(!window.sessionStorage.getItem(AUTH_TOKEN_KEY))return;authApi.me().then(({user:currentUser})=>{if(mounted&&currentUser)navigate(`/${currentUser.role}`,{replace:true});}).catch(()=>{});return()=>{mounted=false;};},[navigate]);const submit=async event=>{event.preventDefault();setError('');setLoading(true);const form=new FormData(event.currentTarget);const data=Object.fromEntries(form.entries());try{const result=register?await authApi.register(data):await authApi.login(data);navigate(`/${result.user.role}`);}catch(requestError){setError(!register&&requestError.status===401?'البريد الإلكتروني أو كلمة المرور غير صحيحة.':requestError.message||'تعذر إكمال الطلب. حاول مرة أخرى.');}finally{setLoading(false);}};return <main className="auth-wrap"><div className="auth-card"><Brand/><span className="section-kicker">{register?'بداية جديدة':'مرحبًا بعودتك'}</span><h1>{register?'أنشئ حسابك في نور':'تسجيل الدخول'}</h1><p>{register?'أدخل بياناتك الأساسية للانضمام إلى المنصة.':'أدخل بيانات حسابك للمتابعة.'}</p><form onSubmit={submit}>{register&&<label>الاسم الكامل<input name="full_name" required maxLength="200" placeholder="الاسم كما تحب أن يظهر"/></label>}<label>البريد الإلكتروني<input name="email" type="email" required maxLength="320" autoComplete="email" placeholder="name@example.com"/></label><label>كلمة المرور<input name="password" type="password" required minLength="8" maxLength="200" autoComplete={register?'new-password':'current-password'} placeholder="ثمانية أحرف على الأقل"/></label>{register&&<label>نوع الحساب<select name="role" defaultValue="student"><option value="student">طالب</option><option value="parent">ولي أمر</option><option value="teacher">محفظ</option></select></label>}{error&&<p role="alert" className="form-error">{error}</p>}<button className="btn btn-primary btn-large full" type="submit" disabled={loading}>{loading?'جارٍ التحقق...':register?'إنشاء الحساب':'دخول إلى حسابي'} <ArrowLeft size={17}/></button></form><div className="auth-switch">{register?'لديك حساب بالفعل؟':'ليس لديك حساب؟'} <Link to={register?'/login':'/register'}>{register?'تسجيل الدخول':'إنشاء حساب'}</Link>{!register&&<span className="auth-sep">·</span>}{!register&&<Link to="/forgot-password">نسيت كلمة المرور؟</Link>}</div></div></main>}

function ForgotPasswordPage(){
  const [error,setError]=useState('');
  const [done,setDone]=useState(false);
  const [loading,setLoading]=useState(false);
  const submit=async event=>{event.preventDefault();setError('');setLoading(true);const form=new FormData(event.currentTarget);try{await authApi.forgotPassword(Object.fromEntries(form.entries()).email);setDone(true);}catch(requestError){setError(requestError.message||'تعذر إكمال الطلب. حاول مرة أخرى.');}finally{setLoading(false);}};
  return <main className="auth-wrap"><div className="auth-card"><Brand/><span className="section-kicker">استعادة الحساب</span><h1>نسيت كلمة المرور؟</h1><p>أدخل بريدك الإلكتروني وسنرسل لك رابطًا لإعادة تعيين كلمة المرور.</p>{done?<> <p role="status" className="form-ok">إذا كان البريد مرتبطًا بحساب نشط، فستصلك رسالة استعادة قريبًا.</p><div className="auth-switch"><Link to="/login">العودة إلى تسجيل الدخول</Link></div></> :<form onSubmit={submit}><label>البريد الإلكتروني<input name="email" type="email" required maxLength="320" autoComplete="email" placeholder="name@example.com"/></label>{error&&<p role="alert" className="form-error">{error}</p>}<button className="btn btn-primary btn-large full" type="submit" disabled={loading}>{loading?'جارٍ الإرسال...':'إرسال رابط الاستعادة'}</button></form>}</div></main>;
}

function ResetPasswordPage(){
  const [error,setError]=useState('');
  const [done,setDone]=useState(false);
  const [loading,setLoading]=useState(false);
  const submit=async event=>{event.preventDefault();setError('');const form=event.currentTarget;const {token,password,confirm}=Object.fromEntries(new FormData(form).entries());if(!token){setError('رمز الاستعادة غير موجود في الرابط.');return;}if(password!==confirm){setError('كلمتا المرور غير متطابقتين.');return;}setLoading(true);try{await authApi.resetPassword({token,password});setDone(true);}catch(requestError){setError(requestError.message||'تعذر إكمال الطلب. حاول مرة أخرى.');}finally{setLoading(false);}};
  const token=new URLSearchParams(window.location.search).get('token')||'';
  return <main className="auth-wrap"><div className="auth-card"><Brand/><span className="section-kicker">استعادة الحساب</span><h1>إعادة تعيين كلمة المرور</h1><p>اختر كلمة مرور جديدة لحسابك.</p>{done?<> <p role="status" className="form-ok">تم تحديث كلمة المرور. سجّل الدخول بكلمة المرور الجديدة.</p><div className="auth-switch"><Link to="/login">تسجيل الدخول</Link></div></> : <form onSubmit={submit}>{token?<input type="hidden" name="token" value={token}/>:<label>رمز الاستعادة<input name="token" required placeholder="الرمز من رسالة الاستعادة"/></label>}<label>كلمة المرور الجديدة<input name="password" type="password" required minLength="8" maxLength="200" autoComplete="new-password"/></label><label>تأكيد كلمة المرور<input name="confirm" type="password" required minLength="8" maxLength="200" autoComplete="new-password"/></label>{error&&<p role="alert" className="form-error">{error}</p>}<button className="btn btn-primary btn-large full" type="submit" disabled={loading}>{loading?'جارٍ التحديث...':'تحديث كلمة المرور'}</button></form>}</div></main>;
}

function DashboardLayout({role,setRole,mobileOpen,setMobileOpen,notify}){
 const [user,setUser]=useState(null);
 const [checking,setChecking]=useState(true);
 const navigate=useNavigate();
 const location=useLocation();
 useEffect(()=>{let mounted=true;authApi.me().then(({user:currentUser})=>{if(!mounted)return;setUser(currentUser);setRole(currentUser.role);if(!location.pathname.startsWith(`/${currentUser.role}`))navigate(`/${currentUser.role}`,{replace:true});}).catch(()=>{if(mounted)navigate('/login',{replace:true});}).finally(()=>{if(mounted)setChecking(false);});return()=>{mounted=false;};},[location.pathname,navigate,setRole]);
 const logout=async()=>{try{await authApi.logout();}catch(error){notify(error.message||'تعذر إنهاء الجلسة على الخادم.');}finally{setUser(null);navigate('/login',{replace:true});}};
 const links=allRoles[role]||studentLinks;
 if(checking)return <main className="auth-wrap"><p role="status">جارٍ التحقق من الجلسة...</p></main>;
 if(!user)return <Navigate to="/login" replace/>;
 if(location.pathname.split('/')[1]!==user.role)return <Navigate to={`/${user.role}`} replace/>;
 return <div className="dashboard-shell"><aside className={`sidebar ${mobileOpen?'sidebar-open':''}`}><div className="sidebar-head"><Link to="/" className="brand-link"><Brand/></Link><button className="icon-btn sidebar-close" onClick={()=>setMobileOpen(false)} aria-label="إغلاق القائمة"><X/></button></div><div className="side-caption">القائمة الرئيسية</div><nav className="side-nav">{links.map(([label,path,Icon])=><NavLink to={path} key={path} onClick={()=>setMobileOpen(false)} className={({isActive})=>isActive?'side-link active':'side-link'}><Icon size={19}/><span>{label}</span></NavLink>)}</nav><div className="sidebar-bottom"><button className="side-link logout" onClick={logout}><LogOut size={18}/><span>تسجيل الخروج</span></button></div></aside>
 <div className="dashboard-main"><header className="topbar"><div className="topbar-start"><button className="icon-btn mobile-menu" onClick={()=>setMobileOpen(true)} aria-label="فتح القائمة"><Menu/></button><div className="crumb">نور <ChevronLeft size={14}/> <span>{roleNames[role]}</span></div></div><div className="topbar-end"><div className="user-mini"><span className="user-avatar">{user.full_name?.[0]||'ن'}</span><div><strong>{user.full_name}</strong><small>{roleNames[role]}</small></div></div></div></header><main className="dashboard-content"><Routes>
 <Route path="/student" element={<ConnectedStudentDashboard notify={notify}/>}/><Route path="/child" element={<ConnectedChildDashboard notify={notify}/>}/><Route path="/parent" element={<ConnectedParentDashboard/>}/><Route path="/teacher" element={<ConnectedTeacherDashboard notify={notify}/>}/><Route path="/admin" element={<ConnectedAdminDashboard/>}/>
 <Route path="/student/quran" element={<Navigate to="/quran" replace/>}/><Route path="/student/adhkar" element={<Navigate to="/adhkar" replace/>}/><Route path="/child/quran" element={<Navigate to="/quran" replace/>}/><Route path="/child/adhkar" element={<Navigate to="/adhkar" replace/>}/>
 <Route path="/student/*" element={<GenericRoute role={role} notify={notify}/>}/><Route path="/child/*" element={<GenericRoute role={role} notify={notify}/>}/><Route path="/parent/*" element={<GenericRoute role={role} notify={notify}/>}/><Route path="/teacher/*" element={<GenericRoute role={role} notify={notify}/>}/><Route path="/admin/*" element={<GenericRoute role={role} notify={notify}/>}/><Route path="*" element={<Navigate to={`/${role}`} replace/>}/>
 </Routes></main></div></div>
}

function PageTitle({kicker,title,desc,action}){return <div className="dash-page-title"><div><span className="section-kicker">{kicker}</span><h1>{title}</h1><p>{desc}</p></div>{action}</div>}
const genericTitles={'profile':'ملفي الشخصي','wird':'وردي اليومي','baqarah':'قراءة سورة البقرة','quran':'القرآن الكريم','tafsir':'التفسير','adhkar':'الأذكار','teachers':'المحفظون','sessions':'الجلسات','bookings':'حجز جلسة','progress':'تقدمي','certificates':'الشهادات','children':'الأبناء','students':'الطلاب','scan':'مسح QR','assignments':'ربط الطلاب','users':'المستخدمون','payments':'المدفوعات','content':'إدارة المحتوى','settings':'الإعدادات','audit-logs':'سجلات النظام','programs':'البرامج','reviews':'تقييم المنصة'};
function GenericRoute({role,notify}) {
 const path=window.location.pathname.split('/').filter(Boolean).slice(1);
 const slug=path[0]||'';
 const title=genericTitles[slug]||'تفاصيل الصفحة';
 if(slug==='reviews')return role==='admin'?<ConnectedReviewModerationPage notify={notify}/>:<ConnectedReviewsPage role={role} notify={notify}/>;
 if(['assignments','certificates','programs','content','settings','audit-logs'].includes(slug))return <ConnectedManagementPage slug={slug} role={role} notify={notify}/>;
 if(slug==='wird'||slug==='baqarah')return <><PageTitle kicker={roleNames[role]} title={title} desc={pageDescription(slug)}/><ConnectedDailyTask kind={slug} notify={notify}/></>;
 if(slug==='scan')return <ConnectedScanPage/>;
 if(slug==='qr')return <ConnectedStudentQrPage/>;
 if(slug==='quran')return <ConnectedQuranPage/>;
 if(slug==='teachers')return <ConnectedTeachers/>;
 if(slug==='adhkar')return <ConnectedAdhkarPage embedded/>;
 return <><PageTitle kicker={roleNames[role]} title={title} desc={pageDescription(slug)}/><ConnectedResourcePage slug={slug} role={role} notify={notify}/></>;
}
function pageDescription(slug){return ({wird:'اختر وردك اليومي وسجّل إنجازه، ويمكنك تعديل اختيارك لاحقًا.',baqarah:'مهمة قراءة يومية مستقلة عن الورد الذي تختاره بنفسك.',scan:'امسح رمز الطالب بعد تسجيل الدخول والتحقق من صلاحية الوصول.',sessions:'استعرض الجلسات القادمة والسابقة وحالات الحضور.',bookings:'استعرض المواعيد المتاحة واحجز جلسة مع محفظ.',progress:'تابع موضع الحفظ ومقدار الحفظ الجديد والمراجعة.',students:'قائمة الطلاب المرتبطين بحسابك فقط.',users:'إدارة حسابات المستخدمين وأدوارهم وحالاتهم.',adhkar:'أذكار الصباح والمساء وعداد التكرار.',quran:'قراءة القرآن والتنقل بين السور والصفحات.'})[slug]||'تظهر المعلومات والخيارات المتاحة وفق دور المستخدم وصلاحياته.'}

export default App;
