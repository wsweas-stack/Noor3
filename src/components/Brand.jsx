import React from 'react';

export function BrandMark({ size = 42, light = false }) {
  return <svg width={size} height={size} viewBox="0 0 64 64" role="img" aria-label="شعار نور" className="brand-mark">
    <path d="M10 48V27c0-12 9-21 22-21s22 9 22 21v21" fill="none" stroke={light ? '#fff' : '#155E75'} strokeWidth="3.2" strokeLinecap="round"/>
    <path d="M15 46c6-7 12-10 17-10s11 3 17 10v7c-7-5-13-7-17-7s-10 2-17 7z" fill={light ? '#fff' : '#155E75'} opacity=".13"/>
    <path d="M15 46c6-7 12-10 17-10v17c-6-4-11-5-17-7zm34 0c-6-7-12-10-17-10v17c6-4 11-5 17-7z" fill={light ? '#fff' : '#155E75'} opacity=".92"/>
    <path d="M8 54c8-4 16-6 24-6s16 2 24 6" fill="none" stroke="#55C2D6" strokeWidth="2.2" strokeLinecap="round"/>
  </svg>;
}
export function Brand({ light = false, compact = false }) {
  return <div className={`brand ${light ? 'brand-light' : ''}`}><BrandMark size={compact ? 36 : 44} light={light}/><div><strong>نور</strong>{!compact && <small>منصة تعليم القرآن الكريم</small>}</div></div>;
}
