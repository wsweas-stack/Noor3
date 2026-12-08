import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, MessageSquareText, Star } from 'lucide-react';
import { authApi, readPublicCache, reviewsApi } from '../lib/api.js';
import { formatDate } from '../lib/date.js';

const roleLabels = {
  student: 'طالب',
  child: 'طالب صغير',
  parent: 'ولي أمر',
  teacher: 'محفظ',
};

const statusLabels = {
  pending: 'بانتظار موافقة الإدارة',
  approved: 'تمت الموافقة',
  rejected: 'لم تتم الموافقة',
};

function Feedback({ error, loading }) {
  if (error) return <p className="api-error" role="alert">{error}</p>;
  if (loading) return <p role="status">جارٍ تحميل التقييمات...</p>;
  return null;
}

function Stars({ value, interactive = false, onChange }) {
  return <div className={`review-stars${interactive ? ' review-stars-interactive' : ''}`}
    role={interactive ? 'group' : 'img'}
    aria-label={interactive ? 'اختر تقييمًا من نجمة إلى خمس نجوم' : `التقييم ${value} من 5`}>
    {[1, 2, 3, 4, 5].map((star) => interactive
      ? <button type="button" key={star} onClick={() => onChange(star)}
        aria-label={`${star} من 5`} aria-pressed={star === value}>
        <Star size={22} fill={star <= value ? 'currentColor' : 'none'}/>
      </button>
      : <Star key={star} size={17} fill={star <= value ? 'currentColor' : 'none'}/>)}
  </div>;
}

function ReviewCard({ review }) {
  return <article className="review-card">
    <div className="review-card-top">
      <Stars value={review.rating}/>
      <span>{[review.first_name, roleLabels[review.submitted_role] || 'عضو في نور'].filter(Boolean).join(' · ')}</span>
    </div>
    <p>{review.review_text}</p>
    <small>{formatDate(review.created_at)}</small>
  </article>;
}

function PageTitle({ title, description }) {
  return <div className="dash-page-title">
    <div><span className="section-kicker">آراء مجتمع نور</span><h1>{title}</h1><p>{description}</p></div>
  </div>;
}

export function ConnectedPublicReviewsPage({ compact = false } = {}) {
  const cached = readPublicCache('reviews');
  const [reviews, setReviews] = useState(cached?.reviews || []);
  const [summary, setSummary] = useState(cached?.summary || { count: 0, average_rating: 0 });
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(!cached);

  useEffect(() => {
    let active = true;
    reviewsApi.publicList()
      .then(({ reviews: result, summary: stats }) => {
        if (active) {
          setReviews(result);
          setSummary(stats || { count: 0, average_rating: 0 });
        }
      })
      .catch((requestError) => { if (active) setError(requestError.message); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  const content = <>
    <Feedback error={error} loading={loading}/>
    {!loading && !error && summary.count > 0 && <div className="reviews-summary" aria-label="ملخص تقييمات منصة نور">
      <Stars value={Math.round(Number(summary.average_rating))}/>
      <strong>{Number(summary.average_rating).toLocaleString('ar', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} من 5</strong>
      <span>{summary.count.toLocaleString('ar')} تقييم معتمد</span>
    </div>}
    {!loading && !error && !reviews.length && <div className="panel empty-state">
      <MessageSquareText size={24}/><strong>لا توجد تقييمات منشورة حاليًا.</strong>
      <span>ستظهر التقييمات هنا بعد مراجعتها واعتمادها من الإدارة.</span>
    </div>}
    {!!reviews.length && <div className="review-grid">{reviews.map((review) =>
      <ReviewCard key={review.id} review={review}/>)}</div>}
  </>;

  if (compact) return <section className="section container reviews-home" aria-labelledby="home-reviews-title">
    <div className="section-heading">
      <div><span className="section-kicker">آراء مجتمع نور</span><h2 id="home-reviews-title">تجارب من رحلتهم مع نور.</h2></div>
      <Link to="/reviews" className="btn btn-outline">عرض كل التقييمات</Link>
    </div>
    {content}
  </section>;

  return <main className="public-page container">
    <div className="page-intro"><span className="section-kicker">آراء مجتمع نور</span><h1>تجارب من رحلتهم مع نور</h1>
      <p>تقييمات يشاركها الطلاب وأولياء الأمور والمحفظون بعد مراجعتها واعتمادها.</p></div>
    {content}
  </main>;
}

export function ConnectedReviewsPage({ role, notify }) {
  const [user, setUser] = useState(null);
  const [review, setReview] = useState(null);
  const [rating, setRating] = useState(5);
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const load = async () => {
    const [{ user: currentUser }, result] = await Promise.all([authApi.me(), reviewsApi.mine()]);
    setUser(currentUser);
    setReview(result.review);
    setRating(result.review?.rating || 5);
    setText(result.review?.review_text || '');
  };

  useEffect(() => {
    let active = true;
    Promise.all([authApi.me(), reviewsApi.mine()])
      .then(([{ user: currentUser }, result]) => {
        if (!active) return;
        setUser(currentUser);
        setReview(result.review);
        setRating(result.review?.rating || 5);
        setText(result.review?.review_text || '');
      })
      .catch((requestError) => { if (active) setError(requestError.message); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  const submit = async (event) => {
    event.preventDefault();
    setSaving(true);
    setError('');
    try {
      await reviewsApi.submit({ rating, review_text: text.trim() });
      await load();
      notify?.('تم إرسال تقييمك للمراجعة قبل نشره.');
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setSaving(false);
    }
  };

  return <>
    <PageTitle title="شاركنا رأيك" description="تقييمك يساعدنا على تحسين تجربة نور لكل أفراد المجتمع."/>
    <Feedback error={error} loading={loading}/>
    {!loading && user && <div className="reviews-layout">
      <section className="panel review-form-panel">
        <div className="panel-head"><div><h2>تقييم تجربة المنصة</h2>
          <p>حسابك: {roleLabels[user.role] || roleLabels[role] || 'عضو في نور'}. سيظهر اسمك الأول ودورك فقط بعد الموافقة.</p></div>
          <MessageSquareText size={20}/></div>
        {review && <p className={`review-status review-status-${review.status}`} role="status">
          <CheckCircle2 size={17}/>{statusLabels[review.status] || statusLabels.pending}
          {review.status === 'approved' && ' — يظهر تقييمك الآن في صفحة الآراء.'}
        </p>}
        <form className="review-form" onSubmit={submit}>
          <fieldset disabled={saving}>
            <legend>كم تقيّم تجربتك؟</legend>
            <Stars value={rating} interactive onChange={setRating}/>
          </fieldset>
          <label htmlFor="platform-review-text">اكتب رأيك
            <textarea id="platform-review-text" value={text} onChange={(event) => setText(event.target.value)}
              minLength={10} maxLength={1200} required
              placeholder="شاركنا ما أعجبك أو ما يمكن تحسينه..." />
          </label>
          <small className="review-privacy">لن يظهر التقييم للعامة إلا بعد موافقة الإدارة. سيظهر اسمك الأول ودورك فقط.</small>
          <button className="btn btn-primary" type="submit" disabled={saving || text.trim().length < 10}>
            {saving ? 'جارٍ الإرسال...' : review ? 'إعادة إرسال التقييم للمراجعة' : 'إرسال التقييم'}
          </button>
        </form>
      </section>
      <section className="panel review-public-link">
        <Stars value={review?.rating || 5}/>
        <h2>آراء المجتمع</h2>
        <p>تُعرض في الصفحة العامة التقييمات التي وافقت عليها الإدارة فقط.</p>
        <Link className="btn btn-outline" to="/reviews">عرض التقييمات المنشورة</Link>
      </section>
    </div>}
  </>;
}

export function ConnectedReviewModerationPage({ notify }) {
  const [reviews, setReviews] = useState([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState('');

  const load = async () => {
    const { reviews: result } = await reviewsApi.adminList();
    setReviews(result);
  };

  useEffect(() => {
    let active = true;
    reviewsApi.adminList()
      .then(({ reviews: result }) => { if (active) setReviews(result); })
      .catch((requestError) => { if (active) setError(requestError.message); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  const moderate = async (id, status) => {
    setBusy(id);
    setError('');
    try {
      await reviewsApi.moderate(id, status);
      await load();
      notify?.(status === 'approved' ? 'تم اعتماد التقييم ونشره.' : 'تم رفض التقييم.');
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusy('');
    }
  };

  const pendingCount = reviews.filter((item) => item.status === 'pending').length;
  return <>
    <PageTitle title="مراجعة التقييمات" description="لا تظهر التقييمات في الموقع العام إلا بعد اعتمادها."/>
    <Feedback error={error} loading={loading}/>
    {!loading && !error && <p className="review-queue-count" role="status">
      {pendingCount} تقييم بانتظار المراجعة من أصل {reviews.length}.
    </p>}
    {!loading && !error && !reviews.length && <div className="panel empty-state">
      <MessageSquareText size={24}/><strong>لا توجد تقييمات بعد.</strong>
    </div>}
    {!!reviews.length && <div className="review-moderation-list">{reviews.map((item) =>
      <article className="panel review-moderation-card" key={item.id}>
        <div className="review-card-top"><Stars value={item.rating}/>
          <span>{roleLabels[item.submitted_role] || item.submitted_role} · {statusLabels[item.status]}</span></div>
        <p>{item.review_text}</p>
        <div className="review-author">{item.full_name} · {item.email} · {formatDate(item.created_at)}</div>
        {item.status === 'pending' && <div className="review-moderation-actions">
          <button className="btn btn-primary" type="button" disabled={busy === item.id}
            onClick={() => moderate(item.id, 'approved')}>اعتماد ونشر</button>
          <button className="btn btn-outline" type="button" disabled={busy === item.id}
            onClick={() => moderate(item.id, 'rejected')}>رفض</button>
        </div>}
      </article>)}</div>}
  </>;
}
