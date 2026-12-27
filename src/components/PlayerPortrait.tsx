import { useId } from 'react';
import { COLORS, type Role, type TeamColorKey } from '../../shared/types';

const SKINS = ['#b9794f', '#8b5a3c', '#d39a6a', '#6f452c', '#c68a5e', '#9b6844', '#e0ad7e', '#7a4d33'];
const SKIN_LIGHT = ['#d9a077', '#a97552', '#efbf92', '#8e6042', '#e3ad84', '#b98560', '#f5caa0', '#96674a'];
const HAIRS = ['#14110f', '#1f1712', '#3b2415', '#0f0f10', '#2a1d16', '#4a2f1b', '#17120f', '#241812'];
const KITS: [string, string][] = [
  ['#1b4fb8', '#ffd166'],
  ['#0f7a43', '#d8ffe4'],
  ['#9f1d24', '#ffd166'],
  ['#5b21b6', '#f5d0fe'],
  ['#0e7490', '#a5f3fc'],
  ['#9a3412', '#fed7aa'],
  ['#1e293b', '#5cf23c'],
  ['#9d174d', '#fbcfe8'],
];

/**
 * A stylised illustrated player portrait. The arena uses real cricketer names
 * with original SVG illustrations rather than real photographs.
 */
export function PlayerPortrait({
  player,
  teamColor,
  className = '',
}: {
  player: { portrait?: number; primaryRole: Role; name: string };
  /** When the player belongs to a franchise, the jersey uses that franchise's colour. */
  teamColor?: TeamColorKey;
  className?: string;
}) {
  const raw = useId().replace(/:/g, '');
  const id = (n: string) => `${raw}-${n}`;
  const url = (n: string) => `url(#${id(n)})`;
  const v = Math.abs(player.portrait ?? 0) % 8;
  const skin = SKINS[v];
  const skinLight = SKIN_LIGHT[v];
  const hair = HAIRS[(v + 3) % 8];
  const team = teamColor ? COLORS[teamColor] : null;
  const [kit, trim] = team ? [team.from, team.text] : KITS[v];
  const kitDeep = team ? team.to : '#050d16';
  const role = player.primaryRole;
  const isKeeper = role === 'WK';
  const isBatter = role === 'BAT' || role === 'WK';
  const isBowler = role === 'BOWL' || role === 'AR';
  const helmet = role === 'BAT' || role === 'WK';
  const sunhat = !helmet && v % 4 === 1;
  const beard = v === 2 || v === 5 || v === 7;
  const curly = v % 3 === 0;
  const initials = player.name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((x) => x[0]?.toUpperCase() ?? '')
    .join('');

  return (
    <svg viewBox="0 0 300 340" preserveAspectRatio="xMidYMid slice" className={className} role="img" aria-label={`Illustrated portrait of ${player.name}`}>
      <defs>
        <radialGradient id={id('bg')} cx="50%" cy="32%" r="80%">
          <stop offset="0" stopColor={kit} stopOpacity="0.62" />
          <stop offset="0.55" stopColor={team ? kitDeep : '#0b2038'} />
          <stop offset="1" stopColor="#040b14" />
        </radialGradient>
        <linearGradient id={id('jersey')} x1="0" y1="0" x2="0.8" y2="1">
          <stop offset="0" stopColor={kit} />
          <stop offset="0.65" stopColor={kit} />
          <stop offset="1" stopColor={kitDeep} />
        </linearGradient>
        <linearGradient id={id('skin')} x1="0.2" y1="0" x2="0.8" y2="1">
          <stop offset="0" stopColor={skinLight} />
          <stop offset="0.6" stopColor={skin} />
          <stop offset="1" stopColor={skin} stopOpacity="0.82" />
        </linearGradient>
        <linearGradient id={id('wood')} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#e9c58b" />
          <stop offset="0.45" stopColor="#c89354" />
          <stop offset="1" stopColor="#8b5a2b" />
        </linearGradient>
        <radialGradient id={id('ball')} cx="35%" cy="30%" r="75%">
          <stop offset="0" stopColor="#f87171" />
          <stop offset="0.6" stopColor="#b91c1c" />
          <stop offset="1" stopColor="#5b0a0a" />
        </radialGradient>
        <linearGradient id={id('fade')} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0.62" stopColor="#020617" stopOpacity="0" />
          <stop offset="1" stopColor="#020617" stopOpacity="0.78" />
        </linearGradient>
        <filter id={id('shadow')} x="-30%" y="-30%" width="160%" height="160%">
          <feGaussianBlur stdDeviation="8" />
        </filter>
      </defs>

      {/* Backdrop */}
      <rect width="300" height="340" fill={url('bg')} />
      <circle cx="150" cy="144" r="112" fill={trim} opacity="0.07" />
      <circle cx="150" cy="144" r="88" fill="#ffffff" opacity="0.035" />
      <g opacity="0.08" fill={trim}>
        {Array.from({ length: 9 }, (_, i) => (
          <path key={i} d={`M ${-40 + i * 46} 0 L ${-12 + i * 46} 0 L ${44 + i * 46} 340 L ${16 + i * 46} 340 Z`} />
        ))}
      </g>
      {Array.from({ length: 28 }, (_, i) => (
        <circle key={`d-${i}`} cx={18 + (i % 7) * 11} cy={310 - Math.floor(i / 7) * 11} r="1.7" fill={trim} opacity="0.25" />
      ))}
      <circle cx="76" cy="60" r="34" fill={trim} opacity="0.12" filter={url('shadow')} />

      {/* Bat behind the body */}
      {isBatter && (
        <g transform="rotate(-19 74 250)">
          <rect x="55" y="70" width="12" height="92" rx="6" fill="#d7c4a1" />
          <rect x="54" y="72" width="14" height="66" fill="none" stroke="rgba(0,0,0,.22)" strokeWidth="4" strokeDasharray="2 5" />
          <path d="M 46 152 Q 46 140 61 138 Q 76 140 76 152 L 76 312 Q 61 330 46 312 Z" fill={url('wood')} stroke="rgba(0,0,0,.25)" strokeWidth="2" />
          <path d="M 52 162 L 52 302" stroke="#fff" strokeOpacity="0.28" strokeWidth="2.5" strokeLinecap="round" />
          <rect x="49" y="148" width="24" height="12" rx="5" fill={trim} opacity="0.92" />
        </g>
      )}

      {/* Shoulders and jersey */}
      <ellipse cx="150" cy="330" rx="128" ry="20" fill="#000" opacity="0.35" />
      <path d="M 34 340 C 36 278 66 236 113 222 L 187 222 C 234 236 264 278 266 340 Z" fill={url('jersey')} />
      <path d="M 34 340 C 36 278 66 236 113 222 L 128 222 C 104 252 96 293 96 340 Z" fill="#000" opacity="0.2" />
      <path d="M 266 340 C 264 278 234 236 187 222 L 174 222 C 196 252 204 293 204 340 Z" fill="#fff" opacity="0.06" />
      {/* Shoulder stripes */}
      <path d="M 56 292 C 64 260 83 239 108 227" stroke={trim} strokeWidth="7" fill="none" strokeLinecap="round" opacity="0.9" />
      <path d="M 244 292 C 236 260 217 239 192 227" stroke={trim} strokeWidth="7" fill="none" strokeLinecap="round" opacity="0.9" />
      <path d="M 70 340 C 73 292 85 256 103 238" stroke="#fff" strokeWidth="2" fill="none" opacity="0.18" />
      <path d="M 230 340 C 227 292 215 256 197 238" stroke="#fff" strokeWidth="2" fill="none" opacity="0.18" />
      {/* Collar */}
      <path d="M 122 222 L 150 254 L 178 222 L 190 228 L 150 274 L 110 228 Z" fill="#07111d" />
      <path d="M 122 222 L 150 254 L 178 222" stroke={trim} strokeWidth="3" fill="none" opacity="0.85" />
      <line x1="150" y1="268" x2="150" y2="330" stroke={trim} strokeWidth="2" opacity="0.35" />
      {/* Chest monogram */}
      <text x="150" y="304" textAnchor="middle" fontFamily="'Bebas Neue', Impact, sans-serif" fontSize="27" letterSpacing="2" fill={trim} opacity="0.9">
        {initials || 'CA'}
      </text>
      <path d="M 84 262 l 3 -8 l 3 8 l 8 3 l -8 3 l -3 8 l -3 -8 l -8 -3 z" fill={trim} opacity="0.75" transform="scale(.62) translate(52 160)" />

      {/* Neck */}
      <path d="M 130 190 L 130 236 Q 150 252 170 236 L 170 190 Z" fill={skin} />
      <path d="M 130 206 Q 150 228 170 206 L 170 190 L 130 190 Z" fill="#000" opacity="0.2" />

      {/* Ears */}
      <ellipse cx="101" cy="152" rx="10" ry="15" fill={skin} />
      <ellipse cx="199" cy="152" rx="10" ry="15" fill={skin} />
      <ellipse cx="102" cy="152" rx="4.5" ry="8" fill="#000" opacity="0.18" />
      <ellipse cx="198" cy="152" rx="4.5" ry="8" fill="#000" opacity="0.18" />

      {/* Head */}
      <path d="M 105 140 C 104 98 124 76 150 76 C 176 76 196 98 195 140 C 195 178 177 206 150 209 C 123 206 105 178 105 140 Z" fill={url('skin')} />
      {/* Cheek and jaw shading */}
      <path d="M 150 208 C 172 204 188 184 193 158 C 186 182 170 196 150 198 Z" fill="#000" opacity="0.14" />
      <path d="M 118 166 Q 112 186 124 198" stroke="#000" strokeOpacity="0.1" strokeWidth="5" fill="none" strokeLinecap="round" />

      {/* Hair or headgear */}
      {helmet ? (
        <>
          <path d="M 99 143 C 98 94 120 68 150 68 C 180 68 202 94 201 143 L 193 152 C 190 120 173 99 150 99 C 127 99 110 120 107 152 Z" fill={kit} />
          <path d="M 106 112 C 122 90 146 84 170 90" stroke={trim} strokeWidth="5" fill="none" opacity="0.9" />
          <path d="M 100 140 C 99 96 121 68 150 68 C 180 68 202 94 201 140" stroke="#fff" strokeOpacity="0.28" strokeWidth="2" fill="none" />
          <path d="M 164 108 C 190 112 212 128 220 148 C 198 140 178 135 160 136 Z" fill={trim} />
          <path d="M 164 108 C 190 112 212 128 220 148" stroke="#fff" strokeOpacity="0.4" strokeWidth="1.5" fill="none" />
          {/* Face grille */}
          <g stroke={trim} strokeWidth="3.2" strokeLinecap="round" opacity="0.9" fill="none">
            <path d="M 106 140 C 121 133 179 133 194 140" />
            <path d="M 107 158 C 124 152 176 152 193 158" />
            <path d="M 111 176 C 127 172 173 172 189 176" />
            <path d="M 118 194 C 132 192 168 192 182 194" />
            <path d="M 122 134 C 127 160 136 183 150 204" />
            <path d="M 178 134 C 173 160 164 183 150 204" />
          </g>
        </>
      ) : sunhat ? (
        <>
          <ellipse cx="150" cy="106" rx="82" ry="19" fill={trim} />
          <ellipse cx="150" cy="103" rx="82" ry="17" fill={trim} opacity="0.7" />
          <path d="M 112 104 C 112 74 128 64 150 64 C 172 64 188 74 188 104 Z" fill={kit} />
          <path d="M 112 96 Q 150 104 188 96" stroke={trim} strokeWidth="6" fill="none" />
        </>
      ) : (
        <>
          <path d="M 104 128 C 100 86 122 64 150 64 C 180 64 201 86 197 128 C 188 107 172 99 150 99 C 127 99 112 108 104 128 Z" fill={kit} />
          <path d="M 104 122 C 118 106 132 101 150 101 C 170 101 186 107 199 122 C 181 113 167 110 150 110 C 132 110 117 114 104 122 Z" fill={trim} opacity="0.92" />
          <path d="M 101 121 C 128 108 178 108 207 122 C 221 128 231 133 236 140 C 205 133 174 132 150 132 C 124 132 95 133 68 140 C 76 132 86 127 101 121 Z" fill={trim} />
          <path d="M 101 121 C 128 108 178 108 207 122" stroke="#fff" strokeOpacity="0.35" strokeWidth="1.5" fill="none" />
          <circle cx="150" cy="108" r="4" fill={kit} stroke={trim} strokeWidth="2" />
        </>
      )}

      {/* Hair peeking out below the cap / around the helmet */}
      {!helmet && !sunhat && (
        <path d="M 103 136 C 101 156 106 169 110 173 C 107 157 108 143 112 128 Z" fill={hair} />
      )}
      {curly && !helmet && (
        <g fill={hair}>
          <circle cx="108" cy="131" r="11" />
          <circle cx="191" cy="131" r="11" />
        </g>
      )}

      {/* Face */}
      <g>
        {/* Eyebrows */}
        <path d="M 121 136 Q 130 130 141 134" stroke={beard ? '#1b1310' : hair} strokeWidth="4" fill="none" strokeLinecap="round" />
        <path d="M 159 134 Q 170 130 179 136" stroke={beard ? '#1b1310' : hair} strokeWidth="4" fill="none" strokeLinecap="round" />
        {/* Eyes */}
        <ellipse cx="131" cy="148" rx="9" ry="5.4" fill="#f8fafc" />
        <ellipse cx="169" cy="148" rx="9" ry="5.4" fill="#f8fafc" />
        <circle cx="132.5" cy="148.4" r="3.5" fill="#2a1a10" />
        <circle cx="167.5" cy="148.4" r="3.5" fill="#2a1a10" />
        <circle cx="133.7" cy="147.2" r="1.1" fill="#fff" />
        <circle cx="168.7" cy="147.2" r="1.1" fill="#fff" />
        <path d="M 122 146 Q 131 141 140 146" stroke="#000" strokeOpacity="0.25" strokeWidth="1.8" fill="none" />
        <path d="M 160 146 Q 169 141 178 146" stroke="#000" strokeOpacity="0.25" strokeWidth="1.8" fill="none" />
        {/* Nose */}
        <path d="M 150 148 C 148 158 145 165 143 168 C 147 172 153 172 157 168" stroke="#000" strokeOpacity="0.28" strokeWidth="2.2" fill="none" strokeLinecap="round" />
        <path d="M 145 160 Q 150 156 155 160" stroke="#fff" strokeOpacity="0.2" strokeWidth="2" fill="none" />
        {/* Mouth */}
        {v % 4 === 3 ? (
          <path d="M 137 181 Q 150 190 163 181 Q 150 184 137 181 Z" fill="#f8fafc" stroke="#5b2b24" strokeWidth="1.6" />
        ) : (
          <path d="M 137 182 Q 150 187 163 181" stroke="#5b2b24" strokeWidth="3" fill="none" strokeLinecap="round" />
        )}
        <path d="M 143 189 Q 150 193 157 189" stroke="#000" strokeOpacity="0.14" strokeWidth="3" fill="none" strokeLinecap="round" />
        {/* Stubble / beard */}
        {beard && (
          <path d="M 111 165 C 114 196 132 210 150 210 C 168 210 186 196 189 165 C 182 184 168 194 150 194 C 132 194 118 184 111 165 Z" fill={hair} opacity="0.5" />
        )}
      </g>

      {/* Keeper gloves or cricket ball */}
      {isKeeper ? (
        <g>
          <rect x="218" y="268" width="38" height="48" rx="15" fill={trim} transform="rotate(8 237 292)" />
          <rect x="226" y="276" width="23" height="30" rx="10" fill="#0b1522" opacity="0.35" transform="rotate(8 237 292)" />
          <path d="M 224 282 L 251 286 M 223 294 L 252 298 M 222 306 L 249 310" stroke={kit} strokeWidth="2.2" opacity="0.8" />
        </g>
      ) : isBowler ? (
        <g>
          <circle cx="238" cy="298" r="25" fill={url('ball')} stroke="#3b0808" strokeWidth="1.5" />
          <path d="M 218 287 C 230 293 241 304 247 320" stroke="#fecaca" strokeWidth="1.8" strokeDasharray="3 3" fill="none" />
          <path d="M 224 282 C 238 289 250 301 256 316" stroke="#7f1d1d" strokeWidth="1.5" fill="none" opacity="0.7" />
          <circle cx="230" cy="289" r="4" fill="#fff" opacity="0.25" />
        </g>
      ) : null}

      {/* Bottom fade for card overlays */}
      <rect x="0" y="200" width="300" height="140" fill={url('fade')} />
    </svg>
  );
}
