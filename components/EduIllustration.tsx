/**
 * Decorative login illustration. Pure SVG, no JS. Colors come from CSS
 * variables (--il-*) so one composition serves both themes. Motion is
 * CSS transform/opacity keyframes defined in globals.css and is disabled
 * under prefers-reduced-motion.
 */
export default function EduIllustration({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 520 520"
      className={className}
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      focusable="false"
    >
      {/* backdrop */}
      <circle className="il-glow" cx="260" cy="270" r="250" />
      <circle className="il-glow" cx="260" cy="270" r="228" />
      <circle className="il-disc" cx="260" cy="270" r="205" />
      <ellipse className="il-ring" cx="260" cy="270" rx="236" ry="92" transform="rotate(-18 260 270)" />
      <ellipse className="il-ring il-ring-dash" cx="260" cy="270" rx="222" ry="104" transform="rotate(26 260 270)" />

      {/* connecting lines + particles */}
      <path className="il-ring" d="M80 206 L128 172 L176 190" />
      <path className="il-ring" d="M446 196 L418 238 L452 280" />
      <path className="il-ring" d="M112 338 L152 372" />
      <circle className="il-accent" cx="80" cy="206" r="5" />
      <circle className="il-accent edu-twinkle edu-t1" cx="128" cy="172" r="3.5" />
      <circle className="il-accent edu-twinkle edu-t2" cx="446" cy="196" r="4.5" />
      <circle className="il-accent" cx="452" cy="280" r="3.5" />
      <circle className="il-ring" cx="430" cy="352" r="6" />
      <circle className="il-accent edu-twinkle edu-t3" cx="112" cy="338" r="4" />
      <circle className="il-ring" cx="372" cy="70" r="5" />
      <path className="il-accent-stroke edu-twinkle edu-t2" d="M96 118h12M102 112v12" />
      <path className="il-accent-stroke edu-twinkle edu-t1" d="M436 118h10M441 113v10" />

      {/* open book */}
      <g className="edu-anim edu-a6">
        <path
          className="il-cover"
          d="M58 392 C130 366 205 370 260 404 C315 370 390 366 462 392 L456 438 C385 416 315 420 260 456 C205 420 135 416 64 438 Z"
        />
        <path
          className="il-page-2"
          d="M82 424 C140 404 205 408 256 434 L256 442 C205 416 140 412 84 432 Z M438 424 C380 404 315 408 264 434 L264 442 C315 416 380 412 436 432 Z"
        />
        <path className="il-page" d="M78 382 C140 360 205 364 256 394 L256 434 C205 408 140 404 82 424 Z" />
        <path className="il-page" d="M442 382 C380 360 315 364 264 394 L264 434 C315 408 380 404 438 424 Z" />
        <path className="il-line" d="M100 394 C140 382 190 384 236 406 M100 407 C140 395 190 397 236 419" />
        <path className="il-line" d="M420 394 C380 382 330 384 284 406 M420 407 C380 395 330 397 284 419" />
        <path className="il-cover" d="M258 392 h4 v50 h-4 Z" />
      </g>

      {/* folder */}
      <g className="edu-anim edu-a1">
        <path className="il-folder-back" d="M96 250 V234 a10 10 0 0 1 10-10 h44 l16 16 h84 a10 10 0 0 1 10 10 v82 H96 Z" />
        <rect className="il-doc" x="118" y="236" width="118" height="44" rx="4" />
        <path className="il-line" d="M132 252h60M132 264h86" />
        <rect className="il-folder" x="96" y="256" width="170" height="88" rx="12" />
        <path className="il-hi" d="M108 256 h146 a12 12 0 0 1 12 12 v0 H96 v0 a12 12 0 0 1 12-12 Z" />
      </g>

      {/* graduation cap */}
      <g className="edu-anim edu-a2">
        <path className="il-cap" d="M282 150 L282 184 C282 204 378 204 378 184 L378 150 L330 172 Z" />
        <path className="il-cap-top" d="M330 98 L424 134 L330 172 L236 134 Z" />
        <path className="il-hi" d="M330 98 L424 134 L330 134 Z" />
        <circle className="il-cap" cx="330" cy="135" r="4.5" />
        <path className="il-accent-stroke" d="M330 135 L412 141 L412 186" />
        <path className="il-accent-stroke" style={{ strokeWidth: 5 }} d="M412 186 v18" />
      </g>

      {/* floating documents */}
      <g className="edu-anim edu-a3">
        <g transform="translate(190 150) rotate(-14)">
          <rect className="il-doc" x="-34" y="-44" width="68" height="88" rx="6" />
          <rect className="il-accent" x="-22" y="-32" width="26" height="6" rx="3" />
          <path className="il-line" d="M-22 -14h44M-22 0h44M-22 14h30M-22 28h38" />
        </g>
      </g>
      <g className="edu-anim edu-a4">
        <g transform="translate(306 268) rotate(8)">
          <rect className="il-doc" x="-42" y="-54" width="84" height="108" rx="7" />
          <rect className="il-accent" x="-28" y="-40" width="32" height="7" rx="3.5" />
          <path className="il-line" d="M-28 -18h56M-28 -2h56M-28 14h40M-28 30h50" />
        </g>
      </g>
      <g className="edu-anim edu-a5">
        <g transform="translate(410 292) rotate(18)">
          <rect className="il-doc" x="-30" y="-40" width="60" height="80" rx="6" />
          <rect className="il-accent" x="-19" y="-29" width="22" height="5" rx="2.5" />
          <path className="il-line" d="M-19 -12h38M-19 0h38M-19 12h26" />
        </g>
      </g>
    </svg>
  );
}
