import React from 'react';

export default function BookScene() {
  return (
    <div className="book-scene" role="img" aria-label="كتاب مفتوح">
      <div className="book-fallback">
        <div className="fallback-book">
          <span />
          <span />
          <div className="book-turn-sheet" aria-hidden="true">
            <div className="book-turn-face book-turn-front" />
            <div className="book-turn-face book-turn-back" />
          </div>
        </div>
        <i className="scene-orbit orbit-a" style={{ inset: 'auto', display: 'initial', width: 300, height: 300, transform: 'rotate(-24deg) scaleY(.42)' }} />
        <i className="scene-orbit orbit-b" style={{ inset: 'auto', display: 'initial', width: 370, height: 370, transform: 'rotate(25deg) scaleY(.35)', borderColor: 'rgba(255,173,145,.65)' }} />
      </div>
    </div>
  );
}
