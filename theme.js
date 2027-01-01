/* AppleMusicMac 2.12. Local theme UI; no remote scripts or credentials. */
(async () => {
  if (window.__appleMusicMac) return;
  window.__appleMusicMac = true;
  // Marketplace loads theme.js and user.css from GitHub Pages. Its deploy (.github/workflows/pages.yml) writes the
  // commit here and on both files' first line; jsDelivr and local copies keep 'dev'.
  // VERSION follows the comment on the first line (bump both); the settings window shows it. Its notes: releaseNotes().
  const VERSION = '2.12';
  const BUILD = 'dev', REPO = 'mcloudHQ/mcloud', PAGES = 'https://mcloudhq.github.io/mcloud/';
  const pages = window.__amPages = { build: BUILD };
  // Installs made before Pages stored jsDelivr @main URLs (or raw ones Marketplace sends to jsDelivr). Marketplace
  // read them before this script ran and can write its in-memory copy back (its update check rebuilds the record from
  // manifest.json, whose usercss stays relative so the record's key does not change), so this runs on every start
  // and writes only when a URL changed. IndexedDB for Marketplace 1.0.9+, localStorage before; never creates the db.
  // The repo moved from bulutakbulutt to mcloudHQ: installs made before keep the old owner in their key and URLs, and
  // Marketplace's casing of the owner is not ours, so both owners match case-insensitively.
  pages.migration = (async () => {
    const OWNERS = ['bulutakbulutt', 'mcloudhq'];
    const OLD = new Set(OWNERS.flatMap(o => ['theme.js', 'user.css'].flatMap(f => [`https://cdn.jsdelivr.net/gh/${o}/mcloud@main/${f}`, `https://raw.githubusercontent.com/${o}/mcloud/main/${f}`])));
    const toPages = u => typeof u === 'string' && OLD.has(u.toLowerCase()) ? PAGES + u.slice(u.lastIndexOf('/') + 1) : u;
    const rewrite = json => {
      let r; try { r = JSON.parse(json); } catch { return null; }
      if (!r || !OWNERS.includes(String(r.user).toLowerCase()) || r.repo !== 'mcloud') return null;
      const urls = () => JSON.stringify([r.cssURL, r.include, r.manifest?.include]), before = urls();
      r.cssURL = toPages(r.cssURL);
      if (Array.isArray(r.include)) r.include = r.include.map(toPages);
      if (Array.isArray(r.manifest?.include)) r.manifest.include = r.manifest.include.map(toPages);
      return urls() === before ? null : JSON.stringify(r);
    };
    const ACTIVE = 'marketplace:theme-installed', mine = k => typeof k === 'string' && OWNERS.some(o => k.toLowerCase().startsWith(`marketplace:installed:${o}/mcloud/`));
    const db = await new Promise(res => {
      try { const q = indexedDB.open('spicetify-marketplace'); q.onupgradeneeded = () => q.transaction.abort(); q.onsuccess = () => res(q.result); q.onerror = q.onblocked = () => res(null); }
      catch { res(null); }
    });
    if (db && !db.objectStoreNames.contains('settings')) { db.close(); return 'no-store'; }
    const tx = (mode, fn) => new Promise(res => { const t = db.transaction('settings', mode), q = fn(t.objectStore('settings'));
      t.oncomplete = () => res(q.result); t.onerror = t.onabort = () => res(undefined); });
    const get = k => db ? tx('readonly', s => s.get(k)).then(r => r?.value) : localStorage.getItem(k);
    const set = (k, v) => db ? tx('readwrite', s => s.put({ key: k, value: v })) : (localStorage.setItem(k, v), true);
    try {
      const k = await get(ACTIVE); if (!mine(k)) return 'not-active';
      const v = rewrite(await get(k)); if (!v) return 'unchanged';
      // Move only once Pages serves the theme: an install pointed at a missing site would load no theme at all.
      if (!(await fetch(PAGES + 'theme.js', { method: 'HEAD', cache: 'no-store' }).catch(() => null))?.ok) return 'pages-down';
      return await set(k, v) ? 'migrated' : 'error';
    } catch { return 'error'; } finally { db?.close(); }
  })();
  // Pages deploys both files together, but each edge caches them separately (and a record rebuilt from manifest.json
  // loads the CSS from jsDelivr until the next start), so a start can pair this script with another commit's CSS.
  // A stamped script wins: it loads its own commit's user.css from an immutable URL into Marketplace's style.
  pages.css = (async () => {
    if (!/^[0-9a-f]{40}$/.test(BUILD)) return 'unstamped';
    const st = document.querySelector('style.marketplaceUserCSS'), head = st?.textContent.slice(0, 300) || '';
    if (!head.includes('AppleMusicMac')) return 'no-css';
    if (head.startsWith(`/* mcloud build ${BUILD} */`)) return 'match';
    for (const u of [`https://cdn.jsdelivr.net/gh/${REPO}@${BUILD}/user.css`, `https://raw.githubusercontent.com/${REPO}/${BUILD}/user.css`]) {
      try { const r = await fetch(u), css = r.ok ? await r.text() : ''; if (css.slice(0, 200).includes('AppleMusicMac')) { st.textContent = `/* mcloud build ${BUILD} */\n` + css; return 'replaced'; } }
      catch {}
    }
    return 'failed';
  })();
  const wait = ms => new Promise(r => setTimeout(r, ms));
  for (let i = 0; i < 240 && !window.Spicetify?.Platform?.History; i++) await wait(250);
  const S = window.Spicetify;
  if (!S?.Platform?.History) return;
  const H = S.Platform.History;
  // Links inside Spotify's pages carry a locale prefix (/intl-tr/artist/…); routes are matched without it.
  const routePath = () => (H.location.pathname || '/').replace(/^\/intl-[a-z]{2}(?:-[a-z0-9]+)?(?=\/|$)/i, '') || '/';
  // Spicetify 2.46.2 sometimes skips its webpack bindings on a cold start (fixed in 2.46.4). Without them Player.origin
  // and GraphQL.Request never come, and Spicetify's own loops for Player.data, the player events, addToQueue and
  // CosmosAsync wait on Player.origin for good. The two getters are the bindings' own (Platform.PlayerAPI and
  // Platform.GraphQLLoader); given them, Spicetify finishes the rest. Locale and the other bindings stay missing.
  const repairs = [];
  if (S.Platform.PlayerAPI && S.Player && !Object.getOwnPropertyDescriptor(S.Player, 'origin'))
    try { Object.defineProperty(S.Player, 'origin', { get: () => S.Platform?.PlayerAPI, configurable: true, enumerable: true }); repairs.push('Player.origin'); } catch {}
  if (S.Platform.GraphQLLoader && S.GraphQL && !S.GraphQL.Request)
    try { Object.defineProperty(S.GraphQL, 'Request', { get: () => S.Platform?.GraphQLLoader, configurable: true, enumerable: true }); repairs.push('GraphQL.Request'); } catch {}
  window.__amSpicetifyRepairs = repairs;
  const gql = () => { const request = S.GraphQL?.Request || S.Platform?.GraphQLLoader; return typeof request === 'function' ? request : null; };
  // Spicetify.Locale wraps Spotify's i18n: its dictionary is Platform.Translations and its locale Platform.Session's.
  const spotifyLocale = () => S.Locale?.getLocale?.() || S.Platform?.Session?.locale || '';
  const spotifyText = key => S.Locale?.get ? S.Locale.get(key) : S.Platform?.Translations?.[key];
  const icons = {
    search:'<circle cx="10.5" cy="10.5" r="7.5"/><path d="m16 16 5 5"/>',
    home:'<path d="m3 10 9-8 9 8v11h-7v-7h-4v7H3z"/>',
    clock:'<circle cx="12" cy="12" r="9"/><path d="M12 5v7H6"/>',
    artist:'<path d="m5 20 8-12M9 4l11 7M3 22l4-1 11-14a3 3 0 0 0-5-4L3 18z"/>',
    album:'<rect x="4" y="5" width="16" height="17" rx="2"/><path d="M6 2h12"/>',
    music:'<path d="M10 17V5l10-3v12M10 7l10-3"/><ellipse cx="7" cy="18" rx="3" ry="2"/><ellipse cx="17" cy="15" rx="3" ry="2"/>',
    browse:'<rect x="3.5" y="3.5" width="7" height="7" rx="1.8"/><rect x="13.5" y="3.5" width="7" height="7" rx="1.8"/><rect x="3.5" y="13.5" width="7" height="7" rx="1.8"/><rect x="13.5" y="13.5" width="7" height="7" rx="1.8"/>',
    grid:'<path d="M3 3h4v4H3zM10 3h4v4h-4zM17 3h4v4h-4zM3 10h4v4H3zM10 10h4v4h-4zM17 10h4v4h-4zM3 17h4v4H3zM10 17h4v4h-4zM17 17h4v4h-4z"/>',
    // The player's transport, drawn to the boxes of Music's mini player glyphs (macOS 27, 2x, in pt: play 19 x 21,
    // previous/next 19.5 x 11, shuffle 13 x 10.5, repeat 12 x 10.5) at the sizes user.css gives them.
    play:'<path d="M7.97 4.56c-.81-.46-1.86.09-1.86.98v12.92c0 .89 1.05 1.44 1.86.98l11.38-6.46c.77-.44.77-1.52 0-1.96L7.97 4.56z" fill="currentColor" stroke="none"/>',
    // Apple Music's artist play: round corners (stroke joins), box centre 1/18 of its width right of the circle's centre.
    heroPlay:'<path d="M5.5 3 20.5 12 5.5 21z" fill="currentColor" stroke-width="3"/>',
    // Apple's "info" (SF Symbols' slab i), traced pixel by pixel from the Music app at 2x: a 2.4pt dot, a serif, a 1.5pt
    // stem right of centre and a 7pt foot, edges on the device-pixel grid at 20px (0.6 units = 1 device pixel).
    info:'<circle cx="12.15" cy="5.9" r="1.45" fill="currentColor" stroke="none"/><path d="M8.4 10.2H13.2V19.2H16.2V21H8.1V19.2H11.4V12H8.4Z" fill="currentColor" stroke="none"/>',
    close:'<path d="m6.5 6.5 11 11m0-11-11 11"/>',
    // Menu icons (the Spotify-style option): the theme's own line drawings, not Spotify's.
    addQueue:'<path d="M3 6h12M3 12h12M3 18h7M18 14v7M14.5 17.5h7"/>',
    plus:'<path d="M12 5v14M5 12h14"/>',
    disc:'<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="2.5"/>',
    person:'<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4.4 3.6-7 8-7s8 2.6 8 7"/>',
    link:'<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
    check:'<circle cx="12" cy="12" r="9"/><path d="m8 12.2 2.8 2.8L16 9"/>',
    tick:'<path d="m5 12.5 4.5 4.5L19 7"/>',
    profile:'<circle cx="12" cy="12" r="9"/><circle cx="12" cy="10" r="3"/><path d="M6.6 18.4c1.3-1.9 3.2-2.9 5.4-2.9s4.1 1 5.4 2.9"/>',
    trash:'<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>',
    minus:'<circle cx="12" cy="12" r="9"/><path d="M8 12h8"/>',
    open:'<path d="M14 4h6v6M20 4l-9 9M18 14v6H4V6h6"/>',
    edit:'<path d="M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4"/>',
    lock:'<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
    ban:'<circle cx="12" cy="12" r="9"/><path d="m5.6 5.6 12.8 12.8"/>',
    credits:'<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.5"/>',
    code:'<path d="m8 7-5 5 5 5M16 7l5 5-5 5M13.6 5l-3.2 14"/>',
    flag:'<path d="M6 21V4M6 4.8c4-2.2 7.5 2.2 12.5 0v9c-5 2.2-8.5-2.2-12.5 0"/>',
    radio:'<circle cx="12" cy="12" r="2"/><path d="M7.8 7.8a6 6 0 0 0 0 8.4M16.2 7.8a6 6 0 0 1 0 8.4M5 5a10 10 0 0 0 0 14M19 5a10 10 0 0 1 0 14"/>',
    pause:'<rect x="6.4" y="4.9" width="4" height="14.2" rx="1.1" fill="currentColor" stroke="none"/><rect x="13.6" y="4.9" width="4" height="14.2" rx="1.1" fill="currentColor" stroke="none"/>',
    next:'<path d="m.3 5.4 11.7 6.6L.3 18.6zm11.7 0 11.7 6.6L12 18.6z" fill="currentColor" stroke="none"/>',
    back:'<path d="M23.7 5.4 12 12l11.7 6.6zm-11.7 0L.3 12 12 18.6z" fill="currentColor" stroke="none"/>',
    shuffle:'<path d="M1.7 7.08h3.43c5.72 0 8.01 9.84 13.73 9.84h3.43m-3.28-3.28 3.28 3.28-3.28 3.28M1.7 16.92h3.43c2.29 0 4.58-2.46 5.72-4.92m3.43-2.46c1.14-1.64 3.43-2.46 5.72-2.46h2.29m-3.28-3.28 3.28 3.28-3.28 3.28"/>',
    repeat:'<path d="M2.55 12v-1.6a3 3 0 0 1 3-3h15.9m-3.6-3.6 3.6 3.6-3.6 3.6M21.45 12v1.6a3 3 0 0 1-3 3H2.55m3.6 3.6-3.6-3.6 3.6-3.6"/>',
    // Repeat one (#264): the same loop with Apple's 1 in its top right corner, the upper arrow cut short for it.
    repeatOne:'<path d="M2.55 12v-1.6a3 3 0 0 1 3-3h9.6m-3.6-3.6 3.6 3.6-3.6 3.6M21.4 14.2a3 3 0 0 1-2.95 2.4H2.55m3.6 3.6-3.6-3.6 3.6-3.6M18.9 4.4l2.5-1.6v7.3"/>',
    lyrics:'<rect x="3" y="3" width="18" height="15" rx="3"/><path d="m8 18 1 4 5-4M8 8h2v4H8M14 8h2v4h-2"/>',
    queue:'<path d="M8 5.6h14M8 12h14M8 18.4h14"/><circle cx="3" cy="5.6" r=".8"/><circle cx="3" cy="12" r=".8"/><circle cx="3" cy="18.4" r=".8"/>',
    volume:'<path d="M3 9h4l5-5v16l-5-5H3z" fill="currentColor"/><path d="M15.5 9.5a3.5 3.5 0 0 1 0 5M18 7a7 7 0 0 1 0 10M20.5 4.5a10.6 10.6 0 0 1 0 15"/>',
    volume2:'<path d="M3 9h4l5-5v16l-5-5H3z" fill="currentColor"/><path d="M15.5 9.5a3.5 3.5 0 0 1 0 5M18 7a7 7 0 0 1 0 10"/>',
    volume1:'<path d="M3 9h4l5-5v16l-5-5H3z" fill="currentColor"/><path d="M15.5 9.5a3.5 3.5 0 0 1 0 5"/>',
    volumeMuted:'<mask id="am-mute-cut"><rect width="24" height="24" fill="white"/><path d="M2.5 20.5l14-16" stroke="black" stroke-width="4.5"/></mask><path d="M3 9h4l5-5v16l-5-5H3z" fill="currentColor" mask="url(#am-mute-cut)"/><path d="M2.5 20.5l14-16"/><path d="M15.5 9.5a3.5 3.5 0 0 1 0 5M18 7a7 7 0 0 1 0 10" opacity=".35"/>',
    fullscreen:'<path d="M8 3H3v5M16 3h5v5M3 16v5h5M21 16v5h-5"/>',
    chevron:'<path d="m9 4 8 8-8 8"/>',
    star:'<path d="m12 3.2 2.7 5.6 6.1.8-4.4 4.3 1 6.1L12 17.1 6.6 20l1-6.1-4.4-4.3 6.1-.8z"/>',
    more:'<circle cx="5" cy="12" r="1.6" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.6" fill="currentColor" stroke="none"/><circle cx="19" cy="12" r="1.6" fill="currentColor" stroke="none"/>',
    expand:'<path d="M14 4h6v6M10 20H4v-6M20 4l-6.5 6.5M4 20l6.5-6.5"/>',
    left:'<path d="m15 4-8 8 8 8"/>',
    share:'<path d="M12 3v12M7.5 7.5 12 3l4.5 4.5M6 11H5v10h14V11h-1"/>',
    plus:'<path d="M12 5v14M5 12h14"/>',
    playlist:'<path d="M3 6h10M3 11h10M3 16h6"/><path d="M19.5 16.5V4.5l2 1.2"/><circle cx="17" cy="16.5" r="2.5"/>',
    folder:'<path d="M3 7.5A2.5 2.5 0 0 1 5.5 5H9l2 2.5h7.5A2.5 2.5 0 0 1 21 10v7.5a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 17.5z"/>',
    pin:'<path d="M9 3h6l-1 6.5 3.5 3.5h-11L10 9.5z"/><path d="M12 13v8"/>',
    bell:'<path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 1.5h-15z"/><path d="M10 21h4"/>',
    friends:'<circle cx="9" cy="8" r="3.2"/><path d="M3 20a6 6 0 0 1 12 0"/><circle cx="17.2" cy="9" r="2.6"/><path d="M16 14.1a5.5 5.5 0 0 1 5.4 5.9"/>',
    devices:'<path d="M7 17H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-2"/><path d="m12 15 5 6H7z" fill="currentColor"/>',
    // Settings tabs: SF Symbols' gearshape, paintpalette and sidebar.left, redrawn.
    sparkle:'<path d="M12 3c1 5.3 3.7 8 9 9-5.3 1-8 3.7-9 9-1-5.3-3.7-8-9-9 5.3-1 8-3.7 9-9z"/>',
    gear:'<circle cx="12" cy="12" r="3"/><path d="M9.83 5.13l.42-2.57h3.5l.42 2.57a7.2 7.2 0 0 1 1.15.48l2.12-1.52 2.47 2.47-1.52 2.12a7.2 7.2 0 0 1 .48 1.15l2.57.42v3.5l-2.57.42a7.2 7.2 0 0 1-.48 1.15l1.52 2.12-2.47 2.47-2.12-1.52a7.2 7.2 0 0 1-1.15.48l-.42 2.57h-3.5l-.42-2.57a7.2 7.2 0 0 1-1.15-.48l-2.12 1.52-2.47-2.47 1.52-2.12a7.2 7.2 0 0 1-.48-1.15l-2.57-.42v-3.5l2.57-.42a7.2 7.2 0 0 1 .48-1.15L4.09 6.56l2.47-2.47 2.12 1.52a7.2 7.2 0 0 1 1.15-.48z"/>',
    paint:'<path d="M12 3a9 9 0 0 0 0 18c1.4 0 2-.9 2-1.8 0-1.3-1-1.7-1-2.8 0-1 .8-1.6 1.8-1.6H17a4 4 0 0 0 4-4C21 6.4 17 3 12 3z"/><circle cx="7.5" cy="11" r="1.2" fill="currentColor" stroke="none"/><circle cx="10" cy="7" r="1.2" fill="currentColor" stroke="none"/><circle cx="14.5" cy="7" r="1.2" fill="currentColor" stroke="none"/><circle cx="17.3" cy="10.5" r="1.2" fill="currentColor" stroke="none"/>',
    filter:'<path d="M4 7h16M7 12h10M10 17h4"/>',
    sidebar:'<rect x="3" y="4.5" width="18" height="15" rx="3"/><path d="M9.5 4.5v15M5.5 8.5h1.5M5.5 11.5h1.5"/>',
    swap:'<path d="M4 8h15M15 4l4 4-4 4M20 16H5M9 12l-4 4 4 4"/>',
    sliders:'<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>',
    popup:'<rect x="3" y="4" width="18" height="16" rx="2.5"/><rect x="11.5" y="11" width="7" height="6" rx="1.2" fill="currentColor" stroke="none"/>',
    // The account menu's (#236): Support, Private session, Log out, mcloud's own row and Spicetify's two.
    help:'<circle cx="12" cy="12" r="9"/><path d="M9.5 9.3a2.6 2.6 0 0 1 5 1c0 1.8-2.5 2.2-2.5 3.9"/><path d="M12 17.3v.2"/>',
    eyeOff:'<path d="M4.5 8.6C3.6 9.7 3 11 3 12c0 0 3.3 6 9 6 1.3 0 2.5-.3 3.6-.8M9 6.5c.9-.3 1.9-.5 3-.5 5.7 0 9 6 9 6-.5.9-1.2 1.9-2 2.8"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/><path d="m4 4 16 16"/>',
    logout:'<path d="M14 4H7a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h7"/><path d="M10 12h10M17 9l3 3-3 3"/>',
    // mcloud's own row: its app icon drawn in line, a rounded square with three arcs narrowing downward.
    mcloud:'<rect x="3.5" y="3.5" width="17" height="17" rx="5"/><path d="M7.2 9.6c3.2-1.1 6.5-.8 9.6.8M7.9 12.8c2.6-.8 5.4-.6 7.9.6M8.7 15.9c2-.5 4.1-.3 6.1.5"/>',
    flask:'<path d="M9.5 3h5M10.2 3v6.4L5 18.3A1.8 1.8 0 0 0 6.6 21h10.8a1.8 1.8 0 0 0 1.6-2.7l-5.2-8.9V3"/><path d="M7.3 15.5h9.4"/>',
    layout:'<rect x="4" y="4" width="7" height="7" rx="1.5"/><rect x="13" y="4" width="7" height="7" rx="1.5"/><rect x="4" y="13" width="7" height="7" rx="1.5"/><rect x="13" y="13" width="7" height="7" rx="1.5"/>'
  };
  const svg = name => `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round">${icons[name] || icons.music}</svg>`;
  function el(tag, cls, text) { const e = document.createElement(tag); e.className = cls; if (text) e.textContent = text; return e; }
  // Spotify's toasts live inside its own stacking context, under the floating player and the artist view, so the
  // theme shows its messages in toasts of its own above the player: up to three at once, stacked up from the newest
  // (never over one another), each with its own lens (#am-glass-toast, -1, -2) drawn at its size.
  const toasts=el('div','am-toasts');document.body.append(toasts);
  const toastSlots=[0,1,2].map(i=>{const t=el('div','am-toast');t.dataset.slot=i;t.setAttribute('role','status');t.setAttribute('aria-live','polite');toasts.append(t);return {t,timer:0,at:0};});
  function hideToast(slot) { clearTimeout(slot.timer);slot.done?.();slot.done=null;slot.t.classList.replace('am-toast-show','am-toast-leaving');slot.timer=setTimeout(()=>slot.t.classList.remove('am-toast-leaving'),260); }
  // action: {label, run}, a button in the toast (Spotify's Undo or Change), which then stays a little longer; done runs
  // when the toast goes.
  function notify(message,action,done) {
    // A free slot, else the oldest; it goes to the bottom of the stack and the others step up.
    const slot=toastSlots.find(s=>!s.t.classList.contains('am-toast-show')&&!s.t.classList.contains('am-toast-leaving'))||toastSlots.reduce((a,b)=>a.at<b.at?a:b),t=slot.t;
    clearTimeout(slot.timer);slot.done?.();slot.done=done;t.classList.remove('am-toast-show','am-toast-leaving');t.replaceChildren(message);t.classList.toggle('am-toast-has-action',!!action);
    if(action){const b=el('button','am-toast-action',action.label);b.type='button';b.onclick=()=>{hideToast(slot);action.run();};t.append(b);}
    slot.at=performance.now();toasts.append(t);void t.offsetWidth;t.classList.add('am-toast-show');slot.timer=setTimeout(()=>hideToast(slot),action?5000:2600);
  }
  // Spotify's own snackbars (Added to Your Library, Added to queue, Playlist has been made private, …) come up as the
  // theme's glass toast (issue #59). notistack mounts its list in an empty child of the layout (bindLayout watches
  // those, childList only); each new snackbar is read, hidden by user.css and retold, with its button. Spotify's provider
  // drops a snackbar whose text is still up (preventDuplicate), so a second "Link copied" waited for the first to go:
  // the hidden one is closed once retold, or with our toast when it carries a button (its click needs it mounted), and
  // taken out at once rather than after its exit transition (~0.7s, during which the same text was still dropped).
  const snackbars=new MutationObserver(records=>{for(const r of records)for(const n of r.addedNodes){if(n.nodeType!==1)continue;
    if(n.matches('.notistack-SnackbarContainer'))snackbars.observe(n,{childList:true,subtree:true});
    for(const snack of n.matches('.notistack-Snackbar')?[n]:n.querySelectorAll('.notistack-Snackbar'))retell(snack);}});
  function retell(snack) {
    const alert=snack.querySelector('[role="alert"]')||snack,button=alert.querySelector('button');if(snack.dataset.amTold!==undefined)return;
    const text=[...alert.querySelectorAll('[data-encore-id="text"]')].filter(t=>!t.closest('button')&&!t.parentElement.closest('[data-encore-id="text"]')).map(t=>t.textContent.trim()).filter(Boolean).join(' ');
    if(!text)return;snack.dataset.amTold='';
    const close=()=>{const fiber=Object.keys(snack).find(k=>k.startsWith('__reactFiber'));
      for(let f=snack[fiber],i=0;f&&i<10;f=f.return,i++){const p=f.memoizedProps;if(p&&'open' in p&&p.id!==undefined){try{S.Snackbar?.closeSnackbar?.(p.id);S.Snackbar?.handleExitedSnack?.(null,p.id);}catch{}return;}}};
    if(button)notify(text,{label:button.textContent.trim(),run:()=>button.click()},close);else{notify(text);close();}
  }
  function button(label, icon, fn, cls = '') {
    const b = el('button', cls); b.type = 'button'; b.setAttribute('aria-label', label); b.title = label;
    b.innerHTML = svg(icon); b.addEventListener('click', fn); return b;
  }
  // Player buttons people can hide (settings.playerHidden, Settings → Player): data-am-button names one, data-am-label is
  // its name there (else its aria-label). Any feature tags its own button the same way; data-am-locked ones always stay.
  function playerButton(node,id,label){node.dataset.amButton=id;if(label)node.dataset.amLabel=label;return node;}
  // Preferences are per Spotify profile on this computer; nothing leaves the client.
  const settings={accent:'red',artwork:true,liquid:true,sort:'library',sidebar:0,lang:'auto',glass:'balanced',optimized:false,lists:false,recent:5,numbers:true,listFilter:'all',listSort:'played',listDesc:false};
  // A value stored twice encoded (a JSON string of the JSON) is read through, and keys of digits only, left by spreading
  // such a string into an object, are dropped; anything but a plain object reads as nothing saved.
  function readSettings() {
    try{
      let value=JSON.parse(localStorage.getItem('mcloud:settings')||'{}');
      for(let i=0;i<3&&typeof value==='string';i++)value=JSON.parse(value);
      if(!value||typeof value!=='object'||Array.isArray(value))return {};
      for(const key of Object.keys(value))if(/^\d+$/.test(key))delete value[key];
      return value;
    }catch{return {};}
  }
  const savedSettings=readSettings();
  for(const key in settings)if(typeof savedSettings[key]===typeof settings[key])settings[key]=savedSettings[key];
  // The theme's own strings are Turkish or English. 'auto' follows Spotify's display language; the strings are
  // built once, so changing the language reloads Spotify.
  const lang=['tr','en'].includes(settings.lang)?settings.lang:/^tr\b/i.test(spotifyLocale()||navigator.language||'')?'tr':'en';
  const T=(tr,en)=>lang==='tr'?tr:en;
  // Playlist and album pages label Spotify's play button in CSS (user.css), which reads these.
  document.documentElement.style.setProperty('--am-t-play',JSON.stringify(T('Çal','Play')));
  document.documentElement.style.setProperty('--am-t-pause',JSON.stringify(T('Duraklat','Pause')));
  document.documentElement.style.setProperty('--am-t-resume',JSON.stringify(T('Devam Et','Resume')));
  // Spotify's Edit details labels its close button Cancel (#232).
  document.documentElement.style.setProperty('--am-t-explicit',JSON.stringify(T('Müstehcen','Explicit')));
  document.documentElement.style.setProperty('--am-t-cancel',JSON.stringify(T('Vazgeç','Cancel')));
  // Spicetify's Player.isPlaying throws while its player state is being built (seen at boot with the Now Playing pane
  // shown: its tick ran before Spotify's player had a state, which aborted the rest of the theme's start).
  const isPlaying=()=>{try{return !!S.Player.isPlaying?.();}catch{return false;}};
  const accents={red:[T('Kırmızı','Red'),'#fa2d48','#fa4662'],pink:[T('Pembe','Pink'),'#ff375f','#ff5c7c'],orange:[T('Turuncu','Orange'),'#ff9f0a','#ffb340'],yellow:[T('Sarı','Yellow'),'#ffd60a','#ffe04d'],green:[T('Yeşil','Green'),'#30d158','#5ade7a'],teal:[T('Turkuaz','Teal'),'#40c8e0','#6dd6ea'],blue:[T('Mavi','Blue'),'#0a84ff','#409cff'],purple:[T('Mor','Purple'),'#bf5af2','#cf7ff5'],spotify:[T('Spotify Yeşili','Spotify Green'),'#1ed760','#3be477'],
    // Monochrome: white in dark, black in light (user.css, body.am-accent-mono); the fourth value is its swatch.
    mono:[T('Siyah-Beyaz','Monochrome'),'#ffffff','#ededed','linear-gradient(135deg,#000 50%,#fff 50%)']};
  if(!accents[settings.accent])settings.accent='red';
  // Saved values of settings this build does not define (a newer or older build's) are kept, read again at each save so
  // a key removed meanwhile stays removed.
  function saveSettings(){try{localStorage.setItem('mcloud:settings',JSON.stringify({...readSettings(),...settings}));}catch{}}
  function applySettings(){
    const [,accent,focus]=accents[settings.accent];
    document.documentElement.style.setProperty('--am-accent',accent);
    document.documentElement.style.setProperty('--am-accent-focus',focus);
    document.body.classList.toggle('am-accent-mono',settings.accent==='mono');
    document.body.classList.toggle('am-no-artwork',!settings.artwork);
    // The Liquid Glass setting is the player's (#137): the toolbar, menus and arrows keep their glass; Eco turns all of it off.
    document.body.classList.add('am-liquid');document.body.classList.toggle('am-liquid-player',settings.liquid);
    document.body.classList.toggle('am-no-numbers',!settings.numbers);
    // Glass modes. Over a page that redraws every frame (Spicy Lyrics) each backdrop filter re-runs every frame, so
    // "balanced" draws glass without them there (body.am-balanced), "eco" (and the OS reduced-transparency setting)
    // swaps every blur and glass for solid surfaces (body.am-solid), "full" keeps the real glass everywhere.
    // "light" (and Optimized mode, #217) is Balanced with the toolbar's and the player's lens as the lite layer on every
    // page (body.am-glass-lite): those two lenses were nearly all the glass's cost while scrolling (Windows, 165Hz:
    // 224 -> 148% of a core on Home, Eco 140); the sidebar's blur and glow, the bars and the menus cost next to nothing.
    if(!glassModes.includes(settings.glass))settings.glass='balanced';
    const solid=settings.glass==='eco'||reducedTransparency.matches,lite=!solid&&(settings.glass==='light'||!!settings.optimized);
    document.body.classList.toggle('am-solid',solid);document.body.classList.toggle('am-balanced',!solid&&(settings.glass==='balanced'||lite));
    document.body.classList.toggle('am-glass-lite',lite);
    // 0 keeps the proportional default width from user.css.
    if(settings.sidebar>0)document.documentElement.style.setProperty('--am-side','min('+settings.sidebar+'px,40vw)');
    else document.documentElement.style.removeProperty('--am-side');
    document.dispatchEvent(new Event('am-settings'));
  }
  // The dark menu tone, by luminance. Music's own song menu, focused, measured over its album page, Home's cards and
  // Browse (research/issue74, five menus, page blurred 7pt under each cell): 40 -> 66, 72 -> 81, 104 -> 95, 120 -> 100,
  // 152 -> 118, 184-216 -> 148. The dark end keeps the lab NSMenu fit (REPORT.md §12: 0 -> 32, 31 -> 57); the middle is
  // ~15 levels darker than that fit (95 -> 105, 127 -> 122 there), the bright end the same (~148).
  const menuTonePoints=[[0,32],[31,57],[63,79],[95,90],[127,105],[159,128],[191,146],[223,148],[255,150]];
  // The menu's tone as filter primitives (marked data-am-tone, so light mode can swap them): luminance through pts.
  function menuToneMarkup(pts){
      const k=[.2126,.7152,.0722],g=1.05;
      const T=L=>{let i=0;while(i<pts.length-2&&L>pts[i+1][0])i++;const [a,ta]=pts[i],[b,tb]=pts[i+1];return ta+(tb-ta)*(L-a)/(b-a);};
      const U=Array.from({length:65},(_,i)=>{const L=Math.max(0,i/32-1)*255;return (T(L)-L)/255;}),lo=Math.min(...U),s=Math.max(...U)-lo,f=v=>v.toFixed(4);
      const row=c=>k.map((v,j)=>f((j===c?g:0)+(1-g)*v)).join(' ')+' 0 0',add=` ${f(2*s)} ${f(lo-s)}`,floor=`type="table" tableValues="${[32/255,32/255,.25,.375,.5,.625,.75,.875,1].map(f).join(' ')}"`;
      return `<feColorMatrix data-am-tone="" values="${row(0)} ${row(1)} ${row(2)} ${k.map(v=>f(v/2)).join(' ')} 0 .5"/><feComponentTransfer data-am-tone=""><feFuncA type="table" tableValues="${U.map(u=>f(.5+.5*(u-lo)/s)).join(' ')}"/></feComponentTransfer>`
        +`<feColorMatrix data-am-tone="" values="1 0 0${add} 0 1 0${add} 0 0 1${add} 0 0 0 0 1"/><feComponentTransfer data-am-tone=""><feFuncR ${floor}/><feFuncG ${floor}/><feFuncB ${floor}/></feComponentTransfer>`;
  }
  const glassModes=['full','balanced','light','eco'],reducedTransparency=matchMedia('(prefers-reduced-transparency: reduce)');reducedTransparency.addEventListener?.('change',applySettings);
  applySettings();
  // Settings tiles (#179): each choice is a small drawing of the part of the window it changes, as System Settings draws
  // Light and Dark: the same framing on every tile of a row, only the setting's own difference changing, one sample album
  // throughout (a teal cover with a coral sun, so the cover's edge colour, Apple Music's pick, reads apart from its main
  // colour). The page follows the appearance (user.css .am-mini classes); a def's tile(value) returns one.
  const mini=(()=>{
    let n=0;const uid=()=>'am-mini-'+(++n);
    const C={edge:'#1f5c63',sun:'#ef6a4f',band:'#163f45',main:'#8a3b33',deep:'#3b1a17',apple:'#1c4a50',sky:'#7fb8d6',rose:'#e48aa6'};
    // Palettes as attributes: A follows the appearance, W is ink on a coloured fill, D and L are fixed dark and light.
    const A={pg:'class="pg"',sd:'class="sd"',1:'class="a1"',2:'class="a2"',3:'class="a3"'},W={1:'fill="#ffffffdc"',2:'fill="#ffffff85"',3:'fill="#ffffff26"'};
    const D={pg:'fill="#1e1e1e"',sd:'fill="#2a2a2a"',1:'fill="#ffffffd0"',2:'fill="#ffffff70"',3:'fill="#ffffff1c"',ac:'class="ac am-mini-dark"'},L={pg:'fill="#fff"',sd:'fill="#f0f0f0"',1:'fill="#000000c4"',2:'fill="#00000063"',3:'fill="#00000014"',ac:'class="ac am-mini-light"'};
    const r=(x,y,w,h,rx,a)=>`<rect x="${x}" y="${y}" width="${w}" height="${h}"${rx?` rx="${rx}"`:''} ${a}/>`;
    const line=(x,y,w,P,k,h=2.2)=>r(x,y,w,h,h/2,P[k]);
    const cover=(x,y,s,rx=2)=>r(x,y,s,s,rx,`fill="${C.edge}"`)+`<circle cx="${x+s/2}" cy="${y+s*.5}" r="${s*.26}" fill="${C.sun}"/>`+r(x,y+s*.8,s,s*.2,0,`fill="${C.band}"`);
    const grad=(a,b,v=true)=>{const id=uid();return [`url(#${id})`,`<linearGradient id="${id}" x1="0" y1="0" x2="${v?0:1}" y2="${v?1:0}"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient>`];};
    const blur=sd=>{const id=uid();return [`filter="url(#${id})"`,`<filter id="${id}" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="${sd}"/></filter>`];};
    const clip=(x,y,w,h,rx)=>{const id=uid();return [`clip-path="url(#${id})"`,`<clipPath id="${id}">${r(x,y,w,h,rx,'')}</clipPath>`];};
    const svg=(body,defs='')=>`<svg class="am-mini" viewBox="0 0 104 66" aria-hidden="true"><defs>${defs}</defs>${body}</svg>`;
    // Track rows from y0.
    const rows=(y0,P,x=9,right=96)=>[36,28,41,24].map((w,i)=>{const y=y0+i*6.5;return line(x,y,2,P,2)+line(x+6,y,w,P,1)+line(right-6,y,6,P,2)+r(x+6,y+4.2,right-x-6,.5,0,P[3]);}).join('');
    // A whole window: sidebar with the selection in the accent, Home's cards, the floating player; np adds Now Playing.
    function win(P,np){
      const w=np?68:100,cards=[30,48,66].filter(x=>x+15<=w);
      let s=r(0,0,104,66,0,P.pg)+r(0,0,24,66,0,P.sd)+r(24,0,.5,66,0,P[3])+['#ff5f57','#febc2e','#28c840'].map((c,i)=>`<circle cx="${4.5+i*3.6}" cy="4.5" r="1.25" fill="${c}"/>`).join('');
      s+=r(3,11,18,4.6,1.8,P.ac||'class="ac"')+[19,24,29,37,42,47,52].map((y,i)=>line(5,y,[12,9,13,10,14,8,11][i],P,i<3?1:2,1.8)).join('');
      s+=line(30,7,20,P,1,3)+cards.map((x,i)=>i?r(x,13,15,15,2,P[3]):cover(x,13,15)).join('')+cards.map(x=>line(x,30.5,11,P,2,1.6)).join('');
      s+=cards.map((x,i)=>r(x,35,15,15,2,P[3])).join('');
      s+=r(np==='docked'?28:34,56,np==='docked'?40:52,7.5,3.75,P[3])+cover(np==='docked'?30:36,57.2,5,1)+line(np==='docked'?37:43,59,14,P,1,1.6);
      return s;
    }
    // The Now Playing pane at the right, as the default floating card or docked to the edge.
    function npPane(layout){
      const [fill,g]=grad(C.main,C.deep),docked=layout==='docked',x=docked?72:73,y=docked?0:5,w=docked?32:27,h=docked?66:52;
      const [bl,f]=blur(2.2);
      const shadow=docked?r(72,0,.6,66,0,'fill="#0000004d"'):r(x+.5,y+2,w,h,4,`fill="#000000a0" ${bl}`);
      return [shadow+r(x,y,w,h,docked?0:4,`fill="${fill}"`)+cover(x+(w-17)/2,y+5,17)+line(x+4,y+26,15,W,1,2)+line(x+4,y+30,10,W,2,1.6)+[35,39.5,44,48.5].map((yy,i)=>line(x+4,y+yy,[19,16,20,12][i],W,i===1?1:2,2)).join(''),g+f];
    }
    // A close-up of the pane beside the page: bg (spicy, artwork, glass, plain) and art (large, blend, compact).
    function np(bg,art){
      const x=56,y=3,w=44,h=60,[cl,cdef]=clip(x,y,w,h,5);let defs=cdef,s=r(0,0,104,66,0,A.pg)+line(6,7,20,A,1,3)+r(6,13,18,18,2,A[3])+r(28,13,18,18,2,A[3])+line(6,34,12,A,2,1.6)+line(28,34,12,A,2,1.6)+r(6,40,18,18,2,A[3])+r(28,40,18,18,2,A[3]);
      let back='',plain=bg==='plain';
      if(bg==='spicy'){const [b,bd]=blur(5);defs+=bd;back=r(x,y,w,h,0,`fill="${C.deep}"`)+`<g ${b}><circle cx="${x+10}" cy="${y+14}" r="16" fill="${C.edge}"/><circle cx="${x+34}" cy="${y+38}" r="15" fill="${C.sun}" opacity=".85"/><circle cx="${x+38}" cy="${y+8}" r="11" fill="#4c8fa0"/><circle cx="${x+8}" cy="${y+52}" r="11" fill="${C.main}"/></g>`;}
      else if(bg==='artwork'){const [f,g]=grad(C.main,C.deep);defs+=g;back=r(x,y,w,h,0,`fill="${f}"`);}
      else if(bg==='glass'){const [b,bd]=blur(2);defs+=bd;back=`<g ${b}>${r(x,y,w,h,0,A.pg)}${r(x-6,y+10,18,18,2,'fill="#8884"')}${cover(x+20,y+14,16)}</g>`+r(x,y,w,h,0,'class="glass"');}
      else back=r(x,y,w,h,0,'class="np-plain"');
      const P=plain||bg==='glass'?A:W;let fg='';
      if(plain)fg=[9,15,21,27,33,39,45,51].map((yy,i)=>line(x+5,y+yy,[30,24,33,20,28,31,22,26][i],P,i===3?1:2,2.6)).join('');
      else if(art==='blend'){const fid=uid();defs+=`<linearGradient id="${fid}" x1="0" y1="0" x2="0" y2="1"><stop offset=".45" stop-color="${C.deep}" stop-opacity="0"/><stop offset="1" stop-color="${C.deep}"/></linearGradient>`
        fg=r(x,y,w,30,0,`fill="${C.edge}"`)+`<circle cx="${x+w/2}" cy="${y+15}" r="9" fill="${C.sun}"/>`+r(x,y,w,32,0,`fill="url(#${fid})"`)+line(x+5,y+27,18,W,1,2.2)+line(x+5,y+31.5,11,W,2,1.6)+[38,43,48,53].map((yy,i)=>line(x+5,y+yy,[30,24,32,19][i],W,i===1?1:2,2.2)).join('');}
      else if(art==='compact')fg=cover(x+5,y+5,9,1.5)+line(x+17,y+6.5,16,P,1,2)+line(x+17,y+10.5,10,P,2,1.6)+[20,25,30,35,40,45,50].map((yy,i)=>line(x+5,y+yy,[30,25,33,21,28,31,23][i],P,i===2?1:2,2.4)).join('');
      else fg=cover(x+(w-24)/2,y+5,24)+line(x+5,y+33,18,P,1,2.2)+line(x+5,y+37.5,11,P,2,1.6)+[44,49,54].map((yy,i)=>line(x+5,y+yy,[30,24,32][i],P,i===1?1:2,2.2)).join('');
      return svg(s+`<g ${cl}>${back}${fg}</g>`+r(x+.25,y+.25,w-.5,h-.5,4.75,'fill="none" stroke="#ffffff30" stroke-width=".5"'),defs);
    }
    // An album page: fill (none: the page's own), an optional tint over the header, the artist line's colour.
    function album({fill,defs='',head='',artist}){
      const P=fill?W:A;
      return svg((fill?r(0,0,104,66,0,`fill="${fill}"`):r(0,0,104,66,0,A.pg))+head+cover(8,7,22)+line(35,10,30,P,1,3.4)+(artist?r(35,16,22,3,1.5,`fill="${artist}"`):line(35,16,22,P,2,3))+line(35,21.5,15,P,2,1.8)
        +r(35,25,14,5,2.5,artist?'fill="#ef6a4f2e"':P[3])+`<path d="M39.6 26.3v2.4l2-1.2z" fill="${artist||'#fff'}"/>`+r(42.8,27,4,1,.5,`fill="${artist||'#fff'}"`)+rows(37,P),defs);
    }
    const fills={gradient:()=>grad(C.main,C.deep),solid:()=>[C.main,''],apple:()=>[C.apple,'']};
    const full=fill=>{const [f,g]=(fills[fill]||fills.gradient)();return album({fill:f,defs:g});};
    // A song preview: the sheet over the page, m its material.
    function preview(m){
      const [cl,cdef]=clip(5,5,94,56,7);let defs=cdef,sheet;
      if(m==='artwork'){const [b,bd]=blur(7);defs+=bd;sheet=r(5,5,94,56,0,`fill="${C.deep}"`)+`<g ${b}><circle cx="30" cy="22" r="20" fill="${C.edge}"/><circle cx="62" cy="44" r="18" fill="${C.sun}" opacity=".85"/><circle cx="88" cy="16" r="14" fill="#4c8fa0"/></g>`+r(5,5,94,56,0,'fill="#0000002e"');}
      else if(m==='glass'){const [b,bd]=blur(2.2);defs+=bd;sheet=`<g ${b}>${r(5,5,94,56,0,A.pg)}${cover(8,7,22)}${line(35,10,30,A,1,3.4)}${rows(37,A)}</g>`+r(5,5,94,56,0,'class="glass"');}
      else sheet=r(5,5,94,56,0,`fill="${C.main}"`);
      const P=m==='glass'?A:W;
      return svg(r(0,0,104,66,0,A.pg)+`<g opacity=".35">${cover(8,7,22)}${line(35,10,30,A,1,3.4)}${rows(37,A)}</g><g ${cl}>${sheet}</g>`+r(5.25,5.25,93.5,55.5,6.75,'fill="none" stroke="#ffffff30" stroke-width=".5"')
        +r(10,10,17,4.5,2.25,P[3])+cover(11,22,12,1.5)+line(26,24,24,P,1,3)+line(26,29.5,14,P,2,2)+r(11,38,44,1.2,.6,P[3])+r(11,38,9,1.2,.6,P[1])
        +[11,22.5,34,45.5].map(x=>r(x,43,9.5,4.5,2.25,P[3])).join('')+r(66,10,25,46,3,`fill="${C.sky}"`)+`<circle cx="78.5" cy="30" r="7" fill="${C.sun}"/>`+r(66,45,25,11,0,`fill="${C.rose}" opacity=".7"`),defs);
    }
    return {
      appearance:v=>svg(win(v==='light'?L:D)),
      npLayout:v=>{const [s,d]=npPane(v);return svg(win(A,v)+s,d);},
      npBg:v=>np(v,'large'),npArtSize:v=>np('artwork',v),
      albumTint:v=>v==='off'?album({}):v==='subtle'?(()=>{const [f,g]=grad('#ef6a4f55','#ef6a4f00');return album({head:r(0,0,104,40,0,`fill="${f}"`),defs:g,artist:C.sun});})():full(settings.albumTintFill),
      albumTintFill:full,previewMaterial:preview,
    };
  })();
  // Settings window (#am-settings) and its fallback, the profile menu's mcloud submenu, are both drawn from these
  // definitions, so a feature adds its setting here (or next to its code) and nothing else:
  //   defineSetting({key, group, label, type:'toggle'|'choice', default, options:[[value,label(,colour)],…],
  //     section?, note?, help?, style?:'menu'|'segmented'|'swatches'|'tiles', apply?(value), change?(value), reload?, when?(), value?(),
  //     which?, context?, here?(), rank?, dim?(), tile?(value), tileWith?()})
  // note is one short line under the label; help, the longer story, opens from a "?" beside it. style 'tiles' draws each
  // option as a small picture, tile(value) (mini's drawings), drawn again when tileWith() changes. which: an "Apple Music or Spotify" choice, Apple's
  // way first; the window gathers them under one heading. context: where else the setting is changed (the in-place menus,
  // contextEntries: 'player', 'np', 'sidebar', 'list', 'view', 'home'); here(): whether it applies to the page shown, for
  // those menus. rank orders a pane (lower first); a section named ' ' is a card of its own without a heading. dim(): the
  // row stays, greyed and unusable, while it returns true (and leaves the in-place menus).
  // type:'custom' draws its own control: render(def) → {node, sync}, valid(value), menu() → [{name, checked(), toggle()}]
  // for the fallback submenu, wide: the control under the label.
  // The value lives in settings[key] (saved in localStorage['mcloud:settings']); a saved value is kept when its type
  // matches the default and, for a choice, it is one of the options. apply runs now and after every change, change only
  // after the user's; every change also runs applySettings, which fires 'am-settings'. reload: Spotify reloads after it
  // (strings built once). when: shown only while it returns true. value: the value in effect when it can differ.
  // label/section/note are T('Türkçe','English'). Groups are the window's panes, in this order; settingGroup adds
  // one (gap: a gap before it in the sidebar, as System Settings groups its panes).
  const settingDefs=[],settingGroups=[];
  function settingGroup(id,label,icon,gap){let g=settingGroups.find(g=>g.id===id);if(!g)settingGroups.push(g={id});Object.assign(g,{label,icon},gap===undefined?{}:{gap});return g;}
  settingGroup('general',T('Genel','General'),'gear');settingGroup('sidebar',T('Kenar Çubuğu','Sidebar'),'sidebar',true);settingGroup('player',T('Oynatıcı','Player'),'play');
  settingGroup('nowplaying',T('Şimdi Çalan','Now Playing'),'nowPlaying');settingGroup('home',T('Ana Sayfa ve Arama','Home & Search'),'home',true);settingGroup('pages',T('Albümler ve Listeler','Albums & Playlists'),'disc');
  function defineSetting(def) {
    const {key}=def,ok=v=>def.valid?def.valid(v):typeof v===typeof def.default&&(def.type!=='choice'||def.options.some(o=>o[0]===v));
    if(!ok(settings[key]))settings[key]=ok(savedSettings[key])?savedSettings[key]:def.default;
    if(!settingGroups.some(g=>g.id===def.group))settingGroup(def.group,def.group,'gear');
    const i=settingDefs.findIndex(d=>d.key===key);if(i<0)settingDefs.push(def);else settingDefs[i]=def;
    try{def.apply?.(settings[key]);}catch(e){console.warn('[AppleMusicMac] Setting',key,e);}
    return def;
  }
  function setSetting(key,value) {
    const def=settingDefs.find(d=>d.key===key);if(settings[key]===value&&!def?.value)return;
    settings[key]=value;saveSettings();
    try{def?.apply?.(value);}catch(e){console.warn('[AppleMusicMac] Setting',key,e);}
    applySettings();def?.change?.(value);if(def?.reload)location.reload();
  }
  function setAccent(key){setSetting('accent',key);}
  defineSetting({key:'lang',group:'general',section:' ',label:T('Dil','Language'),type:'choice',default:'auto',reload:true,
    options:[['auto',T('Spotify ile aynı','Same as Spotify')],['en','English'],['tr','Türkçe']],note:T('Değişince Spotify yeniden yüklenir.','Spotify reloads when this changes.')});
  defineSetting({key:'accent',group:'general',rank:-2,label:T('Vurgu rengi','Accent colour'),type:'choice',default:'red',style:'swatches',options:Object.entries(accents).map(([key,[label,color,,swatch]])=>[key,label,swatch||color])});
  // The value shown is the mode in effect: reduced transparency in the OS keeps Eco whatever is picked.
  defineSetting({key:'glass',group:'general',rank:-1,label:T('Cam efekti','Glass effect'),type:'choice',default:'balanced',style:'segmented',
    options:[['full',T('Tam','Full')],['balanced',T('Dengeli','Balanced')],['light',T('Hafif','Light')],['eco',T('Eko','Eco')]],value:()=>reducedTransparency.matches?'eco':settings.optimized?'light':settings.glass,dim:()=>!!settings.optimized,
    note:T('Hafif camı korur ama daha az çizer; Eko camı kapatır.','Light keeps the glass but draws less of it; Eco turns it off.'),
    change:v=>{if(v!=='eco'&&reducedTransparency.matches)notify(T('Sistem ayarlarında saydamlık kapalı olduğu için cam efekti açılamıyor.','Transparency is reduced in your system settings, so the glass effect stays off.'));}});
  // Reduce motion (#217): scrolling titles stand still (ellipsized), the progress bar moves once a second, panes and
  // sheets switch without sliding, as with the system's Reduce Motion (which keeps it on whatever is picked).
  const motionReduced=()=>!!(settings.reduceMotion||settings.optimized),marquees=new Set();
  const syncMotion=()=>{document.body.classList.toggle('am-reduce-motion',motionReduced());marquees.forEach(fit=>fit());};
  // Optimized mode (#217): one switch for less CPU and GPU that keeps the look, Light glass and Reduce motion together;
  // the two rows show what it holds, dimmed, and keep their own value for when it is turned off.
  defineSetting({key:'optimized',group:'general',rank:-1.5,label:T('Optimize mod','Optimized mode'),type:'toggle',default:false,
    note:T('Hafif cam ve hareketsiz başlıklar: daha az işlemci ve ekran kartı.','Light glass and still titles, for less CPU and GPU.'),apply:syncMotion});
  defineSetting({key:'reduceMotion',group:'general',rank:-.5,label:T('Hareketi azalt','Reduce motion'),type:'toggle',default:false,
    value:()=>reducedMotionQuery.matches||motionReduced(),dim:()=>reducedMotionQuery.matches||!!settings.optimized,note:T('Kayan başlıklar ve geçişler durur, işlemci daha az çalışır.','Titles stop scrolling and transitions switch at once, for less CPU.'),
    apply:syncMotion});
  defineSetting({key:'artwork',group:'player',rank:0,label:T('Albüm kapağı','Artwork'),type:'toggle',default:true,context:['player']});
  defineSetting({key:'liquid',group:'player',rank:1,label:'Liquid Glass',note:T('Kapalıyken oynatıcı düz buzlu cam olur.','Off, the player is plain frosted glass.'),type:'toggle',default:true,context:['player']});
  // Apple Music opens the song's menu wherever the player is right-clicked, and its title and artist — album line ask
  // where to go; Spotify opens it over the song only and links each name (issue #85). Spotify's is the default.
  defineSetting({key:'playerMenu',group:'player',label:T('Oynatıcıda sağ tık','Right-click on the player'),type:'choice',style:'segmented',default:'track',which:true,
    options:[['apple',T('Her yerde','Anywhere')],['track',T('Şarkının üstünde','On the song')]]});
  defineSetting({key:'lcdLinks',group:'player',label:T('Şarkı adına tıklama','Clicking the song title'),type:'choice',style:'segmented',default:'spotify',which:true,
    options:[['apple',T('Nereye gideceğini sorar','Asks where to go')],['spotify',T('Sayfayı açar','Opens the page')]],
    apply:v=>document.body.classList.toggle('am-lcd-links',v==='spotify'),change:()=>syncPlayer()});
  defineSetting({key:'numbers',group:'pages',section:T('Parça listeleri','Track lists'),rank:4,label:T('Çalma listelerinde numaralar','Numbers in playlists'),type:'toggle',default:true,context:['list'],here:()=>/^\/(playlist|collection)\//.test(routePath())});
  defineSetting({key:'tracklistHeader',group:'pages',section:T('Parça listeleri','Track lists'),rank:5,label:T('Sütun başlıkları','Column headings'),note:T('#, Başlık, Albüm, Eklenme ve süre satırı.','The #, Title, Album, Date added and time row.'),type:'toggle',default:true,context:['list','view'],apply:v=>document.body.classList.toggle('am-no-tracklist-header',!v)});
  // Appearance (issue #74): dark or light (Apple Music's light appearance); no "follow the system" choice (#179), a saved
  // 'system' becomes the mode the OS shows at that moment. user.css keeps every colour
  // in --am-* tokens; light mode is body.am-light (and :root.am-light) swapping their values. The glass filters carry
  // their tone in SVG, so light mode adds one colour step to each (applyGlassScheme). As in Music, the artist page keeps
  // its dark artist colour in light mode (body.am-artist-stays-dark), only the glass around it turns light.
  const appearanceModes=['dark','light'];
  if(typeof settings.appearance!=='string')try{const saved=JSON.parse(localStorage.getItem('mcloud:settings')||'{}').appearance;settings.appearance=typeof saved==='string'?saved:'dark';}catch{settings.appearance='dark';}
  if(settings.appearance==='system')settings.appearance=matchMedia('(prefers-color-scheme: light)').matches?'light':'dark';
  const isLight=()=>settings.appearance==='light';
  // Light accents: Music's own KeyColor for red (its asset catalog: #fa233b in light, #fa2d48 in dark), the others
  // NSColor's system colours resolved under aqua on macOS 27; Spotify green from its light Encore sets.
  const lightAccents={red:'#fa233b',pink:'#ff2d55',orange:'#ff8d28',yellow:'#ffcc00',green:'#34c759',teal:'#00c3d0',blue:'#0088ff',purple:'#cb30e0',spotify:'#169f47',mono:'#000000'};
  // Glass tones by luminance (0, 32, … 255 -> output), research/issue74: Music's own window launched light and focused
  // (2x captures). The play bar 108 + .56 L (over flat tiles L131 -> 183, L139 -> 186, over white 249-253, over its dark
  // artist page ~110); a song's menu 170 + .34 L (over white 253, over its queue panel 240, darker artwork 197-218).
  // Light mode maps each filter's dark tone onto these.
  const lightTones={glass:[108,126,144,162,180,197,215,233,251],menu:[170,181,192,203,214,225,236,246,253]};
  // The hairline round the glass in light mode (research b8: Music's own window light and focused, 2x, over white and a
  // brown artist page): all the way round, at the round ends 255 -> 190, 114 -> 56, 87 -> 40, 26 -> 8 (the dark line
  // takes white to 123: too dark on white, and it fades out along the top and bottom) and about a third of that along
  // the top and bottom (255 -> 235, 87 -> 71). The table, L*(.2 + .5*L^.8), gives that at the buttons' weight (.85).
  // The light inside the top and bottom edge already matches Music's (over the brown page +11/+32 against +15/+29).
  // Music's light glass keeps more of a coloured page's colour than the dark tone mapped onto the light one: over 13 flat
  // pages (research b8: BtnLab forced light, equal to Music's button on white and brown) green 60,180,90 -> 88,228,123
  // where the mapped tone gave 119,238,137. A saturation step after the table (a colour step folded into the same pass:
  // render passes per frame unchanged) fits the faces of the button and the player to 5.0 per channel instead of 8.3;
  // greys are unchanged.
  const lightGlassSaturate='1.35';
  const lightRim={top:.32,table:Array.from({length:33},(_,k)=>{const L=k/32;return (L*(.2+.5*L**.8)).toFixed(4);}).join(' ')};
  const darkTones={glass:[32,36,45,56,65,71,78,86,90,96,102,109,116,120,122,125,130,135,141,147,152,156,156,157,161,167,170,170,174,178,179,181,185]};
  // A table that takes the dark tone's output to the light tone's at the same luminance (per channel, after the filter):
  // out = light(dark⁻¹(in)), straight lines past either end.
  const schemeTable=(dark,light)=>{
    const at=(t,L)=>{const x=L/255*(t.length-1),i=Math.min(t.length-2,Math.max(0,Math.floor(x)));return t[i]+(t[i+1]-t[i])*(x-i);};
    const d=dark.map((v,i)=>Math.max(...dark.slice(0,i+1))),lo=d[0],hi=d[d.length-1],slope=(at(light,255)-at(light,0))/(hi-lo);
    return Array.from({length:33},(_,k)=>{const y=k/32*255;let out;
      if(y<=lo)out=at(light,0)-(lo-y)*slope;else if(y>=hi)out=at(light,255)+(y-hi)*slope;
      else{let i=0;while(i<d.length-2&&y>d[i+1])i++;const L=(i+(d[i+1]>d[i]?(y-d[i])/(d[i+1]-d[i]):0))/(d.length-1)*255;out=at(light,L);}
      return (Math.min(255,Math.max(0,out))/255).toFixed(4);}).join(' ');
  };
  // Live search results: one level by luminance plus some of the colour (user.css blurs first), as in dark.
  const lightSearchTone=t=>{const k=[.2126,.7152,.0722],a=t[0]/255,b=(t[t.length-1]-t[0])/255,g=.6;return [0,1,2].map(c=>k.map((v,j)=>((j===c?g:0)+(b-g)*v).toFixed(4)).join(' ')+' 0 '+a.toFixed(4)).join(' ')+' 0 0 0 1 0';};
  function applyGlassScheme(){
    const light=isLight();
    const tables={glass:light&&schemeTable(darkTones.glass,lightTones.glass)};
    const mode=light?'light':'dark';
    for(const f of document.querySelectorAll('filter[id^="am-menu-glass-"]')){
      if(f.dataset.amTone===mode)continue;f.dataset.amTone=mode;
      f.querySelectorAll(':scope > [data-am-tone],:scope > [data-am-scheme]').forEach(n=>n.remove());
      f.insertAdjacentHTML('beforeend',menuToneMarkup(light?lightTones.menu.map((t,i)=>[Math.min(255,i*32),t]):menuTonePoints));
    }
    for(const f of document.querySelectorAll('filter[id^="am-glass-toast"],filter#am-glass-chevron,filter#am-glass-arrow,filter[id^="am-tglass-"][id$="-tone"],filter[id^="am-tglass-"][id$="-lite"]')){
      const table=tables.glass;let step=f.querySelector(':scope > [data-am-scheme]');
      if(!table){f.querySelectorAll(':scope > [data-am-scheme]').forEach(n=>n.remove());continue;}
      if(!step){const ns='http://www.w3.org/2000/svg';step=document.createElementNS(ns,'feComponentTransfer');step.setAttribute('data-am-scheme','');
        for(const c of 'RGB'){const fn=document.createElementNS(ns,'feFunc'+c);fn.setAttribute('type','table');step.append(fn);}
        const sat=document.createElementNS(ns,'feColorMatrix');sat.setAttribute('type','saturate');sat.setAttribute('values',lightGlassSaturate);sat.setAttribute('data-am-scheme','');f.append(step,sat);}
      for(const fn of step.children)if(fn.getAttribute('tableValues')!==table)fn.setAttribute('tableValues',table);
    }
    for(const t of document.querySelectorAll('[data-am-rim]'))for(const fn of t.children){
      fn.dataset.amDark??=fn.getAttribute('tableValues');const v=light?lightRim.table:fn.dataset.amDark;if(fn.getAttribute('tableValues')!==v)fn.setAttribute('tableValues',v);}
    const search=document.querySelector('#am-search-glass feColorMatrix');
    if(search){search.dataset.amDark??=search.getAttribute('values');search.setAttribute('values',light?lightSearchTone(lightTones.menu):search.dataset.amDark);}
  }
  let appearanceLight=null;
  function applyAppearance(){
    const light=isLight(),root=document.documentElement;
    root.classList.toggle('am-light',light);document.body.classList.toggle('am-light',light);
    document.body.classList.toggle('am-artist-stays-dark',light);
    const [,dark,darkFocus]=accents[settings.accent]||accents.red,accent=light?lightAccents[settings.accent]||lightAccents.red:dark;
    root.style.setProperty('--am-accent',accent);root.style.setProperty('--am-accent-focus',light?`color-mix(in srgb,${accent} 86%,#000)`:darkFocus);
    applyGlassScheme();
    if(appearanceLight!==null&&appearanceLight!==light)document.dispatchEvent(new Event('am-appearance'));
    appearanceLight=light;
  }
  // applySettings (accent, glass) runs first and announces itself; the light accent then replaces the dark one.
  document.addEventListener('am-settings',applyAppearance);
  applyAppearance();
  function setAppearance(key,value){settings[key]=value;saveSettings();applyAppearance();}
  const appearanceLabels=()=>({appearance:[T('Görünüm','Appearance'),{dark:T('Koyu','Dark'),light:T('Açık','Light')}]});
  function spotifyImage(source='') {
    if(source.startsWith('spotify:image:')) source='https://i.scdn.co/image/'+source.slice(14);
    if(source.startsWith('spotify:mosaic:')) source='https://mosaic.scdn.co/300/'+source.slice(15).replaceAll(':','');
    return /^(https:|spotify:|data:image\/)/.test(source)?source:'';
  }
  const formatTime=ms=>{const s=Math.max(0,Math.floor(ms/1000));return Math.floor(s/60)+':'+String(s%60).padStart(2,'0');};
  // Windows draws its caption buttons over the top-right corner of the window (.am-windows), unless the traffic lights
  // below replace them.
  const onWindows=/Windows/.test(navigator.userAgent);
  document.body.classList.toggle('am-windows',onWindows);
  // macOS draws the sidebar in SF, which user.css sets at Music's weights there (.am-mac).
  document.body.classList.toggle('am-mac',/Mac OS X|Macintosh/.test(navigator.userAgent));
  // macOS traffic lights instead of Windows' minimise/maximise/close (#200, settings.windowButtons; Windows only, so
  // nothing changes on macOS, where Spotify draws the real ones). Spotify's native shell draws its caption buttons and the
  // app menu's "…" over the page. DesktopUpdateUi hides them (setButtonsVisibility, which Spotify itself calls around its
  // cinema view) and sets the height of the strip they sit in (updateTitlebarHeight; hidden, the 64px strip still takes
  // the clicks under it, so it goes to 1px). Both calls are wrapped on the client's prototype, so Spotify's own (cinema
  // view, zoom, start-up) keep them hidden; its last height is kept to give back. DesktopWindowState, which Spotify uses
  // for the mini player (FocusMainWindowAPI._windowStateClient), minimises, maximises, hides to tray (state 4, when
  // SettingsAPI.startupBehaviour.closeToTray is enabled) and closes the window. The discs
  // are macOS 27's, read off AppKit's own buttons drawn offscreen at 2x: 14px, 23px apart, centred 32px down and 26px in,
  // where Spotify puts them on macOS.
  const trafficApi=()=>{const P=S.Platform||{};return {win:P.FocusMainWindowAPI?._windowStateClient,ui:P.ControlMessageAPI?._updateUiClient||P.NativeAPI?._updateUiClient||P.UpdateAPI?._updateUiClient};};
  let trafficOn=false,drawnBox=null,trafficBox=null,trafficTries=0,trafficMax=false,captionHeight=64,captionPatched=false;
  function syncCaption() {
    const {ui}=trafficApi(),p=ui&&Object.getPrototypeOf(ui);if(!p?.setButtonsVisibility||!p.updateTitlebarHeight)return;
    if(!captionPatched){captionPatched=true;const show=p.setButtonsVisibility,height=p.updateTitlebarHeight;
      p.setButtonsVisibility=function(req,...rest){return show.call(this,trafficOn?{...req,showButtons:false}:req,...rest);};
      p.updateTitlebarHeight=function(req,...rest){if(req?.height>1)captionHeight=req.height;return height.call(this,trafficOn?{...req,height:1}:req,...rest);};}
    try{ui.updateTitlebarHeight({height:trafficOn?1:captionHeight})?.catch?.(()=>{});ui.setButtonsVisibility({showButtons:!trafficOn})?.catch?.(()=>{});}catch{}
    try{trafficOn?localStorage.setItem('mcloud:caption-hidden','1'):localStorage.removeItem('mcloud:caption-hidden');}catch{}
  }
  async function trafficAction(kind,event) {
    const {win}=trafficApi();
    try{
      if(kind==='close'){let tray=false;try{tray=!!(await S.Platform?.SettingsAPI?.startupBehaviour?.closeToTray?.getValue?.());}catch{}
        return win?(tray?await win.setWindowState({state:4}):await win.closeWindow({})):window.close();}
      if(kind==='minimize')return await win?.setWindowState({state:3});
      // Green maximises, as Windows' own button (Alt: full screen, as macOS's Option swaps the two). In full screen it leaves.
      if(document.fullscreenElement)return await document.exitFullscreen();
      if(event.altKey)return await document.documentElement.requestFullscreen();
      const max=(await win?.getWindowState({}))?.state===2;await win?.setWindowState({state:max?1:2});trafficState(!max);
    }catch(e){console.warn('[AppleMusicMac] Window',kind,e);}
  }
  function trafficState(max){trafficMax=max;const full=!!document.fullscreenElement;trafficBox?.classList.toggle('am-traffic-max',max||full);drawnBox?.classList.toggle('am-caption-max',max||full);}
  // Both kinds of buttons hide in full screen until the pointer reaches them (#266), as macOS's do.
  function trafficFull() {const full=!!document.fullscreenElement;trafficBox?.classList.toggle('am-traffic-fs',full);drawnBox?.classList.toggle('am-caption-fs',full);trafficState(trafficMax);}
  let trafficWatched=false;
  function trafficWatch() {
    if(trafficWatched)return;trafficWatched=true;let resize=0;
    document.addEventListener('fullscreenchange',()=>{trafficFull();if(trafficOn)syncCaption();});
    addEventListener('resize',()=>{clearTimeout(resize);resize=setTimeout(()=>trafficOn&&syncCaption(),300);});
  }
  // settings.windowButtons 'mcloud' (option C of 15 Nov): Spotify's strip hidden as for the lights, and Windows 11's
  // minimise/maximise/close drawn by the theme (Segoe Fluent's 10px glyphs, close hovers #c42b1c), in a capsule where
  // the native ones sit or flush in the corner (settings.captionShape). Spotify gives no call that opens its app menu, so
  // "…" opens ours instead.
  function drawnBuild() {
    const box=el('div','');box.id='am-caption';box.setAttribute('role','group');box.setAttribute('aria-label',T('Pencere','Window'));
    const more=el('button','am-caption-more');more.type='button';more.setAttribute('aria-label',T('Menü','Menu'));
    more.innerHTML='<svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="3.5" cy="8" r="1.1"/><circle cx="8" cy="8" r="1.1"/><circle cx="12.5" cy="8" r="1.1"/></svg>';
    more.addEventListener('click',()=>togglePopover(more,captionMenu));
    const strip=el('div','am-caption-strip');
    const glyphs={minimize:'<path d="M0.5 5.5h10"/>',zoom:'<rect class="am-caption-out" x="0.5" y="0.5" width="10" height="10" rx="1.5"/><g class="am-caption-in"><rect x="0.5" y="2.5" width="8" height="8" rx="1.2"/><path d="M2.6 0.5h6.4a1.5 1.5 0 0 1 1.5 1.5v6.4"/></g>',close:'<path d="M0.8 0.8l9.4 9.4M10.2 0.8l-9.4 9.4"/>'};
    for(const [kind,label] of [['minimize',T('Küçült','Minimise')],['zoom',T('Büyüt','Maximise')],['close',T('Kapat','Close')]]){
      const b=el('button','am-caption-'+kind);b.type='button';b.tabIndex=-1;b.setAttribute('aria-label',label);
      b.innerHTML=`<svg viewBox="0 0 11 11" aria-hidden="true">${glyphs[kind]}</svg>`;b.addEventListener('click',event=>trafficAction(kind,event));strip.append(b);
    }
    box.append(more,strip);
    const focus=()=>box.classList.toggle('am-caption-inactive',!document.hasFocus());addEventListener('focus',focus);addEventListener('blur',focus);focus();
    trafficApi().win?.subscribeWindowState?.({},s=>trafficState(s?.state===2));
    trafficApi().win?.getWindowState?.({})?.then?.(s=>trafficState(s?.state===2),()=>{});
    return box;
  }
  function captionMenu() {
    const apps=S.Config?.custom_apps||[];
    return [
      {label:T('Ayarlar','Settings'),action:()=>go('/preferences')},
      {label:T('mcloud Ayarları','mcloud Settings'),action:()=>openSettings()},
      ...(apps.includes('marketplace')?[{label:'Marketplace',action:()=>go('/marketplace')}]:[]),
      '-',
      {label:T('Yeniden Yükle','Reload'),action:()=>location.reload()},
      {label:T('Kapat','Close'),action:()=>trafficAction('close',{})},
    ];
  }
  function trafficBuild() {
    const box=el('div','');box.id='am-traffic';box.setAttribute('role','group');box.setAttribute('aria-label',T('Pencere','Window'));
    const glyphs={close:'<path d="M4.6 4.6l4.8 4.8M9.4 4.6l-4.8 4.8" stroke-width="1.6"/>',minimize:'<path d="M4.1 7h5.8" stroke-width="1.6"/>',
      zoom:'<path class="am-traffic-out" d="M4.2 4.2h4.5L4.2 8.7zM9.8 9.8H5.3l4.5-4.5z"/><path class="am-traffic-in" d="M6.3 2.9v3.4H2.9zM7.7 11.1V7.7h3.4z"/>'};
    for(const [kind,label] of [['close',T('Kapat','Close')],['minimize',T('Küçült','Minimise')],['zoom',T('Büyüt','Maximise')]]){
      const b=el('button','am-traffic-'+kind);b.type='button';b.tabIndex=-1;b.setAttribute('aria-label',label);
      b.innerHTML=`<svg viewBox="0 0 14 14" aria-hidden="true">${glyphs[kind]}</svg>`;b.addEventListener('click',event=>trafficAction(kind,event));box.append(b);
    }
    // As on macOS: grey while the window is in the background.
    const focus=()=>box.classList.toggle('am-traffic-inactive',!document.hasFocus());
    addEventListener('focus',focus);addEventListener('blur',focus);focus();
    trafficApi().win?.subscribeWindowState?.({},s=>trafficState(s?.state===2));
    return box;
  }
  function trafficSync() {
    if(!onWindows)return;
    const side=settings.windowButtons,lights=side==='left'||side==='right',drawn=side==='mcloud',want=lights||drawn,{win,ui}=trafficApi();
    // Spicetify resolves Spotify's APIs a moment after the theme starts.
    if(want&&!(win&&ui)){if(trafficTries++<20)setTimeout(trafficSync,500);return;}
    const was=trafficOn;let hidden=false;try{hidden=!!localStorage.getItem('mcloud:caption-hidden');}catch{}
    trafficOn=want;
    document.body.classList.toggle('am-traffic',lights);document.body.classList.toggle('am-traffic-right',side==='right');document.body.classList.toggle('am-caption-drawn',drawn);
    // On the left nothing covers the top-right corner any more; on the right the lights do, in less room.
    document.body.classList.toggle('am-windows',!lights||side==='right');
    if(lights){trafficBox||=trafficBuild();trafficBox.dataset.side=side;if(!trafficBox.isConnected)document.body.append(trafficBox);}
    else trafficBox?.remove();
    if(drawn){drawnBox||=drawnBuild();if(!drawnBox.isConnected)document.body.append(drawnBox);}else drawnBox?.remove();
    if(want){trafficWatch();trafficFull();}
    if(want||was||hidden)syncCaption();
    // Spotify sets its strip again while it starts (and on a zoom); the wrapper catches what goes through it.
    if(want&&!was)for(const ms of [1000,2000,4000,8000])setTimeout(()=>trafficOn&&syncCaption(),ms);
  }
  defineSetting({key:'windowButtons',group:'general',section:T('Pencere','Window'),label:T('Pencere düğmeleri','Window buttons'),type:'choice',style:'segmented',default:'windows',
    options:[['windows','Windows'],['mcloud',T('Windows, mcloud','Windows, mcloud')],['left',T('macOS, solda','macOS, left')],['right',T('macOS, sağda','macOS, right')]],
    note:T('Küçült, büyüt ve kapat; Alt ile yeşil tam ekran yapar.','Minimise, maximise and close; Alt-click green for full screen.'),
    hidden:!onWindows,apply:()=>trafficSync()});
  // The backing behind Spotify's own caption glyphs and "…" (user.css body.am-windows): frosted (body ::before/::after,
  // light mode only) or the toolbar's Liquid Glass in a dark tint (syncCaptionGlass, below), in both modes.
  defineSetting({key:'captionGlass',group:'general',section:T('Pencere','Window'),label:T('Pencere düğmelerinin zemini','Window buttons backing'),type:'choice',style:'segmented',default:'frosted',
    options:[['frosted',T('Buzlu','Frosted')],['liquid','Liquid Glass']],dim:()=>!['windows','mcloud'].includes(settings.windowButtons)||settings.windowButtons==='mcloud'&&settings.captionShape==='flush',hidden:!onWindows});
  defineSetting({key:'captionShape',group:'general',section:T('Pencere','Window'),label:T('mcloud düğmelerinin biçimi','mcloud buttons shape'),type:'choice',style:'segmented',default:'capsule',
    options:[['capsule',T('Kapsül','Capsule')],['flush',T('Köşede','In the corner')]],dim:()=>settings.windowButtons!=='mcloud',hidden:!onWindows,
    apply:v=>document.body.classList.toggle('am-caption-flush',v==='flush')});
  // A control clicked with the mouse keeps focus, and Chromium draws its :focus-visible ring once any key is pressed
  // (Space for play/pause). Focus that arrives without a key since the last pointer press gets .am-mouse-focus, which
  // hides the ring; text fields keep theirs.
  let keyFocus=false;
  document.addEventListener('pointerdown',()=>{keyFocus=false;},true);
  document.addEventListener('keydown',()=>{keyFocus=true;},true);
  document.addEventListener('focusin',event=>{const t=event.target;if(t instanceof Element&&t.closest('[id^="am-"],#global-nav-bar')&&!t.matches('input:not([type=range]),textarea'))t.classList.toggle('am-mouse-focus',!keyFocus);},true);
  let main, root, nativeNav, currentMode = 'native';
  // React rebuilds a pane's class when its state changes (the right sidebar's with every panel opened or closed), which
  // drops ours, and Spotify can mount a pane after the others. Each pane keeps its class through a class observer,
  // which runs before paint; new layout children are bound from scheduleReconcile.
  const paneBindings = {'left-sidebar':'am-native-sidebar','right-sidebar':'am-native-right','now-playing-bar':'am-native-player'};
  const paneClass = new WeakMap();
  const paneObserver = new MutationObserver(() => {
    bindPanes();
    // classList.add writes the attribute even when the class is there, which would call this again.
    if (friendPane && document.body.classList.contains('am-panel-open') && !friendPane.classList.contains('am-native-panel-open')) friendPane.classList.add('am-native-panel-open');
  });
  function bindPanes() {
    for (const n of main.parentElement.children) {
      if (n === main) continue;
      if (!paneClass.has(n)) {
        if (!n.childElementCount || n.querySelector(':scope > .notistack-SnackbarContainer')) snackbars.observe(n, { childList: true });
        paneClass.set(n, paneBindings[getComputedStyle(n).gridArea.split('/')[0].trim()] || '');
        paneObserver.observe(n, { attributes: true, attributeFilter: ['class'] });
      }
      const name = paneClass.get(n);
      if (name && !n.classList.contains(name)) n.classList.add(name);
    }
  }
  function bindLayout() {
    root = document.querySelector('.Root');
    if (!root) return false;
    // Bind only the outer layout panes. Overlay grids can span the same named
    // areas, so classifying every descendant incorrectly hides page content.
    main = root.querySelector('.am-native-main,.BPRPH_jrStQIw2m2qfDl');
    if (!main) {
      for (const n of root.querySelectorAll('div')) {
        if (getComputedStyle(n).containerName.split(' ').includes('main-view-grid-area')) { main=n; break; }
      }
    }
    if (!main) return false;
    main.classList.add('am-native-main');
    main.parentElement.classList.add('am-layout');
    bindPanes();
    nativeNav = document.getElementById('global-nav-bar');
    nativeNav?.classList.add('am-native-global');
    legacyObserver.disconnect();legacyObserver.observe(main,legacyWatch);
    tagLegacyDom();
    return true;
  }
  // Spotify 1.3.6.19xx renders the track lists, Home's cards and Browse all with hashed CSS-module class names where
  // the readable main-trackList-…, main-card-… and main-gridContainer-… ones used to be, which the theme's rules are
  // written against (#109). The new nodes get those names back; older builds carry them already, so each pass does
  // nothing there. React rewrites a class it owns, so rows and cards are tagged again as they are added.
  let legacyFrame=0,duoReady=false,mixReady=false;
  const legacyRoots=new Set(),legacyRows=new WeakSet();
  // Selecting a row rewrites its class too, so a row whose aria-selected changed is tagged again.
  const legacyWatch={childList:true,subtree:true,attributes:true,attributeFilter:['aria-selected']};
  let legacyClassWatch=false;
  const tag=(node,...names)=>{if(node)for(const name of names)if(!node.classList.contains(name))node.classList.add(name);};
  const legacyObserver=new MutationObserver(records=>{
    const early=[];
    for(const record of records){
      // A class rewrite only matters inside a track row (on a hashed build, below); the row is tagged again.
      if(record.type==='attributes'){if(record.attributeName!=='class')legacyRoots.add(record.target);else{const row=record.target.closest?.('[role="row"]');if(row)legacyRoots.add(row);}}
      else for(const node of record.addedNodes)if(node.nodeType===1){
        legacyRoots.add(node);
        if(mixReady&&settings.mixCovers!=='spotify')for(const img of node.matches(mixImages)?[node]:node.querySelectorAll(mixImages))if(mixCovers.has(img.getAttribute('src')))early.push(img);
      }
    }
    // A mix seen before is drawn as its image is added, before the first paint: waiting for the image's load showed
    // Spotify's cover for ~140ms each time Home came back (measured in the client). The corners are all read before any
    // box is written, so the new page's style is worked out once, not once per cover.
    if(early.length){const radii=early.map(img=>getComputedStyle(img).borderRadius);early.forEach((img,i)=>markMix(img,radii[i]));}
    if(legacyFrame||!legacyRoots.size)return;
    legacyFrame=requestAnimationFrame(()=>{legacyFrame=0;const roots=[...legacyRoots];legacyRoots.clear();tagLegacyDom(roots);});
  });
  function tagLegacyDom(roots) {
    const scope=roots?.length?roots:[main];if(!main)return;
    for(const root of scope){
      if(!(root instanceof Element)||!root.isConnected||!main.contains(root)&&root!==main)continue;
      const tagged='[role="grid"],[role="row"],[role="list"],.main-gridContainer-gridContainer,section.Shelf,[data-testid="component-shelf"],[data-testid="shortcut-background"]';
      const nodes=root.matches(tagged)?[root]:[];
      nodes.push(...root.querySelectorAll(tagged));
      for(const node of nodes){
        if(node.matches('[data-testid="shortcut-background"]'))tagShortcut(node);
        else if(node.matches('[role="grid"]')){tagTrackList(node);tagRelease(node);compactRows(node);}
        else if(node.matches('[role="row"]')){tagTrackRow(node);featRow(node);}
        else if(node.matches('[role="list"],.main-gridContainer-gridContainer'))tagGenreList(node);
        else if(!node.hasAttribute('data-shelf'))node.setAttribute('data-shelf','');
      }
      // Browse all's tiles arrive one by one after the empty list; a list's header and a row's cells can land after theirs.
      const list=root.closest('[role="list"],.main-gridContainer-gridContainer');if(list)tagGenreList(list);
      const grid=root.closest('[role="grid"]');if(grid){tagTrackList(grid);tagRelease(grid);compactRows(grid);}
      const row=root.closest('[role="row"]');if(row){tagTrackRow(row);featRow(row);}
      root.closest('section.Shelf,[data-testid="component-shelf"]')?.setAttribute('data-shelf','');
      tagChevrons(root);
    }
  }
  // Home's shortcuts at the top (#125): each shortcut (the box around its draggable, which holds the click layer) and
  // their grid, found by data-testid as their class names are only Spicetify's css-map's. Attributes, not classes:
  // React rewrites the classes it owns.
  function tagShortcut(layer) {
    const shortcut=layer.closest('[draggable="true"]')?.parentElement;if(!shortcut||shortcut.hasAttribute('data-am-shortcut'))return;
    shortcut.setAttribute('data-am-shortcut','');shortcut.parentElement?.setAttribute('data-am-shortcuts','');
  }
  // Spotify's carousel arrows (shelves, chip rows) are a pair of icon-only aria-hidden divs in an overlay, with hashed
  // class names; user.css draws them as the cards' frosted buttons through the variables Spotify's own rule reads.
  function tagChevrons(root) {
    for(const icon of root.querySelectorAll('div[aria-hidden="true"]:not(.am-chevron) > svg[data-encore-id="icon"]:only-child')){
      const pair=icon.parentElement.parentElement;
      if(pair?.children.length===2&&[...pair.children].every(c=>c.matches('div[aria-hidden="true"]')&&c.childElementCount===1&&c.firstElementChild.matches('svg[data-encore-id="icon"]')))
        for(const c of pair.children)c.classList.add('am-chevron');
    }
  }
  // Apple centres a carousel's arrows on its covers, not on the whole card (cover, title and subtitle). The covers' middle
  // is read when the pointer comes over a shelf, the only time its arrows show, and written only when it changed. A shelf
  // of the theme's without covers (Top Songs) takes its row's middle.
  document.addEventListener('pointerover',event=>{
    const own=event.target.closest?.(':is(#am-artist,#am-search) .am-shelf');
    const shelf=own?null:event.target.closest?.('.am-native-main [data-shelf]'),pair=own||shelf?.querySelector('.am-chevron')?.parentElement;
    const cover=own?own.querySelector('.am-card-art')||own.querySelector('.am-shelf-track'):pair&&shelf.querySelector('[data-encore-id="card"] img');if(!cover)return;
    const box=cover.getBoundingClientRect(),y=Math.round(box.top-pair.getBoundingClientRect().top+box.height/2)+'px';
    if(box.height&&pair.style.getPropertyValue('--am-chev-y')!==y)pair.style.setProperty('--am-chev-y',y);
  },{passive:true});
  // Compact album rows (#175): Music's are ~48px where Spotify's are 56 (measured on the reporter's two captures, row
  // pitch against the same title's width). Spotify fixes that height in its code: the grid's --row-height, and the list's
  // height, the drawn rows' offset and its skeleton layers as index × 56 in inline styles. On an album of up to 50 rows
  // each of those is mirrored at 48/56 into a custom property user.css applies (only with "Artist only on guest tracks"),
  // rewritten as Spotify changes them, before the frame is painted. Measured in the client (1.3.10): albums of 13 to 50
  // tracks scroll with every row filled; at 100 Spotify fetches the tracks in windows by its own 56px arithmetic and the
  // lower rows stayed skeletons, so longer albums keep 56px, as does Spotify's own Compact view (32px).
  // An artist's discography in list view (#230): each release is a header (cover, title, year, buttons) over its track
  // list, with no test id of its own; the release is marked data-am-release and its header data-am-release-head, so
  // the album page's rules and logic take them (user.css, cleanRows, featRow, compactRows).
  function tagRelease(grid) {
    if(!discographyId()||!grid.closest('.am-native-main [data-testid="artist-page"]'))return;
    for(let block=grid.parentElement,i=0;block&&i<6;block=block.parentElement,i++){
      const head=[...block.children].find(child=>!child.contains(grid)&&child.querySelector('[data-testid="release-date"]'));
      if(!head)continue;
      if(!block.hasAttribute('data-am-release')){block.setAttribute('data-am-release','');head.setAttribute('data-am-release-head','');}
      return;
    }
  }
  const compactGrids=new WeakSet();
  function compactRows(grid) {
    if(compactGrids.has(grid)||!grid.closest('[data-testid="album-page"],[data-am-release]'))return;compactGrids.add(grid);
    const set=(node,name,value)=>{if(node.style.getPropertyValue(name)!==value)node.style.setProperty(name,value);};
    const px=value=>`${Math.round(parseFloat(value)*48/56*100)/100}px`;
    // The grid is marked only once the list's height and the rows' offset are found and mirrored: were Spotify to place
    // its rows another way, 48px rows at its 56px offsets would overlap, so the list keeps Spotify's own height instead.
    const sync=()=>{
      let on=grid.style.getPropertyValue('--row-height').trim()==='56px'&&+grid.getAttribute('aria-rowcount')<=51;
      const box=on&&[...grid.children].find(node=>/^[\d.]+px$/.test(node.style.height));
      if(box){
        let shifted=false;set(box,'--am-rows-h',px(box.style.height));tag(box,'am-rows-h');
        for(const node of box.children){
          const shift=/^translateY\(([-\d.]+)px\)$/.exec(node.style.transform),fill=/^calc\(100% ([-+]) ([\d.]+)px\)$/.exec(node.style.height);
          if(shift){shifted=true;set(node,'--am-rows-y',px(shift[1]));tag(node,'am-rows-y');}
          else if(fill||/^[\d.]+px$/.test(node.style.height)){set(node,'--am-rows-h',fill?`calc(100% ${fill[1]} ${px(fill[2])})`:px(node.style.height));tag(node,'am-rows-h');}
        }
        on=shifted;
      }else on=false;
      if(grid.classList.contains('am-rows-compact')!==on)grid.classList.toggle('am-rows-compact',on);
    };
    sync();new MutationObserver(sync).observe(grid,{subtree:true,childList:true,attributes:true,attributeFilter:['style','aria-rowcount']});
  }
  // A track list's grid, header and rows: the same names Spotify gave them before it hashed its classes.
  function tagTrackList(grid) {
    if(grid.classList.contains('main-trackList-trackList')||!grid.querySelector('[role="columnheader"]'))return;
    const header=grid.querySelector('[role="row"]:has([role="columnheader"])');
    grid.classList.add('main-trackList-trackList','main-trackList-indexable');
    grid.parentElement?.classList.add('main-trackList-trackListContainer');
    let box=header?.parentElement;while(box&&box.parentElement!==grid)box=box.parentElement;
    box?.classList.add('main-trackList-trackListHeader');
    header?.classList.add('main-trackList-trackListHeaderRow');
    for(const row of grid.querySelectorAll('[role="row"]'))tagTrackRow(row);
  }
  // Guests on an album the Apple Music way (#187, settings.albumFeatures 'apple'): "(feat. …)" after the title, from the
  // row's own artist links; #am-album-style hides the line. albumFeat holds the open album's artist ids while it is on.
  let albumFeat=null;
  function featRow(row) {
    if(!albumFeat)return;
    const title=row.querySelector('.main-trackList-rowMainContent > :first-child');if(!title)return;
    const links=row.closest('[data-testid="album-page"],[data-am-release]')?[...row.querySelectorAll('.main-trackList-rowMainContent > :is(a,div,span):last-child:not(:first-child) a[href*="/artist/"]')]:[];
    const own=links.filter(a=>albumFeat.some(id=>a.getAttribute('href').endsWith('/artist/'+id)));
    // A title that names its guests already (Spotify's own "(feat. …)", "ft.", "(with …)") is left as it is.
    const names=own.length&&!/\b(feat|ft)\.|\(with /i.test(title.textContent)?links.filter(a=>!own.includes(a)).map(a=>a.textContent.trim()):[];
    const feat=names.length?'feat. '+(names.length>1?names.slice(0,-1).join(', ')+' & '+names.at(-1):names[0]):'';
    if(feat)setAttributeIfChanged(title,'data-am-feat',feat);else if(title.hasAttribute('data-am-feat'))title.removeAttribute('data-am-feat');
  }
  function tagTrackRow(row) {
    if(!row.closest('[role="grid"]')?.querySelector('[role="columnheader"]'))return;
    const cells=[...row.querySelectorAll('[role="gridcell"],[role="columnheader"]')];
    if(!cells.length)return;
    // The names go on the cells' own parent, the row's real grid (role="row" wraps it, except on a header). One that has
    // them without our having put them there is an older build's.
    const box=cells[0].parentElement,header=cells[0].matches('[role="columnheader"]');
    if(box.classList.contains('main-trackList-trackListRowGrid')&&!legacyRows.has(box))return;
    // Spotify rewrites a row's classes when the selection changes, including rows whose aria-selected stays the same
    // (#131: the rows selected before the last click lost their names, so the clean album list showed their artists).
    // From the first row tagged here on, the observer follows class changes inside rows too; names are only added
    // when missing, so tagging again does not record a change of its own.
    if(!legacyClassWatch&&main){legacyClassWatch=true;legacyWatch.attributeFilter=['aria-selected','class'];legacyObserver.observe(main,legacyWatch);}
    legacyRows.add(box);
    tag(box,'main-trackList-trackListRowGrid',header?'main-trackList-trackListHeaderRow':'main-trackList-trackListRow');
    cells.forEach((cell,i)=>tag(cell,i===0?'main-trackList-rowSectionIndex':i===1?'main-trackList-rowSectionStart':i===cells.length-1&&cells.length>2?'main-trackList-rowSectionEnd':'main-trackList-rowSectionVariable'));
    const index=cells[0],start=cells[1],end=cells[cells.length-1];
    tag(index?.firstElementChild,'main-trackList-rowMarker');
    // A row's artwork needs no name: user.css finds it as the title cell's img, however late it lands.
    if(start)tag([...start.children].find(c=>c.tagName==='DIV'),'main-trackList-rowMainContent');
    if(cells.length>2)for(const c of end.children)if(c.matches('[data-encore-id="text"]'))tag(c,'main-trackList-rowDuration');
  }
  // Browse all's category grid, whose tiles link to /genre/. user.css and syncBrowse find it by data-am-genres: Spotify
  // rewrites the list's class when it renders the page again, which took the readable name and the duotones with it
  // until a visibility change ran the sync again (#167). The name is still given back for Spotify's own grid rules.
  function tagGenreList(list) {
    if(list.hasAttribute('data-am-genres')||!list.querySelector(':scope > [role="listitem"] > a[href*="/genre/"]'))return;
    list.setAttribute('data-am-genres','');tag(list,'main-gridContainer-gridContainer');
    if(duoReady)syncBrowse(20);
  }
  for (let i = 0; i < 120 && !bindLayout(); i++) await wait(250);
  if (!main) return;
  const sidebar = el('aside', '', ''); sidebar.id = 'am-sidebar'; sidebar.setAttribute('aria-label', T('Ana gezinme','Main navigation'));
  // The sidebar's top is the window's drag strip. With the traffic lights on the left (#200, #214) it lies under them,
  // and Chromium applies app-regions in document order: when the lights were appended before the sidebar (Spotify's
  // APIs ready at once), this later drag region took their clicks back for the OS. The hole is a no-drag child of the
  // strip, so it always comes after it, wherever the lights are.
  const drag = el('div', 'am-drag'); drag.append(el('div','am-drag-hole')); sidebar.append(drag);
  const nav = el('nav', 'am-navigation'); sidebar.append(nav);
  const navItems = [];
  // Search and Browse both open Spotify's /search page; the row that opened it stays selected there.
  let browsing = false;
  // The route change closes the library (H.listen), once the page under it has been replaced.
  // A local file's album and artist are spotify:local:… URIs, which have no page (a blank one opened, #239): they lead
  // to Local Files, as Spotify's own links do. Its library item is spotify:local-files, whose page is at this path too.
  function go(path) { if (/^\/local(?:\/|-files$)/.test(path)) path = '/collection/local-files'; H.push(path); updateNav(); }
  // Library views live at /?am-library=..., which Spotify's own toolbar Home takes for home already, so it did nothing
  // there (issue #59): that click goes home.
  document.addEventListener('click',event=>{
    if(!document.body.classList.contains('am-library-open'))return;
    const button=event.target.closest?.('#global-nav-bar .am-toolbar-center button');
    if(!button||button.closest('[role="search"]'))return;
    event.preventDefault();event.stopPropagation();go('/');
  },true);
  function row(label, icon, fn, key) {
    const b = button(label, icon, fn, 'am-nav-row'); b.append(el('span', '', label));
    nav.append(b); navItems.push({ b, key });
  }
  function heading(text) { const h = el('div', 'am-nav-heading', text); nav.append(h); return h; }
  row(T('Ara','Search'), 'search', () => { browsing = false; go('/search'); document.body.classList.add('am-search-open'); setTimeout(() => document.getElementById('global-nav-bar')?.querySelector('input')?.focus(), 150); }, '/search');
  row(T('Ana Sayfa','Home'), 'home', () => go('/'), '/');
  // Spotify has no store: Browse sits with Search and Home, as Apple Music's Home, New and Radio do (no heading).
  row(T('Göz At','Browse'), 'browse', () => { browsing = true; go('/search'); }, 'browse');
  heading(T('Arşiv','Library'));
  row(T('Son Eklenen','Recently Added'), 'clock', () => openLibrary('recent'), '/collection');
  row(T('Sanatçılar','Artists'), 'artist', () => openLibrary('artists'), '/collection/artists');
  row(T('Albümler','Albums'), 'album', () => openLibrary('albums'), '/collection/albums');
  row(T('Parçalar','Songs'), 'music', () => go('/collection/tracks'), '/collection/tracks');
  const listsHeading = heading(T('Listeler','Playlists'));
  row(T('Tüm Listeler','All Playlists'), 'grid', () => openLibrary('playlists'), '/collection/playlists');
  const allLists = navItems[navItems.length - 1].b;
  // The user's playlists under "All Playlists", in the order of Spotify's own sidebar sorted by Recents: pinned
  // playlists and folders first, then the most recently played. A few show (settings.recent, picked under mcloud);
  // "Show All" lists the rest. Liked Songs is "Songs" above. "+" on the heading makes a playlist or folder, named in
  // place as in Apple Music.
  const lists = el('div', 'am-lists'); lists.setAttribute('role', 'group'); lists.setAttribute('aria-label', T('Çalma listelerin','Your playlists'));
  const listBody = el('div', 'am-list-body'); lists.append(listBody); nav.append(lists);
  const Rootlist = S.Platform.RootlistAPI, listPeeks = [0, 3, 5, 10, 20];
  // How many recent playlists the sidebar lists under the pinned ones: fewer for a calmer sidebar, more for fewer clicks.
  defineSetting({key:'recent',group:'sidebar',label:T('Son listeler','Recent playlists'),type:'choice',default:5,options:listPeeks.map(n=>[n,n?String(n):T('Yok','None')]),context:['sidebar'],
    note:T('Sabitlenmiş listelerin altında.','Under the pinned ones.'),change:()=>renderLists(true)});
  let listItems = [], listComplete = false, listShown = '', listNav = [], listRequest = 0, listTimer = 0, listStale = false, listContext = '', naming = null;
  let listPending = false, listFlush = 0, stuckFrame = 0, listToggling = false;
  const listArt = lazyObserver(nav, '200px 0px'), listRows = new Map();
  // One control at a time (Apple's HIG: one disclosure per view; no well-known app shows two for one toggle): closed,
  // "Show All" ends the list; open, that row goes and the heading, which sticks to the top of the sidebar, carries
  // "Show Less", so a long list closes from anywhere in it, as Notification Center's stacks do.
  const listMore = button(T('Tümünü Göster','Show All'), 'chevron', () => toggleLists(listMore), 'am-nav-row am-list-more'); listMore.append(el('span', '', T('Tümünü Göster','Show All'))); listMore.setAttribute('aria-expanded', 'false');
  const listLess = el('button', 'am-nav-less', T('Daha Az Göster','Show Less')); listLess.type = 'button'; listLess.setAttribute('aria-expanded', 'true'); listLess.hidden = true;
  listLess.addEventListener('click', () => toggleLists(listLess)); listsHeading.append(listLess);
  // Hovering or focusing Show Less loads the artwork closing will show, so a click starts the scroll at once.
  for (const type of ['pointerenter', 'focus']) listLess.addEventListener(type, () => { if (settings.lists && !listToggling) closingScroll(); });
  // Closing from deep in the list scrolls back to where the short list will rest. Scrolled all the way, a long list
  // (203 playlists: 6240px in 450ms) jumped more than a screen a frame and slowed down only in its last few, which read
  // as linear; the scroll now starts at most two screens above where it lands and only decelerates, like the end of a
  // fling, the same at any length. The rows it shows on the way get their artwork here: set at the click, the first
  // frames after the jump showed empty squares and stalled.
  function closingScroll() {
    const rows = [...listBody.children].filter(b => !b.classList.contains('am-list-ghost')), rowHeight = rows[0]?.offsetHeight || 32;
    const pinned = listItems.filter(i => i.pinned).length, kept = pinned + Math.min(listItems.length - pinned, settings.recent) + 1;
    const shrunkMax = Math.max(0, nav.scrollHeight - Math.max(0, rows.length - kept) * rowHeight - nav.clientHeight);
    const headingTop = allLists.getBoundingClientRect().top - 4 - listsHeading.offsetHeight, navTop = nav.getBoundingClientRect().top;
    const target = listsHeading.classList.contains('am-stuck') ? nav.scrollTop + headingTop - navTop - 10 : nav.scrollTop;
    const from = nav.scrollTop, to = Math.max(0, Math.min(target, shrunkMax)), span = 2 * nav.clientHeight;
    const start = Math.abs(from - to) > span ? to + Math.sign(from - to) * span : from, art = [];
    for (const b of rows) {
      const y = b.getBoundingClientRect().top - navTop + from;
      if (y > Math.min(to, start) - rowHeight && y < Math.max(to, start) + nav.clientHeight) for (const img of b.querySelectorAll('img[data-src]')) { if (!img.hasAttribute('src')) img.src = img.dataset.src; art.push(img); }
    }
    return { from, to, start, span, art };
  }
  function toggleLists(from) {
    if (listToggling) return;
    const closing = settings.lists;
    settings.lists = !settings.lists; saveSettings();
    const focusAfter = () => {
      const focus = () => (settings.lists ? listRows.get(listItems.filter(i => !i.pinned)[settings.recent]?.uri)?.b || listLess : listMore)?.focus({ preventScroll: true });
      focus(); requestAnimationFrame(focus); setTimeout(focus, 50);
    };
    if (!closing) { if (listComplete) { renderLists(true, true); focusAfter(); } else refreshLists(true, true, focusAfter); return; }
    // Closing mirrors opening: the rows that go fade out in place and Show All comes back (renderLists). From deep in
    // the list the sidebar first scrolls back (closingScroll), like a tap on the status bar on iOS, so nothing jumps
    // when it shrinks, then folds; fading the whole sidebar out and in left a blank frame.
    const scroll = closingScroll(), { to, start } = scroll;
    const fold = () => { renderLists(true, true); focusAfter(); listToggling = false; nav.classList.remove('am-closing'); };
    if (Math.abs(scroll.from - to) < 1 || document.hidden || reducedMotion.matches) { nav.scrollTop = to; return fold(); }
    listToggling = true; nav.classList.add('am-closing'); listArt?.disconnect();
    const duration = 300 + 200 * Math.abs(start - to) / scroll.span, ease = t => 1 - (1 - t) ** 3;
    let t0 = 0;
    const step = now => {
      t0 ||= now; const t = Math.min(1, (now - t0) / duration); nav.scrollTop = start + (to - start) * ease(t);
      if (t < 1) return requestAnimationFrame(step);
      for (const img of listBody.querySelectorAll('img[data-src]')) observeLazy(listArt, img);
      syncStuck(); fold();
    };
    // Artwork not decoded yet (a click with no hover before it) holds the start for at most 150ms.
    Promise.race([Promise.allSettled(scroll.art.map(img => img.decode())), new Promise(r => setTimeout(r, 150))]).then(() => requestAnimationFrame(step));
  }
  // While the list is open the heading sticks to the top of the sidebar. Once stuck it leaves the scrolling content
  // for the sidebar itself (a spacer keeps its place) and the scroll area fades out under it with a mask of its own,
  // which stays put however fast the list scrolls; a mask on the rows, moved from script, lagged and let rows run over
  // the heading. It has no background, so it sits on whatever colour the sidebar has.
  const headingSpacer = el('div', 'am-nav-heading am-heading-spacer', T('Listeler','Playlists')); headingSpacer.setAttribute('aria-hidden', 'true');
  // Which playlists the sidebar lists (#108): all, yours or Spotify's, through Spotify's own library filters (By you,
  // By Spotify), so the recent ones are the most recent of that kind. A folder stays while a playlist in it passes. Picked under mcloud or by right-clicking the
  // heading; the heading names the filter ("Playlists · Yours") so a shorter list doesn't look like lost playlists.
  const sideListOptions = [['all', T('Tümü','All'), ''], ['own', T('Senin Listelerin','By You'), T('Senin','Yours')], ['spotify', T('Spotify’ın Listeleri','By Spotify'), 'Spotify']];
  const sideListFilter = { own: '102', spotify: '103' };
  function syncListsHeading() {
    const suffix = (sideListOptions.find(o => o[0] === settings.sideLists) || sideListOptions[0])[2], text = T('Listeler','Playlists') + (suffix ? ' · ' + suffix : '');
    listsHeading.firstChild.nodeValue = text; headingSpacer.firstChild.nodeValue = text;
  }
  defineSetting({key:'sideLists',group:'sidebar',label:T('Kimin listeleri','Whose playlists'),type:'choice',default:'all',options:sideListOptions.map(([value,label])=>[value,label]),context:['sidebar'],
    apply:syncListsHeading,change:()=>refreshLists(true)});
  function syncStuck() {
    stuckFrame = 0;
    const floating = listsHeading.classList.contains('am-floating'), open = listsHeading.classList.contains('am-lists-open');
    const navTop = nav.getBoundingClientRect().top, anchor = floating ? headingSpacer : listsHeading;
    const stuck = open && anchor.getBoundingClientRect().top - navTop < 10.5;
    listsHeading.classList.toggle('am-stuck', stuck);
    if (stuck === floating) return;
    const focused = listsHeading.contains(document.activeElement) ? document.activeElement : null;
    if (stuck) {
      const h = listsHeading.getBoundingClientRect(), side = sidebar.getBoundingClientRect();
      Object.assign(listsHeading.style, { top: h.top - side.top + 'px', left: h.left - side.left + 'px', right: side.right - h.right + 'px' });
      nav.style.setProperty('--am-mask-edge', Math.round(h.bottom - navTop + 4) + 'px');
      listsHeading.replaceWith(headingSpacer); sidebar.append(listsHeading);
    } else {
      headingSpacer.replaceWith(listsHeading);
      for (const k of ['top', 'left', 'right']) listsHeading.style.removeProperty(k);
    }
    listsHeading.classList.toggle('am-floating', stuck); nav.classList.toggle('am-masked', stuck);
    focused?.focus({ preventScroll: true });
  }
  nav.addEventListener('scroll', () => { if (!stuckFrame && listsHeading.classList.contains('am-lists-open')) stuckFrame = requestAnimationFrame(syncStuck); }, { passive: true });
  // The bottom fade and the account row's hairline show only while rows run on under it, like a macOS scroll edge.
  // A marker after the last row tracks that through scrolling, list changes and resizes without a scroll handler.
  const navEnd = el('div', 'am-nav-end'); nav.append(navEnd);
  if (typeof IntersectionObserver === 'function') new IntersectionObserver(([e]) => nav.classList.toggle('am-more-below', !e.isIntersecting && e.boundingClientRect.top > e.rootBounds.bottom), { root: nav, rootMargin: '0px 0px -16px 0px' }).observe(navEnd);
  function listImage(item) {
    const sizes = [...(item.images?.items || item.images || item.image?.sources || [])].filter(i => i?.url).sort((a, b) => (a.width || 0) - (b.width || 0));
    // Rows show 22px artwork: the smallest size that stays sharp at 2x (mosaics come in 60, 300 and 640).
    const pick = sizes.find(i => (i.width || 0) >= 48) || sizes[sizes.length - 1];
    return spotifyImage(pick?.url || '').replace(/^https:\/\/mosaic\.scdn\.co\/(?:300|640)\//, 'https://mosaic.scdn.co/60/');
  }
  async function fetchLists() {
    // Collapsed, one short page is enough: pinned items come first and at most 20 more are shown.
    const items = [], limit = settings.lists ? 200 : 50; let total = Infinity, offset = 0;
    for (; offset < total && offset < (settings.lists ? 10000 : 50); offset += limit) {
      const result = await S.Platform.LibraryAPI.getContents({ filters: ['2', ...(sideListFilter[settings.sideLists] ? [sideListFilter[settings.sideLists]] : [])], sortOrder: '6', offset, limit });
      total = result?.totalLength ?? 0;
      for (const item of result?.items || []) {
        // Local Files (Spotify's own list of them, pinned or not) is listed with the playlists, as in Spotify's (#239).
        if (!item?.uri || item.canView === false || !['playlist','folder','local-files'].includes(item.type)) continue;
        items.push({ uri: item.uri, type: item.type, name: item.name || '', pinned: !!item.pinned, image: item.type === 'playlist' ? listImage(item) : '' });
      }
      if (!result?.items?.length) { total = 0; break; }
    }
    // "By you" (Spotify's filter 102) leaves Local Files out, though the files are the user's own: it is asked for apart.
    if (settings.sideLists === 'own' && !items.some(i => i.type === 'local-files')) {
      const local = (await S.Platform.LibraryAPI.getContents({ filters: ['2'], sortOrder: '6', offset: 0, limit: 50 }).catch(() => null))?.items?.find(i => i?.type === 'local-files' && i.canView !== false);
      if (local) items.unshift({ uri: local.uri, type: local.type, name: local.name || '', pinned: !!local.pinned, image: '' });
    }
    return { complete: offset >= total, items: [...items.filter(i => i.pinned), ...items.filter(i => !i.pinned)] };
  }
  // Rows are kept by URI and moved rather than rebuilt, so their artwork stays loaded.
  function listRow(item) {
    const sig = JSON.stringify(item), kept = listRows.get(item.uri);
    if (kept?.sig === sig) return kept;
    const b = el('button', 'am-nav-row am-list-row'); b.type = 'button'; b.title = item.name; b.dataset.uri = item.uri; b.draggable = true;
    const art = el('span', 'am-list-art'), icon = item.type === 'folder' ? 'folder' : item.type === 'local-files' ? 'music' : 'playlist';
    if (item.image) {
      const img = el('img', ''); img.alt = ''; img.decoding = 'async'; img.dataset.src = item.image;
      img.onerror = () => { if (img.hasAttribute('src')) { listArt?.unobserve(img); img.remove(); art.innerHTML = svg(icon); } };
      art.append(img);
    } else art.innerHTML = svg(icon);
    b.append(art, el('span', 'am-list-name', item.name || T('Adsız','Untitled')));
    if (item.pinned) { const pin = el('span', 'am-list-pin'); pin.innerHTML = svg('pin'); b.append(pin); b.setAttribute('aria-description', T('Sabitlendi','Pinned')); }
    const id = item.uri.split(':').slice(1).join('/');
    b.addEventListener('click', () => item.type === 'folder' ? openLibrary('playlists', item.uri) : go('/' + id));
    const row = { b, sig, key: item.type === 'folder' ? 'folder:' + item.uri : '/' + id };
    listRows.set(item.uri, row); return row;
  }
  // A row must not move under the pointer just before a click: a refresh waits while the pointer or keyboard focus
  // is in the playlists or the "+" menu is open, and lands ~0.4s after they leave.
  const listBusy = () => !!naming || [listsHeading, lists].some(e => e.matches(':hover') || !!e.querySelector(':focus-visible')) || !!listsHeading.querySelector('.am-nav-add[aria-expanded="true"]');
  function flushLists() { clearTimeout(listFlush); if (listPending) listFlush = setTimeout(() => listBusy() ? flushLists() : renderLists(), 400); }
  // user: the change answers a click here (Show All, the count, a new playlist) and shows at once, without motion.
  // motion: animate even though the user asked for it (opening and closing the list).
  function renderLists(user = false, motion = !user) {
    const open = settings.lists, pinned = listItems.filter(i => i.pinned), rest = listItems.filter(i => !i.pinned);
    const shown = open ? listItems : [...pinned, ...rest.slice(0, settings.recent)];
    const more = rest.length > settings.recent || !listComplete;
    const key = JSON.stringify([open, more, shown]);
    if (key === listShown) { listPending = false; return; }
    if (!user && listShown && listBusy()) { listPending = true; flushLists(); return; }
    // Moves slide (FLIP, 300ms, as in Messages); a row from outside the view or the list fades in with a small drop
    // and the one pushed out fades away. Opening and closing the list use the same motion: closed, the rows that go
    // fade where they were and Show All slides up. Off screen, in the background or with reduced motion, rows swap.
    const animate = motion && !!listShown && !document.hidden && !reducedMotion.matches;
    listShown = key; listPending = false;
    const old = [...listBody.children].filter(b => !b.classList.contains('am-list-ghost')), before = new Map();
    if (animate) for (const b of old) { before.set(b, b.getBoundingClientRect()); for (const a of b.getAnimations()) a.cancel(); }
    const kept = shown.map(listRow), rows = kept.map(r => r.b);
    for (const [uri, r] of listRows) if (!rows.includes(r.b)) listRows.delete(uri);
    // Show Less fades in when it appears (not when the heading moves between the list and the sidebar).
    const lessWasHidden = listLess.hidden; listLess.hidden = !(open && more); listsHeading.classList.toggle('am-lists-open', open && more);
    if (lessWasHidden && !listLess.hidden && !reducedMotion.matches) listLess.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 200, easing: 'ease-out' });
    if (more && !open) rows.push(listMore);
    // In a scrolled list the first steady row in view keeps its place, so rows added or removed above don't jump it.
    const view = nav.getBoundingClientRect(), inView = r => r.bottom > view.top && r.top < view.bottom;
    const anchor = nav.scrollTop > 0 && old.find((b, i) => rows.includes(b) && Math.abs(rows.indexOf(b) - i) <= 1 && b.getBoundingClientRect().top >= view.top);
    const anchorTop = anchor && anchor.getBoundingClientRect().top;
    const gone = old.filter(b => !rows.includes(b) && b !== listMore), focused = document.activeElement;
    const headingWas = listsHeading.getBoundingClientRect().top;
    listBody.replaceChildren(...rows);
    if (focused !== document.activeElement && listBody.contains(focused)) focused.focus({ preventScroll: true });
    if (anchor) nav.scrollTop += anchor.getBoundingClientRect().top - anchorTop;
    const release = b => { for (const img of b.querySelectorAll('img')) { listArt?.unobserve(img); img.removeAttribute('src'); } };
    const ghosts = animate ? gone.filter(b => before.get(b) && inView(before.get(b))) : [];
    for (const b of gone) if (!ghosts.includes(b)) release(b);
    for (const img of listBody.querySelectorAll('img[data-src]:not([src])')) observeLazy(listArt, img);
    if (animate) {
      // When the sidebar has to scroll (closing a long list), its content moves as one piece: the heading, the rows
      // above it and the list slide together by the heading's shift, and rows inside the list only by what is left.
      const ease = 'cubic-bezier(.2,0,0,1)', shift = Math.round(headingWas - listsHeading.getBoundingClientRect().top);
      const body = listBody.getBoundingClientRect(), nows = new Map(rows.map(b => [b, b.getBoundingClientRect()]));
      if (shift) for (const c of nav.children) c.animate([{ transform: `translateY(${shift}px)` }, { transform: 'none' }], { duration: 300, easing: ease });
      for (const b of rows) {
        const was = before.get(b), now = nows.get(b);
        if (was && inView(was)) { const dy = was.top - now.top - shift; if (Math.abs(dy) >= 1) b.animate([{ transform: `translateY(${dy}px)` }, { transform: 'none' }], { duration: 300, easing: ease }); }
        else if (inView(now)) b.animate([{ opacity: 0, transform: shift ? 'none' : 'translateY(-8px)' }, { opacity: 1, transform: 'none' }], { duration: 200, easing: ease });
      }
      // Rows that go fade where they were (moving with the list), keeping their artwork until they are gone.
      for (const b of ghosts) {
        b.classList.add('am-list-ghost'); b.inert = true; b.style.top = before.get(b).top - body.top - shift + 'px'; listBody.append(b);
        const leave = user ? [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateY(-8px)' }] : [{ opacity: 1 }, { opacity: 0 }];
        b.animate(leave, { duration: user ? 200 : 150, easing: user ? 'cubic-bezier(.2,0,0,1)' : 'linear' }).onfinish = () => { release(b); b.remove(); };
      }
    }
    listNav = kept.map(({ b, key }) => ({ b, key }));
    updateNav(); syncListPlaying(); syncStuck();
  }
  async function refreshLists(user = false, motion = !user, done = null) {
    const request = ++listRequest;
    try { const result = await fetchLists(); if (request === listRequest) { ({ items: listItems, complete: listComplete } = result); renderLists(user, motion); done?.(); } }
    catch (e) { console.warn('[AppleMusicMac] Sidebar playlists', e); }
  }
  function scheduleLists(delay = 250, user = false) {
    clearTimeout(listTimer);
    if (document.hidden) { listStale = true; return; }
    listTimer = setTimeout(() => refreshLists(user), delay);
  }
  // Apple Music marks the playing playlist with a speaker.
  function syncListPlaying() {
    const uri = S.Player.origin?._state && isPlaying() ? S.Player.data?.context?.uri || '' : '';
    for (const { b } of listNav) b.classList.toggle('am-playing', b.dataset.uri === uri);
  }
  if (S.Platform.LibraryAPI?.getContents) {
    for (const api of [S.Platform.LibraryAPI, Rootlist]) {
      // Pins (pinned, unpinned, moved) come as update_pin, not update.
      try { const events = api?.getEvents?.(); for (const type of ['update', 'update_pin']) (events?._emitter || events)?.addListener?.(type, () => { menuExtras.cache?.clear(); scheduleLists(); }, {}); } catch {}
    }
    // Playing a playlist moves it to the top of Recents within ~0.15s (Spotify's own sidebar follows ~0.05s later), but
    // no library event says so: look 0.1s after the context changes, and again at 0.4, 1.5, 5 and 15s while it does
    // not lead yet.
    let recentsTimer = 0;
    const watchRecents = (uri, step = 0) => {
      clearTimeout(recentsTimer);
      recentsTimer = setTimeout(async () => {
        if (listContext !== uri) return;
        if (document.hidden) { listStale = true; return; }
        await refreshLists();
        const leads = listItems.find(i => !i.pinned)?.uri === uri || listItems.some(i => i.pinned && i.uri === uri);
        if (!leads && /^spotify:playlist:/.test(uri) && step < 4) watchRecents(uri, step + 1);
      }, [100, 300, 1100, 3500, 10000][step]);
    };
    const onPlayer = () => {
      syncListPlaying();
      const context = S.Player.data?.context?.uri || '';
      if (context !== listContext) { listContext = context; watchRecents(context); }
    };
    S.Player.addEventListener?.('songchange', onPlayer); S.Player.addEventListener?.('onplaypause', onPlayer);
    listContext = S.Player.data?.context?.uri || '';
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) releaseLazy(listArt, listBody);
      else { for (const img of listBody.querySelectorAll('img[data-src]')) observeLazy(listArt, img); if (listStale) { listStale = false; scheduleLists(0); } }
    });
    scheduleLists(0);
  }
  async function createItem(kind, name, initialTrack) {
    try {
      if (kind === 'folder') { await Rootlist.createFolder(name, { before: 'start' }); notify(T('Klasör oluşturuldu: ','Folder created: ') + name); }
      else {
        const created = await Rootlist.createPlaylist(name, { before: 'start' }), uri = typeof created === 'string' ? created : created?.uri;
        if (initialTrack && uri && S.Platform.PlaylistAPI?.add) {
          await S.Platform.PlaylistAPI.add(uri, [initialTrack], {}, { silent: true });
          notify(T('Çalma listesine eklendi.','Added to playlist.'));
        }
        if (/^spotify:playlist:/.test(uri || '')) go('/playlist/' + uri.split(':')[2]);
      }
      scheduleLists(0, true);
    } catch (e) {
      notify(kind === 'folder' ? T('Klasör oluşturulamadı.','Couldn\'t create the folder.') : T('Çalma listesi oluşturulamadı.','Couldn\'t create the playlist.'));
      console.warn('[AppleMusicMac] Create ' + kind, e);
    }
  }
  // The new item gets a name field at the top of the list: Enter or leaving the field creates it, Escape cancels.
  function nameNewItem(kind, initialTrack) {
    naming?.querySelector('input')?.blur();
    const field = el('div', 'am-nav-row am-list-row am-list-new'), art = el('span', 'am-list-art'); art.innerHTML = svg(kind === 'folder' ? 'folder' : 'playlist');
    const input = el('input', 'am-list-input'); input.type = 'text'; input.maxLength = 100; input.spellcheck = false;
    input.defaultValue = kind === 'folder' ? T('Yeni Klasör','New Folder') : T('Yeni Çalma Listesi','New Playlist');
    input.setAttribute('aria-label', kind === 'folder' ? T('Klasör adı','Folder name') : T('Çalma listesi adı','Playlist name'));
    field.append(art, input); lists.prepend(field); naming = field;
    let done = false;
    const finish = create => {
      if (done) return; done = true; if (naming === field) naming = null; field.remove();
      if (create) createItem(kind, input.value.trim() || input.defaultValue, initialTrack);
    };
    input.addEventListener('keydown', event => {
      event.stopPropagation();
      if (event.key === 'Enter') { event.preventDefault(); finish(true); }
      else if (event.key === 'Escape') { event.preventDefault(); finish(false); }
    });
    input.addEventListener('blur', () => finish(true));
    // scrollIntoView would also shift <body> sideways (see STATUS.md).
    const box = field.getBoundingClientRect(), view = nav.getBoundingClientRect();
    if (box.top < view.top || box.bottom > view.bottom) nav.scrollTop += box.top - view.top - 40;
    input.focus({ preventScroll: true }); input.select();
  }
  nav.addEventListener('contextmenu', event => {
    const row = event.target.closest?.('.am-list-row');
    if (!row || !listBody.contains(row)) {
      if (!event.target.closest?.('a,button,input,.am-nav-row,.am-nav-heading,[role="link"]')) { event.preventDefault(); listsMenu({ x: event.clientX, y: event.clientY }); }
      return;
    }
    event.preventDefault();
    const uri = row.dataset.uri; if (!uri) return;
    // Folders have no playable context or public link: they open, or take a new playlist, as in the library.
    if (/:folder:/.test(uri)) return togglePopover({ x: event.clientX, y: event.clientY }, [
      { label: T('Klasörü Aç','Open Folder'), action: () => openLibrary('playlists', uri) },
      ...(Rootlist?.createPlaylist ? [{ label: T('Yeni Çalma Listesi','New Playlist'), action: () => nameNewItem('playlist') }] : []),
    ]);
    const shareLink = 'https://open.spotify.com/' + uri.split(':').slice(1).join('/'), at = { x: event.clientX, y: event.clientY };
    openMenu(at, extra => [
      { label: T('Çal','Play'), action: () => { if (S.Player.playUri) S.Player.playUri(uri); else go('/' + uri.split(':').slice(1).join('/')); } },
      ...(canQueue(uri) ? [{ label: T('Sıraya Ekle','Add to Queue'), action: () => enqueueTrack(uri) }] : []),
      '-',
      { label: T('Bağlantıyı Kopyala','Copy Link'), action: async () => {
        try { if (S.Platform.ClipboardAPI?.copy) await S.Platform.ClipboardAPI.copy(shareLink); else await navigator.clipboard.writeText(shareLink); notify(T('Bağlantı kopyalandı.','Link copied.')); }
        catch { notify(T('Bağlantı kopyalanamadı.','Couldn\'t copy the link.')); }
      }},
      ...(extra.length ? ['-', ...extra] : []),
    ], menuExtras('lib:' + uri, () => libraryEntries(uri)));
  });
  const createEntries = () => Rootlist?.createPlaylist ? [
    { label: T('Yeni Çalma Listesi','New Playlist'), action: () => nameNewItem('playlist') },
    ...(Rootlist.createFolder ? [{ label: T('Yeni Klasör','New Folder'), action: () => nameNewItem('folder') }] : []),
  ] : [];
  if (Rootlist?.createPlaylist) {
    const add = button(T('Yeni çalma listesi veya klasör','New playlist or folder'), 'plus', () => togglePopover(add, createEntries), 'am-nav-add');
    add.setAttribute('aria-haspopup', 'menu'); listsHeading.append(add);
  }
  // Music's Playlists heading opens its New Playlist / Smart Playlist / Folder menu on a right-click; ours adds the filter.
  // Recent Playlists (#179) sits there too, and the sidebar's empty space opens the same menu.
  function listsMenu(at) {
    const create = createEntries(), recent = settingDefs.find(d => d.key === 'recent');
    togglePopover(at, [...create, ...(create.length ? ['-'] : []),
      ...sideListOptions.map(([value, label]) => ({ label, checked: settings.sideLists === value, action: () => setSetting('sideLists', value) })),
      ...(recent ? ['-', { label: recent.label, submenu: () => recent.options.map(([value, name]) => ({ label: name, checked: settings.recent === value, action: () => setSetting('recent', value) })) }] : [])]);
  }
  listsHeading.addEventListener('contextmenu', event => { event.preventDefault(); event.stopPropagation(); listsMenu({ x: event.clientX, y: event.clientY }); });
  // Apple Music's sidebar glass picks up the colours of the artwork beside it. A blurred backdrop that reaches past
  // the sidebar's edge carries those colours in; user.css shows it only inside the sidebar, fading from the edge.
  const sidebarGlow=el('div','');sidebarGlow.id='am-sidebar-glow';sidebarGlow.setAttribute('aria-hidden','true');
  document.body.append(sidebarGlow,sidebar);
  // As in Apple Music, the sidebar's right edge resizes it; double-click resets.
  const resizer=el('div','am-sidebar-resizer');resizer.tabIndex=0;
  resizer.setAttribute('role','separator');resizer.setAttribute('aria-orientation','vertical');resizer.setAttribute('aria-label',T('Kenar çubuğu genişliği','Sidebar width'));
  sidebar.append(resizer);
  const clampSidebar=width=>Math.round(Math.min(360,innerWidth*.4,Math.max(170,width)));
  function setSidebarWidth(width,save){settings.sidebar=width&&clampSidebar(width);applySettings();if(save)saveSettings();}
  resizer.addEventListener('pointerdown',event=>{
    if(event.button!==0)return;event.preventDefault();resizer.setPointerCapture(event.pointerId);document.body.classList.add('am-resizing');
    const stop=new AbortController(),end=()=>{stop.abort();document.body.classList.remove('am-resizing');saveSettings();};
    resizer.addEventListener('pointermove',move=>setSidebarWidth(move.clientX,false),{signal:stop.signal});
    resizer.addEventListener('pointerup',end,{signal:stop.signal});resizer.addEventListener('pointercancel',end,{signal:stop.signal});
  });
  resizer.addEventListener('dblclick',()=>setSidebarWidth(0,true));
  resizer.addEventListener('keydown',event=>{
    const step={ArrowLeft:-10,ArrowRight:10}[event.key];if(!step)return;
    event.preventDefault();setSidebarWidth(sidebar.offsetWidth+step,true);
  });
  // Apple Music keeps the account in the sidebar's bottom-left corner. Notifications and Friend Activity sit beside
  // it; all three click Spotify's own toolbar buttons, which user.css keeps laid out (invisible) under this row, so
  // Spotify's account menu (with Spicetify's entries) and panels open here and work as they do natively.
  const account=el('div','am-account');
  const profile=el('button','am-profile');profile.type='button';profile.hidden=true;profile.setAttribute('aria-haspopup','menu');
  const avatar=el('span','am-avatar'),profileName=el('span','am-profile-name');profile.append(avatar,profileName);
  const nativeToolbarButton=selector=>document.querySelector('#global-nav-bar .am-toolbar-trailing '+selector);
  const nativeNews=()=>[...document.querySelectorAll('#global-nav-bar .am-toolbar-trailing button')].find(b=>!b.matches('[data-restore-focus-key],[data-testid="user-widget-link"]'));
  const newsButton=button(T('Yenilikler','What\'s New'),'bell',()=>{const native=nativeNews();if(native)native.click();else go('/content-feed');},'am-account-button');
  // Spotify mounts the feed only after fetching it (~0.5s on the first open), so press the button at once and let
  // syncNativePanels confirm it; a feed that never arrives releases it after 3s.
  let friendsPending=0;
  const friendsButton=button(T('Arkadaş etkinliği','Friend Activity'),'friends',()=>{
    const native=nativeToolbarButton('[data-restore-focus-key="buddy_feed"]');
    if(!native){notify(T('Arkadaş etkinliği bu Spotify sürümünde kullanılamıyor.','Friend Activity is not available in this version of Spotify.'));return;}
    const open=!friendsButton.classList.contains('am-active');friendsPending=open?performance.now():0;
    friendsButton.classList.toggle('am-active',open);friendsButton.setAttribute('aria-pressed',String(open));
    native.click();if(open)setTimeout(syncNativePanels,3100);
  },'am-account-button');
  account.append(profile,newsButton,friendsButton);sidebar.append(account);
  (async()=>{
    try{
      const user=await S.Platform.UserAPI?.getUser?.();const name=user?.displayName||user?.username||'';if(!name)return;
      profileName.textContent=name;avatar.textContent=name.split(/\s+/).filter(Boolean).slice(0,2).map(w=>w[0]).join('').toLocaleUpperCase('tr');
      const image=spotifyImage(user.images?.[0]?.url||user.avatar?.sources?.[0]?.url||'');
      if(image){const img=el('img','');img.alt='';img.decoding='async';img.onerror=()=>img.remove();img.src=image;avatar.append(img);}
      profile.onclick=()=>{const native=nativeToolbarButton('[data-testid="user-widget-link"]');if(native){closePopover();native.click();}else togglePopover(profile,menu);};
      const menu=()=>[
        ...(user.username?[{label:T('Profil','Profile'),action:()=>go('/user/'+encodeURIComponent(user.username))}]:[]),
        {label:T('Ayarlar','Settings'),action:()=>go('/preferences')},
        {label:T('mcloud Ayarları','mcloud Settings'),action:()=>openSettings()},
        '-',{swatches:true},
      ];
      profile.hidden=false;
    }catch(e){console.warn('[AppleMusicMac] Profile',e);}
  })();
  function updateNav() {
    const path = routePath(), route = path === '/search' && browsing ? 'browse' : path, folderKey = currentMode === 'library' && libraryFolder ? 'folder:' + libraryFolder : '';
    // A folder open in the library selects its own row when the sidebar lists it, "All Playlists" otherwise.
    const folderShown = !!folderKey && listNav.some(n => n.key === folderKey);
    for (const { b, key } of [...navItems, ...listNav]) {
      const selected = currentMode === 'library' ? folderShown ? key === folderKey : key === libraryKeys[libraryKind] : route === key;
      b.classList.toggle('am-selected', selected);
      if(selected) b.setAttribute('aria-current','page'); else b.removeAttribute('aria-current');
    }    newsButton.classList.toggle('am-active',path==='/content-feed');
    if(path!=='/search')browsing=false;
  }
  const libraryView = el('section', ''); libraryView.id='am-library'; libraryView.setAttribute('aria-label',T('Arşiv','Library'));document.body.append(libraryView);
  let libraryKind='', libraryFolder='', libraryRequest=0;
  // Keep decoded artwork limited to the viewport and a short scroll buffer.
  function lazyObserver(root,rootMargin) {
    return typeof IntersectionObserver==='function'?new IntersectionObserver(entries=>{
      for(const {target:img,isIntersecting} of entries){
        if(isIntersecting&&!document.hidden){if(!img.hasAttribute('src'))img.src=img.dataset.src;}
        else if(img.hasAttribute('src'))img.removeAttribute('src');
      }
    },{root,rootMargin}):null;
  }
  // Artwork that loaded before is set at once and decoded at paint, so a page drawn again (going back) has it in its
  // first frame (so does Playing Next, opened again in the Now Playing pane); left to the observer or to async decoding
  // it pops in a frame or three later. The last 200 are held by an Image each: released sources otherwise drop out of the
  // memory cache and load asynchronously again.
  const seenArtwork=new Map();
  document.addEventListener('load',event=>{
    const img=event.target,src=img.tagName==='IMG'&&img.closest?.('#am-library,#am-artist,#am-search,.am-np-queue')&&img.getAttribute('src');if(!src||seenArtwork.has(src))return;
    const hold=new Image();hold.src=src;seenArtwork.set(src,hold);if(seenArtwork.size>200)seenArtwork.delete(seenArtwork.keys().next().value);
  },true);
  function observeLazy(observer,img) {
    if(document.hidden)return;
    if(seenArtwork.has(img.dataset.src)){img.decoding='auto';img.src=img.dataset.src;}
    if(observer)observer.observe(img);else img.src=img.dataset.src;
  }
  function releaseLazy(observer,container) {
    observer?.disconnect();
    for(const img of container.querySelectorAll('img[data-src]'))img.removeAttribute('src');
  }
  const artworkObserver=lazyObserver(libraryView,'400px 0px');
  const observeArtwork=img=>observeLazy(artworkObserver,img);
  const releaseArtwork=()=>releaseLazy(artworkObserver,libraryView);
  function clearLibrary() { releaseArtwork();if(libraryView.hasChildNodes())libraryView.replaceChildren(); libraryView.scrollTop=0; }
  document.addEventListener('visibilitychange',()=>{
    if(document.hidden)releaseArtwork();
    else if(currentMode==='library')for(const img of libraryView.querySelectorAll('img[data-src]'))observeArtwork(img);
  });
  // One shared listener avoids retaining a render batch through every card closure. The title and artwork open the item;
  // an album's artist line is its own button and opens the artist.
  libraryView.addEventListener('click',event=>{
    const artist=event.target.closest?.('button.am-library-sub');
    if(artist&&libraryView.contains(artist)){go('/'+artist.dataset.uri.split(':').slice(1).join('/'));return;}
    const open=event.target.closest?.('.am-library-card-open'),card=open?.closest('.am-library-card');
    if(!card||!libraryView.contains(card))return;
    const {uri,kind,folder}=card.dataset;
    if(folder==='true')openLibrary(kind,uri);
    else go('/'+uri.split(':').slice(1).join('/'));
  });
  // The "…" on a card and a right click open the same menu, which fits the kind: a folder opens or gets a playlist,
  // everything else plays, queues, opens, copies its link and takes Spotify's own entries (libraryEntries).
  function libraryMenu(uri,kind,folder) {
    const shareLink='https://open.spotify.com/'+uri.split(':').slice(1).join('/');
    return [extra=>{
      if(folder==='true')return [
        {label:T('Klasörü Aç','Open Folder'),action:()=>openLibrary(kind,uri)},
        ...(Rootlist?.createPlaylist?[{label:T('Yeni Çalma Listesi','New Playlist'),action:()=>nameNewItem('playlist')}]:[]),
      ];
      return [
        {label:T('Çal','Play'),action:()=>{if(S.Player.playUri)S.Player.playUri(uri);else go('/'+uri.split(':').slice(1).join('/'));}},
        ...(canQueue(uri)?[{label:T('Sıraya Ekle','Add to Queue'),action:()=>enqueueTrack(uri)}]:[]),
        '-',
        {label:T('Aç','Open'),action:()=>go('/'+uri.split(':').slice(1).join('/'))},
        {label:T('Bağlantıyı Kopyala','Copy Link'),action:async()=>{try{if(S.Platform.ClipboardAPI?.copy)await S.Platform.ClipboardAPI.copy(shareLink);else await navigator.clipboard.writeText(shareLink);notify(T('Bağlantı kopyalandı.','Link copied.'));}catch{notify(T('Bağlantı kopyalanamadı.','Couldn\'t copy the link.'));}}},
        ...(extra.length?['-',...extra]:[]),
      ];
    },folder==='true'?null:menuExtras('lib:'+uri,()=>libraryEntries(uri))];
  }
  // The card holds buttons, so its hover tools sit beside it in an .am-library-item; this finds the card from either.
  const libraryCardAt=event=>{const item=event.target.closest?.('.am-library-item');return item&&libraryView.contains(item)?item.querySelector('.am-library-card'):null;};
  libraryView.addEventListener('contextmenu',event=>{
    const card=libraryCardAt(event);
    if(!card)return;
    event.preventDefault();
    const {uri,kind,folder}=card.dataset;if(!uri)return;
    openMenu({x:event.clientX,y:event.clientY},...libraryMenu(uri,kind,folder));
  });
  libraryView.addEventListener('error',event=>{
    const img=event.target;
    if(img.tagName!=='IMG')return;
    const art=img.parentElement;
    if(!art?.classList.contains('am-library-art'))return;
    // Clearing src during eviction is intentional, not a broken cover.
    if(!img.hasAttribute('src'))return;
    artworkObserver?.unobserve(img);
    const kind=art.dataset.icon;
    img.remove();art.innerHTML=svg(kind);
  },true);
  const libraryLabels={recent:T('Son Eklenen','Recently Added'),artists:T('Sanatçılar','Artists'),albums:T('Albümler','Albums'),playlists:T('Tüm Listeler','All Playlists')};
  const libraryKeys={recent:'/collection',artists:'/collection/artists',albums:'/collection/albums',playlists:'/collection/playlists'};
  function openLibrary(kind, folder='') {
    H.push({pathname:'/',search:'?am-library='+kind+(folder?'&am-folder='+encodeURIComponent(folder):'')});
  }
  function libraryImage(item) {
    return spotifyImage(item.images?.[0]?.url || item.images?.items?.[0]?.url || item.image?.sources?.[0]?.url || '');
  }
  const libraryTime=v=>typeof v==='number'?v:Date.parse(v||'')||0;
  // All Playlists filters by who made a playlist, as Spotify's own library does (#108: By you, By Spotify, Mixed; it has
  // no "by others"); the same tests give Spotify's counts. Apple Music puts its filter (All Playlists, Only Favorites)
  // and its sort in one menu by the search field; settings.listFilters swaps the filter for Spotify's pills.
  const listFilters=[['all',T('Tüm Listeler','All Playlists'),()=>true],['own',T('Senin Listelerin','By You'),i=>i.own],
    ['spotify',T('Spotify’ın Listeleri','By Spotify'),i=>i.spotify],['mixed',T('Mix’li Listeler','Mixed'),i=>i.mixed],
    ['others',T('Başkalarının Listeleri','By Others'),i=>i.type==='playlist'&&!i.own&&!i.spotify]];
  // Music's sort options; ascending is each one's natural order (A–Z, newest first, folders then yours, Spotify's, others').
  const listRank=i=>i.type==='folder'?0:i.own?1:i.spotify?2:3;
  const listSorts=[['name',T('Başlık','Title'),(a,b)=>(a.name||'').localeCompare(b.name||'','tr',{sensitivity:'base'})],
    ['added',T('Son Eklenenler','Recently Added'),(a,b)=>b.added-a.added],['played',T('Son Çalınanlar','Recently Played'),(a,b)=>b.played-a.played],
    ['type',T('Çalma Listesi Türü','Playlist Type'),(a,b)=>listRank(a)-listRank(b)]];
  defineSetting({key:'listFilters',group:'sidebar',label:T('Tüm Listeler’in filtresi','All Playlists filter'),type:'choice',style:'segmented',default:'menu',which:true,
    options:[['menu',T('Menüde','In a menu')],['pills',T('Düğmeler','Buttons')]],
    note:T('Listeleri kimin yaptığına göre süzer.','Filters playlists by who made them.'),
    change:()=>{if(libraryKind==='playlists'&&document.body.classList.contains('am-library-open'))renderLibrary(libraryKind,libraryFolder,false);}});
  // Keep only the fields rendered by this theme; release them when the page closes.
  async function loadLibrary(folder, request, kind) {
    const items=[];
    for(let offset=0;offset<10000;offset+=200) {
      if(request!==libraryRequest) return [];
      const result=await S.Platform.LibraryAPI.getContents({offset,limit:200,filters:[],...(folder?{folderUri:folder}:{})});
      if(request!==libraryRequest) return [];
      for(const item of result.items||[]) {
        if(!item?.uri||item.canView===false) continue;
        if(kind==='artists'&&item.type!=='artist'||kind==='albums'&&item.type!=='album')continue;
        if(kind==='playlists'&&!['playlist','folder','liked-songs','your-episodes','local-files'].includes(item.type)&&item.uri!=='spotify:collection:tracks')continue;
        const added=libraryTime(item.addedAt);
        // Local Files' cover (spotify:local-files:cover:v1) loads nowhere but Spotify's own view: the card draws its icon.
        items.push({uri:item.uri,type:item.type,name:item.name,imageUrl:item.type==='local-files'?'':libraryImage(item),added,played:Math.max(added,libraryTime(item.lastPlayedAt)),
          own:!!item.isOwnedBySelf||['liked-songs','your-episodes','local-files'].includes(item.type),spotify:item.owner?.uri==='spotify:user:spotify',mixed:!!item.isMixed,
          artistUri:item.type==='album'?item.artists?.find(a=>a?.uri)?.uri||'':'',
          // Spotify's library items carry album artists in artists[], playlist owners in owner.
          subtitle:item.owner?.displayName||item.owner?.name||item.artists?.map(a=>a.name).filter(Boolean).join(', ')||({artist:T('Sanatçı','Artist'),album:T('Albüm','Album'),playlist:T('Çalma listesi','Playlist'),folder:T('Klasör','Folder'),'local-files':T('Bilgisayarındaki dosyalar','Files from your computer')}[item.type]||'')});
      }
      if(!result.items?.length||offset+result.items.length>=result.totalLength||result.items.length<200) break;
    }
    return items;
  }
  // Each view's last contents are kept for the session: going back to one shows them at once, then refreshes them,
  // instead of "Loading your library…" for the 300–400ms LibraryAPI takes. A refresh that only reorders (the playlist
  // just opened moves up in Recents) waits for the next visit rather than shuffling the grid under the pointer.
  const libraryCache=new Map(),librarySet=items=>items.map(i=>i.uri+'\n'+i.name+'\n'+i.imageUrl).sort().join('\n');
  // A folder's view is titled with its name, as Spotify's folder page and Apple Music's are (it read "All Playlists"):
  // from the sidebar's rows, or the card it was opened from, remembered for back and forward.
  const folderNames=new Map();
  function folderName(uri) {
    const name=listItems.find(item=>item.uri===uri)?.name||libraryView.querySelector(`.am-library-card[data-uri="${CSS.escape(uri)}"] .am-library-card-open`)?.getAttribute('aria-label');
    if(name)folderNames.set(uri,name);return folderNames.get(uri)||libraryLabels.playlists;
  }
  async function renderLibrary(kind,folder='',refresh=true) {
    const request=++libraryRequest,key=kind+'\n'+folder,cached=libraryCache.get(key);
    libraryKind=kind;libraryFolder=folder;currentMode='library';
    document.body.classList.add('am-ready','am-library-open');document.body.classList.remove('am-search-open');updateNav();
    clearLibrary();
    libraryView.replaceChildren(el('h1','am-library-title',folder?folderName(folder):libraryLabels[kind]));
    const status=el('p','am-library-status',cached?'':T('Kitaplığın yükleniyor…','Loading your library…'));libraryView.append(status);
    try {
      const all=cached||await loadLibrary(folder,request,kind);if(request!==libraryRequest)return;
      libraryCache.set(key,all);
      if(cached&&refresh)loadLibrary(folder,request,kind).then(fresh=>{
        if(request!==libraryRequest)return;libraryCache.set(key,fresh);libraryCache.delete(key+'\nflat');
        if(librarySet(fresh)!==librarySet(all))renderLibrary(kind,folder,false);
      }).catch(()=>{});
      let items=all;
      status.textContent=all.length?all.length+T(' öğe',' items'):T('Bu bölümde kayıtlı öğe yok.','Nothing saved here yet.');
      const tools=el('div','am-library-tools'),lists=kind==='playlists';
      const filter=el('input','am-library-filter');filter.type='search';filter.placeholder=lists?T('Listelerde Bul','Find in Playlists'):T('Filtrele','Filter');filter.setAttribute('aria-label',lists?T('Listelerde bul','Find in playlists'):T('Kitaplığı filtrele','Filter library'));
      // Playlists: one menu with the filter and a Sort submenu, as Music's All Playlists, or Spotify's pills under the
      // search field with the sort alone in the menu. A filter lists the playlists inside folders too, folders hidden.
      let flat=null,pills=null;
      const listFilter=()=>listFilters.find(f=>f[0]===settings.listFilter)||listFilters[0],listSort=()=>listSorts.find(s=>s[0]===settings.listSort)||listSorts[2];
      const pickFilter=value=>{settings.listFilter=value;saveSettings();showItems();};
      const sortMenu=()=>[...listSorts.map(([value,label])=>({label,checked:listSort()[0]===value,action:()=>{settings.listSort=value;saveSettings();showItems();}})),'-',
        ...[[false,T('Artan','Ascending')],[true,T('Azalan','Descending')]].map(([desc,label])=>({label,checked:settings.listDesc===desc,action:()=>{settings.listDesc=desc;saveSettings();showItems();}}))];
      const offered=()=>listFilters.filter(([value,,test])=>value==='all'||value===listFilter()[0]||(flat||all).some(test));
      let sort;
      if(lists){
        const menu=settings.listFilters!=='pills';
        sort=button(menu?T('Filtre ve sıralama','Filter and sort'):T('Sıralama','Sort'),'filter',()=>togglePopover(sort,()=>menu?[
          ...offered().map(([value,label])=>({label,checked:listFilter()[0]===value,action:()=>pickFilter(value)})),'-',{label:T('Sıralama','Sort Options'),submenu:sortMenu}]:sortMenu()),'am-library-menu');
        sort.setAttribute('aria-haspopup','menu');
        if(!menu){pills=el('div','am-library-pills');pills.setAttribute('role','group');pills.setAttribute('aria-label',T('Listeleri süz','Filter playlists'));}
      } else sort=popupButton('am-library-sort',[['library',T('Kitaplık sırası','Library order')],['name',T('Ada göre (A–Z)','By name (A–Z)')]],
        ()=>settings.sort==='name'?'name':'library',value=>{settings.sort=value;saveSettings();showItems();},T('Sıralama','Sort')).node;
      tools.append(filter,sort);if(all.length){status.before(tools);if(pills)status.before(pills);}
      const syncPills=()=>pills?.replaceChildren(...offered().map(([value,label])=>{
        const b=el('button','am-library-pill',value==='all'?T('Tümü','All'):label);b.type='button';b.setAttribute('aria-pressed',String(listFilter()[0]===value));b.onclick=()=>pickFilter(value);return b;}));
      // The playlists inside folders, read once per visit and only while a filter needs them (or to offer one).
      const loadFlat=async()=>{
        if(flat)return flat;const cachedFlat=libraryCache.get(key+'\nflat');if(cachedFlat)return flat=cachedFlat;
        const out=[],seen=new Set(),walk=async items=>{for(const i of items){if(request!==libraryRequest)return;if(i.type==='folder')await walk(await loadLibrary(i.uri,request,kind));else if(!seen.has(i.uri)){seen.add(i.uri);out.push(i);}}};
        await walk(all);if(request!==libraryRequest)return null;libraryCache.set(key+'\nflat',out);return flat=out;
      };
      const grid=el('div','am-library-grid');libraryView.append(grid);
      let rendered=0;
      const more=el('button','am-library-retry',T('Daha fazla göster','Show more'));
      function showItems() {
        const query=filter.value.trim().toLocaleLowerCase('tr'),[filterKey,,test]=lists?listFilter():listFilters[0];
        if(filterKey!=='all'&&!flat){loadFlat().then(done=>{if(done&&request===libraryRequest)showItems();});return;}
        const base=filterKey==='all'?all:flat.filter(test);
        items=query?base.filter(item=>(item.name||'').toLocaleLowerCase('tr').includes(query)):base.slice();
        if(lists){const [,,compare]=listSort();items.sort(settings.listDesc?(a,b)=>compare(b,a):compare);}
        else if(settings.sort==='name')items.sort((a,b)=>(a.name||'').localeCompare(b.name||'','tr',{sensitivity:'base'}));
        const total=base.length+(filterKey==='all'?'':' / '+flat.length);
        status.textContent=query?(items.length?items.length+' / '+base.length+T(' öğe',' items'):T('Eşleşen öğe yok.','No matches.')):base.length?total+T(' öğe',' items'):T('Bu filtreye uyan liste yok.','No playlists match this filter.');
        if(lists)sort.setAttribute('aria-label',(settings.listFilters!=='pills'?T('Filtre ve sıralama: ','Filter and sort: ')+listFilter()[1]+', ':T('Sıralama: ','Sort: '))+listSort()[1]);
        sort.classList.toggle('am-filtered',filterKey!=='all'&&!pills);syncPills();
        releaseArtwork();grid.replaceChildren();rendered=0;libraryView.append(more);appendBatch();
      }
      let filterTimer=null;
      filter.addEventListener('input',()=>{clearTimeout(filterTimer);filterTimer=setTimeout(()=>{if(request===libraryRequest)showItems();},120);});
      function appendBatch() {
        if(request!==libraryRequest) return;
        const fragment=document.createDocumentFragment();
        const end=Math.min(rendered+60,items.length);
        const artwork=[];
        for(;rendered<end;rendered++){
        const item=items[rendered];
        const b=el('div','am-library-card');
        b.dataset.uri=item.uri;b.dataset.kind=kind;b.dataset.folder=String(item.type==='folder');
        const open=el('button','am-library-card-open');open.type='button';open.setAttribute('aria-label',item.name||T('Adsız','Untitled'));open.draggable=true;
        const art=el('span','am-library-art');
        art.dataset.icon=item.type==='artist'?'artist':item.type==='album'?'album':'music';
        const src=item.imageUrl;
        if(src){const img=el('img','');img.dataset.src=src;img.alt='';img.decoding='async';art.append(img);artwork.push(img);}else if(item.type!=='artist')art.innerHTML=svg(item.type==='album'?'album':'music');
        if(item.type==='artist')art.classList.add('am-artist-art');
        open.append(art,el('span','am-library-name',item.name||T('Adsız','Untitled')));
        b.append(open);
        // An album's artist line is its own target; any other subtitle is part of the card's.
        if(item.artistUri){
          const sub=el('button','am-library-sub',item.subtitle);sub.type='button';sub.dataset.uri=item.artistUri;
          sub.setAttribute('aria-label',T('Sanatçıya git: ','Go to artist: ')+item.subtitle);
          b.append(sub);
        } else open.append(el('span','am-library-sub',item.subtitle));
        const cell=el('div','am-library-item');cell.append(b);
        // Round artist cards get no tools, as on the artist page; a folder cannot be played.
        if(item.type!=='artist')cell.append(cardTools(item.uri,null,{noPlay:item.type==='folder',menu:more=>openMenu(more,...libraryMenu(item.uri,kind,String(item.type==='folder')))}));
        fragment.append(cell);
        }
        grid.append(fragment);
        for(const img of artwork)observeArtwork(img);
        if(rendered>=items.length) more.remove();
      }
      more.onclick=appendBatch;libraryView.append(more);if(lists||settings.sort==='name')showItems();else appendBatch();
      // Filters that would list nothing are not offered; the playlists inside folders count too.
      if(lists&&all.some(i=>i.type==='folder'))setTimeout(()=>{if(request===libraryRequest)loadFlat().then(done=>{if(done&&request===libraryRequest)syncPills();});},300);
    }catch(e){if(request!==libraryRequest)return;status.textContent=T('Kitaplık yüklenemedi. Yeniden dene.','Couldn\'t load your library. Try again.');const retry=el('button','am-library-retry',T('Yeniden dene','Try Again'));retry.onclick=()=>renderLibrary(kind,folder);libraryView.append(retry);console.warn('[AppleMusicMac] Library view',e);}
  }
  const player=el('section','','');player.id='am-player';player.setAttribute('aria-label',T('Oynatıcı','Player'));
  player.addEventListener('contextmenu',event=>{
    if(popover.contains(event.target))return;
    event.preventDefault();const at={x:event.clientX,y:event.clientY};
    // Over the song (anywhere, with Apple Music's right-click) the song's menu; elsewhere the player's options (#179), as
    // a macOS toolbar offers Customize Toolbar.
    if(S.Player.data?.item?.uri&&(settings.playerMenu!=='track'||event.target.closest('.am-lcd')))openTrackMenu(at);else togglePopover(at,()=>contextEntries('player'));
  });
  const controls=el('div','am-transport');player.append(controls);
  const safe = fn => () => { try { const result=fn();result?.catch?.(()=>notify(T('Bu işlem şu anda kullanılamıyor.','This isn\'t available right now.'))); } catch { notify(T('Oynatıcı henüz hazır değil.','The player isn\'t ready yet.')); } };
  const shuffle=button(T('Karıştır','Shuffle'),'shuffle',safe(()=>S.Player.toggleShuffle()),'am-dim');
  const back=button(T('Önceki parça','Previous'),'back',safe(()=>S.Player.back()));
  // The icon turns at the click, as in Music, instead of after Spotify's playback event (~100-300ms, longer on a
  // Connect device). Until playback follows, syncPlayer keeps it; if it has not 1.2s later, the real state shows again.
  let playWant=null,playCheck=0;const play=button(T('Çal','Play'),'play',safe(()=>{playWant=!S.Player.isPlaying();const result=S.Player.togglePlay();showPlaying(playWant);clearTimeout(playCheck);playCheck=setTimeout(()=>{playWant=null;syncPlayer();},1200);return result;}),'am-play');
  const next=button(T('Sonraki parça','Next'),'next',safe(()=>S.Player.next()));
  const repeat=button(T('Yinele','Repeat'),'repeat',safe(()=>{S.Player.toggleRepeat();setTimeout(syncPlayer,150);}),'am-dim');controls.append(shuffle,back,play,next,repeat);
  playerButton(shuffle,'shuffle');playerButton(back,'previous',T('Önceki','Previous'));playerButton(next,'next',T('Sonraki','Next'));playerButton(repeat,'repeat',T('Yinele','Repeat'));play.dataset.amLocked='play';
  // Podcasts, as Apple Podcasts' player: back 15 and forward 30 seconds in place of previous and next, no shuffle or
  // repeat, and the playback speed beside the other buttons (Spotify's steps). syncPlayer marks an episode (am-episode).
  // The number sits in the middle of the arrow's circle (centre 12, 12.5).
  const skipNumber=(x,n)=>`<text x="${x}" y="14.9" font-size="6.6" font-weight="700" text-anchor="middle" fill="currentColor" stroke="none" style="font-family:var(--am-ui-font,inherit)">${n}</text>`;
  icons.back15='<path d="M4.6 9.4A8 8 0 1 1 4 13"/><path d="M4.6 4.9v4.5h4.5"/>'+skipNumber(12,15);
  icons.forward30='<path d="M19.4 9.4A8 8 0 1 0 20 13"/><path d="M19.4 4.9v4.5h-4.5"/>'+skipNumber(12,30);
  const skipBack=button(T('15 saniye geri','Back 15 Seconds'),'back15',safe(()=>S.Player.skipBack(15000)),'am-skip');
  const skipForward=button(T('30 saniye ileri','Forward 30 Seconds'),'forward30',safe(()=>S.Player.skipForward(30000)),'am-skip');
  back.after(skipBack);next.before(skipForward);
  // Spotify keeps the speed in tenths (1.25 becomes 1.3) and as a float (1.2000000476…): it is rounded for the label.
  const speeds=[.5,.8,.9,1,1.1,1.2,1.3,1.5,1.7,2,2.5,3],speedText=v=>String(Math.round(v*10)/10).replace('.',T(',','.'))+'×';
  const playbackSpeed=()=>S.Platform?.PlayerAPI?._state?.speed||S.Player.origin?._state?.speed||1;
  const speedButton=el('button','am-speed',speedText(1));speedButton.type='button';speedButton.dataset.amPopup='';
  speedButton.setAttribute('aria-label',T('Çalma hızı','Playback Speed'));speedButton.title=speedButton.getAttribute('aria-label');speedButton.setAttribute('aria-haspopup','menu');
  speedButton.addEventListener('click',()=>togglePopover(speedButton,()=>speeds.map(v=>({label:speedText(v),checked:Math.abs(playbackSpeed()-v)<.05,
    action:safe(()=>{const result=S.Platform.PlayerAPI.setSpeed(v);speedButton.textContent=speedText(v);return result;})}))));
  // The centre "LCD" follows Apple Music: artwork, title, a marquee subtitle
  // and a hairline scrubber that is always clickable and thickens on hover.
  const track=el('div','am-player-track');player.append(track);
  const logo=el('span','am-apple','');track.append(logo);
  const lcd=el('div','am-lcd');track.append(lcd);lcd.dataset.amLocked='lcd';
  const fullscreenButton=el('button','am-track-art');fullscreenButton.type='button';fullscreenButton.id='am-fullscreen-toggle';
  fullscreenButton.setAttribute('aria-label',T('Tam ekran','Full Screen'));fullscreenButton.title=T('Tam ekran','Full Screen');
  const cover=el('img','');cover.alt='';cover.decoding='async';cover.hidden=true;
  cover.addEventListener('error',()=>{cover.hidden=true;});
  cover.addEventListener('load',()=>{cover.hidden=false;});
  const expand=el('span','am-art-expand');expand.innerHTML=svg('expand');
  fullscreenButton.append(cover,expand);fullscreenButton.addEventListener('click',toggleFullscreen);
  // The system's Reduce Motion, or mcloud's own (#217, settings.reduceMotion): every check below reads .matches.
  const reducedMotionQuery=matchMedia('(prefers-reduced-motion: reduce)'),reducedMotion={get matches(){return reducedMotionQuery.matches||motionReduced();}};
  const marqueeStep=1000/28;
  function marquee(cls) {
    const root=el('div','am-marquee '+cls),inner=el('span','am-marquee-inner'),first=el('span',''),copy=el('span','');
    copy.setAttribute('aria-hidden','true');inner.append(first,copy);root.append(inner);
    // Scroll only text that overflows, at a constant reading speed (28px/s, a tenth of each loop resting at the start).
    // It moves in whole device pixels: every frame in between would re-run the player's glass filter for no visible
    // change. Every marquee steps on one beat (marqueeStep from the timeline's zero, the rest a whole number of steps),
    // so the title and the subtitle scrolling together re-run the glass once a step, not twice (#217).
    let anim=null;
    function fit() {
      anim?.cancel();anim=null;root.classList.remove('am-marquee-on');
      const width=first.offsetWidth,overflow=width>root.clientWidth+1&&!reducedMotion.matches;
      root.classList.toggle('am-marquee-on',overflow);
      if(!overflow||!inner.animate)return;
      const dpr=window.devicePixelRatio||1,step=marqueeStep/dpr,n=Math.max(1,Math.round((width+48)*dpr)),rest=Math.round(n/9);
      anim=inner.animate([{transform:'translateX(0)'},{transform:'translateX(0)',offset:rest/(n+rest),easing:'steps('+n+')'},{transform:'translateX(-50%)'}],{duration:(n+rest)*step,iterations:Infinity});
      const now=document.timeline?.currentTime;if(now!=null)anim.startTime=Math.ceil(now/step)*step;
    }
    if(typeof ResizeObserver==='function')new ResizeObserver(fit).observe(root);marquees.add(fit);
    // parts: [{text,uri?}], the names that open their page (lcdLinks 'spotify').
    let shown=null;
    return {root,set(text,parts){const key=parts?JSON.stringify(parts):text;if(shown===key)return;shown=key;
      for(const node of [first,copy])if(parts)node.replaceChildren(...parts.map(p=>{if(!p.uri)return p.text;const link=el('span','am-lcd-link',p.text);link.dataset.uri=p.uri;link.draggable=true;return link;}));else node.textContent=text;
      root.title=text;fit();}};
  }
  const text=el('div','am-lcd-text'),titleRow=el('div','am-title-row');
  const title=marquee('am-track-title'),subtitle=marquee('am-track-subtitle');
  const star=button(T('Beğenilen Şarkılar\'a ekle','Add to Liked Songs'),'star',safe(()=>{S.Player.toggleHeart();setTimeout(syncPlayer,300);}),'am-star');
  // As in Apple Music, the title and the artist — album line ask where to go; as links, the title opens the album.
  for(const line of [title.root,subtitle.root]){
    line.setAttribute('role','button');line.tabIndex=0;line.setAttribute('aria-haspopup','menu');
    line.addEventListener('click',event=>{
      if(settings.lcdLinks!=='spotify')return togglePopover(line,subtitleMenu);
      const item=S.Player.data?.item;openUri(line===title.root?item?.album?.uri||item?.metadata?.album_uri||item?.uri:event.target.closest?.('.am-lcd-link')?.dataset.uri);
    });
    line.addEventListener('keydown',event=>{if(event.key==='Enter'||event.key===' '){event.preventDefault();togglePopover(line,subtitleMenu);}});
  }
  titleRow.append(title.root,star);text.append(titleRow,subtitle.root);
  const more=button(T('Diğer seçenekler','More'),'more',()=>openTrackMenu(more),'am-more');
  lcd.append(fullscreenButton,text,more);playerButton(star,'love',T('Beğen','Like'));playerButton(more,'more',T('Diğer','More'));
  const scrub=el('div','am-scrub');
  const elapsed=el('span','am-time am-time-elapsed'),remaining=el('span','am-time am-time-remaining');
  const bar=el('span','am-bar'),barFill=el('span','am-bar-fill');bar.append(barFill);
  const seek=el('input','am-seek');seek.type='range';seek.min='0';seek.max='1000';seek.value='0';seek.setAttribute('aria-label',T('Çalma konumu','Playback position'));
  scrub.append(elapsed,remaining,bar,seek);track.append(scrub);
  let dragging=false,shownFraction=-1;
  function setScrubbing(on){track.classList.toggle('am-scrubbing',on);if(on)renderProgress(dragging?Number(seek.value)/1000:S.Player.getProgressPercent?.()||0,true);}
  seek.addEventListener('pointerenter',()=>setScrubbing(true));
  // Mouse users leave scrub mode with the pointer; keyboard focus keeps it open.
  const keyboardFocus=()=>seek.matches(':focus-visible');
  seek.addEventListener('pointerleave',()=>{if(!dragging&&!keyboardFocus())setScrubbing(false);});
  seek.addEventListener('pointerdown',()=>{dragging=true;setScrubbing(true);});
  seek.addEventListener('input',()=>{dragging=true;renderProgress(Number(seek.value)/1000,true);});
  seek.addEventListener('change',()=>{
    dragging=false;const d=S.Player.getDuration?.();
    if(d)safe(()=>S.Player.seek(Math.round(Number(seek.value)/1000*d)))();
    if(!seek.matches(':hover')&&!keyboardFocus())setScrubbing(false);
  });
  window.addEventListener('pointerup',()=>{if(!dragging)return;dragging=false;if(!seek.matches(':hover'))setScrubbing(false);});
  seek.addEventListener('focus',()=>{if(keyboardFocus())setScrubbing(true);});
  seek.addEventListener('blur',()=>{if(!seek.matches(':hover'))setScrubbing(false);});
  // Digits roll like SwiftUI's numericText transition; a length change just swaps.
  function rollText(node,value,down) {
    const old=node.dataset.value??'';if(old===value)return;node.dataset.value=value;
    if(old.length!==value.length||reducedMotion.matches||!track.classList.contains('am-scrubbing')){
      node.replaceChildren(...[...value].map(c=>{const slot=el('span','am-digit');slot.append(el('span','',c));return slot;}));return;
    }
    [...value].forEach((c,i)=>{
      const slot=node.children[i],current=slot.lastElementChild;if(current.textContent===c)return;
      slot.querySelectorAll('.am-digit-out').forEach(n=>n.remove());
      current.className='am-digit-out'+(down?' am-down':'');slot.append(el('span','am-digit-in'+(down?' am-down':''),c));
      setTimeout(()=>current.remove(),400);
    });
  }
  function renderProgress(fraction,jump) {
    fraction=Math.min(1,Math.max(0,fraction||0));
    // Ease between the 1 s player ticks; jump on seeks, drags and track changes.
    const smooth=!jump&&previousPlaying&&!reducedMotion.matches&&Math.abs(fraction-shownFraction)<.02;
    // Step once per device pixel the bar actually moves (a few per second) instead of every frame,
    // since each frame behind the Liquid Glass player re-runs its filter.
    const steps=smooth?Math.max(1,Math.round(Math.abs(fraction-shownFraction)*bar.offsetWidth*(window.devicePixelRatio||1))):0;
    barFill.style.transition=smooth?'transform 1s steps('+steps+')':'none';
    if(Math.abs(fraction-shownFraction)>.0001){barFill.style.transform='scaleX('+fraction.toFixed(4)+')';shownFraction=fraction;}
    if(!dragging){const position=String(Math.round(fraction*1000));if(seek.value!==position)seek.value=position;}
    // The Now Playing pane (sidebar-only mode) holds the scrubber and always shows the times.
    if(track.classList.contains('am-scrubbing')||scrub.parentElement!==track){
      const duration=S.Player.getDuration?.()||0,position=fraction*duration;
      rollText(elapsed,duration?formatTime(position):'',false);rollText(remaining,duration?'−'+formatTime(duration-position):'',true);
    }
  }
  const extras=el('div','am-player-extras');player.append(extras);
  const lyricsButton=button(T('Spicy Lyrics sözlerini aç / kapat','Show / hide Spicy Lyrics'),'lyrics',toggleSpicyLyrics);
  lyricsButton.id='am-lyrics-toggle';
  const popupLyricsButton=button(T('Spicy Lyrics açılır pencere','Spicy Lyrics popup'),'popup',()=>runSpicyControl('SpicyLyrics_PopupLyricsButton'));popupLyricsButton.hidden=true;
  // Spotify Connect opens its device list in the right panel, shown as the same glass sheet as the queue.
  const connectButton=button(T('Bir cihaza bağlan','Connect to a device'),'devices',()=>{
    const native=nativeConnect();
    if(native)native.click();else notify(T('Cihaz seçimi bu Spotify sürümünde kullanılamıyor.','Device selection is not available in this version of Spotify.'));
  });
  playerButton(lyricsButton,'lyrics',T('Sözler','Lyrics'));playerButton(popupLyricsButton,'popup-lyrics',T('Sözler penceresi','Lyrics popup'));playerButton(connectButton,'connect',T('Cihazlar','Devices'));
  const queueButton=button(T('Çalma sırası','Playing Next'),'queue',()=>{
    // With the Now Playing pane open, Playing Next shows inside it (npQueueShow, #182), unless settings.npQueue keeps Spotify's panel.
    const b=document.body.classList;if(settings.npQueue!=='spotify'&&b.contains('am-np-open')&&!b.contains('am-np-full'))return npQueueShow(!npQueueOn);
    const native=root.querySelector('[data-testid="control-button-queue"]');
    if(native)native.click();
    else notify(T('Çalma sırası bu Spotify sürümünde kullanılamıyor.','The queue is not available in this version of Spotify.'));
  });
  extras.append(speedButton,popupLyricsButton,lyricsButton,connectButton,playerButton(queueButton,'queue'));
  // Volume follows Apple Music: resting on the speaker opens a capsule with a thick level bar over the
  // lyrics and queue buttons; the speaker mutes and brings back the previous level.
  const volumeWrap=el('div','am-volume-wrap'),volumeCapsule=el('div','am-volume-capsule');
  const volume=el('input','am-volume');volume.type='range';volume.min='0';volume.max='1';volume.step='.01';volume.setAttribute('aria-label',T('Ses seviyesi','Volume'));
  let unmutedVolume=.5,volumeIcon='volume',volumeTimer=0,wheelAccum=0,wheelTimer=0;
  const volumeButton=button(T('Sesi kapat / aç','Mute / unmute'),'volume',safe(()=>setVolume(S.Player.getVolume()>0?0:unmutedVolume)),'am-volume-button');
  function renderVolume(level) {
    volume.style.setProperty('--am-level',(level*100).toFixed(1)+'%');
    const icon=level<=0?'volumeMuted':level<.34?'volume1':level<.67?'volume2':'volume';
    if(icon!==volumeIcon){volumeIcon=icon;volumeButton.innerHTML=svg(icon);}
  }
  function setVolume(level) {
    level=Math.round(Math.min(1,Math.max(0,level))*100)/100;if(level>0)unmutedVolume=level;
    S.Player.setVolume(level);volume.value=String(level);renderVolume(level);
  }
  function openVolume(open,delay){clearTimeout(volumeTimer);volumeTimer=setTimeout(()=>player.classList.toggle('am-volume-open',open),delay);}
  volume.addEventListener('input',safe(()=>setVolume(Number(volume.value))));
  volumeWrap.addEventListener('pointerenter',()=>openVolume(true,player.classList.contains('am-volume-open')?0:500));
  // Range inputs count as :focus-visible even after a click, so keyboard focus is told apart by hover instead.
  volumeWrap.addEventListener('pointerleave',()=>openVolume(false,400));
  volumeWrap.addEventListener('focusin',()=>{if(!volumeWrap.matches(':hover'))openVolume(true,0);});
  volumeWrap.addEventListener('focusout',event=>{if(!volumeWrap.contains(event.relatedTarget)&&!volumeWrap.matches(':hover'))openVolume(false,0);});
  volumeCapsule.append(volume);volumeWrap.append(volumeCapsule,volumeButton);extras.append(volumeWrap);playerButton(volumeWrap,'volume',T('Ses','Volume'));
  // Which player buttons show: settings.playerHidden lists the ids to hide, by a rule on the tagged node wherever it is
  // (Now Playing's sidebar pane moves some of them out of the player), so nothing re-renders. The Player tab draws a small
  // bar from the buttons tagged at that moment (placeholders for the track, no real text) that follows each pick.
  const hiddenButtons=el('style','');hiddenButtons.id='am-player-hidden';document.head.append(hiddenButtons);
  function playerButtons() {
    const zone=n=>n.closest('.am-transport')?0:n.closest('.am-player-track')?1:2,seen=new Set();
    return [...document.querySelectorAll('[data-am-button],[data-am-locked]')].filter(n=>!n.closest('#am-settings')&&!n.hidden).map(n=>({
      id:n.dataset.amButton||n.dataset.amLocked,locked:!n.dataset.amButton,zone:zone(n),icon:n.querySelector('svg')?.outerHTML||'',
      label:n.dataset.amLabel||n.getAttribute('aria-label')||n.dataset.amButton||'',
    })).filter(b=>!seen.has(b.id)&&seen.add(b.id));
  }
  const toggleButton=id=>setSetting('playerHidden',settings.playerHidden.includes(id)?settings.playerHidden.filter(x=>x!==id):[...settings.playerHidden,id]);
  defineSetting({key:'playerHidden',group:'player',rank:2,label:T('Düğmeler','Buttons'),type:'custom',default:[],wide:true,
    note:T('Gizlemek ya da göstermek için dokun. Çal, şarkı adı ve ilerleme çubuğu hep kalır.','Tap to hide or show. Play, the title and the scrubber always stay.'),
    valid:v=>Array.isArray(v)&&v.every(id=>typeof id==='string'),
    apply:v=>{hiddenButtons.textContent=v.length?v.map(id=>'[data-am-button="'+CSS.escape(id)+'"]').join(',')+'{display:none!important}':'';},
    context:['player'],menu:()=>playerButtons().filter(b=>!b.locked).map(b=>({name:T('Düğme: ','Button: ')+b.label,label:b.label,checked:()=>!settings.playerHidden.includes(b.id),toggle:()=>toggleButton(b.id)})),
    // Drawn from the buttons there are now (a hidden one, such as Now Playing's while its pane is off, is left out), and
    // drawn again when another setting changes that list.
    render() {
      const node=el('div','am-pb'),bar=el('div','am-pb-bar'),chips=el('div','am-pb-chips');let marks=[],drawn='';
      node.setAttribute('role','group');bar.setAttribute('aria-hidden','true');node.append(bar,chips);
      const draw=buttons=>{
        const zones=[el('div','am-pb-zone'),el('div','am-pb-lcd'),el('div','am-pb-zone')];bar.replaceChildren(...zones);chips.replaceChildren();marks=[];
        zones[1].append(el('span','am-pb-art'),el('span','am-pb-lines'));
        for(const b of buttons){
          if(b.id==='lcd')continue;
          const icon=el('span','am-pb-icon'+(b.locked?' am-pb-locked':''));icon.innerHTML=b.icon;zones[b.zone].append(icon);
          if(b.locked)continue;
          const chip=el('button','am-pb-chip');chip.type='button';chip.setAttribute('role','switch');chip.dataset.id=b.id;
          chip.innerHTML=b.icon;chip.append(el('span','',b.label));chip.onclick=()=>toggleButton(b.id);chips.append(chip);marks.push([b.id,icon,chip]);
        }
      };
      return {node,sync:()=>{
        const buttons=playerButtons(),ids=buttons.map(b=>b.id).join();if(ids!==drawn){drawn=ids;draw(buttons);}
        marks.forEach(([id,icon,chip])=>{const shown=!settings.playerHidden.includes(id);icon.classList.toggle('am-pb-off',!shown);chip.setAttribute('aria-checked',String(shown));});
      }};
    }});

  try{renderVolume(S.Player.getVolume());volume.value=String(S.Player.getVolume());}catch{}
  // Scrolling over the volume control opens it and nudges the level along an audio-taper (perceptual) curve.
  volumeWrap.addEventListener('wheel',event=>{
    if(!event.deltaY)return;event.preventDefault();openVolume(true,0);
    clearTimeout(wheelTimer);wheelTimer=setTimeout(()=>{wheelAccum=0;},150);
    const dy=event.deltaMode===1?event.deltaY*40:event.deltaMode===2?event.deltaY*800:event.deltaY;
    if(wheelAccum&&Math.sign(dy)!==Math.sign(wheelAccum))wheelAccum=0;
    wheelAccum+=dy;
    if(Math.abs(wheelAccum)<60)return;
    const dir=-Math.sign(wheelAccum);
    wheelAccum=0;
    try{
      const v=S.Player.getVolume();
      if((dir>0&&v>=1)||(dir<0&&v<=0))return;
      const next=Math.round(Math.min(1,Math.max(0,Math.sqrt(v)+dir*.05))**2*100)/100;
      setVolume(dir>0?Math.max(v+.01,next):Math.min(v-.01,next));
    }catch{}
  },{passive:false});
  document.body.append(player);
  // Liquid Glass, fitted to macOS's own glass. Apple Music's player is an NSGlassView, a private subclass of
  // NSGlassEffectView; a test app (github.com/emribilemir/liquid-glass-research) put the same glass over test patterns and over the scene behind
  // Music's real player, and these parameters minimise the difference to it. macOS glass turns diffuse when its
  // window is in the background; the theme keeps the focused look throughout, which is the one that reads as
  // Liquid Glass. The filter:
  //  - a slight blur and a bend at the rim (the outermost ~2px show the page 15-16px further in, so the edge
  //    mirrors what is just inside it; flat from 14px in), drawn at device resolution: the outermost 2px hold
  //    four steps of the bend on a 2x screen, which keeps the fold as soft as Apple's;
  //  - a highlight along the top and bottom edges (none at the round ends' middles): the outermost device pixel
  //    mixes 13% toward ~2x white, fading over ~5px;
  //  - a "darken" halo: bright detail is pulled toward its darker surroundings (a min with a 13.5px blur,
  //    mixed in at 70%) while dark detail stays, so fine bright lines dim and edges shade into bright areas but
  //    blacks never lift; a plain blur could not match both the sharp detail and the wide shading;
  //  - a tone by luminance that keeps the hue (with a slight gain on colour around it): black lifts to 32, mid grey
  //    to ~130, white comes down to 185;
  //  - no saturation boost at the user's Liquid Glass setting it was fitted at (the leftmost).
  const glass=document.createElementNS('http://www.w3.org/2000/svg','svg');
  glass.setAttribute('aria-hidden','true');glass.setAttribute('width','0');glass.setAttribute('height','0');glass.style.position='absolute';
  const glassStates={
    focused:{pre:.4,post:0,darken:.7,darkenBlur:13.5,gain:1.05,lensAt:[0,.5,1,1.5,2,3,4,6,9,14],lens:[15,15.6,16.1,15.7,12.25,10.9,7.5,5,.75,0],
      // Highlight along the top and bottom edges, every 0.5px from the edge, mixed toward 2x white (fitted to Apple
      // Music's own frames: stronger and it overshoots over bright artwork).
      highlight:[.13,.085,.032,.019,.014,.011,.009,.007,.005,.004,.003,.002,.001,.0005,0],highlightTo:2,highlightPow:3.5,
      tone:[32,36,45,56,65,71,78,86,90,96,102,109,116,120,122,125,130,135,141,147,152,156,156,157,161,167,170,170,174,178,179,181,185]},
  };
  // The carousel arrows are 22pt wide, so the panel's bend (15px at the rim, gone 14px in) would fold the whole arrow;
  // Apple's keeps the page readable through it. The same curve, at half the shift over two thirds of the depth.
  glassStates.arrow={...glassStates.focused,lens:glassStates.focused.lens.map(v=>+(v*.5).toFixed(2)),lensAt:glassStates.focused.lensAt.map(v=>+(v*2/3).toFixed(2))};
  // On wide-gamut (P3) Macs Chromium converts the recombined map from sRGB to P3 before displacing, and that
  // mixes channels: red took ~18% of green, so a vertical shift also shifted the page up to ~2.7px sideways. The
  // map therefore arrives as two grey images (greys survive the conversion) recombined as R=G=x shift and B=y
  // shift: red gains nothing when green equals it, and blue's ~9% share of x is compensated in glassLens().
  // The tone is stored as the offset to add at each luminance, (out-in+1)/2, so colours move with their luminance
  // instead of each channel on its own curve.
  const glassFilter=(id,state)=>{
    const tone=`type="table" tableValues="${state.tone.map((t,k)=>((t/255-state.gain*k/32+1)/2).toFixed(4)).join(' ')}"`;
    const darken=state.darken?`<feGaussianBlur stdDeviation="${state.darkenBlur}" edgeMode="duplicate" result="halo"/><feBlend in="core" in2="halo" mode="darken"/><feComposite in="core" operator="arithmetic" k2="${(1-state.darken).toFixed(2)}" k3="${state.darken}"/>`:'';
    const peakHighlight=state.highlight[0];
    return `<filter id="${id}" x="0" y="0" width="100%" height="100%" color-interpolation-filters="sRGB"><feImage result="mx" preserveAspectRatio="none"/><feImage result="my" preserveAspectRatio="none"/><feImage result="mh" preserveAspectRatio="none"/><feColorMatrix in="mx" values="1 0 0 0 0 1 0 0 0 0 0 0 0 0 0 0 0 0 0 1" result="x"/><feColorMatrix in="my" values="0 0 0 0 0 0 0 0 0 0 0 0 1 0 0 0 0 0 0 1" result="y"/><feComposite in="x" in2="y" operator="arithmetic" k2="1" k3="1" result="map"/><feGaussianBlur in="SourceGraphic" stdDeviation="${state.pre}" edgeMode="duplicate" result="soft"/><feDisplacementMap in="soft" in2="map" xChannelSelector="R" yChannelSelector="B" result="core"/>${state.post?`<feGaussianBlur stdDeviation="${state.post}" edgeMode="duplicate"/>`:''}${darken}<feColorMatrix values="1 0 0 0 0 0 1 0 0 0 0 0 1 0 0 0 0 0 0 1" result="glass"/><feColorMatrix values=".2126 .7152 .0722 0 0 .2126 .7152 .0722 0 0 .2126 .7152 .0722 0 0 0 0 0 1 0"/><feComponentTransfer result="tone"><feFuncR ${tone}/><feFuncG ${tone}/><feFuncB ${tone}/></feComponentTransfer><feComposite in="glass" in2="tone" operator="arithmetic" k2="${state.gain}" k3="2" k4="-1"/><feComposite in2="mh" operator="arithmetic" k1="${-peakHighlight}" k2="1" k3="${(state.highlightTo*peakHighlight).toFixed(4)}"/></filter>`;
  };
  // The sidebar glow (user.css) saturates and brightens hard so that small covers reach its edge; this soft
  // ceiling keeps large coloured areas, such as playlist headers under the sidebar, from blowing out.
  const glowCap='tableValues="0 .1 .2 .3 .4 .48 .55 .6 .63 .65 .66"';
  // Light mirrors it as a floor: the dark ceiling turned the white page grey along the sidebar's edge.
  const glowCapLight='tableValues=".34 .35 .37 .4 .45 .52 .6 .7 .8 .9 1"';
  // The player's glass is toolbarLens (below); the toast keeps this filter: it fades in with opacity, and an element
  // below 1 opacity is its children's backdrop root, which would blank the three-layer glass while it fades.
  // Spotify draws its playing equaliser as a green GIF, out of reach of the colour variables; #am-accent-fill keeps
  // its shape (and animation) and fills it with the accent (user.css sets the flood colour).
  glass.innerHTML=glassFilter('am-glass-chevron',glassStates.arrow)+glassFilter('am-glass-arrow',glassStates.arrow)+glassFilter('am-glass-toast',glassStates.focused)+glassFilter('am-glass-toast-1',glassStates.focused)+glassFilter('am-glass-toast-2',glassStates.focused)
    +`<filter id="am-glow-cap" color-interpolation-filters="sRGB"><feComponentTransfer><feFuncR type="table" ${glowCap}/><feFuncG type="table" ${glowCap}/><feFuncB type="table" ${glowCap}/></feComponentTransfer></filter>`
    +`<filter id="am-glow-cap-light" color-interpolation-filters="sRGB"><feComponentTransfer><feFuncR type="table" ${glowCapLight}/><feFuncG type="table" ${glowCapLight}/><feFuncB type="table" ${glowCapLight}/></feComponentTransfer></filter>`
    +'<filter id="am-accent-fill" color-interpolation-filters="sRGB"><feFlood/><feComposite in2="SourceAlpha" operator="in"/></filter>'
    // Save to Your Library plays a Lottie animation with Spotify's greens baked into the file. #am-accent-swap masks
    // the green (3 × (G − R): greys, the white plus and the dark tick have G = R) and floods it with the accent. A mask
    // rather than a colour matrix: on a P3 display the filter sees #1ed760 as #64ce6c (measured on macOS).
    +'<filter id="am-accent-swap" color-interpolation-filters="sRGB"><feColorMatrix values="0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 -3 3 0 0 0" result="green"/>'
    +'<feFlood/><feComposite in2="green" operator="in"/><feComposite in2="SourceAlpha" operator="in" result="tint"/>'
    +'<feComposite in="SourceGraphic" in2="green" operator="out" result="rest"/><feComposite in="tint" in2="rest" operator="arithmetic" k2="1" k3="1"/></filter>';
  // Spotify's live search results take macOS 27 Music's suggestions glass, fitted to the user's screenshot over the same
  // page: user.css blurs the page 21pt, then this matrix moves every colour to one dark level by luminance (44 + .044 L)
  // and keeps its colour, raised and clipped, so the panel stays dark under bright tiles yet carries their hue. Checked
  // in the macOS client over that page: 1.55 from Apple, colour 1.00 and lightness 46.6 against Apple's 46.7 (a blur and
  // saturate with a tint got 8.2 and 0.75). The gain is 1.14 there because Spotify filters in Display P3 on macOS; in
  // sRGB (headless Chromium, most Windows screens) 1.078 matched, so this one gives a little more colour there.
  const searchTone=(()=>{const k=[.2126,.7152,.0722],a=43.7/255,b=.044,g=1.14;return [0,1,2].map(c=>k.map((v,j)=>((j===c?g:0)+(b-g)*v).toFixed(4)).join(' ')+' 0 '+a.toFixed(4)).join(' ')+' 0 0 0 1 0';})();
  glass.insertAdjacentHTML('beforeend',`<filter id="am-search-glass" color-interpolation-filters="sRGB"><feColorMatrix values="${searchTone}"/></filter>`);
  document.body.append(glass);applyGlassScheme();
  // sRGB transfer functions, for undoing P3's blue row (B' = .0171R + .0724G + .9108B in linear light).
  const linear=v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4,encode=v=>v<=.0031308?v*12.92:1.055*v**(1/2.4)-.055;
  const wideGamut=matchMedia('(color-gamut: p3)').matches;
  function glassLens(filterId,node,state) {
    const filter=glass.querySelector('#'+filterId),maps=filter.querySelectorAll('feImage'),glassShift=filter.querySelector('feDisplacementMap');let glassSize='';
    // Inward shift (px) by distance from the edge (px), linear between the points.
    const at=state.lensAt,shift=state.lens,peak=Math.max(...shift);
    const shiftAt=edge=>{if(edge>=at[at.length-1])return 0;let i=0;while(edge>at[i+1])i++;return shift[i]+(shift[i+1]-shift[i])*(edge-at[i])/(at[i+1]-at[i]);};
    const hl=state.highlight,highlightAt=edge=>{const f=edge/.5;if(f>=hl.length-1)return 0;const i=Math.floor(f);return (hl[i]+(hl[i+1]-hl[i])*(f-i))/hl[0];};
    const draw=()=>{
      // Drawn at device resolution and redrawn only on resize or a change of screen: the bend and the highlight
      // live in the outermost few pixels. Scrolling frame times were measured unchanged against a CSS-size map.
      const w=node.offsetWidth,h=node.offsetHeight,k=devicePixelRatio||1;if(!w||!h||glassSize===w+'x'+h+'@'+k)return;glassSize=w+'x'+h+'@'+k;
      const W=Math.round(w*k),H=Math.round(h*k),r=Math.min(w,h)/2,canvas=document.createElement('canvas');canvas.width=W;canvas.height=H;
      const context=canvas.getContext('2d'),images=[0,1,2].map(()=>context.createImageData(W,H)),[mx,my,mh]=images.map(image=>image.data);
      for(let y=0;y<H;y++)for(let x=0;x<W;x++){
        // The vector to the pill's centre line is the rim's inward normal; the maps hold its x/y shift. A pill stands
        // upright too (the carousel arrows), so the centre line runs along its longer side.
        const px=(x+.5)/k,py=(y+.5)/k,dx=Math.min(w-r,Math.max(r,px))-px,dy=Math.min(h-r,Math.max(r,py))-py,length=Math.hypot(dx,dy)||1,edge=Math.max(0,r-length),t=shiftAt(edge)/peak/length,i=(y*W+x)*4;
        const xv=Math.round(128+127*t*dx),yv=(128+127*t*dy)/255;
        mx[i]=mx[i+1]=mx[i+2]=xv;my[i]=my[i+1]=my[i+2]=Math.round(255*(wideGamut?encode(Math.min(1,Math.max(0,(linear(yv)-.0895*linear(xv/255))/.9108))):yv));
        mh[i]=mh[i+1]=mh[i+2]=Math.round(255*highlightAt(edge)*Math.abs(dy/length)**state.highlightPow);mx[i+3]=my[i+3]=mh[i+3]=255;
      }
      images.forEach((image,n)=>{context.putImageData(image,0,0);maps[n].setAttribute('href',canvas.toDataURL());maps[n].setAttribute('width',w);maps[n].setAttribute('height',h);});
      glassShift.setAttribute('scale',2*peak);
    };
    if(typeof ResizeObserver==='function')new ResizeObserver(draw).observe(node);draw();
    const watchResolution=()=>matchMedia(`(resolution: ${devicePixelRatio||1}dppx)`).addEventListener('change',()=>{draw();watchResolution();},{once:true});watchResolution();
  }
  toastSlots.forEach((slot,i)=>glassLens('am-glass-toast'+(i?'-'+i:''),slot.t,glassStates.focused));
  // Spotify's carousel arrows are all one size, so one lens serves them all: its map is drawn on a hidden probe of that size.
  const arrowProbe=el('div','am-chevron-probe');document.body.append(arrowProbe);glassLens('am-glass-chevron',arrowProbe,glassStates.arrow);
  // The artist and search shelves' arrows are circles, so theirs is drawn apart.
  const roundProbe=el('div','am-chevron-probe am-arrow-probe');document.body.append(roundProbe);glassLens('am-glass-arrow',roundProbe,glassStates.arrow);
  // Menus (ours and Spotify's): macOS 27's NSMenu, fitted over 45° stripes (research/menus/REPORT.md §9-11). The page
  // blurs (6.8pt) and bends near the rim: the edge shows the page ~29pt inward at 3pt from it, nothing moves past 18pt,
  // and the bend turns over the last 40pt before each corner (fitted; a bend square to the edge missed twice as much).
  // No darken halo: it brought the fit closer over stripes but changed real pages by ~1/255 on average, for half the
  // lens's extra cost while the page moved under a menu. Then Apple's tone (below); the rim is CSS shadows (user.css).
  // Each open menu has one filter on its own backdrop-filter, as the toast does. Its map is nine pieces: four corners at
  // device resolution, four one-pixel edges stretched along the menu, a neutral flood between; drawn once per screen
  // scale and corner size, so opening a menu only places them.
  const menuGlass=(()=>{
    const at=[0,1,2,3,4,5,6,7,8,9,10,11,12,13,15,18],bend=[46,41,34,29,24.2,20.6,17.5,14.8,12.35,10.1,8.2,6.5,5.15,3.9,1.95,0],peak=46,radius=13,turn=40;
    const shiftAt=d=>{if(d>=18)return 0;let i=0;while(d>at[i+1])i++;return bend[i]+(bend[i+1]-bend[i])*(d-at[i])/(at[i+1]-at[i]);};
    const parts=['tl','t','tr','l','r','bl','b','br'],drawn=new Map(),slots=[],watched=new WeakSet();
    // Apple's menu tone (menuTonePoints, by luminance), the colour around it kept (x1.05), no channel under 32. Colour steps only, which Skia folds
    // into one pass reading the bent page once: luminance rides in alpha as L/2 + 1/2 through the table (a colour stored
    // premultiplied by an alpha near 0 would be lost) and is added back. 4.2 from Apple over 16 surfaces, the CSS fill 19.6.
    const tone=menuToneMarkup(menuTonePoints);
    // The pieces of a box 2C + 1 device pixel wide and high: its corners and the single pixels between them.
    const pieces=(k,C)=>{
      const key=k+'/'+C;if(drawn.has(key))return drawn.get(key);
      const N=Math.round(C*k),S=2*N+1,w=S/k,canvas=document.createElement('canvas'),context=canvas.getContext('2d'),image=context.createImageData(S,S),m=image.data;
      for(let y=0;y<S;y++)for(let x=0;x<S;x++){
        const px=(x+.5)/k,py=(y+.5)/k,qx=Math.abs(px-w/2)-(w/2-radius),qy=Math.abs(py-w/2)-(w/2-radius);
        const d=radius-Math.hypot(Math.max(qx,0),Math.max(qy,0))-Math.min(Math.max(qx,qy),0);
        // Inward: toward the box inset by C, so the direction turns over the last C before a corner.
        const dx=Math.min(w-C,Math.max(C,px))-px,dy=Math.min(w-C,Math.max(C,py))-py,length=Math.hypot(dx,dy),t=length?shiftAt(Math.max(0,d))/peak/length:0;
        const i=(y*S+x)*4,xv=Math.round(128+127*t*dx),yv=(128+127*t*dy)/255;
        m[i]=m[i+1]=xv;m[i+2]=Math.round(255*(wideGamut?encode(Math.min(1,Math.max(0,(linear(yv)-.0895*linear(xv/255))/.9108))):yv));m[i+3]=255;
      }
      // putImageData: Chrome left the last rows of a one-pixel-wide drawImage cut transparent.
      const cut=(sx,sy,sw,sh)=>{canvas.width=sw;canvas.height=sh;context.putImageData(image,-sx,-sy,sx,sy,sw,sh);return canvas.toDataURL();};
      const p={N,tl:cut(0,0,N,N),t:cut(N,0,1,N),tr:cut(N+1,0,N,N),l:cut(0,N,N,1),r:cut(N+1,N,N,1),bl:cut(0,N+1,N,N),b:cut(N,N+1,1,N),br:cut(N+1,N+1,N,N)};
      drawn.set(key,p);return p;
    };
    // A map piece whose href is set paints nothing until its image has loaded again, even the same one: a menu showed a
    // sharp square at a corner for its first frames. So a slot keeps the pieces it has loaded (its key: scale and corner
    // size), a menu moves to a free slot whose pieces fit it, and a slot loads new ones only when none does. Slots for
    // the usual corner (menus taller than 80px) and for one- and two-row menus (24px rows) are loaded at start.
    const cornerOf=(w,h,k)=>Math.max(1,Math.min(turn,Math.floor(Math.min(w,h)/2*k)/k));
    // Liquid Glass reads clearer on small things (Apple Music's one-row New Playlist submenu looks like the player's
    // glass): one- and two-row menus, those under 80px, blur 1.5px instead of 6.8 (picked by eye, 2026-11-02).
    const thinBlur=1.5;
    // size: the ResizeObserver's border box, unrounded and unscaled (offsetWidth rounds; the opening animation scales).
    const place=(slot,size)=>{
      const w=size?size.inlineSize:slot.node?.offsetWidth,h=size?size.blockSize:slot.node?.offsetHeight,k=devicePixelRatio||1;if(!w||!h)return;
      const C=cornerOf(w,h,k),key=k+'/'+C,other=slot.key!==key&&slot.node&&slots.find(s=>!s.node&&s.key===key);
      if(other){const node=slot.node;slot.watch.unobserve(node);slot.node=null;other.node=node;node.dataset.amGlass=other.i;other.watch.observe(node);place(other,size);return;}
      const p=pieces(k,C),c=p.N/k;slot.key=key;const blur=String(C<turn?thinBlur:6.8);if(slot.blur.getAttribute('stdDeviation')!==blur)slot.blur.setAttribute('stdDeviation',blur);
      const box={tl:[0,0,c,c],t:[c,0,w-2*c,c],tr:[w-c,0,c,c],l:[0,c,c,h-2*c],r:[w-c,c,c,h-2*c],bl:[0,h-c,c,c],b:[c,h-c,w-2*c,c],br:[w-c,h-c,c,c]};
      for(const image of slot.images){const part=image.dataset.piece;if(image.getAttribute('href')!==p[part])image.setAttribute('href',p[part]);box[part].forEach((v,n)=>image.setAttribute(['x','y','width','height'][n],Math.max(0,v)));}
    };
    const newSlot=(C=turn)=>{
      const slot={i:slots.length},k=devicePixelRatio||1,p=pieces(k,C);slots.push(slot);
      glass.insertAdjacentHTML('beforeend',`<filter id="am-menu-glass-${slot.i}" x="0" y="0" width="100%" height="100%" color-interpolation-filters="sRGB"><feFlood flood-color="rgb(128,128,128)" result="n"/>${parts.map(p=>`<feImage data-piece="${p}" result="${p}" preserveAspectRatio="none"/>`).join('')}<feMerge result="map"><feMergeNode in="n"/>${parts.map(p=>`<feMergeNode in="${p}"/>`).join('')}</feMerge><feGaussianBlur in="SourceGraphic" stdDeviation="${C<turn?thinBlur:6.8}" edgeMode="duplicate" result="soft"/><feDisplacementMap in="soft" in2="map" xChannelSelector="R" yChannelSelector="B" scale="${2*peak}"/>${tone}</filter>`);
      slot.images=[...glass.lastElementChild.querySelectorAll('feImage')];slot.blur=glass.lastElementChild.querySelector('feGaussianBlur');slot.watch=new ResizeObserver(entries=>place(slot,entries[0].borderBoxSize?.[0]));
      for(const image of slot.images)image.setAttribute('href',p[image.dataset.piece]);slot.key=k+'/'+C;applyGlassScheme();
      return slot;
    };
    // The theme's menu and submenu, Spotify's menu and submenu, then one- and two-row menus (34px and 58px tall).
    for(const C of [turn,turn,turn,turn,17,29])newSlot(C);
    const attach=node=>{
      const slot=slots.find(s=>!s.node)||newSlot();
      slot.node=node;node.dataset.amGlass=slot.i;slot.watch.observe(node);place(slot);
    };
    // Spotify's menus: each list in a [data-tippy-root] of its own, appended to body or, for some submenus (Add to
    // playlist), inside the parent menu's list; a few open inside a song preview's card or a sheet (Shared with's Listener ▾: Leave playlist),
    // a sheet watched from when it takes focus, as it does on opening. The glass goes on the root (user.css draws it
    // in its ::before), never on the list: a backdrop-filter makes the list the containing block of a submenu inside
    // it, which its scrolling then clipped away. Lists can be replaced inside a root.
    const sync=()=>{
      const fresh=spotifyText('web-player.aligned-curation.contextmenu.new-playlist');
      for(const slot of slots)if(slot.node&&!slot.node.isConnected){slot.watch.unobserve(slot.node);slot.node=null;}
      for(const tip of document.querySelectorAll('body > [data-tippy-root],:is(dialog,[role="dialog"],[data-am-preview]) [data-tippy-root],[data-am-menu]')){if(!watched.has(tip)){watched.add(tip);tips.observe(tip,{childList:true,subtree:true});}
        // Spotify puts a closed submenu (Add to playlist) back when it opens again, still marked with a slot another
        // menu took meanwhile: its glass then drew that menu's map. A root is attached whenever its slot is not its own.
        // Spotify 1.3.10's Encore menus: the list is a div, and a submenu opens in a popover inside the parent's root,
        // which is its box and takes the glass.
        for(const menu of tip.querySelectorAll('ul[role="menu"],[data-encore-id="menu"][role="menu"]')){const root=menu.closest('[data-encore-id="popover"],[data-tippy-root],[data-am-menu]');if(!root)continue;menu.dataset.amGlassList='';if(slots[root.dataset.amGlass]?.node!==root)attach(root);}
        // Add to playlist: a folder's submenu (a list two levels down) starts with Spotify's "New playlist" and a
        // separator, so hovering a folder on the way to a playlist offered to make one. Music offers New Playlist once,
        // at the top of Add to Playlist (#202): both go (user.css), and a folder with nothing else opens nothing.
        const subOf='[data-tippy-root],[data-encore-id="popover"]';
        if(fresh)for(const sub of tip.querySelectorAll('[data-tippy-root] [data-tippy-root] [data-tippy-root],[data-encore-id="popover"]:has(> [role="menu"]:not([data-depth="1"]))')){
          for(const row of sub.querySelectorAll('[role="menuitem"]'))if(row.closest(subOf)===sub&&row.textContent.trim()===fresh){
            const li=row.closest('li')||(row.matches('[data-encore-id="menuRow"]')&&row);if(!li||li.hasAttribute('data-am-folder-new'))continue;li.dataset.amFolderNew='';
            if(li.nextElementSibling?.matches('div:empty:not([data-tippy-root]),[data-encore-id="menuDivider"]'))li.nextElementSibling.dataset.amFolderNew='';
          }
          const rest=[...sub.querySelectorAll('li,[data-encore-id="menuRow"]')].some(li=>li.closest(subOf)===sub&&!li.hasAttribute('data-am-folder-new'));
          if(rest)delete sub.dataset.amFolderEmpty;else sub.dataset.amFolderEmpty='';
        }
        // Spotify's (and Spicetify's) leading icons, which user.css sets in Apple Music's icon column, as in the theme's
        // menus: a row's first part when it holds no text (an icon, or the empty slot of one), else the first icon
        // before the label's text, taken with its wrappers up to the one that holds text. Trailing icons (submenu
        // chevrons, checks, "opens outside") stay where they are.
        const account=!!tip.querySelector('a[href="/preferences"]');
        for(const item of tip.querySelectorAll(':is([role^="menuitem"],li > [role="link"],li > button,[data-encore-id="menuRow"]):not([data-am-iconed])')){
          item.dataset.amIconed='';const first=item.firstElementChild;
          // Liked Songs: Spotify's purple tile, the same for adding and removing, becomes the theme's star (as in the
          // player), filled when the row removes the song, which only its text tells. The first menu after a launch
          // says Add until the song's state arrives, so the row is watched while it lives.
          const likedArt=item.querySelector('img[src*="/liked-songs/"]');
          if(likedArt&&likedArt.parentElement!==item){
            const slot=likedArt.parentElement,mark=()=>{slot.dataset.amLiked=item.textContent.trim()===spotifyText('web-player.aligned-curation.tooltips.remove-from-liked-songs')?'on':'off';};
            mark();new MutationObserver(mark).observe(item,{childList:true,characterData:true,subtree:true});
          }
          // Rich rows (Your Updates: a picture, two lines, a dot) are Encore list rows: their picture is content.
          if(item.querySelector('[data-encore-id="listRow"]'))continue;
          if(first&&first!==item.lastElementChild&&!first.textContent.trim()){
            const glyph=account?accountGlyph(item):!first.firstElementChild&&rowGlyph(first);if(glyph){first.dataset.amGlyph='';first.style.setProperty('--am-glyph',glyphMask(glyph));}
            first.dataset.amIcon='';continue;
          }
          const text=document.createTreeWalker(item,NodeFilter.SHOW_TEXT,{acceptNode:n=>n.data.trim()?NodeFilter.FILTER_ACCEPT:NodeFilter.FILTER_SKIP}).nextNode();
          let icon=text&&[...item.querySelectorAll('svg,img')].find(i=>i.compareDocumentPosition(text)&Node.DOCUMENT_POSITION_FOLLOWING);
          while(icon&&icon.parentElement!==item&&!icon.parentElement.textContent.trim())icon=icon.parentElement;
          icon?.setAttribute('data-am-icon','');
        }
        if(!feathered.has(tip)){feathered.add(tip);tip.addEventListener('scroll',event=>featherSoon(event.target),{capture:true,passive:true});}
        // Long lists, as they open: the rows' own list (a ul, or Your Updates' scroller), or the element scrolling it.
        for(const list of new Set([...tip.querySelectorAll(featherRows)].map(row=>(row.closest('li')||row).parentElement)))if(list.childElementCount>6)featherSoon(scrollParent(list,tip));
      }
    };
    // A scrolling list feathers out at its edges: rows within 20px of an edge it can scroll past get a mask (--am-mask,
    // user.css) that fades their text to nothing at the edge, as one gradient across the rows. On the rows, not the list:
    // a mask on the list would also cut the submenus nested in it (a folder's).
    const feathered=new WeakSet(),featherRows=':is([role^="menuitem"],li > [role="link"],li > button,[data-encore-id="menuRow"],.am-popover-item)';
    function scrollParent(node,root) { for(let n=node;n&&n!==root;n=n.parentElement)if(n.scrollHeight>n.clientHeight+1&&/auto|scroll/.test(getComputedStyle(n).overflowY))return n;return null; }
    function feather(list) {
      // The fade ends where the list's padding starts, so no text reaches the glass's rim (it slid under it, looking outside).
      const box=list.getBoundingClientRect(),style=getComputedStyle(list),F=20,top=list.scrollTop>0,bottom=list.scrollTop+list.clientHeight<list.scrollHeight-1,px=v=>v.toFixed(1)+'px';
      const inTop=box.top+(parseFloat(style.paddingTop)||0),inBottom=box.bottom-(parseFloat(style.paddingBottom)||0);
      for(const row of list.querySelectorAll(featherRows)){
        if(row.parentElement.closest(featherRows))continue;
        const r=row.getBoundingClientRect(),stops=[];
        if(r.bottom>box.top&&r.top<box.bottom){
          if(top&&r.top<inTop+F)stops.push('transparent '+px(inTop-r.top),'#000 '+px(inTop+F-r.top));
          if(bottom&&r.bottom>inBottom-F)stops.push('#000 '+px(inBottom-F-r.top),'transparent '+px(inBottom-r.top));
        }
        const mask=stops.length?`linear-gradient(${stops.join(',')})`:'';
        if(row.style.getPropertyValue('--am-mask')!==mask)mask?row.style.setProperty('--am-mask',mask):row.style.removeProperty('--am-mask');
      }
    }
    const featherQueue=new Set();let featherFrame=0;
    function featherSoon(list) { if(!list||list.nodeType!==1)return;featherQueue.add(list);featherFrame||=requestAnimationFrame(()=>{featherFrame=0;for(const l of featherQueue)if(l.isConnected)feather(l);featherQueue.clear();}); }
    // Spotify's menus by role, wherever an update mounts them (2026-12: a build put them out of body > [data-tippy-root],
    // and every right-click menu and its submenus fell back to Spotify's flat grey box). A role="menu" outside the
    // theme's own UI gets its root marked data-am-menu, which user.css and sync treat as a [data-tippy-root]: the
    // nearest known popper root (tippy, Encore's popover, the popover attribute, Radix), else the nearest positioned
    // box (popper wrappers are fixed or absolute; a list in the page's flow is no menu to restyle). A menu inside a
    // root already marked is left to sync, which watches the root's subtree. Lookups only when a menu can open:
    // after a right-click, a click, a key, or a pointer over a row with a submenu, for a few frames as menus mount
    // late; never a subtree observer on the whole page.
    const menuRoot='[data-tippy-root],[data-encore-id="popover"],[popover],[data-radix-popper-content-wrapper]';
    const loose=new WeakSet();
    const adopt=()=>{
      let found=false;
      for(const menu of document.querySelectorAll('[role="menu"]:not([data-am-glass-list])')){
        if(loose.has(menu)||menu.closest('[data-am-menu],.am-popover,[id^="am-"]'))continue;
        let root=menu.closest(menuRoot);
        if(root?.matches('body > [data-tippy-root],:is(dialog,[role="dialog"],[data-am-preview]) [data-tippy-root]'))continue;
        if(!root)for(let n=menu;n&&n!==document.body;n=n.parentElement)if(/^(fixed|absolute)$/.test(getComputedStyle(n).position)){root=n;break;}
        if(!root||root===document.body){loose.add(menu);continue;}
        root.setAttribute('data-am-menu','');watch(root);found=true;
      }
      return found;
    };
    let adoptRuns=0;
    const adoptSoon=()=>{const start=!adoptRuns;adoptRuns=8;if(!start)return;const step=()=>{if(adopt())sync();if(--adoptRuns>0)requestAnimationFrame(step);};requestAnimationFrame(step);};
    for(const type of ['contextmenu','click','keydown'])document.addEventListener(type,adoptSoon,{capture:true,passive:true});
    document.addEventListener('pointerover',event=>{if(event.target.closest?.('[aria-haspopup],[aria-expanded]'))adoptSoon();},{capture:true,passive:true});
    const tips=new MutationObserver(()=>{adopt();sync();});tips.observe(document.body,{childList:true});
    const watch=node=>{if(!watched.has(node)){watched.add(node);tips.observe(node,{childList:true,subtree:true});}};
    document.addEventListener('focusin',event=>{const sheet=event.target.closest?.('dialog,[role="dialog"]');if(sheet)watch(sheet);},true);
    return {attach,sync,featherSoon,watch};
  })();
  // One shared popover serves the "…" track menu and the profile menu, with an optional flyout submenu.
  const popover=el('div','am-popover');popover.id='am-popover';popover.setAttribute('role','menu');popover.tabIndex=-1;popover.hidden=true;
  const subPopover=el('div','am-popover am-popover-sub');subPopover.id='am-popover-sub';subPopover.setAttribute('role','menu');subPopover.tabIndex=-1;subPopover.hidden=true;
  document.body.append(popover,subPopover);menuGlass.attach(popover);menuGlass.attach(subPopover);
  for(const pop of [popover,subPopover])pop.addEventListener('scroll',()=>menuGlass.featherSoon(pop),{passive:true});
  for(const p of [popover,subPopover]){
    p.addEventListener('keydown',event=>{
      const items=[...p.querySelectorAll('.am-popover-item')];const index=items.indexOf(document.activeElement);
      if(event.key==='ArrowDown'){event.preventDefault();(items[index+1]||items[0])?.focus();}
      else if(event.key==='ArrowUp'){event.preventDefault();(items[index-1]||items[items.length-1])?.focus();}
    });
  }
  let popoverAnchor=null,subAnchor=null,subTimer=null;
  function closeSubPopover(){clearTimeout(subTimer);subTimer=null;if(subPopover.hidden)return;subPopover.hidden=true;subPopover.replaceChildren();subAnchor?.classList.remove('am-active','am-parent');subAnchor=null;}
  function closePopover(){closeSubPopover();if(popover.hidden)return;popover.hidden=true;popover.replaceChildren();popover.classList.remove('am-popover-popup');popover.style.minWidth='';popoverAnchor?.setAttribute?.('aria-expanded','false');popoverAnchor=null;}
  function openSubPopover(item,buildSub) {
    clearTimeout(subTimer);
    if(subAnchor===item&&!subPopover.hidden)return;
    subAnchor?.classList.remove('am-active','am-parent');
    subAnchor=item;item.classList.add('am-active');
    subPopover.replaceChildren();
    const entries=typeof buildSub==='function'?buildSub():buildSub;
    for(const entry of entries){
      if(entry==='-'){subPopover.append(el('div','am-popover-separator'));continue;}
      const btn=el('button','am-popover-item',entry.label);btn.type='button';btn.setAttribute('role','menuitem');menuChoice(btn,entry);
      btn.onclick=()=>{closePopover();Promise.resolve(entry.action?.()).finally(()=>menuExtras.cache?.clear());};
      subPopover.append(btn);
    }
    subPopover.hidden=false;
    const itemRect=item.getBoundingClientRect(),subW=subPopover.offsetWidth,subH=subPopover.offsetHeight;
    // As macOS: over the menu's edge by its 5px padding, the first row level with the parent row.
    const placeRight=innerWidth-itemRect.right>=subW+12||itemRect.left<subW+12;
    subPopover.style.left=Math.round(placeRight?itemRect.right:itemRect.left-subW)+'px';
    const top=Math.max(8,Math.min(itemRect.top-5,innerHeight-subH-8));
    subPopover.style.top=Math.round(top)+'px';subPopover.style.bottom='';menuGlass.featherSoon(subPopover);
  }
  // With the pointer in the submenu its parent row turns grey, as on macOS; back on the parent it is the accent again.
  subPopover.addEventListener('pointerenter',()=>{clearTimeout(subTimer);subAnchor?.classList.add('am-parent');});
  subPopover.addEventListener('pointerleave',()=>{subAnchor?.classList.remove('am-parent');subTimer=setTimeout(closeSubPopover,140);});
  // The account menu gives its rows no icon but Spicetify's two (hairline, of another set), so their labels sat behind an
  // empty column and those two looked pushed out (#236). Each row it has gets one of the theme's, as in a macOS menu,
  // found by its link, its role or Spotify's own label (any language); another extension's row keeps the empty slot.
  // The icon is a mask on the row's icon slot (user.css), so no node is added to Spotify's.
  function accountGlyph(row) {
    const href=row.getAttribute('href')||'',text=row.textContent.trim();
    if(/^\/user\//.test(href))return 'person';
    if(href==='/recents')return 'clock';
    if(href==='/preferences')return 'gear';
    if(/\/premium\b/.test(href))return 'star';
    if(/^https:\/\/support\.spotify\.com/.test(href))return 'help';
    if(row.getAttribute('role')==='menuitemcheckbox')return 'eyeOff';
    if(text===spotifyText('user.account'))return 'profile';
    if(text===spotifyText('user.log-out'))return 'logout';
    if(text==='Experimental features')return 'flask';
    if(text==='Home config')return 'layout';
    if(text==='mcloud Ayarları'||text==='mcloud Settings')return 'mcloud';
    return '';
  }
  // Spotify's new menu layout (1.3.13) keeps the icons of a few rows only and leaves the others' slot empty: Copy link and
  // Embed (the whole Share submenu), Go to artist, View credits and more. Those get the theme's icon the same way, found
  // by Spotify's own label, so in any language; a row that still has Spotify's icon keeps it. The label is the first text
  // after the slot (the row's own text ends in its shortcut key).
  const rowGlyphKeys={
    link:['track','album','episode','show','book','concert','venue','generic'].map(k=>`context-menu.copy-${k}-link`).concat('context-menu.copy-spotify-uri',['artist','author','playlist','profile'].map(k=>`contextmenu.share.copy-${k}-link`)),
    code:['ewg.title',...['track','album','artist','playlist','episode','show','audiobook'].map(k=>'ewg.title.'+k)],
    radio:['contextmenu.go-to-song-radio','contextmenu.go-to-artist-radio'],person:['contextmenu.go-to-artist'],disc:['contextmenu.go-to-album'],
    credits:['contextmenu.show-credits','context-menu.episode-page-link'],ban:['contextmenu.exclude-from-recommendations'],check:['contextmenu.include-in-recommendations','contextmenu.unfollow'],
    eyeOff:['song','in-playlist','in-album'].map(k=>'web-player.feedback.hide-'+k),minus:['contextmenu.remove-from-playlist','contextmenu.remove-from-queue'],trash:['contextmenu.delete'],
    profile:['contextmenu.make-public','contextmenu.make-secret'],lock:['contextmenu.make-playlist-public','contextmenu.make-playlist-private'],flag:['contextmenu.report'],
  };
  function rowGlyph(slot) {
    const labels=rowGlyph.labels||=new Map(Object.entries(rowGlyphKeys).flatMap(([icon,keys])=>keys.map(key=>[spotifyText(key),icon])));
    let n=slot.nextElementSibling;while(n&&!n.textContent.trim())n=n.nextElementSibling;
    return n&&labels.get(document.createTreeWalker(n,NodeFilter.SHOW_TEXT,t=>t.data.trim()?NodeFilter.FILTER_ACCEPT:NodeFilter.FILTER_SKIP).nextNode().data.trim())||'';
  }
  const glyphMasks=new Map();
  const glyphMask=name=>{if(!glyphMasks.has(name))glyphMasks.set(name,`url("data:image/svg+xml,${encodeURIComponent(svg(name).replace('<svg ','<svg xmlns="http://www.w3.org/2000/svg" '))}")`);return glyphMasks.get(name);};
  // Each row of our menus carries its icon, as Spotify's rows do, in Apple Music's icon column (user.css).
  const menuIcons=Object.fromEntries([['Çal','Play','play'],['Sanatçıyı Çal','Play Artist','play'],['Sıraya Ekle','Add to Queue','addQueue'],['Çalma Listesine Ekle','Add to Playlist','plus'],
    ['Albüme Git','Go to Album','disc'],['Sanatçıya Git','Go to Artist','person'],['Bağlantıyı Kopyala','Copy Link','link'],['Şarkı Bağlantısını Kopyala','Copy Song Link','link'],
    ['Sanatçı Bağlantısını Kopyala','Copy Artist Link','link'],['Aç','Open','open'],['Kitaplıktan Çıkar','Remove from Your Library','check'],['Takibi Bırak','Unfollow','check'],
    ['Profilden Kaldır','Remove from Profile','profile'],['Profile Ekle','Add to Profile','profile'],['Sil','Delete','trash'],['Bu Listeden Çıkar','Remove from this Playlist','minus'],
    ['Ayrıntıları Düzenle','Edit Details','edit'],['Gizli Yap','Make Private','lock'],['Herkese Açık Yap','Make Public','lock'],['Bu Sanatçıyı Çalma','Don\'t Play This Artist','ban'],['Bu Sanatçıya İzin Ver','Allow This Artist','ban'],
    ['Katkıda Bulunanları Görüntüle','View Credits','credits'],['Sanatçı Radyosuna Git','Go to Artist Radio','radio']].flatMap(([tr,en,icon])=>[[tr,icon],[en,icon]]));
  // A choice row (menuitemradio) shows macOS's tick when it is the current one; menus and their submenus alike.
  function menuChoice(item,entry) {
    if('checked' in entry){item.classList.add('am-popover-choice');item.setAttribute('role','menuitemradio');item.setAttribute('aria-checked',String(!!entry.checked));if(entry.checked)item.insertAdjacentHTML('afterbegin',svg('tick').replace('<svg ','<svg class="am-popover-tick" '));}
  }
  function renderPopoverEntries(entries) {
    popover.replaceChildren();
    for(const entry of entries){
      if(entry==='-'){popover.append(el('div','am-popover-separator'));continue;}
      if(entry.swatches){
        const row=el('div','am-popover-swatches');
        for(const [key,[label,color,,fill]] of Object.entries(accents)){
          const swatch=el('button','am-swatch');swatch.type='button';swatch.title=label;swatch.setAttribute('aria-label',T('Vurgu rengi: ','Accent colour: ')+label);
          swatch.style.background=fill||color;swatch.classList.toggle('am-selected',settings.accent===key);
          swatch.onclick=()=>{setAccent(key);row.querySelectorAll('.am-swatch').forEach(n=>n.classList.toggle('am-selected',n===swatch));};
          row.append(swatch);
        }
        popover.append(row);continue;
      }
      const item=el('button','am-popover-item'+(entry.submenu?' am-has-submenu':''),entry.label);item.type='button';item.setAttribute('role','menuitem');
      menuChoice(item,entry);
      if(!('checked' in entry)&&menuIcons[entry.label]){item.classList.add('am-has-icon');item.insertAdjacentHTML('afterbegin',svg(menuIcons[entry.label]).replace('<svg ','<svg class="am-menu-icon" '));}
      if(entry.submenu){
        item.addEventListener('pointerenter',()=>{clearTimeout(subTimer);openSubPopover(item,entry.submenu);});
        item.addEventListener('pointerleave',()=>{subTimer=setTimeout(closeSubPopover,140);});
        item.onclick=e=>{e.stopPropagation();openSubPopover(item,entry.submenu);};
      } else {
        item.addEventListener('pointerenter',()=>{subTimer=setTimeout(closeSubPopover,60);});
        item.onclick=()=>{closePopover();Promise.resolve(entry.action?.()).finally(()=>menuExtras.cache?.clear());};
      }
      popover.append(item);
    }
  }
  // Menu rows that depend on library state (saved, yours, banned, …) are read ahead on hover and kept until the library
  // or your playlists change (or an action ran), so a right-click opens at once: waiting for them took 70–170ms.
  function menuExtras(key,load) {
    const cache=menuExtras.cache||(menuExtras.cache=new Map());let hit=cache.get(key);
    if(!hit||Date.now()-hit.time>60e3){const entry={time:Date.now()};entry.promise=Promise.resolve().then(load).catch(()=>[]).then(value=>entry.value=value||[]);cache.set(key,hit=entry);}
    return hit;
  }
  function warmMenu(load) { clearTimeout(warmMenu.timer);warmMenu.timer=setTimeout(load,40); }
  // build(extra) makes the rows: the menu opens with what is known and, if the rest was not read yet, redraws in place.
  function openMenu(anchor,build,hit) {
    togglePopover(anchor,()=>build(hit?.value||[]));
    if(hit&&hit.value===undefined)hit.promise.then(extra=>{
      if(popoverAnchor!==anchor||popover.hidden||!extra.length)return;
      const shown=new Set([...popover.children].map(row=>row.textContent));closeSubPopover();renderPopoverEntries(build(extra));placePopover(anchor);
      for(const row of popover.children)if(!shown.has(row.textContent))row.classList.add('am-popover-late');
    });
  }
  function togglePopover(anchor,build) {
    if(popoverAnchor===anchor){closePopover();return;}
    closePopover();
    const entries=typeof build==='function'?build():build;if(!entries?.length)return;
    renderPopoverEntries(entries);
    const popup=anchor.dataset?.amPopup!==undefined;popover.classList.toggle('am-popover-popup',popup);if(popup)popover.style.minWidth=Math.ceil(anchor.offsetWidth)+18+'px';
    popoverAnchor=anchor;anchor.setAttribute?.('aria-expanded','true');popover.hidden=false;
    placePopover(anchor);menuGlass.featherSoon(popover);
    (popup&&popover.querySelector('[aria-checked="true"]')||popover).focus({preventScroll:true});
  }
  function placePopover(anchor) {
    const width=popover.offsetWidth,height=popover.offsetHeight;
    if(anchor.dataset?.amPopup!==undefined){
      // A pop-up button (NSPopUpButton): the checked row over the button, its text where the button's text is.
      const rect=anchor.getBoundingClientRect(),row=popover.querySelector('[aria-checked="true"]')||popover.querySelector('.am-popover-item');
      const text=parseFloat(getComputedStyle(anchor).paddingLeft)-row.offsetLeft-parseFloat(getComputedStyle(row).paddingLeft);
      popover.style.left=Math.round(Math.min(innerWidth-width-8,Math.max(8,rect.left+text)))+'px';
      popover.style.top=Math.round(Math.min(innerHeight-height-8,Math.max(8,rect.top+rect.height/2-row.offsetTop-row.offsetHeight/2)))+'px';popover.style.bottom='';
    } else if(typeof anchor.x==='number'){
      popover.style.left=Math.round(Math.min(innerWidth-width-8,Math.max(8,anchor.x)))+'px';
      const below=anchor.y+height+16<innerHeight;
      popover.style.top=below?Math.round(anchor.y+4)+'px':'';
      popover.style.bottom=below?'':Math.round(innerHeight-anchor.y+4)+'px';
    } else {
      const rect=anchor.getBoundingClientRect();
      const left=anchor===more?rect.left+rect.width/2-width/2:rect.left;
      popover.style.left=Math.round(Math.min(innerWidth-width-8,Math.max(8,left)))+'px';
      const below=rect.top<innerHeight/2;
      popover.style.top=below?Math.round(rect.bottom+8)+'px':'';
      popover.style.bottom=below?'':Math.round(innerHeight-rect.top+10)+'px';
    }
  }
  // A pop-up button (NSPopUpButton) for a choice, opening the theme's menu: a <select>'s system list is white on Windows
  // (#102). options are [value,name] pairs; now() reads the value, pick(value) sets it; label names it for screen readers.
  function popupButton(cls,options,now,pick,label) {
    const b=el('button',cls);b.type='button';b.dataset.amPopup='';b.setAttribute('aria-haspopup','menu');b.setAttribute('aria-expanded','false');
    const sync=()=>{const name=(options.find(o=>o[0]===now())||options[0])[1];b.textContent=name;if(label)b.setAttribute('aria-label',label+': '+name);};
    b.onclick=()=>togglePopover(b,()=>options.map(([value,name])=>({label:name,checked:value===now(),action:()=>{b.focus({preventScroll:true});pick(value);sync();}})));
    b.addEventListener('keydown',event=>{if((event.key==='ArrowDown'||event.key==='ArrowUp')&&popoverAnchor!==b){event.preventDefault();b.click();}});
    sync();return {node:b,sync};
  }
  document.addEventListener('pointerdown',event=>{
    if(!popover.hidden&&!popover.contains(event.target)&&!subPopover.contains(event.target)&&(!popoverAnchor?.contains||!popoverAnchor.contains(event.target)))closePopover();
  },true);
  document.addEventListener('keydown',event=>{
    if(event.key==='Escape'){
      if(!subPopover.hidden){const item=subAnchor;closeSubPopover();item?.focus();return;}
      if(!popover.hidden){const anchor=popoverAnchor;closePopover();anchor?.focus?.();}
    }
  });
  const openUri=uri=>{if(uri)go('/'+uri.split(':').slice(1).join('/'));};
  // Spotify's queue takes tracks only (an album or playlist URI adds nothing), so those are expanded first.
  async function queueUris(uri) {
    if(/^spotify:playlist:/.test(uri))return (await S.Platform.PlaylistAPI.getContents(uri,{limit:500})).items.map(i=>i.uri);
    if(/^spotify:album:/.test(uri))return ((await gql()(S.GraphQL.Definitions.getAlbum,{uri,locale:'',offset:0,limit:300}))?.data?.albumUnion?.tracksV2?.items||[]).map(i=>i.track?.uri);
    return [uri];
  }
  const canQueue=uri=>/^spotify:(track|episode|album|playlist):/.test(uri||'');
  const enqueueTrack=async uri=>{
    try{
      const items=(await queueUris(uri)).filter(u=>/^spotify:(track|episode):/.test(u||'')).map(uri=>({uri}));
      if(!items.length)throw new Error('Nothing to queue');
      if(S.addToQueue)await S.addToQueue(items);else await S.Platform.PlayerAPI.addToQueue(items);
      notify(T('Sıraya eklendi.','Added to queue.'));
    }catch{notify(T('Sıraya eklenemedi.','Couldn\'t add to queue.'));}
  };
  // silent: Spotify would show its own "Added to …" snackbar too (it listens to these APIs; LibraryAPI likewise).
  const addTrackToPlaylist=async(playlistUri,trackUri,name)=>{
    try{
      if(S.Platform.PlaylistAPI?.add)await S.Platform.PlaylistAPI.add(playlistUri,[trackUri],{},{silent:true});
      notify(name?T(`"${name}" listesine eklendi.`,`Added to "${name}".`):T('Çalma listesine eklendi.','Added to playlist.'));
    }catch{notify(T('Çalma listesine eklenemedi.','Couldn\'t add to playlist.'));}
  };
  // The same playlists Spotify's own "Add to playlist" offers: every one you can add to, folders flattened, in rootlist
  // order. The sidebar's list can't stand in: it holds only the loaded rows, Mixes and other people's playlists among them.
  let addTargets=null,addLoading=null;
  const loadAddTargets=()=>addLoading||=Promise.resolve(Rootlist?.getContents?.({flatten:true}))
    .then(r=>{addTargets=(r?.items||[]).filter(i=>i.type==='playlist'&&i.canAdd);}).catch(()=>{addTargets=[];}).finally(()=>{addLoading=null;});
  try{const events=Rootlist?.getEvents?.();(events?._emitter||events)?.addListener?.('update',()=>{addTargets=null;},{});}catch{}
  // Drag and drop with Spotify's own drag data (text/x-spotify-<type>s and open.spotify.com links), so items move
  // between Spotify's pages and the theme's both ways (issue #59). On the sidebar: songs and albums dropped on a playlist
  // you can add to add their songs, anything dropped on the Library rows is saved, and a playlist, folder, album or
  // artist dropped at the top or bottom edge of a pinned row (anywhere on it, if it takes no songs) is pinned there.
  const uriType=uri=>/:folder:/.test(uri)?'folder':uri.split(':')[1];
  const linkOf=uri=>'https://open.spotify.com/'+uri.split(':').slice(1).join('/');
  function setDrag(event,uris,image) {
    const dt=event.dataTransfer,groups={};if(!dt||!uris.length)return;
    for(const uri of uris)(groups[uriType(uri)]||=[]).push(uri);
    dt.effectAllowed='copyMove';dt.setData('text/uri-list',uris.filter(u=>uriType(u)!=='folder').map(linkOf).join('\n'));dt.setData('text/plain',uris.map(linkOf).join('\n'));
    for(const [type,list] of Object.entries(groups))dt.setData(`text/x-spotify-${type}s`,list.join(','));
    // The ghost is the artwork alone, as in Apple Music; Spotify's default would copy the whole card, hover tools and all.
    if(image&&image.offsetWidth)try{dt.setDragImage(image,Math.round(image.offsetWidth/2),Math.round(image.offsetHeight/2));}catch{}
  }
  // dragover can read only the types; the URIs come with the drop.
  const dragKinds=dt=>new Set([...dt?.types||[]].map(t=>t.match(/^text\/x-spotify-(track|album|artist|playlist|episode|show|folder)s$/)?.[1]).filter(Boolean));
  function droppedUris(dt) {
    const uris=[...dt.types].filter(t=>/^text\/x-spotify-(track|album|artist|playlist|episode|show|folder)s$/.test(t)).flatMap(t=>dt.getData(t).split(/[\s,]+/)).filter(u=>/^spotify:/.test(u));
    if(uris.length)return uris;
    return (dt.getData('text/uri-list')||'').split(/\s+/).map(l=>l.match(/open\.spotify\.com\/(?:intl-[\w-]+\/)?(track|album|artist|playlist|episode|show)\/(\w+)/)).filter(Boolean).map(m=>`spotify:${m[1]}:${m[2]}`);
  }
  const libraryDrops=new Set(['/collection','/collection/artists','/collection/albums','/collection/tracks']);
  function dropAction(target,dt,y) {
    const row=target.closest?.('.am-nav-row'),kinds=dragKinds(dt);
    if(!row||!nav.contains(row)||row.classList.contains('am-list-ghost')||!kinds.size&&!dt.types.includes('text/uri-list'))return null;
    if(!row.dataset.uri)return libraryDrops.has(navItems.find(n=>n.b===row)?.key)&&!kinds.has('folder')?{kind:'library'}:null;
    const item=listItems.find(i=>i.uri===row.dataset.uri);if(!item)return null;
    if(!addTargets)loadAddTargets();
    const box=row.getBoundingClientRect(),mid=box.top+box.height/2,songs=!kinds.size||['track','album','episode'].some(k=>kinds.has(k));
    const addable=item.type==='playlist'&&songs&&!!addTargets?.some(t=>t.uri===item.uri),into=item.type==='folder'&&(kinds.has('playlist')||kinds.has('folder'))&&!!Rootlist?.move;
    if(item.pinned&&['playlist','folder','album','artist','show'].some(k=>kinds.has(k))&&(!addable&&!into||Math.abs(y-mid)>box.height/4))
      return {kind:'pin',uri:item.uri,where:y<mid?{before:{uri:item.uri}}:{after:{uri:item.uri}}};
    return into?{kind:'folder',uri:item.uri,name:item.name}:addable?{kind:'add',uri:item.uri,name:item.name}:null;
  }
  async function dropOn(action,dt) {
    const uris=droppedUris(dt);if(!uris.length)return;
    try{
      if(action.kind==='library'){await S.Platform.LibraryAPI.add({uris:uris.filter(u=>uriType(u)!=='folder'),silent:true});notify(T('Arşive eklendi.','Added to Library.'));}
      else if(action.kind==='add'){
        const songs=(await Promise.all(uris.map(queueUris))).flat().filter(u=>/^spotify:(track|episode):/.test(u||''));if(!songs.length)throw 0;
        await S.Platform.PlaylistAPI.add(action.uri,songs,{},{silent:true});notify(T(`"${action.name}" listesine eklendi.`,`Added to "${action.name}".`));
      } else if(action.kind==='folder'){
        // As Spotify's sidebar does: into the folder at its top ({after: the folder}); a pinned playlist is unpinned first
        // (pinned items stay out of folders), one not in your playlists yet is added there.
        const L=S.Platform.LibraryAPI,where={after:{uri:action.uri}};
        for(const uri of uris.filter(u=>u!==action.uri)){
          if((await L.getIsPinned?.(uri).catch(()=>[false]))?.[0])await L.unpin(uri);
          if(uriType(uri)==='folder')await Rootlist.moveFolder({uri},where);
          else if((await Rootlist.contains([uri]).catch(()=>[true]))[0])await Rootlist.move([{uri}],where);else await Rootlist.add([uri],where);
        }
        notify(T(`"${action.name}" klasörüne taşındı.`,`Moved to "${action.name}".`));refreshLists(true,true);
      } else {
        // As Spotify's sidebar does: an album, artist or show not yet in the library is saved first, then pinned at the
        // line. Playlists and folders are not (LibraryAPI.contains says false for those in the rootlist).
        const L=S.Platform.LibraryAPI;
        for(const uri of uris.filter(u=>u!==action.uri)){if(!['playlist','folder'].includes(uriType(uri))){const [saved]=await L.contains(uri).catch(()=>[true]);if(!saved)await L.add({uris:[uri],silent:true});}await L.pin(uri,action.where);}
        // Your own move shows at once: the sidebar otherwise holds its rows still while the pointer is over it.
        refreshLists(true,true);
      }
    }catch{notify(T('Buraya bırakılamadı.','Couldn\'t drop it here.'));}
  }
  let dropRow=null;
  const clearDrop=()=>{dropRow?.classList.remove('am-drop-into','am-drop-before','am-drop-after');dropRow=null;};
  nav.addEventListener('dragover',event=>{
    const action=dropAction(event.target,event.dataTransfer,event.clientY);if(!action){clearDrop();return;}
    event.preventDefault();event.dataTransfer.dropEffect=action.kind==='pin'?'move':'copy';
    const row=event.target.closest('.am-nav-row'),cls=action.kind!=='pin'?'am-drop-into':action.where.before?'am-drop-before':'am-drop-after';
    if(dropRow!==row||!row.classList.contains(cls)){clearDrop();dropRow=row;row.classList.add(cls);}
  });
  nav.addEventListener('dragleave',event=>{if(dropRow&&!dropRow.contains(event.relatedTarget))clearDrop();});
  nav.addEventListener('drop',event=>{const action=dropAction(event.target,event.dataTransfer,event.clientY);clearDrop();if(!action)return;event.preventDefault();dropOn(action,event.dataTransfer);});
  document.addEventListener('dragend',clearDrop,true);
  // Drag sources: the sidebar's playlists and folders, the library's cards, the playing song (artwork and title), its album and artists.
  nav.addEventListener('dragstart',event=>{const row=event.target.closest?.('.am-list-row[data-uri]');if(row)setDrag(event,[row.dataset.uri]);});
  // A card drags its cover: the hover tools fade for the drag and the ghost is the artwork, not the card with its buttons.
  libraryView.addEventListener('dragstart',event=>{
    const card=event.target.closest?.('.am-library-card');
    if(!card?.dataset.uri)return;
    setDrag(event,[card.dataset.uri],card.querySelector('.am-library-art'));
    libraryView.classList.add('am-dragging');
  });
  libraryView.addEventListener('dragend',()=>libraryView.classList.remove('am-dragging'));
  document.addEventListener('drop',()=>libraryView.classList.remove('am-dragging'),true);
  for(const node of [fullscreenButton,title.root]){node.draggable=true;node.addEventListener('dragstart',event=>{const uri=S.Player.data?.item?.uri;if(uri)setDrag(event,[uri]);else event.preventDefault();});}
  // The artist — album line drags what it names (#130): a name drags its artist or album, the rest of the line the album.
  // A drag's target is the draggable node itself, so the names are draggable too; the ghost is the cover.
  subtitle.root.draggable=true;
  subtitle.root.addEventListener('dragstart',event=>{
    const item=S.Player.data?.item,uri=event.target.closest?.('.am-lcd-link')?.dataset.uri||item?.album?.uri||item?.metadata?.album_uri;
    if(uri)setDrag(event,[uri],cover.hidden?null:cover);else event.preventDefault();
  });
  // What Spotify's own menu offers on library items (issue #59): remove an album, artist or followed playlist from the
  // library; your own playlist can be deleted (confirmed in a submenu) and shown on or hidden from your profile. The
  // item's state is read as its menu opens (a few ms), so the labels match it.
  async function libraryEntries(uri) {
    const type=uri.split(':')[1],L=S.Platform.LibraryAPI;
    const removal=label=>({label,action:async()=>{try{await L.remove({uris:[uri],silent:true});notify(T('Kitaplıktan çıkarıldı.','Removed from Your Library.'));}catch{notify(T('Kitaplıktan çıkarılamadı.','Couldn\'t remove it from Your Library.'));}}});
    if(type==='playlist'){
      const meta=await S.Platform.PlaylistAPI?.getMetadata?.(uri).catch(()=>null);if(!meta)return [];
      if(!meta.isOwnedBySelf)return meta.isSaved&&L?.remove?[removal(T('Kitaplıktan Çıkar','Remove from Your Library'))]:[];
      const name=meta.name||T('Bu liste','This playlist'),Perm=S.Platform.PlaylistPermissionsAPI,priv=meta.permissions?.isPrivate;
      return [
        ...(meta.canEditMetadata&&S.Platform.PlaylistAPI?.updateDetails?[{label:T('Ayrıntıları Düzenle','Edit Details'),action:()=>editDetails(uri,meta)}]:[]),
        ...(Rootlist?.setPublishedState?[{label:meta.isPublished?T('Profilden Kaldır','Remove from Profile'):T('Profile Ekle','Add to Profile'),action:async()=>{
          try{await Rootlist.setPublishedState(uri,!meta.isPublished);notify(meta.isPublished?T('Profilden kaldırıldı.','Removed from your profile.'):T('Profile eklendi.','Added to your profile.'));}
          catch{notify(T('Değiştirilemedi.','Couldn\'t change it.'));}}}]:[]),
        // Spotify's Make private: no one else can open it, and it leaves your profile. Spotify confirms it in a snackbar
        // of its own (no silent option), which comes up as the theme's toast.
        ...(meta.permissions?.canAdministratePermissions&&Perm?.setBasePermission?[{label:priv?T('Herkese Açık Yap','Make Public'):T('Gizli Yap','Make Private'),action:async()=>{
          try{if(!priv&&meta.isPublished)await Rootlist?.setPublishedState?.(uri,false);await Perm.setBasePermission(uri,priv?'VIEWER':'BLOCKED');}
          catch{notify(T('Değiştirilemedi.','Couldn\'t change it.'));}}}]:[]),
        ...(Rootlist?.remove?[{label:T('Sil','Delete'),submenu:[{label:T(`"${name}" Silinsin`,`Delete "${name}"`),action:async()=>{
          try{await Rootlist.remove([{uri}]);notify(T('Çalma listesi silindi.','Playlist deleted.'));}catch{notify(T('Silinemedi.','Couldn\'t delete it.'));}}}]}]:[]),
      ];
    }
    if(!['album','artist','show','audiobook'].includes(type))return [];
    const [saved]=L?.contains&&L.remove?await L.contains(uri).catch(()=>[false]):[false];
    return [...(saved?[removal(type==='artist'?T('Takibi Bırak','Unfollow'):T('Kitaplıktan Çıkar','Remove from Your Library'))]:[]),...(type==='artist'?[...await artistBan(uri),...artistRadio(uri)]:[])];
  }
  // Spotify's "Don't play this artist": the artist goes into the artistban set (and out of the library); undone the same way.
  async function artistBan(uri) {
    const C=S.Platform.CollectionPlatformAPI;if(!C?.contains||!C.add||!C.remove)return [];
    const [banned]=await C.contains('artistban',[uri]).catch(()=>[undefined]);if(banned===undefined)return [];
    return [{label:banned?T('Bu Sanatçıya İzin Ver','Allow This Artist'):T('Bu Sanatçıyı Çalma','Don\'t Play This Artist'),action:async()=>{
      try{if(banned)await C.remove('artistban',[uri]);else{await C.add('artistban',[uri]);await S.Platform.LibraryAPI?.remove?.({uris:[uri],silent:true});}
        notify(banned?T('Bu sanatçı yeniden çalınabilir.','This artist can play again.'):T('Bu sanatçı çalınmayacak.','This artist won\'t be played.'));}
      catch{notify(T('Değiştirilemedi.','Couldn\'t change it.'));}}}];
  }
  // Spotify's "Go to artist radio": a playlist Spotify's server makes from the artist, fetched the way its own menu does.
  const artistRadio=uri=>S.CosmosAsync?.get?[{label:T('Sanatçı Radyosuna Git','Go to Artist Radio'),action:async()=>{
    try{const list=(await S.CosmosAsync.get('https://spclient.wg.spotify.com/inspiredby-mix/v2/seed_to_playlist/'+uri+'?response-format=json'))?.mediaItems?.[0]?.uri;if(!list)throw 0;openUri(list);}
    catch{notify(T('Radyo açılamadı.','Couldn\'t open the radio.'));}}}]:[];
  // Spotify's own credits dialog. Its menu opens it with a Redux action that no Platform API offers, so the store is
  // taken from the React tree under #main; the row is left out if it isn't there or holds no credits state.
  let reduxStore=null;
  function creditsEntry(trackUri) {
    if(!reduxStore)try{
      const host=document.getElementById('main'),key=host&&Object.keys(host).find(k=>k.startsWith('__reactContainer'));
      const walk=(fiber,depth)=>{for(let n=fiber,i=0;n&&i<200&&!reduxStore;n=n.sibling,i++){const store=n.memoizedProps?.store;
        if(store?.dispatch&&store.getState&&'trackCreditsModal' in (store.getState()?.ui||{}))reduxStore=store;else if(depth<20)walk(n.child,depth+1);}};
      if(key)walk(host[key],0);
    }catch{}
    if(!reduxStore||!/^spotify:track:/.test(trackUri||''))return [];
    return [{label:T('Katkıda Bulunanları Görüntüle','View Credits'),action:()=>reduxStore.dispatch({type:'SHOW_TRACK_CREDITS',isOpen:true,trackUri})}];
  }
  // Spotify's Edit details: name and description in a small sheet, saved through PlaylistAPI.updateDetails.
  function editDetails(uri,meta) {
    document.getElementById('am-edit-details')?.remove();
    const back=el('div','am-edit-back'),box=el('form','am-edit-box'),name=el('input','am-edit-name'),desc=el('textarea','am-edit-desc'),row=el('div','am-edit-actions');
    back.id='am-edit-details';box.setAttribute('role','dialog');box.setAttribute('aria-label',T('Ayrıntıları Düzenle','Edit Details'));
    name.value=meta.name||'';name.maxLength=100;name.placeholder=T('Ad','Name');desc.value=meta.description||'';desc.maxLength=300;desc.placeholder=T('Açıklama','Description');
    const cancel=el('button','am-edit-cancel',T('Vazgeç','Cancel')),save=el('button','am-edit-save',T('Kaydet','Save'));cancel.type='button';save.type='submit';
    row.append(cancel,save);box.append(el('h2','am-edit-title',T('Ayrıntıları Düzenle','Edit Details')),name,desc,row);back.append(box);document.body.append(back);name.focus();name.select();
    const close=()=>back.remove();cancel.onclick=close;back.addEventListener('pointerdown',e=>{if(e.target===back)close();});box.addEventListener('keydown',e=>{if(e.key==='Escape'){e.stopPropagation();close();}});
    box.onsubmit=async e=>{e.preventDefault();const n=name.value.trim();if(!n){name.focus();return;}
      try{await S.Platform.PlaylistAPI.updateDetails(uri,{name:n,description:desc.value.trim()});notify(T('Kaydedildi.','Saved.'));close();}catch{notify(T('Kaydedilemedi.','Couldn\'t save it.'));}};
  }
  // The playing track out of the playlist it plays from, when that playlist is yours to edit (Spotify's "Remove from this
  // playlist"); the row is named by its uid, so a track listed twice loses only this copy.
  async function playlistRemoval() {
    const item=S.Player.data?.item,context=S.Player.data?.context?.uri;
    if(!item?.uri||!item.uid||!/^spotify:playlist:/.test(context||'')||!S.Platform.PlaylistAPI?.remove)return [];
    const meta=await S.Platform.PlaylistAPI.getMetadata?.(context).catch(()=>null);if(!meta?.canRemove)return [];
    return [{label:T('Bu Listeden Çıkar','Remove from this Playlist'),action:async()=>{
      try{await S.Platform.PlaylistAPI.remove(context,[{uri:item.uri,uid:item.uid}]);notify(T('Listeden çıkarıldı.','Removed from the playlist.'));}
      catch{notify(T('Listeden çıkarılamadı.','Couldn\'t remove it from the playlist.'));}}}];
  }
  const removalKey=()=>'rm:'+S.Player.data?.context?.uri+'|'+S.Player.data?.item?.uid;
  const openTrackMenu=anchor=>openMenu(anchor,extra=>trackMenu(extra),menuExtras(removalKey(),playlistRemoval));
  // Read a hovered item's menu rows ahead, after a short rest (sweeping the pointer over a list reads nothing).
  nav.addEventListener('pointerover',event=>{const uri=event.target.closest?.('.am-list-row[data-uri]')?.dataset.uri;if(uri&&!/:folder:/.test(uri))warmMenu(()=>menuExtras('lib:'+uri,()=>libraryEntries(uri)));},{passive:true});
  libraryView.addEventListener('pointerover',event=>{const card=libraryCardAt(event);if(card?.dataset.uri&&card.dataset.folder!=='true')warmMenu(()=>menuExtras('lib:'+card.dataset.uri,()=>libraryEntries(card.dataset.uri)));},{passive:true});
  player.addEventListener('pointerenter',()=>warmMenu(()=>menuExtras(removalKey(),playlistRemoval)));
  function playlistSubmenu(trackUri) {
    if(!addTargets)loadAddTargets();
    return () => {
      // Still loading: show that, then redraw the open submenu once the list arrives.
      if(!addTargets)loadAddTargets().then(()=>{if(subAnchor&&!subPopover.hidden){const item=subAnchor;closeSubPopover();openSubPopover(item,playlistSubmenu(trackUri));}});
      const lists=addTargets||[];
      return [
        ...(Rootlist?.createPlaylist?[{label:T('+ Yeni Çalma Listesi','+ New Playlist'),action:()=>nameNewItem('playlist',trackUri)},'-']:[]),
        ...lists.map(list=>({label:list.name||T('Adsız Liste','Untitled Playlist'),action:()=>addTrackToPlaylist(list.uri,trackUri,list.name)})),
        ...(!addTargets?[{label:T('Yükleniyor…','Loading…'),action:()=>{}}]:!lists.length&&!Rootlist?.createPlaylist?[{label:T('Kullanılabilir liste yok','No playlists available'),action:()=>{}}]:[]),
      ];
    };
  }
  // A song's menu in Apple Music's groups (macOS 27): the library (Add to Playlist), playing, info (credits), where to
  // go, the link; rows read as the menu opens (Remove from this Playlist) come last, so nothing moves under the pointer.
  const menuGroups=(...groups)=>groups.filter(g=>g.length).flatMap((g,i)=>i?['-',...g]:g);
  function trackMenu(extra=[]) {
    const item=S.Player.data?.item,meta=item?.metadata||{};if(!item?.uri)return [];
    const albumUri=item.album?.uri||meta.album_uri,artistUri=item.artists?.[0]?.uri||meta.artist_uri;
    return menuGroups(
      [{label:T('Çalma Listesine Ekle','Add to Playlist'),submenu:playlistSubmenu(item.uri)}],
      [{label:T('Sıraya Ekle','Add to Queue'),action:()=>enqueueTrack(item.uri)}],
      creditsEntry(item.uri),
      [...(albumUri?[{label:T('Albüme Git','Go to Album'),action:()=>openUri(albumUri)}]:[]),
        ...(artistUri?[{label:T('Sanatçıya Git','Go to Artist'),action:()=>openUri(artistUri)}]:[])],
      [{label:T('Şarkı Bağlantısını Kopyala','Copy Song Link'),action:async()=>{
        const link='https://open.spotify.com/'+item.uri.split(':').slice(1).join('/');
        try{if(S.Platform.ClipboardAPI?.copy)await S.Platform.ClipboardAPI.copy(link);else await navigator.clipboard.writeText(link);notify(T('Bağlantı kopyalandı.','Link copied.'));}
        catch{notify(T('Bağlantı kopyalanamadı.','Couldn\'t copy the link.'));}
      }}],
      npMenuEntries(),
      extra,
    );
  }
  function subtitleMenu() {
    const item=S.Player.data?.item,meta=item?.metadata||{};if(!item?.uri)return [];
    const albumUri=item.album?.uri||meta.album_uri,artists=(item.artists||[]).filter(artist=>artist?.uri);
    if(!artists.length&&meta.artist_uri)artists.push({uri:meta.artist_uri,name:meta.artist_name||''});
    // Album first, as Music's own menu.
    return [
      ...(albumUri?[{label:T('Albüme Git','Go to Album'),action:()=>openUri(albumUri)}]:[]),
      ...artists.map(artist=>({label:artists.length>1?T('Sanatçıya Git: ','Go to Artist: ')+artist.name:T('Sanatçıya Git','Go to Artist'),action:()=>openUri(artist.uri)})),
    ];
  }
  let boundToolbar=null, toolbarChildren=[];
  function bindToolbar() {
    const toolbar=document.getElementById('global-nav-bar');
    if(!toolbar)return;
    if(boundToolbar===toolbar&&toolbarChildren.length===toolbar.children.length&&toolbarChildren.every((n,i)=>n===toolbar.children[i]))return syncToolbarGlass(toolbar);
    boundToolbar=toolbar;toolbarChildren=[...toolbar.children];
    nativeNav=toolbar;toolbar.classList.add('am-native-global');
    const groups=[...toolbar.children].filter(n=>n.tagName==='DIV');
    groups[0]?.classList.add('am-toolbar-leading');
    groups[1]?.classList.add('am-toolbar-center');
    groups[2]?.classList.add('am-toolbar-trailing');
    syncToolbarGlass(toolbar);
  }
  // Toolbar glass. The lens fitted to macOS's toolbar buttons (github.com/emribilemir/liquid-glass-research,
  // buttons/lens.js and RESEARCH.md "Toolbar glass buttons"): the player's lens with the tone and colour gain by
  // luminance measured on flat colours, the page read ~11.5pt past the edge, a hue-keeping highlight, a hairline in
  // the page's colour, in three backdrop-filter layers (one filter recomputed its blurs per reader: 11fps).
  const toolbarLens=(()=>{
    const glass=document.createElementNS('http://www.w3.org/2000/svg','svg');
    glass.setAttribute('aria-hidden','true');glass.setAttribute('width','0');glass.setAttribute('height','0');glass.style.position='absolute';
    const glassStates={
      focused:{pre:.4,darken:.7,darkenBlur:13.5,gain:1.05,lensA:1.01,lensH:.495,
        // Highlight along the top and bottom edges, every 0.5px from the edge, mixed toward 2x white (fitted to Apple
        // Music's own frames: stronger and it overshoots over bright artwork).
        highlight:[.13,.085,.032,.019,.014,.011,.009,.007,.005,.004,.003,.002,.001,.0005,0],highlightTo:2,highlightPow:3.5,
        // Edge line inside the glass (the toast): the glass times 1 - line*(1 - smoothstep(0, lineW, d))*|n_x|, d in
        // device pixels. Music's ends also darken gradually where the page beside the bar is dark: its blur reaches
        // outside the bar, which a backdrop-filter cannot. Page mix: the outermost pixels show the page right under
        // them by pageMix*(1 - d/pageMixW) (d in device pixels; a light halo where the bar's edge lies on bright
        // content). Rim smoothing: blur (px) mixed in by (1/compression - 1)/smoothDiv where the bend
        // magnifies; rim darkening: the darken result mixed in by rimDark, fading out by rimDarkW (px).
        line:.9,lineW:1,pageMix:.65,pageMixW:2.2,smooth:1,smoothDiv:2,rimDark:.6,rimDarkW:12,thin:1,thinMix:.3,
        tone:[32,36,45,56,65,71,78,86,90,96,102,109,116,120,122,125,130,135,141,147,152,156,156,157,161,167,170,170,174,178,179,181,185]},
    };
    // On wide-gamut (P3) Macs Chromium converts the recombined map from sRGB to P3 before displacing, and that
    // mixes channels: red took ~18% of green, so a vertical shift also shifted the page up to ~2.7px sideways. The
    // map therefore holds R=G=x shift and B=y shift: red gains nothing when green equals it, and blue's ~9% share of
    // x is compensated in glassLens(). One such image displaces exactly as two grey images recombined in the filter
    // (measured in Spotify: identical pixels), which cost two passes more per map, every frame the page moves.
    // The tone is stored as the offset to add at each luminance, (out-in+1)/2, so colours move with their luminance
    // instead of each channel on its own curve.
    // part: 'soft' (the page blurred by state.pre, read by the bend), 'bend' (the page bent at the rim), 'face' (the rest, reading the bent page as its backdrop, with the rim
    // darkening) or 'all' (one filter without the rim steps, which would multiply its cost: the toast). The buttons split
    // 'face' further: 'thin' (thin lines), 'mid' (darken halo, edge read) and 'tone' (colour and highlight), each its own
    // layer because they read their input several times: as a filter's own backdrop that input is a texture, not a chain
    // recomputed per reader. Thin lines were in mid, whose halo and darkening read their result three times (four with
    // the wash): moving them out took the glass from 5.4 to 4.8ms a scrolling frame (M5) and ~1.6ms in Low Power Mode
    // (#137). The extra 8-bit layer moves pixels by 1-3/255, up to 16 at sharp text under the glass; the user compared it
    // live and saw no difference. exact: the bend samples bilinearly (4 taps); otherwise one tap, and the face blurs
    // where the bend magnifies.
    // 'lite' (Balanced mode on the Spicy Lyrics page, whose background redraws every frame and reruns every pass over
    // it): the bend as one tap, then the plain tone and highlight; no thin lines, halo, edge read, wash or hairline.
    const glassFilter=(id,state,part,exact,n=1)=>{
      if(part==='lite')state={...state,gainL:0,hlHue:false};
      // A table of offsets (may be negative) stored over its own range, lo + s*value: Chromium keeps filter results in 8 bits,
      // and the former (x+1)/2 doubled every step when decoded (dark coloured gradients behind the glass banded in steps of
      // 2-4 levels). Stored values are truncated: the old form came out ~1 level darker on average, this one s/2 of one,
      // and the fits (fitlens, player.mjs) were made with the former, so lo keeps that 1 - s/2 levels.
      const offsets=vs=>{const lo=Math.min(...vs),s=Math.max(...vs)-lo||1;return {lo:+(lo-(1-s/2)/255).toFixed(5),s:+s.toFixed(4),table:`type="table" tableValues="${vs.map(v=>((v-lo)/s).toFixed(4)).join(' ')}"`};};
      const tone=offsets(state.tone.map((t,k)=>t/255-state.gain*k/32)),img=name=>mapImage(name,n),core=part==='mid'?'SourceGraphic':'core';
      // The layered glass blurs the page in a layer of its own ('soft', under bend): the bend's four taps read it, and a
      // result read four times is computed four times (#137; pixel-identical, ~0.6ms of a scrolling frame on an M5).
      const own=part!=='bend',pre=`<feGaussianBlur in="SourceGraphic" stdDeviation="${state.pre}" edgeMode="duplicate"${own?' result="soft"':''}/>`,soft=own?pre:'';
      const shift=(m,result)=>`<feDisplacementMap in="${own?'soft':'SourceGraphic'}" in2="${m}" xChannelSelector="R" yChannelSelector="B" result="${result}"/>`;
      // Taps 0-3 hit the page pixels left/right (fx) and above/below (fy) the source point; each reads only its own map.
      const bend=exact?soft+[0,1,2,3].map(j=>img('bm'+j)+shift('bm'+j,'tp'+j)).join('')+`${img('fx')}${img('fy')}<feComposite in="tp1" in2="fx" operator="in" result="t1"/><feComposite in="t1" in2="tp0" operator="over" result="row0"/><feComposite in="tp3" in2="fx" operator="in" result="t3"/><feComposite in="t3" in2="tp2" operator="over" result="row1"/><feComposite in="row1" in2="fy" operator="in" result="row1f"/><feComposite in="row1f" in2="row0" operator="over" result="core"/>`
        :img('map')+soft+shift('map','core');
      // Outside the glass (buttons, state.margin > 0): the outermost pixels read the page outerDist beyond the edge,
      // blurred (taps 'om', weight 'me', outerEnd of it where the edge faces sideways, at the round ends), and the whole glass takes the colour of a wide blur of the page around it, both
      // from the margin of page the element's larger box gives the backdrop-filter. macOS's glass does both; a
      // backdrop-filter the size of the glass never sees past its edge.
      // They come after the darken halo (which would pull the read page toward the glass's grey) and before the tone.
      const outer=state.margin?`${img('om')}<feGaussianBlur in="SourceGraphic" stdDeviation="${state.outerBlur}" edgeMode="none" result="ob"/><feDisplacementMap in="ob" in2="om" xChannelSelector="R" yChannelSelector="B" result="out"/>${img('me')}<feComposite in="out" in2="me" operator="in" result="oe"/><feComposite in="oe" in2="glass" operator="over" result="glass"/>`
        // The wash tints the glass with the colour of the page around it, without its luminance (a green page above the
        // glass leaves its brightness unchanged) and only where that colour differs from the page under it (on a flat
        // colour Apple's glass adds nothing): the chroma (R-L, G-L, B-L) of a wide blur minus that of the bent page,
        // added at washMix (washLocal scales the subtracted part: 0 is the plain chroma of the blur).
        +(state.washMix?`<feGaussianBlur in="SourceGraphic" stdDeviation="${state.washBlur}" edgeMode="none" result="wb"/><feColorMatrix in="wb" values=".7874 -.7152 -.0722 0 .5 -.2126 .2848 -.0722 0 .5 -.2126 -.7152 .9278 0 .5 0 0 0 1 0" result="wc"/><feColorMatrix in="${core}" values=".7874 -.7152 -.0722 0 .5 -.2126 .2848 -.0722 0 .5 -.2126 -.7152 .9278 0 .5 0 0 0 1 0" result="cc"/><feComposite in="wc" in2="cc" operator="arithmetic" k2="1" k3="${-(state.washLocal??1)}" k4="${((state.washLocal??1)/2).toFixed(4)}" result="wd"/><feComposite in="glass" in2="wd" operator="arithmetic" k2="1" k3="${state.washMix}" k4="${(-state.washMix/2).toFixed(4)}" result="glass"/>`:''):'';
      // Rim smoothing along the edge normal: a vertical and a sideways blur, each mixed in through its mask's alpha. The
      // layered glass does it at the end of the bend: in mid, before the thin lines and the halo, its result was read
      // three times and theirs four, each read recomputing the chain (on fractional screen scales, the only ones without
      // the exact bend, a 36pt circle's mid ran 134 passes a frame and scrolling held ~22fps). The one-tap map leaves the
      // page outside the glass unshifted, so the blurs there read the page as they did in mid.
      const smooth=src=>`${img('mv')}${img('mz')}<feGaussianBlur in="${src}" stdDeviation="0 ${state.smooth}" edgeMode="duplicate" result="bv"/><feGaussianBlur in="${src}" stdDeviation="${state.smooth} 0" edgeMode="duplicate" result="bz"/><feComposite in="bv" in2="mv" operator="in" result="sv"/><feComposite in="bz" in2="mz" operator="in" result="sz"/><feComposite in="sv" in2="${src}" operator="over" result="s1"/><feComposite in="sz" in2="s1" operator="over" result="core"/>`;
      // Thin bright detail dims (a min with a 1px blur, mixed in): Apple's 1pt lines carry ~75% of ours, flat colour is equal.
      const thin=src=>`<feGaussianBlur in="${src}" stdDeviation="${state.thin}" edgeMode="duplicate" result="tb"/><feBlend in="${src}" in2="tb" mode="darken" result="td"/><feComposite in="${src}" in2="td" operator="arithmetic" k2="${1-state.thinMix}" k3="${state.thinMix}" result="core"/>`;
      const darken=`<feGaussianBlur in="${core}" stdDeviation="${state.darkenBlur}" edgeMode="duplicate" result="halo"/><feBlend in="${core}" in2="halo" mode="darken" result="dk"/><feComposite in="${core}" in2="dk" operator="arithmetic" k2="${(1-state.darken).toFixed(2)}" k3="${state.darken}" result="glass"/>`
        +(part==='face'?`${img('md')}<feComposite in="dk" in2="md" operator="in" result="rd"/><feComposite in="rd" in2="glass" operator="over" result="glass"/>`:'');
      const peakHighlight=state.highlight[0];
      // gainL (buttons): the colour gain by luminance, a table like tone (macOS's glass boosts dark colours more: purple
      // 1.25, red 1.17, orange 1.04): out = tone(L) + (in - L) * gainL(L), as (in + 2*tone1 - 1) + chroma*(gainL - 1).
      const tone1=state.gainL&&offsets(state.tone.map((t,k)=>t/255-k/32)),gl=state.gainL&&`type="table" tableValues="${state.gainL.map(g=>Math.min(1,Math.max(0,(g-1)*2)).toFixed(4)).join(' ')}"`;
      // The tone layer reads its backdrop (a texture) directly: an alias (feMerge) is redrawn for each of its readers.
      const g=part==='tone'?'SourceGraphic':'glass';
      const colour=state.gainL?`<feColorMatrix in="${g}" values=".2126 .7152 .0722 0 0 .2126 .7152 .0722 0 0 .2126 .7152 .0722 0 0 0 0 0 1 0" result="lum"/><feComponentTransfer in="lum" result="tone"><feFuncR ${tone1.table}/><feFuncG ${tone1.table}/><feFuncB ${tone1.table}/></feComponentTransfer><feComponentTransfer in="lum" result="gl"><feFuncR ${gl}/><feFuncG ${gl}/><feFuncB ${gl}/></feComponentTransfer><feComposite in="${g}" in2="lum" operator="arithmetic" k2="1" k3="-1" k4=".5" result="chroma"/><feComposite in="chroma" in2="gl" operator="arithmetic" k1=".5" k3="-.25" k4=".5" result="boost"/><feComposite in="${g}" in2="tone" operator="arithmetic" k2="1" k3="${tone1.s}" k4="${tone1.lo}" result="toned"/><feComposite in="toned" in2="boost" operator="arithmetic" k2="1" k3="1" k4="-.5" result="tn"/>`
        :`<feColorMatrix in="${g}" values=".2126 .7152 .0722 0 0 .2126 .7152 .0722 0 0 .2126 .7152 .0722 0 0 0 0 0 1 0"/><feComponentTransfer result="tone"><feFuncR ${tone.table}/><feFuncG ${tone.table}/><feFuncB ${tone.table}/></feComponentTransfer><feComposite in="${g}" in2="tone" operator="arithmetic" k2="${state.gain}" k3="${tone.s}" k4="${tone.lo}" result="tn"/>`;
      // hlHue: the highlight raises the luminance as it does on grey (L + peak*mh*(highlightTo - L)) but keeps the hue,
      // scaling the three channels alike (Music's player: orange edge 255,176,65 where mixing toward white gave
      // 255,180,99): out = c * (1 + peak*mh*(highlightTo - L)/L), the ratio from a table on L capped at hlCap.
      const hlCap=16,hlRatio=`type="table" tableValues="${Array.from({length:65},(_,k)=>{const L=Math.max(k/64,1e-3);return Math.min(1,(state.highlightTo-L)/L/hlCap).toFixed(4);}).join(' ')}"`;
      const highlight=state.hlHue?`<feColorMatrix in="tn" values=".2126 .7152 .0722 0 0 .2126 .7152 .0722 0 0 .2126 .7152 .0722 0 0 0 0 0 1 0" result="hll"/><feComponentTransfer in="hll" result="hlt"><feFuncR ${hlRatio}/><feFuncG ${hlRatio}/><feFuncB ${hlRatio}/></feComponentTransfer><feComposite in="hlt" in2="mh" operator="arithmetic" k1="1" result="hlf"/><feComposite in="tn" in2="hlf" operator="arithmetic" k1="${(hlCap*peakHighlight).toFixed(4)}" k2="1"/>`
        :`<feComposite in2="mh" operator="arithmetic" k1="${state.hlK1??-peakHighlight}" k2="1" k3="${state.hlK3??(state.highlightTo*peakHighlight).toFixed(4)}"/>`;
      const face=`${img('mh')}${state.line?img('ml'):''}${colour}${highlight}${state.line?'<feBlend in2="ml" mode="multiply"/>':''}`;
      return `<filter id="${id}" x="0" y="0" width="100%" height="100%" color-interpolation-filters="sRGB">${part==='soft'?pre:part==='bend'?bend+(exact?'':smooth('core')):part==='face'?(exact?thin('SourceGraphic'):smooth('SourceGraphic')+thin('core'))+darken+outer+face:part==='thin'?thin('SourceGraphic'):part==='mid'?darken+outer:part==='tone'?face:part==='lite'?img('map')+'<feDisplacementMap in="SourceGraphic" in2="map" xChannelSelector="R" yChannelSelector="B" result="glass"/>'+face:bend+darken+outer+face}</filter>`;
    };
    // The sidebar glow (user.css) saturates and brightens hard so that small covers reach its edge; this soft
    // ceiling keeps large coloured areas, such as playlist headers under the sidebar, from blowing out.
    const linear=v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4,encode=v=>v<=.0031308?v*12.92:1.055*v**(1/2.4)-.055;
    const wideGamut=matchMedia('(color-gamut: p3)').matches;
    // Chromium sends a filter's images again with every frame drawn under it, so their bytes are what anything moving
    // over the glass costs (the player's 16 full maps, ~14MB a frame, held its marquee at ~33fps). A map varies along
    // x only in the columns at either end (margin and round end); between them every column is the same. So each map
    // is three images merged: both ends at device resolution and one column stretched across the middle (~1/9 of the
    // bytes at player size, the same pixels). n: the shapes sharing the filter (shared()), each with its three pieces.
    const mapImage=(name,n=1)=>{const pieces=Array.from({length:n},(_,i)=>['m','l','r'].map(p=>[i,p])).flat();
      return pieces.map(([i,p])=>`<feImage data-map="${name}" data-member="${i}" data-part="${p}" result="${name}-${i}${p}" preserveAspectRatio="none"/>`).join('')+`<feMerge result="${name}">${pieces.map(([i,p])=>`<feMergeNode in="${name}-${i}${p}"/>`).join('')}</feMerge>`;};
    // The device columns to draw: cap columns at each end and the middle one, or all of them where the ends meet.
    const mapColumns=(W,cap)=>{const split=2*cap+1<W?cap:0;return {split,cols:split?[...Array(cap).keys(),W>>1,...Array.from({length:cap},(_,i)=>W-cap+i)]:[...Array(W).keys()]};};
    // data: map name -> ImageData of those columns. Without a split the whole map is the left piece. inset(image): how
    // far inside the drawn box the box of that image's layer starts.
    function setMaps(images,data,{w,h,k,W,H,split},inset=()=>0){
      const canvas=document.createElement('canvas'),context=canvas.getContext('2d'),urls={};
      const url=(image,from,width)=>{canvas.width=width;canvas.height=H;context.putImageData(image,-from,0,from,0,width,H);return canvas.toDataURL();};
      for(const [n,image] of Object.entries(data))urls[n]=split?{l:url(image,0,split),m:url(image,split,1),r:url(image,split+1,split)}:{l:url(image,0,W)};
      const box=split?{l:[0,split/k],m:[split/k,w-2*split/k],r:[w-split/k,split/k]}:{l:[0,w],m:[0,w],r:[0,w]};
      for(const image of images){const p=image.dataset.part,u=urls[image.dataset.map][p],d=inset(image);if(u)image.setAttribute('href',u);else image.removeAttribute('href');
        image.setAttribute('x',box[p][0]-d);image.setAttribute('y',-d);image.setAttribute('width',box[p][1]);image.setAttribute('height',h);}
    }
    // The images as setMaps placed them (rest: the drawn box and them), and the same stretched to a box of w x h: a pressed
    // shape's maps stretch with it instead of being drawn again on every frame of the spring (pixel loops, PNG encodes).
    // The box grows by the glass alone (m, its margin, stays), so the maps scale about the centre by the glass's growth.
    // Held pressed in Spotify, stretched and redrawn glass differed by 0.7-2% of what the press changes (mean <0.25/255).
    const placed=(w,h,images,inset=()=>0)=>({w,h,k:devicePixelRatio||1,images:images.map(e=>[e,...['x','y','width','height'].map(a=>+e.getAttribute(a)),inset(e)])});
    const stretch=(rest,w,h,m)=>{const sx=(w-2*m)/(rest.w-2*m),sy=(h-2*m)/(rest.h-2*m),set=(e,a,v)=>{v=String(+v.toFixed(4));if(e.getAttribute(a)!==v)e.setAttribute(a,v);};
      for(const [e,x,y,iw,ih,d] of rest.images){set(e,'x',w/2+(x+d-rest.w/2)*sx-d);set(e,'y',h/2+(y+d-rest.h/2)*sy-d);set(e,'width',iw*sx);set(e,'height',ih*sy);}};
    // build (optional) rebuilds the filters before each redraw: the player's change with the screen scale. drawn
    // (optional) runs after each drawing. state.scaleOf (shared()) turns the displacement scale this shape needs into
    // the one every shape of its filter uses. state.stretch (ToolbarGlass): true while the shape is pressed. inset: passed
    // to setMaps. Returns a function that draws again.
    function glassLens(node,state,filterIds,build,drawn,inset) {
      let glassSize='',rest=null;
      const hl=state.highlight,highlightAt=edge=>{const f=edge/.5;if(f>=hl.length-1)return 0;const i=Math.floor(f);return (hl[i]+(hl[i+1]-hl[i])*(f-i))/hl[0];},fade=u=>1-u*u*(3-2*u);
      const draw=force=>{
        // Drawn at device resolution and redrawn only on resize or a change of screen: the bend and the highlight
        // live in the outermost few pixels. Scrolling frame times were measured unchanged against a CSS-size map.
        const {width:w,height:h}=node.getBoundingClientRect(),k=devicePixelRatio||1;if(!w||!h)return;
        // Pressed, or back at the drawn size: the drawn maps, stretched to the box.
        if(!force&&rest?.k===k&&(glassSize===w+'x'+h+'@'+k||state.stretch?.())){stretch(rest,w,h,state.margin||0);drawn?.();return;}
        glassSize=w+'x'+h+'@'+k;
        build?.();const maps=filterIds.flatMap(id=>[...glass.querySelectorAll(`#${id} feImage`)]),shifts=filterIds.flatMap(id=>[...glass.querySelectorAll(`#${id} feDisplacementMap`)]);
        // margin: the glass is the box inset by M on every side; the rest is page the filter may read (clipped away).
        const M=state.margin||0,gw=w-2*M,gh=h-2*M,W=Math.round(w*k),H=Math.round(h*k),r=gh/2,A=state.lensA*r,L=state.lensH*r;
        // Inward shift (px) by distance from the edge, and how much the bend squeezes (> 1) or magnifies (< 1) the page.
        const shiftAt=d=>{const t=Math.min(1,d/L);return A*(1-Math.sqrt((2-t)*t));},squeeze=d=>{const t=d/L;return t>=1?1:Math.abs(1-A/L*(1-t)/Math.sqrt(Math.max(1e-4,t*(2-t))));};
        const {cols,split}=mapColumns(W,Math.ceil((M+r)*k)+1),CW=cols.length,data={};for(const map of maps)data[map.dataset.map]??=new ImageData(CW,H);
        const {map:mm,mh,ml,mv,mz,md,fx,fy,me}=Object.fromEntries(Object.entries(data).map(([n,image])=>[n,image.data]));
        // A shift map pixel: x (a byte) in red and green, y (0-1) in blue, compensated for P3's blue row.
        const put=(m,i,xv,yv)=>{m[i]=m[i+1]=xv;m[i+2]=Math.round(255*(wideGamut?encode(Math.min(1,Math.max(0,(linear(yv)-.0895*linear(xv/255))/.9108))):yv));m[i+3]=255;};
        // Bilinear taps: per pixel, offsets (px) to the 4 page pixels around its source point; one scale for all four.
        const taps=fx?[0,1,2,3].map(j=>data['bm'+j].data):null,offsets=taps&&new Float32Array(CW*H*8),outs=me&&new Float32Array(CW*H*2),moves=mm&&(state.scaleOf||fx)&&new Float32Array(CW*H*2);let reach=me?state.outerDist:1;
        for(let y=0;y<H;y++)for(let c=0;c<CW;c++){
          // The vector to the pill's centre line is the rim's inward normal; the maps hold its x/y shift. Masks are
          // white with their weight in alpha (alpha survives the P3 conversion of feImage; greys survive it too).
          const x=cols[c],px=(x+.5)/k-M,py=(y+.5)/k-M,dx=Math.min(gw-r,Math.max(r,px))-px,dy=r-py,length=Math.hypot(dx,dy)||1,edge=Math.max(0,r-length),ny2=(dy/length)**2,i=(y*CW+c)*4;
          if(me){const u=length>r+1/k?0:state.outerMix*(ny2+(1-ny2)*(state.outerEnd??1))*Math.max(0,1-edge*k/state.outerW);me[i]=me[i+1]=me[i+2]=255;me[i+3]=Math.round(255*u);
            outs[(y*CW+c)*2]=-state.outerDist*dx/length;outs[(y*CW+c)*2+1]=-state.outerDist*dy/length;}
          if(mm){const t=length>r+1/k?0:shiftAt(edge)/A/length;if(moves){moves[(y*CW+c)*2]=t*A*dx;moves[(y*CW+c)*2+1]=t*A*dy;}else put(mm,i,Math.round(128+127*t*dx),(128+127*t*dy)/255);}
          if(mh){mh[i]=mh[i+1]=mh[i+2]=Math.round(255*highlightAt(edge)*Math.sqrt(ny2)**state.highlightPow);mh[i+3]=255;}
          if(ml){ml[i]=ml[i+1]=ml[i+2]=Math.round(255*(1-state.line*fade(Math.min(1,edge*k/state.lineW))*Math.sqrt(1-ny2)));ml[i+3]=255;}
          if(mv){const m=Math.min(1,Math.max(0,(1/Math.max(squeeze(edge),.05)-1)/state.smoothDiv));mv[i]=mv[i+1]=mv[i+2]=mz[i]=mz[i+1]=mz[i+2]=255;mv[i+3]=Math.round(255*m*ny2);mz[i+3]=Math.round(255*m*(1-ny2));}
          if(md){md[i]=md[i+1]=md[i+2]=255;md[i+3]=Math.round(255*state.rimDark*fade(Math.min(1,edge/state.rimDarkW)));}
          if(taps){const s=shiftAt(edge),sx=(px+M+s*dx/length)*k-.5,sy=(py+M+s*dy/length)*k-.5,ix=Math.floor(sx),iy=Math.floor(sy),q=(y*CW+c)*8,
              u=state.pageMix*(1-edge*k/state.pageMixW);
            fx[i]=fx[i+1]=fx[i+2]=fy[i]=fy[i+1]=fy[i+2]=255;fx[i+3]=Math.round(255*(u>0?1-u:sx-ix));fy[i+3]=u>0?0:Math.round(255*(sy-iy));
            // Where the page mixes in, taps 0 and 2 read the pixel itself and taps 1 and 3 the nearest bent one.
            for(let j=0;j<4;j++){const ox=u>0?j%2&&(Math.round(sx)-x)/k:(ix+j%2-x)/k,oy=u>0?j%2&&(Math.round(sy)-y)/k:(iy+(j>>1)-y)/k;offsets[q+2*j]=ox;offsets[q+2*j+1]=oy;reach=Math.max(reach,Math.abs(ox),Math.abs(oy));}}
        }
        // Each tap's offset in its own map, aimed at the target pixel's centre: Chromium takes the pixel nearest to the
        // displaced point, and the 8-bit step (scale/255) stays under a device pixel.
        const own=taps?2*(reach+1):2*A,scale=state.scaleOf?.(own)??own,offset=(m,i,ox,oy)=>put(m,i,Math.round(255*(ox/scale+.5)),oy/scale+.5);
        if(moves)for(let p=0;p<CW*H;p++)offset(mm,p*4,moves[p*2],moves[p*2+1]);
        if(outs)for(let p=0;p<CW*H;p++)offset(data.om.data,p*4,outs[p*2],outs[p*2+1]);
        if(taps)for(let p=0;p<CW*H;p++)for(let j=0;j<4;j++)offset(taps[j],p*4,offsets[p*8+2*j],offsets[p*8+2*j+1]);
        setMaps(maps,data,{w,h,k,W,H,split},inset);rest=placed(w,h,maps,inset);
        for(const shift of shifts)shift.setAttribute('scale',scale);
        drawn?.();
      };
      if(typeof ResizeObserver==='function')new ResizeObserver(()=>draw()).observe(node);draw();
      const watchResolution=()=>matchMedia(`(resolution: ${devicePixelRatio||1}dppx)`).addEventListener('change',()=>{draw();watchResolution();},{once:true});watchResolution();
      return ()=>draw(true);
    }
    // The toolbar buttons' glass (research/RESEARCH.md, "Toolbar glass buttons"): fitted to BtnLab's 36pt and 73pt glass
    // with the tone and colour gain by luminance measured on flat colours, the page read past the edge, a hue-keeping
    // highlight (research/buttons/params-button.json).
    glassStates.button={...glassStates.focused,pre:0.35,darken:0.7984,darkenBlur:15.2999,lensA:1.01,lensH:0.497,highlightPow:4.091,highlight:[0.1105,0.07225,0.0272,0.01615,0.0119,0.00935,0.00765,0.00595,0.00425,0.0034,0.00255,0.0017,0.00085,0.00042,0.0],tone:[31.6,39.3,46.9,54.3,61.5,68.5,75.3,81.9,88.3,94.5,100.6,106.4,112,117.4,122.7,127.7,132.6,137.2,141.6,145.9,149.9,153.7,157.4,160.8,164,167.1,170,172.7,175.2,177.4,179.5,181.4,183],gainL:[1.2962,1.2833,1.2705,1.2576,1.2447,1.2319,1.219,1.2062,1.1933,1.1805,1.1676,1.1547,1.1419,1.129,1.1162,1.1033,1.0905,1.0776,1.0647,1.0519,1.039,1.0262,1.0133,1.0005,1,1,1,1,1,1,1,1,1],margin:12,outerDist:11.5,outerBlur:3,outerMix:0.7234,outerEnd:0.75,outerW:2.091,washBlur:10,washMix:0.0697,washLocal:1.0427,hlHue:true,pageMix:0};
    // lgRimF(box, {w, s}): the hairline as macOS draws it, from the page under it: the luminance through a table
    // measured on flat greys (BtnLab: 128 -> 68, 255 -> 123) and ~0.8 of the colour around it kept (pink 230,120,170 ->
    // 166,60,104), so the line takes the page's hue instead of greying it. A backdrop-filter on the shape grown by 1px,
    // its weight a map of the 1-device-pixel band outside the glass (4x4 samples per pixel) fading as (1 - x/r)^3 from
    // each end; over the glass. w: the line's strength (1 at 36pt, lighter on the player).
    const rimT=[0.0, 0.0098, 0.0208, 0.0326, 0.0453, 0.0591, 0.0743, 0.0904, 0.1069, 0.1238, 0.1412, 0.1595, 0.1787, 0.1996, 0.2221, 0.245, 0.2669, 0.288, 0.3089, 0.3286, 0.3462, 0.3612, 0.3747, 0.3873, 0.3996, 0.412, 0.4242, 0.4359, 0.4467, 0.4567, 0.4662, 0.475, 0.4831];let rimN=0;
    const rimFilter=(id,s,n=1)=>{const tt=`type="table" tableValues="${rimT.join(' ')}"`;
      return `<filter id="${id}" x="0" y="0" width="100%" height="100%" color-interpolation-filters="sRGB"><feColorMatrix in="SourceGraphic" values=".2126 .7152 .0722 0 0 .2126 .7152 .0722 0 0 .2126 .7152 .0722 0 0 0 0 0 1 0" result="rl"/><feComponentTransfer in="rl" result="rt" data-am-rim=""><feFuncR ${tt}/><feFuncG ${tt}/><feFuncB ${tt}/></feComponentTransfer><feComposite in="SourceGraphic" in2="rl" operator="arithmetic" k2="1" k3="-1" k4=".5" result="rc"/><feComposite in="rt" in2="rc" operator="arithmetic" k2="1" k3="${s}" k4="${(-s/2).toFixed(3)}" result="rd"/>${mapImage('rm',n)}<feComposite in="rd" in2="rm" operator="in" result="rdm"/><feComposite in="rdm" in2="SourceGraphic" operator="over"/></filter>`;};
    // The map is drawn for each end only (setMaps): the line fades out within r of either end. drawn (shared()): the
    // element only sizes the map, which runs after each drawing; the shared hairline draws it. The element is the glass
    // grown by 1px, or by its data-grow (px) where the toolbar keeps it on device pixels.
    const rimF=(box,{w=1,s=.8,stretch:pressed}={},drawn)=>{
      const id='am-tglass-rim-'+(++rimN),el=document.createElement('div');el.className='am-tglass-rim';el.dataset.filter=id;box.append(el);
      glass.insertAdjacentHTML('beforeend',rimFilter(id,s));
      if(!glass.isConnected)document.body.append(glass);applyGlassScheme();
      if(!drawn)el.style.backdropFilter=el.style.webkitBackdropFilter=`url(#${id})`;
      const maps=[...glass.querySelectorAll(`#${id} feImage`)];let size='',rest=null;
      const draw=()=>{const {width:bw,height:bh}=el.getBoundingClientRect(),k=devicePixelRatio||1,top=isLight()?lightRim.top:0;if(!bw)return;
        if(rest?.k===k&&rest.top===top&&(size===bw+'x'+bh+'@'+k||pressed?.())){stretch(rest,bw,bh,+el.dataset.grow||1);drawn?.();return;}size=bw+'x'+bh+'@'+k;
        const g=+el.dataset.grow||1,W=Math.round(bw*k),H=Math.round(bh*k),gw=bw-2*g,gh=bh-2*g,r=gh/2,{cols,split}=mapColumns(W,Math.ceil((r+g)*k)+1),CW=cols.length,img=new ImageData(CW,H),dd=img.data;
        for(let y=0;y<H;y++)for(let c=0;c<CW;c++){const x=cols[c];let cov=0;
          for(let sy=0;sy<4;sy++)for(let sx=0;sx<4;sx++){const px=(x+(sx+.5)/4)/k-g,py=(y+(sy+.5)/4)/k-g,cx=Math.min(gw-r,Math.max(r,px)),d=(Math.hypot(px-cx,py-r)-r)*k;if(d>=0&&d<1)cov++;}
          const px=(x+.5)/k-g,fade=Math.max(top,Math.max(0,1-Math.min(px,gw-px)/r)**3),i=(y*CW+c)*4;dd[i]=dd[i+1]=dd[i+2]=255;dd[i+3]=Math.round(255*Math.min(1,w*cov/16*fade));}
        setMaps(maps,{rm:img},{w:bw,h:bh,k,W,H,split});rest=placed(bw,bh,maps);rest.top=top;drawn?.();};
      const scheme=()=>el.isConnected?draw():document.removeEventListener('am-appearance',scheme);document.addEventListener('am-appearance',scheme);
      if(typeof ResizeObserver==='function')new ResizeObserver(draw).observe(el);draw();return el;
    };
    // Only mid reads the page past the glass's edge (the edge read, the halo, the wash; thin, under it, takes its box); soft, bend and tone take the glass's
    // own box, as the hairline takes the glass grown by 1px: on the wide shared toolbar glass the area counts too (the
    // margin added half again to the player's, two thirds to the toolbar's; ~1.8ms of a scrolling frame). On a
    // fractional screen scale (Windows at 125%) a layer of another size lands on the device pixels differently and the
    // page under the bend moved by up to a pixel, so there every layer keeps the margin's box.
    let n=0;const parts=['soft','bend','thin','mid','tone','lite'],inner=(p,M,exact)=>p==='mid'||p==='thin'||!exact?0:M,layer=(p,id,inset,clip)=>{const l=document.createElement('div');l.className='am-tglass-layer am-tglass-'+p;
      Object.assign(l.style,{position:'absolute',inset:inset+'px',pointerEvents:'none',clipPath:clip});l.style.backdropFilter=l.style.webkitBackdropFilter=`url(#${id}-${p})`;return l;};
    // over: overrides of glassStates.focused (fitlens.mjs fits them at button sizes).
    // node: the glass's box grown by state.margin; it gets five layers, each a backdrop-filter clipped to the glass
    // (soft, bend, thin, mid, tone), as siblings so each reads the one before as a texture. The node itself must not clip or filter
    // (that would make it the layers' backdrop root). drawn (shared()): no layers; the node only sizes the maps, held in
    // filters of its own, and drawn runs after each drawing. Returns the filters' id and a function that draws again.
    const lens=(node,over,drawn)=>{
      // No edge line in the layered glass (the toast's): its map would be all white.
      const state={...glassStates[over?.state||'focused'],...over,line:0},id='am-tglass-'+(++n),exact=Number.isInteger(devicePixelRatio||1);
      glass.insertAdjacentHTML('beforeend',parts.map(p=>glassFilter(`${id}-${p}`,state,p,exact)).join(''));
      if(!glass.isConnected)document.body.append(glass);applyGlassScheme();
      node.style.setProperty('--am-tg-hair',1/(devicePixelRatio||1)+'px');node.style.setProperty('--am-tg-m',(state.margin||0)+'px');
      node.style.backdropFilter=node.style.webkitBackdropFilter='none';
      const M=state.margin||0;if(!drawn)node.prepend(...parts.map(p=>layer(p,id,inner(p,M,exact),`inset(${M-inner(p,M,exact)}px round 999px)`)));
      return {id,redraw:glassLens(node,state,parts.map(p=>`${id}-${p}`),null,drawn,drawn?undefined:image=>inner(image.closest('filter').id.slice(id.length+1),M,exact))};
    };
    // shared(root, over, rim): the glass of several shapes in root as one set of layers and one hairline. A filter's
    // cost is per pass, nearly whatever its size, and the page moving under the glass reruns every pass each frame: the
    // toolbar's four shapes, three layers and a hairline each, cost ~11ms a frame while the page scrolled (the player,
    // larger than all four together, ~2.7ms). add(face, box) takes a shape's face (its glass grown by the margin, as
    // for lens()) and the element its hairline is laid in; each shape's maps are drawn at its own size into filters
    // that nothing applies, and the shared filters merge every shape's pieces at its place, clipped to the shapes'
    // union. build() after the adds; update() follows the shapes' places and sizes. A shape's maps are drawn on the
    // device pixels of its own box, so every box here starts on one (ToolbarGlass places the shapes so; at 125% a shape
    // between them had its edge moved by up to a pixel): where the margin does not fall on device pixels it returns
    // null and each shape keeps lens() and rimF().
    const shared=(root,over,rim)=>{
      const k=devicePixelRatio||1,state={...glassStates[over?.state||'focused'],...over,line:0},M=state.margin||0;if(Math.abs(M*k-Math.round(M*k))>1e-6)return null;
      const id='am-tglass-'+(++n),exact=Number.isInteger(k);
      const box=cls=>{const e=document.createElement('div');e.className=cls;Object.assign(e.style,{position:'fixed',pointerEvents:'none'});return e;};
      const face=box('am-tglass-pane'),line=box('am-tglass-pane-rim'),layers=parts.map(p=>layer(p,id,inner(p,M,exact),''));face.append(...layers);
      line.style.backdropFilter=line.style.webkitBackdropFilter=`url(#${id}-rim)`;root.prepend(face);root.append(line);
      const members=[];let scale=0,pairs=[],shifts=[],clip='';
      // The displacement scale is the filter's, so every shape encodes its shifts with the largest any needs (10% over,
      // for the press growing a shape); a shape needing more redraws the others.
      const scaleOf=(need,m)=>{if(need>scale){scale=need*1.1;members.forEach(x=>x!==m&&x.redraw?.());}return scale;};
      const set=(e,a,v)=>{if(v==null)e.removeAttribute(a);else if(e.getAttribute(a)!==String(v))e.setAttribute(a,v);};
      const pill=(x,y,w,h)=>{const r=Math.min(w,h)/2,f=v=>+v.toFixed(2);return `M${f(x+r)} ${f(y)}H${f(x+w-r)}A${f(r)} ${f(r)} 0 0 1 ${f(x+w-r)} ${f(y+h)}H${f(x+r)}A${f(r)} ${f(r)} 0 0 1 ${f(x+r)} ${f(y)}Z`;};
      const update=()=>{
        if(!pairs.length)return;
        const k=devicePixelRatio||1,down=v=>Math.floor(v*k+1e-4)/k,up=v=>Math.ceil(v*k-1e-4)/k,bounds=(e,rs)=>{const l=down(Math.min(...rs.map(r=>r.left))),t=down(Math.min(...rs.map(r=>r.top)));
          Object.assign(e.style,{left:l+'px',top:t+'px',width:up(Math.max(...rs.map(r=>r.right)))-l+'px',height:up(Math.max(...rs.map(r=>r.bottom)))-t+'px'});return rs.map(r=>[r.left-l,r.top-t]);};
        const rs=members.map(m=>m.face.getBoundingClientRect()),fo=bounds(face,rs),lo=bounds(line,members.map(m=>m.rim.getBoundingClientRect()));
        const union=fo.map(([x,y],i)=>pill(x,y,rs[i].width-2*M,rs[i].height-2*M)).join('');if(union!==clip){clip=union;layers.forEach((e,j)=>{const d=M-inner(parts[j],M,exact);e.style.clipPath=`path('${fo.map(([x,y],i)=>pill(x+d,y+d,rs[i].width-2*M,rs[i].height-2*M)).join('')}')`;});}
        // Offsets of each shape's face in each layer's box (its parts index) and of its hairline in the shared one.
        const at=fo.map(([x,y],i)=>[...parts.map(p=>[x-inner(p,M,exact),y-inner(p,M,exact)]),lo[i]]);
        for(const [to,from,i,j] of pairs){const [dx,dy]=at[i][j];set(to,'href',from.getAttribute('href'));if(!from.hasAttribute('href'))continue;set(to,'x',+from.getAttribute('x')+dx);set(to,'y',+from.getAttribute('y')+dy);set(to,'width',from.getAttribute('width'));set(to,'height',from.getAttribute('height'));}
        for(const e of shifts)set(e,'scale',scale);
      };
      return {update,
        add(node,host,pressed){const m={face:node};members.push(m);
          ({id:m.id,redraw:m.redraw}=lens(node,{...over,scaleOf:need=>scaleOf(need,m),stretch:pressed},update));m.rim=rimF(host,{...rim,stretch:pressed},update);return m;},
        build(){
          glass.querySelectorAll(`[id^="${id}-"]`).forEach(f=>f.remove());
          glass.insertAdjacentHTML('beforeend',parts.map(p=>glassFilter(`${id}-${p}`,state,p,exact,members.length)).join('')+rimFilter(`${id}-rim`,rim.s,members.length));
          if(!glass.isConnected)document.body.append(glass);applyGlassScheme();
          // Each shared piece and the piece of its shape's own filter it copies, placed by the face (or the hairline).
          pairs=[...glass.querySelectorAll(`[id^="${id}-"] feImage`)].map(to=>{const i=+to.dataset.member,part=to.closest('filter').id.slice(id.length+1),rim=part==='rim',src=rim?members[i].rim.dataset.filter:members[i].id+'-'+part;
            return [to,glass.querySelector(`#${src} feImage[data-map="${to.dataset.map}"][data-part="${to.dataset.part}"]`),i,rim?parts.length:parts.indexOf(part)];});
          // The hairline over the shapes' lights, as each shape's own was.
          shifts=[...glass.querySelectorAll(`[id^="${id}-"] feDisplacementMap`)];root.append(line);update();},
        destroy(){face.remove();line.remove();[...parts,'rim'].map(p=>`${id}-${p}`).concat(members.flatMap(m=>[...parts.map(p=>`${m.id}-${p}`),m.rim.dataset.filter])).forEach(f=>document.getElementById(f)?.remove());}};
    };
    // The player: its own fitted look (tone, bend, highlight) with what the buttons showed macOS's glass does, as
    // measured against Music's own player frames (research repo buttons/player.mjs: inside 4.75 -> 2.85, outer 3pt
    // 8.53 -> 4.40, 2pt outside 4.78 -> 3.47): colour gain by luminance, hue-keeping highlight, the page read past the
    // edge. The colour wash fitted on the buttons hurt the player and stays off.
    glassStates.player={...glassStates.focused,hlHue:true,gainL:glassStates.button.gainL,margin:12,outerDist:11.5,outerBlur:3,outerMix:.72,outerEnd:.75,outerW:2.09,washMix:0,pageMix:0};
    return {lens,rimF,shared,states:glassStates};
  })();
  // The player's Liquid Glass: five layers in a face 12pt larger than the player (the page past its edge), under its
  // content (z-index -1 in its stacking context), and the hairline in the page's colour (weight 0.8, lighter than at
  // button size). Off with the setting or reduced transparency (user.css keeps the frosted or solid player then).
  let playerFace=null;
  function syncPlayerGlass() {
    const live=document.body.classList.contains('am-liquid-player')&&!document.body.classList.contains('am-solid');
    player.classList.toggle('am-player-glass',live);
    if(!live){playerFace?.remove();player.querySelector(':scope > .am-tglass-rim')?.remove();playerFace=null;return;}
    if(playerFace)return;
    playerFace=el('div','am-player-face');player.prepend(playerFace);
    toolbarLens.lens(playerFace,{state:'player'});toolbarLens.rimF(player,{w:.8,s:.8});
  }
  syncPlayerGlass();document.addEventListener('am-settings',syncPlayerGlass);
  // Spotify's toolbar controls keep their nodes, handlers and icons; the glass is ours, in #am-toolbar-glass under
  // the toolbar, one shape per group laid on the controls' rects: back + forward and the extension icons
  // (Marketplace) as capsules lit per segment, Home a circle, the search field a capsule. Hover and press come from
  // the controls' own pointer events, with Apple Music's toolbar measured (RESEARCH.md): a press grows the long axis
  // by 2.2pt on spring(0.265, 0.48) and settles back on spring(0.17, 0.75); a group lights the segment under the
  // pointer at once, a single button fades its whole face in ~0.1s; pressed, a group glows around the pointer.
  const TG={grow:2.2,press:{response:.265,damping:.48},release:{response:.17,damping:.75},fill:{response:.12,damping:1},pressFill:{response:.25,damping:1},hover:.11,hoverGroup:.1,pressed:.13,glow:.13,falloffK:5,falloffP:.575,rim:{w:.85,s:.8}};
  class Spring{constructor(x){this.x=this.t=x;this.v=0;this.set(x,TG.fill);}set(t,{response,damping}){this.t=t;this.k=(2*Math.PI/response)**2;this.c=4*Math.PI*damping/response;}step(dt){for(let s=dt;s>1e-9;s-=.002){const h=Math.min(.002,s);this.v+=(this.k*(this.t-this.x)-this.c*this.v)*h;this.x+=this.v*h;}}get idle(){return Math.abs(this.t-this.x)<1e-4&&Math.abs(this.v)<1e-3;}}
  let toolbarGlassRoot=null,toolbarPane=null,toolbarGlasses=[],toolbarGlassKey='',tgFrame=0,tgLast=0;const tgLive=new Set();
  function tgTick(now){tgFrame=0;const dt=Math.min(.05,Math.max(0,(now-tgLast)/1000));tgLast=now;for(const g of tgLive){g.step(dt);if(g.idle)tgLive.delete(g);}if(tgLive.size)tgFrame=requestAnimationFrame(tgTick);}
  function tgWake(g){tgLive.add(g);if(!tgFrame){tgLast=performance.now();tgFrame=requestAnimationFrame(tgTick);}}
  const inRect=(r,x,y)=>x>=r.left&&x<r.right&&y>=r.top&&y<r.bottom;
  class ToolbarGlass{
    // pane: the shared glass (toolbarLens.shared) the shape is drawn in, with the other shapes of its root; without
    // one the shape has its own layers.
    constructor(controls,interactive,root=toolbarGlassRoot,pane=toolbarPane){
      this.controls=controls;this.interactive=interactive;this.group=controls.length>1;this.box=null;
      this.el=el('div','am-tglass'+(this.group?' am-tglass-group':''));this.face=el('div','am-tglass-face');
      this.lights=controls.map(()=>el('div','am-tglass-light'));this.el.append(this.face,...this.lights);root.append(this.el);
      // Eco (body.am-solid): the same shapes and motion, drawn as a solid face (user.css .am-tglass-solid), no lens.
      this.solid=!glassLive();this.pane=this.solid?null:pane;this.margin=this.solid?0:toolbarLens.states.button.margin;
      const pressed=()=>Math.abs(this.scale.x-1)>1e-4;
      if(this.solid)this.el.classList.add('am-tglass-solid');else if(pane)this.rim=pane.add(this.face,this.el,pressed).rim;else{toolbarLens.lens(this.face,{state:'button',stretch:pressed});this.rim=toolbarLens.rimF(this.el,{...TG.rim,stretch:pressed});}
      this.scale=new Spring(1);this.glow=new Spring(0);this.light=controls.map(()=>new Spring(0));this.push=controls.map(()=>new Spring(0));
      this.down=-1;this.over=-1;this.p=null;this.place();
      if(!interactive)return;
      this.off=new AbortController();const o={signal:this.off.signal};
      controls.forEach((c,i)=>{
        c.addEventListener('pointermove',e=>this.move(e),o);c.addEventListener('pointerleave',e=>{if(this.down<0)this.move(e,true);},o);
        c.addEventListener('pointerdown',e=>{if(e.button||c.disabled)return;this.down=i;this.scale.set(1+TG.grow/Math.max(this.box.width,this.box.height),TG.press);this.move(e);
          const up=ev=>{removeEventListener('pointermove',track,true);this.down=-1;this.scale.set(1,TG.release);this.move(ev,!inRect(this.box,ev.clientX,ev.clientY));},track=ev=>this.move(ev);
          addEventListener('pointermove',track,true);addEventListener('pointerup',up,{capture:true,once:true});addEventListener('pointercancel',up,{capture:true,once:true});},o);
      });
    }
    destroy(){this.off?.abort();this.el.remove();tgLive.delete(this);}
    // The shape covers the controls' union, on whole CSS pixels (a filtered layer snaps to them, its clip does not), on a
    // fractional screen scale on whole device pixels (the shared glass draws each shape's maps on them).
    place(){
      // The controls are scaled with a press (--am-tg-scale), and Spotify's colour transitions call this mid-press
      // (transitionend): measure them as at rest, or the shape kept the pressed size (Home 36.8 for 36 at 125%).
      // Buttons are moved by the snap's remainder (--am-tg-dx/dy, under half a pixel), so a glyph sits in the middle of
      // its circle when Spotify lays them out on half pixels (Home at 671.5 drew 0.5px left of its glass); measured
      // without that move.
      const k=devicePixelRatio||1,u=Number.isInteger(k)?1:1/k,snap=v=>Math.round(v/u)*u,ps=this.scale?.x||1,[ox,oy]=this.nudge||[0,0],rs=this.controls.map(c=>{const r=c.getBoundingClientRect(),cx=(r.left+r.right)/2-ox,cy=(r.top+r.bottom)/2-oy,w=r.width/ps,h=r.height/ps;return {left:cx-w/2,right:cx+w/2,top:cy-h/2,bottom:cy+h/2,width:w,height:h};}),l=snap(Math.min(...rs.map(r=>r.left))),t=snap(Math.min(...rs.map(r=>r.top))),
        w=snap(Math.max(...rs.map(r=>r.right)))-l,h=snap(Math.max(...rs.map(r=>r.bottom)))-t;
      if(this.controls.every(c=>c.tagName==='BUTTON')){
        const dx=+(l+w/2-(Math.min(...rs.map(r=>r.left))+Math.max(...rs.map(r=>r.right)))/2).toFixed(3),dy=+(t+h/2-(Math.min(...rs.map(r=>r.top))+Math.max(...rs.map(r=>r.bottom)))/2).toFixed(3);
        this.nudge=[dx,dy];this.controls.forEach(c=>{c.style.setProperty('--am-tg-dx',dx+'px');c.style.setProperty('--am-tg-dy',dy+'px');});
      }
      this.box={left:l,top:t,width:w,height:h,right:l+w,bottom:t+h};Object.assign(this.el.style,{left:l+'px',top:t+'px',width:w+'px',height:h+'px'});
      rs.forEach((r,i)=>Object.assign(this.lights[i].style,{left:r.left-l+'px',top:'0',width:r.width+'px',height:h+'px',transformOrigin:`${w/2-(r.left-l)}px 50%`}));
      this.render();
    }
    move(e,gone){
      const b=this.box,pressed=this.down>=0,inside=!gone&&inRect(b,e.clientX,e.clientY);
      this.over=inside?this.controls.findIndex(c=>!c.disabled&&inRect(c.getBoundingClientRect(),e.clientX,e.clientY)):-1;
      this.p=[Math.min(Math.max(e.clientX-b.left,0),b.width),Math.min(Math.max(e.clientY-b.top,0),b.height)];
      this.light.forEach((s,i)=>{const on=i===this.over||(pressed&&i===this.down&&e.clientY<b.bottom+40);if(this.group){s.x=s.t=on?1:0;s.v=0;}else s.set(on?1:0,TG.fill);});
      const d=pressed?Math.hypot(Math.max(b.left-e.clientX,0,e.clientX-b.right),Math.max(b.top-e.clientY,0,e.clientY-b.bottom)):0,f=pressed?1/(1+(d/TG.falloffK)**TG.falloffP):0;
      this.push.forEach((s,i)=>s.set(i===this.down&&!this.group?f:0,TG.pressFill));this.glow.set(pressed&&this.group?f:0,TG.pressFill);
      tgWake(this);this.render();
    }
    get idle(){return [this.scale,this.glow,...this.light,...this.push].every(s=>s.idle);}
    step(dt){for(const s of [this.scale,this.glow,...this.light,...this.push])s.step(dt);this.render();}
    render(){
      // The hairline's box: the glass grown by the fewest whole device pixels that make at least 1px.
      const b=this.box,k=this.scale.x,gx=(k-1)*b.width/2,gy=(k-1)*b.height/2,m=this.margin,dpr=devicePixelRatio||1,g=Math.ceil(dpr)/dpr;
      this.face.style.inset=`${(-gy-m).toFixed(4)}px ${(-gx-m).toFixed(4)}px`;if(this.rim){this.rim.dataset.grow=g;this.rim.style.inset=`${(-gy-g).toFixed(4)}px ${(-gx-g).toFixed(4)}px`;}
      this.el.style.setProperty('--am-tg-scale',k.toFixed(4));
      if(this.p){this.face.style.setProperty('--am-tg-px',(this.p[0]+gx+m).toFixed(1)+'px');this.face.style.setProperty('--am-tg-py',(this.p[1]+gy+m).toFixed(1)+'px');}
      this.face.style.setProperty('--am-tg-glow',(this.glow.x*TG.glow).toFixed(4));
      const hover=this.group?TG.hoverGroup:TG.hover;this.lights.forEach((l,i)=>l.style.setProperty('--am-tg-light',(this.light[i].x*hover+this.push[i].x*TG.pressed).toFixed(4)));
      this.controls.forEach(c=>c.style.setProperty('--am-tg-scale',k.toFixed(4)));
      this.pane?.update();
    }
  }
  // Groups from the toolbar as Spotify renders it; rebuilt only when its controls change, re-placed on any resize.
  const toolbarGlassResize=typeof ResizeObserver==='function'?new ResizeObserver(()=>toolbarGlasses.forEach(g=>g.place())):null;
  const glassLive=()=>document.body.classList.contains('am-liquid')&&!document.body.classList.contains('am-solid');
  // Eco keeps the Liquid Glass shapes (circles and capsules), solid: only the lens is the costly part.
  const glassShapes=()=>document.body.classList.contains('am-liquid');
  function syncToolbarGlass(toolbar) {
    const live=glassShapes(),lens=glassLive();
    const lead=toolbar.querySelector('.am-toolbar-leading'),center=toolbar.querySelector('.am-toolbar-center'),search=center?.querySelector('form[role="search"],[role="search"]');
    const history=[...(lead?.querySelector('.main-globalNav-historyButtonsWrapper')||lead||toolbar).querySelectorAll('button')].slice(0,2);
    const extensions=[...(lead?.querySelectorAll('button')||[])].filter(b=>!history.includes(b)&&b.offsetWidth);
    // Spicetify's top-bar buttons ("Update Spicetify", in Spotify's back/forward box) are a shape of their own, apart
    // from the Marketplace icons: in one capsule the two sat unevenly and it touched back + forward's.
    const topbar=extensions.filter(b=>b.closest('.spicetify-topbar-button')),links=extensions.filter(b=>!topbar.includes(b));
    // Spotify spaces back and forward 8px apart; one capsule wants them touching (user.css .am-tg-pair).
    if(history.length===2&&history[0].parentElement===history[1].parentElement)history[0].parentElement.classList.add('am-tg-pair');
    const home=[...(center?.querySelectorAll('button')||[])].filter(b=>!search?.contains(b)&&b.offsetWidth);
    // The search field's glass is its input's rect: the form around it is taller.
    const field=search?.querySelector('input')||search;
    const sets=live?[[history,true],[topbar,true],[links,true],...home.map(b=>[[b],true]),[field?[field]:[],false]].filter(([c])=>c.length):[];
    const key=(lens?'':'solid:')+sets.map(([c])=>c.map(n=>n.getAttribute('aria-label')||n.tagName).join('+')).join('|');
    if(key===toolbarGlassKey&&toolbarGlasses.every(g=>g.controls.every(c=>c.isConnected)))return toolbarGlasses.forEach(g=>g.place());
    toolbarGlassKey=key;toolbarGlasses.forEach(g=>g.destroy());toolbarGlasses=[];toolbarPane?.destroy();toolbarPane=null;toolbarGlassResize?.disconnect();
    document.body.classList.toggle('am-tglass-on',sets.length>0);
    if(!sets.length){toolbarGlassRoot?.remove();toolbarGlassRoot=null;return;}
    // #main isolates Spotify's app (its own stacking context), so the glass goes in it, after React's .Root: over
    // the page and under the toolbar. In <body>, like the sidebar and the player, it covered the toolbar's icons.
    if(!toolbarGlassRoot){toolbarGlassRoot=el('div','');toolbarGlassRoot.id='am-toolbar-glass';}
    const host=document.getElementById('main')||document.body;if(toolbarGlassRoot.parentElement!==host)host.append(toolbarGlassRoot);
    toolbarPane=lens?toolbarLens.shared(toolbarGlassRoot,{state:'button'},TG.rim):null;toolbarGlasses=sets.map(([c,i])=>new ToolbarGlass(c,i));toolbarPane?.build();
    if(toolbarGlassResize){toolbarGlassResize.observe(toolbar);sets.forEach(([c])=>c.forEach(n=>toolbarGlassResize.observe(n)));}
  }
  // The artist page's floating back and share + more get the same glass, in a layer of their own inside #am-artist
  // (its own stacking context, over #main), rebuilt with the page (renderArtist).
  let artistGlasses=[],artistPane=null,artistGlassArgs=null;
  function syncArtistGlass(root,back,actions) {
    // The class first: it sizes the buttons the glass is laid on.
    artistGlassArgs=root?[root,back,actions]:null;
    artistGlasses.forEach(g=>g.destroy());artistPane?.destroy();artistPane=null;const live=!!root&&glassShapes();artistView.classList.toggle('am-tglass-on',live);
    if(live&&glassLive())artistPane=toolbarLens.shared(root,{state:'button'},TG.rim);
    artistGlasses=live?[new ToolbarGlass([back],true,root,artistPane),new ToolbarGlass(actions,true,root,artistPane)]:[];artistPane?.build();
  }
  // A ResizeObserver misses controls that only move (the toolbar follows --am-side), so the shapes are placed again
  // two frames after a settings change (sidebar width) and when a transition in the toolbar or sidebar ends.
  const placeGlasses=()=>[...toolbarGlasses,...artistGlasses].forEach(g=>g.place());
  addEventListener('resize',placeGlasses);
  document.addEventListener('am-settings',()=>{if(boundToolbar)syncToolbarGlass(boundToolbar);syncArtistGlass(...(artistGlassArgs?.[0].isConnected?artistGlassArgs:[null]));requestAnimationFrame(()=>requestAnimationFrame(placeGlasses));});
  document.addEventListener('transitionend',event=>{if(toolbarGlasses.length&&(boundToolbar?.contains(event.target)||event.target.closest?.('#am-sidebar')))placeGlasses();},true);
  // Option B for the caption backing (settings.captionGlass 'liquid'): one ToolbarGlass per group of Spotify's native
  // buttons, laid on fixed slots where the frosted capsules sit, each with its own lens (no shared pane), dark-tinted
  // through its light layer (user.css #am-caption-glass) so the white glyphs stay readable in light mode too. In full
  // screen the theme's own buttons hide, and come back on hover over their frosted fill.
  let captionRoot=null,captionGlasses=[],captionKey='';
  function syncCaptionGlass() {
    const b=document.body.classList,want=onWindows&&settings.captionGlass==='liquid'&&b.contains('am-windows')&&!b.contains('am-traffic')&&!(b.contains('am-caption-drawn')&&(b.contains('am-caption-flush')||document.fullscreenElement))&&glassShapes(),key=want?(glassLive()?'lens':'solid'):'';
    b.toggle('am-caption-liquid',want);if(key===captionKey)return;captionKey=key;
    captionGlasses.forEach(g=>g.destroy());captionGlasses=[];
    if(!want){captionRoot?.remove();captionRoot=null;return;}
    if(!captionRoot){captionRoot=el('div','');captionRoot.id='am-caption-glass';captionRoot.setAttribute('aria-hidden','true');}
    if(!captionRoot.isConnected)document.body.append(captionRoot);
    captionGlasses=['menu','buttons'].map(kind=>{let slot=captionRoot.querySelector('.am-caption-'+kind);if(!slot){slot=el('div','am-caption-slot am-caption-'+kind);captionRoot.append(slot);}return new ToolbarGlass([slot],false,captionRoot,null);});
  }
  document.addEventListener('am-settings',syncCaptionGlass);if(onWindows)document.addEventListener('fullscreenchange',syncCaptionGlass);addEventListener('resize',()=>captionGlasses.forEach(g=>g.place()));syncCaptionGlass();
  function spicyPage() { return document.getElementById('SpicyLyricsPage'); }
  function runSpicyControl(id) {
    const native=document.getElementById(id);
    if(!native){notify(T('Spicy Lyrics henüz hazır değil. Eklenti yüklendiğinde tekrar dene.','Spicy Lyrics isn\'t ready yet. Try again once the extension has loaded.'));return;}
    // Invoke the installed extension's real controls, including its settings,
    // route history, pending page mount and fullscreen lifecycle.
    native.click();
  }
  function toggleSpicyLyrics() { runSpicyControl('SpicyLyrics_PageButton'); }
  // Spotify's Connect button has no test id and a translated label; it follows the queue button.
  function nativeConnect() {
    const buttons=[...document.querySelectorAll('.am-native-player button')];
    return document.querySelector('.am-native-player button[aria-describedby*="connect"]')||buttons[buttons.findIndex(b=>b.matches('[data-testid="control-button-queue"]'))+1]||null;
  }
  // Spicy Lyrics' full-screen button opens Cinema View (its page over the window, no document full screen) when Shift is
  // held: Spicy follows Shift with keydown/keyup on window and reads it on the click. settings.fullscreenView picks what a
  // plain click opens and Shift-click the other (#254); Spicy's state is put back to the real key afterwards.
  function spicyFullscreen(event) {
    const held=!!event?.shiftKey,shift=down=>dispatchEvent(new KeyboardEvent(down?'keydown':'keyup',{key:'Shift',code:'ShiftLeft'}));
    shift((settings.fullscreenView==='cinema')!==held);runSpicyControl('SpicyLyrics_FullscreenButton');shift(held);
  }
  defineSetting({key:'fullscreenView',group:'player',rank:.5,label:T('Kapağa tıklama','Clicking the artwork'),type:'choice',style:'segmented',default:'full',context:['player'],
    options:[['full',T('Tam ekran','Full screen')],['cinema','Cinema View']],dim:()=>!document.getElementById('SpicyLyrics_FullscreenButton'),
    note:T('Spicy Lyrics’in görünümü. Cinema View pencerede kalır; Shift ile tıklama ötekini açar.','Spicy Lyrics’ view. Cinema View stays in the window; Shift-click opens the other.')});
  // Artwork opens Spicy Lyrics' fullscreen view, or Spotify's own when it is absent; a video podcast's opens its video.
  function toggleFullscreen(event) {
    if(videoToggle())return;
    if(document.getElementById('SpicyLyrics_FullscreenButton')){spicyFullscreen(event);return;}
    const native=document.querySelector('[data-testid="fullscreen-mode-button"]');
    if(native)native.click();else notify(T('Tam ekran bu Spotify sürümünde kullanılamıyor.','Full screen is not available in this version of Spotify.'));
  }
  // "Add to playlist" swaps its row of filters, arrows and all, when its search field is typed in; the reconcile pass
  // does not see that, so the panel is watched while it is open. The new arrows are tagged before they are painted.
  let addingPanel=null;
  const addingObserver=new MutationObserver(records=>{if(!document.hidden&&records.some(r=>r.addedNodes.length))tagChevrons(addingPanel);});
  function watchAdding(panel) {
    if(panel===addingPanel)return;
    addingObserver.disconnect();addingPanel=panel;
    if(panel){tagChevrons(panel);addingObserver.observe(panel,{childList:true,subtree:true});}
  }
  let friendPane=null,asideSeq=0;const asideSeen=new WeakMap();
  function syncNativePanels() {
    // Spotify 1.3 opens Friend Activity and the queue in the right panel as an <aside> labelled like the button
    // that opens it (data-restore-focus-key "buddy_feed" / "queue"); the panel otherwise holds the hidden Now
    // Playing view. Reading the open state from the panel itself means any close button closes the sheet.
    // Panels cross-fade: the outgoing <aside> stays mounted beside the incoming one for a few hundred ms, so the
    // newest one is current. The outgoing one is hidden by a data attribute, which survives React rewriting class.
    const asides=[...document.querySelectorAll('.am-native-right aside[aria-label]')];
    for(const a of asides)if(!asideSeen.has(a))asideSeen.set(a,++asideSeq);
    const current=asides.reduce((a,b)=>!a||asideSeen.get(b)>asideSeen.get(a)?b:a,null);
    for(const a of asides)if(a.hasAttribute('data-am-current')!==(a===current))a.toggleAttribute('data-am-current',a===current);
    const panelOf=native=>{const label=native?.getAttribute('aria-label');return label&&current?.getAttribute('aria-label')===label?current:null;};
    const panelFor=key=>panelOf(document.querySelector(`[data-restore-focus-key="${key}"]`));
    const friends=panelFor('buddy_feed'),devices=panelOf(nativeConnect());
    if(friends||performance.now()-friendsPending>3000)friendsPending=0;
    for(const [node,open] of [[friendsButton,friends||friendsPending],[connectButton,devices]]){node.classList.toggle('am-active',!!open);setAttributeIfChanged(node,'aria-pressed',String(!!open));}
    // A playlist's Add (Spotify's "assisted curation") opens "Add to playlist" there too; its button carries no label
    // to match, so being pressed names the current panel as its own.
    const adding=current&&document.querySelector('[data-restore-focus-key="assisted_curation"][aria-pressed="true"]')?current:null;
    // Older clients without labelled panels: find the feed itself. With labels, the outgoing feed must not count.
    const feed=friends||panelFor('queue')||devices||adding||(asides.length?null:
      document.querySelector('.fkgR9mQfUbjSxQi0FXd4')
      ||document.querySelector('[data-testid^="buddy-feed-"]')?.parentElement);
    document.body.classList.toggle('am-panel-open',!!feed);watchAdding(feed&&feed===adding?adding:null);
    if(!feed){friendPane?.classList.remove('am-native-panel-open');friendPane=null;return;}
    const mark=(n,name)=>{if(!n.hasAttribute(name))n.setAttribute(name,'');};
    mark(feed,'data-am-sheet');
    if(friendPane?.contains(feed)){for(let n=feed;n&&n!==friendPane;n=n.parentElement)mark(n,'data-am-fill');return;}
    friendPane?.classList.remove('am-native-panel-open');
    friendPane=feed.closest('.am-native-sidebar,.am-native-right');
    if(!friendPane){
      // New Spotify versions can portal this panel into a zero-width overlay
      // rather than a grid pane. Size that host, without moving React nodes.
      for(let n=feed.parentElement;n&&n!==root&&n!==document.body;n=n.parentElement){
        const style=getComputedStyle(n);
        if(n!==main&&n!==main.parentElement&&(style.display==='none'||n.getBoundingClientRect().width<2))friendPane=n;
      }
    }
    friendPane ||= feed.parentElement;
    friendPane?.classList.add('am-native-panel-open');
    for(let n=feed;n&&n!==friendPane;n=n.parentElement)mark(n,'data-am-fill');
  }
  let observedSpicyPage=null;
  const spicyObserver=new MutationObserver(syncSpicyControls);
  function setAttributeIfChanged(node,name,value) { if(node.getAttribute(name)!==value)node.setAttribute(name,value); }
  function syncSpicyControls() {
    const page=spicyPage();
    if(page!==observedSpicyPage){spicyObserver.disconnect();observedSpicyPage=page;if(page)spicyObserver.observe(page,{attributes:true,attributeFilter:['class']});}
    const fullscreen=!!page?.classList.contains('Fullscreen');
    document.body.classList.toggle('am-spicy-fullscreen',fullscreen);
    const lyricsOpen=routePath()==='/SpicyLyrics';
    if(document.body.classList.contains('am-spicy-route')!==lyricsOpen){document.body.classList.toggle('am-spicy-route',lyricsOpen);npApply();}
    const available=!!document.getElementById('SpicyLyrics_PageButton');
    popupLyricsButton.hidden=!document.getElementById('SpicyLyrics_PopupLyricsButton');
    lyricsButton.classList.toggle('am-active',lyricsOpen);
    setAttributeIfChanged(lyricsButton,'aria-pressed',String(lyricsOpen));
    setAttributeIfChanged(lyricsButton,'title',available?(lyricsOpen?T('Spicy Lyrics sözlerini kapat','Hide Spicy Lyrics'):T('Spicy Lyrics sözlerini aç','Show Spicy Lyrics')):T('Spicy Lyrics yükleniyor…','Spicy Lyrics is loading…'));
    fullscreenButton.classList.toggle('am-active',fullscreen);
    setAttributeIfChanged(fullscreenButton,'aria-pressed',String(fullscreen));
    setAttributeIfChanged(fullscreenButton,'title',fullscreen?T('Tam ekrandan çık','Exit Full Screen'):T('Tam ekran','Full Screen'));
    npSpicyCheck();
  }
  // Playlist and album pages label Spotify's play button Play/Pause in CSS; this says whether that page is the one playing.
  function syncEntityPlaying() {
    const [,kind,id]=/^\/(playlist|album|episode)\/([A-Za-z0-9]+)/.exec(routePath())||[];
    const playing=!!kind&&(kind==='episode'?S.Player.data?.item?.uri:S.Player.data?.context?.uri)===`spotify:${kind}:${id}`&&!!isPlaying();
    document.body.classList.toggle('am-entity-playing',playing);
  }
  let previousTrack='',previousPlaying=null;
  function showPlaying(playing){if(playing===previousPlaying)return;previousPlaying=playing;play.innerHTML=svg(playing?'pause':'play');play.setAttribute('aria-label',playing?T('Duraklat','Pause'):T('Çal','Play'));play.title=playing?T('Duraklat','Pause'):T('Çal','Play');}
  // Spotify's repeat mode: 0 off, 1 the context, 2 the song, which gets its own glyph and name (#264).
  let repeatMode=null;
  function showRepeat(mode){if(mode===repeatMode)return;repeatMode=mode;const one=mode===2,label=one?T('Şarkıyı Yinele','Repeat One'):T('Yinele','Repeat');
    repeat.innerHTML=svg(one?'repeatOne':'repeat');repeat.title=label;repeat.setAttribute('aria-label',label);repeat.setAttribute('aria-pressed',String(!!mode));repeat.classList.toggle('am-active',!!mode);}
  function syncPlayer() {
    if(document.hidden||!S.Player.origin?._state) return;
    syncEntityPlaying();
    const playing=isPlaying();if(playWant===null||playing===playWant){playWant=null;showPlaying(playing);}
    shuffle.classList.toggle('am-active',!!S.Player.getShuffle());showRepeat(Number(S.Player.getRepeat())||0);
    setAttributeIfChanged(shuffle,'aria-pressed',String(!!S.Player.getShuffle()));
    const level=S.Player.getVolume();if(volume.value!==String(level)){volume.value=String(level);renderVolume(level);if(level>0)unmutedVolume=level;}
    if(!dragging)renderProgress(S.Player.getProgressPercent()||0,false);
    const liked=!!S.Player.getHeart?.();
    star.classList.toggle('am-active',liked);setAttributeIfChanged(star,'aria-pressed',String(liked));
    setAttributeIfChanged(star,'title',liked?T('Beğenilen Şarkılar\'dan çıkar','Remove from Liked Songs'):T('Beğenilen Şarkılar\'a ekle','Add to Liked Songs'));
    const item=S.Player.data?.item,meta=item?.metadata||{};
    const episode=/^spotify:(episode|chapter):/.test(item?.uri||'');if(document.body.classList.contains('am-episode')!==episode)document.body.classList.toggle('am-episode',episode);
    if(episode){const speed=speedText(playbackSpeed());if(speedButton.textContent!==speed)speedButton.textContent=speed;}
    const trackTitle=item?.name||meta.title||'',trackArtist=meta.artist_name||item?.artists?.map(a=>a.name).join(', ')||'';
    const album=item?.album?.name||meta.album_title||'';
    const key=[item?.uri,trackTitle,trackArtist,album,settings.lcdLinks].join('\n');
    if(key!==previousTrack){
      const changed=previousTrack!=='';previousTrack=key;closePopover();
      title.set(trackTitle);
      if(settings.lcdLinks==='spotify'){
        const named=(item?.artists||[]).filter(a=>a?.name),artists=named.length?named:trackArtist?[{name:trackArtist,uri:meta.artist_uri}]:[];
        const parts=artists.flatMap((a,i)=>[...(i?[{text:', '}]:[]),{text:a.name,uri:a.uri}]);
        if(album)parts.push(...(parts.length?[{text:' — '}]:[]),{text:album,uri:item?.album?.uri||meta.album_uri});
        subtitle.set(parts.map(p=>p.text).join(''),parts);
      }else subtitle.set([trackArtist,album].filter(Boolean).join(' — '));
      track.classList.toggle('am-has-track',!!trackTitle);
      const images=item?.images?.length?item.images:item?.album?.images||[];
      const art=spotifyImage((images.find(i=>i.label==='small')||images.find(i=>i.label==='standard')||images[0])?.url||meta.image_small_url||meta.image_url||'');
      if(!art){cover.hidden=true;cover.removeAttribute('src');}else if(cover.getAttribute('src')!==art)cover.src=art;
      renderProgress(S.Player.getProgressPercent()||0,true);
      if(changed&&!reducedMotion.matches){lcd.classList.remove('am-swap');void lcd.offsetWidth;lcd.classList.add('am-swap');}
    }
    npTick();
  }
  // Now Playing pane (#73): Apple Music's iOS Now Playing at the window's right edge, beside the floating player
  // ('beside': artwork, title and lyrics, no second set of transport controls) or instead of it ('only': the player's
  // own scrubber, transport, volume, Connect and queue buttons move into the pane, so their handlers and state stay
  // one). The page makes room through --am-right (user.css). The artwork can move: Spotify Canvas (the track's
  // metadata names the clip on Spotify's CDN) or Apple Music's motion artwork, found through m8tec's index (they
  // agreed to mcloud using it with a client= tag); nothing is requested unless that option is picked. Lyrics are
  // Spotify's own (the color-lyrics request its lyrics page makes), synced line by line.
  icons.collapse='<path d="M20 4l-6.5 6.5M14 4.5v6h6M4 20l6.5-6.5M10 19.5v-6H4"/>';
  icons.nowPlaying='<rect x="3" y="4" width="18" height="16" rx="2.5"/><path d="M14.5 4v16"/>';
  const np=el('aside','');np.id='am-nowplaying';np.setAttribute('aria-label',T('Şimdi Çalan','Now Playing'));np.hidden=true;
  const npBg=el('img','am-np-bg'),npBleed=el('video','am-np-bleed'),npBody=el('div','am-np-body');
  const npArt=el('div','am-np-art'),npCover=el('button','am-np-cover'),npImg=el('img',''),npMotion=el('video','am-np-motion');
  npCover.type='button';npCover.setAttribute('aria-label',T('Tam ekran','Full Screen'));npCover.title=T('Tam ekran','Full Screen');npCover.addEventListener('click',toggleFullscreen);
  for(const img of [npBg,npImg]){img.alt='';img.decoding='async';img.addEventListener('error',()=>img.removeAttribute('src'));}
  npCover.append(npImg,npMotion);npArt.append(npCover);
  const npMeta=el('div','am-np-meta'),npThumb=el('img','am-np-thumb'),npText=el('div','am-np-text');npThumb.alt='';npThumb.decoding='async';
  const npTitle=marquee('am-np-title'),npArtist=marquee('am-np-artist'),npTitleRow=el('div','am-np-titlerow'),npExplicit=el('span','am-explicit','E');
  npExplicit.title=T('Müstehcen','Explicit');npExplicit.setAttribute('aria-label',npExplicit.title);npExplicit.hidden=true;
  npTitleRow.append(npTitle.root,npExplicit);npText.append(npTitleRow,npArtist.root);
  npTitle.root.addEventListener('click',()=>{const item=S.Player.data?.item,uri=item?.album?.uri||item?.metadata?.album_uri;if(uri)go('/'+uri.split(':').slice(1).join('/'));});
  npArtist.root.addEventListener('click',()=>{const uri=S.Player.data?.item?.artists?.[0]?.uri||S.Player.data?.item?.metadata?.artist_uri;if(uri?.startsWith('spotify:artist:'))go('/artist/'+uri.split(':')[2]);});
  const npStar=button(T('Beğenilen Şarkılar\'a ekle','Add to Liked Songs'),'star',()=>star.click(),'am-np-star');
  const npMore=button(T('Diğer seçenekler','More'),'more',()=>openTrackMenu(npMore),'am-np-more');
  npMeta.append(npThumb,npText,npStar,npMore);
  const npLyricsBox=el('div','am-np-lyrics'),npControls=el('div','am-np-controls'),npActions=el('div','am-np-actions');
  npLyricsBox.setAttribute('aria-live','off');
  // Full screen: beside the player, Spicy Lyrics' page (its own button, clicked), and on that page Spicy's own full
  // screen. Without Spicy Lyrics (or with the controls in the pane) the pane fills the window itself; Esc or the button
  // again leaves.
  const npFull=button(T('Tam ekran sözler','Full-screen lyrics'),'expand',event=>npFullscreen(!npFullOn,event),'am-np-fullscreen');
  // Beside the player the pane closes itself; it comes back from the player's Now Playing button or its "…" menu.
  const npClose=button(T('Şimdi Çalan\'ı kapat','Close Now Playing'),'close',()=>npOpen(false),'am-np-close');
  // The pane's own options (#179), as Music on iPhone keeps them in Now Playing: drawn from the settings' definitions.
  const npOptions=button(T('Panel seçenekleri','Sidebar options'),'sliders',()=>togglePopover(npOptions,()=>contextEntries('np')),'am-np-options');
  npOptions.setAttribute('aria-haspopup','menu');npActions.append(npOptions,npFull);np.append(npClose);
  npBody.append(npArt,npMeta,npLyricsBox,npControls,npActions);np.append(npBg,npBleed,npBody);document.body.append(np);
  // Right-click: the song's menu over its artwork and title, the pane's options elsewhere.
  np.addEventListener('contextmenu',event=>{
    if(popover.contains(event.target))return;event.preventDefault();const at={x:event.clientX,y:event.clientY};
    if(S.Player.data?.item?.uri&&event.target.closest('.am-np-art,.am-np-meta'))openTrackMenu(at);else togglePopover(at,()=>contextEntries('np'));
  });
  // The player's Now Playing button turns the pane on and off (beside the player; the settings window picks "sidebar
  // only"). It is always there unless the settings window's button picker hides it; the player's "…" menu does the same.
  const npToggle=button(T('Şimdi Çalan','Now Playing'),'nowPlaying',()=>npOpen((npWant??settings.nowPlaying)==='off'),'am-np-toggle');
  npToggle.dataset.amButton='nowplaying';npToggle.dataset.amLabel=T('Şimdi Çalan','Now Playing');lyricsButton.after(npToggle);
  // Beside the player, Spicy Lyrics' page takes the lyrics (its own full screen is a click away there).
  const npHandsToSpicy=()=>(npWant??settings.nowPlaying)==='beside'&&!!document.getElementById('SpicyLyrics_PageButton');
  // Spicy Lyrics as the pane's lyrics (settings.npLyricsSource): Spicy draws its sidebar card only into Spotify's own Now
  // Playing view, which stays mounted in the hidden right column, and that column can't be drawn over the pane (it is in
  // #main, under the theme's layers). So the pane steps aside and user.css shows the column in its place, filled by the
  // card in Spicy's expanded state (its own button, clicked). Nothing is moved. Without the card (Spicy missing or its
  // card off, a song it has no lyrics for, the queue in that column) the pane comes back with Spotify's lyrics.
  // Under the artwork (not Plain) the pane stays for its artwork and title, cut off where its lyrics start; the column
  // fills the rest. The cut is measured (--am-np-split) whenever the pane or its lyrics box changes size, and after npApply
  // changes the look: in a short window Large and Blended give the lyrics box the same size in another place (#153).
  const npSpicyCard=()=>document.querySelector('.am-native-right #SpicyLyricsNPVCard');
  let npSpicyOn=false,npSpicySplit=false,npSpicyExpanded=false,npSpicyClicked=null;
  // Instead of the player (#182) the player's controls stay under the lyrics: a second cut, from the lyrics box's bottom.
  const npMeasureSplit=()=>{
    if(!npSpicySplit||np.hidden)return;
    const box=npLyricsBox.getBoundingClientRect(),pane=np.getBoundingClientRect(),only=document.body.classList.contains('am-np-only');
    document.body.style.setProperty('--am-np-split',Math.round(box.top-pane.top)+'px');
    document.body.style.setProperty('--am-np-split-end',only?Math.round(pane.bottom-box.bottom)+'px':'0px');
  };
  const npSplitObserver=new ResizeObserver(npMeasureSplit);
  // On Spicy Lyrics' page the pane stays (#120) with the artwork and title only: the page has the lyrics.
  const npOnSpicyPage=()=>document.body.classList.contains('am-spicy-route');
  const npOpenFor=mode=>mode==='only'||mode==='beside';
  // Not for a video podcast: Spicy has no lyrics for one, and its expanded card hides Spotify's video under it.
  const npSpicyWanted=mode=>npOpenFor(mode)&&!npOnSpicyPage()&&!npFullOn&&settings.npLyricsSource==='spicy'&&(settings.npLyricsPlace==='below'||settings.npBg==='plain')
    &&!document.body.classList.contains('am-panel-open')&&!npQueueOn&&!/^spotify:(episode|chapter):/.test(S.Player.data?.item?.uri||'')&&!!npSpicyCard();
  function npSpicyFill() {
    const card=npSpicyCard(),right=card?.closest('.am-native-right');if(!card)return;
    for(let n=card.closest('aside');n&&n!==right;n=n.parentElement)if(!n.hasAttribute('data-am-np-fill'))n.setAttribute('data-am-np-fill','');
    // Expanding a collapsed card also opens it (Spicy's own rule). Each card is clicked once: its morph takes a moment.
    if(card.classList.contains('Expanded')||npSpicyClicked===card)return;
    const expand=card.querySelector('#NPVCardMaximize');if(expand){npSpicyClicked=card;npSpicyExpanded=true;expand.click();}
  }
  // The card comes and goes inside Spotify's view (Spicy rebuilds it); the reconciliation and panel swaps check whether
  // the pane must follow, or a new card needs filling.
  function npSpicyCheck(){if(!npReady)return;if(npSpicyWanted(npWant??settings.nowPlaying)!==npSpicyOn)npApply();else if(npSpicyOn)npSpicyFill();}
  function npSpicySource(value) {
    // Back to Spotify's lyrics: the card returns to the size it had before the theme expanded it.
    if(value!=='spicy'&&npSpicyExpanded){npSpicyExpanded=false;const card=npSpicyCard();if(card?.classList.contains('Expanded'))card.querySelector('#NPVCardMaximize')?.click();}
    npApply();
  }
  // Shown or hidden at once, saved after that frame is painted: saving tells the settings window, the menus and the
  // toolbar glass, which reads layout, and that forced layout cost the opening frame 20-40ms (measured in the client).
  let npWant=null;
  function npOpen(on) {
    npFullscreen(false);const value=on?'beside':'off';if((npWant??settings.nowPlaying)===value)return;
    npWant=value;npAnimateArm();npApply();
    requestAnimationFrame(()=>setTimeout(()=>{if(npWant!==value)return;npWant=null;npSet('nowPlaying',value);}));
  }
  // Opening and closing ease: the pane slides in from the right while the page's right column widens (Apple Music opens
  // its sidebar player the same way). The column moves through the registered --am-right, so its grid track can
  // transition; reduced motion, or a build without the animation API, keeps the plain switch.
  let npAnimTimer=0,npLeaveTimer=0,npAnim=null,npResizeTimer=0;
  function npAnimateArm() {
    if(reducedMotion.matches)return;
    document.body.classList.add('am-np-anim');void document.body.offsetWidth;
    clearTimeout(npAnimTimer);npAnimTimer=setTimeout(()=>document.body.classList.remove('am-np-anim'),320);
  }
  function npAnimate(show) {
    if(reducedMotion.matches||typeof np.animate!=='function')return;
    const shift=Math.round(np.offsetWidth*.16),from=show?`translateX(${shift}px)`:'none',to=show?'none':`translateX(${shift}px)`;
    npAnim?.cancel();
    npAnim=np.animate([{transform:from,opacity:show?0:1},{transform:to,opacity:show?1:0}],{duration:240,easing:'cubic-bezier(.32,.72,0,1)',fill:'both'});
    npAnim.finished.then(()=>{if(!npLeaveTimer)npAnim?.cancel();}).catch(()=>{});
  }
  // Pointing at the button gets the pane ready (text, artwork, lyrics) while it is still hidden, so opening only shows it.
  function npPrepare() {
    if(!npReady||document.hidden||!np.hidden||settings.npLyricsSource==='spicy'&&npSpicyCard())return;
    const item=S.Player.data?.item;if((item?.uri||'')!==npTrackKey)npTrack(item);
  }
  npToggle.addEventListener('pointerenter',npPrepare);npToggle.addEventListener('focus',npPrepare);
  let npFullOn=false;
  function npFullscreen(on,event) {
    if(on&&npHandsToSpicy()){if(routePath()==='/SpicyLyrics')spicyFullscreen(event);else runSpicyControl('SpicyLyrics_PageButton');return;}
    if(npFullOn===on)return;
    npFullOn=on;npAnim?.cancel();npAnim=null;document.body.classList.toggle('am-np-full',on);npSyncFull();
    // The lines move to a new layout: back to the one being sung (or loaded, when the pane showed none).
    if(!npLyricsShown()){clearTimeout(npLyricTimer);npLyricsBox.replaceChildren();npLyrics=null;npLyricUri=null;}
    else if(npLyrics&&npLyricUri===(S.Player.data?.item?.uri||''))npJumpLyrics();else{npLyricUri=null;npLoadLyrics(S.Player.data?.item);}
  }
  function npSyncFull() {
    const label=npFullOn?T('Tam ekrandan çık','Exit Full Screen'):!npHandsToSpicy()?T('Tam ekran sözler','Full-screen lyrics'):npOnSpicyPage()?T('Tam ekran','Full Screen'):T('Spicy Lyrics\'te aç','Open in Spicy Lyrics');
    if(npFull.classList.contains('am-active')!==npFullOn)npFull.innerHTML=svg(npFullOn?'collapse':'expand');
    npFull.classList.toggle('am-active',npFullOn);setAttributeIfChanged(npFull,'aria-pressed',String(npFullOn));
    setAttributeIfChanged(npFull,'aria-label',label);setAttributeIfChanged(npFull,'title',label);
  }
  document.addEventListener('keydown',event=>{if(npFullOn&&event.key==='Escape'&&!popover.contains(event.target)){event.preventDefault();npFullscreen(false);}});
  // The player's "…" menu hides the pane beside the player, and shows it again when the button picker hid its button.
  function npMenuEntries() {
    const mode=npWant??settings.nowPlaying,open=mode!=='off';
    if(mode==='only'||!open&&!(Array.isArray(settings.playerHidden)&&settings.playerHidden.includes('nowplaying')))return [];
    return [{label:open?T('Şimdi Çalan\'ı Gizle','Hide Now Playing'):T('Şimdi Çalan\'ı Göster','Show Now Playing'),action:()=>npOpen(!open)}];
  }

  // Playing Next (#182): the queue button shows the queue inside the open pane instead of Spotify's queue panel beside
  // it, as Music on macOS switches its one right panel between Lyrics and Playing Next; the cover shrinks beside the title.
  const npQueue=el('div','am-np-queue'),npQueueHead=el('div','am-np-queue-head',T('Sıradaki','Playing Next')),npQueueList=el('div','am-np-queue-list');
  // History (#210) sits above Playing Next in the same list, as in Music on iOS: the list opens on Playing Next and
  // scrolling up shows the songs played before, the latest nearest the current one.
  const npHistHead=el('div','am-np-queue-head',T('Geçmiş','History')),npHistBox=el('div','am-np-history'),npNextBox=el('div','am-np-queue-next');
  npHistHead.hidden=npHistBox.hidden=true;
  npQueueList.setAttribute('role','list');npQueueList.append(npHistHead,npHistBox,npQueueHead,npNextBox);npQueue.append(npQueueList);npBody.insertBefore(npQueue,npLyricsBox);
  const npQueueArt=lazyObserver(npQueueList,'200px 0px');
  let npQueueOn=false,npQueueKey=null,npQueueTimer=0,npHistKey=null,npHistShown=null,npHistTimer=0,npHistPinned=true;
  // Spicetify keeps the queue in Spicetify.Queue; delimiters and the like are left out.
  // A song's provider says whether the user queued it ('queue', which Remove from Queue can take back) or it comes next from the context.
  const npQueueItems=()=>(S.Queue?.nextTracks||[]).map(t=>({...(t?.contextTrack||t),queued:t?.provider==='queue'})).filter(t=>/^spotify:(track|episode|local):/.test(t?.uri||'')).slice(0,50);
  // One row: a click plays the song; right-click opens its menu, as on the artist page's songs, not the pane's options (#210).
  function npQueueRow({uri,title,artist,image,artistUri,albumUri},play,remove) {
    const row=el('button','am-np-queue-row'),img=el('img',''),text=el('span','am-np-queue-text');
    row.type='button';row.setAttribute('role','listitem');img.alt='';img.decoding='async';
    const src=spotifyImage(image||'');if(src)img.dataset.src=src;
    text.append(el('span','am-np-queue-title',title||''),el('span','am-np-queue-artist',artist||''));
    row.append(img,text);row.addEventListener('click',play);
    const song={uri,name:title,artists:{items:[{uri:artistUri}]},albumOfTrack:{uri:albumUri}};
    const items=()=>[...songItems(song,play,{artist:true})(),...(remove?['-',{label:T('Sıradan Çıkar','Remove from Queue'),action:remove}]:[])];
    row.addEventListener('contextmenu',event=>{event.preventDefault();event.stopPropagation();togglePopover({x:event.clientX,y:event.clientY},items);});
    return row;
  }
  const npQueueObserve=()=>{for(const img of npQueueList.querySelectorAll('img[data-src]'))observeLazy(npQueueArt,img);};
  // Keeps Playing Next's heading at the list's top until the user scrolls away from it (History grows above it).
  const npHistOffset=()=>npQueueHead.getBoundingClientRect().top-npQueueList.getBoundingClientRect().top;
  const npHistPin=()=>{if(npHistPinned&&npQueueOn&&!npHistBox.hidden)npQueueList.scrollTop+=npHistOffset();};
  npQueueList.addEventListener('scroll',()=>{if(npQueueOn)npHistPinned=Math.abs(npHistOffset())<2;},{passive:true});
  // Drag to reorder (#182), as Spotify's own queue panel does it: PlayerAPI.reorderQueue moves songs by uid before or after
  // another one (a song dropped before a queued one joins the queue). The row moves at once; the list is not re-read while
  // a song is dragged, nor until Spotify has the new order. The drag also carries the song's own data, so it can be
  // dropped on a playlist in the sidebar.
  icons.grip='<path d="M5 8h14M5 12h14M5 16h14"/>';
  let npQueueDrag=null,npQueueHold=0;
  const npQueueDrop=el('div','am-np-queue-drop');
  function npQueueMovable(row,t) {
    if(!S.Platform?.PlayerAPI?.reorderQueue||!t.uid)return;
    const grip=el('span','am-np-queue-grip');grip.innerHTML=svg('grip');
    row.draggable=true;row.dataset.uid=t.uid;row.dataset.uri=t.uri;row.append(grip);
    row.addEventListener('dragstart',event=>{npQueueDrag=row;setDrag(event,[t.uri],row.querySelector('img'));event.dataTransfer.setData('text/x-am-queue',t.uid);requestAnimationFrame(()=>row.classList.add('am-dragging'));});
    row.addEventListener('dragend',()=>{row.classList.remove('am-dragging');npQueueDrop.remove();npQueueDrag=null;});
  }
  // Where a drop lands: before or after the row under the pointer, by its half.
  const npQueueTarget=event=>{const row=event.target.closest?.('.am-np-queue-row[data-uid]');if(!row||row.parentElement!==npNextBox)return null;const r=row.getBoundingClientRect();return {row,after:event.clientY>r.top+r.height/2};};
  npNextBox.addEventListener('dragover',event=>{
    if(!npQueueDrag)return;const at=npQueueTarget(event);if(!at)return;event.preventDefault();event.dataTransfer.dropEffect='move';
    const ref=at.after?at.row.nextSibling:at.row;if(npQueueDrop.parentElement!==npNextBox||npQueueDrop.nextSibling!==ref&&npQueueDrop!==ref)npNextBox.insertBefore(npQueueDrop,ref);
  });
  npNextBox.addEventListener('dragleave',event=>{if(!npNextBox.contains(event.relatedTarget))npQueueDrop.remove();});
  npNextBox.addEventListener('drop',async event=>{
    const row=npQueueDrag,at=npQueueTarget(event);npQueueDrop.remove();if(!row||!at)return;event.preventDefault();
    const ref=at.after?at.row.nextElementSibling:at.row;if(at.row===row||ref===row)return;
    const place={[at.after?'after':'before']:{uri:at.row.dataset.uri,uid:at.row.dataset.uid}};
    npNextBox.insertBefore(row,ref);npQueueHold=performance.now()+600;
    try{await S.Platform.PlayerAPI.reorderQueue([{uri:row.dataset.uri,uid:row.dataset.uid}],place);}catch{notify(T('Sıra değiştirilemedi.','Couldn\'t move the song.'));}
    // Spicetify.Queue follows a moment later; the next read draws Spotify's order (and the song's new place in the queue).
    setTimeout(()=>{npQueueKey=null;if(npQueueOn)npQueueRender();},620);
  });
  function npQueueRender() {
    if(npQueueDrag||performance.now()<npQueueHold)return;
    const items=npQueueItems(),key=items.map(t=>t.uid||t.uri).join();if(key===npQueueKey)return;npQueueKey=key;
    releaseLazy(npQueueArt,npNextBox);
    const removeFromQueue=S.Platform?.PlayerAPI?.removeFromQueue;
    npNextBox.replaceChildren(...items.map(t=>{const m=t.metadata||{};
      const row=npQueueRow({uri:t.uri,title:m.title,artist:m.artist_name,image:m.image_url||m.image_small_url,artistUri:m.artist_uri,albumUri:m.album_uri},
        ()=>S.Platform?.PlayerAPI?.skipTo?.({uri:t.uri,uid:t.uid}),
        t.queued&&removeFromQueue?async()=>{try{await removeFromQueue.call(S.Platform.PlayerAPI,[{uri:t.uri,uid:t.uid}]);}catch{notify(T('Sıradan çıkarılamadı.','Couldn\'t remove it from the queue.'));}npQueueKey=null;npQueueRender();}:null);
      npQueueMovable(row,t);return row;
    }));
    if(!items.length)npNextBox.append(el('div','am-np-queue-empty',T('Sırada şarkı yok','Nothing playing next')));
    npQueueObserve();npHistPin();
  }
  // History comes from Spotify's play history (PlayHistoryAPI, newest first, as its queue panel's Recently played). It is
  // read when the list opens and again a moment after the song changes, once Spotify has logged the play.
  async function npHistoryLoad() {
    const api=S.Platform?.PlayHistoryAPI;if(!api?.getContents||!npQueueOn)return;
    let items=[];try{items=(await api.getContents())?.items||[];}catch{return;}
    if(!npQueueOn)return;
    items=items.filter(t=>/^spotify:(track|episode):/.test(t?.uri||''));
    if(items[0]?.uri===S.Player.data?.item?.uri)items=items.slice(1);
    items=items.slice(0,30).reverse();
    const key=items.map(t=>t.uri).join();if(key===npHistShown)return;npHistShown=key;
    const fromEnd=npQueueList.scrollHeight-npQueueList.scrollTop;
    npHistBox.replaceChildren(...items.map(t=>{const art=t.album?.images||t.images||[];
      return npQueueRow({uri:t.uri,title:t.name,artist:(t.artists||[]).map(a=>a.name).join(', '),image:(art.find(i=>i.width<=300)||art[0])?.url,artistUri:t.artists?.[0]?.uri,albumUri:t.album?.uri},()=>S.Player.playUri?.(t.uri));
    }));
    npHistHead.hidden=npHistBox.hidden=!items.length;
    npQueueObserve();
    // Pinned, Playing Next stays at the top; scrolled, what the user is looking at stays put.
    if(npHistPinned)npHistPin();else npQueueList.scrollTop=npQueueList.scrollHeight-fromEnd;
  }
  const npHistoryWatch=()=>{const uri=S.Player.data?.item?.uri;if(uri===npHistKey)return;npHistKey=uri;clearTimeout(npHistTimer);npHistTimer=setTimeout(npHistoryLoad,1500);};
  function npQueueShow(on,inApply) {
    npQueueOn=on;document.body.classList.toggle('am-np-queue-open',on);
    queueButton.classList.toggle('am-active',on);setAttributeIfChanged(queueButton,'aria-pressed',String(on));
    clearInterval(npQueueTimer);
    // While it shows, the list is read again each second (Spicetify fires nothing when the queue changes); unchanged, it is left alone.
    if(on){npQueueKey=null;npQueueHold=0;npHistPinned=true;npQueueRender();npHistKey=S.Player.data?.item?.uri;npHistoryLoad();
      npQueueTimer=setInterval(()=>{if(!document.hidden){npQueueRender();npHistoryWatch();}},1000);}
    else{releaseLazy(npQueueArt,npQueueList);clearTimeout(npHistTimer);}
    // Spicy Lyrics' card steps aside while the list shows (it stays mounted in Spotify's view) and comes back after.
    if(!inApply)npApply();
  }

  // The player's optional buttons, named for the settings window's button picker (kept if it named them first).
  for(const [b,id] of [[shuffle,'shuffle'],[back,'previous'],[next,'next'],[repeat,'repeat'],[star,'love'],[more,'more'],[popupLyricsButton,'popup-lyrics'],[lyricsButton,'lyrics'],[connectButton,'connect'],[queueButton,'queue'],[volumeWrap,'volume']])b.dataset.amButton??=id;
  // 'only' mode moves the player's own controls in, and back out of it.
  function npMove(only) {
    if(only&&scrub.parentElement!==npControls){npControls.append(scrub,controls,volumeWrap);npActions.append(speedButton,connectButton,queueButton);}
    else if(!only&&scrub.parentElement===npControls){track.append(scrub);player.insertBefore(controls,track);extras.prepend(speedButton);extras.append(connectButton,queueButton,volumeWrap);}
  }
  // A pane sliding out counts as hidden: nothing new is loaded while it goes.
  const npVisible=()=>!np.hidden&&!document.hidden&&!npLeaveTimer;
  let npReady=false,npTrackKey='',npContent='';
  // Compact (#153): the small cover beside the title, the lyrics take the rest. Only where the pane shows lyrics; on Spicy
  // Lyrics' page, with lyrics only in full screen or with Plain's no artwork at all, the setting has nothing to give room to.
  const npCompact=()=>settings.npArtSize==='compact'&&settings.npLyricsPlace==='below'&&settings.npBg!=='plain'&&!npOnSpicyPage();
  // Blended (#153, as on iOS 27): the cover runs to the pane's edges and fades into the background. Only over the cover's
  // own colours: fading into glass or a flat colour would look like a bad cut.
  const npBlend=()=>settings.npArtSize==='blend'&&(settings.npBg==='artwork'||settings.npBg==='spicy');
  function npApply() {
    if(!npReady)return;
    const mode=npWant??settings.nowPlaying,b=document.body.classList,open=npOpenFor(mode),spicy=npSpicyWanted(mode),fromSpicy=npSpicyOn&&!spicy;
    // The pane's own content is rebuilt when it comes back from Spicy's (its lyrics were not loaded meanwhile).
    if(spicy!==npSpicyOn){npSpicyOn=spicy;b.toggle('am-np-spicy',spicy);npTrackKey='';npLyricUri=null;}
    // Plain has no artwork to keep above Spicy's view, but instead of the player its controls stay below it.
    const split=spicy&&(settings.npBg!=='plain'||mode==='only');
    if(split!==npSpicySplit){npSpicySplit=split;npCanvasFrom=null;npCanvasSrc='';b.toggle('am-np-spicy-split',split);npSplitObserver.disconnect();if(split){npSplitObserver.observe(np);npSplitObserver.observe(npLyricsBox);}}
    if(spicy)npSpicyFill();
    if(mode==='off'&&npFullOn){npFullOn=false;b.remove('am-np-full');npSyncFull();}
    b.toggle('am-np-open',open);b.toggle('am-np-only',mode==='only');b.toggle('am-np-beside',mode==='beside');b.toggle('am-np-docked',settings.npLayout==='docked');
    // Spicy Lyrics' colours are Spicy's own moving background, drawn in its view; the cover's colours stand in for them
    // (with Spotify's lyrics, or when Spicy's "Animated Background" is off).
    const artbg=settings.npBg==='artwork'||settings.npBg==='spicy';b.toggle('am-np-spicybg',settings.npBg==='spicy');
    b.toggle('am-np-artbg',artbg);np.classList.toggle('am-scheme-dark',artbg||split);b.toggle('am-np-plain',settings.npBg==='plain');b.toggle('am-np-lyrics-below',settings.npLyricsPlace==='below');b.toggle('am-np-compact',npCompact());b.toggle('am-np-blend',npBlend());
    npMeasureSplit();
    const on=mode!=='off',shown=open&&(!spicy||split),leaving=!!npLeaveTimer;
    const opening=shown&&(np.hidden||leaving),closing=!shown&&!np.hidden&&!leaving;
    if(shown){
      np.hidden=false;
      if(npLeaveTimer){clearTimeout(npLeaveTimer);npLeaveTimer=0;npAnim?.cancel();npAnim=null;}
      // Back in the place of Spicy's column (Playing Next, #182, or the card gone), which leaves at the same moment: no slide,
      // which faded the pane in over the bare page.
      if(opening&&!fromSpicy)npAnimate(true);
    }
    npToggle.classList.toggle('am-active',on);setAttributeIfChanged(npToggle,'aria-pressed',String(on));
    setAttributeIfChanged(npToggle,'title',on?T('Şimdi Çalan\'ı gizle','Hide Now Playing'):T('Şimdi Çalan\'ı göster','Show Now Playing'));
    npMove(mode==='only');
    // What the pane holds is kept while it is closed (and readied by npPrepare); only a change of look rebuilds it.
    const content=[settings.npBg,settings.npLyricsPlace,settings.npArt,npOnSpicyPage(),npCompact()].join();if(content!==npContent){npContent=content;npTrackKey='';npLyricUri=null;}
    if(!npLyricsShown()){npLyricsBox.replaceChildren();npLyrics=null;npLyricUri=null;}
    if(!shown){
      npStopVideo();clearTimeout(npLyricTimer);if(npQueueOn)npQueueShow(false,true);
      if(closing){
        // Spicy's own column takes the pane's place at the same moment: no slide there.
        if(spicy||reducedMotion.matches||typeof np.animate!=='function')np.hidden=true;
        else{npAnimate(false);npLeaveTimer=setTimeout(()=>{npLeaveTimer=0;npAnim?.cancel();npAnim=null;np.hidden=true;},240);}
      }
      if(spicy)npTick();return;
    }
    if(opening){npUserScroll=-Infinity;npLyricJump=true;npLyricIndex=-2;if(npTrackKey===(S.Player.data?.item?.uri||''))npLoadMotion(S.Player.data?.item);}
    npTick();
  }
  // Called from syncPlayer (every second while the window shows, and on track and play/pause changes).
  function npTick() {
    if(!npReady)return;
    videoSync();
    if(npSpicyOn&&!npSpicySplit){if(!document.hidden&&(S.Player.data?.item?.uri||'')!==npTrackKey)npTrack(S.Player.data?.item);return;}
    if(!npVisible())return;
    const item=S.Player.data?.item;
    if((item?.uri||'')!==npTrackKey)npTrack(item);
    // Plain lyrics light the line being sung only while playing (paused, every line is grey, as in Music).
    const playing=!!isPlaying();if(np.classList.contains('am-np-playing')!==playing)np.classList.toggle('am-np-playing',playing);
    const liked=star.classList.contains('am-active');npStar.classList.toggle('am-active',liked);setAttributeIfChanged(npStar,'aria-pressed',String(liked));setAttributeIfChanged(npStar,'title',star.title);
    npSyncCanvas();npPlayVideo();npSyncLyric();npSyncFull();
  }
  function npTrack(item) {
    npTrackKey=item?.uri||'';const meta=item?.metadata||{};
    // A video podcast starting or ending hands the lyrics to Spicy's card or takes them back (npSpicyWanted).
    if(npSpicyWanted(npWant??settings.nowPlaying)!==npSpicyOn)queueMicrotask(npApply);
    const images=item?.images?.length?item.images:item?.album?.images||[],pick=(...labels)=>spotifyImage((labels.map(l=>images.find(i=>i.label===l)).find(Boolean)||images[0])?.url||meta.image_large_url||meta.image_url||'');
    const big=pick('xlarge','large','standard'),small=pick('small','standard');
    for(const [img,src] of [[npImg,big],[npBg,pick('standard','small')],[npThumb,small]]){if(!src)img.removeAttribute('src');else if(img.getAttribute('src')!==src)img.src=src;}
    // Spotify's view, standing in for the pane (npSpicy), takes the pane's artwork colours from this.
    const cover=npBg.getAttribute('src');document.body.style.setProperty('--am-np-cover',cover?`url("${cover}")`:'none');
    npTitle.set(item?.name||meta.title||'');npArtist.set(meta.artist_name||item?.artists?.map(a=>a.name).join(', ')||'');
    npExplicit.hidden=!(item?.isExplicit||meta.is_explicit==='true');
    np.classList.toggle('am-np-empty',!item?.uri);
    if(npVisible())npLoadMotion(item);
    if(npLyricsShown())npLoadLyrics(item);
  }
  // Moving artwork. A clip is shown once it plays (no black frame first); one that fails leaves the still cover.
  // Spotify's Chromium has no H.264 decoder (macOS 1.3.6: canPlayType and WebCodecs both say no, FFmpeg finds "no
  // supported streams"), and Apple's motion artwork is H.264 or HEVC only, so its options are offered only where it plays.
  const h264=!!document.createElement('video').canPlayType('video/mp4; codecs="avc1.64001f"');
  const hasMedia=v=>!!(v.srcObject||v.getAttribute('src'));
  const motionTag='mcloud-spicetify/2.12'; // keep in step with the version comment at the top
  let npMotionToken=0,npMotionStore={};
  try{npMotionStore=JSON.parse(localStorage.getItem('mcloud:motion')||'{}')||{};}catch{}
  const npMotionLookups=new Map();
  for(const v of [npMotion,npBleed]){
    v.muted=true;v.loop=true;v.playsInline=true;v.disablePictureInPicture=true;v.preload='auto';v.setAttribute('aria-hidden','true');
    v.addEventListener('playing',()=>np.classList.toggle(v===npBleed?'am-np-bleeding':'am-np-moving',true));
    v.addEventListener('error',()=>{if(hasMedia(v))npStopVideo();});
  }
  function npStopVideo() {
    npCanvasFrom=null;npCanvasSrc='';
    np.classList.remove('am-np-moving','am-np-bleeding','am-np-bleed-tall','am-np-bleed-canvas','am-np-video');
    for(const v of [npMotion,npBleed])if(hasMedia(v)){v.pause();v.srcObject=null;v.removeAttribute('src');v.load();}
  }
  function npPlayVideo() {
    const v=hasMedia(npBleed)?npBleed:hasMedia(npMotion)?npMotion:null;if(!v)return;
    // Paused with the music, and while the window or pane is hidden.
    if(npVisible()&&isPlaying()){if(v.paused)v.play().catch(()=>{});}else if(!v.paused)v.pause();
  }
  async function npLoadMotion(item) {
    const token=++npMotionToken,kind=settings.npArt;npStopVideo();
    if(!item?.uri||isVideoEpisode(item)||kind==='cover'||settings.npBg==='plain'||npCompact())return;
    if(kind==='canvas'){npCanvasFrom=null;npCanvasSrc='';npSyncCanvas();return;}
    if(!h264)return;
    const source=await appleMotion(item,kind==='appleTall');
    if(token!==npMotionToken||!source?.url||!npVisible())return;
    const v=source.bleed?npBleed:npMotion;if(source.bleed)np.classList.add('am-np-bleed-'+source.bleed);
    v.src=source.url;npPlayVideo();
  }
  // Spotify Canvas: the clip is H.264 too, but Spotify's own Now Playing view (mounted, hidden by user.css) plays it
  // through Spotify's video player; its frames are shared through captureStream(), with no second download or decode.
  // Checked every player tick, since that view swaps its clip (or its element) a moment after the track changes.
  // Full height behind the pane's top; with Spicy Lyrics' card under the artwork (npSpicySplit) the pane is cut where the
  // lyrics start, so the clip plays inside the cover instead, as Music plays square motion artwork (#182).
  // A video podcast's video plays there too, in whatever the artwork option: it takes the cover's place, at 16:9.
  let npCanvasFrom=null,npCanvasSrc='';
  function npSyncCanvas() {
    if(!npVisible()||npCompact())return;
    const episode=nativeVideo();if(!episode&&settings.npArt!=='canvas'&&!npCanvasFrom)return;
    const meta=S.Player.data?.item?.metadata||{},has=settings.npArt==='canvas'&&!!meta['canvas.url']&&!/IMAGE/.test(meta['canvas.type']||'');
    const native=episode||(has?[...document.querySelectorAll('.am-native-right video')].find(v=>v.currentSrc||v.srcObject)||null:null),src=native?.currentSrc||(native?.srcObject?'stream':'');
    if(native===npCanvasFrom&&src===npCanvasSrc)return;
    npStopVideo();npCanvasFrom=native;npCanvasSrc=src;if(!native)return;
    try{
      const v=episode||npSpicySplit?npMotion:npBleed;if(v===npBleed)np.classList.add('am-np-bleed-canvas');if(episode)np.classList.add('am-np-video');
      v.srcObject=episode?videoStream(episode):native.captureStream();npPlayVideo();
    }catch{npStopVideo();}
  }
  // Video podcasts: Spotify plays an episode's video in its own Now Playing view, hidden with the rest of its right
  // column, so the theme showed only the cover. Its frames are shared as Canvas's are (captureStream(), shown muted: the
  // sound stays Spotify's), in the pane's artwork and, from a click on the artwork, over the window (#am-video).
  // Both share one stream; it follows the element Spotify plays in, which it may swap.
  function isVideoEpisode(item){return /^spotify:episode:/.test(item?.uri||'')&&/^(mixed|video)$/.test(item?.mediaType||item?.metadata?.['media.type']||'');}
  const nativeVideo=()=>isVideoEpisode(S.Player.data?.item)?[...document.querySelectorAll('.am-native-right video')].find(v=>v.currentSrc||v.srcObject)||null:null;
  let videoFrom=null,videoFromSrc='',videoOut=null;
  function videoStream(native) {
    const src=native.currentSrc||(native.srcObject?'stream':'');
    if(native!==videoFrom||src!==videoFromSrc){videoFrom=native;videoFromSrc=src;videoOut=native.captureStream();}
    return videoOut;
  }
  // The view, as Apple Podcasts plays a video: the title at the top, close, picture in picture and full screen in glass,
  // all of which (and the pointer, and the floating player) fade once the pointer rests (am-video-idle). A click plays or
  // pauses, a double click goes full screen; paused, a play button rests in the middle.
  const videoView=el('div','');videoView.id='am-video';videoView.hidden=true;videoView.setAttribute('role','dialog');videoView.setAttribute('aria-label',T('Video','Video'));
  const videoPoster=el('img',''),videoPlayer=el('video','');videoPoster.alt='';videoPoster.decoding='async';videoPoster.addEventListener('error',()=>videoPoster.removeAttribute('src'));
  videoPlayer.muted=true;videoPlayer.playsInline=true;videoPlayer.setAttribute('aria-hidden','true');
  videoPlayer.addEventListener('playing',()=>videoView.classList.add('am-video-playing'));
  const videoClose=button(T('Kapat','Close'),'close',()=>videoOpen(false),'am-video-close');
  const videoMeta=el('div','am-video-meta'),videoTitle=el('div','am-video-title'),videoShow=el('div','am-video-show');videoMeta.append(videoTitle,videoShow);
  // The window's own full screen, so the floating player stays over the video.
  const videoFull=button(T('Tam ekran','Full Screen'),'expand',()=>{if(document.fullscreenElement)document.exitFullscreen().catch(()=>{});else document.documentElement.requestFullscreen?.().catch(()=>{});},'am-video-full');
  icons.pip='<rect x="3" y="5" width="18" height="14" rx="2.5"/><rect x="12" y="11.5" width="6.5" height="5" rx="1.2" fill="currentColor" stroke="none"/>';
  const videoPip=button(T('Resim içinde resim','Picture in Picture'),'pip',()=>{if(document.pictureInPictureElement)document.exitPictureInPicture().catch(()=>{});else videoPlayer.requestPictureInPicture?.().catch(()=>{});},'am-video-pip');
  videoPip.hidden=!document.pictureInPictureEnabled;
  const videoBig=button(T('Çal','Play'),'play',()=>{S.Player.play?.();videoView.classList.remove('am-video-paused');},'am-video-big');
  const videoTools=el('div','am-video-tools');videoTools.append(videoPip,videoFull);
  videoView.append(videoPoster,videoPlayer,videoBig,videoClose,videoMeta,videoTools);document.body.append(videoView);
  let videoClickTimer=0,videoIdleTimer=0;
  videoView.addEventListener('click',event=>{
    if(event.target!==videoPlayer&&event.target!==videoPoster)return;
    clearTimeout(videoClickTimer);videoClickTimer=setTimeout(()=>{const was=isPlaying();try{S.Player.togglePlay();}catch{}videoView.classList.toggle('am-video-paused',was);},220);
  });
  videoView.addEventListener('dblclick',event=>{if(event.target===videoPlayer||event.target===videoPoster){clearTimeout(videoClickTimer);videoFull.click();}});
  function videoWake() {
    clearTimeout(videoIdleTimer);document.body.classList.remove('am-video-idle');
    if(!videoView.hidden)videoIdleTimer=setTimeout(()=>{if(!videoView.hidden&&!document.getElementById('am-player')?.matches(':hover'))document.body.classList.add('am-video-idle');},2600);
  }
  for(const type of ['pointermove','pointerdown','keydown'])document.addEventListener(type,()=>{if(!videoView.hidden)videoWake();},{passive:true});
  // Picture in picture outlives the view: the stream stays while the window floats, and its play/pause button drives
  // Spotify's playback (the element itself only shows frames).
  let videoSelf=false;
  const videoInPip=()=>document.pictureInPictureElement===videoPlayer;
  for(const type of ['play','pause'])videoPlayer.addEventListener(type,()=>{if(videoSelf||!videoInPip())return;if(type==='pause'&&isPlaying())S.Player.pause?.();else if(type==='play'&&!isPlaying())S.Player.play?.();});
  videoPlayer.addEventListener('leavepictureinpicture',()=>{if(videoView.hidden)videoRelease();});
  const videoMedia=(play)=>{videoSelf=true;try{if(play){if(videoPlayer.paused)videoPlayer.play().catch(()=>{});}else if(!videoPlayer.paused)videoPlayer.pause();}finally{queueMicrotask(()=>videoSelf=false);}};
  let videoShown=null;
  function videoRelease(){videoMedia(false);videoPlayer.srcObject=null;videoShown=null;videoView.classList.remove('am-video-playing');}
  function videoOpen(on) {
    if(on===!videoView.hidden)return;
    videoView.hidden=!on;document.body.classList.toggle('am-video-open',on);
    if(on){if(!videoInPip())videoShown=null;videoGlass();videoSync();videoWake();videoClose.focus({preventScroll:true});return;}
    clearTimeout(videoIdleTimer);document.body.classList.remove('am-video-idle');
    if(!videoInPip())videoRelease();
    if(document.fullscreenElement)document.exitFullscreen().catch(()=>{});
  }
  // Its buttons are the player's and the toolbar's Liquid Glass (toolbarLens, the round toolbar buttons' state and
  // hairline), drawn when the view first opens with the glass on; Eco or the glass off keeps user.css's frosted circles.
  let videoGlassOn=false;
  function videoGlass() {
    const live=glassLive();videoView.classList.toggle('am-video-glass',live);
    if(!live||videoGlassOn)return;videoGlassOn=true;
    for(const b of [videoClose,videoPip,videoFull,videoBig]){const face=el('div','am-tglass-face am-video-face');b.prepend(face);toolbarLens.lens(face,{state:'button'});toolbarLens.rimF(b,TG.rim);}
  }
  document.addEventListener('am-settings',()=>{if(!videoView.hidden)videoGlass();});
  // The artwork's click: true when it opened or closed the video (a video podcast whose video Spotify is playing).
  function videoToggle() {
    if(!videoView.hidden){videoOpen(false);return true;}
    if(!nativeVideo())return false;
    videoOpen(true);return true;
  }
  // Every player tick (and on Spotify's own song and play/pause events, which still come while the window is hidden
  // with a picture in picture): a song or an audio-only episode closes it; a new element of Spotify's is followed.
  function videoSync() {
    const pip=videoInPip();if(videoView.hidden&&!pip)return;
    const item=S.Player.data?.item;if(!isVideoEpisode(item)){if(pip)document.exitPictureInPicture().catch(()=>{});videoOpen(false);videoRelease();return;}
    const meta=item?.metadata||{},show=meta.artist_name||item?.show?.name||item?.artists?.map(a=>a.name).join(', ')||'';
    if(videoTitle.textContent!==(item?.name||meta.title||''))videoTitle.textContent=item?.name||meta.title||'';if(videoShow.textContent!==show)videoShow.textContent=show;
    const images=item?.images?.length?item.images:item?.album?.images||[],poster=spotifyImage((images.find(i=>i.label==='xlarge')||images.find(i=>i.label==='large')||images[0])?.url||meta.image_xlarge_url||meta.image_url||'');
    if(!poster)videoPoster.removeAttribute('src');else if(videoPoster.getAttribute('src')!==poster)videoPoster.src=poster;
    const native=nativeVideo();let stream=null;try{stream=native?videoStream(native):null;}catch{}
    if(stream!==videoShown&&(stream||!pip)){videoShown=stream;videoView.classList.remove('am-video-playing');videoPlayer.srcObject=stream;}
    const playing=isPlaying();if(videoView.classList.contains('am-video-paused')===playing)videoView.classList.toggle('am-video-paused',!playing);
    // In a picture in picture the element follows Spotify (its button then shows the right state); in the view it keeps
    // the last frame up while paused, as the stream just stops.
    videoMedia(!!videoShown&&(pip?playing:!document.hidden));
  }
  document.addEventListener('keydown',event=>{if(!videoView.hidden&&event.key==='Escape'&&!document.fullscreenElement&&!popover.contains(event.target)){event.preventDefault();videoOpen(false);}});
  document.addEventListener('visibilitychange',videoSync);
  for(const type of ['songchange','onplaypause'])S.Player.addEventListener?.(type,()=>setTimeout(videoSync,type==='songchange'?1200:0));
  // Apple's motion artwork: m8tec's index names the album's HLS master; its H.264 variant nearest the pane's size points
  // (EXT-X-MAP) at one fragmented MP4 that a plain <video> plays. Results, misses included (for a day), are kept.
  async function hlsVideo(master,size) {
    const lines=(await (await fetch(master)).text()).split('\n');let best=null;
    for(let i=0;i<lines.length;i++){
      const info=/^#EXT-X-STREAM-INF:(.*)/.exec(lines[i])?.[1],url=lines[i+1]?.trim();if(!info||!url||!/avc1/.test(info))continue;
      const w=Number(/RESOLUTION=(\d+)x/.exec(info)?.[1])||0,bw=Number(/(?:^|,)BANDWIDTH=(\d+)/.exec(info)?.[1])||0,c={w,bw,url};
      if(!best||(best.w<size?w>best.w||(w===best.w&&bw>best.bw):w>=size&&(w<best.w||(w===best.w&&bw>best.bw))))best=c;
    }
    if(!best)return null;
    const variant=new URL(best.url,master).href,map=/#EXT-X-MAP:URI="([^"]+)"/.exec(await (await fetch(variant)).text())?.[1];
    return map?new URL(map,variant).href:null;
  }
  function appleMotion(item,tall) {
    const meta=item.metadata||{},artist=item.artists?.[0]?.name||meta.artist_name||'',album=item.album?.name||meta.album_title||'';
    if(!artist||!album||!item.uri.startsWith('spotify:track:'))return null;
    const key=(item.album?.uri||meta.album_uri||artist+'|'+album)+(tall?'|tall':''),kept=npMotionStore[key];
    if(kept&&(kept.url||Date.now()-kept.at<864e5))return kept.url?kept:null;
    if(!npMotionLookups.has(key))npMotionLookups.set(key,(async()=>{
      const response=await fetch('https://artwork.m8tec.top/api/v1/artwork/search?'+new URLSearchParams({artist,album,client:motionTag}));
      const found=response.ok?await response.json():null,master=tall&&found?.url_tall||found?.url;
      if(!response.ok&&response.status!==404)throw new Error('m8tec '+response.status);
      const size=Math.min(1100,Math.round((npArt.clientWidth||340)*(devicePixelRatio||1)));
      const url=master?await hlsVideo(master,size):null,result={url,bleed:url&&tall&&found.url_tall?'tall':'',at:Date.now()};
      npMotionStore[key]=result;const keys=Object.keys(npMotionStore);for(const k of keys.slice(0,Math.max(0,keys.length-300)))delete npMotionStore[k];
      try{localStorage.setItem('mcloud:motion',JSON.stringify(npMotionStore));}catch{}
      return url?result:null;
    })().catch(()=>null).finally(()=>npMotionLookups.delete(key)));
    return npMotionLookups.get(key);
  }
  // Lyrics, as in Apple Music: the line being sung is bright, the rest dim; a line plays from where it is clicked. The
  // highlight moves on a timer set to the next line's start (re-aimed every player tick), never per frame.
  let npLyrics=null,npLyricUri=null,npLyricIndex=-2,npLyricTimer=0,npScrollFrame=0,npUserScroll=-Infinity,npLyricJump=true;const npLyricCache=new Map();
  // Lyrics show in their own view (the lyrics button, as on iOS) or, as a variant, always under the artwork.
  const npLyricsShown=()=>!npSpicyOn&&(npFullOn||!npOnSpicyPage()&&(settings.npLyricsPlace==='below'||settings.npBg==='plain'));
  for(const type of ['wheel','pointerdown','keydown'])npLyricsBox.addEventListener(type,()=>{npUserScroll=performance.now();},{passive:true});
  // Back to the line being sung, at once; flash marks where the lyrics are.
  function npJumpLyrics() { npUserScroll=-Infinity;npLyricJump=true;npLyricIndex=-2;npSyncLyric(); }
  // An episode's are its transcript, synced to the sentence (Spotify's read-along, with the speakers' names), else its
  // description as plain text; Spicy Lyrics has neither.
  async function fetchTranscript(uri,id) {
    try{
      const lines=[];let speaker='';
      for(const part of (await S.CosmosAsync.get(`https://spclient.wg.spotify.com/transcript-read-along/v2/episode/${id}?format=json`))?.section||[]){
        if(part.title?.title){speaker=part.title.title;continue;}
        const sentence=part.text?.sentence||part.fallback?.sentence;if(!sentence?.text)continue;
        lines.push({t:Number(sentence.startMs??part.startMs)||0,text:sentence.text.trim(),speaker});speaker='';
      }
      if(lines.length)return {synced:true,transcript:true,lines};
    }catch{}
    try{
      const meta=await S.Platform?.ShowAPI?.getEpisodeOrChapter?.(uri),text=(meta?.description||'').trim();
      if(text)return {synced:false,transcript:true,lines:text.split(/\n+/).map(line=>({t:0,text:line.trim()})).filter(line=>line.text)};
    }catch{}
    return null;
  }
  async function fetchLyrics(uri) {
    const [,type,id]=uri.split(':');if(type==='episode'&&S.CosmosAsync?.get)return fetchTranscript(uri,id);
    if(type!=='track'||!S.CosmosAsync?.get)return null;
    try{
      const lyrics=(await S.CosmosAsync.get(`https://spclient.wg.spotify.com/color-lyrics/v2/track/${id}?format=json&vocalRemoval=false&market=from_token`))?.lyrics;
      if(!lyrics?.lines?.length)return null;
      return {synced:lyrics.syncType!=='UNSYNCED',provider:lyrics.providerDisplayName||lyrics.provider||'',lines:lyrics.lines.map(l=>({t:Number(l.startTimeMs)||0,text:(l.words||'').trim()}))};
    }catch{return null;}
  }
  async function npLoadLyrics(item) {
    const uri=item?.uri||'';if(uri===npLyricUri)return;
    npLyricUri=uri;npLyrics=null;npLyricIndex=-2;npLyricJump=true;clearTimeout(npLyricTimer);np.classList.remove('am-np-nolyrics');
    npLyricsBox.replaceChildren(el('div','am-np-lyrics-note',T('Sözler yükleniyor…','Loading lyrics…')));
    if(!npLyricCache.has(uri)){npLyricCache.set(uri,uri?await fetchLyrics(uri):null);if(npLyricCache.size>30)npLyricCache.delete(npLyricCache.keys().next().value);}
    if(uri!==npLyricUri)return;
    npLyrics=npLyricCache.get(uri);if(!npLyrics?.synced)requestAnimationFrame(()=>{npLyricsBox.scrollTop=0;});
    np.classList.toggle('am-np-nolyrics',!npLyrics);
    const episode=/^spotify:(episode|chapter):/.test(uri);np.classList.toggle('am-np-transcript',!!npLyrics?.transcript);
    if(!npLyrics){npLyricsBox.replaceChildren(el('div','am-np-lyrics-note',episode?T('Bu bölümün transkripti yok.','No transcript for this episode.'):T('Bu şarkının sözleri yok.','Lyrics aren\'t available for this song.')));return;}
    npLyricsBox.classList.toggle('am-np-unsynced',!npLyrics.synced);
    const nodes=npLyrics.lines.flatMap(line=>{
      const node=el(npLyrics.synced?'button':'div','am-np-line',line.text||'♪');line.node=node;
      if(npLyrics.synced){node.type='button';node.addEventListener('click',()=>{try{S.Player.seek(line.t);npUserScroll=-Infinity;npLyricJump=true;setTimeout(npSyncLyric,250);}catch{}});}
      return line.speaker?[el('div','am-np-speaker',line.speaker),node]:[node];
    });
    const credit=npLyrics.transcript&&npLyrics.synced?[el('div','am-np-lyrics-credit',T('Otomatik oluşturulmuş transkript','Auto-generated transcript'))]:npLyrics.provider?[el('div','am-np-lyrics-credit',T('Sözler: ','Lyrics provided by ')+npLyrics.provider)]:[];
    npLyricsBox.replaceChildren(...nodes,...credit);npSyncLyric();
  }
  function npSyncLyric() {
    clearTimeout(npLyricTimer);
    if(!npLyrics?.synced||!npVisible()||!npLyricsShown())return;
    const at=S.Player.getProgress?.()||0,lines=npLyrics.lines;let index=-1;
    while(index+1<lines.length&&lines[index+1].t<=at+120)index++;
    if(index!==npLyricIndex){
      npLyricsBox.querySelector('.am-current')?.classList.remove('am-current');npLyricIndex=index;
      const node=lines[index]?.node;node?.classList.add('am-current');
      // Follows the song unless the reader scrolled in the last few seconds; the first line shown after loading (or a
      // seek's click) is jumped to, the next ones glide.
      // Placed in the next frame: its layout is due then anyway, while reading offsetTop now would force one more.
      if(node&&performance.now()-npUserScroll>4000){
        const behavior=npLyricJump||reducedMotion.matches?'auto':'smooth';npLyricJump=false;cancelAnimationFrame(npScrollFrame);
        npScrollFrame=requestAnimationFrame(()=>{if(node.isConnected)npLyricsBox.scrollTo({top:node.offsetTop-npLyricsBox.clientHeight*.3,behavior});});
      }
    }
    const next=lines[index+1];
    if(next&&isPlaying())npLyricTimer=setTimeout(npSyncLyric,Math.max(60,next.t-at-100));
  }
  // Back in view, a clip that was found while the window was hidden gets its turn.
  document.addEventListener('visibilitychange',()=>{if(document.hidden){clearTimeout(npLyricTimer);npPlayVideo();}else if(!hasMedia(npMotion)&&!hasMedia(npBleed))npTrackKey='';});
  // Settings. With the settings window (#76) they are defined there; before it, they load here and get a menu of their own.
  const npDefs=[];
  function npSetting(def) {
    if(typeof defineSetting==='function')return defineSetting(def);
    let saved;try{saved=JSON.parse(localStorage.getItem('mcloud:settings')||'{}')[def.key];}catch{}
    settings[def.key]=def.type==='toggle'?(typeof saved==='boolean'?saved:def.default):(def.options.some(([value])=>value===saved)?saved:def.default);
    npDefs.push(def);def.apply?.(settings[def.key]);
  }
  function npSet(key,value) {
    if(typeof setSetting==='function')return setSetting(key,value);
    settings[key]=value;saveSettings();npDefs.find(d=>d.key===key)?.apply?.(value);applySettings();
  }
  if(typeof settingGroup==='function'&&!settingGroups.some(g=>g.id==='nowplaying'))settingGroup('nowplaying',T('Şimdi Çalan','Now Playing'),'nowPlaying');
  const npApplyAll=()=>npApply();
  // The pane's own rows stay in the window while it is off, dimmed, as System Settings keeps a row whose switch is off.
  const npOff=()=>(npWant??settings.nowPlaying)==='off';
  npSetting({key:'nowPlaying',group:'nowplaying',rank:0,type:'choice',style:'segmented',default:'off',label:T('Şimdi Çalan paneli','Now Playing sidebar'),context:['np','player'],
    options:[['off',T('Kapalı','Off')],['beside',T('Oynatıcıyla','With the player')],['only',T('Oynatıcı yerine','Instead of the player')]],
    note:T('Oynatıcı yerine: tüm kontroller panele geçer.','Instead of the player: its controls move here.'),apply:()=>{npWant=null;npApply();}});
  npSetting({key:'npLayout',group:'nowplaying',section:T('Görünüm','Look'),rank:1,tile:mini.npLayout,type:'choice',style:'tiles',default:'card',label:T('Yerleşim','Layout'),context:['np'],
    options:[['card',T('Yüzen kart','Floating')],['docked',T('Kenarda','Docked')]],apply:npApplyAll,dim:npOff});
  // Width (#182), in place of dragging its edge: Music's own pane is ~260pt wide in a 1400pt window, Narrow comes close
  // while the controls still fit. An open pane eases to the new width as it opens (user.css registers --am-np-w).
  npSetting({key:'npWidth',group:'nowplaying',section:T('Görünüm','Look'),rank:1.5,type:'choice',style:'segmented',default:'normal',label:T('Genişlik','Width'),context:['np'],
    options:[['narrow',T('Dar','Narrow')],['normal',T('Normal','Normal')],['wide',T('Geniş','Wide')]],dim:npOff,apply:v=>{
      const b=document.body.classList;if(b.contains(`am-np-${v}`)||v==='normal'&&!b.contains('am-np-narrow')&&!b.contains('am-np-wide'))return;
      if(b.contains('am-np-open')&&!reducedMotion.matches){b.add('am-np-resize');void document.body.offsetWidth;clearTimeout(npResizeTimer);npResizeTimer=setTimeout(()=>b.remove('am-np-resize'),320);}
      b.toggle('am-np-narrow',v==='narrow');b.toggle('am-np-wide',v==='wide');
    }});
  npSetting({key:'npBg',group:'nowplaying',section:T('Görünüm','Look'),rank:2,tile:mini.npBg,type:'choice',style:'tiles',default:'spicy',label:T('Arka plan','Background'),context:['np'],
    options:[['spicy','Spicy Lyrics'],['artwork',T('Kapak renkleri','Artwork colours')],['glass',T('Cam','Glass')],['plain',T('Sade','Plain')]],
    help:T('“Spicy Lyrics”: Spicy’nin hareketli arka planı. Bunun için Spicy Lyrics ayarlarında Background → Now Playing Sidebar → “Animated Background”ı açın; kapalıyken kapak renkleri görünür. “Sade”: Apple Music’in Mac’teki söz paneli gibi; kapak ve başlık yok, yalnızca sözler.','“Spicy Lyrics”: Spicy’s moving background. Turn on “Animated Background” in Spicy Lyrics’ settings (Background → Now Playing Sidebar); while it is off, the artwork’s colours show. “Plain”: like Apple Music’s lyrics pane on the Mac: no artwork or header, only the lyrics.'),apply:npApplyAll,dim:npOff});
  npSetting({key:'npArtSize',group:'nowplaying',section:T('Görünüm','Look'),rank:3,tile:mini.npArtSize,dim:npOff,type:'choice',style:'tiles',default:'large',label:T('Kapak','Artwork'),context:['np'],
    options:[['large',T('Büyük','Large')],['blend',T('Kenara eriyen','Edge to edge')],['compact',T('Küçük','Small')]],
    apply:npApplyAll,when:()=>settings.npBg!=='plain'&&(settings.npLyricsPlace==='below'||settings.npArtSize==='blend')});
  npSetting({key:'npArt',group:'nowplaying',section:T('Görünüm','Look'),rank:4,dim:npOff,type:'choice',default:'cover',label:T('Hareketli kapak','Animated artwork'),context:['np'],
    options:[['cover',T('Kapalı (sabit kapak)','Off (still artwork)')],...(h264?[['apple',T('Apple Music (kare)','Apple Music (square)')],['appleTall',T('Apple Music (tam boy)','Apple Music (full height)')]]:[]),['canvas','Spotify Canvas']],
    note:h264?T('Apple Music hareketli kapakları m8tec’in dizininden gelir (github.com/m8tec/apple-music-animated-artworks).','Apple Music animated artwork comes from m8tec’s index (github.com/m8tec/apple-music-animated-artworks).'):undefined,
    apply:()=>{npTrackKey='';npTick();},when:()=>!npCompact()});
  npSetting({key:'npLyricsPlace',group:'nowplaying',section:T('Sözler ve sıra','Lyrics and queue'),rank:5,type:'choice',style:'segmented',default:'below',label:T('Sözler','Lyrics'),context:['np'],
    options:[['below',T('Kapağın altında','Under the artwork')],['full',T('Yalnız tam ekranda','Full screen only')]],apply:npApplyAll,dim:npOff});
  npSetting({key:'npLyricsSource',group:'nowplaying',section:T('Sözler ve sıra','Lyrics and queue'),rank:6,type:'choice',style:'segmented',default:'spicy',label:T('Söz kaynağı','Lyrics from'),context:['np'],
    options:[['spotify','Spotify'],['spicy','Spicy Lyrics']],
    note:T('Spicy Lyrics yoksa Spotify’ın sözleri gelir.','Without Spicy Lyrics, Spotify’s lyrics show.'),
    apply:npSpicySource,when:()=>npOpenFor(npWant??settings.nowPlaying)&&(settings.npLyricsPlace==='below'||settings.npBg==='plain')&&!!document.getElementById('SpicyLyrics_PageButton')});
  // Playing Next in the pane (#182) or, for those who prefer it, Spotify's own queue panel beside it; switching closes an open list.
  npSetting({key:'npQueue',group:'nowplaying',section:T('Sözler ve sıra','Lyrics and queue'),rank:7,type:'choice',style:'segmented',default:'pane',label:T('Sıra','Queue'),context:['np'],
    options:[['pane',T('Panelin içinde','In the pane')],['spotify',T('Ayrı panel (Spotify)','Separate panel (Spotify)')]],apply:v=>{if(v==='spotify'&&npQueueOn)npQueueShow(false);},dim:npOff});
  npReady=true;npApply();
  // The fallback menu is registered after the mcloud one, which the IIFE's end registers.
  if(typeof defineSetting!=='function'&&S.Menu?.SubMenu&&S.Menu?.Item)setTimeout(()=>{
    const items=[];
    for(const def of npDefs.filter(d=>d.type==='choice')){
      const own=def.options.map(([value,label])=>new S.Menu.Item(def.label+': '+label,settings[def.key]===value,()=>{npSet(def.key,value);own.forEach((item,i)=>item.setState(def.options[i][0]===value));}));
      items.push(...own);
    }
    new S.Menu.SubMenu(T('mcloud: Şimdi Çalan','mcloud: Now Playing'),items).register();
  });
  S.Player.addEventListener('songchange',syncPlayer);S.Player.addEventListener('onplaypause',syncPlayer);
  player.addEventListener('pointerenter',syncPlayer);
  player.addEventListener('focusin',syncPlayer);
  let playerTimer=null;
  function resumeUpdates(){clearInterval(playerTimer);playerTimer=null;if(!document.hidden){syncPlayer();syncSpicyControls();playerTimer=setInterval(syncPlayer,1000);}}
  document.addEventListener('visibilitychange',resumeUpdates);resumeUpdates();
  // Artist pages are redrawn after Apple Music from Spotify's own artist query.
  // Any missing API or failed request falls back to Spotify's native page.
  const artistView=el('section','');artistView.id='am-artist';artistView.tabIndex=-1;artistView.setAttribute('aria-label',T('Sanatçı','Artist'));document.body.append(artistView);
  artistView.addEventListener('dragstart',event=>{const node=event.target.closest?.('[draggable="true"][data-uri]');if(node)setDrag(event,[node.dataset.uri]);});
  artistView.addEventListener('contextmenu',event=>{
    if(event.defaultPrevented||popover.contains(event.target))return;
    event.preventDefault();
    const id=routePath().replace(/^\/artist\//,'');if(!id)return;
    const shareLink='https://open.spotify.com/artist/'+id,at={x:event.clientX,y:event.clientY},uri='spotify:artist:'+id;
    openMenu(at,ban=>{const extra=[...ban,...artistRadio(uri)];return [
      {label:T('Sanatçıyı Çal','Play Artist'),action:()=>playArtist('spotify:artist:'+id)},
      '-',
      {label:T('Sanatçı Bağlantısını Kopyala','Copy Artist Link'),action:async()=>{try{if(S.Platform.ClipboardAPI?.copy)await S.Platform.ClipboardAPI.copy(shareLink);else await navigator.clipboard.writeText(shareLink);notify(T('Bağlantı kopyalandı.','Link copied.'));}catch{notify(T('Bağlantı kopyalanamadı.','Couldn\'t copy the link.'));}}},
      ...(extra.length?['-',...extra]:[]),
    ];},menuExtras('ban:'+uri,()=>artistBan(uri)));
  });
  artistView.addEventListener('pointerover',()=>{const id=routePath().replace(/^\/artist\//,'');if(id&&!/\//.test(id))warmMenu(()=>menuExtras('ban:spotify:artist:'+id,()=>artistBan('spotify:artist:'+id)));},{passive:true});
  // Windows draws a classic scrollbar that takes a column of the page and cuts the artwork short; this thin
  // overlay thumb, as on macOS, shows while scrolling or hovered and can be dragged.
  // host: where the thumb lives; the page's thumbs are fixed to the window, the ⓘ sheet's sits inside its card.
  function overlayScrollbar(view,cls,host=document.body) {
    const thumb=el('div','am-scroll-thumb '+cls);host.append(thumb);
    let hideTimer=0,drag=null;
    function place(show) {
      const range=view.scrollHeight-view.clientHeight,box=view.getBoundingClientRect();
      if(range<=1||!box.height){thumb.style.opacity='0';return;}
      const height=Math.max(36,box.height*view.clientHeight/view.scrollHeight);
      const top=host===document.body?box.top:box.top-host.getBoundingClientRect().top;
      thumb.style.height=height+'px';thumb.style.transform='translateY('+(top+(box.height-height)*view.scrollTop/range).toFixed(1)+'px)';
      if(!show)return;
      thumb.style.opacity='1';clearTimeout(hideTimer);
      hideTimer=setTimeout(()=>{if(!drag&&!thumb.matches(':hover'))thumb.style.opacity='0';},900);
    }
    view.addEventListener('scroll',()=>place(true),{passive:true});
    thumb.addEventListener('pointerenter',()=>place(true));
    thumb.addEventListener('pointerleave',()=>place(true));
    thumb.addEventListener('pointerdown',event=>{event.preventDefault();drag={y:event.clientY,top:view.scrollTop};thumb.setPointerCapture(event.pointerId);thumb.classList.add('am-dragging');});
    thumb.addEventListener('pointermove',event=>{
      if(!drag)return;
      const track=view.clientHeight-thumb.offsetHeight;
      view.scrollTop=drag.top+(event.clientY-drag.y)*(view.scrollHeight-view.clientHeight)/Math.max(1,track);
    });
    const stop=()=>{if(!drag)return;drag=null;thumb.classList.remove('am-dragging');place(true);};
    thumb.addEventListener('pointerup',stop);thumb.addEventListener('pointercancel',stop);
    return place;
  }
  overlayScrollbar(artistView,'am-scroll-artist');overlayScrollbar(libraryView,'am-scroll-library');
  const nativeArtists=new Set();
  let artistRequest=0,artistScroll=0;
  function hexToHsl(hex) {
    const m=/^#?([0-9a-f]{6})$/i.exec(hex||'');if(!m)return null;
    const n=parseInt(m[1],16),r=(n>>16)/255,g=(n>>8&255)/255,b=(n&255)/255,max=Math.max(r,g,b),min=Math.min(r,g,b),l=(max+min)/2;
    if(max===min)return [0,0,l];
    const d=max-min,s=l>.5?d/(2-max-min):d/(max+min);
    const h=max===r?(g-b)/d+(g<b?6:0):max===g?(b-r)/d+2:(r-g)/d+4;
    return [h*60,s,l];
  }
  function hslToRgb(h,s,l) {
    const k=n=>(n+h/30)%12,a=s*Math.min(l,1-l);
    return [0,8,4].map(n=>255*(l-a*Math.max(-1,Math.min(k(n)-3,9-k(n),1))));
  }
  // Like Apple Music, the whole window takes the artist's colour: bright at the top, deep below.
  function setTint(hex) {
    const hsl=hexToHsl(hex),style=document.documentElement.style;
    if(!hsl){document.body.classList.remove('am-tinted');return;}
    // A grey photo keeps a grey page; raising its saturation would turn hue 0 into red.
    const [h,s]=hsl,sat=Math.round((s<.1?s:Math.min(.85,Math.max(.35,s)))*100),hue=Math.round(h);
    style.setProperty('--am-tint-top',`hsl(${hue} ${sat}% 38%)`);
    style.setProperty('--am-tint-bg',`hsl(${hue} ${Math.round(sat*.8)}% 14%)`);
    style.setProperty('--am-tint-text',`hsl(${hue} ${Math.min(100,sat+10)}% 78%)`);
    document.body.classList.add('am-tinted');
  }
  // Apple Music takes the page colour from the artwork. Spotify's extracted colour is often off (grey
  // photos come back reddish), so the artwork is sampled: the most colourful hue family wins, and an
  // image with little colour gives its plain average. i.scdn.co allows CORS, so the canvas stays readable.
  // band: [top, bottom] as fractions of the image's height to sample (the artist header: the lower half of the photo,
  // the strip that fades into the page, so the page continues the photo's bottom; p6, issue #74); the whole image when unset.
  function artworkColor(url,band) {
    return new Promise(resolve=>{
      if(!url)return resolve(null);
      const img=new Image();img.crossOrigin='anonymous';img.decoding='async';
      img.onerror=()=>resolve(null);
      img.onload=()=>{try{
        const size=32,canvas=document.createElement('canvas');canvas.width=canvas.height=size;
        const context=canvas.getContext('2d',{willReadFrequently:true}),h=img.naturalHeight||img.height;
        if(band)context.drawImage(img,0,band[0]*h,img.naturalWidth||img.width,(band[1]-band[0])*h,0,0,size,size);else context.drawImage(img,0,0,size,size);
        const data=context.getImageData(0,0,size,size).data,bins=Array.from({length:12},()=>[0,0,0,0]),total=[0,0,0];
        for(let i=0;i<data.length;i+=4){
          const r=data[i],g=data[i+1],b=data[i+2],max=Math.max(r,g,b),chroma=max-Math.min(r,g,b);
          total[0]+=r;total[1]+=g;total[2]+=b;
          if(chroma<24||max<40)continue;
          const hue=max===r?((g-b)/chroma+6)%6:max===g?(b-r)/chroma+2:(r-g)/chroma+4,bin=bins[Math.floor(hue*2)%12];
          bin[0]+=r*chroma;bin[1]+=g*chroma;bin[2]+=b*chroma;bin[3]+=chroma;
        }
        const count=data.length/4,best=bins.reduce((a,b)=>b[3]>a[3]?b:a);
        const rgb=best[3]>count*12?best.slice(0,3).map(v=>v/best[3]):total.map(v=>v/count);
        resolve('#'+rgb.map(v=>Math.round(v).toString(16).padStart(2,'0')).join(''));
      }catch{resolve(null);}};
      img.src=url;
    });
  }
  // Apple Music's page colour (albumTintFill 'apple', #175) is its artwork's bgColor: the colour that covers most of the
  // cover's edge. The outer eighth of the image in 4-bit bins; the fullest bin (its neighbours count half) wins and its
  // pixels are averaged. Against music.apple.com on 15 albums it lands within ΔE(OKLab) 3 wherever Apple draws the
  // cover itself; Apple often draws its own motion or editorial art instead, whose colour Spotify cannot know.
  function edgeColor(url) {
    return new Promise(resolve=>{
      if(!url)return resolve(null);
      const img=new Image();img.crossOrigin='anonymous';img.decoding='async';
      img.onerror=()=>resolve(null);
      img.onload=()=>{try{
        const size=32,canvas=document.createElement('canvas');canvas.width=canvas.height=size;
        const context=canvas.getContext('2d',{willReadFrequently:true});context.drawImage(img,0,0,size,size);
        const data=context.getImageData(0,0,size,size).data,bins=new Map(),edge=[],at=(r,g,b)=>bins.get(r<<8|g<<4|b)||0;
        for(let y=0;y<size;y++)for(let x=0;x<size;x++){
          if(x>=4&&y>=4&&x<size-4&&y<size-4)continue;
          const i=(y*size+x)*4,bin=[data[i]>>4,data[i+1]>>4,data[i+2]>>4];edge.push([data[i],data[i+1],data[i+2],bin]);
          bins.set(bin[0]<<8|bin[1]<<4|bin[2],at(...bin)+1);
        }
        let best=null,score=-1;
        for(const key of bins.keys()){
          const bin=[key>>8,key>>4&15,key&15];let sum=0;
          for(let r=-1;r<2;r++)for(let g=-1;g<2;g++)for(let b=-1;b<2;b++){const c=[bin[0]+r,bin[1]+g,bin[2]+b];if(c.every(v=>v>=0&&v<16))sum+=at(...c)*(r||g||b?.5:1);}
          if(sum>score){score=sum;best=bin;}
        }
        const near=edge.filter(p=>p[3].every((v,j)=>Math.abs(v-best[j])<=1));
        resolve('#'+[0,1,2].map(j=>Math.round(near.reduce((sum,p)=>sum+p[j],0)/near.length).toString(16).padStart(2,'0')).join(''));
      }catch{resolve(null);}};
      img.src=url;
    });
  }
  // OKLCH from and to #rrggbb (out-of-gamut channels are clipped).
  function hexToOklch(hex) {
    const n=parseInt(hex.slice(1),16),[r,g,b]=[n>>16,n>>8&255,n&255].map(v=>(v/=255)<=.04045?v/12.92:((v+.055)/1.055)**2.4);
    const [l,m,q]=[.4122214708*r+.5363325363*g+.0514459929*b,.2119034982*r+.6806995451*g+.1073969566*b,.0883024619*r+.2817188376*g+.6299787005*b].map(Math.cbrt);
    const L=.2104542553*l+.793617785*m-.0040720468*q,A=1.9779984951*l-2.428592205*m+.4505937099*q,B=.0259040371*l+.7827717662*m-.808675766*q;
    return [L,Math.hypot(A,B),Math.atan2(B,A)];
  }
  function oklchToHex(L,C,h) {
    const A=C*Math.cos(h),B=C*Math.sin(h),[l,m,q]=[L+.3963377774*A+.2158037573*B,L-.1055613458*A-.0638541728*B,L-.0894841775*A-1.291485548*B].map(v=>v**3);
    return '#'+[4.0767416621*l-3.3077115913*m+.2309699292*q,-1.2684380046*l+2.6097574011*m-.3413193965*q,-.0041960863*l-.7034186147*m+1.707614701*q]
      .map(v=>Math.round(255*Math.min(1,Math.max(0,v<=.0031308?12.92*v:1.055*v**(1/2.4)-.055))).toString(16).padStart(2,'0')).join('');
  }
  // Photo headers (Daily Mix, genre pages): Spotify colours the page below with the photo's overall colour, which
  // often clashes with the photo's bottom edge (a dark purple edge over bright green) and leaves a hard seam. The
  // colour is taken from the bottom tenth of the visible photo instead (cover, positioned 50% 15%), kept deep so
  // white text stays readable, and user.css fades the photo into it.
  function headerEdgeColor(url,box) {
    return new Promise(resolve=>{
      const img=new Image();img.crossOrigin='anonymous';img.decoding='async';
      img.onerror=()=>resolve(null);
      img.onload=()=>{try{
        const w=box.offsetWidth||img.width,h=box.offsetHeight||img.height,scale=Math.max(w/img.width,h/img.height);
        const top=(h-img.height*scale)*.15,left=(w-img.width*scale)/2,bottom=Math.min(img.height,(h-top)/scale),strip=h*.1/scale;
        const canvas=document.createElement('canvas');canvas.width=32;canvas.height=4;
        const context=canvas.getContext('2d',{willReadFrequently:true});
        context.drawImage(img,Math.max(0,-left/scale),Math.max(0,bottom-strip),Math.min(img.width,w/scale),strip,0,0,32,4);
        const data=context.getImageData(0,0,32,4).data,sum=[0,0,0];
        for(let i=0;i<data.length;i+=4){sum[0]+=data[i];sum[1]+=data[i+1];sum[2]+=data[i+2];}
        const [hue,sat,light]=hexToHsl('#'+sum.map(v=>Math.round(v/(data.length/4)).toString(16).padStart(2,'0')).join(''));
        resolve(`hsl(${Math.round(hue)} ${Math.round(Math.min(.6,sat)*100)}% ${Math.round(Math.min(.24,Math.max(.1,light*.6))*100)}%)`);
      }catch{resolve(null);}};
      img.src=url;
    });
  }
  // Sampled colours by photo URL, so a page seen before gets its colour at once instead of after the photo loads;
  // a new photo waits on the neutral page colour, not the previous page's. The newest 100 survive restarts.
  const headerColors=new Map();
  try{for(const [url,color] of JSON.parse(localStorage.getItem('mcloud:header-colors')||'[]'))if(typeof color==='string')headerColors.set(url,color);}catch{}
  function rememberHeaderColor(url,color) {
    headerColors.delete(url);headerColors.set(url,color);
    while(headerColors.size>100)headerColors.delete(headerColors.keys().next().value);
    try{localStorage.setItem('mcloud:header-colors',JSON.stringify([...headerColors]));}catch{}
  }
  let headerImage='',headerHost=null,headerFrame=null;
  // Playlists with a full-width photo header (Daily Mix, "… Mix", Today's Top Hits) are laid out as the others, as
  // Music draws its mixes and editorial playlists: the header's empty artwork slot (.am-photo-art) shows the playlist's
  // cover (a mix's redrawn as on Home, settings.mixCovers) and user.css hides the photo. Covers come from syncPlaylist.
  let photoReady=false,photoPage=false;const photoCovers=new Map();
  function syncPhotoArt() {
    if(!photoReady)return;
    const id=playlistId(),header=id&&settings.photoHeaders?main?.querySelector('[data-testid="playlist-page"] > [data-testid="entity-header"]'):null;
    const slot=header&&!header.querySelector('.main-entityHeader-imageContainer')?header.querySelector('.main-entityHeader-contentWrapper > div:first-child:empty'):null;
    for(const old of main?.querySelectorAll('.am-photo-art')||[])if(old!==slot){old.classList.remove('am-photo-art','am-mix','am-mix-ready','am-mix-plain','am-mix-trio');delete old.dataset.amMixSrc;}
    if(photoPage!==!!slot){photoPage=!!slot;document.body.classList.toggle('am-photo-page',photoPage);}
    if(!slot)return;
    slot.classList.add('am-photo-art');
    const url=photoCovers.get(id);if(!url||slot.dataset.amMixSrc===url)return;
    slot.dataset.amMixSrc=url;
    if(!mixUrl.test(url)||settings.mixCovers==='spotify'){slot.classList.remove('am-mix','am-mix-ready','am-mix-plain','am-mix-trio');slot.style.setProperty('--am-photo-art',`url("${spotifyImage(url)}")`);return;}
    slot.dataset.amMixStyle=mixStyle(url);slot.dataset.amMix=coverName(header.querySelector('h1')?.textContent.trim()||'');
    slot.classList.add('am-mix');slot.style.setProperty('--am-mix-radius','10px');
    const known=mixCovers.get(url);if(known){drawMix(slot,known);if(!mixStale(url,known))return;}
    else slot.classList.remove('am-mix-ready');
    mixCover(url).then(cover=>{if(cover&&slot.dataset.amMixSrc===url)drawMix(slot,cover);});
  }
  function syncHeaderColor() {
    const image=photoPage||document.body.classList.contains('am-podcast-page')?null:main?.querySelector('.before-scroll-node [data-testid="background-image"]'),url=spotifyImage(/url\("?([^")]+)"?\)/.exec(image?.style.backgroundImage||'')?.[1]||'');
    if(url===headerImage)return;headerImage=url;
    if(!url){document.body.classList.remove('am-image-header');return;}
    const known=headerColors.get(url);
    document.documentElement.style.setProperty('--am-header-base',known||'var(--am-bg)');
    document.body.classList.add('am-image-header');
    if(known)return;
    headerEdgeColor(url,image.parentElement).then(color=>{
      if(headerImage!==url)return;
      if(color){rememberHeaderColor(url,color);document.documentElement.style.setProperty('--am-header-base',color);}
      document.body.classList.toggle('am-image-header',!!color);
    });
  }
  // The photo is portalled into .before-scroll-node; its container's style also changes every scroll frame (--scroll),
  // so the callback only looks further when the photo itself or the portal's children changed. Spotify swaps
  // .before-scroll-node for a new one after History fires, so its stable parent is watched (children only) as well;
  // otherwise the observer stays on the old node and the next page's photo is never sampled.
  const headerObserver=new MutationObserver(records=>{if(records.some(r=>r.type==='childList'||r.target.dataset?.testid==='background-image'))watchHeader();});
  function watchHeader() {
    const frame=main?.querySelector('.main-view-container'),host=frame?.querySelector(':scope > .before-scroll-node')||main?.querySelector('.before-scroll-node');
    if(frame!==headerFrame||host!==headerHost){
      headerObserver.disconnect();headerFrame=frame;headerHost=host;
      if(frame)headerObserver.observe(frame,{childList:true});
      if(host)headerObserver.observe(host,{childList:true,subtree:true,attributes:true,attributeFilter:['style']});
    }
    syncPhotoArt();syncHeaderColor();
  }
  // Podcast pages as Apple Podcasts draws them (podcastStyle, body.am-podcast-page with .am-show-page / .am-episode-page):
  // no colour wash from the artwork (Spotify's dark red under dark text, unreadable in light mode), pills for Play and
  // Follow, episode rows as Podcasts lists them (user.css). A show gets "Latest Episode" (or "Resume" when it was begun),
  // from ShowAPI's newest item, as the page's own list can be sorted oldest first.
  let podcastTimer=0,podcastShow='',podcastLatest=null;
  const podcastPlay=el('button','am-podcast-play');podcastPlay.type='button';
  podcastPlay.addEventListener('click',safe(()=>{if(podcastLatest)S.Player.playUri(podcastLatest.uri);}));
  function podcastLabel(){const resume=podcastLatest?.playedState?.state==='IN_PROGRESS';podcastPlay.innerHTML=svg('play')+`<span>${resume?T('Devam Et','Resume'):T('Son Bölüm','Latest Episode')}</span>`;}
  function syncPodcastPage(tries=0) {
    clearTimeout(podcastTimer);
    const [,kind,id]=/^\/(show|episode)\/([A-Za-z0-9]+)/.exec(routePath())||[],on=!!kind&&settings.podcastStyle==='apple',body=document.body.classList;
    const was=body.contains('am-podcast-page');
    body.toggle('am-podcast-page',on);body.toggle('am-show-page',on&&kind==='show');body.toggle('am-episode-page',on&&kind==='episode');
    if(was!==on){headerImage=null;syncHeaderColor();}
    if(!on||kind!=='show'){podcastPlay.remove();return;}
    const uri='spotify:show:'+id;
    if(podcastShow!==uri){podcastShow=uri;podcastLatest=null;podcastPlay.hidden=true;
      S.Platform?.ShowAPI?.getContents?.(uri,{limit:1,offset:0}).then(r=>{if(podcastShow!==uri)return;podcastLatest=r?.items?.find(i=>i?.uri)||null;podcastLabel();podcastPlay.hidden=!podcastLatest;}).catch(()=>{});}
    // The action bar renders after the route changes; it is waited for a few seconds at most, and again when React redraws it.
    const row=main?.querySelector('[data-testid="action-bar-row"]');
    if(!row){if(tries<30)podcastTimer=setTimeout(()=>syncPodcastPage(tries+1),150);return;}
    if(podcastPlay.parentElement!==row)row.prepend(podcastPlay);
    else if(tries<30)podcastTimer=setTimeout(()=>syncPodcastPage(tries+1),300);
  }
  defineSetting({key:'podcastStyle',group:'pages',label:T('Podcast’ler','Podcasts'),type:'choice',default:'apple',style:'segmented',which:true,
    options:[['apple','Apple Podcasts'],['spotify','Spotify']],note:T('Program ve bölüm sayfaları.','Show and episode pages.'),apply:()=>syncPodcastPage()});
  H.listen(()=>syncPodcastPage());
  // Header image sources give maxWidth instead of width.
  const bySize=visual=>[...(visual?.sources||[])].sort((a,b)=>(a.width||a.maxWidth||0)-(b.width||b.maxWidth||0));
  const smallImage=visual=>spotifyImage(bySize(visual)[0]?.url||'');
  const placeholderArt=new Map(); // isPlaceholderArt's, here as the artist page can open before that code has run
  function closeArtist() {
    closeArtistInfo();
    if(!document.body.classList.contains('am-artist-open')&&!artistView.hasChildNodes())return;
    ++artistRequest;document.body.classList.remove('am-artist-open','am-tinted');
    artistView.replaceChildren();artistView.scrollTop=0;syncArtistGlass(null);
  }
  // Spotify renders its own page under ours (its artist page under ours, Home under the library). Going to another of
  // Spotify's pages, ours stays up until that page has settled: React replaces the old page after ~120ms, then a list
  // restores its scroll position (~190ms) and fills placeholder rows (~250ms); shown earlier, each step flashes.
  // Settled = 50ms without a new node, at most 700ms. `request` reads the view's counter: a newer render cancels.
  function revealNative(close,request,ready) {
    const under=main.querySelector('.main-view-container__scroll-node-child > main > *');
    if(ready||!under)return close();
    let quiet=0;
    const token=request(),cap=setTimeout(done,700),observer=new MutationObserver(()=>{
      if(under.isConnected)return;clearTimeout(quiet);quiet=setTimeout(done,50);
    });
    function done(){observer.disconnect();clearTimeout(cap);clearTimeout(quiet);if(token===request())close();}
    observer.observe(main,{childList:true,subtree:true});
  }
  // The ⓘ sheet, measured on Apple Music's (macOS, six artists from light to dark): a 704pt card 52pt below the window's
  // top and 40pt above its bottom over a 49% black dim. Its square photo fades linearly from 0.495W into the photo's most
  // common colour (Apple's bgColor; brightness capped at 42%, so white text always reads) and blurs in steps from 0.8W.
  // Name, values and headings are solid #e4e4e4; labels, chips and the bio are added onto what is behind them
  // (plus-lighter), as macOS draws vibrant text.
  let infoSheet=null,infoOpener=null;
  function closeArtistInfo() {
    if(!infoSheet)return;
    infoSheet.remove();infoSheet=null;infoOpener?.focus?.({preventScroll:true});infoOpener=null;
  }
  // Computed while the artist page loads, so the sheet opens in its final colour: computed on open, the colour could
  // land after the sheet was up (a cold photo) and switch under the first scroll.
  const sheetColors=new Map();
  function sheetPhoto(artist){return artistImage(artist.visuals?.gallery?.items?.[0]||artist.visuals?.avatarImage,true);}
  function sheetColor(url) {
    return new Promise(resolve=>{
      if(!url)return resolve(null);
      const img=new Image();img.crossOrigin='anonymous';img.decoding='async';
      img.onerror=()=>resolve(null);
      img.onload=()=>{try{
        const size=64,canvas=document.createElement('canvas');canvas.width=canvas.height=size;
        const context=canvas.getContext('2d',{willReadFrequently:true});context.drawImage(img,0,0,size,size);
        const data=context.getImageData(0,0,size,size).data,buckets=new Map();
        for(let i=0;i<data.length;i+=4){
          const key=(data[i]/24|0)*121+(data[i+1]/24|0)*11+(data[i+2]/24|0),bucket=buckets.get(key)||[0,0,0,0];
          bucket[0]+=data[i];bucket[1]+=data[i+1];bucket[2]+=data[i+2];bucket[3]++;buckets.set(key,bucket);
        }
        const top=[...buckets.values()].reduce((a,b)=>b[3]>a[3]?b:a);let rgb=top.slice(0,3).map(v=>v/top[3]);
        const max=Math.max(...rgb);if(max>107)rgb=rgb.map(v=>v*107/max);
        resolve(`rgb(${rgb.map(Math.round).join(',')})`);
      }catch{resolve(null);}};
      img.src=url;
    });
  }
  function openArtistInfo(artist,opener) {
    closeArtistInfo();
    const profile=artist.profile||{},stats=artist.stats||{},visuals=artist.visuals||{},number=new Intl.NumberFormat(lang);
    const photo=sheetPhoto(artist);
    const sheet=el('div','am-info');sheet.id='am-artist-info';
    const card=el('section','am-info-card');card.setAttribute('role','dialog');card.setAttribute('aria-modal','true');card.setAttribute('aria-label',profile.name||T('Hakkında','About'));
    const scroll=el('div','am-info-scroll'),close=button(T('Kapat','Close'),'close',closeArtistInfo,'am-info-close');
    if(photo){
      const media=el('div','am-info-media'),sharp=lazyImage(photo,'am-info-photo');sharp.loading='eager';media.append(sharp);
      for(const step of [1,2,3,4,5,6]){const soft=el('div','am-info-soft am-info-soft-'+step),copy=lazyImage(photo,'am-info-photo');copy.loading='eager';soft.append(copy);media.append(soft);}
      for(const step of [1,2,3,4]){const haze=el('div','am-info-haze am-info-haze-'+step),copy=lazyImage(photo,'am-info-photo');copy.loading='eager';haze.append(copy);media.append(haze);}
      const stage=el('div','am-info-stage');stage.append(media);scroll.append(stage);
      if(sheetColors.has(photo))card.style.backgroundColor=sheetColors.get(photo);
      else sheetColor(photo).then(color=>{if(color){sheetColors.set(photo,color);if(infoSheet===sheet)card.style.backgroundColor=color;}});
    }
    const body=el('div','am-info-body'+(photo?'':' am-info-plain')),facts=el('div','am-info-facts');
    body.append(el('h2','am-info-name',profile.name||''));
    const fact=(label,value,wide)=>{const item=el('div','am-info-fact'+(wide?' am-info-wide':''));item.append(el('span','am-info-label',label),value);facts.append(item);};
    if(stats.monthlyListeners)fact(T('Aylık dinleyici','Monthly listeners'),el('span','am-info-value',number.format(stats.monthlyListeners)));
    if(stats.followers)fact(T('Takipçi','Followers'),el('span','am-info-value',number.format(stats.followers)));
    const cities=(stats.topCities?.items||[]).filter(c=>c?.city).slice(0,5);
    if(cities.length){const chips=el('div','am-info-chips');for(const c of cities){const chip=el('span','am-info-chip');chip.append(el('span','',c.city));chips.append(chip);}fact(T('En çok dinlendiği şehirler','Top cities'),chips,true);}
    if(facts.childElementCount)body.append(facts);
    const raw=profile.biography?.text||'';
    if(raw){
      const holder=document.createElement('template');holder.innerHTML=raw;const text=holder.content.textContent.trim();
      if(text)body.append(el('h3','am-info-heading',T('Hakkında','About')),el('p','am-info-bio',text));
    }
    scroll.append(body);card.append(scroll,close);sheet.append(card);
    // The bio usually starts below the card's edge (e.g. David Bowie's in a 770pt window), with nothing saying there is
    // more: like an AppKit scroll view appearing, the overlay scroller flashes once when the content runs past the card.
    const placeThumb=overlayScrollbar(scroll,'am-scroll-sheet',card);
    sheet.addEventListener('pointerdown',event=>{if(event.target===sheet)closeArtistInfo();});
    sheet.addEventListener('keydown',event=>{
      if(event.key==='Escape'){event.preventDefault();event.stopPropagation();closeArtistInfo();}
      else if(event.key==='Tab'){
        const items=[...card.querySelectorAll('button,a[href],[tabindex]:not([tabindex="-1"])')],at=items.indexOf(document.activeElement);
        event.preventDefault();items[(at+(event.shiftKey?-1:1)+items.length)%items.length]?.focus();
      }
    });
    document.body.append(sheet);infoSheet=sheet;infoOpener=opener;close.focus({preventScroll:true});
    requestAnimationFrame(()=>requestAnimationFrame(()=>placeThumb(true)));
  }
  const artistImage=(visual,big)=>{const sources=bySize(visual);return spotifyImage((big?sources.at(-1):sources.find(s=>(s.width||0)>=300)||sources.at(-1))?.url||'');};
  const releaseDate=date=>{
    if(!date?.year)return '';
    if(!date.month||!date.day)return String(date.year);
    try{return new Intl.DateTimeFormat(lang,{day:'numeric',month:'short',year:'numeric'}).format(new Date(date.year,date.month-1,date.day));}catch{return String(date.year);}
  };
  const releaseLabel={SINGLE:'Single',EP:'EP',COMPILATION:T('Derleme','Compilation')};
  function lazyImage(src,cls) {
    const img=el('img',cls||''),seen=seenArtwork.has(src);img.alt='';img.loading=seen?'eager':'lazy';img.decoding=seen?'auto':'async';
    if(src){img.src=src;img.addEventListener('error',()=>img.remove(),{once:true});}
    return img;
  }
  function artistShelf(title,items,render,{link,cls}={}) {
    if(!items.length)return null;
    const shelf=el('section','am-shelf'+(cls?' '+cls:''));
    const head=el(link?'button':'h2','am-shelf-title',title);
    if(link){head.type='button';head.insertAdjacentHTML('beforeend',svg('chevron'));head.addEventListener('click',()=>go(link));}
    const track=el('div','am-shelf-track');
    for(const item of items){const node=render(item);if(node)track.append(node);}
    const prev=button(T('Geri kaydır','Scroll back'),'left',()=>track.scrollBy({left:-track.clientWidth*.85,behavior:'smooth'}),'am-shelf-arrow am-prev');
    const next=button(T('İleri kaydır','Scroll forward'),'chevron',()=>track.scrollBy({left:track.clientWidth*.85,behavior:'smooth'}),'am-shelf-arrow am-next');
    const edges=()=>{prev.hidden=track.scrollLeft<4;next.hidden=track.scrollLeft+track.clientWidth>=track.scrollWidth-4;};
    track.addEventListener('scroll',edges,{passive:true});requestAnimationFrame(edges);
    shelf.append(head,track,prev,next);return shelf;
  }
  function releaseCard(release,{subtitle,round}={}) {
    if(!release?.uri)return null;
    // A wrapper, not one button: Apple's play and "…" sit over the artwork on hover, and buttons can't nest.
    const card=el('div','am-card'+(round?' am-card-round':''));card.title=release.name||'';card.dataset.uri=release.uri;card.draggable=true;
    const open=el('button','am-card-open');open.type='button';
    const art=el('span','am-card-art');art.append(lazyImage(artistImage(release.coverArt||release.visuals?.avatarImage||release.images?.items?.[0])));
    open.append(art,el('span','am-card-name',release.name||release.profile?.name||''));
    if(subtitle)open.append(el('span','am-card-sub',subtitle));
    open.addEventListener('click',()=>openUri(release.uri));
    const items=()=>entityItems(release.uri);
    card.append(open);if(!round)card.append(cardTools(release.uri,items));
    if(/^spotify:album:/.test(release.uri))explicitWatch(card,release.uri.split(':')[2]);
    card.addEventListener('contextmenu',event=>{event.preventDefault();event.stopPropagation();togglePopover({x:event.clientX,y:event.clientY},items);});
    return card;
  }
  // Apple Music's hover controls over an artwork: round glass play (bottom left) and "…" (bottom right).
  function cardTools(uri,items,{noPlay,menu}={}) {
    const tools=el('span','am-card-tools');
    const more=button(T('Diğer seçenekler','More'),'more',event=>{event.stopPropagation();if(menu)menu(more);else togglePopover(more,items);},'am-tool-more');
    if(!noPlay)tools.append(button(T('Çal','Play'),'play',event=>{event.stopPropagation();playArtist(uri);},'am-tool-play'));
    tools.append(more);
    return tools;
  }
  async function copyLink(uri) {
    const link='https://open.spotify.com/'+uri.split(':').slice(1).join('/');
    try{if(S.Platform.ClipboardAPI?.copy)await S.Platform.ClipboardAPI.copy(link);else await navigator.clipboard.writeText(link);notify(T('Bağlantı kopyalandı.','Link copied.'));}catch{notify(T('Bağlantı kopyalanamadı.','Couldn\'t copy the link.'));}
  }
  // An album, playlist, artist, show or profile card's menu.
  function entityItems(uri) {
    return [
      ...(/^spotify:user:/.test(uri)?[]:[{label:T('Çal','Play'),action:()=>playArtist(uri)}]),
      ...(canQueue(uri)?[{label:T('Sıraya Ekle','Add to Queue'),action:()=>enqueueTrack(uri)}]:[]),
      ...(/^spotify:artist:/.test(uri)?artistRadio(uri):[]),
      '-',
      {label:T('Bağlantıyı Kopyala','Copy Link'),action:()=>copyLink(uri)},
    ];
  }
  // A song's menu and row (the artist page's Top Songs, search's Songs): artwork with play on hover, title over a grey line, "…".
  function songItems(song,play,{artist}={}) {
    const by=song.artists?.items?.[0]?.uri;
    return ()=>menuGroups(
      [{label:T('Çalma Listesine Ekle','Add to Playlist'),submenu:playlistSubmenu(song.uri)}],
      [{label:T('Çal','Play'),action:play},{label:T('Sıraya Ekle','Add to Queue'),action:()=>enqueueTrack(song.uri)}],
      creditsEntry(song.uri),
      [...(artist&&by?[{label:T('Sanatçıya Git','Go to Artist'),action:()=>openUri(by)}]:[]),...(song.albumOfTrack?.uri?[{label:T('Albüme Git','Go to Album'),action:()=>openUri(song.albumOfTrack.uri)}]:[])],
      [{label:T('Şarkı Bağlantısını Kopyala','Copy Song Link'),action:()=>copyLink(song.uri)}],
    );
  }
  const explicitMark=item=>{if(item?.contentRating?.label!=='EXPLICIT')return null;const mark=el('span','am-explicit','E');mark.title=T('Müstehcen','Explicit');mark.setAttribute('aria-label',mark.title);return mark;};
  function songRow(song,play,sub,options) {
    const row=el('div','am-song');row.dataset.uri=song.uri;row.draggable=true;
    const playSong=el('button','am-song-main');playSong.type='button';playSong.title=song.name||'';
    playSong.addEventListener('click',play);
    const text=el('span','am-song-text'),name=el('span','am-song-name'),mark=explicitMark(song);
    name.append(el('span','am-song-title',song.name||''));if(mark)name.append(mark);
    text.append(name,el('span','am-song-sub',sub||''));
    const thumb=el('span','am-song-thumb');thumb.append(lazyImage(artistImage(song.albumOfTrack?.coverArt),'am-song-art'));thumb.insertAdjacentHTML('beforeend',svg('play'));
    playSong.append(thumb,text);
    const items=songItems(song,play,options),more=button(T('Diğer seçenekler','More'),'more',()=>togglePopover(more,items),'am-song-more');
    row.append(playSong,more);
    row.addEventListener('contextmenu',event=>{event.preventDefault();event.stopPropagation();togglePopover({x:event.clientX,y:event.clientY},items);});
    return row;
  }
  async function toggleSaved(uri,saved) {
    const api=S.Platform.LibraryAPI;
    if(saved)await api.remove({uris:[uri],silent:true});else await api.add({uris:[uri],silent:true});
    return !saved;
  }
  function playArtist(uri,trackUri) {
    try{
      if(trackUri&&S.Platform.PlayerAPI?.play)return S.Platform.PlayerAPI.play({uri},{featureIdentifier:'artist'},{skipTo:{uri:trackUri}});
      return S.Player.playUri(trackUri||uri);
    }catch{notify(T('Çalma başlatılamadı.','Couldn\'t start playback.'));}
  }
  // Artist overviews for this session. A fresh queryArtistOverview takes 0.4–0.9s (Spotify's API, measured), so a
  // revisit opened in ~0.5s where Spotify's own page answers from its cache in ~0.13s. Cached ones open at once and
  // refresh in the background after two minutes; hovering an artist link starts the request (see below).
  const artistCache=new Map();
  function artistOverview(id) {
    const hit=artistCache.get(id),age=hit?Date.now()-hit.time:Infinity;
    if(hit&&age<120e3)return hit.promise;
    const promise=gql()(S.GraphQL.Definitions.queryArtistOverview,{uri:'spotify:artist:'+id,locale:spotifyLocale(),includePrerelease:true}).then(response=>{
      const artist=response?.data?.artistUnion;
      if(!artist?.profile?.name)throw new Error(response?.errors?.[0]?.message||'No artist data');
      artistCache.set(id,{promise:Promise.resolve(artist),time:Date.now()});
      while(artistCache.size>60)artistCache.delete(artistCache.keys().next().value);
      return artist;
    });
    if(!hit)artistCache.set(id,{promise,time:Date.now()});
    promise.catch(()=>{if(artistCache.get(id)?.promise===promise)artistCache.delete(id);});
    return hit&&age<30*60e3?(promise.catch(()=>{}),hit.promise):promise;
  }
  let prefetchTimer=0;
  document.addEventListener('pointerover',event=>{
    const link=event.target.closest?.('a[href*="/artist/"],[data-uri^="spotify:artist:"]');
    if(!link){clearTimeout(prefetchTimer);return;}
    const id=/artist[:/]([A-Za-z0-9]{22})/.exec(link.getAttribute('href')||link.dataset.uri||'')?.[1];
    if(!id||artistCache.has(id)||nativeArtists.has(id)||!gql()||!S.GraphQL?.Definitions?.queryArtistOverview)return;
    clearTimeout(prefetchTimer);prefetchTimer=setTimeout(()=>artistOverview(id).then(artist=>{
      // and the header photo, so the click finds both (Spotify's image CDN).
      const header=artist.headerImage?.data||artist.visuals?.headerImage,img=new Image();img.decoding='async';
      img.src=header?.sources?.length?heroSource(header):artistImage(artist.visuals?.avatarImage,true);
      if(header?.sources?.length)headerBars(smallImage(header));
    }).catch(()=>{}),80);
  },{passive:true});
  // The header's source: the smallest one of the header's own shape (2.33:1; the 16:9 ones are another crop) that is
  // still sharp at this width, e.g. 1494px (~200KB) on a 1x screen instead of always 2660px (~650KB).
  function heroSource(visual) {
    const need=(innerWidth-(document.getElementById('am-sidebar')?.offsetWidth||0))*1.17*(devicePixelRatio||1),sources=bySize(visual).filter(s=>{const w=s.width||s.maxWidth,h=s.height||s.maxHeight;return !w||!h||Math.abs(w/h-7/3)<.1;});
    return spotifyImage((sources.find(s=>(s.width||s.maxWidth||0)>=need)||sources.at(-1)||bySize(visual).at(-1))?.url||'');
  }
  // Some headers carry black bars baked into the image (Doja Cat: 203px a side; Sade: a band on top). Measured on a
  // small copy; uniform near-black edges over 1.5% are left out of the image's view box. Kept per image and measured
  // on hover too: measured on every visit, the crop landed ~300ms after the photo and zoomed it (David Bowie: 2.5%).
  const heroCrops=new Map();
  function headerBars(url) {
    if(heroCrops.has(url))return Promise.resolve(heroCrops.get(url));
    return measureBars(url).then(crop=>{heroCrops.set(url,crop);if(heroCrops.size>100)heroCrops.delete(heroCrops.keys().next().value);return crop;});
  }
  function measureBars(url) {
    return new Promise(resolve=>{
      if(!url)return resolve(null);
      const img=new Image();img.crossOrigin='anonymous';img.decoding='async';img.onerror=()=>resolve(null);
      img.onload=()=>{try{
        const w=280,h=120,canvas=document.createElement('canvas');canvas.width=w;canvas.height=h;
        const c=canvas.getContext('2d',{willReadFrequently:true});c.drawImage(img,0,0,w,h);const d=c.getImageData(0,0,w,h).data;
        const dark=(x0,y0,x1,y1)=>{let max=0;for(let y=y0;y<y1;y++)for(let x=x0;x<x1;x++){const i=(y*w+x)*4;max=Math.max(max,d[i],d[i+1],d[i+2]);}return max<20;};
        let l=0,r=0,t=0,b=0;
        while(l<w/3&&dark(l,0,l+1,h))l++;while(r<w/3&&dark(w-1-r,0,w-r,h))r++;
        while(t<h/3&&dark(0,t,w,t+1))t++;while(b<h/3&&dark(0,h-1-b,w,h-b))b++;
        const pct=(v,n)=>v/n>.015?((v+1)/n*100).toFixed(2)+'%':'0%';  // one sample more: the bar's edge is soft in the JPEG
        resolve(l+r+t+b?`inset(${pct(t,h)} ${pct(r,w)} ${pct(b,h)} ${pct(l,w)})`:null);
      }catch{resolve(null);}};
      img.src=url;
    });
  }
  async function renderArtist(id) {
    const request=++artistRequest,uri='spotify:artist:'+id;closeArtistInfo();heroProgress='';
    currentMode='artist';++libraryRequest;clearLibrary();
    document.body.classList.remove('am-library-open','am-search-open','am-tinted');document.body.classList.add('am-artist-open');updateNav();
    // Spotify moves focus to a page it opens, which closes the search suggestions; an artist picked in them left them
    // open over this page until a click elsewhere (#231).
    if(document.activeElement?.closest?.('#search-dropdown,#global-nav-bar [role="search"]'))artistView.focus({preventScroll:true});
    artistView.replaceChildren(el('p','am-artist-loading',T('Yükleniyor…','Loading…')));artistView.scrollTop=0;
    let artist;
    try{artist=await artistOverview(id);}catch(e){
      if(request!==artistRequest)return;
      console.warn('[AppleMusicMac] Artist view, using Spotify page',e);
      nativeArtists.add(id);closeArtist();currentMode='native';return;
    }
    if(request!==artistRequest)return;
    const visuals=artist.visuals||{},discography=artist.discography||{},related=artist.relatedContent||{};
    // Artists without a wide header image get Apple Music's round portrait instead of a stretched avatar.
    // Spotify now sends the header as artistUnion.headerImage.data; visuals.headerImage is the older place.
    const header=artist.headerImage?.data||visuals.headerImage,avatarOnly=!header?.sources?.length;
    const spotifyColor=header?.extractedColors?.colorRaw?.hex||visuals.avatarImage?.extractedColors?.colorRaw?.hex;
    const fallbackTint=setTimeout(()=>{if(request===artistRequest)setTint(spotifyColor);},600);
    artworkColor(smallImage(header||visuals.avatarImage),avatarOnly?null:[.5,1]).then(hex=>{if(request!==artistRequest||!hex)return;clearTimeout(fallbackTint);setTint(hex);});
    const page=document.createDocumentFragment();
    // Floating controls, as in Apple Music: back on the left, share and more on the right.
    const back=button(T('Geri','Back'),'left',()=>H.goBack?.(),'am-artist-back');
    const shareLink='https://open.spotify.com/artist/'+id;
    const copyLink=async()=>{try{if(S.Platform.ClipboardAPI?.copy)await S.Platform.ClipboardAPI.copy(shareLink);else await navigator.clipboard.writeText(shareLink);notify(T('Bağlantı kopyalandı.','Link copied.'));}catch{notify(T('Bağlantı kopyalanamadı.','Couldn\'t copy the link.'));}};
    const actions=el('div','am-artist-actions');
    const moreButton=button(T('Diğer seçenekler','More'),'more',()=>togglePopover(moreButton,()=>[
      {label:T('Bağlantıyı Kopyala','Copy Link'),action:copyLink},
      {label:T('Spotify Sayfasında Aç','Open Spotify\'s Page'),action:()=>{nativeArtists.add(id);closeArtist();currentMode='native';}},
    ]));
    const shareButton=button(T('Paylaş','Share'),'share',copyLink),glassRoot=el('div','am-tglass-root');
    actions.append(shareButton,moreButton);
    page.append(glassRoot,back,actions);
    // Hero: full-bleed artwork that fades into the tint, name and the play/follow pair.
    const hero=el('header','am-artist-hero'+(avatarOnly?' am-hero-avatar':''));
    const heroArt=lazyImage(avatarOnly?artistImage(visuals.avatarImage,true):heroSource(header),avatarOnly?'am-hero-portrait':'am-hero-image');heroArt.loading='eager';
    const heroContent=el('div','am-hero-content');
    if(avatarOnly){
      heroContent.append(heroArt);
      // No photo: Apple's circle and microphone (user.css, .am-artist-art), as on the cards (#178). The small picture is the
      // one read: downscaled, the large one's glyph is too bright for isPlaceholderArt (128 against 94, on a ground of 25).
      const small=smallImage(visuals.avatarImage),noPhoto=()=>heroArt.replaceWith(el('span','am-hero-portrait am-artist-art'));
      if(!small)noPhoto();
      else{heroArt.style.visibility='hidden';isPlaceholderArt(small).then(flat=>{if(flat)noPhoto();else heroArt.style.visibility='';});}
    }
    const concerts=artist.goods?.events?.concerts?.items||[];
    if(concerts.length)heroContent.append(el('span','am-hero-pill',T('Yaklaşan Konserler','Upcoming Concerts')));
    heroContent.append(el('h1','am-artist-name',artist.profile.name));
    const heroActions=el('div','am-hero-actions');
    const playButton=button(T(artist.profile.name+' çal','Play '+artist.profile.name),'heroPlay',()=>playArtist(uri),'am-hero-play');
    let saved=!!artist.saved,following=false;
    const showFollow=()=>{follow.classList.toggle('am-active',saved);follow.setAttribute('aria-pressed',String(saved));follow.title=saved?T('Takibi bırak','Unfollow'):T('Takip et','Follow');};
    // The star answers the click at once and pops, as Apple's symbols do; LibraryAPI follows, and the toast confirms.
    const follow=button(T('Takip et','Follow'),'star',async()=>{
      if(following)return;following=true;saved=!saved;showFollow();
      if(!reducedMotion.matches)follow.firstElementChild?.animate([{transform:'none'},{transform:'scale(1.3)'},{transform:'none'}],{duration:300,easing:'ease-out'});
      const name=artist.profile.name;
      try{await toggleSaved(uri,!saved);artist.saved=saved;notify(saved?T(name+' takip ediliyor.','Following '+name+'.'):T(name+' takipten çıkarıldı.','Unfollowed '+name+'.'));}
      catch{saved=!saved;showFollow();notify(T('Takip durumu değiştirilemedi.','Couldn\'t change follow status.'));}
      finally{following=false;}
    },'am-hero-follow');
    showFollow();
    const info=button(T('Hakkında','About'),'info',()=>openArtistInfo(artist,info),'am-hero-info');
    heroActions.append(info,playButton,follow);heroContent.append(heroActions);
    // The ⓘ sheet's colour and photo, ready before it is opened (after the header's own image has had its turn).
    const sheetUrl=sheetPhoto(artist);
    if(sheetUrl&&!sheetColors.has(sheetUrl))setTimeout(()=>sheetColor(sheetUrl).then(color=>{if(color){sheetColors.set(sheetUrl,color);while(sheetColors.size>100)sheetColors.delete(sheetColors.keys().next().value);}}),700);
    // The mask lives on a wrapper so the drifting image never shows a hard clipped edge.
    if(avatarOnly)hero.append(heroContent);
    else{
      // Blurred copies fade in one after another at the bottom: Apple Music's progressive blur under the name and buttons.
      const heroMedia=el('div','am-hero-media');heroMedia.append(heroArt);
      const cropUrl=smallImage(header),setCrop=crop=>{if(crop){heroMedia.style.setProperty('--am-hero-crop',crop);heroMedia.classList.add('am-hero-cropped');}};
      if(heroCrops.has(cropUrl))setCrop(heroCrops.get(cropUrl));else headerBars(cropUrl).then(crop=>{if(request===artistRequest)setCrop(crop);});
      // Scrolling softens the photo by fading in copies blurred once (5 and 14px) instead of animating a blur radius,
      // which re-ran a blur over the whole photo on every scroll frame (it added dropped frames in fast scrolls).
      for(const step of [1,2]){const haze=lazyImage(heroArt.src,'am-hero-image am-hero-haze am-haze-'+step);haze.loading='eager';heroMedia.append(haze);}
      for(const step of [1,2,3,4,5]){const soft=el('div','am-hero-soft am-soft-'+step),copy=lazyImage(heroArt.src,'am-hero-image');copy.loading='eager';soft.append(copy);heroMedia.append(soft);}
      hero.append(heroMedia,heroContent);
    }
    page.append(hero);
    const body=el('div','am-artist-body');page.append(body);
    // Latest release and top songs share one horizontal row, as in Apple Music.
    const latest=discography.latest;
    const topTracks=(discography.topTracks?.items||[]).map(item=>item?.track).filter(track=>track?.uri).slice(0,12);
    if(latest?.uri||topTracks.length){
      const row=el('section','am-shelf am-shelf-top'),track=el('div','am-shelf-track');
      if(latest?.uri){
        const block=el('div','am-latest');
        block.append(el('h2','am-shelf-title',T('Son Çıkan','Latest Release')));
        const card=el('div','am-latest-card');
        const cover=el('button','am-latest-art');cover.type='button';cover.title=latest.name||'';cover.dataset.uri=latest.uri;cover.draggable=true;cover.append(lazyImage(artistImage(latest.coverArt)));cover.addEventListener('click',()=>openUri(latest.uri));
        const shareLink='https://open.spotify.com/'+latest.uri.split(':').slice(1).join('/');
        const latestItems=()=>[
          {label:T('Çal','Play'),action:()=>playArtist(latest.uri)},
          {label:T('Sıraya Ekle','Add to Queue'),action:()=>enqueueTrack(latest.uri)},
          '-',
          {label:T('Bağlantıyı Kopyala','Copy Link'),action:async()=>{try{if(S.Platform.ClipboardAPI?.copy)await S.Platform.ClipboardAPI.copy(shareLink);else await navigator.clipboard.writeText(shareLink);notify(T('Bağlantı kopyalandı.','Link copied.'));}catch{notify(T('Bağlantı kopyalanamadı.','Couldn\'t copy the link.'));}}},
        ];
        const coverBox=el('div','am-latest-cover');coverBox.append(cover,cardTools(latest.uri,latestItems));
        coverBox.addEventListener('contextmenu',event=>{event.preventDefault();event.stopPropagation();togglePopover({x:event.clientX,y:event.clientY},latestItems);});
        const info=el('div','am-latest-info');
        info.append(el('span','am-latest-date',releaseDate(latest.date)),el('span','am-latest-name',(latest.name||'')+(releaseLabel[latest.type]?' - '+releaseLabel[latest.type]:'')));
        const count=latest.tracks?.totalCount;if(count)info.append(el('span','am-latest-count',count+T(' şarkı',count===1?' song':' songs')));
        let added=false;
        const add=button(T('Arşive ekle','Add to Library'),'plus',async()=>{try{added=await toggleSaved(latest.uri,added);add.classList.toggle('am-active',added);notify(added?T('Arşive eklendi.','Added to Library.'):T('Arşivden çıkarıldı.','Removed from Library.'));}catch{notify(T('Arşiv güncellenemedi.','Couldn\'t update your library.'));}},'am-latest-add');
        info.append(add);card.append(coverBox,info);block.append(card);track.append(block);
      }
      if(topTracks.length){
        const block=el('div','am-top-songs');
        block.append(el('h2','am-shelf-title',T('Popüler Şarkılar','Top Songs')));
        const grid=el('div','am-song-grid');
        for(const song of topTracks){
          const albumName=song.albumOfTrack?.name;
          grid.append(songRow(song,()=>playArtist(uri,song.uri),albumName||(song.artists?.items||[]).map(a=>a.profile?.name).filter(Boolean).join(', ')));
        }
        block.append(grid);track.append(block);
      }
      const prev=button(T('Geri kaydır','Scroll back'),'left',()=>track.scrollBy({left:-track.clientWidth*.85,behavior:'smooth'}),'am-shelf-arrow am-prev');
      const next=button(T('İleri kaydır','Scroll forward'),'chevron',()=>track.scrollBy({left:track.clientWidth*.85,behavior:'smooth'}),'am-shelf-arrow am-next');
      const edges=()=>{prev.hidden=track.scrollLeft<4;next.hidden=track.scrollLeft+track.clientWidth>=track.scrollWidth-4;};
      track.addEventListener('scroll',edges,{passive:true});requestAnimationFrame(edges);
      row.append(track,prev,next);body.append(row);
    }
    const releases=group=>(group?.items||[]).map(item=>item?.releases?.items?.[0]||item).filter(release=>release?.uri);
    const shelves=[
      artistShelf(T('Albümler','Albums'),releases(discography.albums),release=>releaseCard(release,{subtitle:String(release.date?.year||'')}),{link:`/artist/${id}/discography/album`}),
      artistShelf(T('Single\'lar ve EP\'ler','Singles & EPs'),releases(discography.singles),release=>releaseCard({...release,name:(release.name||'')+(releaseLabel[release.type]?' - '+releaseLabel[release.type]:'')},{subtitle:String(release.date?.year||'')}),{link:`/artist/${id}/discography/single`}),
      artistShelf(T('Derlemeler','Compilations'),releases(discography.compilations),release=>releaseCard(release,{subtitle:String(release.date?.year||'')})),
      concertList(concerts),
      artistShelf(T('Sanatçı Çalma Listeleri','Artist Playlists'),(related.featuringV2?.items||[]).map(item=>item?.data).filter(list=>list?.uri),list=>releaseCard(list,{subtitle:list.ownerV2?.data?.name||''})),
      artistShelf(T('Yer Aldığı','Appears On'),releases(related.appearsOn),release=>releaseCard(release,{subtitle:(release.artists?.items||[]).map(a=>a.profile?.name).filter(Boolean).join(', ')}),{link:`/artist/${id}/appears-on`}),
      artistShelf(T('Benzer Sanatçılar','Similar Artists'),(related.relatedArtists?.items||[]).filter(a=>a?.uri),person=>releaseCard({uri:person.uri,name:person.profile?.name,visuals:person.visuals},{round:true}),{link:`/artist/${id}/related`,cls:'am-shelf-artists'}),
      aboutSection(artist),
    ];
    for(const shelf of shelves)if(shelf)body.append(shelf);
    artistView.replaceChildren(page);artistScroll=0;updateHero();syncArtistGlass(glassRoot,back,[shareButton,moreButton]);
  }
  function concertList(items) {
    const concerts=items.map(item=>item?.data||item).filter(c=>c?.date?.isoString||c?.startDateIsoString).slice(0,6);
    if(!concerts.length)return null;
    const section=el('section','am-shelf am-concerts');section.append(el('h2','am-shelf-title',T('Yaklaşan Konserler','Upcoming Concerts')));
    const grid=el('div','am-concert-grid');
    for(const concert of concerts){
      const date=new Date(concert.date?.isoString||concert.startDateIsoString);if(isNaN(date))continue;
      const row=el('div','am-concert');
      const place=concert.venue?.location?.name||concert.location?.name||concert.title||'';
      const detail=[concert.venue?.name,new Intl.DateTimeFormat(lang,{weekday:'short',hour:'2-digit',minute:'2-digit'}).format(date)].filter(Boolean).join(' · ');
      const text=el('span','am-concert-text');text.append(el('span','am-concert-place',place),el('span','am-concert-detail',detail));
      row.append(el('span','am-concert-day',String(date.getDate())),text);grid.append(row);
    }
    section.append(grid);return section;
  }
  function aboutSection(artist) {
    const raw=artist.profile?.biography?.text||'';
    const listeners=artist.stats?.monthlyListeners;
    if(!raw&&!listeners)return null;
    const section=el('section','am-shelf am-about');section.append(el('h2','am-shelf-title',T('Hakkında','About')));
    if(raw){const holder=document.createElement('template');holder.innerHTML=raw;section.append(el('p','am-about-text',holder.content.textContent.trim()));}
    if(listeners)section.append(el('p','am-about-stat',new Intl.NumberFormat(lang).format(listeners)+T(' aylık dinleyici',' monthly listeners')));
    return section;
  }
  // The hero image drifts and softens as the page scrolls, like Apple Music's artist header.
  let heroFrame=0,heroProgress='';
  function updateHero() {
    heroFrame=0;
    const progress=Math.min(1,artistScroll/Math.max(1,artistView.clientHeight*.7)).toFixed(3);
    if(progress===heroProgress)return;heroProgress=progress;
    // Set on the header, not the page: an inherited custom property changed on #am-artist restyled every shelf and
    // card on each scroll frame, and kept doing so (at 1.000) long after the header had scrolled away.
    artistView.querySelector('.am-artist-hero')?.style.setProperty('--am-hero-progress',progress);
  }
  artistView.addEventListener('scroll',()=>{artistScroll=artistView.scrollTop;if(!heroFrame)heroFrame=requestAnimationFrame(updateHero);},{passive:true});
  // Sticky bars such as the home chips row paint a solid layer: an absolute child of the sticky bar with only
  // an inline opacity, nothing user.css could select. The first scroll that may show it tags it as glass,
  // re-checking at most once a second while it is missing (Spotify replaces it when the chips change). React
  // rewrites this node's className as it scrolls, so the tag is an attribute it leaves alone.
  // Playlist and album title bar: hidden at the page top, shown once the play controls pass under it (user.css).
  // A page that has not rendered its controls yet counts as top: a slow load used to drop the class 600ms after
  // the route change, and the title showed on the unscrolled page once it arrived.
  let entityFrame=0,entityTimer=0;
  function syncEntityBar() {
    entityFrame=0;
    const row=main?.querySelector('[data-testid="action-bar-row"]'),bar=main?.querySelector('.main-topBar-container');
    const top=!row||!bar||row.getBoundingClientRect().bottom>bar.getBoundingClientRect().bottom;
    if(document.body.classList.contains('am-entity-top')!==top)document.body.classList.toggle('am-entity-top',top);
  }
  document.addEventListener('scroll',event=>{if(currentMode==='native'&&!entityFrame&&main?.contains(event.target))entityFrame=requestAnimationFrame(syncEntityBar);},{capture:true,passive:true});
  let glassBar=null,glassBarCheck=0;
  document.addEventListener('scroll',event=>{
    if(currentMode!=='native'||glassBar?.isConnected&&glassBar.hasAttribute('data-am-glass')||event.timeStamp-glassBarCheck<1000||!main?.contains(event.target))return;
    glassBarCheck=event.timeStamp;
    for(const layer of main.querySelectorAll('.main-view-container__scroll-node-child [style*="opacity"]'))
      if(layer.parentElement&&getComputedStyle(layer).position==='absolute'&&getComputedStyle(layer.parentElement).position==='sticky'){layer.setAttribute('data-am-glass','');glassBar=layer;break;}
  },{capture:true,passive:true});
  // The track list's column header turns to glass only while it sticks. Spotify marks that with an IntersectionObserver
  // whose margin ignores the viewport's --am-page-top padding, so its stuck class never comes; the theme measures it
  // once per frame while scrolling and writes only when the state flips.
  let listHeader=null,listHeaderLimit=0,listHeaderFrame=0;
  document.addEventListener('scroll',event=>{
    if(currentMode!=='native'||listHeaderFrame||!main?.contains(event.target))return;
    listHeaderFrame=requestAnimationFrame(()=>{
      listHeaderFrame=0;
      if(!listHeader?.isConnected){
        listHeader=main.querySelector('[role="grid"] > [role="presentation"][style*="top"]');
        const viewport=listHeader?.closest('[data-overlayscrollbars-viewport]');if(!viewport){listHeader=null;return;}
        listHeaderLimit=viewport.getBoundingClientRect().top+parseFloat(getComputedStyle(viewport).paddingTop)+parseFloat(listHeader.style.top||0)+1;
      }
      const stuck=listHeader.getBoundingClientRect().top<=listHeaderLimit;
      if(stuck!==listHeader.hasAttribute('data-am-stuck'))listHeader.toggleAttribute('data-am-stuck',stuck);
    });
  },{capture:true,passive:true});
  // Search results as Apple Music's (issue #126). Spotify's "All" tab is one list in relevance order, so the page is
  // drawn from Spotify's own query (searchDesktop) in Apple's sections, measured in macOS 27 Music (AX frames, 2x
  // captures): Top Results as two rows of cards, then Artists, Albums, Songs (three rows) and Playlists as shelves, then
  // the kinds Apple has no match for (shows, episodes, profiles, genres). A heading opens Spotify's own tab of that kind.
  // settings.searchStyle 'spotify', a missing API or a failed request shows Spotify's page.
  const searchView=el('section','');searchView.id='am-search';searchView.setAttribute('aria-label',T('Arama sonuçları','Search results'));document.body.append(searchView);
  searchView.addEventListener('dragstart',event=>{const node=event.target.closest?.('[draggable="true"][data-uri]');if(node)setDrag(event,[node.dataset.uri]);});
  overlayScrollbar(searchView,'am-scroll-search');
  const searchCache=new Map(),nativeSearches=new Set();
  let searchRequest=0,searchShown='',searchShownKind='',searchMore=null;
  // A heading's own page, as Apple's "see all" (Spotify's tab of that kind, /search/<query>/<kind>): Songs as a table,
  // the rest as a grid of the shelf's cards, from Spotify's query for that kind, 30 at a time as the page nears its end
  // (Spotify's tabs ask for the same). Kinds Apple has no page for (shows, episodes, genres) keep Spotify's tab.
  const searchKinds={
    tracks:{title:T('Şarkılar','Songs'),definition:'searchTracks',field:'tracksV2'},
    artists:{title:T('Sanatçılar','Artists'),definition:'searchArtists',field:'artists'},
    albums:{title:T('Albümler','Albums'),definition:'searchAlbums',field:'albumsV2'},
    playlists:{title:T('Çalma Listeleri','Playlists'),definition:'searchPlaylists',field:'playlists'},
    users:{title:T('Profiller','Profiles'),definition:'searchUsers',field:'users'},
  };
  // The query's path segment as Spotify wrote it (links to its tabs reuse it), the query itself and the tab's kind.
  const searchRoute=()=>{
    const match=/^\/search\/([^/]+)(?:\/([^/]+))?\/?$/.exec(routePath());if(!match||match[2]&&!searchKinds[match[2]])return null;
    let term=match[1];try{term=decodeURIComponent(term);}catch{}term=term.trim();return term?{segment:match[1],term,kind:match[2]||''}:null;
  };
  const searchKey=(term,kind)=>kind?kind+':'+term:term;
  const canSearch=(term,kind='')=>settings.searchStyle!=='spotify'&&!nativeSearches.has(searchKey(term,kind))&&!!gql()&&!!S.GraphQL?.Definitions;
  // Spotify adds the search queries' definitions when its search page first loads (~100ms after the first visit's route
  // change, measured), so they are waited for, under the loading line, for up to two seconds.
  async function searchDefinition(name='searchDesktop') {
    for(let i=0;i<40&&!S.GraphQL?.Definitions?.[name];i++)await new Promise(resolve=>setTimeout(resolve,50));
    const definition=S.GraphQL?.Definitions?.[name];
    if(!definition)throw Object.assign(new Error(name+' is missing'),{retry:true});
    return definition;
  }
  // One request: every section (searchDesktop), or one kind's page from offset, as Spotify's tabs ask for it.
  function searchPage(term,kind,offset=0) {
    const spec=searchKinds[kind];
    return searchDefinition(spec?.definition).then(definition=>gql()(definition,spec
      ?{searchTerm:term,offset,limit:30,numberOfTopResults:20,includeAudiobooks:true,includePreReleases:false,includeAlbumPreReleases:false,includeAuthors:false,includeEpisodeContentRatingsV2:false}
      :{searchTerm:term,offset:0,limit:10,numberOfTopResults:8,includeAudiobooks:true,includeArtistHasConcertsField:false,includePreReleases:true,includeLocalConcertsField:false,includeAuthors:false})).then(response=>{
      const results=response?.data?.searchV2,list=spec?results?.[spec.field]:results;
      if(!list)throw new Error(response?.errors?.[0]?.message||'No search results');
      return list;
    });
  }
  // Results for this session: a query seen before (back, forward, the same query again) opens at once and is asked
  // again after five minutes. A kind's page keeps its first 30.
  function searchResults(term,kind='') {
    const key=searchKey(term,kind),hit=searchCache.get(key);
    if(hit&&Date.now()-hit.time<5*60e3)return hit.promise;
    const promise=searchPage(term,kind);
    searchCache.delete(key);searchCache.set(key,{promise,time:Date.now()});
    while(searchCache.size>30)searchCache.delete(searchCache.keys().next().value);
    promise.catch(()=>{if(searchCache.get(key)?.promise===promise)searchCache.delete(key);});
    return promise;
  }
  // Asked for before Enter: ~0.97s of a new search is Spotify's server (measured; drawing it takes ~70ms), so the query
  // starts once the field rests 300ms after typing, and when a suggested query in the live results is hovered or
  // picked with the arrows; the first covers load with it. Enter then mostly finds the results and covers ready.
  function warmCovers(results) {
    const first=(list,n)=>(list?.items||list?.itemsV2||[]).slice(0,n).map(item=>searchEntity(item?.item?.data||item?.data)?.art);
    for(const art of [...first(results.topResultsV2,8),...first(results.artists,6),...first(results.albumsV2,6)]){
      const src=artistImage(art);if(!src||seenArtwork.has(src))continue;
      const img=new Image();img.decoding='async';
      img.onload=()=>{seenArtwork.set(src,img);if(seenArtwork.size>200)seenArtwork.delete(seenArtwork.keys().next().value);};
      img.src=src;
    }
  }
  function prefetchSearch(term) {
    term=(term||'').trim();if(term.length<2||document.hidden||!canSearch(term))return;
    const hit=searchCache.get(term);if(hit&&Date.now()-hit.time<5*60e3)return;
    searchResults(term).then(warmCovers,()=>{});
  }
  let typedTimer=0,suggestedTimer=0;
  const inSearchField=target=>target?.tagName==='INPUT'&&!!target.closest('#global-nav-bar [role="search"]');
  const suggestedTerm=row=>{const href=row?.querySelector('a[href^="/search/"]')?.getAttribute('href')||'';try{return decodeURIComponent(href.slice(8).split('/')[0]);}catch{return '';}};
  const suggest=(term,wait)=>{clearTimeout(suggestedTimer);if(term)suggestedTimer=setTimeout(()=>prefetchSearch(term),wait);};
  document.addEventListener('input',event=>{if(!inSearchField(event.target))return;clearTimeout(typedTimer);typedTimer=setTimeout(()=>prefetchSearch(event.target.value),300);},true);
  document.addEventListener('pointerover',event=>{const row=event.target.closest?.('#search-dropdown [role="row"]');if(row)suggest(suggestedTerm(row),80);},{passive:true});
  // A heading's page is asked for while the pointer rests on the heading.
  let headingTimer=0;
  searchView.addEventListener('pointerover',event=>{
    const kind=event.target.closest?.('button.am-shelf-title')?.dataset.kind,search=searchRoute();clearTimeout(headingTimer);
    if(kind&&search&&canSearch(search.term,kind))headingTimer=setTimeout(()=>searchResults(search.term,kind).catch(()=>{}),80);
  },{passive:true});
  document.addEventListener('keydown',event=>{
    if((event.key==='ArrowDown'||event.key==='ArrowUp')&&inSearchField(event.target))setTimeout(()=>suggest(suggestedTerm(document.querySelector('#search-dropdown [role="row"][aria-selected="true"]')),150));
  },true);
  const artistNames=list=>(list?.items||[]).map(a=>a?.profile?.name).filter(Boolean).join(', ');
  const releaseKinds={SINGLE:'Single',EP:'EP',COMPILATION:T('Derleme','Compilation')};
  // What a result is, for its card: artwork, the kind and whom it is by, round for people.
  function searchEntity(data) {
    if(!data?.uri)return null;
    switch(data.__typename){
      case 'Track':return {art:data.albumOfTrack?.coverArt,kind:T('Şarkı','Song'),by:artistNames(data.artists),track:true};
      case 'Artist':return {art:data.visuals?.avatarImage,kind:T('Sanatçı','Artist'),round:true};
      case 'Album':return {art:data.coverArt,kind:releaseKinds[data.type]||T('Albüm','Album'),by:artistNames(data.artists)};
      case 'Playlist':return {art:data.images?.items?.[0],kind:T('Çalma Listesi','Playlist'),by:data.ownerV2?.data?.name};
      case 'Podcast':return {art:data.coverArt,kind:T('Podcast','Podcast'),by:data.publisher?.name};
      case 'Episode':return {art:data.coverArt||data.podcastV2?.data?.coverArt,kind:T('Bölüm','Episode'),by:data.podcastV2?.data?.name};
      case 'Audiobook':return {art:data.coverArt,kind:T('Sesli Kitap','Audiobook'),by:artistNames(data.authors)};
      case 'User':return {art:data.avatar,kind:T('Profil','Profile'),round:true};
      case 'Genre':return {art:data.image,kind:T('Kategori','Category')};
      default:return null;
    }
  }
  const searchName=data=>data.name||data.profile?.name||data.displayName||data.username||'';
  // Apple's top result: a 12pt-round plate, the artwork, title (with E) over "Kind · by", then "…" for a song or a
  // chevron for what opens a page. A song plays, anything else opens.
  function topResult(data) {
    const entity=searchEntity(data);if(!entity)return null;
    const play=()=>playArtist(data.uri);
    const items=entity.track?songItems(data,play,{artist:true}):()=>entityItems(data.uri);
    const card=el('div','am-top-result');card.dataset.uri=data.uri;card.draggable=true;
    const open=el('button','am-top-open');open.type='button';open.title=searchName(data);
    const art=el('span','am-top-art'+(entity.round?' am-round':''));art.append(lazyImage(artistImage(entity.art)));
    if(entity.track)art.insertAdjacentHTML('beforeend',svg('play'));
    const text=el('span','am-top-text'),name=el('span','am-top-name'),mark=explicitMark(data);
    name.append(el('span','am-top-title',searchName(data)));if(mark)name.append(mark);
    text.append(name,el('span','am-top-sub',[entity.kind,entity.by].filter(Boolean).join(' · ')));
    open.append(art,text);open.addEventListener('click',entity.track?play:()=>openUri(data.uri));
    card.append(open);
    if(entity.track){const more=button(T('Diğer seçenekler','More'),'more',()=>togglePopover(more,items),'am-top-more');card.append(more);}
    else open.insertAdjacentHTML('beforeend',svg('chevron'));
    card.addEventListener('contextmenu',event=>{event.preventDefault();event.stopPropagation();togglePopover({x:event.clientX,y:event.clientY},items);});
    return card;
  }
  // Shelf cards reuse the artist page's (releaseCard): squares, round for people.
  function searchCard(data,subtitle) {
    const entity=searchEntity(data);if(!entity)return null;
    return releaseCard({uri:data.uri,name:searchName(data),coverArt:entity.art},{subtitle:subtitle??entity.by,round:entity.round});
  }
  function closeSearch() {
    if(!document.body.classList.contains('am-search-results')&&!searchView.hasChildNodes())return;
    ++searchRequest;searchShown='';searchShownKind='';searchMore=null;document.body.classList.remove('am-search-results');
    searchView.replaceChildren();searchView.scrollTop=0;
  }
  const searchItems=list=>(list?.items||[]).map(item=>item?.item?.data||item?.data).filter(data=>data?.uri);
  const clock=ms=>{const s=Math.round((ms||0)/1000);return Math.floor(s/60)+':'+String(s%60).padStart(2,'0');};
  // A row of Apple's Songs table: the song (artwork, title, E) plays; the artist and album open; then time and "…".
  function songTableRow(song) {
    const play=()=>playArtist(song.uri),row=el('div','am-table-row');row.dataset.uri=song.uri;row.draggable=true;
    const main=el('button','am-table-song');main.type='button';main.title=song.name||'';main.addEventListener('click',play);
    const thumb=el('span','am-song-thumb');thumb.append(lazyImage(artistImage(song.albumOfTrack?.coverArt),'am-song-art'));thumb.insertAdjacentHTML('beforeend',svg('play'));
    const name=el('span','am-song-name'),mark=explicitMark(song);name.append(el('span','am-song-title',song.name||''));if(mark)name.append(mark);
    main.append(thumb,name);
    const link=(text,uri)=>{const cell=el('span','am-table-cell');if(!text)return cell;const open=el('button','am-table-link',text);open.type='button';open.title=text;open.addEventListener('click',()=>openUri(uri));cell.append(open);return cell;};
    const artists=link(artistNames(song.artists),song.artists?.items?.[0]?.uri),album=link(song.albumOfTrack?.name,song.albumOfTrack?.uri);
    const items=songItems(song,play,{artist:true}),more=button(T('Diğer seçenekler','More'),'more',()=>togglePopover(more,items),'am-song-more');
    row.append(main,artists,album,el('span','am-table-time',song.duration?.totalMilliseconds?clock(song.duration.totalMilliseconds):''),more);
    row.addEventListener('contextmenu',event=>{event.preventDefault();event.stopPropagation();togglePopover({x:event.clientX,y:event.clientY},items);});
    return row;
  }
  const searchKindItem=(kind,data)=>kind==='tracks'?songTableRow(data):searchCard(data,kind==='users'||kind==='artists'?'':undefined);
  // A kind's page: its title, then the table or the grid; the next 30 come as the page nears its end.
  function searchKindPage(list,{term,kind}) {
    const spec=searchKinds[kind],page=document.createDocumentFragment(),items=searchItems(list);
    page.append(el('h1','am-search-heading',spec.title));
    if(!items.length){page.append(el('p','am-search-status',T('"'+term+'" için sonuç yok.','No results for "'+term+'".')));return page;}
    let box;
    if(kind==='tracks'){
      box=el('div','am-song-table');
      const head=el('div','am-table-head');head.setAttribute('aria-hidden','true');
      head.append(el('span','',T('Şarkı','Song')),el('span','',T('Sanatçı','Artist')),el('span','',T('Albüm','Album')),el('span','am-table-time',T('Süre','Time')),el('span',''));
      box.append(head);
    }else box=el('div','am-search-grid'+(kind==='artists'||kind==='users'?' am-search-round':''));
    for(const data of items){const node=searchKindItem(kind,data);if(node)box.append(node);}
    page.append(box);
    const next=list.pagingInfo?.nextOffset;
    searchMore=next!=null&&next>0?{term,kind,offset:next,box,loading:false}:null;
    return page;
  }
  async function searchMorePage() {
    const more=searchMore;if(!more||more.loading||document.hidden)return;
    more.loading=true;const request=searchRequest;
    let list;try{list=await searchPage(more.term,more.kind,more.offset);}catch{if(searchMore===more)searchMore=null;return;}
    if(request!==searchRequest||searchMore!==more)return;
    const seen=new Set([...more.box.querySelectorAll('[data-uri]')].map(node=>node.dataset.uri));
    for(const data of searchItems(list))if(!seen.has(data.uri)){const node=searchKindItem(more.kind,data);if(node)more.box.append(node);}
    const next=list.pagingInfo?.nextOffset;
    if(next!=null&&next>more.offset){more.offset=next;more.loading=false;nearSearchEnd();}else searchMore=null;
  }
  const nearSearchEnd=()=>{if(searchMore&&searchView.scrollTop+searchView.clientHeight>searchView.scrollHeight-800)searchMorePage();};
  searchView.addEventListener('scroll',nearSearchEnd,{passive:true});
  async function renderSearch({segment,term,kind=''}) {
    const request=++searchRequest,key=searchKey(term,kind);
    currentMode='search';++libraryRequest;clearLibrary();closeArtist();
    document.body.classList.remove('am-library-open','am-tinted');document.body.classList.add('am-search-open','am-search-results');updateNav();
    // A new query keeps the results on screen until its own arrive, as Apple's does; the first one says it is loading.
    // A heading's page shows its title at once.
    if(kind&&searchShown!==key){searchMore=null;searchView.replaceChildren(el('h1','am-search-heading',searchKinds[kind].title),el('p','am-search-status',T('Aranıyor…','Searching…')));searchView.scrollTop=0;searchShown='';}
    else if(!kind&&searchShownKind){searchMore=null;searchView.replaceChildren();searchShown='';}
    searchShownKind=kind;
    if(!searchView.hasChildNodes())searchView.append(el('p','am-search-status',T('Aranıyor…','Searching…')));
    let results;
    try{results=await searchResults(term,kind);}catch(e){
      if(request!==searchRequest)return;
      console.warn('[AppleMusicMac] Search view, using Spotify page',e);
      if(!e?.retry)nativeSearches.add(key);closeSearch();currentMode='native';return;
    }
    if(request!==searchRequest)return;
    if(kind){
      if(searchShown===key)return;
      searchView.replaceChildren(searchKindPage(results,{term,kind}));searchView.scrollTop=0;searchShown=key;
      requestAnimationFrame(nearSearchEnd);return;
    }
    const datas=searchItems,page=document.createDocumentFragment();
    const shelf=(title,items,render,kind,cls)=>{
      const node=artistShelf(title,items,render,{link:kind&&'/search/'+segment+'/'+kind,cls});
      if(node&&searchKinds[kind])node.querySelector('button.am-shelf-title').dataset.kind=kind;
      return node;
    };
    const top=(results.topResultsV2?.itemsV2||[]).map(item=>item?.item?.data).map(topResult).filter(Boolean);
    if(top.length){
      const section=el('section','am-shelf am-search-top'),grid=el('div','am-top-grid');
      section.append(el('h2','am-shelf-title',T('En İyi Sonuçlar','Top Results')));grid.append(...top);section.append(grid);page.append(section);
    }
    const tracks=datas(results.tracksV2);
    const shelves=[
      shelf(T('Sanatçılar','Artists'),datas(results.artists),data=>searchCard(data),'artists','am-shelf-artists'),
      shelf(T('Albümler','Albums'),datas(results.albumsV2),data=>searchCard(data),'albums'),
      tracks.length?shelf(T('Şarkılar','Songs'),[tracks],list=>{
        const grid=el('div','am-song-grid');
        for(const song of list)grid.append(songRow(song,()=>playArtist(song.uri),artistNames(song.artists),{artist:true}));
        return grid;
      },'tracks','am-shelf-songs'):null,
      shelf(T('Çalma Listeleri','Playlists'),datas(results.playlists),data=>searchCard(data),'playlists'),
      shelf(T('Podcast\'ler ve Programlar','Podcasts & Shows'),datas(results.podcasts),data=>searchCard(data),'podcastAndEpisodes'),
      shelf(T('Bölümler','Episodes'),datas(results.episodes),data=>searchCard(data),'podcastAndEpisodes'),
      shelf(T('Sesli Kitaplar','Audiobooks'),datas(results.audiobooks),data=>searchCard(data)),
      shelf(T('Profiller','Profiles'),datas(results.users),data=>searchCard(data,''),'users','am-shelf-artists'),
      shelf(T('Türler ve Ruh Halleri','Genres & Moods'),datas(results.genres),data=>searchCard(data,''),'genres'),
    ];
    for(const node of shelves)if(node)page.append(node);
    if(!page.childNodes.length)page.append(el('p','am-search-status',T('"'+term+'" için sonuç yok.','No results for "'+term+'".')));
    const same=searchShown===key;
    searchView.replaceChildren(page);if(!same)searchView.scrollTop=0;searchShown=key;
  }
  H.listen(() => {
    syncSpicyControls();syncEntityPlaying();
    // A new page renders after the route change; mark its top before the title bar can show.
    document.body.classList.add('am-entity-top');clearTimeout(entityTimer);entityTimer=setTimeout(syncEntityBar,600);
    document.body.classList.add('am-ready');
    document.body.classList.remove('am-account-open');
    const query=new URLSearchParams(H.location.search);
    const kind=query.get('am-library');
    if(libraryLabels[kind]){closeArtist();closeSearch();renderLibrary(kind,query.get('am-folder')||'');return;}
    const artistId=/^\/artist\/([A-Za-z0-9]+)\/?$/.exec(routePath())?.[1];
    if(artistId&&!nativeArtists.has(artistId)&&gql()&&S.GraphQL?.Definitions?.queryArtistOverview){closeSearch();renderArtist(artistId);return;}
    const search=searchRoute();
    if(search&&canSearch(search.term,search.kind)){renderSearch(search);return;}
    const closeLibrary=()=>{++libraryRequest;clearLibrary();document.body.classList.remove('am-library-open');},body=document.body.classList;
    if(artistId){closeArtist();closeLibrary();closeSearch();}
    else if(body.contains('am-search-results'))revealNative(closeSearch,()=>searchRequest);
    else if(body.contains('am-artist-open')){closeArtistInfo();revealNative(closeArtist,()=>artistRequest);}
    else if(body.contains('am-library-open'))revealNative(closeLibrary,()=>libraryRequest,routePath()==='/');
    currentMode='native';
    document.body.classList.toggle('am-search-open',routePath().startsWith('/search'));updateNav();watchHeader();syncBrowse();
  });
  // Spotify's live search results close on a press or a focus outside the search, but ignore both while a result's menu
  // is open. "Go to album" to a page Spotify has cached focuses the page before that menu has gone (~210 vs ~300ms,
  // measured), and the closing menu then hands focus back to the results, so they stayed open over the album. A route
  // change from a menu over the results closes them, with a press outside, once the menu has gone; focus in the field
  // keeps them.
  H.listen(()=>{
    const search=document.querySelector('#global-nav-bar [role="search"]'),menu='[data-tippy-root] [role="menu"]';
    if(!search?.querySelector('#search-dropdown')||!document.querySelector(menu)||search.contains(document.activeElement))return;
    const start=performance.now(),again=()=>{
      if(document.querySelector(menu)&&performance.now()-start<1500){requestAnimationFrame(again);return;}
      if(search.isConnected&&search.querySelector('#search-dropdown')&&!search.querySelector('input')?.matches(':focus'))document.body.dispatchEvent(new MouseEvent('mousedown',{bubbles:true}));
    };
    requestAnimationFrame(again);
  });
  // Home as Apple Music's (issue #84): square cards without a plate, play and "…" on the artwork, bold shelf titles
  // without "Show all" (homeStyle, body.am-home-apple). The cards stay Spotify's; "…" opens Spotify's own card menu.
  defineSetting({key:'homeStyle',group:'home',label:T('Kartlar','Cards'),type:'choice',default:'apple',style:'segmented',which:true,context:['home'],
    options:[['apple','Apple Music'],['spotify','Spotify']],note:T('Ana Sayfa’daki ve aramadaki raflar.','The shelves on Home and in search.'),
    apply:v=>document.body.classList.toggle('am-home-apple',v==='apple')});
  defineSetting({key:'homeShortcuts',group:'home',rank:0,label:T('Üstteki kısayollar','Shortcuts at the top'),type:'toggle',default:true,context:['home'],
    apply:v=>document.body.classList.toggle('am-home-no-shortcuts',!v)});
  // What's New (#128): Spotify's feed (/content-feed) is a column of wide rows; the reporter's reference is a grid of frosted
  // cards (cover, "Album • 2026", title, subtitle, a round "+"). The rows stay Spotify's (user.css lays them out as cards) and
  // the Music / Podcasts chips give way to a pop-up button like the library's sort, which only clicks the chips.
  let feedFilter=null,feedLabels=null,feedTimer=0;
  const feedChips=()=>[...document.querySelectorAll('.am-native-main [data-encore-id="chip"][role="checkbox"]')];
  defineSetting({key:'feedStyle',group:'home',label:T('Yenilikler','What’s New'),type:'choice',default:'apple',style:'segmented',which:true,
    options:[['apple','Apple Music'],['spotify','Spotify']],apply:()=>syncFeed()});
  function syncFeed(tries=0) {
    clearTimeout(feedTimer);
    const on=settings.feedStyle==='apple'&&routePath()==='/content-feed';
    document.body.classList.toggle('am-feed',on);
    if(!on){feedFilter?.node.remove();return;}
    // The page renders after the route changes; its chips are waited for a few seconds at most.
    const chips=feedChips(),row=chips[0]?.closest('[role="listbox"]')?.parentElement?.parentElement;
    if(!row){if(tries<30)feedTimer=setTimeout(()=>syncFeed(tries+1),150);return;}
    if(feedFilter?.node.isConnected&&feedFilter.node.nextElementSibling===row){feedFilter.sync();return;}
    // Spotify hides the other chip while one is on, so the labels are read once, from the first time both show.
    if(!feedLabels&&chips.length>1)feedLabels={music:chips[0].textContent.trim(),podcasts:chips[1].textContent.trim()};
    if(!feedLabels){if(tries<30)feedTimer=setTimeout(()=>syncFeed(tries+1),150);return;}
    const now=()=>{const on=feedChips().find(c=>c.getAttribute('aria-checked')==='true')?.textContent.trim();return on===feedLabels.music?'music':on===feedLabels.podcasts?'podcasts':'all';};
    feedFilter?.node.remove();
    feedFilter=popupButton('am-library-sort am-feed-filter',[['all',T('Tümü','All')],['music',feedLabels.music],['podcasts',feedLabels.podcasts]],now,value=>{
      const on=feedChips().find(c=>c.getAttribute('aria-checked')==='true'),want=value==='all'?'':feedLabels[value];
      if(on&&on.textContent.trim()!==want)on.click();
      const pick=()=>feedChips().find(c=>c.textContent.trim()===want&&c.getAttribute('aria-checked')!=='true')?.click();
      if(want)on?setTimeout(pick,80):pick();
      setTimeout(()=>feedFilter?.sync(),400);
    },T('Göster','Show'));
    row.before(feedFilter.node);
  }
  H.listen(()=>syncFeed());syncFeed();
  // Also run once here: it draws search results when Spotify starts on them.
  defineSetting({key:'searchStyle',group:'home',label:T('Arama sonuçları','Search results'),type:'choice',default:'apple',style:'segmented',which:true,
    options:[['apple','Apple Music'],['spotify','Spotify']],note:T('Apple Music: bölümler halinde. Spotify: sekmeli liste.','Apple Music: in sections. Spotify: a tabbed list.'),
    apply:()=>{const search=searchRoute();if(!search)return;if(canSearch(search.term,search.kind))renderSearch(search);else if(document.body.classList.contains('am-search-results')){closeSearch();currentMode='native';}}});
  // One "…" per card, added the first time the card is hovered; a shortcut at the top gets one at its end, as a row of
  // Apple's lists (#125). Spotify's menu opens from the shortcut's click layer.
  document.addEventListener('mouseover',event=>{
    const shortcut=settings.homeStyle==='apple'?event.target.closest?.('.am-native-main [data-am-shortcut]'):null;
    if(shortcut){
      if(shortcut.querySelector(':scope > .am-card-more'))return;
      const more=button(T('Diğer','More'),'more',e=>{
        e.preventDefault();e.stopPropagation();
        const r=more.getBoundingClientRect();
        more.parentElement?.querySelector('[data-testid="shortcut-background"]')?.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true,button:2,buttons:2,clientX:r.left+r.width/2,clientY:r.bottom+4}));
      },'am-card-more am-shortcut-more');
      shortcut.append(more);return;
    }
    // The pointer is over the card's click layer, which covers the card beside its artwork. "New release from …" (#199)
    // is a promotion card (a Box link), drawn as Music's Latest Release with "…" on its artwork too.
    const card=settings.homeStyle==='apple'?event.target.closest?.('.am-native-main [data-encore-id="card"]:not([aria-labelledby*=":artist:"],[aria-labelledby*=":user:"],:has(.main-cardImage-circular)),.am-native-main a[data-encore-id="box"]:has(> div > div > #promotion-default-native-title)'):null;
    const box=card?.querySelector('img')?.parentElement?.parentElement;
    if(!box||box.querySelector(':scope > .am-card-more'))return;
    const more=button(T('Diğer','More'),'more',e=>{
      e.preventDefault();e.stopPropagation();
      const r=more.getBoundingClientRect();
      more.closest('[data-encore-id="card"],a[data-encore-id="box"]')?.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true,button:2,buttons:2,clientX:r.left+r.width/2,clientY:r.bottom+4}));
    },'am-card-more');
    box.append(more);
  });
  // Spotify's mixes (Daily Mix, "… Mix", radios, This Is, Discover Weekly) have their name drawn into the image. The
  // image's URL names the photo it was made from (a Daily Mix its image id, the others an artist or a track), so the
  // cover is drawn again as Apple's (settings.mixCovers): a colour band with the name over the photo (Essentials), a
  // gradient with the name (personal mixes), the photo in a circle (stations) or the photo alone. Mood mixes and
  // Discover Weekly have no photo and get the gradient. The image keeps its src; its parent gets .am-mix and the
  // custom properties user.css draws from. Images are caught as they load (a capture listener), and a mix seen before as
  // soon as its image is added (the main view's observer, tagLegacyDom's).
  const mixImages='img[src^="https://pickasso.spotifycdn.com/"],img[src^="https://seed-mix-image.spotifycdn.com/"],img[src^="https://daylist.spotifycdn.com/"],img[src^="https://i.scdn.co/image/ab67706f"]';
  const mixUrl=/^https:\/\/(?:pickasso\.spotifycdn\.com\/image\/[^/]+\/dt\/v1\/img\/([^?#]+)|seed-mix-image\.spotifycdn\.com\/|daylist\.spotifycdn\.com\/)/;
  function mixSource(url) {
    if(editorialCover.test(url)){const known=thisIsSources.get(url);return known&&!(known instanceof Promise)?known:{};}
    const path=(mixUrl.exec(url)?.[1]||'').split('/');
    if(path[0]==='daily'&&/^ab67[0-9a-f]{20,}$/.test(path[2]||''))return {photo:'https://i.scdn.co/image/'+path[2]};
    const id=path.find(p=>/^[A-Za-z0-9]{22}$/.test(p));
    return !id?{}:path[0]==='radio'&&path[1]==='track'?{track:id}:{artist:id,radio:path[0]==='radio'};
  }
  // "This Is" playlists whose cover Spotify's editors uploaded (i.scdn.co ab67706f…: the big artists', Ariana Grande,
  // SZA, Drake) name no artist in the URL, so they kept Spotify's cover while generated ones (pickasso thisisv3…) were
  // redrawn (#228). A Spotify-owned playlist named "This Is …" is looked up once: its most frequent artist is the
  // cover's photo, as thisisv3's names its artist. The cover is then kept with the others by the image's URL; another
  // playlist with an uploaded cover (yours, "This Is Me") is left alone.
  const editorialCover=/^https:\/\/i\.scdn\.co\/image\/ab67706f[0-9a-f]+$/,thisIsSources=new Map();
  function playlistOf(img) {
    const own=img.closest('.am-card[data-uri^="spotify:playlist:"]');if(own)return own.dataset.uri;
    const card=/spotify:playlist:[A-Za-z0-9]+/.exec(img.closest('[data-encore-id="card"]')?.getAttribute('aria-labelledby')||'');if(card)return card[0];
    if(img.closest('[data-testid="playlist-page"]')){const id=/^\/playlist\/([A-Za-z0-9]+)/.exec(routePath())?.[1];if(id)return 'spotify:playlist:'+id;}
    for(let node=img.parentElement,i=0;node&&i<5;node=node.parentElement,i++){const id=/\/playlist\/([A-Za-z0-9]+)/.exec(node.querySelector('a[href*="/playlist/"]')?.getAttribute('href')||'')?.[1];if(id)return 'spotify:playlist:'+id;}
    return '';
  }
  // The source of an uploaded cover: {} once its cover is known, {artist} once looked up, null if it isn't a This Is,
  // undefined while it is looked up (the image is marked again then).
  function thisIsSource(img,url) {
    if(!editorialCover.test(url)||!/^This Is \S/.test(mixName(img)))return null;
    if(mixCovers.has(url))return {};
    const known=thisIsSources.get(url);if(known!==undefined)return known instanceof Promise?undefined:known;
    const uri=playlistOf(img);if(!uri)return null;
    const job=(async()=>{try{
      const api=S.Platform.PlaylistAPI,[meta,list]=await Promise.all([api.getMetadata(uri),api.getContents(uri,{limit:50})]);
      if(meta?.owner?.uri!=='spotify:user:spotify')return null;
      const count=new Map();for(const item of list?.items||[])for(const a of item?.artists||[])if(/^spotify:artist:/.test(a?.uri||''))count.set(a.uri,(count.get(a.uri)||0)+1);
      const top=[...count].sort((a,b)=>b[1]-a[1])[0]?.[0];return top?{artist:top.split(':')[2]}:null;
    }catch{return null;}})();
    thisIsSources.set(url,job);
    job.then(source=>{thisIsSources.set(url,source);if(source&&img.isConnected&&img.getAttribute('src')===url)markMix(img);});
  }
  // Covers worked out before (photo and colour by image URL), so a mix seen before draws at once. The newest 200 are kept.
  const mixCovers=new Map(),mixJobs=new Map(),mixTried=new Set();
  try{for(const [url,cover] of JSON.parse(localStorage.getItem('mcloud:mix-covers')||'[]'))if(typeof cover?.color==='string')mixCovers.set(url,cover);}catch{}
  function mixCover(url) {
    if(mixJobs.has(url))return mixJobs.get(url);
    const job=(async()=>{
      const source=mixSource(url),request=gql(),D=request&&S.GraphQL?.Definitions;let photo=source.photo||'';
      let related;
      try{
        // An artist's station also shows two of its similar artists, as Apple's "… & Similar Artists" (#219): from the
        // artist overview the artist page uses (Spotify's API, cached), their avatars from Spotify's image CDN.
        if(source.radio&&mixStyle(url)==='station'&&D?.queryArtistOverview){
          mixTried.add(url);
          const artist=await artistOverview(source.artist).catch(()=>null);
          if(artist){photo=artistImage(artist.visuals?.avatarImage);related=(artist.relatedContent?.relatedArtists?.items||[]).map(a=>artistImage(a?.visuals?.avatarImage)).filter(Boolean).slice(0,2);}
        }
        // A song's station ("Pop Sound Radio") is drawn as Spotify's own: the song's cover between two artists like its
        // first artist (#229), from the track entity, which carries that artist's related artists.
        else if(source.track&&mixStyle(url)==='station'&&D?.getTrack){
          mixTried.add(url);
          const track=(await request(D.getTrack,{uri:'spotify:track:'+source.track}).catch(()=>null))?.data?.trackUnion;
          if(track){photo=spotifyImage(bySize(track.albumOfTrack?.coverArt).at(-1)?.url||'');related=(track.firstArtist?.items?.[0]?.relatedContent?.relatedArtists?.items||[]).map(a=>artistImage(a?.visuals?.avatarImage)).filter(Boolean).slice(0,2);}
        }
        if(!photo&&source.artist&&D?.fetchExtractedColorAndImageForArtistEntity)photo=spotifyImage(bySize((await request(D.fetchExtractedColorAndImageForArtistEntity,{uri:'spotify:artist:'+source.artist}))?.data?.artistUnion?.visuals?.avatarImage).at(-1)?.url||'');
        if(!photo&&source.track&&D?.fetchExtractedColorAndImageForTrackEntity)photo=spotifyImage(bySize((await request(D.fetchExtractedColorAndImageForTrackEntity,{uri:'spotify:track:'+source.track}))?.data?.trackUnion?.albumOfTrack?.coverArt).at(-1)?.url||'');
      }catch{}
      const color=await artworkColor(photo||url);
      mixJobs.delete(url);if(!color)return null;
      const cover={photo,color,...related&&{related}};mixCovers.delete(url);mixCovers.set(url,cover);
      while(mixCovers.size>200)mixCovers.delete(mixCovers.keys().next().value);
      try{localStorage.setItem('mcloud:mix-covers',JSON.stringify([...mixCovers]));}catch{}
      return cover;
    })();
    mixJobs.set(url,job);return job;
  }
  function drawMix(box,cover) {
    const [h,s,l]=hexToHsl(cover.color)||[0,0,.4],hue=Math.round(h),sat=Math.round(Math.min(.7,s)*100),style=box.style;
    // Apple's bands are the photo's colour made light and soft, with black text.
    const band=Math.min(.78,Math.max(.6,l+.25));
    style.setProperty('--am-mix-photo',cover.photo?`url("${cover.photo}")`:'none');
    style.setProperty('--am-mix-band',`hsl(${hue} ${Math.round(Math.min(.55,s)*100)}% ${Math.round(band*100)}%)`);
    const mid=Math.min(.6,Math.max(.4,l));
    style.setProperty('--am-mix-from',`hsl(${hue} ${sat}% ${Math.round((mid+.12)*100)}%)`);
    style.setProperty('--am-mix-to',`hsl(${(hue+330)%360} ${Math.min(90,sat+10)}% ${Math.round((mid-.14)*100)}%)`);
    const trio=cover.related?.length===2&&!!cover.photo;box.classList.toggle('am-mix-trio',trio);
    if(trio)cover.related.forEach((src,i)=>style.setProperty('--am-mix-photo'+(i+2),`url("${src}")`));
    // Apple's station covers run from the colour at 20% lightness at the top to 49% at the bottom, at its own saturation.
    if(trio){const full=Math.round(s*100);style.setProperty('--am-mix-top',`hsl(${hue} ${full}% 20%)`);style.setProperty('--am-mix-bottom',`hsl(${hue} ${full}% 49%)`);}
    box.classList.toggle('am-mix-plain',!cover.photo);box.classList.add('am-mix-ready');
  }
  // A station cover drawn before its similar artists were looked up (or before #219 and #229) is drawn at once, then once
  // more with them; a lookup that failed is tried again next session.
  const mixStale=(url,cover)=>!cover.related&&!mixTried.has(url)&&mixStyle(url)==='station'&&/\/img\/radio\/(?:artist|track)\//.test(url);
  // The name drawn into the band: a card's title, a playlist page's h1, else the nearest link with text around the image
  // (Home's big "Made for you" cards and the shortcuts at the top have neither; their band was drawn empty, #194).
  // "This Is …" as Apple names the same playlists, "… Essentials" (#228), on the cover only: the name drawn into its
  // band, which a long artist's name crowded in two lines. The playlist's own title stays Spotify's.
  function coverName(name){return settings.thisIsName==='essentials'?name.replace(/^This Is (\S.*)$/,'$1 Essentials'):name;}
  defineSetting({key:'thisIsName',group:'home',rank:1.1,label:T('This Is kapakları','This Is covers'),type:'choice',default:'thisis',
    options:[['thisis','This Is …'],['essentials','… Essentials']],note:T('Kapağa yazılan ad; listenin adı aynı kalır.','The name on the cover; the playlist keeps its title.'),dim:()=>settings.mixCovers==='spotify',
    apply:()=>{for(const img of document.querySelectorAll(mixImages))markMix(img);for(const box of document.querySelectorAll('.am-photo-art'))delete box.dataset.amMixSrc;syncPhotoArt();}});
  // Apple's editorial covers let their name glide up and back in the band (#228). Here only where one cover is in view
  // and looked at: a playlist page's own cover, and a card under the pointer (user.css, body.am-mix-motion); never with
  // Reduce motion.
  defineSetting({key:'mixMotion',group:'home',rank:1.2,label:T('Kapak adı hareketli','Moving cover name'),type:'toggle',default:true,dim:()=>settings.mixCovers==='spotify',
    note:T('Liste sayfasında ve üzerine gelinen kartta.','On a playlist page and the card under the pointer.'),apply:v=>document.body.classList.toggle('am-mix-motion',v)});
  document.body.classList.toggle('am-mix-motion',settings.mixMotion!==false);
  function mixName(img) {
    const own=img.closest('.am-card,.am-top-open'),row=!own&&img.closest('#search-dropdown [role="row"]');
    if(own||row)return (own?own.title:row.querySelector('[id$="-title"]')?.textContent)?.trim()||'';
    // A list row (Recents, #263) names itself in its title; the only link in it is the owner's.
    const listRow=img.closest('[data-encore-id="listRow"]');if(listRow)return listRow.querySelector('[data-encore-id="listRowTitle"]')?.textContent.trim()||'';
    const card=img.closest('[data-encore-id="card"]'),page=!card&&img.closest('[data-testid="playlist-page"]');
    if(card||page)return (card?card.querySelector('[data-encore-id="cardTitle"]'):page.querySelector('h1'))?.textContent.trim()||'';
    for(let node=img.parentElement,i=0;node&&i<5;node=node.parentElement,i++)for(const a of node.querySelectorAll('a[href]')){const text=(a.title||a.textContent).trim();if(text)return text;}
    return '';
  }
  // Apple's own pairing: radios as its stations (the photo in a circle), the other mixes as Essentials (the band).
  // Where covers are redrawn: Spotify's pages and search suggestions (#218), and the theme's own search and artist pages.
  const mixPlaces='.am-native-main,#search-dropdown [role="row"],#am-search :is(.am-card-art,.am-top-art),#am-artist .am-card-art';
  const mixStyle=url=>settings.mixCovers!=='apple'?settings.mixCovers:/\/img\/radio\//.test(url)?'station':'band';
  function markMix(img,radius) {
    // A card's image sits absolute in its square box (main-card-imageContainer, or the card's own image area); a page
    // header's directly in its parent, as do the search suggestions' thumbnails (#218) and the theme's own cards.
    const box=img.closest('[data-encore-id="card"]')?img.parentElement?.parentElement:img.parentElement,url=img.getAttribute('src')||'';if(!box||!img.closest(mixPlaces))return;
    const uploaded=settings.mixCovers!=='spotify'&&!mixUrl.test(url)?thisIsSource(img,url):null;if(uploaded===undefined)return;
    if(!mixUrl.test(url)&&!uploaded||settings.mixCovers==='spotify'){if(box.classList.contains('am-mix'))box.classList.remove('am-mix','am-mix-ready','am-mix-plain','am-mix-trio');delete box.dataset.amMixSrc;return;}
    box.dataset.amMixStyle=mixStyle(url);
    const name=coverName(mixName(img));if(box.dataset.amMix!==name)box.dataset.amMix=name;
    if(box.dataset.amMixSrc===url&&box.classList.contains('am-mix-ready'))return;
    box.dataset.amMixSrc=url;box.classList.add('am-mix');
    // The corners are the image's, else its box's (the suggestions' and the theme's own artwork round the box).
    const corner=radius??getComputedStyle(img).borderRadius;box.style.setProperty('--am-mix-radius',parseFloat(corner)?corner:getComputedStyle(box).borderRadius);
    const known=mixCovers.get(url);
    // A lookup already under way (the same station on another card) is waited for too.
    if(known){drawMix(box,known);if(!mixStale(url,known)&&!mixJobs.has(url))return;}
    else box.classList.remove('am-mix-ready');
    mixCover(url).then(cover=>{if(cover&&box.dataset.amMixSrc===url&&img.getAttribute('src')===url)drawMix(box,cover);});
  }
  document.addEventListener('load',event=>{if(event.target.tagName==='IMG'&&(settings.mixCovers!=='spotify'||event.target.closest('.am-mix')))markMix(event.target);},true);
  // An artist whose picture is Spotify's own placeholder (a flat grey square with a thin person-and-note glyph; Viktor
  // Tsoi's on Home) has no photo either, so it gets Apple's microphone too (#127). Each picture is read once, at 16x16,
  // from Spotify's CDN; measured: the placeholder's ground is 26 with no colour and its glyph lifts only ~4% of the
  // pixels, while no real cover or portrait on Home came close. The artwork's box is marked data-am-no-photo.
  function isPlaceholderArt(src) {
    if(!placeholderArt.has(src))placeholderArt.set(src,new Promise(resolve=>{
      const img=new Image();img.crossOrigin='anonymous';img.decoding='async';img.onerror=()=>resolve(false);
      img.onload=()=>{try{
        const canvas=document.createElement('canvas');canvas.width=canvas.height=16;const context=canvas.getContext('2d',{willReadFrequently:true});
        context.drawImage(img,0,0,16,16);const p=context.getImageData(0,0,16,16).data,grey=[];let chroma=0;
        for(let i=0;i<p.length;i+=4){grey.push(.2126*p[i]+.7152*p[i+1]+.0722*p[i+2]);chroma=Math.max(chroma,Math.max(p[i],p[i+1],p[i+2])-Math.min(p[i],p[i+1],p[i+2]));}
        const sorted=grey.slice().sort((a,b)=>a-b),ground=sorted[128],off=grey.filter(g=>Math.abs(g-ground)>14).length/grey.length;
        resolve(ground<60&&chroma<=8&&sorted[0]>=ground-6&&sorted[255]<=ground+80&&off>.01&&off<.15);
      }catch{resolve(false);}};
      img.src=src;
    }));
    return placeholderArt.get(src);
  }
  document.addEventListener('load',event=>{
    const img=event.target;if(img.tagName!=='IMG')return;
    const box=img.closest('.am-native-main [data-encore-id="card"][aria-labelledby*=":artist:"],.am-card-round[data-uri^="spotify:artist:"] .am-card-art,.am-artist-art,.am-native-main [draggable="true"] > a[href*="/artist/"]:first-child > div > div,#search-dropdown [role="row"]:has([id$="-title"] a[href*="/artist/"]) div:has(> img)');
    const src=img.currentSrc||img.src;if(!box||!/^https:\/\/(i\.scdn\.co|[a-z0-9-]+\.spotifycdn\.com)\//.test(src))return;
    isPlaceholderArt(src).then(flat=>{if(img.isConnected&&(img.currentSrc||img.src)===src)box.toggleAttribute('data-am-no-photo',flat);});
  },true);
  mixReady=true;
  defineSetting({key:'mixCovers',group:'home',rank:1,label:T('Mix kapakları','Mix covers'),type:'choice',default:'apple',context:['home'],
    options:[['apple',T('Apple Music gibi','As Apple Music')],['band',T('Şerit (Essentials)','Band (Essentials)')],['gradient',T('Renk geçişi (kişisel mix)','Gradient (personal mix)')],['station',T('Yuvarlak fotoğraf (istasyon)','Round photo (station)')],['photo',T('Yalnız fotoğraf','Photo only')],['spotify','Spotify']],
    note:T('Daily Mix, … Mix, radyo ve This Is.','Daily Mix, … Mix, radio and This Is.'),
    apply:()=>{document.body.classList.toggle('am-mix-titles',settings.mixCovers!=='spotify');for(const img of document.querySelectorAll(mixImages))markMix(img);for(const box of document.querySelectorAll('.am-photo-art'))delete box.dataset.amMixSrc;syncPhotoArt();}});
  // Song previews: Spotify's watch feed ("Explore" on album, playlist and artist pages, Home's preview shelf) opens as
  // an overlay in .Root, a card with the song's info, a column of canvas cards and a column of buttons. The theme marks
  // the overlay (data-am-preview) and user.css restyles it as an Apple sheet (it has no Apple counterpart, so it follows
  // the issue's reference loosely); the sidebar and player dim with it. Its background is a choice: the current song's
  // cover blurred (as in the reference), the sheets' glass, or Spotify's colour from the cover. The cover is read from
  // the info column, or from the canvas card nearest the middle when the song shows none. Spotify keeps the same nodes
  // from song to song, so only image sources and the scrolled list are watched, never its progress bar.
  // Browse all (Search's category tiles, what the sidebar's Browse opens) is Apple Music's Browse Categories in user.css.
  // Browse all's pictures as Apple's duotones. Measured on Apple Music's tiles (macOS 27, focused, identical in light
  // and dark): each pixel is the tile's colour times the photo's grey (the three channels scale alike), so the photo's
  // whites are the tile colour and its blacks near black (5-25% of it). Apple's cut-outs are mostly bright: a tile
  // averages 0.79-0.96 of its colour's luminance, median 1. Spotify's covers are darker and carry big titles, so their
  // grey is stretched (2nd to 98th percentile; a flat picture is left as it is), lifted by the gamma that brings the
  // tile's mean to 0.85, and its contrast softened so the darkest part is 25% of the colour (titles recede). The
  // highlights stay exactly the tile colour. Drawn once per cover and colour into a blob at the tile's device size,
  // shown while the tile is near the viewport and released (revoked) when it leaves; nothing is filtered or blended
  // while scrolling.
  const duoCache=new Map(),duoTiles=new Map();let duoGrid=null,duoTimer=0;
  const duoAdded=new MutationObserver(()=>syncBrowse());
  const duoObserver=typeof IntersectionObserver==='function'?new IntersectionObserver(entries=>{for(const e of entries)e.isIntersecting&&!document.hidden?duoShow(e.target):duoHide(e.target);},{rootMargin:'300px 0px'}):null;
  duoReady=true;
  function duoKey(tile){const img=tile.querySelector(':scope > img[src]');return img&&{src:img.currentSrc||img.src,color:getComputedStyle(tile).backgroundColor};}
  // Apple's tile colours are brighter and more vivid than Spotify's (OKLCH lightness 0.53-0.79, chroma 0.10-0.22 against
  // Spotify's 0.33-0.60 and 0.05-0.24). The colour keeps its hue and is pushed to chroma 0.26 inside sRGB (by eye, a
  // little past Apple), lightened towards 0.58 only as far as that chroma still fits. Greys stay grey.
  function duoColor(rgb) {
    const lin=v=>(v/=255)<=.04045?v/12.92:((v+.055)/1.055)**2.4,enc=v=>255*(v<=.0031308?v*12.92:1.055*v**(1/2.4)-.055);
    const [r,g,b]=rgb.map(lin),l=Math.cbrt(.4122214708*r+.5363325363*g+.0514459929*b),m=Math.cbrt(.2119034982*r+.6806995451*g+.1073969566*b),s=Math.cbrt(.0883024619*r+.2817188376*g+.6299787005*b);
    const L=.2104542553*l+.793617785*m-.0040720468*s,A=1.9779984951*l-2.428592205*m+.4505937099*s,B=.0259040371*l+.7827717662*m-.808675766*s,C=Math.hypot(A,B);
    if(C<.03)return rgb;
    const out=(L,c)=>{const a=A/C*c,bb=B/C*c,l=(L+.3963377774*a+.2158037573*bb)**3,m=(L-.1055613458*a-.0638541728*bb)**3,s=(L-.0894841775*a-1.291485548*bb)**3;
      return [4.0767416621*l-3.3077115913*m+.2309699292*s,-1.2684380046*l+2.6097574011*m-.3413193965*s,-.0041960863*l-.7034186147*m+1.707614701*s];};
    const want=Math.max(C,.26),fits=(L,c)=>out(L,c).every(v=>v>=0&&v<=1),most=L=>{if(fits(L,want))return want;let lo=0,hi=want;for(let i=0;i<20;i++){const c=(lo+hi)/2;fits(L,c)?lo=c:hi=c;}return lo;};
    let best=[L,0];for(let i=0;i<=24;i++){const L2=Math.max(L,.58)-(Math.max(L,.58)-L)*i/24,c=most(L2);if(c>best[1]+1e-4)best=[L2,c];if(c>=want-1e-4)break;}
    return out(...best).map(v=>Math.round(enc(Math.min(1,Math.max(0,v)))));
  }
  function duoDraw({src,color},w,h) {
    return new Promise(resolve=>{
      const img=new Image();img.crossOrigin='anonymous';img.decoding='async';img.onerror=()=>resolve(null);
      img.onload=()=>{try{
        const canvas=document.createElement('canvas');canvas.width=w;canvas.height=h;const context=canvas.getContext('2d',{willReadFrequently:true});
        // Cover the tile, as Apple's photos do.
        const scale=Math.max(w/img.naturalWidth,h/img.naturalHeight),dw=img.naturalWidth*scale,dh=img.naturalHeight*scale;
        context.drawImage(img,(w-dw)/2,(h-dh)/2,dw,dh);
        const data=context.getImageData(0,0,w,h),p=data.data,grey=new Uint8Array(p.length/4),hist=new Uint32Array(256);
        for(let i=0,j=0;i<p.length;i+=4,j++){const g=Math.round(.2126*p[i]+.7152*p[i+1]+.0722*p[i+2]);grey[j]=g;hist[g]++;}
        const at=f=>{let n=0,k=0;for(;k<255&&n+hist[k]<=grey.length*f;k++)n+=hist[k];return k;},[lo,hi]=at(.98)-at(.02)<32?[0,255]:[at(.02),at(.98)];
        // A cover that is mostly black (Charts: white type on black) cannot reach it by gamma; its shadows rise instead.
        let floor=.25;const x=g=>Math.min(1,Math.max(0,(g-lo)/(hi-lo))),tone=(g,gamma)=>floor+(1-floor)*x(g)**gamma;
        const mean=gamma=>{let s=0;for(let g=0;g<256;g++)s+=hist[g]*tone(g,gamma);return s/grey.length;};
        let gamma=1;if(mean(1)<.85){let a=.1,b=1;for(let i=0;i<16;i++){const m=(a+b)/2;if(mean(m)>.85)a=m;else b=m;}gamma=(a+b)/2;}
        if(mean(gamma)<.84){floor=0;const m=mean(gamma);floor=Math.min(.7,(.85-m)/(1-m));}
        const c=duoColor(color.match(/[\d.]+/g).slice(0,3).map(Number)),lut=Array.from({length:256},(_,g)=>tone(g,gamma));
        for(let i=0,j=0;i<p.length;i+=4,j++){const f=lut[grey[j]];p[i]=c[0]*f;p[i+1]=c[1]*f;p[i+2]=c[2]*f;p[i+3]=255;}
        context.putImageData(data,0,0);canvas.toBlob(blob=>resolve(blob&&URL.createObjectURL(blob)),'image/png');
      }catch{resolve(null);}};
      img.src=src;
    });
  }
  function duoShow(tile) {
    const key=duoKey(tile);if(!key)return;
    const k=devicePixelRatio||1,w=Math.round(tile.offsetWidth*k),h=Math.round(tile.offsetHeight*k),id=`${key.src}|${key.color}|${w}x${h}`;
    if(duoTiles.get(tile)===id||!w||!h)return;
    duoHide(tile);duoTiles.set(tile,id);
    let entry=duoCache.get(id);if(!entry){entry={refs:0,url:duoDraw(key,w,h)};duoCache.set(id,entry);}
    entry.refs++;
    entry.url.then(url=>{if(url&&duoTiles.get(tile)===id){tile.style.setProperty('--am-duo',`url("${url}")`);tile.setAttribute('data-am-duo','');}});
  }
  function duoHide(tile) {
    const id=duoTiles.get(tile);if(!id)return;duoTiles.delete(tile);
    tile.removeAttribute('data-am-duo');tile.style.removeProperty('--am-duo');
    const entry=duoCache.get(id);if(entry&&--entry.refs<=0){duoCache.delete(id);entry.url.then(url=>url&&URL.revokeObjectURL(url));}
  }
  // The grid mounts a moment after Search opens; it is looked for a few times, then its tiles are watched.
  function syncBrowse(tries=0) {
    clearTimeout(duoTimer);
    const grid=routePath()==='/search'&&!document.hidden?document.querySelector('.am-native-main [data-am-genres]:has(> [role="listitem"] > a[href*="/genre/"])'):null;
    if(grid!==duoGrid){duoObserver?.disconnect();duoAdded.disconnect();for(const tile of [...duoTiles.keys()])duoHide(tile);duoGrid=grid;if(grid)duoAdded.observe(grid,{childList:true});}
    if(!grid){if(routePath()==='/search'&&!document.hidden&&tries<20)duoTimer=setTimeout(()=>syncBrowse(tries+1),250);return;}
    for(const tile of grid.querySelectorAll(':scope > [role="listitem"] > a > div[style*="background-color"]'))duoObserver?.observe(tile);
  }
  const pvMaterials=['artwork','glass','color'];
  defineSetting({key:'previewMaterial',group:'home',tile:mini.previewMaterial,section:T('Şarkı önizlemesi','Song previews'),rank:2,label:T('Önizleme zemini','Preview background'),note:T('Ana Sayfa’daki ve albümlerdeki “Keşfet” önizlemeleri.','Previews on Home and under “Explore” on albums.'),type:'choice',style:'tiles',default:'artwork',
    options:[['artwork',T('Bulanık kapak','Blurred artwork')],['glass',T('Cam','Glass')],['color',T('Kapak rengi','Artwork colour')]],apply:v=>pvMaterials.forEach(k=>document.body.classList.toggle('am-pv-'+k,k===v))});
  let previewView=null,previewWatch=null,previewFrame=0;
  function previewArt() {
    previewFrame=0;const view=previewView;if(!view?.isConnected||document.hidden)return;
    let art=view.querySelector(':scope > div > div:first-child img[src]');
    if(!art){const box=view.getBoundingClientRect(),mid=box.top+box.height/2;let best=Infinity;
      for(const img of view.querySelectorAll(':scope > div > div:nth-child(2) img[src]')){const r=img.getBoundingClientRect(),d=Math.abs(r.top+r.height/2-mid);if(r.height&&d<best){best=d;art=img;}}}
    const value=art?`url("${art.currentSrc||art.src}")`:'';
    if(document.documentElement.style.getPropertyValue('--am-preview-art')!==value)value?document.documentElement.style.setProperty('--am-preview-art',value):document.documentElement.style.removeProperty('--am-preview-art');
  }
  const previewArtSoon=()=>{previewFrame||=requestAnimationFrame(previewArt);};
  function syncPreview() {
    const view=root.querySelector(':scope > * > [data-testid="watch-feed-view"]');
    if(view===previewView)return;
    previewWatch?.disconnect();previewWatch=null;previewView?.removeEventListener('scrollend',previewArtSoon,true);
    previewView=view;document.body.classList.toggle('am-preview-open',!!view);
    if(!view){document.documentElement.style.removeProperty('--am-preview-art');return;}
    if(!view.parentElement.hasAttribute('data-am-preview'))view.parentElement.setAttribute('data-am-preview','');
    menuGlass.watch(view);
    previewWatch=new MutationObserver(previewArtSoon);previewWatch.observe(view,{subtree:true,childList:true,attributes:true,attributeFilter:['src']});
    view.addEventListener('scrollend',previewArtSoon,{capture:true,passive:true});previewArt();
  }
  // The dimmed player acts as the backdrop: a click there closes the preview, as Spotify's backdrop (over the sidebar
  // and the Now Playing pane, #195) does.
  document.addEventListener('click',event=>{
    if(!previewView?.isConnected||!(event.target instanceof Element)||!event.target.closest('#am-player'))return;
    event.preventDefault();event.stopPropagation();previewView.querySelector('[data-testid="watch-feed-close-button"]')?.click();
  },true);
  // Ignore feed cards, lyrics text and player progress mutations. Only host
  // replacements and extension/panel controls need a theme reconciliation.
  const relevantHosts='#global-nav-bar,#SpicyLyricsPage,#SpicyLyricsNPVCard,#SpicyLyrics_PageButton,#SpicyLyrics_FullscreenButton,#SpicyLyrics_PopupLyricsButton,.fkgR9mQfUbjSxQi0FXd4,[data-testid^="buddy-feed-"],aside[aria-label]';
  let reconciliation=null;
  function scheduleReconcile(records) {
    if(document.hidden)return;
    if(records.some(record=>record.target===main.parentElement&&record.addedNodes.length))bindPanes();
    if(records.some(record=>record.target===root))syncPreview();
    // Panel swaps sync at once: the observer runs before paint, so neither panel of a cross-fade flashes.
    const right=document.querySelector('.am-native-right');
    if(right&&records.some(record=>right.contains(record.target)&&[...record.addedNodes,...record.removedNodes].some(n=>n.nodeType===1&&(n.matches('aside[aria-label]')||n.querySelector('aside[aria-label]'))))){syncNativePanels();npSpicyCheck();}
    if(reconciliation!==null)return;
    const relevant=!main.isConnected||!nativeNav?.isConnected||records.some(record=>{
      if(record.target===nativeNav)return true;
      // Lyrics line churn cannot replace the outer hosts watched here.
      if(observedSpicyPage?.contains(record.target))return false;
      for(const nodes of [record.addedNodes,record.removedNodes]) {
        for(const node of nodes)if(node.nodeType===1&&(node.matches(relevantHosts)||node.querySelector(relevantHosts)))return true;
      }
      return false;
    });
    if(!relevant)return;
    reconciliation=setTimeout(()=>{reconciliation=null;if(!main.isConnected)bindLayout();bindToolbar();syncNativePanels();syncSpicyControls();watchHeader();tagLegacyDom();},150);
  }
  const observer=new MutationObserver(scheduleReconcile);
  if(!document.hidden)observer.observe(root,{childList:true,subtree:true});
  document.addEventListener('visibilitychange',()=>{
    if(document.hidden){observer.disconnect();legacyObserver.disconnect();headerObserver.disconnect();headerHost=headerFrame=null;clearTimeout(reconciliation);reconciliation=null;}
    else {if(!main.isConnected)bindLayout();else{legacyObserver.observe(main,legacyWatch);tagLegacyDom();}bindToolbar();syncNativePanels();syncSpicyControls();watchHeader();syncPreview();syncBrowse();observer.observe(root,{childList:true,subtree:true});}
  });
  document.addEventListener('keydown',event=>{
    if(currentMode!=='library'||!(event.metaKey||event.ctrlKey)||event.key?.toLowerCase()!=='f')return;
    const input=libraryView.querySelector('.am-library-filter');
    if(input){event.preventDefault();input.focus();input.select();}
  });
  // Album and playlist page settings (#72). With the settings window's API (defineSetting) they show up there; a build
  // without it loads them here and lists them in a submenu of their own.
  const ownSettings=[];
  function pageSetting(def) {
    if(typeof defineSetting==='function')return defineSetting(def);
    const ok=value=>typeof value===typeof def.default&&(!def.options||def.options.some(([option])=>option===value));
    let saved;try{saved=JSON.parse(localStorage.getItem('mcloud:settings')||'{}')[def.key];}catch{}
    if(!ok(settings[def.key]))settings[def.key]=ok(saved)?saved:def.default;
    ownSettings.push(def);def.apply?.(settings[def.key]);
  }
  function changeSetting(key,value) {
    if(typeof setSetting==='function')return setSetting(key,value);
    settings[key]=value;saveSettings();ownSettings.find(def=>def.key===key)?.apply?.(value);applySettings();
  }
  const albumId=()=>/^\/album\/([A-Za-z0-9]+)/.exec(routePath())?.[1]||'',playlistId=()=>/^\/playlist\/([A-Za-z0-9]+)/.exec(routePath())?.[1]||'';
  // Track numbers are set apart for albums (numbersAlbum) and every other list (numbers): body.am-no-numbers follows
  // the page. Someone who had hid them keeps them hidden on albums too.
  try{const saved=JSON.parse(localStorage.getItem('mcloud:settings')||'{}');if(saved.numbers===false&&!('numbersAlbum' in saved))settings.numbersAlbum=false;}catch{}
  // A discography's releases are albums too (#230): their numbers follow "Numbers on albums".
  const numbersKey=()=>albumId()||/^\/artist\/[A-Za-z0-9]+\/discography/.test(routePath())?'numbersAlbum':'numbers';
  function syncNumbers(){document.body.classList.toggle('am-no-numbers',!settings[numbersKey()]);}
  document.addEventListener('am-settings',syncNumbers);H.listen(syncNumbers);
  // An album's artists, artwork colour and length, from Spotify's own album query (one per album, kept for the session).
  // The artist rule is a stylesheet keyed on the artists' ids, so React re-rendering rows needs no work here.
  const albumInfo=new Map(),albumStyle=el('style','');albumStyle.id='am-album-style';document.head.append(albumStyle);
  const playlistColors=new Map(),playlistEdges=new Map(),appleFill=()=>settings.albumTint==='full'&&settings.albumTintFill==='apple';
  let albumRequest=0,albumWait={};
  // Under the track list, as in Apple Music: "18 songs, 1 hour, 8 minutes" (a playlist counts items). user.css draws it
  // from --am-list-info and hides Spotify's count in the header while it is set (#97).
  function listInfo(count,ms,items) {
    const locale=lang==='tr'?'tr':'en',unit=(name,n)=>new Intl.NumberFormat(locale,{style:'unit',unit:name,unitDisplay:'long'}).format(n);
    const n=count.toLocaleString(locale),minutes=Math.floor(ms/60000),hours=Math.floor(minutes/60),parts=[items?T(n+' öğe',count===1?'1 item':n+' items'):T(n+' şarkı',count===1?'1 song':n+' songs')];
    if(ms>0){if(hours)parts.push(unit('hour',hours));if(minutes%60||!hours)parts.push(unit('minute',minutes%60));}
    return parts.join(', ');
  }
  function setListInfo(text) {
    const root=document.documentElement.style;
    if(text)root.setProperty('--am-list-info',JSON.stringify(text));else root.removeProperty('--am-list-info');
    document.body.classList.toggle('am-list-info',!!text);
  }
  async function albumData(id) {
    if(albumInfo.has(id))return albumInfo.get(id);
    let info=null;
    try{
      const album=(await gql()(S.GraphQL.Definitions.getAlbum,{uri:'spotify:album:'+id,locale:'',offset:0,limit:300}))?.data?.albumUnion;
      if(album?.name){
        const tracks=album.tracksV2?.items||[],count=album.tracksV2?.totalCount??tracks.length;
        // The length only when every track came back (albums of more than 300 show their count alone).
        const ms=tracks.length===count?tracks.reduce((sum,item)=>sum+(item?.track?.duration?.totalMilliseconds||0),0):0;
        info={explicit:tracks.some(item=>item?.track?.contentRating?.label==='EXPLICIT'),artists:(album.artists?.items||[]).map(a=>/[A-Za-z0-9]+$/.exec(a.uri||'')?.[0]).filter(Boolean),cover:smallImage(album.coverArt),edgeCover:spotifyImage(bySize(album.coverArt).find(source=>(source.width||source.maxWidth||0)>=300)?.url||''),list:count?listInfo(count,ms):''};
      }
    }catch{}
    if(info){if(albumInfo.size>50)albumInfo.delete(albumInfo.keys().next().value);albumInfo.set(id,info);explicitKnown(id,info.explicit);}
    return info;
  }
  // Apple marks an album with an explicit song after its name wherever it lists one (#238): the theme's album cards (an
  // artist's discography, the search results) and the albums in the search suggestions. Spotify's data for those leaves
  // it out, so an album is looked up once (its first 50 songs) and the answer kept (localStorage['mcloud:explicit']).
  // How eagerly follows the glass mode: Full looks up the albums in view three at a time, Balanced one at a time once
  // an album has stayed in view 300ms, Light shows only what is known already (an album page seen), Eco none.
  // Function declarations and state on the function: cards are drawn from code above that runs before this line.
  function explicitState() {
    const s=explicitState;if(s.known)return s;
    s.known=new Map();s.waiting=new Map();s.queue=[];s.busy=new Set();s.failed=new Set();s.ids=new WeakMap();s.timers=new WeakMap();
    try{for(const [id,v] of JSON.parse(localStorage.getItem('mcloud:explicit')||'[]'))if(typeof id==='string')s.known.set(id,!!v);}catch{}
    document.addEventListener('am-settings',()=>{if(!explicitMode())for(const n of document.querySelectorAll('[data-am-explicit]'))delete n.dataset.amExplicit;else{for(const [id,nodes] of s.waiting)for(const n of nodes)if(n.isConnected)explicitWatch(n,id);explicitPump();}});
    document.addEventListener('visibilitychange',()=>explicitPump());
    return s;
  }
  function explicitMode(){const mode=settings.optimized?'light':settings.glass;return mode==='eco'?0:mode==='light'?1:mode==='full'?3:2;}
  function explicitLimit(){return {3:3,2:1}[explicitMode()]||0;}
  function explicitShow(node,value){if(value&&explicitMode())node.dataset.amExplicit='';else delete node.dataset.amExplicit;}
  function explicitKnown(id,value) {
    const s=explicitState();s.known.delete(id);s.known.set(id,!!value);if(s.known.size>3000)s.known.delete(s.known.keys().next().value);
    clearTimeout(s.save);s.save=setTimeout(()=>{try{localStorage.setItem('mcloud:explicit',JSON.stringify([...s.known].map(([k,v])=>[k,v?1:0])));}catch{}},1000);
    for(const node of s.waiting.get(id)||[])if(node.isConnected&&s.ids.get(node)===id){s.io?.unobserve(node);explicitShow(node,value);}
    s.waiting.delete(id);
  }
  function explicitWatch(node,id) {
    const s=explicitState();s.ids.set(node,id);
    if(s.known.has(id)){explicitShow(node,s.known.get(id));return;}
    delete node.dataset.amExplicit;
    const nodes=s.waiting.get(id)||new Set();for(const n of nodes)if(!n.isConnected)nodes.delete(n);nodes.add(node);s.waiting.set(id,nodes);
    if(!explicitLimit()||s.failed.has(id)||typeof IntersectionObserver!=='function')return;
    s.io||=new IntersectionObserver(entries=>{for(const e of entries){
      const n=e.target,id=s.ids.get(n);clearTimeout(s.timers.get(n));if(!e.isIntersecting||!id)continue;
      const go=()=>{s.io.unobserve(n);if(!s.known.has(id)&&!s.busy.has(id)&&!s.queue.includes(id))s.queue.push(id);explicitPump();};
      if(explicitLimit()===1)s.timers.set(n,setTimeout(go,300));else go();
    }},{rootMargin:'100px 0px'});
    s.io.observe(node);
  }
  function explicitPump() {
    const s=explicitState();
    while(s.busy.size<explicitLimit()&&s.queue.length&&!document.hidden){
      const id=s.queue.shift();if(s.known.has(id)||![...(s.waiting.get(id)||[])].some(n=>n.isConnected))continue;
      s.busy.add(id);
      (async()=>{
        try{
          const album=(await gql()(S.GraphQL.Definitions.getAlbum,{uri:'spotify:album:'+id,locale:'',offset:0,limit:50}))?.data?.albumUnion;
          if(album?.tracksV2)explicitKnown(id,(album.tracksV2.items||[]).some(item=>item?.track?.contentRating?.label==='EXPLICIT'));else s.failed.add(id);
        }catch{s.failed.add(id);}
        s.busy.delete(id);explicitPump();
      })();
    }
  }
  // A suggestion's row is Spotify's: its thumbnail loading is the cue that the row shows a new item (React reuses rows).
  document.addEventListener('load',event=>{
    const row=event.target.tagName==='IMG'&&event.target.closest?.('#search-dropdown [role="row"]');if(!row)return;
    const id=/\/album\/([A-Za-z0-9]+)/.exec(row.querySelector('[id$="-title"] a[href*="/album/"]')?.getAttribute('href')||'')?.[1];
    if(id)explicitWatch(row,id);else{delete row.dataset.amExplicit;explicitState().ids.delete(row);}
  },true);
  // Albums and playlists (#97) take their colour level from albumTint; other pages have none.
  const albumTints=['off','subtle','full'];
  function tintLevel() {
    const level=albumId()||playlistId()?settings.albumTint:'off';
    for(const tint of albumTints)document.body.classList.toggle('am-album-tint-'+tint,tint===level);
    return level;
  }
  // Full colours the page's play and shuffle buttons (user.css). Until an album's colour is known they show as Music's
  // grey capsule (am-album-pending) instead of the accent first and then a jump to the colour (#183); 1.5s at most.
  let pendingTimer=0;
  let revealTimer=0;
  function albumPending(on) {
    const body=document.body.classList,was=body.contains('am-album-pending');
    clearTimeout(pendingTimer);body.toggle('am-album-pending',on);
    if(on)pendingTimer=setTimeout(()=>albumPending(false),1500);
    // The moment the colour lands (200ms, am-album-reveal) the grey eases to it; hover stays as it was.
    else if(was){clearTimeout(revealTimer);body.add('am-album-reveal');revealTimer=setTimeout(()=>body.remove('am-album-reveal'),200);}
  }
  function pageTint(hex,edge) {
    albumPending(false);
    const hsl=hexToHsl(hex);if(!hsl)return;
    // A grey cover keeps a grey page (see setTint); other colours are kept clear of muddy and neon extremes. The floor
    // on saturation is higher than the artist page's, so Full reads as the cover's colour, not a grey cast (#175).
    const [h,s,l]=hsl,sat=Math.round((s<.1?s:Math.min(.85,Math.max(.45,s)))*100),light=Math.round(Math.min(.52,Math.max(.34,l))*100);
    const style=document.documentElement.style;style.setProperty('--am-album-tint',`hsl(${Math.round(h)} ${sat}% ${light}%)`);
    // Full's buttons in dark mode are the tint lifted 14% toward white: a light one (a tan, a pale grey) takes dark glyphs.
    const lift=hslToRgb(h,sat/100,light/100).map(v=>v+(255-v)*.14),lum=lift.map(v=>(v/=255)<=.03928?v/12.92:((v+.055)/1.055)**2.4).reduce((sum,v,i)=>sum+v*[.2126,.7152,.0722][i],0);
    style.setProperty('--am-album-on',1.05/(lum+.05)<4.5&&(lum+.05)/.05>1.05/(lum+.05)?'#000000d9':'#fff');
    // Apple Music's page (fill 'apple'), as music.apple.com draws it (measured on 15 albums): in dark mode the colour's
    // OKLCH lightness is capped at .30 (chroma at .12, the hue kept), so white text always reads; in light mode it is
    // the colour itself, near-black lifted to #121212, with white text where it keeps 4.5:1 and black text otherwise
    // (Apple switches at lightness .70, which leaves white on mid greys and sky blues near 3:1).
    const apple=edge&&hexToOklch(edge),lightPage=apple&&oklchToHex(Math.max(apple[0],.182),apple[1],apple[2]);
    if(apple){style.setProperty('--am-album-apple-dark',oklchToHex(Math.min(apple[0],.3),Math.min(apple[1],.12),apple[2]));style.setProperty('--am-album-apple-light',lightPage);}
    else{style.removeProperty('--am-album-apple-dark');style.removeProperty('--am-album-apple-light');}
    const pageLum=apple&&[1,3,5].map(i=>parseInt(lightPage.slice(i,i+2),16)/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4).reduce((sum,v,i)=>sum+v*[.2126,.7152,.0722][i],0);
    document.body.classList.toggle('am-album-apple-ink',!!apple&&1.05/(pageLum+.05)>=4.5);
    document.body.classList.add('am-album-tinted');
  }
  // "Artist only on guest tracks" for a list whose own artists are known: a row without another artist loses its artist
  // line, and a guest's row too unless featured artists are shown (#187); with Apple Music's way the guests go into the
  // title (featRow). Album pages, and an artist's discography in list view (#230), where the artist is the page's.
  function cleanRows(scope,artists) {
    if(!settings.albumClean||!artists.length)return '';
    const sub='.main-trackList-rowMainContent > :is(a,div,span):last-child'; // a tag, not a bare :last-child, after :has() (#137)
    // Without its artist line a row's title sits in the middle, so its number is centred too (Spotify lifts it 4px to
    // meet a title on the top line; #93).
    const own=`body.am-album-clean .am-native-main ${scope} .main-trackList-trackListRow:not(:has(${sub} a[href*="/artist/"]${artists.map(a=>`:not([href$="/artist/${a}"])`).join('')}))`;
    // Hidden, or moved into the title, a guest's line goes too (#187): any row with one of the album's artists on it.
    const rows=[own];if(settings.albumFeatures!=='show')rows.push(`body.am-album-clean .am-native-main ${scope} .main-trackList-trackListRow:has(${sub} :is(${artists.map(a=>`a[href$="/artist/${a}"]`).join(',')}))`);
    if(settings.albumFeatures==='apple'){albumFeat=artists;document.querySelectorAll(`.am-native-main ${scope} [role="row"]`).forEach(featRow);}
    return rows.map(row=>`${row} ${sub}{display:none!important}${row} .main-trackList-rowMarker > span{top:50%!important;translate:0 -50%}`).join('');
  }
  // A function, not a const: tagRelease runs from the first layout pass, before this line is reached.
  function discographyId(){return /^\/artist\/([A-Za-z0-9]+)\/discography/.exec(routePath())?.[1]||'';}
  async function syncAlbum() {
    const id=albumId(),playlist=playlistId(),request=++albumRequest,level=tintLevel(),tint=level!=='off',body=document.body.classList;albumFeat=null;
    if(playlist){albumPending(level==='full');return syncPlaylist(playlist,request,tint);}
    const artist=discographyId();body.toggle('am-discography',!!artist);
    if(artist){albumStyle.textContent=cleanRows('[data-am-release]',[artist]);body.remove('am-album-tinted');setListInfo('');albumPending(false);return;}
    if(!id||!gql()||!S.GraphQL?.Definitions?.getAlbum){
      albumStyle.textContent='';body.remove('am-album-tinted');setListInfo('');albumPending(false);
      // An album opened before the client is there asks again (every 0.5s for 15s) while the page stays open.
      if(albumWait.id!==id)albumWait={id,tries:0};
      if(id&&albumWait.tries++<30)setTimeout(()=>{if(request===albumRequest)syncAlbum();},500);
      return;
    }
    const cached=albumInfo.get(id);if(!tint||!cached?.color)body.remove('am-album-tinted');albumPending(level==='full'&&!cached?.color);
    setListInfo(cached?.list);
    const info=cached||await albumData(id);
    if(request!==albumRequest)return;
    if(!info){albumStyle.textContent='';albumPending(false);return;}
    setListInfo(info.list);
    albumStyle.textContent=cleanRows('[data-testid="album-page"]',info.artists);
    // Apple marks an album with an explicit song after its title (#238): the header's title ends in the explicit mark.
    if(info.explicit)albumStyle.textContent+=`.am-native-main [data-testid="album-page"] [data-testid="entity-header"] h1::after{content:"E" / ${JSON.stringify(T('Müstehcen','Explicit'))};display:inline-grid;place-items:center;width:16px;height:16px;margin-inline-start:8px;vertical-align:4px;border-radius:4px;background:rgb(var(--am-ink)/.45);color:var(--am-bg);font:700 11px/1 var(--encore-body-font-stack);letter-spacing:0}`;
    if(!tint)return;
    if(info.color===undefined)info.color=await artworkColor(info.cover);
    if(appleFill()&&info.edge===undefined)info.edge=await edgeColor(info.edgeCover||info.cover); // 300px: closer to Apple's than the 64px cover
    if(request===albumRequest)pageTint(info.color,appleFill()?info.edge:null);
  }
  // Playlists: length from PlaylistAPI's metadata (asked again on each visit, as the list can change), colour from the cover.
  async function syncPlaylist(id,request,tint) {
    const body=document.body.classList;albumStyle.textContent='';
    let meta=null;try{meta=await S.Platform.PlaylistAPI?.getMetadata?.('spotify:playlist:'+id);}catch{}
    if(request!==albumRequest)return;
    setListInfo(Number.isFinite(meta?.totalLength)&&meta.totalLength>0?listInfo(meta.totalLength,meta.duration?.milliseconds||0,true):'');
    const images=meta?.images||[],cover=(images.find(image=>image.label==='standard')||images[0])?.url;
    if(cover&&photoCovers.get(id)!==cover){photoCovers.set(id,cover);watchHeader();}
    if(!tint||!cover){body.remove('am-album-tinted');albumPending(false);return;}
    if(!playlistColors.has(cover)){body.remove('am-album-tinted');if(playlistColors.size>50)playlistColors.delete(playlistColors.keys().next().value);playlistColors.set(cover,await artworkColor(spotifyImage(cover)));}
    if(appleFill()&&!playlistEdges.has(cover)){if(playlistEdges.size>50)playlistEdges.delete(playlistEdges.keys().next().value);playlistEdges.set(cover,await edgeColor(spotifyImage(cover)));}
    if(request===albumRequest)pageTint(playlistColors.get(cover),appleFill()?playlistEdges.get(cover):null);
  }
  H.listen(syncAlbum);
  // Spotify's save buttons are Apple's star (#97): outlined, filled once saved. A row's has the row's only aria-checked
  // (user.css); the page's shares aria-checked with Download, so it is matched by Spotify's own labels for it. While a
  // save plays, Spotify swaps the icon for its + / tick Lottie in a box of the icon's size: the box draws the star then.
  const starStyle=el('style','');starStyle.id='am-star-style';document.head.append(starStyle);
  const saveLabels=['save_to_your_library','remove_from_your_library'].map(spotifyText).filter(label=>label&&!/^[a-z_.-]+$/.test(label));
  if(!saveLabels.length)saveLabels.push('Save to Your Library','Remove from Your Library');
  const saveButton=`.am-native-main :is([data-testid="action-bar-row"],[data-am-release-head]) button:is(${saveLabels.map(label=>`[aria-label=${JSON.stringify(label)}]`).join(',')}):not(#am-none)`;
  starStyle.textContent=`${saveButton}{color:var(--am-star-color,var(--am-accent))!important}${saveButton} :is(svg,div[style*="pointer-events: none"]){background:currentColor;-webkit-mask:var(--am-star-line) center/contain no-repeat;mask:var(--am-star-line) center/contain no-repeat}${saveButton} svg path{display:none}${saveButton} div[style*="pointer-events: none"] > div{opacity:0;filter:none}${saveButton}[aria-checked="true"] :is(svg,div[style*="pointer-events: none"]){-webkit-mask-image:var(--am-star-fill);mask-image:var(--am-star-fill)}`;
  // A discography release's play pill reads Pause while it plays, by Spotify's own label on the button (#230).
  starStyle.textContent+=`.am-native-main [data-am-release-head] button[data-encore-id="buttonPrimary"][aria-label=${JSON.stringify(spotifyText('pause')||'Pause')}] > span::after{content:var(--am-t-pause,"Duraklat")}`;
  pageSetting({key:'numbersAlbum',group:'pages',section:T('Parça listeleri','Track lists'),rank:3,label:T('Albümlerde numaralar','Numbers on albums'),type:'toggle',default:true,context:['list'],here:()=>!!albumId(),apply:syncNumbers});
  // Albums list the artist on a track only when it is not the album's own (a guest, a compilation), as Apple Music does.
  pageSetting({key:'albumClean',group:'pages',section:T('Albümlerde sanatçılar','Artists on albums'),rank:6,label:T('Sanatçıyı yalnız konuklarda göster','Artist only on guest tracks'),note:T('Albümün kendi sanatçısı şarkılarda yazmaz.','The album’s own artist is left off its tracks.'),type:'toggle',default:true,context:['list','view'],here:()=>!!albumId(),apply:value=>{document.body.classList.toggle('am-album-clean',value);syncAlbum();}});
  // A guest's artist line on a clean album (#187): shown, hidden, or Apple Music's way, the guests in the title as "(feat. …)".
  pageSetting({key:'albumFeatures',group:'pages',section:T('Albümlerde sanatçılar','Artists on albums'),rank:7,label:T('Konuk sanatçılar','Featured artists'),type:'choice',default:'show',when:()=>settings.albumClean,context:['list','view'],here:()=>!!albumId(),
    options:[['show',T('Satırda göster','Show the artist line')],['hide',T('Gizle','Hide it')],['apple',T('Apple Music gibi','Apple Music\'s way')]],
    note:T('Apple Music gibi: konuklar başlıkta “(feat. …)” olarak yazar.','Apple Music’s way: guests join the title as “(feat. …)”.'),
    apply:value=>{document.body.classList.toggle('am-album-feat',value==='apple');syncAlbum();}});
  // Recommended and the "Find more" search at a playlist's end as Music's Song Suggestions card (#250, user.css).
  pageSetting({key:'suggestStyle',group:'pages',label:T('Şarkı önerileri','Song suggestions'),type:'choice',default:'apple',style:'segmented',which:true,
    options:[['apple','Apple Music'],['spotify','Spotify']],note:T('Çalma listelerinin sonundaki Önerilen ve arama.','Recommended and search at the end of your playlists.'),context:['view'],here:()=>!!playlistId(),
    apply:v=>document.body.classList.toggle('am-suggest-apple',v==='apple')});
  // Album and playlist pages can take their colour from the artwork, like artist pages: a wash at the top, or the whole page.
  const tintOptions=[['off',T('Kapalı','Off')],['subtle',T('Hafif','Subtle')],['full',T('Tam','Full')]];
  pageSetting({key:'photoHeaders',group:'pages',section:T('Sayfa','Page'),rank:2,label:T('Fotoğraflı listeler kapakla açılsın','Open photo playlists with artwork'),note:T('Daily Mix, … Mix, Today\'s Top Hits.','Daily Mix, … Mix, Today\'s Top Hits.'),type:'toggle',default:true,context:['view'],here:()=>!!playlistId(),apply:()=>{photoReady=true;watchHeader();}});
  pageSetting({key:'albumTint',group:'pages',section:T('Sayfa','Page'),rank:0,tile:mini.albumTint,tileWith:()=>settings.albumTintFill,label:T('Sayfa rengi','Page colour'),note:T('Albüm ve çalma listesi sayfaları kapağın rengini alır.','Album and playlist pages take the artwork’s colour.'),type:'choice',style:'tiles',default:'off',options:tintOptions,context:['view'],here:()=>!!(albumId()||playlistId()),apply:syncAlbum});
  // Full colours the page with a light-to-deep wash, one flat colour, or Apple Music's own colour, flat (#175).
  pageSetting({key:'albumTintFill',group:'pages',section:T('Sayfa','Page'),rank:1,tile:mini.albumTintFill,label:T('Tam renk','Full colour'),type:'choice',style:'tiles',default:'gradient',context:['view'],here:()=>!!(albumId()||playlistId()),
    options:[['gradient',T('Geçişli','Gradient')],['solid',T('Tek renk','Solid')],['apple','Apple Music']],when:()=>settings.albumTint==='full',
    note:T('Apple Music: kapağın kenarındaki baskın renk.','Apple Music: the main colour at the cover’s edge.'),
    apply:value=>{document.body.classList.toggle('am-album-solid',value==='solid');document.body.classList.toggle('am-album-fill-apple',value==='apple');syncAlbum();}});
  // Track numbers can be hidden (settings.numbers, numbersAlbum on albums; body.am-no-numbers). Spotify's "Change visible columns" menu is
  // where columns are picked, so it gets a "Track number" row of the theme's own, built from its items' classes and
  // placed first, as the column is. The same switch sits under mcloud for builds where the menu differs.
  function addNumberColumn() {
    const menu=document.querySelector('#context-menu ul[role="menu"]:has([role="menuitemcheckbox"][data-column])');
    if(!menu||menu.querySelector('.am-column-number'))return !!menu;
    const sample=menu.querySelector('[role="menuitemcheckbox"][data-column]'),check=sample.querySelector('[data-encore-id="formCheckbox"]');
    const [labelBox,checkBox]=sample.children,text=labelBox?.firstElementChild;
    if(!text||!check||!checkBox)return true;
    const item=el('li',sample.parentElement.className+' am-column-number');item.setAttribute('role','presentation');
    const b=el('button',sample.className);b.type='button';b.setAttribute('role','menuitemcheckbox');b.dataset.rowSize=sample.dataset.rowSize||'small';b.tabIndex=-1;
    const name=T('Parça numarası','Track number'),label=el('span',text.className,name);b.setAttribute('aria-label',name);
    // The checkbox only draws the state (no label "for", so clicking it does not toggle a second time).
    const form=el('div',check.className);form.dataset.encoreId='formCheckbox';
    const box=el('input',check.querySelector('input')?.className||'');box.type='checkbox';box.readOnly=true;box.tabIndex=-1;box.setAttribute('aria-hidden','true');
    const mark=el('label',check.querySelector('label')?.className||'');mark.append(el('span',check.querySelector('label span')?.className||''));form.append(box,mark);
    const inner=el('div',checkBox.firstElementChild?.className||'');inner.append(form);const outer=el('div',checkBox.className);outer.append(inner);
    const labelWrap=el('div',labelBox.className);labelWrap.append(label);b.append(labelWrap,outer);item.append(b);
    const sync=()=>{const on=!!settings[numbersKey()];b.setAttribute('aria-checked',String(on));box.checked=on;label.className=label.className.replace(/encore-internal-color-text-(bright-accent|base)/,'encore-internal-color-text-'+(on?'bright-accent':'base'));};
    b.addEventListener('click',event=>{event.stopPropagation();changeSetting(numbersKey(),!settings[numbersKey()]);sync();});
    sync();sample.parentElement.before(item);return true;
  }
  // The menu mounts a moment after its button is clicked; look for it for a few frames instead of observing the page.
  document.addEventListener('click',event=>{
    const target=event.target instanceof Element?event.target:null;
    if(!target?.closest('.main-trackList-trackListHeader button')||target.closest('.main-trackList-trackListHeaderRow'))return;
    let frames=0;const look=()=>{if(!addNumberColumn()&&++frames<30)requestAnimationFrame(look);};requestAnimationFrame(look);
  },true);
  // In-place settings (#179): Apple keeps options for one screen on that screen (HIG › Settings) and the window lists them
  // all. A setting with context:[…] also shows in that place's menu, drawn from its definition as the window draws it: a
  // switch as a ticked row, a choice as a submenu of ticked rows, the player's buttons as theirs. here() keeps a row to the
  // pages it applies to; the last row opens the window at it. Places: 'player' (right-click away from the song), 'np' (the
  // pane's options button, right-click away from the song), 'list' (the column headings), 'view' and 'home' (⌘J).
  function contextEntries(...places) {
    const defs=settingDefs.filter(d=>!d.hidden&&d.context?.some(c=>places.includes(c))&&(()=>{try{return (!d.when||d.when())&&!d.dim?.()&&(!d.here||d.here());}catch{return false;}})());
    const rows=defs.flatMap(def=>{
      const now=()=>def.value?def.value():settings[def.key];
      if(def.type==='toggle')return [{label:def.label,checked:!!now(),action:()=>setSetting(def.key,!settings[def.key])}];
      if(def.type==='custom')return def.menu?[{label:def.label,submenu:()=>def.menu().map(m=>({label:m.label||m.name,checked:m.checked(),action:()=>m.toggle()}))}]:[];
      return [{label:def.label,submenu:()=>def.options.map(([value,name])=>({label:name,checked:now()===value,action:()=>setSetting(def.key,value)}))}];
    });
    return rows.length?[...rows,'-',{label:T('Tüm Ayarlar…','All Settings…'),action:()=>openSettings(defs[0].key)}]:[];
  }
  // A track list's column headings open its options on a right-click, as Finder's column headers do.
  document.addEventListener('contextmenu',event=>{
    if(!event.target.closest?.('.am-native-main .main-trackList-trackListHeaderRow'))return;
    const entries=contextEntries('list');if(!entries.length)return;
    event.preventDefault();event.stopPropagation();togglePopover({x:event.clientX,y:event.clientY},entries);
  },true);
  // View Options (⌘J, Ctrl+J on Windows), as Music and Finder have them: the page's options at the window's top right, on
  // albums and playlists (the list's and the page's) and on Home. Again closes it.
  const viewAnchor={x:0,y:0};
  document.addEventListener('keydown',event=>{
    if(event.code!=='KeyJ'||!(event.metaKey||event.ctrlKey)||event.altKey||event.shiftKey||event.target.closest?.('input,textarea,[contenteditable="true"]'))return;
    const path=routePath(),places=path==='/'?['home']:/^\/(album|playlist|collection)\//.test(path)?['list','view']:[];if(!places.length)return;
    event.preventDefault();event.stopPropagation();
    if(popoverAnchor===viewAnchor)return closePopover();
    viewAnchor.x=innerWidth;viewAnchor.y=(document.getElementById('global-nav-bar')?.getBoundingClientRect().bottom||56)+4;togglePopover(viewAnchor,()=>contextEntries(...places));
  },true);
  // Settings window (#am-settings), drawn from settingDefs whenever it opens or changes, so a feature's defineSetting shows
  // here with no change below. Laid out as macOS System Settings (#179): a sidebar with a search field and a pane per
  // settingGroup (named after the part of the window it changes, groups apart by a gap), the pane's rows on the right
  // (label and note on the left, the control on the right, in rounded cards), frosted in Apple's dark Settings colours
  // (user.css). It is not modal: the page stays usable and its top bar moves it.
  const settingsBack=el('div','am-settings-back'),settingsBox=el('div','am-settings-box');settingsBack.id='am-settings';settingsBack.append(settingsBox);
  settingsBox.setAttribute('role','dialog');settingsBox.setAttribute('aria-modal','false');settingsBox.setAttribute('aria-labelledby','am-settings-title');settingsBox.tabIndex=-1;
  // settingsPane: the pane shown; the window reopens on it, as macOS asks.
  let settingsReturn=null,settingsSyncs=[],settingsDrag=null,settingsAt=null,settingsShown='',settingsQuery='',settingsBody=null,settingsPane='general';
  const whichLabel=T('Apple Music mı, Spotify mı?','Apple Music or Spotify?');
  // Shown: a row whose when() holds; dim() keeps it in place but greyed while what it waits on is off.
  const shownDefs=()=>settingDefs.filter(d=>{if(d.hidden)return false;try{return !d.when||d.when();}catch{return false;}});
  const dimmed=d=>{try{return !!d.dim?.();}catch{return false;}};
  // A pane per group with rows; a group added by a feature (settingGroup) gets its own, at the end.
  const settingPanes=defs=>settingGroups.map(g=>({id:g.id,label:g.label||g.id,icon:g.icon||'gear',gap:g.gap,defs:defs.filter(d=>d.group===g.id)})).filter(p=>p.defs.length).concat({id:'news',label:T('Yenilikler','What’s New'),icon:'sparkle',gap:true,defs:[],render:renderNews});
  // A pane's rows by section, in the order each first shows (rank first); the "Apple Music or Spotify" ones come last.
  // A section named ' ' is a card of its own without a heading.
  function paneSections(pane) {
    const out=new Map();
    for(const d of pane.defs.map((d,i)=>[d,i]).sort((a,b)=>(a[0].rank||0)-(b[0].rank||0)||a[1]-b[1]).map(x=>x[0])){
      const name=d.which?whichLabel:d.section||'';
      if(!out.has(name))out.set(name,[]);out.get(name).push(d);
    }
    const which=out.get(whichLabel);if(which){out.delete(whichLabel);out.set(whichLabel,which);}
    return [...out];
  }
  // Search matches a row's label, note, help, section and option names, ignoring case and accents (ı as i).
  // ğ folds to k: Turkish softens a final k (kapak → kapağı), so "kapak" finds "Albüm kapağı".
  const fold=s=>String(s||'').toLocaleLowerCase().replace(/ı/g,'i').replace(/ğ/g,'k').normalize('NFD').replace(/[̀-ͯ]/g,'');
  function settingMatches(d) {
    const words=fold(settingsQuery).split(/\s+/).filter(Boolean);let menu=[];try{menu=d.type==='custom'&&d.menu?d.menu().map(m=>m.label||m.name):[];}catch{}
    const text=fold([d.label,d.note,d.help,d.section,...(d.options||[]).map(o=>o[1]),...menu].join(' '));return words.every(w=>text.includes(w));
  }
  function settingCards(target,sections,{heading=true}={}) {
    for(const [name,defs] of sections){
      if(name.trim()&&heading)target.append(el('h4','am-settings-section',name));
      const card=el('div','am-settings-card');for(const def of defs)card.append(settingRow(def));target.append(card);
    }
  }
  // What's New: the notes of every release, newest first, written for listeners (no issue numbers or code names). They ship
  // with the theme, so nothing is fetched, and the list is only built when its pane opens. [version, year-month, then
  // { new, better, fixed }]; a release's first entry must be VERSION (smoke checks it).
  const releaseNotes=()=>[
    ['2.12','2026-12',{
      better:[
        T('Ana sayfadaki kart ve başlık yazıları Apple Music’teki boyutlarda.','Card names and section titles on Home are the size they are in Apple Music.'),
        T('“Çalma listesine ekle” panelindeki arama alanı, filtreler ve ok düğmesi Apple Music görünümünde.','The search field, filters and arrow in the “Add to playlist” panel look like Apple Music.')],
      fixed:[
        T('Sağ tık menüsünde ve Paylaş’ta boş kalan ikonlar geri geldi.','The icons missing from the right-click menu and Share are back.'),
        T('Windows: mcloud’un pencere düğmeleri tam ekranda gizlenir; fare köşeye gelince görünür.','Windows: mcloud’s window buttons hide in full screen, until the pointer reaches their corner.'),
        T('Çalma listesini düzenlerken çıkan uyarı (örneğin kapak resmi çok küçükse) pencerenin düzenini bozmaz.','A message while editing a playlist (such as a cover image that is too small) no longer breaks the window’s layout.'),
        T('Spicy Lyrics açıkken pencerenin altında ve sağında fazladan kaydırma çubuğu çıkmaz.','No more extra scrollbars at the bottom and right of the window with Spicy Lyrics open.'),
        T('Sayfa rengi Tam iken çalma listesi sahibinin ve sanatçının adı, sayfa yüklenirken önce kırmızı görünüp sonra renk değiştirmez.','With Page colour on Full, a playlist owner’s or artist’s name no longer shows in the accent first and then changes colour while the page loads.'),
        T('Ayarlar penceresi sürüklenince Spotify’ın kenarında durur, hiçbir yeri kesilmez.','The settings window stops at Spotify’s edge when you drag it, so no part of it is cut off.'),
        T('Çalma listesi sayfasındaki ekle ve düzenle düğmeleri, çevrelerindeki kapsülün tam ortasında.','The add and edit buttons on a playlist’s page sit in the middle of their capsule.'),
        T('Spicetify’ın güncelleme düğmesi üst çubukta ileri düğmesine yapışmaz, kendi yuvarlağında durur.','Spicetify’s update button no longer touches the forward button in the toolbar; it has a circle of its own.')]}],
    ['2.11','2026-12',{
      new:[
        T('Siyah-Beyaz vurgu rengi: koyu görünümde beyaz, açık görünümde siyah.','Monochrome accent colour: white in the dark appearance, black in the light one.'),
        T('Ayarlarda Yenilikler: her sürümde nelerin değiştiği.','What’s New in Settings: what changed in every version.')],
      better:[
        T('Tek şarkıyı tekrarlamanın kendi simgesi var; tekrarla ile karışmaz.','Repeat one has its own icon, so it no longer looks like repeat.'),
        T('Podcast sayfalarında kapak, düğmeler ve bölüm listesi aynı hizada.','On podcast pages the artwork, the buttons and the episode list share one edge.')],
      fixed:[
        T('Son Çalınanlar’da mix kapakları bütün satırı kaplıyordu.','Mix covers filled the whole row in Recents.'),
        T('Podcast sayfalarının üstündeki renk kuşağı geri gelmişti.','The band of colour was back at the top of podcast pages.'),
        T('Açık görünümde kategori sayfalarındaki yazılar okunmuyordu.','Text on category pages was hard to read in the light appearance.'),
        T('Windows: kapatma düğmesi, Spotify’ın “sistem tepsisine küçült” ayarına uyuyor.','Windows: the close button follows Spotify’s close to tray setting.')]}],
    ['2.10','2026-12',{
      new:[
        T('Görüntülü podcast’ler Şimdi Çalan’da ve pencerenin tamamında oynar.','Video podcasts play in Now Playing and over the whole window.'),
        T('Apple Podcasts görünümünde program ve bölüm sayfaları.','Show and episode pages laid out as in Apple Podcasts.'),
        T('Bölüm çalarken 15 saniye geri, 30 saniye ileri ve hız düğmeleri.','15 seconds back, 30 seconds forward and speed while an episode plays.'),
        T('Bölümün konuşma dökümü Şimdi Çalan’da, sesle birlikte ilerler.','An episode’s transcript in Now Playing, following the audio.'),
        T('Kapağa tıklayınca Spicy Lyrics’in sinema görünümü açılabilir.','Clicking the artwork can open Spicy Lyrics’ Cinema View.')],
      fixed:[
        T('Spotify’ın bazı menüleri temanın cam görünümünü almıyordu.','Some of Spotify’s menus missed the theme’s glass.'),
        T('Fotoğrafı olmayan sanatçıların dairesinde beyaz noktalar görünüyordu.','White dots showed on the circles of artists without a photo.')]}],
    ['2.9','2026-11',{
      new:[
        T('Açık görünüm.','A light appearance.'),
        T('Şimdi Çalan paneli: sözler, Sıradaki ve hareketli kapak.','The Now Playing pane: lyrics, Playing Next and moving artwork.'),
        T('Araç çubuğunda, oynatıcıda ve menülerde Liquid Glass.','Liquid Glass on the toolbar, the player and the menus.'),
        T('Apple Music düzeninde arama sonuçları ve kategoriler.','Search results and categories laid out as in Apple Music.'),
        T('Ana Sayfa’da Apple Music kartları ve mix kapakları.','Apple Music’s cards and mix covers on Home.'),
        T('Kenar çubuğunda sabitlenen ve son çalınan listeler; + ile yeni liste ya da klasör.','Pinned and recent playlists in the sidebar, and a + for a new playlist or folder.'),
        T('Bu ayarlar penceresi.','This settings window.'),
        T('Optimize mod, hafif cam ve hareketi azalt.','Optimized mode, light glass and Reduce motion.'),
        T('Windows: macOS’un ya da Windows 11’in pencere düğmeleri.','Windows: macOS’s or Windows 11’s window buttons.'),
        T('Diskografiyi albüm sayfaları gibi gösteren liste görünümü.','A discography list that shows each release as an album page.')],
      better:[
        T('Albüm ve listelerde büyük kapak, sade şarkı listesi ve kapağın rengi.','Albums and playlists get larger artwork, a clean track list and the artwork’s colour.'),
        T('Sanatçı sayfasında Hakkında penceresi ve benzer sanatçı istasyonları.','Artist pages get an About sheet and similar-artist stations.'),
        T('Sıradaki’nde şarkıları sürükleyerek sıralama.','Songs in Playing Next can be dragged into order.'),
        T('Daha akıcı kaydırma, daha az işlemci ve ekran kartı kullanımı.','Smoother scrolling, with less CPU and GPU use.')],
      fixed:[
        T('Spotify’ın yeni sürümlerinde kayan düzen düzeltildi.','Layouts that broke on newer Spotify versions work again.'),
        T('Spotify açıldığında oynatıcının ve sanatçı sayfalarının boş kalması giderildi.','The player and artist pages no longer stay empty after Spotify starts.'),
        T('Çalma düğmeleri Spotify yeşili yerine vurgu rengini alır.','Play buttons take the accent colour instead of Spotify’s green.')]}],
    ['2.8','2026-10',{
      new:[T('Fotoğraflı sayfa başlıkları ve sayfanın rengi.','Photo headers, with the page in their colour.'),T('Apple Music düzeninde albüm ve listeler.','Albums and playlists laid out as in Apple Music.')],
      better:[T('Ses kaydırıcısı düşük seslerde daha hassas.','The volume slider is finer at low volumes.')],
      fixed:[T('Sağ panel ve arkadaş listesindeki düzen hataları.','Layout faults in the right panel and the friends list.')]}],
    ['2.7','2026-10',{
      new:[T('Vurgu renkleri.','Accent colours.'),T('Apple Music görünümünde sanatçı sayfaları.','Artist pages styled as in Apple Music.'),
        T('Oynatıcıda kapak, ilerleme çizgisi ve süreler.','Artwork, a progress line and times in the player.'),T('Arşivde ada göre süzme ve A–Z sıralama.','Filtering by name and A–Z sorting in the library.'),
        T('Ses düğmesinin üzerinde fare tekerleğiyle ses ayarı.','The mouse wheel over the volume button changes the volume.')]}],
    ['2.6','2026-10',{
      new:[T('İlk sürüm: kenar çubuğu, yüzen oynatıcı, arşiv ve Spicy Lyrics düğmeleri.','First release: the sidebar, the floating player, the library and the Spicy Lyrics controls.')]}],
  ];
  function renderNews(body) {
    const kinds=[['new',T('Yeni','New')],['better',T('Geliştirildi','Improved')],['fixed',T('Düzeltildi','Fixed')]];
    for(const [version,date,notes] of releaseNotes()){
      const [year,month]=date.split('-'),section=el('section','am-news'),head=el('div','am-news-head'),title=el('h3','am-news-version','mcloud '+version),card=el('div','am-settings-card');
      let when=date;try{when=new Intl.DateTimeFormat(lang,{month:'long',year:'numeric'}).format(new Date(+year,month-1,1));}catch{}
      title.id='am-news-'+version.replace('.','-');section.setAttribute('aria-labelledby',title.id);
      head.append(title);if(version===VERSION)head.append(el('span','am-news-current',T('Yüklü','Installed')));head.append(el('span','am-news-date',when));
      for(const [kind,label] of kinds){
        if(!notes[kind])continue;const group=el('div','am-news-group'),list=el('ul','am-news-list');list.append(...notes[kind].map(text=>el('li','',text)));
        group.append(el('h4','am-news-kind',label),list);card.append(group);
      }
      section.append(head,card);body.append(section);
    }
  }
  // General ends with the version and, last, Restore Defaults… (asks first; the theme's settings only, not the sidebar's
  // width, sorting or other view state).
  function settingsAbout(body) {
    const card=el('div','am-settings-card am-settings-about'),about=el('div','am-settings-row'),reset=el('div','am-settings-row am-settings-actions');
    const textButton=(text,fn,cls='')=>{const b=el('button','am-settings-button'+cls,text);b.type='button';b.onclick=fn;return b;};
    about.append(el('div','am-settings-label','mcloud'),el('div','am-settings-value',VERSION+(BUILD==='dev'?'':' ('+BUILD.slice(0,7)+')')),textButton(T('Yenilikler','What’s New'),()=>openSettings('news')));
    const ask=textButton(T('Varsayılanlara Dön…','Restore Defaults…'),()=>{
      const no=textButton(T('Vazgeç','Cancel'),()=>{reset.replaceChildren(ask);ask.focus();}),yes=textButton(T('Varsayılanlara Dön','Restore Defaults'),()=>{
        const keys=new Set(settingDefs.map(d=>d.key)),kept=Object.fromEntries(Object.entries(settings).filter(([k])=>!keys.has(k)));
        try{localStorage.setItem('mcloud:settings',JSON.stringify(kept));}catch{}location.reload();
      },' am-settings-destructive');
      reset.replaceChildren(el('div','am-settings-note am-settings-confirm',T('mcloud’un bütün ayarları ilk haline döner ve Spotify yeniden yüklenir.','Every mcloud setting goes back to how it started, and Spotify reloads.')),no,yes);no.focus();
    });
    reset.append(ask);card.append(about,reset);body.append(card);
  }
  // The top bar moves the window. It stops 8px inside Spotify's window, which clips whatever goes past its edge, and
  // settingsAt (where it was dropped) is fitted again when that window is resized.
  function placeSettings(x,y) {
    const fit=(at,size,room)=>Math.round(Math.max(8,Math.min(room-size-8,at)));
    const at={x:fit(x,settingsBox.offsetWidth,innerWidth),y:fit(y,settingsBox.offsetHeight,innerHeight)};
    settingsBox.style.left=at.x+'px';settingsBox.style.top=at.y+'px';settingsBox.style.translate='none';return at;
  }
  addEventListener('resize',()=>{if(settingsAt&&settingsBack.isConnected)placeSettings(settingsAt.x,settingsAt.y);});
  function settingsHandle(bar) {
    bar.addEventListener('pointerdown',event=>{
      if(event.button!==0||event.target.closest('button,input'))return;
      settingsBox.getAnimations().forEach(a=>a.finish());const box=settingsBox.getBoundingClientRect();settingsDrag={x:event.clientX-box.left,y:event.clientY-box.top};bar.setPointerCapture?.(event.pointerId);
    });
    bar.addEventListener('pointermove',event=>{
      if(settingsDrag)settingsAt=placeSettings(event.clientX-settingsDrag.x,event.clientY-settingsDrag.y);
    });
    bar.addEventListener('pointerup',()=>{settingsDrag=null;});
    return bar;
  }
  function settingsSearch(placeholder) {
    const field=el('label','am-settings-search');field.innerHTML=svg('search');
    const input=el('input','am-settings-search-field');input.type='search';input.placeholder=placeholder;input.value=settingsQuery;input.setAttribute('aria-label',placeholder);
    input.oninput=()=>{settingsQuery=input.value;settingsBody?.();};
    input.addEventListener('keydown',event=>{if(event.key==='Escape'&&input.value){event.stopPropagation();input.value='';settingsQuery='';settingsBody?.();}});
    field.append(input);return field;
  }
  function settingsSearchResults(body,panes) {
    let any=false;
    for(const pane of panes){const hits=pane.defs.filter(settingMatches);if(!hits.length)continue;any=true;body.append(el('h4','am-settings-section',pane.label));settingCards(body,[['',hits]],{heading:false});}
    if(!any)body.append(el('div','am-settings-empty',T('Sonuç yok','No results')));
  }
  // The sidebar's panes: arrow keys move between them.
  function settingsTabs(nav,panes) {
    nav.setAttribute('role','tablist');nav.setAttribute('aria-orientation','vertical');
    for(const p of panes){
      const on=!settingsQuery&&p.id===settingsPane,b=el('button','am-settings-tab'+(on?' am-selected':'')+(p.gap?' am-settings-gap':''));b.type='button';b.setAttribute('role','tab');b.dataset.group=p.id;
      b.setAttribute('aria-selected',String(on));b.tabIndex=on||settingsQuery&&p===panes[0]?0:-1;
      b.innerHTML=`<span class="am-settings-icon" data-pane="${p.id}">${svg(p.icon)}</span>`;b.append(el('span','am-settings-tab-label',p.label));
      b.onclick=()=>{if(settingsPane===p.id&&!settingsQuery)return;settingsPane=p.id;settingsQuery='';renderSettings();settingsBox.querySelector('.am-settings-tab.am-selected')?.focus();};
      nav.append(b);
    }
    nav.addEventListener('keydown',event=>{
      const step={ArrowRight:1,ArrowDown:1,ArrowLeft:-1,ArrowUp:-1}[event.key];if(!step)return;event.preventDefault();
      const i=panes.findIndex(p=>p.id===settingsPane);settingsPane=panes[(i+step+panes.length)%panes.length].id;settingsQuery='';renderSettings();settingsBox.querySelector('.am-settings-tab.am-selected')?.focus();
    });
    return nav;
  }
  // macOS's traffic lights where System Settings has them, drawn as #am-traffic's (user.css): close, and minimise and zoom
  // greyed. Grey in the background, as the window's own: the class follows the window's focus.
  function settingsLights() {
    const box=el('div','am-settings-lights');box.setAttribute('role','group');box.setAttribute('aria-label',T('Pencere','Window'));
    for(const [kind,label,glyph] of [['close',T('Kapat','Close'),'<path d="M4.6 4.6l4.8 4.8M9.4 4.6l-4.8 4.8" stroke-width="1.6"/>'],['minimize',T('Küçült','Minimise'),''],['zoom',T('Büyüt','Zoom'),'']]){
      const b=el('button','am-traffic-'+kind+(kind==='close'?' am-settings-close':''));b.type='button';b.setAttribute('aria-label',label);
      b.innerHTML=`<svg viewBox="0 0 14 14" aria-hidden="true">${glyph}</svg>`;
      if(kind==='close')b.addEventListener('click',closeSettings);else{b.disabled=true;b.tabIndex=-1;}
      box.append(b);
    }
    box.classList.toggle('am-traffic-inactive',!document.hasFocus());
    return box;
  }
  addEventListener('focus',()=>document.querySelector('.am-settings-lights')?.classList.remove('am-traffic-inactive'));
  addEventListener('blur',()=>document.querySelector('.am-settings-lights')?.classList.add('am-traffic-inactive'));
  const settingsState=defs=>defs.map(d=>d.key+(dimmed(d)?'~':'')).join();
  function renderSettings() {
    const defs=shownDefs(),panes=settingPanes(defs);
    if(!panes.some(p=>p.id===settingsPane))settingsPane=panes[0]?.id||'';
    const pane=panes.find(p=>p.id===settingsPane),scroll=settingsBox.querySelector('.am-settings-body')?.scrollTop||0,active=document.activeElement;
    const focusKey=settingsBox.contains(active)&&active.closest('.am-settings-row')?.dataset.key,searching=settingsBox.contains(active)&&active.matches('.am-settings-search-field');
    settingsBox.replaceChildren();settingsShown=settingsState(defs);
    const title=el('h2','am-settings-title');title.id='am-settings-title';
    const close=settingsLights(),body=el('div','am-settings-body');
    const side=el('div','am-settings-side'),main=el('div','am-settings-main'),head=settingsHandle(el('div','am-settings-titlebar'));
    side.append(settingsHandle(el('div','am-settings-sidetop')),settingsSearch(T('Ara','Search')),settingsTabs(el('div','am-settings-nav'),panes));
    side.firstChild.append(close);head.append(title);main.append(head,body);settingsBox.append(side,main);
    // The title over the rows names the pane, or the search.
    settingsBody=()=>{
      settingsSyncs=[];body.replaceChildren();title.textContent=settingsQuery.trim()?T('Arama sonuçları','Search results'):pane?.label||'mcloud';
      for(const b of settingsBox.querySelectorAll('.am-settings-tab')){const on=!settingsQuery.trim()&&b.dataset.group===settingsPane;b.classList.toggle('am-selected',on);b.setAttribute('aria-selected',String(on));}
      if(settingsQuery.trim())settingsSearchResults(body,panes);else if(pane?.render)pane.render(body);else if(pane){settingCards(body,paneSections(pane));if(pane.id==='general')settingsAbout(body);}
    };
    settingsBody();body.scrollTop=scroll;
    if(searching){const input=settingsBox.querySelector('.am-settings-search-field');input?.focus({preventScroll:true});input?.setSelectionRange(input.value.length,input.value.length);}
    else if(focusKey){const c=body.querySelector('.am-settings-row[data-key="'+focusKey+'"] .am-settings-control');(c?.querySelector('[aria-checked="true"]')||c)?.focus({preventScroll:true});}
  }
  // "?" bubbles: one open at a time; a click elsewhere or Escape closes it.
  let helpOpen=null;
  function closeHelp() {if(!helpOpen)return;const [bubble,more]=helpOpen;helpOpen=null;bubble.classList.remove('am-open');more.setAttribute('aria-expanded','false');}
  settingsBox.addEventListener('pointerdown',event=>{if(helpOpen&&!event.target.closest('.am-settings-help,.am-settings-help-button'))closeHelp();});
  // A row: the label (with a "?" when there is more to say) and its one-line note; the control.
  function settingRow(def) {
    const wide=def.wide||def.style==='tiles'||def.style==='segmented'&&def.options.length>3,dim=dimmed(def);
    const row=el('div','am-settings-row am-settings-'+def.type+(wide?' am-settings-wide':'')+(dim?' am-settings-dim':'')),text=el('div','am-settings-text'),id='am-setting-'+def.key;
    const line=el('div','am-settings-label-line'),label=el('div','am-settings-label',def.label);label.id=id+'-label';line.append(label);text.append(line);row.dataset.key=def.key;
    if(dim){row.inert=true;row.setAttribute('aria-disabled','true');}
    if(def.note)text.append(el('div','am-settings-note',def.note));
    if(def.help){
      const help=el('div','am-settings-help',def.help),more=el('button','am-settings-help-button','?');help.id=id+'-help';help.setAttribute('role','note');more.type='button';
      more.setAttribute('aria-label',T('Daha fazla bilgi: ','More about ')+def.label);more.setAttribute('aria-expanded','false');more.setAttribute('aria-controls',help.id);
      more.onclick=()=>{const was=helpOpen?.[0]===help;closeHelp();if(was)return;help.style.setProperty('--am-help-x',more.offsetLeft+8+'px');help.classList.add('am-open');more.setAttribute('aria-expanded','true');helpOpen=[help,more];};
      line.append(more,help);
    }
    const now=()=>def.value?def.value():settings[def.key];let control;
    if(def.type==='custom'){const r=def.render(def);control=r.node;settingsSyncs.push(r.sync);}
    else if(def.type==='toggle'){
      control=el('button','am-settings-switch');control.type='button';control.setAttribute('role','switch');
      control.onclick=()=>setSetting(def.key,!settings[def.key]);settingsSyncs.push(()=>control.setAttribute('aria-checked',String(!!now())));
    } else if(def.style==='segmented'||def.style==='swatches'||def.style==='tiles'){
      control=el('div','am-settings-'+def.style);control.setAttribute('role','radiogroup');
      const options=def.options.map(([value,name,color])=>{
        const b=el('button','am-settings-option',def.style==='swatches'||def.style==='tiles'?'':name);b.type='button';b.setAttribute('role','radio');b.dataset.value=String(value);
        if(color){b.style.setProperty('--am-swatch',color);b.title=name;b.setAttribute('aria-label',name);}
        if(def.style==='tiles'){const tile=el('span','am-settings-tile');tile.innerHTML=def.tile?.(value)||'';b.append(tile,el('span','am-settings-tile-label',name));}
        b.onclick=()=>setSetting(def.key,value);return [value,b];
      });
      control.append(...options.map(o=>o[1]));
      // A tile that shows another setting (Page colour's Full, in the fill picked) is drawn again when that changes.
      let drawn=def.tileWith?.();
      if(def.tileWith)settingsSyncs.push(()=>{const w=def.tileWith();if(w===drawn)return;drawn=w;options.forEach(([value,b])=>{b.querySelector('.am-settings-tile').innerHTML=def.tile(value);});});
      settingsSyncs.push(()=>options.forEach(([value,b])=>{const on=now()===value;b.setAttribute('aria-checked',String(on));b.tabIndex=on?0:-1;}));
      control.addEventListener('keydown',event=>{
        const step={ArrowRight:1,ArrowDown:1,ArrowLeft:-1,ArrowUp:-1}[event.key];if(!step)return;event.preventDefault();
        const i=def.options.findIndex(o=>o[0]===now()),next=(i+step+def.options.length)%def.options.length;setSetting(def.key,def.options[next][0]);options[next][1].focus();
      });
    } else {
      const popup=popupButton('am-settings-select',def.options,now,value=>setSetting(def.key,value));control=popup.node;settingsSyncs.push(popup.sync);
    }
    control.classList.add('am-settings-control');control.setAttribute('aria-labelledby',label.id+(control.dataset.amPopup===''?' '+id:''));control.id=id;
    row.append(text,control);settingsSyncs[settingsSyncs.length-1]();return row;
  }
  // Rows with a when() come and go, and dim() ones grey out, as other settings change: then the window is drawn again,
  // else its controls follow.
  document.addEventListener('am-settings',()=>{if(!settingsBack.isConnected)return;if(settingsState(shownDefs())!==settingsShown)renderSettings();else settingsSyncs.forEach(fn=>fn());});
  // group: a settings group, or a setting's key, to open the pane that holds it.
  function openSettings(group) {
    const def=settingDefs.find(d=>d.key===group);if(def)group=def.group;
    if(group){settingsQuery='';settingsPane=group;}
    if(!settingsBack.isConnected){settingsReturn=document.activeElement;closePopover();settingsAt=null;settingsBox.style.cssText='';document.body.append(settingsBack);}
    renderSettings();
    if(def)settingsBox.querySelector(`.am-settings-row[data-key="${def.key}"]`)?.scrollIntoView({block:'nearest'});
    if(!settingsBox.contains(document.activeElement))settingsBox.focus({preventScroll:true});
    return settingsBack.isConnected&&!!settingsBox.querySelector('.am-settings-row,.am-news');
  }
  function closeSettings() {
    if(!settingsBack.isConnected)return;settingsBack.remove();
    if(settingsReturn?.isConnected)settingsReturn.focus?.({preventScroll:true});settingsReturn=null;
  }
  settingsBox.addEventListener('keydown',event=>{if(event.key==='Escape'){event.stopPropagation();if(helpOpen)closeHelp();else closeSettings();}});
  // ⌘⌥, (Ctrl+Alt+, on Windows) opens and closes it: ⌘, is Spotify's own Settings. The key too, not only its place:
  // Turkish Q has the comma where US keyboards have the backslash (code 'Backslash', key ',').
  document.addEventListener('keydown',event=>{
    if(event.code!=='Comma'&&event.key!==','||!event.altKey||!(event.metaKey||event.ctrlKey)||event.shiftKey)return;
    event.preventDefault();if(settingsBack.isConnected)closeSettings();else openSettings();
  },true);
  // Profile menu → mcloud opens the window. The old mcloud submenu, drawn from the same definitions, is the fallback for
  // Spicetify builds whose menu items cannot register and for a window that failed to open. Older Spicetify builds
  // without Menu keep the defaults (and the window's shortcut).
  function settingsMenu() {
    const order=d=>settingGroups.findIndex(g=>g.id===d.group),items=[],sync=[];
    for(const def of settingDefs.filter(d=>d.menu!==false&&!d.hidden).sort((a,b)=>order(a)-order(b))){
      const now=()=>def.value?def.value():settings[def.key];
      if(def.type==='custom'){for(const m of def.menu?.()||[]){const item=new S.Menu.Item(m.name,m.checked(),()=>m.toggle());sync.push(()=>item.setState(m.checked()));items.push(item);}continue;}
      if(def.type==='toggle'){const item=new S.Menu.Item(def.label,!!now(),()=>setSetting(def.key,!settings[def.key]));sync.push(()=>item.setState(!!now()));items.push(item);}
      else for(const [value,name] of def.options){const item=new S.Menu.Item(def.label+': '+name,now()===value,()=>setSetting(def.key,value));sync.push(()=>item.setState(now()===value));items.push(item);}
    }
    document.addEventListener('am-settings',()=>sync.forEach(fn=>fn()));
    return new S.Menu.SubMenu('mcloud',items);
  }
  if(S.Menu?.Item){
    let entry=null,fallback=null;
    const useMenu=()=>{try{entry?.deregister?.();}catch{}entry=null;if(!fallback&&S.Menu.SubMenu){fallback=settingsMenu();fallback.register();}};
    if(typeof S.Menu.Item.prototype?.register==='function'){
      entry=new S.Menu.Item(T('mcloud Ayarları','mcloud Settings'),false,()=>{
        let opened=false;try{opened=openSettings();}catch(e){console.warn('[AppleMusicMac] Settings',e);}
        if(!opened){closeSettings();useMenu();notify(T('Ayarlar penceresi açılamadı; ayarlar profil menüsündeki mcloud altında.','The settings window couldn\'t open; the settings are under mcloud in the profile menu.'));}
      });
      try{entry.register();}catch{useMenu();}
    } else useMenu();
  }
  // The appearance setting: in the settings window when it is there (issue #76's defineSetting), otherwise its own submenu.
  {const [label,names]=appearanceLabels().appearance;
    if(typeof defineSetting==='function')defineSetting({key:'appearance',group:'general',rank:-3,tile:mini.appearance,label,type:'choice',default:'dark',style:'tiles',options:appearanceModes.map(m=>[m,names[m]]),apply:v=>{settings.appearance=v;applyAppearance();}});
    else if(S.Menu?.SubMenu&&S.Menu?.Item){
      const items=appearanceModes.map(m=>new S.Menu.Item(label+': '+names[m],settings.appearance===m,()=>{setAppearance('appearance',m);items.forEach((item,i)=>item.setState(appearanceModes[i]===m));}));
      new S.Menu.SubMenu(T('mcloud görünüm','mcloud appearance'),items).register();
    }
  }
  if(S.Menu?.SubMenu&&S.Menu?.Item&&ownSettings.length){
    const items=ownSettings.flatMap(def=>def.type==='toggle'?[[def.label,()=>settings[def.key],()=>changeSetting(def.key,!settings[def.key])]]
      :def.options.map(([value,label])=>[def.label+': '+label,()=>settings[def.key]===value,()=>changeSetting(def.key,value)]))
      .map(([label,on,run])=>{const item=new S.Menu.Item(label,on(),run);document.addEventListener('am-settings',()=>item.setState(on()));return item;});
    new S.Menu.SubMenu(T('mcloud: Albümler','mcloud: Albums'),items).register();
  }
  document.body.classList.add('am-ready');bindToolbar();go('/');
})();
