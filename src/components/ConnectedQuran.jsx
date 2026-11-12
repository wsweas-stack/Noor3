import { useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen, Moon, Sun, Minus, Plus, RotateCcw, Play, Pause, SkipBack, SkipForward,
  Volume2, VolumeX, ChevronLeft, ChevronRight,
} from 'lucide-react';
import { quranApi } from '../lib/api.js';

const DEFAULT_QURAN_FONT_SIZE = 32;
const MIN_QURAN_FONT_SIZE = 22;
const MAX_QURAN_FONT_SIZE = 52;
const QURAN_PAGE_FLIP_MS = 700;

function clamp(value, min, max) {
  return Math.min(Math.max(value, min), max);
}

function splitSurahIntoPages(content, fontSize) {
  if (!content) return [];
  // Verses arrive joined as: "نص الآية ﴿1﴾ نص الآية ﴿2﴾ …". Split before each marker.
  const verses = content.split(/\s*(?=﴿\d+﴾)/).filter(Boolean);
  if (verses.length <= 1) return verses.length ? verses : [content];
  // Keep a mushaf-like density: bigger font => fewer characters per page.
  const charBudget = Math.max(140, Math.round(950 * (DEFAULT_QURAN_FONT_SIZE / fontSize)));
  const pages = [];
  let bucket = [];
  let length = 0;
  for (const verse of verses) {
    bucket.push(verse);
    length += verse.length;
    if (length >= charBudget && bucket.length < 24) {
      pages.push(bucket.join(' '));
      bucket = [];
      length = 0;
    }
  }
  if (bucket.length) pages.push(bucket.join(' '));
  return pages;
}

function formatDuration(seconds) {
  if (!Number.isFinite(seconds) || seconds <= 0) return '00:00';
  const totalSeconds = Math.floor(seconds);
  const minutes = Math.floor(totalSeconds / 60);
  const remainingSeconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, '0')}:${String(remainingSeconds).padStart(2, '0')}`;
}

export function ConnectedQuranPage() {
  const [surahs, setSurahs] = useState([]);
  const [selected, setSelected] = useState(1);
  const [current, setCurrent] = useState(null);
  const [error, setError] = useState('');
  const [loadingList, setLoadingList] = useState(true);
  const [loadingSurah, setLoadingSurah] = useState(false);
  const [night, setNight] = useState(false);
  const [fontSize, setFontSize] = useState(() => {
    try {
      const saved = window.localStorage.getItem('noor_quran_font_size');
      if (saved === null) return DEFAULT_QURAN_FONT_SIZE;
      const parsed = Number(saved);
      return Number.isFinite(parsed) ? clamp(parsed, MIN_QURAN_FONT_SIZE, MAX_QURAN_FONT_SIZE) : DEFAULT_QURAN_FONT_SIZE;
    } catch {
      return DEFAULT_QURAN_FONT_SIZE;
    }
  });
  const [recitations, setRecitations] = useState([]);
  const [selectedReciter, setSelectedReciter] = useState('');
  const [audioUrl, setAudioUrl] = useState('');
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(0.8);
  const [isPlaying, setIsPlaying] = useState(false);
  const [audioError, setAudioError] = useState('');
  const [loadingAudio, setLoadingAudio] = useState(false);
  const [pageIndex, setPageIndex] = useState(0);
  // flip: { direction: 1 | -1, to: number } while a page-turn animation is running.
  const [flip, setFlip] = useState(null);
  const audioRef = useRef(null);

  const pages = useMemo(
    () => (loadingSurah || !current?.content ? [] : splitSurahIntoPages(current.content, fontSize)),
    [current?.content, fontSize, loadingSurah],
  );

  useEffect(() => {
    setPageIndex(0);
    setFlip(null);
  }, [current?.name, current?.content]);

  useEffect(() => {
    // Font-size or content changes can shrink the page count; keep the index valid.
    setPageIndex((value) => clamp(value, 0, Math.max(pages.length - 1, 0)));
  }, [pages.length]);

  useEffect(() => {
    try {
      window.localStorage.setItem('noor_quran_font_size', String(fontSize));
    } catch {
      // localStorage may be unavailable in some contexts; ignore.
    }
  }, [fontSize]);

  useEffect(() => {
    let active = true;
    Promise.all([quranApi.surahs(), quranApi.reciters()])
      .then(([{ surahs: result }, { reciters: availableReciters }]) => {
        if (!active) return;
        setSurahs(result);
        setRecitations(availableReciters);
        setSelectedReciter(String(availableReciters[0]?.id || ''));
        if (result.length) {
          setSelected((previous) => {
            const hasPrevious = result.some((surah) => surah.number === previous);
            return hasPrevious ? previous : result[0].number;
          });
        }
      }).catch((requestError) => {
        if (active) setError(requestError.message);
      }).finally(() => {
        if (active) setLoadingList(false);
      });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!selected) return undefined;
    let active = true;
    setLoadingSurah(true);
    setError('');
    quranApi.surah(selected).then(({ surah }) => {
      if (!active) return;
      setCurrent(surah);
    }).catch((requestError) => {
      if (active) setError(requestError.message || 'تعذر تحميل السورة.');
    }).finally(() => {
      if (active) setLoadingSurah(false);
    });
    return () => { active = false; };
  }, [selected]);

  useEffect(() => {
    if (!selected || !selectedReciter) return undefined;
    let active = true;
    setLoadingAudio(true);
    setAudioError('');
    setCurrentTime(0);
    setDuration(0);
    setIsPlaying(false);
    setAudioUrl('');
    quranApi.recitation(selected, selectedReciter)
      .then(({ audio_url: nextUrl }) => {
        if (active) setAudioUrl(nextUrl);
      })
      .catch((requestError) => {
        if (active) setAudioError(requestError.message || 'تعذر تحميل رابط التلاوة.');
      })
      .finally(() => {
        if (active) setLoadingAudio(false);
      });
    return () => { active = false; };
  }, [selectedReciter, selected]);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.pause();
    audio.currentTime = 0;
    if (audioUrl) {
      audio.src = audioUrl;
      audio.load();
    } else {
      audio.removeAttribute('src');
      audio.load();
    }
  }, [audioUrl]);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return undefined;
    audio.volume = volume;
    const handleTimeUpdate = () => setCurrentTime(audio.currentTime || 0);
    const handleLoadedMetadata = () => setDuration(Number.isFinite(audio.duration) ? audio.duration : 0);
    const handleEnded = () => setIsPlaying(false);
    const handleError = () => {
      if (audio.src) {
        setIsPlaying(false);
        setAudioError('تعذر تحميل التلاوة من مصدر الصوت.');
      }
    };
    audio.addEventListener('timeupdate', handleTimeUpdate);
    audio.addEventListener('loadedmetadata', handleLoadedMetadata);
    audio.addEventListener('ended', handleEnded);
    audio.addEventListener('error', handleError);
    return () => {
      audio.removeEventListener('timeupdate', handleTimeUpdate);
      audio.removeEventListener('loadedmetadata', handleLoadedMetadata);
      audio.removeEventListener('ended', handleEnded);
      audio.removeEventListener('error', handleError);
    };
  }, [volume]);

  const changeFontSize = (delta) => {
    setFontSize((value) => clamp(value + delta, MIN_QURAN_FONT_SIZE, MAX_QURAN_FONT_SIZE));
  };

  const handleSurahChange = (direction) => {
    setSelected((value) => {
      const next = value + direction;
      if (next < 1 || next > 114) return value;
      return next;
    });
  };

  const canFlipPrevious = !flip && !loadingSurah && pageIndex > 0;
  const canFlipNext = !flip && !loadingSurah && pageIndex < pages.length - 1;

  const startFlip = (direction) => {
    if (flip || loadingSurah || !pages.length) return;
    const target = pageIndex + direction;
    if (target < 0 || target >= pages.length) return;
    const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
    if (reduceMotion) {
      setPageIndex(target);
      return;
    }
    setFlip({ direction, to: target });
  };

  const handleFlipEnd = () => {
    // The sheet is only mounted while a flip runs, so the closure holds the live flip.
    if (!flip) return;
    setPageIndex(flip.to);
    setFlip(null);
  };

  useEffect(() => {
    const handleKeyDown = (event) => {
      if (event.target instanceof HTMLElement && ['INPUT', 'SELECT', 'TEXTAREA'].includes(event.target.tagName)) return;
      // RTL reading: the left arrow moves to the next page.
      if (event.key === 'ArrowLeft') startFlip(1);
      if (event.key === 'ArrowRight') startFlip(-1);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  });

  const togglePlayback = async () => {
    const audio = audioRef.current;
    if (!audio || !audioUrl) return;
    if (isPlaying) {
      audio.pause();
      setIsPlaying(false);
      return;
    }
    setAudioError('');
    try {
      await audio.play();
      setIsPlaying(true);
    } catch {
      setIsPlaying(false);
      setAudioError('تعذر تشغيل التلاوة. تحقق من اتصالك وحاول مجددًا.');
    }
  };

  const handleSeek = (event) => {
    const audio = audioRef.current;
    if (!audio || !Number.isFinite(Number(event.target.value))) return;
    audio.currentTime = Number(event.target.value);
    setCurrentTime(audio.currentTime);
  };

  const displayIndex = flip ? (flip.direction > 0 ? flip.to : pageIndex) : pageIndex;
  const sheetFrontIndex = flip ? (flip.direction > 0 ? pageIndex : flip.to) : null;

  return <main className="public-page container">
    <div className="page-intro"><span className="section-kicker">مساحة القراءة</span><h1>القرآن الكريم</h1></div>
    {error && <p className="api-error" role="alert">{error}</p>}
    {audioError && <p className="api-error" role="alert">{audioError}</p>}
    <div className="quran-layout">
      <aside className="surah-sidebar"><div className="surah-list-heading"><strong>اختر السورة</strong>{!loadingList && <span>{surahs.length} سورة</span>}</div>
        {loadingList ? <p role="status">جارٍ تحميل السور...</p> : <nav className="surah-list" aria-label="اختيار السورة">{surahs.map((surah) => <button key={surah.number} type="button" className={`surah-option ${selected === surah.number ? 'active' : ''}`} aria-current={selected === surah.number ? 'page' : undefined} onClick={() => setSelected(surah.number)}><span>{String(surah.number).padStart(3, '0')}</span><strong>{surah.name}</strong></button>)}</nav>}
      </aside>
      <section className={`quran-reader ${night ? 'night' : ''}`} aria-live="polite">
        <div className="reader-toolbar">
          <span className="reader-current-surah">{current ? `سورة ${current.name}` : 'اختر سورة'}</span>
          <div className="reader-actions">
            <div className="font-size-control" aria-label="حجم خط القرآن">
              <button type="button" onClick={() => changeFontSize(-2)} aria-label="تصغير حجم النص"><Minus size={16} /></button>
              <span>{fontSize}px</span>
              <button type="button" onClick={() => changeFontSize(2)} aria-label="تكبير حجم النص"><Plus size={16} /></button>
              <button type="button" className="reset-font" onClick={() => setFontSize(DEFAULT_QURAN_FONT_SIZE)} aria-label="إعادة ضبط حجم النص"><RotateCcw size={15} /></button>
            </div>
            <button className="icon-btn" type="button" onClick={() => setNight((value) => !value)} aria-label={night ? 'تشغيل الوضع الفاتح' : 'تشغيل الوضع الليلي'}>{night ? <Sun size={18}/> : <Moon size={18}/>}</button>
          </div>
        </div>

        <div className="quran-audio-player">
          <div className="audio-controls">
            <button type="button" className="audio-nav" onClick={() => handleSurahChange(-1)} disabled={selected === 1} aria-label="السورة السابقة"><SkipBack size={17} /></button>
            <button type="button" className="audio-main" onClick={togglePlayback} disabled={!audioUrl || loadingAudio} aria-label={isPlaying ? 'إيقاف التشغيل' : 'تشغيل التلاوة'}>{isPlaying ? <Pause size={18} /> : <Play size={18} />}</button>
            <button type="button" className="audio-nav" onClick={() => handleSurahChange(1)} disabled={selected === 114} aria-label="السورة التالية"><SkipForward size={17} /></button>
          </div>

          <div className="audio-meta">
            <label className="audio-select-wrap">
              <span>القارئ</span>
              <select value={selectedReciter} onChange={(event) => setSelectedReciter(event.target.value)} disabled={!recitations.length}>
                {recitations.length ? recitations.map((reciter) => <option key={reciter.id} value={String(reciter.id)}>{reciter.name}</option>) : <option value="">لا يوجد قارئ متاح</option>}
              </select>
            </label>
            <div className="volume-control">
              {volume === 0 ? <VolumeX size={15} /> : <Volume2 size={15} />}
              <input type="range" min="0" max="1" step="0.01" value={volume} onChange={(event) => setVolume(Number(event.target.value))} aria-label="مستوى الصوت" />
            </div>
          </div>

          <div className="audio-progress-row">
            <span>{formatDuration(currentTime)}</span>
            <input type="range" min="0" max={duration || 0} step="0.1" value={currentTime} onChange={handleSeek} disabled={!audioUrl} aria-label="مقدم التشغيل" />
            <span>{formatDuration(duration)}</span>
          </div>
          {loadingAudio && <p className="audio-loading" role="status">جارٍ تحميل التلاوة...</p>}
        </div>

        <div
          className={`quran-book ${flip ? (flip.direction > 0 ? 'flipping-next' : 'flipping-prev') : ''}`}
          style={{ '--quran-font-size': `${fontSize}px` }}
        >
          {loadingSurah ? (
            <div className="quran-page-inner"><p role="status">جارٍ تحميل السورة...</p></div>
          ) : (
            <>
              <div className="quran-page-inner under-page">
                {pages.length ? (
                  <>
                    {displayIndex === 0 && <BookOpen size={28} />}
                    <p className="quran-text">{pages[displayIndex]}</p>
                    <small>سورة {current?.name} · صفحة {displayIndex + 1} من {pages.length}</small>
                  </>
                ) : (
                  <p className="quran-text">لم يتوفر نص السورة من مصدر القرآن.</p>
                )}
              </div>
              {flip && (
                <div
                  className={`flip-sheet ${flip.direction > 0 ? 'to-next' : 'to-prev'}`}
                  onAnimationEnd={handleFlipEnd}
                  aria-hidden="true"
                >
                  <div className="flip-face flip-front">
                    {sheetFrontIndex === 0 && <BookOpen size={28} />}
                    <p className="quran-text">{pages[sheetFrontIndex]}</p>
                    <small>سورة {current?.name} · صفحة {sheetFrontIndex + 1} من {pages.length}</small>
                  </div>
                  <div className="flip-face flip-back">
                    <p className="quran-text">{pages[flip.to]}</p>
                    <small>سورة {current?.name} · صفحة {flip.to + 1} من {pages.length}</small>
                  </div>
                </div>
              )}
              <button type="button" className="book-flip-btn book-flip-prev" onClick={() => startFlip(-1)} disabled={!canFlipPrevious} aria-label="الصفحة السابقة"><ChevronRight size={20} /></button>
              <button type="button" className="book-flip-btn book-flip-next" onClick={() => startFlip(1)} disabled={!canFlipNext} aria-label="الصفحة التالية"><ChevronLeft size={20} /></button>
            </>
          )}
        </div>
        <div className="book-nav-row">
          <button type="button" className="btn btn-outline btn-small" onClick={() => startFlip(-1)} disabled={!canFlipPrevious}>الصفحة السابقة</button>
          <span className="book-page-indicator">{pages.length ? `صفحة ${pageIndex + 1} من ${pages.length}` : '—'}</span>
          <button type="button" className="btn btn-outline btn-small" onClick={() => startFlip(1)} disabled={!canFlipNext}>الصفحة التالية</button>
        </div>
        <audio ref={audioRef} preload="metadata" />
      </section>
    </div>
  </main>;
}
