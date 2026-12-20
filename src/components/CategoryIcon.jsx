import "./CategoryIcon.css";

/*
 * Icônes de catégories TindaHan — style « autocollant brillant ».
 * Dessinées en SVG : rendu identique sur iPhone, Android et ordinateur
 * (aucune dépendance aux emojis du système, aucune image externe).
 *
 * Usage :
 *   <CategoryIconSprite />            // une seule fois dans la page
 *   <CategoryIcon id="women" />       // autant de fois que nécessaire
 */

const PALETTE = {
  women: ["#3b82f6", "#1e3a8a"],
  men: ["#d9a441", "#8a5a14"],
  kids: ["#c97b3a", "#f4c79a"],
  designer: ["#7a4b3a", "#e0b98f"],
  home: ["#5b8def", "#f5b942"],
  electronics: ["#4c3f91", "#7fd1ff"],
  entertainment: ["#2f3e9e", "#ff6b6b"],
  hobbies: ["#ff9fb0", "#4aa8ff"],
  sports: ["#f4752b", "#2a2420"],
  pets: ["#4a3b63", "#4a3b63"],
  beauty: ["#e63d72", "#4a3b63"],
  school: ["#e63d72", "#f7a8bd"],
  local: ["#f4b400", "#d62839"],
  travel: ["#e83f5b", "#f4b400"]
};

/* id de catégorie de l'application -> icône */
const ICON_FOR_CATEGORY = {
  women: "women",
  men: "men",
  kids: "kids",
  designer: "designer",
  home: "home",
  electronics: "electronics",
  entertainment: "entertainment",
  hobbies: "hobbies",
  sports: "sports",
  pets: "pets",
  beauty: "beauty",
  school_office: "school",
  local_cultural: "local",
  travel_motorbike: "travel"
};

export function hasCategoryIcon(categoryId) {
  return Boolean(ICON_FOR_CATEGORY[categoryId]);
}

export function CategoryIconSprite() {
  return (
    <svg width="0" height="0" style={{ position: "absolute" }} aria-hidden="true" focusable="false">
      <defs>
        <filter id="th-sticker" x="-25%" y="-25%" width="150%" height="150%" colorInterpolationFilters="sRGB">
      <feMorphology in="SourceAlpha" operator="dilate" radius="2.2" result="d"/>
      <feFlood floodColor="#ffffff" result="w"/><feComposite in="w" in2="d" operator="in" result="border"/>
      <feGaussianBlur in="SourceAlpha" stdDeviation="1.8" result="b"/>
      <feSpecularLighting in="b" surfaceScale="4" specularConstant="0.75" specularExponent="16" lightingColor="#ffffff" result="spec"><fePointLight x="-4000" y="-9000" z="9000"/></feSpecularLighting>
      <feComposite in="spec" in2="SourceAlpha" operator="in" result="specIn"/>
      <feComposite in="SourceGraphic" in2="specIn" operator="arithmetic" k1="0" k2="1" k3="1" k4="0" result="lit"/>
      <feMerge result="m"><feMergeNode in="border"/><feMergeNode in="lit"/></feMerge>
      <feDropShadow in="m" dx="0" dy="1.6" stdDeviation="1.2" floodColor="#5a2a12" floodOpacity="0.35"/>
    </filter>
      <symbol id="th-women" viewBox="0 0 48 48">
      <path className="th-f" d="M18 5h3l3 5 3-5h3l1 13 7 22c-7 4-21 4-28 0l7-22z"/>
      <path className="th-g" d="M17.4 18h13.2l.9 3.5H16.5z"/>
    </symbol>
      <symbol id="th-men" viewBox="0 0 48 48">
      <path className="th-f" d="M16 7 8 12l3 7 4-2v24h18V17l4 2 3-7-8-5c-2 3-14 3-16 0z"/>
      <path className="th-g" d="M20 8.5 24 15l4-6.5c-2.4.8-5.6.8-8 0z"/>
      <path className="th-s" d="M24 17v24"/>
    </symbol>
      <symbol id="th-kids" viewBox="0 0 48 48">
      <circle className="th-f" cx="13" cy="13" r="5"/><circle className="th-f" cx="35" cy="13" r="5"/>
      <circle className="th-f" cx="24" cy="25" r="14"/>
      <ellipse className="th-g" cx="24" cy="30" rx="6" ry="4.5"/>
      <circle className="th-d" cx="18" cy="22" r="1.8"/><circle className="th-d" cx="30" cy="22" r="1.8"/>
      <path className="th-s" d="M22 29h4"/>
    </symbol>
      <symbol id="th-designer" viewBox="0 0 48 48">
      <path className="th-f" d="M8 20h32l-3 22H11z"/>
      <path className="th-s" d="M16 20v-5a8 8 0 0 1 16 0v5"/>
      <rect className="th-g" x="21" y="24" width="6" height="6" rx="1.4"/>
    </symbol>
      <symbol id="th-home" viewBox="0 0 48 48">
      <path className="th-f" d="M7 23 24 8l17 15v18H7z"/>
      <path className="th-g" d="M20 41V29h8v12z"/>
      <path className="th-s" d="M5 24 24 7l19 17"/>
    </symbol>
      <symbol id="th-electronics" viewBox="0 0 48 48">
      <rect className="th-f" x="13" y="5" width="22" height="38" rx="4.5"/>
      <rect className="th-g" x="16.5" y="10" width="15" height="24" rx="1.8"/>
      <circle className="th-d" cx="24" cy="39" r="1.4"/>
    </symbol>
      <symbol id="th-entertainment" viewBox="0 0 48 48">
      <path className="th-f" d="M13 15h22a9 9 0 0 1 9 9v5a6 6 0 0 1-10.6 3.8L31 30H17l-2.4 2.8A6 6 0 0 1 4 29v-5a9 9 0 0 1 9-9z"/>
      <path className="th-s" d="M14 21.5h6M17 18.5v6"/>
      <circle className="th-g" cx="31" cy="21" r="2.2"/><circle className="th-g" cx="36" cy="25" r="2.2"/>
    </symbol>
      <symbol id="th-hobbies" viewBox="0 0 48 48">
      <path className="th-f" d="M24 5C13 5 5 13 5 23c0 10 8 19 19 19 3 0 4-2 3-4-1-2 0-5 3-5h5c4 0 7-3 7-7C42 13 34 5 24 5z"/>
      <circle className="th-g" cx="14" cy="22" r="3"/><circle className="th-g" cx="20" cy="13" r="3"/>
      <circle className="th-g" cx="30" cy="13" r="3"/><circle className="th-g" cx="36" cy="21" r="3"/>
    </symbol>
      <symbol id="th-sports" viewBox="0 0 48 48">
      <circle className="th-f" cx="24" cy="24" r="18"/>
      <path className="th-s" d="M6 24h36M24 6v36M11 11c6 6 6 20 0 26M37 11c-6 6-6 20 0 26"/>
    </symbol>
      <symbol id="th-pets" viewBox="0 0 48 48">
      <path className="th-f" d="M24 23c-6 0-12 6-12 12 0 4 3 6 7 5 2-.6 3.6-1 5-1s3 .4 5 1c4 1 7-1 7-5 0-6-6-12-12-12z"/>
      <circle className="th-f" cx="11" cy="21" r="4.2"/><circle className="th-f" cx="19.5" cy="12" r="4.4"/>
      <circle className="th-f" cx="29" cy="12" r="4.4"/><circle className="th-f" cx="37" cy="21" r="4.2"/>
    </symbol>
      <symbol id="th-beauty" viewBox="0 0 48 48">
      <path className="th-f" d="M18 20V12L26 5l4 2v13z"/>
      <rect className="th-g" x="16" y="20" width="16" height="7" rx="1.2"/>
      <path className="th-f" d="M14 27h20v13a3 3 0 0 1-3 3H17a3 3 0 0 1-3-3z"/>
    </symbol>
      <symbol id="th-school" viewBox="0 0 48 48">
      <path className="th-f" d="M12 19a12 12 0 0 1 24 0v21a3 3 0 0 1-3 3H15a3 3 0 0 1-3-3z"/>
      <rect className="th-g" x="17" y="27" width="14" height="10" rx="2"/>
      <path className="th-s" d="M20 9a4 4 0 0 1 8 0"/><path className="th-s" d="M17 22h14"/>
    </symbol>
      <symbol id="th-local" viewBox="0 0 48 48">
      <path d="M6 13a2 2 0 0 1 2-2h32a2 2 0 0 1 2 2v12H6z" fill="#0038a8" stroke="none"/>
      <path d="M6 24h36v11a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2z" fill="#ce1126" stroke="none"/>
      <path d="M6 11l18 13L6 37z" fill="#ffffff" stroke="none"/>
      <circle cx="12" cy="24" r="2.6" fill="#fcd116" stroke="none"/>
      <path d="M9 14.1l.7 1.6 1.8.2-1.3 1.2.4 1.8-1.6-.9-1.6.9.4-1.8-1.3-1.2 1.8-.2z" fill="#fcd116" stroke="none"/><path d="M9 29.1l.7 1.6 1.8.2-1.3 1.2.4 1.8-1.6-.9-1.6.9.4-1.8-1.3-1.2 1.8-.2z" fill="#fcd116" stroke="none"/><path d="M21 21.6l.7 1.6 1.8.2-1.3 1.2.4 1.8-1.6-.9-1.6.9.4-1.8-1.3-1.2 1.8-.2z" fill="#fcd116" stroke="none"/>
      <rect className="th-s" x="6" y="11" width="36" height="26" rx="2.5"/>
    </symbol>
      <symbol id="th-travel" viewBox="0 0 48 48">
      <path className="th-f" d="M15 32h16c0-5 2-8 6-8l3 12H17z"/>
      <rect className="th-g" x="13" y="26" width="13" height="4.5" rx="2.2"/>
      <path className="th-s" d="M32 12l3.5 12M29 12h6"/>
      <circle className="th-f" cx="12" cy="37" r="5.5"/><circle className="th-f" cx="38" cy="37" r="5.5"/>
      <circle className="th-d" cx="12" cy="37" r="1.6"/><circle className="th-d" cx="38" cy="37" r="1.6"/>
    </symbol>
      </defs>
    </svg>
  );
}

export default function CategoryIcon({ id, className = "", label }) {
  const key = ICON_FOR_CATEGORY[id] || id;
  const colors = PALETTE[key];

  if (!colors) return null;

  return (
    <svg
      viewBox="0 0 48 48"
      className={`th-category-icon ${className}`.trim()}
      style={{ "--c1": colors[0], "--c2": colors[1] }}
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      focusable="false"
    >
      <use href={`#th-${key}`} />
    </svg>
  );
}
