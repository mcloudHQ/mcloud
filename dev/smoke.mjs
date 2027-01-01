// Smoke test: runs theme.js + user.css against dev/preview.html in Chromium.
// It catches runtime errors and broken wiring, not Spotify DOM drift.
//
//   npm i --no-save playwright@1.49.1 && npx playwright install chromium
//   node dev/smoke.mjs [screenshot-dir]
import { chromium } from 'playwright';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';
import assert from 'node:assert/strict';

const here = path.dirname(fileURLToPath(import.meta.url));
const shots = process.argv[2];
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errors = [];
page.on('pageerror', e => errors.push(e.message));
page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
const shot = async name => { if (shots) await page.screenshot({ path: path.join(shots, name + '.png') }); };

async function check(name, fn) {
  try { await fn(); console.log('ok  ', name); }
  catch (e) { console.log('FAIL', name); throw e; }
}
// The settings window (#am-settings), as the profile menu's mcloud entry opens it: pick finds a setting's row on whichever
// tab holds it and picks an option by its label (a toggle flips), then closes the window; state reads what the row shows.
const settingsOf = p => {
  const find = key => {
    if (!document.getElementById('am-settings')) window.__menuItems.find(i => ['mcloud Ayarları', 'mcloud Settings'].includes(i.name)).onClick();
    const row = () => document.querySelector(`#am-settings .am-settings-row[data-key="${key}"]`);
    for (let i = 0; !row() && i < document.querySelectorAll('#am-settings .am-settings-tab').length; i++) document.querySelectorAll('#am-settings .am-settings-tab')[i].click();
    return row().querySelector('.am-settings-control');
  };
  return {
    pick: (key, option, keep) => p.evaluate(([find, key, option, keep]) => {
      const c = eval(find)(key);
      if (c.matches('[data-am-popup]')) { c.click(); [...document.querySelectorAll('#am-popover .am-popover-item')].find(b => b.textContent === option).click(); }
      else if (c.matches('[role="switch"]')) c.click();
      else [...c.children].find(b => (b.textContent || b.getAttribute('aria-label')) === option).click();
      if (!keep) document.querySelector('#am-settings .am-settings-close')?.click();
    }, [find.toString(), key, option, keep]),
    state: key => p.evaluate(([find, key]) => {
      const c = eval(find)(key), on = c.querySelector('[aria-checked="true"]');
      return c.matches('[data-am-popup]') ? c.textContent : c.matches('[role="switch"]') ? c.getAttribute('aria-checked') === 'true' : on && (on.textContent || on.getAttribute('aria-label'));
    }, [find.toString(), key]),
    close: () => p.evaluate(() => document.querySelector('#am-settings .am-settings-close')?.click()),
  };
};
const settingsWindow = settingsOf(page);

try {
  await page.goto(pathToFileURL(path.join(here, 'preview.html')).href);
  await page.waitForSelector('body.am-ready #am-sidebar');

  await check('shell renders', async () => {
    assert.equal(await page.locator('#am-sidebar .am-navigation > .am-nav-row').count(), 8);
    assert.ok(await page.locator('#am-player .am-has-track').isVisible());
    assert.equal(await page.textContent('.am-track-title .am-marquee-inner > span'), 'Nights');
    await page.waitForFunction(() => !document.querySelector('.am-track-art img').hidden);
  });
  await shot('home');

  await check('scrolling titles share one beat; Reduce motion stops them (#217)', async () => {
    // Each step re-runs the player's glass: the title and the subtitle step together, one device pixel at a time.
    // The marquee refits on its ResizeObserver, which only sees the hidden line if a frame is drawn meanwhile: wait two
    // frames each way, not a fixed time (headless Chromium on Windows can go 80ms without a frame).
    const force = on => page.evaluate(on => Promise.all(['.am-track-title', '.am-track-subtitle'].map((s, i) => new Promise(r => {
      const m = document.querySelector('#am-player ' + s), f = m.querySelector('.am-marquee-inner > span');
      const frames = () => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)));
      f.style.display = on ? 'inline-block' : ''; f.style.minWidth = on ? (900 + i * 130) + 'px' : '';
      m.style.display = 'none'; frames().then(() => { m.style.display = ''; return frames(); }).then(() => setTimeout(r, 150));
    }))), on);
    await force(true);
    const beat = await page.evaluate(() => [...document.querySelectorAll('#am-player .am-marquee-on .am-marquee-inner')].map(n => {
      const a = n.getAnimations()[0], step = 1000 / 28 / devicePixelRatio, k = x => Math.abs(x / step - Math.round(x / step)) < 1e-6;
      return a && k(a.startTime) && k(a.effect.getTiming().duration) && a.effect.getKeyframes()[1].easing.startsWith('steps(');
    }));
    assert.deepEqual(beat, [true, true]);
    await settingsWindow.pick('reduceMotion');
    assert.deepEqual(await page.evaluate(() => [document.body.classList.contains('am-reduce-motion'), document.querySelectorAll('#am-player .am-marquee-on').length,
      getComputedStyle(document.querySelector('#am-player .am-track-title .am-marquee-inner')).textOverflow]), [true, 0, 'ellipsis']);
    await settingsWindow.pick('reduceMotion');
    assert.equal(await page.evaluate(() => document.querySelectorAll('#am-player .am-marquee-on').length), 2);
    // Optimized mode holds Light glass and Reduce motion; the two rows show it, dimmed, and keep their own values.
    await settingsWindow.pick('optimized');
    assert.deepEqual(await page.evaluate(() => [document.body.classList.contains('am-glass-lite'), document.body.classList.contains('am-reduce-motion'), document.querySelectorAll('#am-player .am-marquee-on').length]), [true, true, 0]);
    assert.deepEqual([await settingsWindow.state('glass'), await settingsWindow.state('reduceMotion')], ['Hafif', true]);
    assert.equal(await page.evaluate(() => ['glass', 'reduceMotion'].every(k => document.querySelector(`#am-settings .am-settings-row[data-key="${k}"]`).matches('.am-dim,[aria-disabled="true"]') || !!document.querySelector(`#am-settings .am-settings-row[data-key="${k}"] [disabled]`))), true);
    await settingsWindow.close();
    await settingsWindow.pick('optimized');
    assert.deepEqual(await page.evaluate(() => [document.body.classList.contains('am-glass-lite'), document.body.classList.contains('am-reduce-motion'), document.querySelectorAll('#am-player .am-marquee-on').length]), [false, false, 2]);
    await force(false);
  });

  await check('Spotify\'s green play buttons take the accent', async () => {
    const bg = await page.evaluate(() => {
      const b = document.body.appendChild(document.createElement('span'));
      b.className = 'encore-bright-accent-set'; b.style.background = 'var(--background-base)';
      const value = getComputedStyle(b).backgroundColor; b.remove(); return value;
    });
    assert.equal(bg, 'rgb(250, 45, 72)');
    // So does its playing equaliser, a green GIF: a filter fills its shape with the accent.
    const equaliser = await page.evaluate(() => {
      const img = document.body.appendChild(document.createElement('img')); img.src = 'data:image/gif;base64,R0lGODlhAQABAAAAACw=#/images/equaliser-animated-green.gif';
      const value = [getComputedStyle(img).filter, getComputedStyle(document.querySelector('#am-accent-fill feFlood')).floodColor]; img.remove(); return value;
    });
    assert.deepEqual(equaliser, ['url("#am-accent-fill")', 'rgb(250, 45, 72)']);
    // And Save to Your Library's tick: a Lottie animation in a shadow root, as Spotify mounts it, with green baked in.
    // Its green turns into the accent; its white plus and dark tick stay.
    const box = await page.evaluate(() => {
      const b = document.body.appendChild(document.createElement('button')); b.id = 'mock-save';
      b.style.cssText = 'position:fixed;left:600px;top:300px;padding:0;border:0;background:#1f1f1f;z-index:99';
      b.innerHTML = '<span><div style="position: relative; pointer-events: none; width: 48px; height: 16px;"><div></div></div></span>';
      b.querySelector('div > div').attachShadow({ mode: 'open' }).innerHTML = '<div style="display:flex"><i style="width:16px;height:16px;background:#1ed760"></i><i style="width:16px;height:16px;background:#fff"></i><i style="width:16px;height:16px;background:#121212"></i></div>';
      const r = b.getBoundingClientRect(); return { x: r.left, y: r.top, width: 48, height: 16 };
    });
    const shot = await page.screenshot({ clip: box });
    const pixels = await page.evaluate(async png => {
      const img = new Image(); img.src = 'data:image/png;base64,' + png; await img.decode();
      const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; const x = c.getContext('2d'); x.drawImage(img, 0, 0);
      document.getElementById('mock-save').remove();
      return [8, 24, 40].map(px => [...x.getImageData(px * img.width / 48, img.height / 2, 1, 1).data.slice(0, 3)]);
    }, shot.toString('base64'));
    const expected = [[250, 45, 72], [255, 255, 255], [18, 18, 18]];
    assert.ok(pixels.every((c, i) => c.every((v, j) => Math.abs(v - expected[i][j]) <= 4)), JSON.stringify(pixels));
  });

  await check('photo header takes its colour from the bottom edge and fades into it', async () => {
    await page.waitForFunction(() => document.documentElement.style.getPropertyValue('--am-header-base').startsWith('hsl'));
    const color = await page.evaluate(() => [document.documentElement.style.getPropertyValue('--am-header-base'),
      getComputedStyle(document.querySelector('.before-scroll-node > :has(> [data-testid="background-image"])'), '::after').backgroundImage]);
    assert.equal(color[0], 'hsl(285 50% 19%)');
    assert.match(color[1], /gradient/);
  });

  await check('photo header is sampled again when Spotify swaps the header node', async () => {
    // Spotify replaces .before-scroll-node after navigating and fills the new one later.
    await page.evaluate(() => {
      const old = document.querySelector('.before-scroll-node'), photo = old.firstElementChild;
      const next = document.createElement('div'); next.className = 'before-scroll-node';
      old.replaceWith(next); window.__photo = photo;
    });
    await page.waitForFunction(() => !document.body.classList.contains('am-image-header'));
    await page.evaluate(() => document.querySelector('.before-scroll-node').append(window.__photo));
    await page.waitForFunction(() => document.body.classList.contains('am-image-header'));
  });

  await check('a photo seen before gets its colour at once, a new one waits on the neutral colour', async () => {
    const image = '.before-scroll-node [data-testid="background-image"]';
    // Swaps the photo and reads the colour right after the theme's MutationObserver ran (its microtask comes first).
    const show = url => page.$eval(image, (e, url) => {
      e.style.backgroundImage = url;
      return new Promise(r => queueMicrotask(() => r(document.documentElement.style.getPropertyValue('--am-header-base'))));
    }, url);
    const saved = JSON.parse(await page.evaluate(() => localStorage.getItem('mcloud:header-colors')));
    assert.ok(saved.some(([, color]) => color === 'hsl(285 50% 19%)'));
    const known = await page.$eval(image, e => e.style.backgroundImage);
    assert.equal(await show('url("data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAEElEQVR4nGOQq7ABIgYIBQAWjgNJBxYE+AAAAABJRU5ErkJggg==")'), 'var(--am-bg)');
    await page.waitForFunction(() => document.documentElement.style.getPropertyValue('--am-header-base').startsWith('hsl(140'));
    assert.equal(await show(known), 'hsl(285 50% 19%)');
    assert.ok(await page.evaluate(() => document.body.classList.contains('am-image-header')));
    // Under the glass sidebar the main view carries the page colour, so the sidebar does not turn grey on scroll.
    assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('.am-native-main')).backgroundColor), 'rgb(61, 24, 73)');
  });

  await check('track list header turns to glass only while it sticks', async () => {
    const header = '[role="grid"] > .main-trackList-trackListHeader';
    const viewport = '.main-view-container__scroll-node > [data-overlayscrollbars-viewport]';
    assert.equal(await page.$eval(header, e => getComputedStyle(e).backgroundColor), 'rgba(0, 0, 0, 0)');
    // The preview's viewport grows with its content; give it a height and the rows some length so it scrolls, only
    // for this check (a longer page lets later clicks scroll the outer layout).
    await page.$eval(viewport, e => { e.style.height = '600px'; document.querySelector('.mock-rows').style.height = '1600px'; e.scrollTop = e.scrollHeight; });
    await page.waitForFunction(h => document.querySelector(h).hasAttribute('data-am-stuck'), header);
    assert.match(await page.$eval(header, e => getComputedStyle(e).transitionProperty), /backdrop-filter/);
    // Its hairline spans the band once stuck.
    await page.waitForFunction(h => getComputedStyle(document.querySelector(h)).boxShadow === 'rgba(255, 255, 255, 0.09) 0px -1px 0px 0px inset', header);
    await page.waitForFunction(h => getComputedStyle(document.querySelector(h)).backgroundColor === 'color(srgb 0.164706 0.164706 0.164706 / 0.62)', header);
    await page.$eval(viewport, e => { e.scrollTop = 0; });
    await page.waitForFunction(h => !document.querySelector(h).hasAttribute('data-am-stuck'), header);
    await page.$eval(viewport, e => { e.style.height = ''; document.querySelector('.mock-rows').style.height = ''; });
  });

  await check('scrubber: hover shows times, click seeks', async () => {
    await page.hover('.am-seek');
    await page.waitForFunction(() => document.querySelector('.am-player-track').classList.contains('am-scrubbing'));
    await page.waitForFunction(() => document.querySelector('.am-time-elapsed').textContent === '1:23');
    assert.equal(await page.textContent('.am-time-remaining'), '−2:42');
    const box = await page.locator('.am-seek').boundingBox();
    await page.mouse.click(box.x + box.width * 0.75, box.y + box.height / 2);
    await page.waitForFunction(() => Math.abs(window.__mockState.progress / window.__mockState.duration - 0.75) < 0.02);
    await page.mouse.move(10, 10);
    await page.waitForFunction(() => !document.querySelector('.am-player-track').classList.contains('am-scrubbing'));
  });

  await check('player right-click and song links follow playerMenu and lcdLinks (issue #85)', async () => {
    const items = () => page.locator('#am-popover .am-popover-item').allTextContents();
    const right = async sel => { await page.click(sel, { button: 'right' }); return page.evaluate(() => !document.getElementById('am-popover').hidden); };
    const where = () => page.evaluate(() => Spicetify.Platform.History.location.pathname), before = await where();
    const links = '.am-track-subtitle .am-marquee-inner > span:first-child .am-lcd-link';
    // Spotify (the default): the song's menu opens over the song only (elsewhere the player's options, #179); each name
    // is a link, the title opens the album.
    assert.equal(await right('#am-player .am-transport .am-dim'), true, 'spotify: shuffle');
    assert.equal((await items())[0], 'Albüm kapağı', 'spotify: shuffle opens the player options');
    await page.keyboard.press('Escape');
    assert.equal(await right('.am-track-art'), true, 'spotify: artwork');
    await page.keyboard.press('Escape');
    assert.equal(await right('.am-track-subtitle'), true, 'spotify: subtitle');
    await page.keyboard.press('Escape');
    assert.deepEqual(await page.locator(links).evaluateAll(n => n.map(l => l.textContent + ' ' + l.dataset.uri)), ['Frank Ocean spotify:artist:0', 'Blonde spotify:album:0']);
    await page.click(links + ' >> nth=0');
    assert.equal(await where(), '/artist/0');
    await page.click('.am-track-title');
    assert.equal(await where(), '/album/0');
    assert.equal(await page.evaluate(() => document.getElementById('am-popover').hidden), true, 'links open no menu');
    // Apple Music: the song's menu anywhere on the player; the title and the subtitle ask where to go.
    await settingsWindow.pick('playerMenu', 'Her yerde');
    await settingsWindow.pick('lcdLinks', 'Nereye gideceğini sorar');
    assert.equal(await right('#am-player .am-transport .am-dim'), true, 'apple: shuffle');
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('.am-track-subtitle .am-lcd-link').count(), 0);
    for (const line of ['.am-track-title', '.am-track-subtitle']) {
      await page.click(line);
      assert.deepEqual(await items(), ['Albüme Git', 'Sanatçıya Git'], line);
      await page.keyboard.press('Escape');
    }
    await settingsWindow.pick('lcdLinks', 'Sayfayı açar');
    await settingsWindow.pick('playerMenu', 'Şarkının üstünde');
    await page.evaluate(path => Spicetify.Platform.History.push(path), before);
  });

  await check('artwork opens Spicy Lyrics\' full screen or Cinema View (fullscreenView, #254), Shift-click the other', async () => {
    // Without Spicy Lyrics the row is dimmed: Spotify's own full screen has no Cinema View.
    const entry = async () => { await page.click('#am-player .am-transport .am-dim', { button: 'right' }); const has = (await page.locator('#am-popover').innerText()).includes('Kapağa tıklama'); await page.keyboard.press('Escape'); return has; };
    assert.equal(await entry(), false, 'no entry in the player\'s options without Spicy Lyrics');
    // Spicy follows Shift with keydown/keyup on window and opens Cinema View when it is held at the click.
    await page.evaluate(() => { const f = document.createElement('button'); f.id = 'SpicyLyrics_FullscreenButton'; let shift = false;
      addEventListener('keydown', e => { if (e.key === 'Shift') shift = true; }); addEventListener('keyup', e => { if (e.key === 'Shift') shift = false; });
      window.__spicyOpened = []; window.__spicyShift = () => shift; f.onclick = () => window.__spicyOpened.push(shift ? 'cinema' : 'full'); document.body.append(f); });
    assert.equal(await entry(), true, 'an entry in the player\'s options with Spicy Lyrics');
    const open = async shift => { await page.click('#am-fullscreen-toggle', shift ? { modifiers: ['Shift'] } : {}); return page.evaluate(() => [window.__spicyOpened.splice(0).join(), window.__spicyShift()]); };
    assert.deepEqual(await open(false), ['full', false], 'full screen by default');
    assert.deepEqual(await open(true), ['cinema', false], 'Shift-click: Cinema View, as Spicy\'s own button');
    await settingsWindow.pick('fullscreenView', 'Cinema View');
    assert.deepEqual(await open(false), ['cinema', false], 'Cinema View');
    assert.deepEqual(await open(true), ['full', false], 'Shift-click: full screen');
    await settingsWindow.pick('fullscreenView', 'Tam ekran');
    assert.equal(JSON.parse(await page.evaluate(() => localStorage.getItem('mcloud:settings'))).fullscreenView, 'full');
    await page.evaluate(() => document.getElementById('SpicyLyrics_FullscreenButton').remove());
  });

  await check('Friend Activity opens as a sheet from the sidebar\'s account row', async () => {
    const friends = '#am-sidebar [aria-label="Arkadaş etkinliği"]';
    await page.click(friends);
    // The button presses at once, before Spotify has fetched and mounted the feed.
    assert.equal(await page.evaluate(() => [document.querySelector('#am-sidebar [aria-label="Arkadaş etkinliği"]').getAttribute('aria-pressed'), !!document.querySelector('.right aside[aria-label="Dinleme etkinliği"]')].join()), 'true,false');
    await page.waitForFunction(() => document.body.classList.contains('am-panel-open') && document.querySelector('.am-native-right').classList.contains('am-native-panel-open'));
    const box = await page.locator('.am-native-right').boundingBox();
    assert.ok(box.width > 200 && box.height > 200);
    // It fades in where it ends up; a sliding edge on fractional pixels shimmers.
    assert.equal(box.x, 1440 - 16 - box.width, 'sheet moves while opening');
    assert.equal(await page.getAttribute(friends, 'aria-pressed'), 'true');
    // Spotify's panel holder is solid; left alone it hides the sheet's glass.
    // No dark band under the header on glass: the rows fade out under it instead.
    assert.deepEqual(await page.evaluate(() => [getComputedStyle(document.querySelector('[data-testid="mock-panel-header"]')).boxShadow, getComputedStyle(document.querySelector('[data-testid="mock-panel-list"] [data-overlayscrollbars-viewport]')).maskImage.startsWith('linear-gradient')]), ['none', true]);
    // The scrollbar starts below the fade, and the feed's empty first item takes no room.
    assert.deepEqual(await page.evaluate(() => { const list = document.querySelector('[data-testid="mock-panel-list"]'); return [Math.round(list.querySelector('.os-scrollbar').getBoundingClientRect().top - list.getBoundingClientRect().top), getComputedStyle(list.querySelector('li')).display]; }), [16, 'none']);
    // The list starts under the header, so its top padding is the fade and not a gap below the tabs.
    assert.equal(await page.evaluate(() => Math.round(document.querySelector('[data-testid="mock-panel-list"]').getBoundingClientRect().top - document.querySelector('[data-testid="mock-panel-header"]').getBoundingClientRect().bottom)), -16);
    assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll('.am-native-panel-open [data-am-fill]')].map(e => getComputedStyle(e).backgroundColor).filter(c => c !== 'rgba(0, 0, 0, 0)')), [], 'panel holder paints over the glass');
    // Apple's panel: 64% #2f2f2f over the page, on a layer behind the feed (on the sheet, every hovered row re-ran the
    // blur), flat artwork, a hairline between rows (not above the first) in either list shape, no grey on hover.
    assert.deepEqual(await page.evaluate(() => {
      const row = '<li role="row"><div data-encore-id="listRow" class="mock-hover-row"><div class="e-10860-legacy-list-row__header-side"><div style="box-shadow:0 4px 60px #0008"><img alt=""></div></div></div></li>';
      const ul = document.querySelector('[data-testid="mock-panel-list"] ul');
      ul.insertAdjacentHTML('beforeend', row + row);
      ul.insertAdjacentHTML('afterend', `<ul role="treegrid" id="mock-queue"><div><div>${row}</div></div><div><div>${row}</div></div></ul><style id="mock-hover">.mock-hover-row::after{content:"";background:#f2f2f2}</style>`);
      const rows = ul.querySelectorAll('li[role="row"]'), queue = document.querySelectorAll('#mock-queue li[role="row"]'), line = getComputedStyle(rows[1], '::before');
      const sheet = document.querySelector('.am-native-panel-open'), glass = getComputedStyle(sheet, '::before');
      const out = [getComputedStyle(sheet).backgroundColor, getComputedStyle(sheet).backdropFilter, glass.backgroundColor, glass.backdropFilter, getComputedStyle(rows[0].querySelector('img').parentElement).boxShadow, getComputedStyle(rows[0], '::before').content, line.height, line.backgroundColor, getComputedStyle(queue[0], '::before').content, getComputedStyle(queue[1], '::before').height];
      rows.forEach(r => r.remove()); return out;
    }), ['rgba(0, 0, 0, 0)', 'none', 'color(srgb 0.184314 0.184314 0.184314 / 0.64)', 'blur(20px) saturate(1.6)', 'none', 'none', '1px', 'rgba(255, 255, 255, 0.1)', 'none', '1px']);
    // Off-screen rows of a long queue skip style and layout.
    assert.deepEqual(await page.evaluate(() => { const st = getComputedStyle(document.querySelector('#mock-queue li[role="row"]')); return [st.contentVisibility, st.containIntrinsicHeight]; }), ['auto', 'auto 64px']);
    await page.hover('#mock-queue li');
    assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('#mock-queue .mock-hover-row'), '::after').backgroundColor), 'rgba(0, 0, 0, 0)', 'grey under the pointer');
    await page.evaluate(() => document.querySelectorAll('#mock-queue,#mock-hover').forEach(e => e.remove()));
    // Mid cross-fade the outgoing Now Playing view is still mounted; only the feed may show.
    assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('[data-testid="mock-npv"]')).display), 'none', 'Now Playing view shows in the sheet');
    await page.click(friends);
    // Closing hides the sheet at once, while the outgoing feed is still mounted.
    assert.equal(await page.evaluate(() => [!!document.querySelector('.right aside[aria-label="Dinleme etkinliği"]'), getComputedStyle(document.querySelector('.am-native-right')).display].join()), 'true,none');
    await page.waitForTimeout(700);
    assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('.am-native-right')).display), 'none');
  });

  await check('queue sheet closes from the panel\'s own close button', async () => {
    await page.click('#am-player button[aria-label="Çalma sırası"]');
    await page.waitForFunction(() => document.querySelector('.am-native-right').classList.contains('am-native-panel-open'));
    await page.click('.am-native-right aside button[aria-label="Kapat"]');
    await page.waitForFunction(() => !document.body.classList.contains('am-panel-open'));
    assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('.am-native-right')).display), 'none');
  });

  await check('the right sidebar keeps its binding when Spotify replaces it', async () => {
    // Spotify can mount the right sidebar again; unbound, its Now Playing view showed beside the page.
    await page.evaluate(() => { const old = document.querySelector('.right'), fresh = document.createElement('div'); fresh.className = 'right'; fresh.innerHTML = `<div>${npv}</div>`; old.replaceWith(fresh); });
    await page.waitForFunction(() => document.querySelector('.right').classList.contains('am-native-right'));
    assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('.right')).display), 'none', 'Now Playing view shows');
    // swapPanel rebuilds the class as React does; the sheet keeps its classes open and closed.
    await page.click('#am-player button[aria-label="Çalma sırası"]');
    await page.waitForFunction(() => document.querySelector('.am-native-right').classList.contains('am-native-panel-open'));
    await page.click('.am-native-right aside button[aria-label="Kapat"]');
    await page.waitForFunction(() => !document.body.classList.contains('am-panel-open'));
    assert.equal(await page.evaluate(() => [document.querySelector('.right').classList.contains('am-native-right'), getComputedStyle(document.querySelector('.right')).display].join()), 'true,none', 'Now Playing view shows after closing');
  });

  await check('a playlist\'s Add and Mix work in the header capsule', async () => {
    // A playlist page with an image header and Spotify's editing row: Add (unlabelled, pressed while "Add to
    // playlist" is open in the right panel) and Mix, whose glowing pill is stacked over its real button.
    await page.evaluate(() => {
      document.querySelector('main').insertAdjacentHTML('beforeend', `<section class="mock-capsule" data-testid="playlist-page"><style>.mock-mix{position:relative}.mock-capsule [data-carousel-item]{padding:12px 6px 16px;margin:-6px}.mock-capsule button{padding:0;border:0;background:none;color:inherit}.mock-mix{display:inline-flex}.mock-mix > .mock-pill{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;pointer-events:none}.mock-pill .icon-wrapper{position:absolute;inset-inline-start:12px}</style>
        <div data-testid="entity-header"><div class="main-entityHeader-imageContainer"></div></div>
        <div class="contentSpacing" data-testid="playlist-toolbar"><div><div role="presentation"><div class="mock-cap" role="presentation"><div data-carousel-item="true" role="presentation">
          <button class="mock-add" data-restore-focus-key="assisted_curation" aria-pressed="false" data-encore-id="buttonPrimary"><span><span class="icon-wrapper"><svg viewBox="0 0 16 16"></svg></span>Ekle</span></button>
          <div class="mock-mix"><div><button class="mock-mix-button" aria-label="Mix" data-encore-id="buttonPrimary"><span><span class="icon-wrapper"><svg viewBox="0 0 16 16"></svg></span>Mix</span></button></div>
            <div class="mock-pill"><div><button data-encore-id="buttonSecondary"><span class="icon-wrapper"><svg viewBox="0 0 16 16"></svg></span>Mix</button></div></div></div>
        </div></div></div></div></div></section>`);
      const add = document.querySelector('.mock-add'), label = 'Çalma listesine ekle';
      const close = () => { add.setAttribute('aria-pressed', 'false'); swapPanel(npv); };
      window.__mockAddClose = close;
      add.addEventListener('click', () => { if (add.getAttribute('aria-pressed') === 'true') return close(); add.setAttribute('aria-pressed', 'true'); swapPanel(`<aside aria-label="${label}"><style>.mock-find{position:relative}.mock-find > div{position:absolute;left:12px;top:50%;transform:translateY(-16px)}.mock-find button{display:flex;align-items:center;justify-content:center;width:16px;height:32px;padding:8px 0;border:0;background:none;color:inherit}.mock-find svg{width:16px;height:16px}.mock-find input{width:100%;height:48px;border:0;border-radius:500px;background:#292929;color:#fff;padding:0 48px}.mock-chips{position:relative;display:flex;gap:8px;margin-top:12px;overflow:hidden}.mock-chips button{border:0;border-radius:99px;background:#fff2;color:#fff;flex:none;margin:0 0 8px}.mock-chips button[aria-checked="true"]{background:#fff;color:#000}.mock-chips button > span{display:block;padding:8px 12px}.mock-arrows{position:absolute;inset:0;display:flex;justify-content:space-between;align-items:center;pointer-events:none}.mock-arrows > div{display:grid;place-items:center;width:32px;height:32px;border-radius:50%;background:#292929}.mock-arrows > div:first-child{visibility:hidden}.mock-arrows svg{width:16px;height:16px}</style>
        <h1>${label}</h1><button aria-label="Kapat" onclick="__mockAddClose()">×</button>
        <div class="mock-find" role="search" data-encore-id="formInputIcon"><div><button data-encore-id="buttonTertiary"><span><svg data-encore-id="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="10.5" cy="10.5" r="7.5"/><path d="m16 16 6 6"/></svg></span></button></div><input data-encore-id="formInput" type="search" role="combobox" placeholder="Search"></div>
        <div class="mock-chips"><button data-encore-id="chip" role="checkbox" aria-checked="true"><span>Suggested songs</span></button><button data-encore-id="chip" role="checkbox" aria-checked="false"><span>Suggested episodes</span></button><button data-encore-id="chip" role="checkbox" aria-checked="false"><span>Recently played</span></button>
          <div class="mock-arrows"><div aria-hidden="true"><svg data-encore-id="icon" viewBox="0 0 16 16"></svg></div><div aria-hidden="true"><svg data-encore-id="icon" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6"><path d="m6 3 5 5-5 5"/></svg></div></div></div></aside>`); });
    });
    // The capsule is its 34px circles and 3px around them; the padding of Spotify's carousel item left them high in it (#275).
    assert.deepEqual(await page.evaluate(() => {
      const cap = document.querySelector('.mock-cap').getBoundingClientRect();
      return [cap.height, ...['.mock-add > span', '.mock-mix-button > span'].flatMap(s => { const r = document.querySelector(s).getBoundingClientRect(); return [r.height, r.top - cap.top, cap.bottom - r.bottom]; })];
    }), [40, 34, 3, 3, 34, 3, 3]);
    await shot('playlist-capsule');
    // The pill sits on the real Mix button, so a click on it reaches the button.
    await page.evaluate(() => { const vp = document.querySelector('.main-view-container__scroll-node > [data-overlayscrollbars-viewport]'); vp.scrollTop = vp.scrollHeight; });
    assert.equal(await page.evaluate(() => { const pill = document.querySelector('.mock-pill button').getBoundingClientRect(), hit = document.elementFromPoint(pill.left + pill.width / 2, pill.top + pill.height / 2); return hit.closest('button')?.className; }), 'mock-mix-button');
    // Its icon sits exactly on the button's (Spotify places a pill's leading icon 12px from its edge), so turning mixing
    // on or off does not move it.
    assert.equal(await page.evaluate(() => { const c = s => { const r = document.querySelector(s).getBoundingClientRect(); return Math.round((r.left + r.width / 2) * 10); }; return c('.mock-pill svg') - c('.mock-mix-button svg'); }), 0);
    await page.click('.mock-add');
    await page.waitForFunction(() => document.body.classList.contains('am-panel-open'));
    assert.ok(await page.evaluate(() => { const a = document.querySelector('.am-native-right aside[aria-label="Çalma listesine ekle"]'); return a.hasAttribute('data-am-sheet') && a.getBoundingClientRect().width > 0; }), 'Add to playlist shows as the sheet');
    // Its search field, filters and arrow are the theme's (#276).
    await page.waitForFunction(() => document.querySelectorAll('[data-am-sheet] .mock-arrows > .am-chevron').length === 2);
    assert.deepEqual(await page.evaluate(() => {
      const q = s => document.querySelector('[data-am-sheet] ' + s), cs = s => getComputedStyle(q(s)), mid = s => { const r = q(s).getBoundingClientRect(); return r.top + r.height / 2; };
      const probe = document.createElement('i'); probe.style.background = 'var(--am-accent)'; document.body.append(probe); const accent = getComputedStyle(probe).backgroundColor; probe.remove();
      return [cs('input').height, cs('input').borderRadius, mid('.mock-find svg') - mid('input'), q('.mock-find svg').getBoundingClientRect().left - q('input').getBoundingClientRect().left, cs('input').paddingLeft, mid('.am-chevron:last-child') - mid('[role="checkbox"]'), cs('[role="checkbox"]').height, cs('[aria-checked="true"]').backgroundColor === accent, cs('[aria-checked="false"]').backgroundColor === accent, cs('[aria-checked="true"] > span').backgroundColor, cs('.am-chevron').width, cs('.am-chevron').backgroundColor === 'rgba(0, 0, 0, 0)'];
    }), ['32px', '8px', 0, 8, '32px', 0, '28px', true, false, 'rgba(0, 0, 0, 0)', '28px', false]);
    await page.waitForTimeout(700); await shot('add-to-playlist');
    // Typing in the field makes Spotify swap the row of filters; the new arrows are the theme's before the next paint.
    assert.deepEqual(await page.evaluate(async () => {
      const row = document.querySelector('[data-am-sheet] .mock-chips'), fresh = row.cloneNode(true); fresh.querySelectorAll('.am-chevron').forEach(a => a.classList.remove('am-chevron'));
      row.replaceWith(fresh); await Promise.resolve();
      return [...fresh.querySelectorAll('.mock-arrows > div')].map(a => a.classList.contains('am-chevron'));
    }), [true, true]);
    await page.click('.am-native-right aside[aria-label="Çalma listesine ekle"] button[aria-label="Kapat"]');
    await page.waitForFunction(() => !document.body.classList.contains('am-panel-open'));
    await page.evaluate(() => { document.querySelector('.mock-capsule').remove(); delete window.__mockAddClose; document.querySelector('.main-view-container__scroll-node > [data-overlayscrollbars-viewport]').scrollTop = 0; });
  });

  await check('star toggles Liked Songs', async () => {
    await page.click('.am-star');
    await page.waitForFunction(() => window.__mockState.liked && document.querySelector('.am-star').classList.contains('am-active'));
  });

  await check('a clicked control shows no focus ring when a key is pressed, Tab focus does', async () => {
    const ring = () => page.evaluate(() => { const a = document.activeElement; return [a.matches(':focus-visible'), getComputedStyle(a).outlineStyle]; });
    await page.click('.am-star');
    await page.keyboard.press('Shift');
    assert.deepEqual(await ring(), [true, 'none'], 'clicked star');
    await page.keyboard.press('Tab');
    assert.deepEqual(await ring(), [true, 'solid'], 'tabbed control');
    await page.click('.am-star');
  });

  await check('track menu and profile corner', async () => {
    await page.click('.am-more');
    assert.deepEqual(await page.locator('#am-popover .am-popover-item').allTextContents(), ['Çalma Listesine Ekle', 'Sıraya Ekle', 'Katkıda Bulunanları Görüntüle', 'Albüme Git', 'Sanatçıya Git', 'Şarkı Bağlantısını Kopyala']);
    // Liquid Glass: the menu's own filter, its nine-piece map placed for its size (by a ResizeObserver: after a frame's rAF callbacks, before its paint).
    const menuGlass = () => page.evaluate(async () => { for (let n = 0; n < 2; n++) await new Promise(r => requestAnimationFrame(r)); const p = document.getElementById('am-popover'), f = document.getElementById('am-menu-glass-' + p.dataset.amGlass), i = [...f.querySelectorAll('feImage')], br = i.find(e => e.dataset.piece === 'br');
      return [getComputedStyle(p).backdropFilter, i.length, i.every(e => e.getAttribute('href')?.startsWith('data:image/png')), Math.round(+br.getAttribute('x') + +br.getAttribute('width')), Math.round(+br.getAttribute('y') + +br.getAttribute('height')), p.offsetWidth, p.offsetHeight, p.dataset.amGlass]; });
    // Its slot is whichever free one already holds pieces of its corner size (they differ between menu heights).
    const [filter, pieces, mapped, right, bottom, width, height, slot] = await menuGlass();
    assert.deepEqual([filter, pieces, mapped, right, bottom], [`url("#am-menu-glass-${slot}")`, 8, true, width, height]);
    await page.waitForTimeout(150); // the opening animation scales the menu, and the submenu is placed from its rows
    // Hover submenu test: hovering 'Çalma Listesine Ekle' opens the flyout submenu to the right
    await page.hover('#am-popover .am-popover-item:has-text("Çalma Listesine Ekle")');
    assert.ok(await page.locator('#am-popover-sub').isVisible());
    assert.ok(await page.locator('#am-popover-sub .am-popover-item:has-text("+ Yeni Çalma Listesi")').isVisible());
    // Spotify's own list: playlists you can add to, those in folders too, not Spotify-made ones.
    await page.waitForFunction(() => [...document.querySelectorAll('#am-popover-sub .am-popover-item')].some(b => b.textContent === 'Neşeli'));
    const targets = await page.locator('#am-popover-sub .am-popover-item').allTextContents();
    assert.ok(targets.includes('Sabah Kahvesi') && !targets.includes('Haftalık Keşif') && !targets.includes('Yükleniyor…'), targets.join());
    // The submenu lies over the menu's edge by its padding, its first row level with the parent unless that runs off the
    // window (it does here); with the pointer in it the parent turns grey.
    const flyout = () => page.evaluate(() => { const item = document.querySelector('#am-popover .am-has-submenu').getBoundingClientRect(), sub = document.getElementById('am-popover-sub'); // offsets: its opening animation scales it
      return [Math.round(sub.offsetLeft - item.right) || 0, sub.offsetTop - item.top <= -5, document.querySelector('#am-popover .am-has-submenu').classList.contains('am-parent')]; });
    assert.deepEqual(await flyout(), [0, true, false]);
    await page.hover('#am-popover-sub .am-popover-item >> nth=1');
    assert.deepEqual(await flyout(), [0, true, true]);
    await page.hover('#am-popover .am-popover-item:has-text("Çalma Listesine Ekle")');
    await page.keyboard.press('Escape');
    assert.ok(await page.locator('#am-popover-sub').isHidden());
    assert.equal(await page.evaluate(() => document.activeElement?.textContent), 'Çalma Listesine Ekle', 'Escape returns focus to the submenu item');
    await page.keyboard.press('Escape');
    assert.ok(await page.locator('#am-popover').isHidden());
    // Right click on player also opens track menu
    await page.click('#am-player', { button: 'right' });
    assert.ok(await page.locator('#am-popover').isVisible());
    assert.deepEqual(await page.locator('#am-popover .am-popover-item').allTextContents(), ['Çalma Listesine Ekle', 'Sıraya Ekle', 'Katkıda Bulunanları Görüntüle', 'Albüme Git', 'Sanatçıya Git', 'Şarkı Bağlantısını Kopyala']);
    await page.keyboard.press('Escape');
    assert.ok(await page.locator('#am-popover').isHidden());
    assert.equal(await page.textContent('.am-profile-name'), 'Emir Bilici');
    assert.equal(await page.textContent('.am-avatar'), 'EB');
    // The corner opens Spotify's own account menu; the toolbar's account buttons are hidden under it.
    await page.click('.am-profile');
    assert.equal(await page.evaluate(() => window.__mockState.accountMenu), 1);
    assert.ok(await page.locator('#am-popover').isHidden());
    assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('#global-nav-bar .am-toolbar-trailing')).visibility), 'hidden');
  });

  await check('notifications, Connect and Spicy popup buttons drive Spotify\'s own', async () => {
    await page.click('#am-sidebar [aria-label="Yenilikler"]');
    await page.waitForFunction(() => document.querySelector('#am-sidebar [aria-label="Yenilikler"]').classList.contains('am-active'));
    await page.evaluate(() => Spicetify.Platform.History.push('/'));
    const connect = '#am-player button[aria-label="Bir cihaza bağlan"]';
    await page.click(connect);
    await page.waitForFunction(() => document.querySelector('.am-native-right').classList.contains('am-native-panel-open'));
    assert.equal(await page.getAttribute(connect, 'aria-pressed'), 'true');
    await page.click(connect);
    await page.waitForFunction(() => !document.body.classList.contains('am-panel-open'));
    // Without Spicy Lyrics there is no popup lyrics window to open.
    assert.ok(await page.locator('#am-player button[aria-label="Spicy Lyrics açılır pencere"]').isHidden());
  });

  await check('sidebar resizes and resets', async () => {
    const side = () => page.evaluate(() => document.getElementById('am-sidebar').offsetWidth);
    // The edge glow reaches past the sidebar (so the artwork beside it bleeds in) and sits just under it; it draws only
    // over the sidebar (clip-path), so the player's glass redrawing beside it does not re-run it.
    const glow = await page.evaluate(() => { const g = document.getElementById('am-sidebar-glow'), s = getComputedStyle(g); return [g.offsetWidth - document.getElementById('am-sidebar').offsetWidth, /blur/.test(s.backdropFilter), Number(s.zIndex) < Number(getComputedStyle(document.getElementById('am-sidebar')).zIndex), s.clipPath]; });
    assert.deepEqual(glow, [140, true, true, 'inset(0px 140px 0px 0px)']);
    const box = await page.locator('.am-sidebar-resizer').boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + 300);
    await page.mouse.down();
    await page.mouse.move(300, box.y + 300, { steps: 5 });
    await page.mouse.up();
    assert.equal(await side(), 300);
    assert.equal(JSON.parse(await page.evaluate(() => localStorage.getItem('mcloud:settings'))).sidebar, 300);
    // At its narrowest the account row still fits: the profile chip shrinks before the bell and friends buttons spill out.
    const wide = await page.locator('.am-sidebar-resizer').boundingBox();
    await page.mouse.move(wide.x + wide.width / 2, wide.y + 300);
    await page.mouse.down();
    await page.mouse.move(40, box.y + 300, { steps: 5 });
    await page.mouse.up();
    assert.equal(await side(), 170);
    assert.ok(await page.evaluate(() => document.querySelector('#am-sidebar [aria-label="Arkadaş etkinliği"]').getBoundingClientRect().right <= document.getElementById('am-sidebar').getBoundingClientRect().right));
    await page.dblclick('.am-sidebar-resizer');
    assert.equal(await page.evaluate(() => document.documentElement.style.getPropertyValue('--am-side')), '');
  });

  await check('Browse sits with Search and Home and stays selected on the page it opens', async () => {
    assert.deepEqual((await page.locator('#am-sidebar .am-navigation > .am-nav-row').allTextContents()).slice(0, 3), ['Ara', 'Ana Sayfa', 'Göz At']);
    assert.deepEqual(await page.locator('#am-sidebar .am-nav-heading').evaluateAll(h => h.map(e => e.firstChild.textContent)), ['Arşiv', 'Listeler']);
    const selected = () => page.locator('#am-sidebar .am-selected').allTextContents();
    await page.click('#am-sidebar .am-nav-row:has-text("Göz At")');
    assert.equal(await page.evaluate(() => Spicetify.Platform.History.location.pathname), '/search');
    assert.deepEqual(await selected(), ['Göz At']);
    await page.click('#am-sidebar .am-nav-row:has-text("Ara")');
    assert.deepEqual(await selected(), ['Ara']);
    await page.click('#am-sidebar .am-nav-row:has-text("Göz At")');
    await page.click('#am-sidebar .am-nav-row:has-text("Ana Sayfa")');
    assert.deepEqual(await selected(), ['Ana Sayfa']);
  });

  await check('sidebar playlists: pinned first, five recent, Show All lists the rest', async () => {
    const rows = '#am-sidebar .am-list-row', names = () => page.locator(rows + ' .am-list-name').allTextContents();
    await page.waitForFunction(() => document.querySelectorAll('#am-sidebar .am-list-row').length === 7);
    // Liked Songs is "Songs" in the Library section, so it is left out.
    assert.deepEqual(await names(), ['Ruh Hali', 'Sabah Kahvesi', 'Koşu', 'Odak', 'Yol Şarkıları', 'Gece Sürüşü', 'Ders Çalışma']);
    assert.equal(await page.locator(rows + ' .am-list-pin').count(), 2);
    // Rows load the small artwork, not the 640px one; the folder gets an icon.
    await page.waitForFunction(() => document.querySelector('#am-sidebar [data-uri="spotify:playlist:1"] img')?.getAttribute('src') === window.__mockLibrary.find(i => i.uri === 'spotify:playlist:1').images[1].url);
    assert.ok(await page.locator(rows + '[data-uri="spotify:folder:ruh"] .am-list-art svg').count());
    // The names line up with the rows above.
    const left = sel => page.$eval(sel, e => Math.round(e.getBoundingClientRect().left));
    assert.equal(await left(rows + ' .am-list-name'), await left('#am-sidebar .am-navigation > .am-nav-row span'));
    // "+" on the heading sits over the pin column.
    const centre = sel => page.$eval(sel, e => { const r = e.getBoundingClientRect(); return Math.round(r.left + r.width / 2); });
    assert.equal(await centre('#am-sidebar .am-nav-add svg'), await centre(rows + ' .am-list-pin svg'));
    // The account row keeps the same columns: avatar on the artwork, name on the names, friends on the pins.
    await page.waitForSelector('#am-sidebar .am-profile:not([hidden])');
    assert.equal(await centre('#am-sidebar .am-avatar'), await centre(rows + ' .am-list-art'));
    assert.equal(await left('#am-sidebar .am-profile-name'), await left(rows + ' .am-list-name'));
    assert.equal(await centre('#am-sidebar .am-account-button:last-child svg'), await centre(rows + ' .am-list-pin svg'));
    await shot('sidebar-lists');
    await page.click('#am-sidebar .am-list-more');
    await page.waitForFunction(() => document.querySelectorAll('#am-sidebar .am-list-row').length === 11);
    await page.waitForFunction(() => document.activeElement?.dataset?.uri === 'spotify:playlist:6');
    // One control at a time: open, the end row goes and the heading carries Show Less; focus moves to the first new row.
    assert.equal(await page.locator('#am-sidebar .am-list-more').count(), 0, 'open, the end row goes');
    assert.equal(await page.textContent('#am-sidebar .am-nav-less'), 'Daha Az Göster');
    assert.equal(await page.evaluate(() => document.activeElement?.dataset.uri), 'spotify:playlist:6', 'focus moves to the first new playlist');
    assert.equal(JSON.parse(await page.evaluate(() => localStorage.getItem('mcloud:settings'))).lists, true);
    assert.ok(await page.locator(rows + '[data-uri="spotify:playlist:6"] .am-list-art svg').count(), 'a playlist without artwork gets an icon');
    await shot('sidebar-lists-open');
    // Open, the heading sticks to the top of the sidebar with Show Less; closing from deep in the list fades the sidebar
    // out and back in with the short list, and focus lands on Show All.
    const heading = () => page.locator('#am-sidebar .am-nav-heading:has(.am-nav-add)');
    await page.setViewportSize({ width: 1440, height: 480 });
    await page.$eval('#am-sidebar .am-navigation', n => { n.scrollTop = n.scrollHeight; });
    // Stuck, the heading floats in the sidebar (a spacer keeps its place) and the scroll area itself fades out under it,
    // so fast scrolling can't run rows over it; it has no band of its own.
    await page.waitForFunction(() => document.querySelector('#am-sidebar .am-nav-heading.am-floating'));
    assert.equal(await heading().evaluate(h => Math.round(h.getBoundingClientRect().top - document.querySelector('#am-sidebar .am-navigation').getBoundingClientRect().top)), 10);
    assert.equal(await heading().evaluate(h => getComputedStyle(h, '::before').content), 'none');
    assert.ok(await page.evaluate(() => { const n = document.querySelector('#am-sidebar .am-navigation'), h = document.querySelector('#am-sidebar .am-floating'); return !!n.querySelector('.am-heading-spacer') && /gradient/.test(getComputedStyle(n).maskImage || getComputedStyle(n).webkitMaskImage) && Math.abs(n.getBoundingClientRect().top + parseFloat(n.style.getPropertyValue('--am-mask-edge')) - h.getBoundingClientRect().bottom - 4) <= 1; }), 'the scroll area fades out under the heading');
    await shot('sidebar-lists-stuck');
    // At the end of the list nothing runs under the account row: no fade, no hairline. Scrolled up, the rows fade out
    // above it and the hairline shows.
    const hairline = state => page.waitForFunction(on => document.querySelector('#am-sidebar .am-navigation').classList.contains('am-more-below') === on && getComputedStyle(document.querySelector('#am-sidebar .am-account')).boxShadow.includes(on ? '0.08' : 'rgba(255, 255, 255, 0)'), state, { timeout: 2000 });
    await hairline(false);
    await page.$eval('#am-sidebar .am-navigation', n => { n.scrollTop -= 80; });
    await hairline(true);
    assert.match(await page.$eval('#am-sidebar .am-navigation', n => getComputedStyle(n).maskImage), /100% - 16px/);
    await page.$eval('#am-sidebar .am-navigation', n => { n.scrollTop = n.scrollHeight; });
    await hairline(false);
    // Closing from deep in the list scrolls back to where the short list rests, then folds in place. The scroll only
    // decelerates (an ease-in-out read as linear on long lists): a quarter of the way through its time it is well
    // past a quarter of the way.
    await page.evaluate(() => {
      const n = document.querySelector('#am-sidebar .am-navigation'), samples = window.__amSamples = [];
      const tick = () => { if (document.querySelector('#am-sidebar .am-list-more')) return; samples.push([performance.now(), n.scrollTop]); requestAnimationFrame(tick); };
      requestAnimationFrame(tick);
    });
    await page.click('#am-sidebar .am-nav-less');
    assert.ok(await page.evaluate(() => { const n = document.querySelector('#am-sidebar .am-navigation'); return n.classList.contains('am-closing') || n.getAnimations({ subtree: true }).length > 0; }), 'closing animates');
    await page.waitForFunction(() => document.querySelectorAll('#am-sidebar .am-list-row').length === 7 && !document.querySelector('#am-sidebar .am-floating'));
    const samples = await page.evaluate(() => window.__amSamples), from = samples[0][1], to = samples.at(-1)[1];
    const t0 = samples[samples.findIndex(s => s[1] !== from) - 1][0], quarter = t0 + (samples.find(s => s[1] === to)[0] - t0) / 4;
    const at = samples.reduce((a, s) => Math.abs(s[0] - quarter) < Math.abs(a[0] - quarter) ? s : a), done = (from - at[1]) / (from - to);
    assert.ok(from - to > 50 && done > .3, `the scroll back only decelerates (${Math.round(done * 100)}% done a quarter of the way)`);
    assert.equal(await heading().evaluate(h => Math.round(h.nextElementSibling.getBoundingClientRect().top - h.getBoundingClientRect().bottom)), 4);
    assert.ok(await page.evaluate(() => !document.querySelector('#am-sidebar .am-heading-spacer') && !document.querySelector('#am-sidebar .am-navigation').classList.contains('am-masked')), 'back in the list');
    await page.waitForFunction(() => document.activeElement?.classList?.contains('am-list-more'));
    assert.ok(await page.evaluate(() => document.activeElement?.classList.contains('am-list-more')), 'focus stays on Show All');
    assert.equal(await page.locator('#am-sidebar .am-nav-less').isVisible(), false);
    await page.setViewportSize({ width: 1440, height: 900 });
    // Rows open their playlist, folders the library's folder view; the open one is selected.
    await page.click(rows + '[data-uri="spotify:playlist:1"]');
    assert.equal(await page.evaluate(() => Spicetify.Platform.History.location.pathname), '/playlist/1');
    assert.ok(await page.locator(rows + '[data-uri="spotify:playlist:1"].am-selected').count());
    await page.click(rows + '[data-uri="spotify:folder:ruh"]');
    await page.waitForFunction(() => document.querySelectorAll('.am-library-card').length === 2);
    assert.ok(await page.locator(rows + '[data-uri="spotify:folder:ruh"].am-selected').count());
    assert.equal(await page.locator('#am-sidebar .am-selected').count(), 1);
    // The playing playlist gets a speaker.
    await page.evaluate(() => { Spicetify.Player.data.context.uri = 'spotify:playlist:2'; window.__firePlayer('songchange'); });
    assert.equal(await page.$eval(rows + '[data-uri="spotify:playlist:2"]', e => e.classList.contains('am-playing') && getComputedStyle(e, '::after').width), '14px');
    await page.evaluate(() => { Spicetify.Player.data.context.uri = 'spotify:album:0'; window.__firePlayer('songchange'); });
    // A refresh that reorders waits while the pointer is on the list, then moves the same row (its artwork stays
    // loaded) instead of rebuilding it.
    const moveBefore = (uri, before) => page.evaluate(([u, b]) => { const l = window.__mockLibrary, [item] = l.splice(l.findIndex(x => x.uri === u), 1); l.splice(l.findIndex(x => x.uri === b), 0, item); window.__libraryUpdate(); }, [uri, before]);
    const third = () => page.evaluate(() => document.querySelectorAll('#am-sidebar .am-list-row .am-list-name')[2]?.textContent);
    await page.$eval(rows + '[data-uri="spotify:playlist:4"]', b => { b.__kept = true; });
    await page.hover(rows + '[data-uri="spotify:playlist:1"]');
    await moveBefore('spotify:playlist:4', 'spotify:playlist:1');
    await page.waitForTimeout(900);
    assert.equal(await third(), 'Koşu', 'nothing moves under the pointer');
    await page.mouse.move(900, 450);
    await page.waitForFunction(() => document.querySelectorAll('#am-sidebar .am-list-row .am-list-name')[2]?.textContent === 'Gece Sürüşü');
    assert.ok(await page.$eval(rows + '[data-uri="spotify:playlist:4"]', b => b.__kept === true), 'the row was moved, not rebuilt');
    await moveBefore('spotify:playlist:4', 'spotify:playlist:5');
    await page.waitForFunction(() => document.querySelectorAll('#am-sidebar .am-list-row .am-list-name')[2]?.textContent === 'Koşu');
    // Spotify moves a playlist you play to the top of Recents within ~0.15s, with no library event; the sidebar
    // follows within a second.
    const started = await page.evaluate(() => {
      const l = window.__mockLibrary, [item] = l.splice(l.findIndex(x => x.uri === 'spotify:playlist:3'), 1); l.splice(l.findIndex(x => !x.pinned && ['playlist', 'folder'].includes(x.type)), 0, item);
      Spicetify.Player.data.context.uri = 'spotify:playlist:3'; window.__firePlayer('songchange'); return performance.now();
    });
    await page.waitForFunction(() => document.querySelectorAll('#am-sidebar .am-list-row .am-list-name')[2]?.textContent === 'Yol Şarkıları');
    assert.ok(await page.evaluate(t => performance.now() - t, started) < 900, 'the sidebar follows within a second');
    await page.evaluate(() => { Spicetify.Player.data.context.uri = 'spotify:album:0'; window.__firePlayer('songchange'); });
    await moveBefore('spotify:playlist:3', 'spotify:playlist:4');
    await page.waitForFunction(() => document.querySelectorAll('#am-sidebar .am-list-row .am-list-name')[2]?.textContent === 'Koşu');
    // When Spotify is slower to reorder, the sidebar keeps looking until the playlist leads.
    await page.evaluate(() => {
      Spicetify.Player.data.context.uri = 'spotify:playlist:5'; window.__firePlayer('songchange');
      setTimeout(() => { const l = window.__mockLibrary, [item] = l.splice(l.findIndex(x => x.uri === 'spotify:playlist:5'), 1); l.splice(l.findIndex(x => !x.pinned && ['playlist', 'folder'].includes(x.type)), 0, item); }, 2500);
    });
    await page.waitForTimeout(2000);
    assert.equal(await third(), 'Koşu', 'not yet reordered by Spotify');
    await page.waitForFunction(() => document.querySelectorAll('#am-sidebar .am-list-row .am-list-name')[2]?.textContent === 'Ders Çalışma', null, { timeout: 8000 });
    await page.evaluate(() => { Spicetify.Player.data.context.uri = 'spotify:album:0'; window.__firePlayer('songchange'); });
    await moveBefore('spotify:playlist:5', 'spotify:playlist:6');
    await page.waitForFunction(() => document.querySelectorAll('#am-sidebar .am-list-row .am-list-name')[2]?.textContent === 'Koşu');
    // Settings → Recent playlists picks how many show under the pinned ones; with none, Show All still lists them.
    const recent = n => settingsWindow.pick('recent', String(n));
    await recent(3);
    assert.equal(await page.locator(rows).count(), 5);
    await recent('Yok');
    assert.deepEqual(await names(), ['Ruh Hali', 'Sabah Kahvesi']);
    assert.ok(await page.locator('#am-sidebar .am-list-more').isVisible());
    assert.equal(await settingsWindow.state('recent'), 'Yok');
    await settingsWindow.close();
    assert.equal(JSON.parse(await page.evaluate(() => localStorage.getItem('mcloud:settings'))).recent, 0);
    await recent(5);
    assert.equal(await page.locator(rows).count(), 7);
    await page.click('#am-sidebar .am-nav-row:has-text("Ana Sayfa")');
  });

  await check('new playlist and folder from the Playlists heading, named in place', async () => {
    await page.click('#am-sidebar .am-nav-add');
    assert.deepEqual(await page.locator('#am-popover .am-popover-item').allTextContents(), ['Yeni Çalma Listesi', 'Yeni Klasör']);
    await page.click('#am-popover .am-popover-item >> nth=0');
    const input = '#am-sidebar .am-list-new input';
    assert.equal(await page.evaluate(sel => document.activeElement === document.querySelector(sel) && document.activeElement.value, input), 'Yeni Çalma Listesi');
    await shot('sidebar-new');
    // Escape cancels.
    await page.keyboard.press('Escape');
    assert.equal(await page.locator(input).count(), 0);
    assert.equal(await page.evaluate(() => window.__created?.length || 0), 0);
    // Enter creates it at the top and opens it; the sidebar lists it under the pinned items.
    await page.click('#am-sidebar .am-nav-add');
    await page.click('#am-popover .am-popover-item >> nth=0');
    await page.keyboard.type('Gece Yarısı');
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => Spicetify.Platform.History.location.pathname === '/playlist/new1');
    assert.deepEqual(await page.evaluate(() => window.__created[0]), ['playlist', 'Gece Yarısı', { before: 'start' }]);
    await page.waitForFunction(() => document.querySelectorAll('#am-sidebar .am-list-row .am-list-name')[2]?.textContent === 'Gece Yarısı');
    assert.ok(await page.locator('#am-sidebar .am-list-row[data-uri="spotify:playlist:new1"].am-selected').count());
    // A folder keeps its default name when the field is left untouched, and the page stays where it was.
    await page.click('#am-sidebar .am-nav-add');
    await page.click('#am-popover .am-popover-item >> nth=1');
    await page.click('#am-player', { position: { x: 12, y: 12 } }); // the bar's edge: the centre is a song link
    await page.waitForFunction(() => window.__created.length === 2);
    assert.deepEqual(await page.evaluate(() => window.__created[1]), ['folder', 'Yeni Klasör', { before: 'start' }]);
    assert.equal(await page.evaluate(() => Spicetify.Platform.History.location.pathname), '/playlist/new1');
    await page.click('#am-sidebar .am-nav-row:has-text("Ana Sayfa")');
  });

  await check('track numbers: a row in Spotify\'s Columns menu and a switch under mcloud hide them', async () => {
    // Spotify's track list (classes and the grid variable as in 1.2.x) and its "Change visible columns" menu, which
    // mounts a moment after the click.
    await page.evaluate(() => {
      const art = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"><rect width="40" height="40" fill="#c33764"/></svg>');
      const row = (n, img) => `<div class="main-trackList-trackListRow main-trackList-trackListRowGrid" role="row"><div class="main-trackList-rowSectionIndex" role="gridcell"><div class="main-trackList-rowMarker"><span>${n}</span><button class="main-trackList-rowImagePlayButton" aria-label="Çal"></button></div></div><div class="main-trackList-rowSectionStart" role="gridcell">${img ? `<img class="main-trackList-rowImage" alt="" src="${art}">` : ''}<div class="main-trackList-rowTitle">Şarkı ${n}</div></div><div role="gridcell">3:20</div></div>`;
      document.querySelector('[data-testid="playlist-page"]').insertAdjacentHTML('beforeend', `<div class="mock-numbers">
        <style>.mock-numbers .main-trackList-trackListRowGrid{display:grid;gap:16px;padding:0 16px;height:56px;position:relative;grid-template-columns:var(--grid-template-columns)}.mock-numbers .main-trackList-rowSectionIndex{justify-self:end;display:flex;align-items:center;position:relative}.mock-numbers .main-trackList-rowMarker{width:16px;min-width:16px;height:16px;position:relative}.mock-numbers .main-trackList-rowImagePlayButton{position:absolute;inset:0;opacity:0}.mock-numbers .main-trackList-rowSectionStart{display:flex;align-items:center;gap:12px}.mock-numbers .main-trackList-rowImage{width:40px;height:40px}</style>
        <div class="main-trackList-trackList main-trackList-indexable" style="--grid-template-columns:[index] var(--index-column-width,16px) [first] 4fr [last] 1fr">
          <div class="main-trackList-trackListHeader"><div class="main-trackList-trackListHeaderRow main-trackList-trackListRowGrid" role="row"><div class="main-trackList-rowSectionIndex" role="columnheader"><div>#</div></div><div class="main-trackList-rowSectionStart" role="columnheader"><button>Başlık</button></div><div role="columnheader">Süre</div></div><button class="mock-columns" aria-label="Görünür sütunları değiştir">▾</button></div>
          ${row(1, true)}${row(2, false)}
        </div></div>`);
      document.querySelector('.mock-columns').addEventListener('click', () => setTimeout(() => document.body.insertAdjacentHTML('beforeend', `<div data-tippy-root class="mock-menu" style="position:fixed;top:120px;right:40px;z-index:100;background:#282828"><div id="context-menu"><ul role="menu"><li role="presentation"><span>Sütunlar</span></li><li role="presentation" class="mock-li"><button class="mock-item" role="menuitemcheckbox" aria-checked="true" aria-label="Albüm" data-column="ALBUM"><div class="mock-label"><span class="encore-internal-color-text-bright-accent">Albüm</span></div><div class="mock-box"><div class="mock-box-inner"><div class="mock-check" data-encore-id="formCheckbox"><input type="checkbox" checked><label class="mock-mark"><span class="mock-dot"></span></label></div></div></div></button></li></ul></div></div>`), 50));
    });
    const layout = () => page.evaluate(() => {
      const [image, plain] = document.querySelectorAll('.mock-numbers .main-trackList-trackListRow'), left = e => Math.round(e.getBoundingClientRect().left - image.getBoundingClientRect().left);
      const marker = image.querySelector('.main-trackList-rowMarker').getBoundingClientRect(), img = image.querySelector('img').getBoundingClientRect();
      return { index: getComputedStyle(image).gridTemplateColumns.split(' ')[1], title: left(plain.querySelector('.main-trackList-rowSectionStart')), hash: getComputedStyle(document.querySelector('.mock-numbers .main-trackList-trackListHeaderRow .main-trackList-rowSectionIndex')).visibility, plainIndex: getComputedStyle(plain.querySelector('.main-trackList-rowSectionIndex')).visibility, onArt: Math.round(marker.left - img.left) === 0 && Math.round(marker.width) === Math.round(img.width) };
    });
    assert.deepEqual(await layout(), { index: '16px', title: 48, hash: 'visible', plainIndex: 'visible', onArt: false });
    // The menu's new row comes first, as the column does, and starts checked.
    await page.click('.mock-columns');
    await page.waitForSelector('.am-column-number');
    // Spotify's menu: the glass on its root, never on the list (a submenu inside the list would be clipped).
    assert.deepEqual(await page.evaluate(() => { const ul = document.querySelector('[data-tippy-root] ul[role="menu"]'), root = ul.closest('[data-tippy-root]');
      return [/^\d+$/.test(root.dataset.amGlass), 'amGlassList' in ul.dataset, getComputedStyle(ul).backdropFilter, getComputedStyle(root, '::before').backdropFilter.startsWith('url(')]; }), [true, true, 'none', true]);
    assert.deepEqual(await page.$$eval('#context-menu li', l => l.map(e => e.textContent)), ['Sütunlar', 'Parça numarası', 'Albüm']);
    assert.equal(await page.getAttribute('.am-column-number button', 'aria-checked'), 'true');
    await page.click('.am-column-number button');
    assert.equal(await page.getAttribute('.am-column-number button', 'aria-checked'), 'false');
    assert.ok(await page.evaluate(() => document.body.classList.contains('am-no-numbers')));
    // The index column folds away, titles take its place and the play button sits on the artwork.
    assert.deepEqual(await layout(), { index: '0px', title: 16, hash: 'hidden', plainIndex: 'hidden', onArt: true });
    assert.equal(JSON.parse(await page.evaluate(() => localStorage.getItem('mcloud:settings'))).numbers, false);
    // The settings window's switch follows, and turns them back on.
    assert.equal(await settingsWindow.state('numbers'), false);
    await settingsWindow.pick('numbers', null, true);
    assert.equal(await settingsWindow.state('numbers'), true);
    await settingsWindow.close();
    assert.equal((await layout()).index, '16px');
    await page.evaluate(() => document.querySelectorAll('.mock-numbers, .mock-menu').forEach(e => e.remove()));
  });
  await check('Spotify menus found by role wherever they mount', async () => {
    // An update moved Spotify's right-click menu and its submenus out of body > [data-tippy-root]: here into a plain
    // positioned wrapper inside a portal div, with no tippy or Encore attributes, each submenu in a wrapper of its own.
    await page.evaluate(() => {
      const row = (text, sub) => `<li role="presentation"><button role="menuitem" ${sub ? 'aria-haspopup="menu" aria-expanded="false" class="mock-has-sub"' : ''}><svg viewBox="0 0 16 16" width="16" height="16"><path d="M1 1h14v14H1z"/></svg><span>${text}</span></button></li>`;
      const box = (cls, top, left, rows) => `<div class="${cls}" style="position:fixed;top:${top}px;left:${left}px;z-index:100;background:#282828"><ul role="menu">${rows}</ul></div>`;
      const card = document.createElement('div'); card.className = 'mock-moved-card'; card.style.cssText = 'position:fixed;top:300px;left:300px;width:100px;height:100px;z-index:90'; document.body.append(card);
      card.addEventListener('contextmenu', event => { event.preventDefault(); setTimeout(() => {
        const portal = document.createElement('div'); portal.className = 'mock-portal'; document.body.append(portal);
        portal.insertAdjacentHTML('beforeend', box('mock-moved', 320, 320, row('Kitaplığına Ekle') + row('Paylaş', true)));
        portal.querySelector('.mock-has-sub').addEventListener('pointerenter', () => setTimeout(() => {
          if (!portal.querySelector('.mock-moved-sub')) portal.insertAdjacentHTML('beforeend', box('mock-moved-sub', 360, 520, row('Albüm bağlantısını kopyala') + row('Albümü yerleştir')));
        }, 30));
      }, 30); });
    });
    await page.click('.mock-moved-card', { button: 'right' });
    await page.waitForSelector('.mock-moved[data-am-menu][data-am-glass]');
    const look = sel => page.evaluate(sel => { const root = document.querySelector(sel), ul = root.querySelector('[role="menu"]');
      return ['amGlassList' in ul.dataset, getComputedStyle(ul).backgroundColor, getComputedStyle(root, '::before').content, getComputedStyle(ul).borderRadius, !!root.querySelector('[data-am-icon]')]; }, sel);
    assert.deepEqual(await look('.mock-moved'), [true, 'rgba(0, 0, 0, 0)', '""', '13px', true]);
    // The submenu, mounted on hover in a wrapper of its own, is themed as well, and the hovered row takes the accent.
    await page.hover('.mock-has-sub');
    await page.waitForSelector('.mock-moved-sub[data-am-menu][data-am-glass]');
    assert.deepEqual(await look('.mock-moved-sub'), [true, 'rgba(0, 0, 0, 0)', '""', '13px', true]);
    await page.hover('.mock-moved-sub [role="menuitem"]');
    assert.equal(await page.evaluate(() => { const probe = document.createElement('i'); probe.style.color = 'var(--am-accent)'; document.body.append(probe); const accent = getComputedStyle(probe).color; probe.remove();
      return getComputedStyle(document.querySelector('.mock-moved-sub [role="menuitem"]')).backgroundColor === accent; }), true);
    // The theme's own menus stay its own.
    assert.equal(await page.evaluate(() => document.querySelectorAll('[data-am-menu] .am-popover, .am-popover[data-am-menu], [id^="am-"] [data-am-menu]').length), 0);
    await page.evaluate(() => document.querySelectorAll('.mock-moved-card, .mock-portal').forEach(e => e.remove()));
  });

  // A setting changed the way a user does: the mcloud submenu where it is one, else the settings window (#76).
  const flip = async (key, names, option) => {
    const viaMenu = await page.evaluate(names => { const item = window.__menus.flatMap(m => m.items).find(i => names.includes(i.name)); item?.onClick(); return !!item; }, [names].flat());
    if (!viaMenu) await settingsWindow.pick(key, option);
  };
  const saved = key => page.evaluate(key => JSON.parse(localStorage.getItem('mcloud:settings'))[key], key);
  const playlistNumbers = ['Parça numaraları', 'Çalma listelerinde numaralar'], albumNumbers = 'Albümlerde numaralar';

  await check('track numbers: albums and playlists switch apart (#72)', async () => {
    const hidden = () => page.evaluate(() => document.body.classList.contains('am-no-numbers'));
    // Playlists off, albums on: the class follows the page.
    await flip('numbers', playlistNumbers);
    await page.evaluate(() => Spicetify.Platform.History.push('/playlist/mock'));
    assert.equal(await hidden(), true);
    await page.evaluate(() => Spicetify.Platform.History.push('/album/0'));
    assert.equal(await hidden(), false);
    await flip('numbersAlbum', albumNumbers);
    assert.equal(await hidden(), true);
    assert.equal(await saved('numbersAlbum'), false);
    await flip('numbersAlbum', albumNumbers);
    await flip('numbers', playlistNumbers);
    await page.evaluate(() => Spicetify.Platform.History.push('/'));
    assert.equal(await hidden(), false);
  });

  await check('volume wheel', async () => {
    await page.hover('.am-volume-wrap');
    await page.mouse.wheel(0, 100);
    await page.waitForFunction(() => window.__mockState.volume === 0.53);
    await page.mouse.move(10, 10);
  });

  await check('volume capsule: hover opens it, the speaker mutes and restores', async () => {
    const open = () => page.evaluate(() => document.getElementById('am-player').classList.contains('am-volume-open'));
    await page.waitForFunction(() => !document.getElementById('am-player').classList.contains('am-volume-open'));
    await page.hover('.am-volume-button');
    await page.waitForFunction(() => document.getElementById('am-player').classList.contains('am-volume-open'));
    // The capsule's clip-path also clips clicks, so let it finish growing.
    await page.waitForFunction(() => !document.querySelector('.am-volume-capsule').getAnimations().length);
    const box = await page.locator('.am-volume').boundingBox();
    await page.mouse.click(box.x + box.width * 0.8, box.y + box.height / 2);
    await page.waitForFunction(() => Math.abs(window.__mockState.volume - 0.8) < 0.06);
    const level = await page.evaluate(() => window.__mockState.volume);
    await page.click('.am-volume-button');
    await page.waitForFunction(() => window.__mockState.volume === 0);
    assert.equal(await page.locator('.am-volume-button path[opacity]').count(), 1);
    await page.click('.am-volume-button');
    await page.waitForFunction(l => window.__mockState.volume === l, level);
    assert.ok(await open());
    await page.mouse.move(10, 10);
    await page.waitForFunction(() => !document.getElementById('am-player').classList.contains('am-volume-open'));
  });

  await check('player width follows the window up to 700px', async () => {
    const width = () => page.evaluate(() => document.getElementById('am-player').offsetWidth);
    assert.equal(await width(), 700);
    await page.setViewportSize({ width: 900, height: 900 });
    assert.ok(await width() < 700);
    await page.setViewportSize({ width: 1440, height: 900 });
  });

  await check('toolbar glass: shapes under the controls, lit on hover, grown on press', async () => {
    // In #main (Spotify's isolated root), after .Root: in <body> it covered the toolbar's icons.
    const info = await page.evaluate(() => ({ host: document.getElementById('am-toolbar-glass')?.parentElement?.id, shapes: document.querySelectorAll('#am-toolbar-glass .am-tglass').length,
      layers: document.querySelectorAll('#am-toolbar-glass .am-tglass-layer:not(.am-tglass-lite)').length, lite: [...document.querySelectorAll('#am-toolbar-glass .am-tglass-lite')].map(l => getComputedStyle(l).display).join(), rims: document.querySelectorAll('#am-toolbar-glass .am-tglass-rim').length, on: document.body.classList.contains('am-tglass-on') }));
    // The lite layer (Balanced mode on the Spicy page) stays hidden elsewhere.
    assert.deepEqual(info, { host: 'main', shapes: 2, layers: 5, lite: 'none', rims: 2, on: true });
    // Thin lines are a layer of their own (#137): mid's halo and darkening read them as its backdrop, a texture, instead
    // of recomputing the chain for each reader.
    assert.deepEqual(await page.evaluate(() => { const f = p => document.getElementById(document.querySelector(`#am-toolbar-glass .am-tglass-${p}`).style.backdropFilter.match(/#([\w-]+)/)[1]);
      const thin = f('thin'), mid = f('mid'); return [[...thin.children].map(e => e.getAttribute('result')).join(), !!mid.querySelector('[result="tb"]'), mid.querySelector('[result="halo"]').getAttribute('in')]; }), ['tb,td,core', false, 'SourceGraphic']);
    // So is the bend's pre-blur: its four taps read the 'soft' layer's result as their backdrop.
    assert.deepEqual(await page.evaluate(() => { const f = p => document.getElementById(document.querySelector(`#am-toolbar-glass .am-tglass-${p}`).style.backdropFilter.match(/#([\w-]+)/)[1]);
      return [[...f('soft').children].map(e => e.tagName).join(), f('bend').querySelectorAll('feGaussianBlur').length, [...new Set([...f('bend').querySelectorAll('feDisplacementMap')].map(e => e.getAttribute('in')))].join()]; }), ['feGaussianBlur', 0, 'SourceGraphic']);
    // One set of layers and one hairline for every shape: each filter merges the shapes' map pieces, clipped to them.
    const pane = await page.evaluate(() => { const l = document.querySelector('#am-toolbar-glass > .am-tglass-pane > .am-tglass-bend'), id = l.style.backdropFilter.match(/#([\w-]+)/)[1];
      return { members: new Set([...document.getElementById(id).querySelectorAll('feImage[href]')].map(i => i.dataset.member)).size, pills: (l.style.clipPath.match(/M/g) || []).length, line: !!document.querySelector('#am-toolbar-glass > .am-tglass-pane-rim') }; });
    assert.deepEqual(pane, { members: 2, pills: 2, line: true });
    const back = await page.$('#global-nav-bar .am-toolbar-leading button'), r = await back.boundingBox();
    // Placed on resize and settings changes, a frame after the layout moves (the previous check resized the window).
    await page.waitForFunction(x => Math.round(document.querySelector('#am-toolbar-glass .am-tglass').getBoundingClientRect().left) === x, Math.round(r.x));
    const shape = await page.evaluate(() => { const g = document.querySelector('#am-toolbar-glass .am-tglass').getBoundingClientRect(); return [g.left, g.top, g.height]; });
    assert.deepEqual(shape, [Math.round(r.x), Math.round(r.y), 36]);
    await page.mouse.move(r.x + r.width / 2, r.y + r.height / 2);
    await page.waitForFunction(() => Number(document.querySelector('#am-toolbar-glass .am-tglass-light').style.getPropertyValue('--am-tg-light')) > .05);
    // A press stretches the maps drawn at rest instead of drawing them again: same images, larger boxes.
    const map = () => page.evaluate(() => { const l = document.querySelector('#am-toolbar-glass > .am-tglass-pane > .am-tglass-bend'), i = document.getElementById(l.style.backdropFilter.match(/#([\w-]+)/)[1]).querySelector('feImage[data-member="0"][data-part="l"]'); return [i.getAttribute('href'), +i.getAttribute('height')]; });
    const restMap = await map();
    await page.mouse.down(); await page.waitForTimeout(300);
    const pressedMap = await map();
    assert.equal(pressedMap[0], restMap[0]); assert.ok(pressedMap[1] > restMap[1]);
    assert.ok(Number(await page.evaluate(() => document.querySelector('#am-toolbar-glass .am-tglass').style.getPropertyValue('--am-tg-scale'))) > 1.02);
    await page.mouse.move(5, 600); await page.mouse.up(); await page.waitForTimeout(500);
    assert.equal(await page.evaluate(() => document.querySelector('#am-toolbar-glass .am-tglass').style.getPropertyValue('--am-tg-scale')), '1.0000');
  });

  await check('toolbar glass: the Spicetify update button stands apart from back/forward and Marketplace', async () => {
    // As Spicetify mounts them: its button inside Spotify's back/forward box, Marketplace's link in a box after it.
    const home = await page.evaluateHandle(() => {
      const lead = document.querySelector('#global-nav-bar .am-toolbar-leading'), [back, forward] = lead.querySelectorAll('button'), wrap = document.createElement('div');
      wrap.className = 'main-globalNav-historyButtonsWrapper'; wrap.style.cssText = 'display:flex;align-items:center';
      wrap.innerHTML = '<div class="main-globalNav-historyButtons" style="display:flex;gap:4px;padding-inline:4px 4px"><div class="spicetify-topbar-button"><button aria-label="Update Spicetify"><svg viewBox="0 0 16 16" fill="currentColor"><path d="M8 0c1 4 5 5 5 10a5 5 0 0 1-10 0c0-3 2-3 2-6 2 1 2 2 3 3 1-2 1-4 0-7z"/></svg></button></div></div><div class="custom-navlinks-scrollable_container" style="display:flex"><button aria-label="Marketplace"><svg viewBox="0 0 16 16" fill="currentColor"><path d="M1 2h2l2 8h8l2-6H4M6 12h2v2H6zm5 0h2v2h-2z"/></svg></button></div>';
      wrap.firstChild.prepend(back, forward); lead.append(wrap); document.dispatchEvent(new Event('am-settings')); return wrap;
    });
    await page.waitForTimeout(200);
    const { buttons, shapes } = await page.evaluate(() => { const r = e => { const b = e.getBoundingClientRect(); return [Math.round(b.left), Math.round(b.width)]; };
      return { buttons: [...document.querySelectorAll('.am-toolbar-leading button')].map(r), shapes: [...document.querySelectorAll('#am-toolbar-glass .am-tglass')].slice(0, 3).map(r) }; });
    if (shots) await page.screenshot({ path: `${shots}/toolbar-update.png`, clip: { x: buttons[0][0] - 20, y: 0, width: 260, height: 70 } });
    const x = buttons[0][0];
    await home.evaluate(wrap => { wrap.parentElement.append(...[...wrap.querySelectorAll('button')].slice(0, 2)); wrap.remove(); document.querySelector('.am-toolbar-leading').classList.add('am-tg-pair'); document.dispatchEvent(new Event('am-settings')); });
    assert.deepEqual(shapes, [[x, 72], [x + 82, 36], [x + 128, 36]]);
    assert.deepEqual(buttons, [[x, 36], [x + 36, 36], [x + 82, 36], [x + 128, 36]]);
  });

  await check('liquid glass map follows the player size', async () => {
    // The player's glass is toolbarLens (state 'player'): five backdrop-filter layers in a face 12pt larger than the
    // player's border box (the page past its edge; 724x78 from its 698x52 padding box), each map drawn as its two ends
    // at device resolution and one column stretched between them (the face's size in all); the player itself filters
    // nothing. The bend layer is the glass's own box, so its maps start 12pt before it (-12 to 712).
    const map = () => page.evaluate(async () => {
      const face = document.querySelector('#am-player > .am-player-face'), id = getComputedStyle(face.querySelector('.am-tglass-bend')).backdropFilter.match(/#([\w-]+)/)[1];
      const part = p => document.getElementById(id).querySelector(`feImage[data-part="${p}"]`), [l, m, r] = ['l', 'm', 'r'].map(part), shift = document.getElementById(id).querySelector('feDisplacementMap'), n = a => Number(m.getAttribute(a));
      const span = [l.getAttribute('x'), +r.getAttribute('x') + +r.getAttribute('width')].join('-'), joined = Math.abs(+l.getAttribute('x') + +l.getAttribute('width') - n('x')) < 1e-6 && Math.abs(n('x') + n('width') - r.getAttribute('x')) < 1e-6;
      return { size: span + 'x' + l.getAttribute('height'), joined, column: await new Promise(res => { const i = new Image(); i.onload = () => res(i.width); i.src = m.getAttribute('href'); }), href: l.getAttribute('href'), layers: face.querySelectorAll('.am-tglass-layer:not(.am-tglass-lite)').length, x: shift.getAttribute('xChannelSelector'), y: shift.getAttribute('yChannelSelector') };
    });
    await page.waitForFunction(() => document.querySelector('#am-player > .am-player-face .am-tglass-layer'));
    // The player's own bend filter (the toolbar's shapes have theirs too).
    await page.evaluate(() => { window.__playerBend = () => document.getElementById(getComputedStyle(document.querySelector('#am-player > .am-player-face .am-tglass-bend')).backdropFilter.match(/#([\w-]+)/)[1]).querySelector('feImage[data-part="l"]'); window.__playerExtent = () => { const r = __playerBend().parentNode.querySelector('feImage[data-part="r"]'); return String(+r.getAttribute('x') + +r.getAttribute('width')); }; });
    await page.waitForFunction(() => __playerBend()?.getAttribute('href') && __playerExtent() === '712');
    const first = await map();
    // x shift in R (with G equal to it) and y shift in B: P3 colour conversion mixes green into red, never blue.
    assert.deepEqual([first.size, first.joined, first.column, first.layers, first.x, first.y], ['-12-712x78', true, 1, 5, 'R', 'B']);
    assert.ok(first.href.startsWith('data:image/png'));
    assert.deepEqual(await page.evaluate(() => [getComputedStyle(document.getElementById('am-player')).backdropFilter, !!document.querySelector('#am-player > .am-tglass-rim')]), ['none', true]);
    // A content-box change must not redraw the map.
    await page.evaluate(() => { __playerBend().setAttribute('href', 'data:image/png;base64,kept'); document.getElementById('am-player').style.paddingLeft = '17px'; });
    await page.waitForTimeout(100);
    assert.equal((await map()).href, 'data:image/png;base64,kept');
    await page.setViewportSize({ width: 900, height: 900 });
    await page.waitForFunction(() => __playerExtent() === String(document.getElementById('am-player').offsetWidth + 12));
    assert.notEqual((await map()).href, 'data:image/png;base64,kept');
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.evaluate(() => { document.getElementById('am-player').style.paddingLeft = ''; });
    await page.waitForFunction(() => __playerExtent() === '712');
  });

  // The card tools' look, compared between the artist page and the library (#86): one set of rules for both.
  const toolLook = button => { const c = getComputedStyle(button); return ['width', 'height', 'borderTopWidth', 'paddingTop', 'borderRadius', 'backgroundColor', 'backdropFilter', 'color', 'bottom'].map(k => c[k]).join(' | '); };
  // While the buttons fade in, nothing above them may sit below opacity 1: that ancestor would become their backdrop root
  // and their blur would show only once the fade ends (the flicker).
  const toolRoots = button => { const out = []; for (let e = button.parentElement; e && e !== document.body; e = e.parentElement) if (getComputedStyle(e).opacity !== '1') out.push(e.className || e.id); return out; };
  let artistToolLook = null;
  // An artist picked in the search suggestions opens the theme's page and the suggestions close, as Spotify's own pages
  // close them by taking focus (#231).
  await check('search suggestions close on the artist page', async () => {
    await page.evaluate(() => { const i = document.querySelector('#global-nav-bar input'); i.focus(); i.value = ''; });
    await page.keyboard.type('sena');
    await page.waitForSelector('#search-dropdown [role="row"] a[href^="/artist/"]');
    await page.evaluate(() => { document.querySelector('#search-dropdown [role="row"] a[href^="/artist/"]').focus(); Spicetify.Platform.History.push('/artist/mock'); });
    await page.waitForSelector('body.am-artist-open');
    await page.waitForFunction(() => !document.getElementById('search-dropdown'), null, { timeout: 2000 });
    assert.equal(await page.evaluate(() => document.activeElement.id), 'am-artist');
    await page.evaluate(() => { document.querySelector('#global-nav-bar input').value = ''; Spicetify.Platform.History.push('/'); });
    await page.waitForFunction(() => !document.body.classList.contains('am-artist-open'));
  });
  await check('artist page', async () => {
    await page.evaluate(() => Spicetify.Platform.History.push('/artist/mock'));
    await page.waitForSelector('body.am-artist-open .am-artist-name');
    assert.equal(await page.textContent('.am-artist-name'), 'Sena Şener');
    // The wide header (artistUnion.headerImage.data) fills W×W/2 right of the sidebar (W = window minus sidebar) at the
    // smallest size still sharp there, with five blurred copies (3-20pt at W=1042, scaling with W) that line up with it and run on under
    // the first shelf; the play triangle sits 1.5px right in its 72px circle, as in Apple Music.
    const hero = await page.evaluate(() => {
      const media = document.querySelector('.am-hero-media').getBoundingClientRect();
      const imgs = [...document.querySelectorAll('.am-hero-media .am-hero-image:not(.am-hero-haze)')], [sharp] = imgs, s = sharp.getBoundingClientRect();
      return { w: innerWidth - media.left, photoH: s.height, mediaH: media.height,
        src: (() => { const [big, small] = window.__mockArtist.headerImage.data.sources, need = media.width * 1.17 * devicePixelRatio; return imgs.every(i => i.src === (small.maxWidth >= need ? small : big).url); })(), blurs: imgs.map(i => parseFloat(/blur\(([\d.]+)px/.exec(getComputedStyle(i).filter)?.[1] ?? '0')), haze: [...document.querySelectorAll('.am-hero-haze')].map(i => [getComputedStyle(i).filter, getComputedStyle(i).opacity]),
        aligned: imgs.slice(1).every(i => { const r = i.getBoundingClientRect(); return Math.abs(r.top - s.top) < 1 && Math.abs(r.height - s.height) < 1; }) };
    });
    assert.ok(hero.src && hero.aligned, JSON.stringify(hero));
    assert.ok(Math.abs(hero.photoH - hero.w / 2) < 1 && Math.abs(hero.mediaH - hero.w * .646) < 1, JSON.stringify(hero));
    assert.deepEqual(hero.blurs.map(b => Math.round(b / hero.w * 1042)), [0, 3, 6, 10, 15, 20]);
    // Scrolling softens the photo with copies blurred once and faded in, not an animated blur radius.
    assert.deepEqual(hero.haze, [['blur(5px)', '0'], ['blur(14px)', '0']]);
    // ⓘ, play and follow are symmetric under the name, as in Apple Music.
    const buttons = await page.evaluate(() => { const [i, p, f] = ['.am-hero-info', '.am-hero-play', '.am-hero-follow'].map(s => document.querySelector(s).getBoundingClientRect()); const y = r => Math.round(r.top + r.height / 2);
      return { sizes: [i.width, p.width, f.width], centred: y(i) === y(p) && y(p) === y(f), gaps: [Math.round(p.left - i.right), Math.round(f.left - p.right)], font: parseFloat(getComputedStyle(document.querySelector('.am-artist-name')).fontSize) }; });
    assert.deepEqual(buttons, { sizes: [48, 72, 48], centred: true, gaps: [24, 24], font: 40 });
    assert.ok(await page.evaluate(() => { const c = s => { const r = document.querySelector(s).getBoundingClientRect(); return r.left + r.width / 2; }; return Math.abs((c('.am-hero-play') - c('.am-hero-info')) - (c('.am-hero-follow') - c('.am-hero-play'))) < 1 && Math.abs(c('.am-hero-play') - c('.am-artist-name')) < 1; }));
    // ⓘ opens the About sheet measured on Apple Music's: 704px card 52px from the top, photo copies aligned and blurred
    // in steps, facts, city chips and the bio; Escape closes it and focus returns to ⓘ, a click on the dim closes it too.
    await page.click('.am-hero-info');
    await page.waitForSelector('#am-artist-info .am-info-card');
    const sheet = await page.evaluate(() => {
      const card = document.querySelector('.am-info-card').getBoundingClientRect(), imgs = [...document.querySelectorAll('.am-info-media .am-info-photo')], s = imgs[0].getBoundingClientRect();
      return { w: card.width, top: card.top, vw: innerWidth, role: document.querySelector('.am-info-card').getAttribute('role'), focus: document.activeElement?.classList.contains('am-info-close'),
        name: document.querySelector('.am-info-name').textContent, labels: [...document.querySelectorAll('.am-info-label')].map(l => l.textContent), chips: document.querySelectorAll('.am-info-chip').length,
        bio: document.querySelector('.am-info-bio')?.textContent, aligned: imgs.slice(1).every(i => { const r = i.getBoundingClientRect(); return Math.abs(r.top - s.top) < 1 && Math.abs(r.height - s.height) < 1; }),
        photo: Math.round(s.width) === Math.round(card.width) && Math.round(s.height) === Math.round(card.width), blurs: imgs.map(i => Math.round(parseFloat(/blur\(([\d.]+)px/.exec(getComputedStyle(i).filter)?.[1] ?? '0') / card.width * 704)) };
    });
    assert.deepEqual([sheet.w, sheet.top, sheet.role, sheet.focus, sheet.name, sheet.chips, sheet.aligned, sheet.photo], [Math.min(704, sheet.vw - 32), 52, 'dialog', true, 'Sena Şener', 3, true, true], JSON.stringify(sheet));
    assert.deepEqual(sheet.labels, ['Aylık dinleyici', 'Takipçi', 'En çok dinlendiği şehirler']);
    assert.equal(sheet.bio, 'Sena Şener, İstanbul doğumlu şarkıcı ve söz yazarı.');
    assert.deepEqual(sheet.blurs, [0, 3, 6, 10, 16, 24, 32, 5, 9, 18, 36]);
    // Scrolling, as Apple's: the photo drifts up at 0.4x; from 0.257W it blurs (copies in turn) and fades into the
    // card's colour, half way at 0.399W.
    assert.deepEqual(await page.evaluate(async () => {
      const scroll = document.querySelector('.am-info-scroll'), w = document.querySelector('.am-info-card').offsetWidth, filler = document.createElement('div');
      filler.style.height = '900px'; document.querySelector('.am-info-body').append(filler);
      const at = async y => { scroll.scrollTop = y; await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))); const q = s => getComputedStyle(document.querySelector(s));
        return [Math.round(new DOMMatrix(q('.am-info-stage').transform).m42 / y * 100) / 100, Math.round(q('.am-info-media').opacity * 100) / 100, [1, 2, 3, 4].map(k => Math.round(q('.am-info-haze-' + k).opacity * 100) / 100)]; };
      const steps = [await at(Math.round(w * .2)), await at(Math.round(w * .399))]; filler.remove(); scroll.scrollTop = 0; return steps;
    }), [[-0.4, 1, [0, 0, 0, 0]], [-0.4, 0.5, [1, 1, 1, 0]]]);
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !document.getElementById('am-artist-info') && document.activeElement?.classList.contains('am-hero-info'));
    await page.click('.am-hero-info'); await page.waitForSelector('#am-artist-info');
    await page.mouse.click(8, 300);
    await page.waitForFunction(() => !document.getElementById('am-artist-info'));
    assert.ok(await page.evaluate(() => document.querySelector('.am-hero-media').getBoundingClientRect().bottom > document.querySelector('.am-artist-body').getBoundingClientRect().top + 40));
    assert.equal(await page.evaluate(() => { const b = document.querySelector('.am-hero-play').getBoundingClientRect(), t = document.querySelector('.am-hero-play path').getBoundingClientRect(); return Math.round((t.left + t.width / 2 - b.left - b.width / 2) * 10) / 10; }), 1.5);
    await page.waitForFunction(() => document.body.classList.contains('am-tinted'));
    // Over the artist's colour the sidebar is Apple's dark material and the edge glow is off.
    assert.deepEqual(await page.evaluate(() => [getComputedStyle(document.getElementById('am-sidebar-glow')).display, getComputedStyle(document.getElementById('am-sidebar')).backgroundImage]), ['none', 'none']);
    assert.equal(await page.locator('.am-song').count(), 9);
    assert.ok(await page.locator('.am-shelf-artists .am-card').count() === 5);
    // Hovering a release shows Apple's play and "…" over its artwork (#86); play plays it, the card still opens it.
    const card = page.locator('#am-artist .am-card:has(.am-card-tools) >> nth=0');
    assert.equal(await card.locator('.am-tool-play').evaluate(e => getComputedStyle(e).opacity), '0');
    await card.hover();
    assert.deepEqual(await card.locator('.am-tool-play').evaluate(toolRoots), []);
    await page.waitForFunction(() => getComputedStyle(document.querySelector('#am-artist .am-card:hover .am-tool-play')).opacity === '1');
    artistToolLook = await card.locator('.am-tool-play').evaluate(toolLook);
    await card.locator('.am-tool-play').click();
    assert.equal(await page.evaluate(() => window.__playedUri), await card.getAttribute('data-uri'));
    assert.ok(await page.evaluate(() => document.body.classList.contains('am-artist-open')));
    await card.locator('.am-tool-more').click();
    assert.equal(await page.locator('#am-popover .am-popover-item >> nth=0').textContent(), 'Çal');
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('.am-shelf-artists .am-card-tools').count(), 0);
    // Following answers at once: the star fills and a toast names the artist; a second click unfollows.
    await page.click('.am-hero-follow');
    assert.deepEqual(await page.evaluate(() => { const f = document.querySelector('.am-hero-follow'); return [f.classList.contains('am-active'), f.getAttribute('aria-pressed')]; }), [true, 'true']);
    await page.waitForFunction(() => (window.__libraryAdds || []).includes('spotify:artist:mock'));
    await page.waitForFunction(() => document.querySelector('.am-toasts > .am-toast-show:last-child')?.textContent === 'Sena Şener takip ediliyor.');
    await page.click('.am-hero-follow');
    await page.waitForFunction(() => (window.__libraryRemoves || []).includes('spotify:artist:mock'));
    assert.equal(await page.textContent('.am-toasts > :last-child'), 'Sena Şener takipten çıkarıldı.');
    assert.equal(await page.getAttribute('.am-hero-follow', 'aria-pressed'), 'false');
    // Back and share + more float on the toolbar glass, in the artist view's own layer, one shape each on their rects.
    assert.deepEqual(await page.evaluate(() => { const g = [...document.querySelectorAll('#am-artist .am-tglass-root .am-tglass')].map(e => e.getBoundingClientRect()), b = document.querySelector('.am-artist-back').getBoundingClientRect();
      return [document.getElementById('am-artist').classList.contains('am-tglass-on'), g.length, Math.round(g[0].left) === Math.round(b.left), g[1].height]; }), [true, 2, true, 36]);
    // Share copies the link and says so above the player (Spotify's own toasts stay under the artist view).
    await page.click('#am-artist .am-artist-actions button[aria-label="Paylaş"]');
    await page.waitForFunction(() => /^Bağlantı kopyala/.test(document.querySelector('.am-toasts > .am-toast-show:last-child')?.textContent));
    // It is Liquid Glass with a lens of its own, drawn at the toast's size.
    assert.match(await page.evaluate(() => getComputedStyle(document.querySelector('.am-toast')).backdropFilter), /url\(.*#am-glass-toast/);
    await page.waitForFunction(() => { const t = document.querySelector('.am-toasts > :last-child'), id = 'am-glass-toast' + (+t.dataset.slot ? '-' + t.dataset.slot : ''); return document.querySelector(`#${id} feImage`).getAttribute('width') === String(t.offsetWidth); });
    // Right-click on song row opens context menu
    await page.click('.am-song >> nth=0', { button: 'right' });
    assert.ok(await page.locator('#am-popover').isVisible());
    assert.deepEqual(await page.locator('#am-popover .am-popover-item').allTextContents(), ['Çalma Listesine Ekle', 'Çal', 'Sıraya Ekle', 'Katkıda Bulunanları Görüntüle', 'Albüme Git', 'Şarkı Bağlantısını Kopyala']);
    await page.keyboard.press('Escape');
    assert.ok(await page.locator('#am-popover').isHidden());
    await page.click('.am-artist-back');
    await page.waitForFunction(() => !document.body.classList.contains('am-artist-open') && !document.body.classList.contains('am-tinted'));
  });
  await shot('artist');

  await check('profiles: Apple Music\'s header (#59)', async () => {
    // Spotify's profile markup (section > div > entity-header with user-image; the action bar in wrappers after it).
    assert.deepEqual(await page.evaluate(() => { const host = document.querySelector('.am-native-main'), sec = document.createElement('section');
      sec.innerHTML = '<div><div data-testid="entity-header"><div style="background-color: rgb(176, 8, 16)"></div><div class="main-entityHeader-contentWrapper"><div class="main-entityHeader-imageContainer"><div data-testid="user-image"></div></div><div class="main-entityHeader-headerText"><span class="encore-text-body-small">Profile</span><span><h1>Leo</h1></span><div><span>48 Followers</span></div></div></div></div>'
        + '<div><div><div data-testid="action-bar"><div data-testid="action-bar-row"><button data-encore-id="buttonSecondary">Follow</button><button data-encore-id="buttonTertiary">…</button></div></div></div></div></div>';
      host.append(sec); const cs = s => getComputedStyle(sec.querySelector(s));
      const out = [cs('[data-testid="entity-header"] > [style]').display, cs('.main-entityHeader-headerText > span').display, cs('h1').fontSize, cs('[data-encore-id="buttonTertiary"]').borderRadius, cs('[data-encore-id="buttonSecondary"]').backgroundColor === getComputedStyle(document.body).getPropertyValue('--am-accent').trim().replace(/^#(..)(..)(..)$/, (m, r, g, b) => `rgb(${parseInt(r, 16)}, ${parseInt(g, 16)}, ${parseInt(b, 16)})`)];
      sec.remove(); return out; }), ['none', 'none', '28px', '50%', true]);
  });

  await check('View Credits opens Spotify\'s dialog; Go to Artist Radio opens the radio playlist (#59)', async () => {
    // Credits: the action Spotify's own track menu dispatches to its store, for the song the menu is about.
    await page.click('.am-more');
    await page.click('#am-popover .am-popover-item:has-text("Katkıda Bulunanları Görüntüle")');
    assert.deepEqual(await page.evaluate(() => window.__dispatched?.at(-1)), { type: 'SHOW_TRACK_CREDITS', isOpen: true, trackUri: 'spotify:track:1' });
    // Spotify's dialogs are <dialog> elements in .Root; the card (the dialog's only child, as in Credits, or the dialog
    // itself when it holds a header and a body, as Keyboard Shortcuts does) is a frosted sheet, and only the card.
    assert.deepEqual(await page.evaluate(() => { const sheet = n => { const cs = getComputedStyle(n); return cs.borderRadius === '16px' && /blur\(40px\)/.test(cs.backdropFilter); };
      const open = (...parts) => { const d = document.createElement('dialog'); d.append(...parts.map(t => Object.assign(document.createElement('div'), { textContent: t }))); document.querySelector('.Root').append(d); d.showModal(); return d; };
      const one = open('Credits'), out = [sheet(one), sheet(one.firstChild), getComputedStyle(one, '::backdrop').backgroundColor]; one.close(); one.remove();
      const two = open('Keyboard Shortcuts', 'Basic'); out.push(sheet(two), sheet(two.firstChild)); two.close(); two.remove(); return out; }), [false, true, 'rgba(0, 0, 0, 0.35)', true, false]);
    // Spotify's older react-modal windows (Playlist permissions) take the same sheet and dim.
    assert.deepEqual(await page.evaluate(() => { const portal = document.createElement('div'); portal.className = 'ReactModalPortal';
      portal.innerHTML = '<div style="position:fixed;inset:0;background-color:rgba(0,0,0,.7)"><div role="dialog"><div data-testid="playlist-permissions-modal">Shared with</div></div></div>'; document.body.append(portal);
      const card = getComputedStyle(portal.querySelector('[data-testid]')), out = [card.borderRadius, /blur\(40px\)/.test(card.backdropFilter), getComputedStyle(portal.firstElementChild).backgroundColor]; portal.remove(); return out; }), ['16px', true, 'rgba(0, 0, 0, 0.35)']);
    // A confirmation (Delete from Your Library?, Spotify 1.3.10's markup) is a macOS alert (#233): the sheet, 260px wide,
    // with Music's 10pt corners, the app's icon over centred text, Cancel and Delete side by side at equal widths, Delete in the accent.
    assert.deepEqual(await page.evaluate(() => { const portal = document.createElement('div'); portal.className = 'ReactModalPortal';
      portal.innerHTML = '<div style="position:absolute;inset:0;background-color:rgba(0,0,0,.5)"><div role="dialog" aria-label="Delete Mix?" aria-modal="true"><div class="encore-light-theme" style="width:420px"><h2 data-encore-id="text">Delete from Your Library?</h2><p data-encore-id="text">This will delete <b>Mix</b> from <b>Your Library.</b></p><div><button data-encore-id="buttonTertiary">Cancel</button><button data-encore-id="buttonPrimary"><span>Delete</span></button></div></div></div></div>'; document.body.append(portal);
      const card = portal.querySelector('[role="dialog"] > div'), cs = getComputedStyle(card), [no, yes] = card.querySelectorAll('button'), w = n => n.offsetWidth;
      const out = [w(card), cs.borderRadius, /blur\(40px\)/.test(cs.backdropFilter), cs.textAlign, /svg/.test(getComputedStyle(card, '::before').backgroundImage), w(no) === w(yes) && w(no) > 100, getComputedStyle(yes).backgroundColor === (() => { const probe = document.body.appendChild(Object.assign(document.createElement('i'), { style: 'background:var(--am-accent)' })), c = getComputedStyle(probe).backgroundColor; probe.remove(); return c; })(), getComputedStyle(portal.firstElementChild).backgroundColor];
      portal.remove(); return out; }), [260, '10px', true, 'center', true, true, true, 'rgba(0, 0, 0, 0.35)']);
    // Edit details (Spotify 1.3.10's markup, its grid's named areas inline here) is Music's Edit Playlist sheet (#232): one
    // column, 340px wide, the artwork centred, Spotify's close button as Cancel left of Save at the bottom.
    assert.deepEqual(await page.evaluate(() => { const portal = document.createElement('div'); portal.className = 'ReactModalPortal';
      portal.innerHTML = '<div style="position:absolute;inset:0;display:grid;place-items:center"><div role="dialog" aria-label="Edit details"><div data-testid="playlist-edit-details-modal" style="display:flex;flex-direction:column;width:524px"><div style="display:flex;justify-content:space-between;padding:24px"><h1 data-encore-id="text">Edit details</h1><button aria-label="Close" data-encore-id="buttonTertiary" style="margin:-8px -8px 0 0"><span aria-hidden="true">×</span></button></div>'
        + '<div style="display:grid;grid-template-areas:\'album-image title\' \'album-image description\' \'privacy-button save-button\' \'disclaimer disclaimer\';grid-template-columns:180px 280px;padding:0 24px 24px"><input type="file" style="display:none"><div style="grid-area:album-image;position:relative;width:180px;height:180px"><div class="main-entityHeader-image"><img class="main-entityHeader-image" alt=""></div></div>'
        + '<div style="grid-area:title;position:relative"><label>Name</label><input type="text" value="Mix"></div><div style="grid-area:description;position:relative"><label>Description</label><textarea></textarea></div>'
        + '<div style="grid-area:privacy-button"><button data-encore-id="buttonSecondary"><span aria-hidden="true" style="position:absolute">L</span>Make private</button></div><div style="grid-area:save-button"><button data-testid="playlist-edit-details-save-button" data-encore-id="buttonPrimary"><span>Save</span></button></div><p data-encore-id="text" style="grid-area:disclaimer">By proceeding…</p></div></div></div></div>';
      document.body.append(portal);
      const m = portal.querySelector('[data-testid="playlist-edit-details-modal"]'), grid = m.children[1], art = grid.querySelector('div:has(> div.main-entityHeader-image)'), cancel = m.firstElementChild.querySelector('button'), save = m.querySelector('[data-testid$="save-button"]');
      const r = n => n.getBoundingClientRect(), mr = r(m), ar = r(art), out = [m.offsetWidth, getComputedStyle(grid).gridTemplateColumns.split(' ').length, art.offsetWidth, Math.round((ar.left + ar.right) / 2 - (mr.left + mr.right) / 2),
        getComputedStyle(cancel, '::after').content, Math.round(r(save).left - r(cancel).right), Math.round(r(save).top - r(cancel).top), r(save).top > r(grid.querySelector('p')).bottom];
      // A refused cover puts Spotify's message between the header and the grid (1.3.13's markup): the same layout under it,
      // the message as tall as its text and in line with the fields.
      m.firstElementChild.insertAdjacentHTML('afterend', '<div role="alert"><div style="height:32px;margin:0 24px 16px;padding:0 8px"><p data-encore-id="text" style="display:flex;align-items:center;height:100%"><svg></svg>Image too small. Images must be at least 300x300, and this line is long enough to wrap.</p></div></div>');
      const note = m.children[1].firstElementChild, name = r(grid.querySelector('input[type="text"]')), nr = r(note);
      out.push(getComputedStyle(grid).gridTemplateColumns.split(' ').length, nr.left === name.left && nr.right === name.right, note.scrollHeight <= note.offsetHeight && note.offsetHeight > 32, r(art).top > nr.bottom, Math.round(r(save).left - r(cancel).right), Math.round(r(save).top - r(cancel).top), r(cancel).top > r(grid.querySelector('p')).bottom);
      portal.remove(); return out; }), [340, 1, 160, 0, '"Vazgeç"', 8, 0, true, 1, true, true, true, 8, 0, true]);
    // Credits' Encore list rows: a grey caption over one rounded group, a hairline between rows.
    assert.deepEqual(await page.evaluate(() => { const d = document.createElement('dialog'), card = document.createElement('div'), sec = document.createElement('div');
      sec.innerHTML = '<span data-encore-id="text">Artist</span><div data-encore-id="listRow">A<button data-encore-id="buttonSecondary">Follow</button></div><div data-encore-id="listRow">B</div>'; card.append(sec); d.append(card); document.querySelector('.Root').append(d); d.showModal();
      const [cap, a, b] = sec.children, cs = n => getComputedStyle(n), out = [cs(cap).textTransform, cs(a).borderTopLeftRadius, cs(a).borderBottomLeftRadius, cs(b).borderTopLeftRadius, cs(b).borderBottomLeftRadius, /linear-gradient/.test(cs(b).backgroundImage), cs(a.querySelector('button')).animationDelay];
      d.close(); d.remove(); return out; }), ['uppercase', '10px', '0px', '0px', '10px', true, '0.18s']);
    await page.evaluate(() => Spicetify.Platform.History.push('/artist/mock'));
    await page.waitForSelector('body.am-artist-open .am-song');
    await page.click('.am-song >> nth=1', { button: 'right' });
    await page.click('#am-popover .am-popover-item:has-text("Katkıda Bulunanları Görüntüle")');
    assert.equal(await page.evaluate(() => window.__dispatched.at(-1).trackUri), 'spotify:track:t1');
    // Radio: Spotify's server names a playlist made from the artist; the theme opens it.
    await page.click('.am-artist-name', { button: 'right' });
    await page.waitForSelector('#am-popover .am-popover-item:has-text("Bu Sanatçıyı Çalma")');
    assert.deepEqual(await page.locator('#am-popover .am-popover-item').allTextContents(), ['Sanatçıyı Çal', 'Sanatçı Bağlantısını Kopyala', 'Bu Sanatçıyı Çalma', 'Sanatçı Radyosuna Git']);
    await page.click('#am-popover .am-popover-item:has-text("Sanatçı Radyosuna Git")');
    await page.waitForFunction(() => Spicetify.Platform.History.location.pathname === '/playlist/radio');
    assert.match(await page.evaluate(() => window.__cosmos.at(-1)), /\/seed_to_playlist\/spotify:artist:mock\?/);
    await page.evaluate(() => Spicetify.Platform.History.push('/'));
    await page.waitForFunction(() => !document.body.classList.contains('am-artist-open'));
  });

  await check('search results as Apple Music\'s sections (#126)', async () => {
    await page.evaluate(() => { window.__searchRequests = []; Spicetify.Platform.History.push('/search/sena'); });
    await page.waitForSelector('body.am-search-results #am-search .am-top-result');
    assert.equal(await page.evaluate(() => window.__searchRequests.at(-1).searchTerm), 'sena');
    assert.deepEqual(await page.locator('#am-search .am-shelf-title').allTextContents(), ['En İyi Sonuçlar', 'Sanatçılar', 'Albümler', 'Şarkılar', 'Çalma Listeleri', 'Profiller']);
    assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('.am-native-main')).visibility), 'hidden');
    // The page starts at the window's top, so results scroll under the toolbar; the first title starts below it.
    assert.deepEqual(await page.evaluate(() => { const v = document.getElementById('am-search'), top = parseFloat(getComputedStyle(document.body).getPropertyValue('--am-page-top'));
      return [v.getBoundingClientRect().top, v.querySelector('.am-shelf-title').getBoundingClientRect().top >= top]; }), [0, true]);
    // Top Results: an artist opens with a chevron, a song plays and has "…"; two rows at most (four across at 1440px).
    assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll('#am-search .am-top-result')].map(c => [c.offsetWidth > 0, !!c.querySelector('.am-top-more'), !!c.querySelector('.am-top-art.am-round')])),
      [[true, false, true], [true, true, false], [true, false, false], [true, true, false], [true, false, false], [true, true, false], [true, true, false], [true, true, false]]);
    assert.equal(await page.textContent('#am-search .am-top-result >> nth=1 >> .am-top-sub'), 'Şarkı · Sena Şener');
    assert.equal(await page.locator('#am-search .am-top-result >> nth=1 >> .am-explicit').count(), 1);
    await page.click('#am-search .am-top-result >> nth=1 >> .am-top-open');
    assert.equal(await page.evaluate(() => window.__playedUri), 'spotify:track:q0');
    // A shelf's step is its width over the cards it shows: the next card starts at the right margin.
    assert.ok(await page.evaluate(() => { const track = document.querySelector('#am-search .am-shelf-artists .am-shelf-track'), cards = track.querySelectorAll('.am-card'), t = track.getBoundingClientRect();
      return Math.abs(cards[6].getBoundingClientRect().left - (t.right - 34)) < 1.5; }));
    assert.equal(await page.locator('#am-search .am-song-grid .am-song').count(), 10);
    await page.click('#am-search .am-song >> nth=2', { button: 'right' });
    assert.ok((await page.locator('#am-popover .am-popover-item').allTextContents()).includes('Sanatçıya Git'));
    await page.keyboard.press('Escape');
    // A heading opens its own page at Spotify's tab route: Songs as Apple's table, 30 rows, then the next 30 (15 here) as
    // the page nears its end; the request is made while the pointer rests on the heading.
    await page.hover('#am-search .am-shelf-songs .am-shelf-title');
    await page.waitForFunction(() => getComputedStyle(document.querySelector('#am-search .am-shelf-songs .am-next')).opacity === '1', null, { timeout: 3000 });
    await page.waitForFunction(() => window.__searchRequests.some(v => v.kind === 'searchTracks' && v.searchTerm === 'sena' && v.offset === 0 && v.limit === 30));
    await page.click('#am-search .am-shelf-songs .am-shelf-title');
    await page.waitForSelector('body.am-search-results #am-search .am-song-table .am-table-row');
    assert.equal(await page.evaluate(() => Spicetify.Platform.History.location.pathname), '/search/sena/tracks');
    assert.equal(await page.textContent('#am-search .am-search-heading'), 'Şarkılar');
    assert.deepEqual(await page.locator('#am-search .am-table-head > span').allTextContents(), ['Şarkı', 'Sanatçı', 'Albüm', 'Süre', '']);
    assert.deepEqual(await page.evaluate(() => { const r = document.querySelector('#am-search .am-table-row'); return [r.querySelector('.am-song-title').textContent, r.querySelectorAll('.am-table-link')[0].textContent, r.querySelectorAll('.am-table-link')[1].textContent, r.querySelector('.am-table-time').textContent, !!r.querySelector('.am-explicit')]; }),
      ['Şarkı 1', 'Sena Şener', 'Şarkı 1', '5:20', false]);
    // The columns line up with the header's.
    assert.ok(await page.evaluate(() => { const h = [...document.querySelectorAll('#am-search .am-table-head > span')], c = [...document.querySelector('#am-search .am-table-row').children];
      return h.every((s, i) => Math.abs(s.getBoundingClientRect().left - c[i].getBoundingClientRect().left) < 1); }));
    // The second page may already be on its way (it loads 800px before the end), so only the end state is checked:
    // both pages, each song once, the second asked from offset 30.
    await page.evaluate(() => { const v = document.getElementById('am-search'); v.scrollTop = v.scrollHeight; });
    await page.waitForFunction(() => document.querySelectorAll('#am-search .am-table-row').length === 45);
    assert.equal(await page.evaluate(() => new Set([...document.querySelectorAll('#am-search .am-table-row')].map(r => r.dataset.uri)).size), 45);
    assert.ok(await page.evaluate(() => window.__searchRequests.some(v => v.kind === 'searchTracks' && v.offset === 30)));
    await page.click('#am-search .am-table-row >> nth=1 >> .am-table-song');
    assert.equal(await page.evaluate(() => window.__playedUri), 'spotify:track:q21');
    await page.click('#am-search .am-table-row >> nth=1', { button: 'right' });
    assert.ok((await page.locator('#am-popover .am-popover-item').allTextContents()).includes('Albüme Git'));
    await page.keyboard.press('Escape');
    // Back draws the sections again; Artists is a grid of round cards, as many a row as the shelf shows.
    await page.evaluate(() => Spicetify.Platform.History.push('/search/sena'));
    await page.waitForSelector('body.am-search-results #am-search .am-top-result');
    await page.click('#am-search .am-shelf-artists .am-shelf-title');
    await page.waitForSelector('#am-search .am-search-grid.am-search-round .am-card-round');
    assert.ok(await page.locator('#am-search .am-search-grid .am-card').count() >= 30);
    assert.equal(await page.evaluate(() => new Set([...document.querySelectorAll('#am-search .am-search-grid .am-card')].slice(0, 12).map(c => Math.round(c.getBoundingClientRect().top))).size), 2);
    // Shows and episodes have no Apple page: their heading keeps Spotify's tab.
    await page.evaluate(() => Spicetify.Platform.History.push('/search/sena/podcastAndEpisodes'));
    await page.waitForFunction(() => !document.body.classList.contains('am-search-results'));
    await page.evaluate(() => Spicetify.Platform.History.push('/search/sena'));
    await page.waitForSelector('body.am-search-results #am-search .am-top-result');
    // Spotify's page when the request fails, or with the setting on Spotify.
    await page.evaluate(() => { window.__mockSearchFail = true; Spicetify.Platform.History.push('/search/hata'); });
    await page.waitForFunction(() => !document.body.classList.contains('am-search-results'));
    await page.evaluate(() => { window.__mockSearchFail = false; Spicetify.Platform.History.push('/search/sena'); });
    await page.waitForSelector('body.am-search-results');
    await settingsWindow.pick('searchStyle', 'Spotify');
    await page.waitForFunction(() => !document.body.classList.contains('am-search-results'));
    await settingsWindow.pick('searchStyle', 'Apple Music');
    await page.waitForSelector('body.am-search-results #am-search .am-top-result');
    await page.evaluate(() => Spicetify.Platform.History.push('/'));
    await page.waitForFunction(() => !document.body.classList.contains('am-search-results'));
    // Asked for before Enter: once the field rests after typing, and for a suggested query that is hovered; the first
    // covers load with it, and Enter draws from the cache.
    await page.evaluate(() => { window.__searchRequests = []; const i = document.querySelector('#global-nav-bar input'); i.focus(); i.value = ''; });
    await page.keyboard.type('yeni');
    await page.waitForFunction(() => window.__searchRequests.some(v => v.searchTerm === 'yeni'));
    await page.evaluate(() => { const a = document.querySelector('#search-dropdown [role="row"] a'); a.setAttribute('href', '/search/yeni%20sorgu'); });
    await page.hover('#search-dropdown [role="row"] >> nth=0');
    await page.waitForFunction(() => window.__searchRequests.some(v => v.searchTerm === 'yeni sorgu'));
    const asked = await page.evaluate(() => window.__searchRequests.length);
    await page.evaluate(() => { document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })); document.querySelector('#global-nav-bar input').blur(); Spicetify.Platform.History.push('/search/yeni'); });
    await page.waitForSelector('body.am-search-results #am-search .am-top-result');
    assert.equal(await page.evaluate(() => window.__searchRequests.length), asked);
    assert.equal(await page.evaluate(() => document.querySelector('#am-search .am-top-art img').loading), 'eager');
    await page.evaluate(() => { document.querySelector('#global-nav-bar input').value = ''; Spicetify.Platform.History.push('/'); });
    await page.waitForFunction(() => !document.body.classList.contains('am-search-results'));
  });

  await check('an artist without a photo shows no broken-image dots on its circle', async () => {
    await page.evaluate(() => {
      window.__savedSearch = window.__mockSearch;
      const bare = { __typename: 'Artist', uri: 'spotify:artist:bare', profile: { name: 'Bare' }, visuals: { avatarImage: null } };
      window.__mockSearch = { ...window.__savedSearch, topResultsV2: { itemsV2: [{ item: { data: bare } }, ...window.__savedSearch.topResultsV2.itemsV2.slice(1)] },
        artists: { items: [{ data: bare }, ...window.__savedSearch.artists.items.slice(1)] } };
      Spicetify.Platform.History.push('/search/bare');
    });
    await page.waitForSelector('#am-search .am-card[data-uri="spotify:artist:bare"]');
    // Chromium frames an <img> without a source in grey; on a circle its tangent points showed as white dots.
    assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll('#am-search :is(.am-card,.am-top-result)[data-uri="spotify:artist:bare"] img')].map(img => [img.hasAttribute('src'), getComputedStyle(img).visibility])),
      [[false, 'hidden'], [false, 'hidden']]);
    assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('#am-search .am-card:not([data-uri="spotify:artist:bare"]) .am-card-art img')).visibility), 'visible');
    await page.evaluate(() => { window.__mockSearch = window.__savedSearch; Spicetify.Platform.History.push('/'); });
    await page.waitForFunction(() => !document.body.classList.contains('am-search-results'));
  });

  await check('locale-prefixed artist links and portrait-only artists', async () => {
    await page.evaluate(() => { window.__savedHeader = window.__mockArtist.headerImage; window.__mockArtist.headerImage = null; Spicetify.Platform.History.push('/intl-tr/artist/plain'); });
    await page.waitForSelector('body.am-artist-open .am-hero-avatar .am-hero-portrait');
    assert.equal(await page.locator('.am-hero-image').count(), 0);
    await page.evaluate(() => { window.__mockArtist.headerImage = window.__savedHeader; Spicetify.Platform.History.push('/'); });
    await page.waitForFunction(() => !document.body.classList.contains('am-artist-open'));
  });

  await check('an artist without a photo gets the microphone in the hero, a real portrait stays (#178)', async () => {
    const hero = async (id, kind) => {
      await page.evaluate(([id, kind]) => {
        const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d'); x.fillStyle = '#1a1a1a'; x.fillRect(0, 0, 64, 64); x.fillStyle = '#5a5a5a'; x.fillRect(28, 24, 8, 16);
        const flat = c.toDataURL(); x.fillStyle = '#c33'; x.fillRect(0, 0, 64, 64);
        window.__savedHeader = window.__mockArtist.headerImage; window.__savedVisuals = window.__mockArtist.visuals;
        window.__mockArtist.headerImage = null;
        window.__mockArtist.visuals = { ...window.__savedVisuals, headerImage: null, avatarImage: kind && { sources: [{ url: kind === 'flat' ? flat : c.toDataURL(), width: 160, height: 160 }] } };
        Spicetify.Platform.History.push('/artist/' + id);
      }, [id, kind]);
      await page.waitForSelector('body.am-artist-open .am-hero-avatar .am-hero-portrait');
      await page.waitForFunction(() => { const p = document.querySelector('.am-hero-portrait'); return p.tagName !== 'IMG' || p.style.visibility !== 'hidden'; });
      const seen = await page.evaluate(() => { const p = document.querySelector('.am-hero-portrait'), s = getComputedStyle(p, '::after'); return [p.tagName, s.content !== 'none', p.getBoundingClientRect().width > 100, getComputedStyle(p).borderRadius]; });
      await page.evaluate(() => { window.__mockArtist.headerImage = window.__savedHeader; window.__mockArtist.visuals = window.__savedVisuals; Spicetify.Platform.History.push('/'); });
      await page.waitForFunction(() => !document.body.classList.contains('am-artist-open'));
      return seen;
    };
    assert.deepEqual(await hero('noPhoto178', 'flat'), ['SPAN', true, true, '50%']);
    assert.deepEqual(await hero('noAvatar178', null), ['SPAN', true, true, '50%']);
    assert.deepEqual(await hero('portrait178', 'photo'), ['IMG', false, true, '50%']);
  });

  await check('Home shortcuts and search results: an artist without a photo gets the microphone, others keep their image (#178)', async () => {
    const home = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    try {
      await home.goto(pathToFileURL(path.join(here, 'preview.html')).href);
      await home.waitForSelector('body.am-ready #am-sidebar');
      const flat = await home.evaluate(() => { const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d'); x.fillStyle = '#1a1a1a'; x.fillRect(0, 0, 64, 64); x.fillStyle = '#5a5a5a'; x.fillRect(28, 24, 8, 16); return c.toDataURL().split(',')[1]; });
      await home.route('https://i.scdn.co/image/**', r => r.fulfill({ contentType: 'image/png', headers: { 'Access-Control-Allow-Origin': '*' }, body: Buffer.from(flat, 'base64') }));
      await home.evaluate(() => {
        const tile = (href, n) => `<div><div draggable="true"><a href="${href}"><div><div><img alt="" src="https://i.scdn.co/image/flat${n}"></div></div></a><div data-testid="shortcut-background"></div></div></div>`;
        const s = document.createElement('div'); s.id = 'mock-home178'; s.innerHTML = tile('/artist/1', 1) + tile('/album/2', 2);
        document.querySelector('.am-native-main main').prepend(s);
        const d = document.createElement('div'); d.id = 'search-dropdown'; d.innerHTML = '<div role="row"><div><img alt="" src="https://i.scdn.co/image/flat3"></div><div id="r1-title"><a href="/artist/3">Artist</a></div></div><div role="row" id="mock-album178"><div><img alt="" src="https://i.scdn.co/image/flat4"></div><div id="r2-title"><a href="/album/4">Black album</a></div></div>';
        document.body.append(d);
      });
      await home.waitForSelector('#mock-home178 [data-am-shortcut] [data-am-no-photo]');
      await home.waitForSelector('#search-dropdown [data-am-no-photo]');
      await home.waitForTimeout(200);
      assert.deepEqual(await home.evaluate(() => {
        const [artist, album] = [...document.querySelectorAll('#mock-home178 img')].map(i => i.parentElement);
        return [artist.hasAttribute('data-am-no-photo'), getComputedStyle(artist.firstElementChild).opacity, getComputedStyle(artist, '::after').content !== 'none', album.hasAttribute('data-am-no-photo'), getComputedStyle(album.firstElementChild).opacity];
      }), [true, '0', true, false, '1']);
      // Only artist rows: a dark, nearly flat cover (Metallica's black album) passes isPlaceholderArt too.
      assert.deepEqual(await home.evaluate(() => { const img = document.querySelector('#mock-album178 img'); return [img.complete, img.parentElement.hasAttribute('data-am-no-photo'), getComputedStyle(img).opacity]; }), [true, false, '1']);
      assert.deepEqual(await home.evaluate(() => { const box = document.querySelector('#search-dropdown [data-am-no-photo]'); return [getComputedStyle(box.firstElementChild).opacity, getComputedStyle(box, '::after').content !== 'none', getComputedStyle(box).borderRadius]; }), ['0', true, '50%']);
    } finally { await home.close(); }
  });

  await check('going back, the artist page stays up until Spotify\'s page has settled', async () => {
    await page.evaluate(() => Spicetify.Platform.History.push('/artist/mock'));
    await page.waitForSelector('body.am-artist-open .am-artist-name');
    // Spotify's own page renders under ours; React replaces it ~120ms after the route changes, then fills rows.
    assert.deepEqual(await page.evaluate(async () => {
      const host = document.querySelector('.main-view-container__scroll-node-child > main'), under = host.firstElementChild, next = document.createElement('section');
      const wait = ms => new Promise(r => setTimeout(r, ms)), open = () => document.body.classList.contains('am-artist-open'), steps = [];
      Spicetify.Platform.History.push('/'); steps.push(open());
      await wait(120); steps.push(open()); under.replaceWith(next);
      await wait(25); steps.push(open()); next.append(document.createElement('div'));
      await wait(25); steps.push(open());
      await wait(100); steps.push(open()); next.replaceWith(under);
      return steps;
    }), [true, true, true, true, false]);
  });

  await check('page and artist view run under the glass sidebar', async () => {
    await page.evaluate(() => Spicetify.Platform.History.push('/artist/mock'));
    await page.waitForSelector('body.am-artist-open .am-artist-name');
    const layout = await page.evaluate(() => {
      const side = document.getElementById('am-sidebar').getBoundingClientRect().width, view = document.getElementById('am-artist');
      return { side, main: document.querySelector('.am-native-main').getBoundingClientRect().x, pad: parseFloat(getComputedStyle(document.querySelector('.main-view-container__scroll-node-child')).paddingLeft),
        header: document.querySelector('[data-testid="playlist-page"] > [style*="background-color"]').getBoundingClientRect().x, artist: view.getBoundingClientRect().x, gutter: view.offsetWidth - view.clientWidth,
        blur: getComputedStyle(document.getElementById('am-sidebar')).backdropFilter };
    });
    assert.deepEqual([layout.main, Math.round(layout.pad), layout.header, layout.artist, layout.gutter], [0, Math.round(layout.side), 0, 0, 0]);
    // ...and under the toolbar: the main view starts at the window's top and its scroll viewport keeps the toolbar's height clear.
    // Scrollers nested in a page (playlist action bars) keep their own padding.
    const top = await page.evaluate(() => [document.querySelector('.am-native-main').getBoundingClientRect().y, ...[...document.querySelectorAll('[data-overlayscrollbars-viewport]')].filter(v => !v.closest('.right')).map(v => parseFloat(getComputedStyle(v).paddingTop))]);
    assert.deepEqual(top, [0, 56, 0]);
    // Image headers live outside the scroll viewport; they grow by the toolbar's row so they still end with the header.
    const image = await page.evaluate(() => { const r = document.querySelector('.before-scroll-node > :has(> [data-testid="background-image"])').getBoundingClientRect(); return [r.y, r.height]; });
    assert.deepEqual(image, [0, 256]);
    assert.match(layout.blur, /blur/);
  });

  await check('artist page: wheel scrolls the page, Shift+wheel scrolls rows, overlay scrollbar, buttons clear of the drag strip', async () => {
    const index = await page.evaluate(() => [...document.querySelectorAll('#am-artist .am-shelf-track')].findIndex(t => t.scrollWidth > t.clientWidth + 1));
    assert.ok(index >= 0);
    const row = page.locator('#am-artist .am-shelf-track').nth(index);
    const rowLeft = () => page.evaluate(i => document.querySelectorAll('#am-artist .am-shelf-track')[i].scrollLeft, index);
    const pageTop = () => page.evaluate(() => document.getElementById('am-artist').scrollTop);
    // A plain wheel over a row scrolls the page, as in any browser...
    await row.hover();
    // #165: the arrows show while the pointer is over the shelf (the rule hiding them has an id, so the one showing them needs it too).
    await page.waitForFunction(i => getComputedStyle(document.querySelectorAll('#am-artist .am-shelf-track')[i].parentElement.querySelector('.am-next')).opacity === '1', index, { timeout: 3000 });
    // A circle of Home's glass, on the covers' middle.
    assert.deepEqual(await page.evaluate(i => { const shelf = document.querySelectorAll('#am-artist .am-shelf-track')[i].parentElement, next = shelf.querySelector('.am-next'), cover = shelf.querySelector('.am-card-art') || shelf.querySelector('.am-shelf-track'), middle = e => { const b = e.getBoundingClientRect(); return b.top + b.height / 2; }, cs = getComputedStyle(next);
      return [next.offsetWidth, next.offsetHeight, cs.borderTopLeftRadius, Math.abs(middle(next) - middle(cover)) <= 1, !!document.getElementById('am-glass-arrow')?.querySelector('feImage')]; }, index), [30, 30, '50%', true, true]);
    const top = await pageTop();
    await page.mouse.wheel(0, 200);
    await page.waitForFunction(t => document.getElementById('am-artist').scrollTop > t && document.querySelector('.am-scroll-artist').style.opacity === '1', top);
    assert.equal(await rowLeft(), 0);
    // ...and Shift+wheel scrolls the row sideways (the browser's own behaviour). macOS turns Shift+wheel into a
    // horizontal wheel before Chromium sees it, so a synthetic Shift+deltaY does nothing there; send what it sends.
    await row.hover();
    if (process.platform === 'darwin') await page.mouse.wheel(300, 0);
    else { await page.keyboard.down('Shift'); await page.mouse.wheel(0, 300); await page.keyboard.up('Shift'); }
    await page.waitForFunction(i => document.querySelectorAll('#am-artist .am-shelf-track')[i].scrollLeft > 0, index);
    assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('.am-artist-actions')).getPropertyValue('-webkit-app-region') || getComputedStyle(document.querySelector('.am-artist-actions')).appRegion), 'no-drag');
    await page.evaluate(() => { document.getElementById('am-artist').scrollTop = 0; });
  });

  await check('artist page falls back to Spotify on errors', async () => {
    await page.evaluate(() => { Spicetify.GraphQL.Request = async () => ({ errors: [{ message: 'boom' }] }); Spicetify.Platform.History.push('/artist/broken'); });
    await page.waitForFunction(() => !document.body.classList.contains('am-artist-open'));
    errors.splice(0, errors.length, ...errors.filter(e => !e.includes('using Spotify page')));
  });

  await check('library filter and sort', async () => {
    await page.click('text=Albümler');
    await page.waitForSelector('.am-library-card');
    assert.equal(await page.locator('.am-library-card').count(), 20);
    // Cards scroll under the toolbar and its shade, as on Spotify's pages (#145); the title starts below it, and the
    // toolbar's controls still take clicks over the library.
    assert.deepEqual(await page.evaluate(() => { const v = document.getElementById('am-library'), top = parseFloat(getComputedStyle(document.body).getPropertyValue('--am-page-top')), field = document.querySelector('#global-nav-bar input').getBoundingClientRect();
      return [v.getBoundingClientRect().top, v.querySelector('.am-library-title').getBoundingClientRect().top >= top, document.elementFromPoint(field.x + field.width / 2, field.y + field.height / 2)?.closest('#global-nav-bar') != null]; }), [0, true, true]);
    // Album cards name the artist, which Spotify sends in artists[] (albums have no owner).
    assert.equal(await page.textContent('.am-library-card .am-library-sub'), 'Sanatçı 0');
    await page.fill('.am-library-filter', 'rain');
    await page.waitForFunction(() => document.querySelectorAll('.am-library-card').length === 1);
    await page.fill('.am-library-filter', '');
    // Spotify's live search results open under the toolbar, over the library rather than under it.
    await page.fill('#global-nav-bar input', 'sena');
    const results = await page.evaluate(() => { const r = document.getElementById('search-dropdown').getBoundingClientRect(); return document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)?.closest('#search-dropdown')?.id; });
    assert.equal(results, 'search-dropdown');
    await page.fill('#global-nav-bar input', '');
    await page.mouse.click(700, 500);
    // #main stays lifted over the library either way: the library starts at the window's top, under the toolbar (#145).
    assert.equal(await page.evaluate(() => [!!document.getElementById('search-dropdown'), getComputedStyle(document.getElementById('main')).zIndex].join()), 'false,30');
    await page.click('.am-library-sort');
    await page.click('#am-popover [role="menuitemradio"]:has-text("Ada göre (A–Z)")');
    assert.equal(await page.textContent('.am-library-sort'), 'Ada göre (A–Z)');
    await page.waitForFunction(() => document.querySelector('.am-library-name')?.textContent === 'After Hours');
    // Album cards are two targets (#111): the cover and title open the album, the artist line opens the artist.
    const albumCard = '.am-library-card[data-uri="spotify:album:0"]';
    await page.click(albumCard + ' .am-library-card-open');
    await page.waitForFunction(() => Spicetify.Platform.History.location.pathname === '/album/0');
    await page.evaluate(() => Spicetify.Platform.History.push({ pathname: '/', search: '?am-library=albums' }));
    await page.waitForSelector(albumCard);
    await page.click(albumCard + ' .am-library-sub');
    await page.waitForFunction(() => Spicetify.Platform.History.location.pathname === '/artist/a0');
    // Any other subtitle is part of the card's own target.
    await page.evaluate(() => Spicetify.Platform.History.push({ pathname: '/', search: '?am-library=playlists' }));
    await page.waitForSelector('#am-library span.am-library-sub');
    assert.equal(await page.evaluate(() => [...document.querySelectorAll('#am-library span.am-library-sub')].every(s => s.closest('.am-library-card-open'))), true);
    await page.evaluate(() => Spicetify.Platform.History.push({ pathname: '/', search: '?am-library=albums' }));
    await page.waitForSelector(albumCard);
    // A drag takes the cover as its ghost and fades the card's hover tools meanwhile.
    assert.deepEqual(await page.evaluate(sel => {
      const card = document.querySelector(sel), art = card.querySelector('.am-library-art'), dt = new DataTransfer();
      let ghost = null; dt.setDragImage = (el, x, y) => { ghost = [el.className, x > 0 && y > 0]; };
      art.dispatchEvent(new DragEvent('dragstart', { bubbles: true, cancelable: true, dataTransfer: dt }));
      const out = [ghost, document.getElementById('am-library').classList.contains('am-dragging'), getComputedStyle(card.parentElement.querySelector('.am-card-tools button')).opacity];
      card.dispatchEvent(new DragEvent('dragend', { bubbles: true, dataTransfer: dt }));
      out.push(document.getElementById('am-library').classList.contains('am-dragging'));
      return out;
    }, albumCard), [['am-library-art', true], true, '0', false]);
    // Right-click on library card opens context menu
    await page.click('.am-library-card >> nth=0', { button: 'right' });
    assert.ok(await page.locator('#am-popover').isVisible());
    // Spotify's own menu offers removal for a saved album (#59).
    await page.waitForSelector('#am-popover .am-popover-item:has-text("Kitaplıktan Çıkar")');
    assert.deepEqual(await page.locator('#am-popover .am-popover-item').allTextContents(), ['Çal', 'Sıraya Ekle', 'Aç', 'Bağlantıyı Kopyala', 'Kitaplıktan Çıkar']);
    await page.click('#am-popover .am-popover-item:has-text("Kitaplıktan Çıkar")');
    assert.equal(await page.evaluate(() => window.__libraryRemoves.at(-1)), await page.evaluate(() => document.querySelector('.am-library-card').dataset.uri));
    assert.ok(await page.locator('#am-popover').isHidden());
  });

  await check('sidebar lists yours or Spotify\'s playlists, picked on the heading (#108)', async () => {
    const heading = '#am-sidebar .am-nav-heading:has(.am-nav-add)', rowCount = await page.locator('#am-sidebar .am-list-row').count();
    await page.click(heading, { button: 'right', position: { x: 10, y: 5 } });
    assert.deepEqual(await page.locator('#am-popover .am-popover-item').allTextContents(), ['Yeni Çalma Listesi', 'Yeni Klasör', 'Tümü', 'Senin Listelerin', 'Spotify’ın Listeleri', 'Son listeler']);
    assert.equal(await page.textContent('#am-popover [aria-checked="true"]'), 'Tümü');
    await page.click('#am-popover .am-popover-item:has-text("Spotify’ın Listeleri")');
    // Spotify's own By Spotify filter, so the recent ones are the most recent of that kind; the heading names it. The
    // pinned folder stays: Hüzünlü in it is Spotify's.
    await page.waitForFunction(() => [...document.querySelectorAll('#am-sidebar .am-list-row .am-list-name')].map(n => n.textContent).join() === 'Ruh Hali,Haftalık Keşif');
    assert.equal(await page.evaluate(h => document.querySelector(h).firstChild.nodeValue, heading), 'Listeler · Spotify');
    assert.ok(await page.evaluate(() => window.__libraryFilters.includes('2,103')));
    assert.equal(await settingsWindow.state('sideLists'), 'Spotify’ın Listeleri');
    await shot('sidebar-lists-spotify');
    await settingsWindow.pick('sideLists', 'Tümü');
    await page.waitForFunction(n => document.querySelectorAll('#am-sidebar .am-list-row').length === n, rowCount);
    assert.equal(await page.evaluate(h => document.querySelector(h).firstChild.nodeValue, heading), 'Listeler');
  });

  await check('All Playlists filters by who made a playlist, in Music\'s menu or as pills (#108)', async () => {
    await page.evaluate(() => Spicetify.Platform.History.push({ pathname: '/', search: '?am-library=playlists' }));
    await page.waitForSelector('.am-library-menu');
    const all = await page.locator('.am-library-card').count();
    const names = () => page.locator('.am-library-card .am-library-name').allTextContents();
    const showing = list => page.waitForFunction(list => JSON.stringify([...document.querySelectorAll('.am-library-card .am-library-name')].map(n => n.textContent).sort()) === JSON.stringify(list.slice().sort()), list);
    const menu = () => page.locator('#am-popover .am-popover-item').allTextContents();
    // Music's All Playlists menu: the filter, then Sort Options; nobody here made a Mixed playlist inside a folder.
    await page.click('.am-library-menu');
    assert.deepEqual(await menu(), ['Tüm Listeler', 'Senin Listelerin', 'Spotify’ın Listeleri', 'Mix’li Listeler', 'Başkalarının Listeleri', 'Sıralama']);
    assert.equal(await page.getAttribute('#am-popover [aria-checked="true"]', 'role'), 'menuitemradio');
    // A filter lists the playlists inside folders (Hüzünlü is Spotify's, in Ruh Hali) and hides the folders.
    await page.click('#am-popover .am-popover-item:has-text("Spotify’ın Listeleri")');
    await showing(['Haftalık Keşif', 'Hüzünlü']);
    assert.match(await page.textContent('.am-library-status'), /^2 \/ \d+ öğe$/);
    assert.ok(await page.$eval('.am-library-menu', b => b.classList.contains('am-filtered')));
    await page.click('.am-library-menu');
    await page.click('#am-popover .am-popover-item:has-text("Mix’li Listeler")');
    await showing(['Yol Şarkıları']);
    await page.click('.am-library-menu');
    await page.click('#am-popover .am-popover-item:has-text("Başkalarının Listeleri")');
    await showing(['90\'lar Türkçe Pop']);
    await page.click('.am-library-menu');
    await page.click('#am-popover .am-popover-item:has-text("Senin Listelerin")');
    await page.waitForFunction(() => document.querySelector('.am-library-name') && ![...document.querySelectorAll('.am-library-name')].some(n => n.textContent === 'Haftalık Keşif'));
    const own = await names();
    assert.ok(own.includes('Neşeli') && own.includes('Beğenilen Şarkılar') && own.includes('Sabah Kahvesi') && !own.includes('Ruh Hali') && !own.includes('90\'lar Türkçe Pop'), own.join());
    assert.equal(JSON.parse(await page.evaluate(() => localStorage.getItem('mcloud:settings'))).listFilter, 'own');
    // Sort Options is a submenu with Music's four orders and the direction, each ticked when current.
    await page.click('.am-library-menu');
    await page.hover('#am-popover .am-popover-item:has-text("Sıralama")');
    await page.waitForSelector('#am-popover-sub:not([hidden])');
    assert.deepEqual(await page.locator('#am-popover-sub .am-popover-item').allTextContents(), ['Başlık', 'Son Eklenenler', 'Son Çalınanlar', 'Çalma Listesi Türü', 'Artan', 'Azalan']);
    assert.deepEqual(await page.locator('#am-popover-sub [aria-checked="true"]').allTextContents(), ['Son Çalınanlar', 'Artan']);
    await page.click('#am-popover-sub .am-popover-item:has-text("Başlık")');
    await page.waitForFunction(() => document.querySelector('.am-library-name')?.textContent === 'Akustik Akşamlar');
    await page.click('.am-library-menu');
    await page.hover('#am-popover .am-popover-item:has-text("Sıralama")');
    await page.click('#am-popover-sub .am-popover-item:has-text("Azalan")');
    await page.waitForFunction(() => document.querySelector('.am-library-name')?.textContent === 'Yol Şarkıları');
    await shot('playlists-filter-menu');
    // Spotify's pills instead: the filter under the search field, the sort alone in the menu.
    await settingsWindow.pick('listFilters', 'Düğmeler');
    await page.waitForSelector('.am-library-pills');
    assert.deepEqual(await page.locator('.am-library-pill').allTextContents(), ['Tümü', 'Senin Listelerin', 'Spotify’ın Listeleri', 'Mix’li Listeler', 'Başkalarının Listeleri']);
    assert.equal(await page.textContent('.am-library-pill[aria-pressed="true"]'), 'Senin Listelerin');
    await page.click('.am-library-pill:has-text("Başkalarının Listeleri")');
    await showing(['90\'lar Türkçe Pop']);
    await page.click('.am-library-menu');
    assert.deepEqual(await menu(), ['Başlık', 'Son Eklenenler', 'Son Çalınanlar', 'Çalma Listesi Türü', 'Artan', 'Azalan']);
    await page.keyboard.press('Escape');
    await shot('playlists-filter-pills');
    await page.click('.am-library-pill:has-text("Tümü")');
    await page.waitForFunction(n => document.querySelectorAll('.am-library-card').length === n, all);
    assert.ok((await names()).includes('Ruh Hali'), 'all playlists keep the folders');
    await settingsWindow.pick('listFilters', 'Menüde');
    for (const option of ['Son Çalınanlar', 'Artan']) {
      await page.click('.am-library-menu');
      await page.hover('#am-popover .am-popover-item:has-text("Sıralama")');
      await page.click(`#am-popover-sub .am-popover-item:has-text("${option}")`);
    }
    assert.deepEqual(await page.evaluate(() => ['listFilter', 'listSort', 'listDesc'].map(k => JSON.parse(localStorage.getItem('mcloud:settings') || '{}')[k])), ['all', 'played', false]);
  });

  await check('library cards get the artist page\'s hover tools (#86)', async () => {
    const open = async kind => { await page.evaluate(k => Spicetify.Platform.History.push({ pathname: '/', search: '?am-library=' + k }), kind); await page.waitForSelector('.am-library-item'); };
    await open('playlists');
    const item = uri => page.locator(`.am-library-item:has(.am-library-card[data-uri="${uri}"])`);
    // A playlist: tools hidden until hover, the art dims, play (bottom left) and "…" (bottom right) sit on the art.
    const list = item('spotify:playlist:1');
    assert.equal(await list.locator('.am-tool-play').evaluate(e => getComputedStyle(e).opacity), '0');
    await list.hover();
    assert.deepEqual(await list.locator('.am-tool-play').evaluate(toolRoots), []);
    await page.waitForFunction(() => getComputedStyle(document.querySelector('.am-library-item:hover .am-tool-play')).opacity === '1');
    // The same buttons as the artist page's: size, no UA border or padding, glass, colour, place.
    assert.equal(await list.locator('.am-tool-play').evaluate(toolLook), artistToolLook);
    assert.equal(await list.locator('.am-tool-more').evaluate(toolLook), artistToolLook);
    const look = await list.evaluate(e => {
      const art = e.querySelector('.am-library-art').getBoundingClientRect(), p = e.querySelector('.am-tool-play').getBoundingClientRect(), m = e.querySelector('.am-tool-more').getBoundingClientRect();
      return { filter: getComputedStyle(e.querySelector('.am-library-art')).filter, left: p.left - art.left, right: art.right - m.right, bottom: art.bottom - p.bottom, nested: !!e.querySelector('.am-library-card .am-card-tools') };
    });
    assert.equal(look.filter, 'brightness(0.92)');
    assert.deepEqual([look.left, look.right, look.bottom, look.nested], [8, 8, 8, false]);
    // Play starts the playlist; "…" opens the menu a right click opens.
    await list.locator('.am-tool-play').click();
    assert.equal(await page.evaluate(() => window.__playedUri), 'spotify:playlist:1');
    assert.ok(await page.locator('#am-popover').isHidden());
    await list.locator('.am-tool-more').click();
    await page.waitForSelector('#am-popover .am-popover-item');
    const more = await page.locator('#am-popover .am-popover-item').allTextContents();
    assert.ok(more.slice(0, 4).join() === ['Çal', 'Sıraya Ekle', 'Aç', 'Bağlantıyı Kopyala'].join() && more.includes('Çalma listesi sil') === false);
    await page.keyboard.press('Escape');
    await item('spotify:playlist:2').click({ button: 'right', position: { x: 20, y: 20 } });
    await page.waitForSelector('#am-popover .am-popover-item');
    assert.deepEqual((await page.locator('#am-popover .am-popover-item').allTextContents()).slice(0, 4), more.slice(0, 4));
    await page.keyboard.press('Escape');
    // A folder has "…" only (Open Folder, New Playlist); Liked Songs plays like a playlist.
    const folder = item('spotify:folder:ruh');
    await folder.hover();
    assert.equal(await folder.locator('.am-tool-play').count(), 0);
    await folder.locator('.am-tool-more').click();
    await page.waitForSelector('#am-popover .am-popover-item');
    assert.equal((await page.locator('#am-popover .am-popover-item').allTextContents())[0], 'Klasörü Aç');
    await page.keyboard.press('Escape');
    assert.equal(await item('spotify:collection:tracks').locator('.am-tool-play').count(), 1);
    // Keyboard focus shows them too.
    await item('spotify:playlist:3').locator('.am-library-card-open').focus();
    await page.waitForFunction(() => getComputedStyle(document.querySelector('.am-library-item:focus-within .am-tool-play')).opacity === '1');
    // Round artist cards get none, as on the artist page.
    await open('artists');
    assert.equal(await page.locator('.am-library-item .am-card-tools').count(), 0);
    assert.equal(await page.locator('.am-library-item').count(), 6);
  });

  await check('search results as macOS 27 Music\'s suggestions', async () => {
    await page.fill('#global-nav-bar input', 'sena');
    const look = await page.evaluate(() => {
      const box = document.querySelector('#search-dropdown > :first-child'), input = document.querySelector('#global-nav-bar input');
      const rows = [...box.querySelectorAll('[role="row"]')], css = (e, p, pseudo) => getComputedStyle(e, pseudo)[p];
      const sub = rows[2].querySelector('[data-encore-id="listRowSubtitle"] > [class*="line-clamp"]');
      const typed = rows[0].querySelector('[class*="color-text-subdued"]');
      return {
        // 1pt under the field's 3pt ring, the glass's blur and Apple's colour steps (#am-search-glass).
        gap: Math.round(box.getBoundingClientRect().top - input.getBoundingClientRect().bottom), radius: css(box, 'borderRadius'),
        glass: css(box, 'backdropFilter'), tone: !!document.querySelector('#am-search-glass feColorMatrix'),
        hint: css(box.querySelector('[data-overlayscrollbars-viewport] > div'), 'display'),
        heights: rows.map(r => r.offsetHeight).join(), gaps: rows.map(r => css(r, 'marginTop')).join(),
        line: [css(rows[2], 'content', '::before'), css(rows[2], 'top', '::before'), css(rows[1], 'content', '::before')].join(),
        art: rows.slice(2).map(r => { const a = r.querySelector('img').parentElement; return a.offsetWidth + '/' + css(a, 'borderRadius'); }).join(),
        typed: [css(typed, 'color'), css(typed.firstElementChild, 'color'), css(typed.firstElementChild, 'fontWeight'), css(rows[1].querySelector('[class*="color-text-subdued"]'), 'color')].join(),
        dot: [css(sub, 'fontSize'), css(sub.lastElementChild, 'content', '::before'), css(sub.querySelector('svg'), 'display')].join(),
        // Spotify's play button over the artwork and the row's buttons wait for the pointer (or the selection).
        rest: [css(rows[2].querySelector('[id$="-play"]'), 'opacity'), css(rows[2].querySelector('[class*="list-row__slot"]'), 'visibility')].join(),
      };
    });
    assert.deepEqual(look, {
      gap: 4, radius: '13px', glass: 'blur(21px) url("#am-search-glass")', tone: true, hint: 'none',
      heights: '24,24,52,52,52', gaps: '0px,0px,11px,11px,11px', line: '"",-6px,none',
      art: '46/5px,46/50%,46/5px', typed: 'rgba(255, 255, 255, 0.55),rgba(255, 255, 255, 0.85),400,rgba(255, 255, 255, 0.85)',
      dot: '0px,"\u00a0·\u00a0",none', rest: '0,hidden',
    });
    // The selection is the accent, 5pt in from the sides; the field shows Apple's focus ring.
    await page.hover('#search-dropdown [role="row"] >> nth=3');
    assert.deepEqual(await page.evaluate(() => { const r = document.querySelectorAll('#search-dropdown [role="row"]')[3], a = getComputedStyle(r, '::after');
      return [a.backgroundColor, a.left, a.right, getComputedStyle(r.querySelector('[data-encore-id="listRowTitle"]')).color, getComputedStyle(document.querySelector('#global-nav-bar input')).boxShadow.includes('0px 0px 0px 3px')]; }),
      ['rgb(250, 45, 72)', '5px', '5px', 'rgb(255, 255, 255)', true]);
    // Hovered, the play button covers the artwork (a click there plays the result, as without the theme) and the
    // row's buttons show.
    await page.waitForTimeout(200);
    assert.deepEqual(await page.evaluate(() => { const r = document.querySelectorAll('#search-dropdown [role="row"]')[3], img = r.querySelector('img').getBoundingClientRect(), play = r.querySelector('[id$="-play"]');
      return [getComputedStyle(play).opacity, !!document.elementFromPoint(img.x + img.width / 2, img.y + img.height / 2).closest('[id$="-play"] button'), Math.round(play.getBoundingClientRect().width), getComputedStyle(r.querySelector('[class*="list-row__slot"]')).visibility]; }),
      ['1', true, 46, 'visible']);
    // #161: an artist's Follow is a flat capsule, on the selection too; the shortcut hint stands at the field's end in small flat keys.
    assert.deepEqual(await page.evaluate(() => {
      const slot = document.querySelectorAll('#search-dropdown [role="row"]')[3].querySelector('[class*="list-row__slot"]'), follow = document.createElement('button');
      follow.setAttribute('data-encore-id', 'buttonSecondary'); follow.textContent = 'Follow'; follow.style.cssText = 'border:1px solid #7c7c7c;border-radius:8px;height:32px'; slot.append(follow);
      const f = getComputedStyle(follow), button = [follow.offsetHeight, f.borderTopWidth, f.borderTopLeftRadius, f.fontSize, f.backgroundColor];
      follow.remove();
      const form = document.createElement('form'); form.setAttribute('role', 'search'); form.style.cssText = 'position:fixed;left:0;top:0;width:400px';
      form.innerHTML = '<div></div><div style="display:flex;align-items:center;box-sizing:border-box;width:400px;padding:0 64px 0 36px"><span>What do you want to play?</span><span style="margin-inline-end:-12px;padding:0 12px"><kbd style="padding:2px 6px;margin:0 2px;font-size:16px">Ctrl</kbd><kbd style="padding:2px 6px;margin:0 2px;font-size:16px">L</kbd></span></div>';
      document.getElementById('global-nav-bar').append(form);
      const keys = form.querySelectorAll('kbd'), k = getComputedStyle(keys[1]), hint = [Math.round(form.getBoundingClientRect().right - keys[1].getBoundingClientRect().right), keys[1].offsetHeight, k.fontSize, k.boxShadow, keys[0].getBoundingClientRect().top === keys[1].getBoundingClientRect().top];
      form.remove();
      return [button, hint];
    }), [[26, '0px', '999px', '12px', 'rgba(255, 255, 255, 0.22)'], [64, 20, '11px', 'none', true]]);
    await shot('search-results');
    await page.mouse.click(700, 500);
    await page.waitForFunction(() => !document.getElementById('search-dropdown'));
    // Spotify's loading list (six grey placeholders) takes the same glass and Apple's rows: three queries, then results.
    await page.evaluate(() => mockSearchLoading());
    assert.deepEqual(await page.evaluate(() => {
      const box = document.querySelector('#search-suggestions-loading-dropdown > :first-child'), rows = [...box.querySelectorAll('[data-encore-id="listRow"]')];
      const pic = r => { const p = r.querySelector('[class*="header-side-flex"] > *'), c = getComputedStyle(p); return p.offsetWidth + '/' + c.borderRadius; };
      return [getComputedStyle(box).backdropFilter, getComputedStyle(box).borderRadius, rows.map(r => r.offsetHeight).join(), rows.map(r => getComputedStyle(r).marginTop).join(),
        pic(rows[0]), pic(rows[3]), getComputedStyle(rows[3], '::before').content, rows.map(r => r.querySelectorAll('[data-encore-id="text"]')).map(b => [...b].filter(e => e.offsetHeight).length).join()];
    }), ['blur(21px) url("#am-search-glass")', '13px', '24,24,24,52,52,52', '0px,0px,0px,11px,11px,11px', '12/50%', '46/5px', '""', '1,1,1,2,2,2']);
    // Over the library, as the results are (the library is still open from the check before).
    assert.equal(await page.evaluate(() => { const r = document.querySelector('#search-suggestions-loading-dropdown > :first-child').getBoundingClientRect(); return [document.body.classList.contains('am-library-open'), document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)?.closest('#search-suggestions-loading-dropdown')?.id].join(); }), 'true,search-suggestions-loading-dropdown');
    await shot('search-loading');
    await page.mouse.click(700, 500);
    await page.waitForFunction(() => !document.getElementById('search-suggestions-loading-dropdown'));
    // With the queue sheet open the popover still comes first: its rows' buttons ran under the sheet and could not be seen.
    await page.click('#am-player button[aria-label="Çalma sırası"]');
    await page.waitForFunction(() => document.querySelector('.am-native-right').classList.contains('am-native-panel-open'));
    await page.fill('#global-nav-bar input', 'sena');
    await page.hover('#search-dropdown [role="row"] >> nth=3');
    // The preview's popover is narrower than the client's, so the sheet is drawn over it to test the stacking.
    assert.deepEqual(await page.evaluate(() => { const nav = document.getElementById('global-nav-bar'), sheet = document.querySelector('.am-native-right'), b = document.querySelectorAll('#search-dropdown [role="row"]')[3].querySelector('[class*="list-row__slot"] button').getBoundingClientRect();
      sheet.style.setProperty('left', Math.round(b.left - 40) + 'px', 'important'); const hit = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2); sheet.style.removeProperty('left');
      return [+getComputedStyle(nav).zIndex > +getComputedStyle(sheet).zIndex, !!hit?.closest('#search-dropdown [class*="list-row__slot"] button')]; }), [true, true]);
    await page.mouse.click(700, 500);
    await page.waitForFunction(() => !document.getElementById('search-dropdown'));
    await page.click('#am-player button[aria-label="Çalma sırası"]');
    await page.waitForFunction(() => !document.body.classList.contains('am-panel-open'));
  });

  await check('Spotify\'s tooltips in the menus\' glass', async () => {
    // Spotify's markup (1.3.6): a popper root on <body>, a box, and the text in #hover-or-focus-tooltip.
    await page.evaluate(() => document.body.insertAdjacentHTML('beforeend', '<div data-tippy-root id="mock-tip" style="position:absolute;top:100px;left:100px;z-index:9999"><div><div class="mock-tip-box" style="background:rgb(30,30,30);padding:4px 8px;border-radius:4px"><span id="hover-or-focus-tooltip" role="tooltip">Geri git</span></div></div></div>'));
    assert.deepEqual(await page.evaluate(() => { const box = document.querySelector('#mock-tip .mock-tip-box'), cs = getComputedStyle(box); return [cs.borderRadius, getComputedStyle(box.firstElementChild).fontSize, cs.padding, cs.backgroundColor !== 'rgb(30, 30, 30)']; }), ['8px', '12px', '4px 9px', true]);
    // In Eco a plain fill.
    assert.deepEqual(await page.evaluate(() => { document.body.classList.add('am-solid'); const cs = getComputedStyle(document.querySelector('#mock-tip .mock-tip-box')), r = [cs.backgroundColor, cs.backdropFilter]; document.body.classList.remove('am-solid'); return r; }), ['rgb(44, 44, 46)', 'none']);
    await page.evaluate(() => document.getElementById('mock-tip').remove());
  });

  await check('a menu\'s glass keeps its loaded map pieces when it opens again', async () => {
    // An feImage given its href again paints nothing until it reloads: a new menu showed a sharp square for a frame.
    // A two-row menu (a folder's) moves to a slot already holding its smaller corners, and back.
    await page.evaluate(() => { window.__hrefSets = 0; const mo = new MutationObserver(r => { window.__hrefSets += r.filter(m => m.attributeName === 'href').length; });
      for (const f of document.querySelectorAll('[id^="am-menu-glass-"]')) mo.observe(f, { attributes: true, subtree: true }); });
    // The slot follows the menu's size through a ResizeObserver, which reports in the frame after the menu opens: once
    // its rows are in, two frames pass before the slot is read (a fixed 100ms wait read the last menu's on a slow runner).
    const slots = [], settled = async () => {
      await page.waitForFunction(() => !document.getElementById('am-popover').hidden && document.querySelector('#am-popover .am-popover-item'));
      await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
    };
    for (let n = 0; n < 2; n++) {
      await page.click('.am-more'); await settled(); slots.push(await page.getAttribute('#am-popover', 'data-am-glass')); await page.keyboard.press('Escape');
      await page.click('#am-sidebar .am-list-row[title="Ruh Hali"]', { button: 'right' }); await settled(); slots.push(await page.getAttribute('#am-popover', 'data-am-glass')); await page.keyboard.press('Escape');
    }
    assert.equal(await page.evaluate(() => window.__hrefSets), 0);
    assert.ok(slots[0] !== slots[1] && slots[0] === slots[2] && slots[1] === slots[3], slots.join());
    // Small menus read clearer, as Liquid Glass does on small things: the two-row menu's glass blurs 1.5px, the track menu's 6.8.
    assert.deepEqual(await page.evaluate(([a, b]) => [a, b].map(n => document.querySelector(`#am-menu-glass-${n} feGaussianBlur`).getAttribute('stdDeviation')), [slots[0], slots[1]]), ['6.8', '1.5']);
    // Spotify puts a closed submenu back when it opens again, still marked with a slot another menu took meanwhile:
    // it gets a slot of its own again.
    assert.ok(await page.evaluate(async () => { const frame = () => new Promise(r => requestAnimationFrame(r)), make = () => { const tip = document.createElement('div'); tip.setAttribute('data-tippy-root', ''); tip.innerHTML = '<ul role="menu"><li><button role="menuitem"><span>Row</span></button></li></ul>'; return tip; };
      const a = make(); document.body.append(a); await frame(); const was = a.dataset.amGlass; a.remove(); await frame();
      const b = make(); document.body.append(b); await frame(); document.body.append(a); await frame();
      const own = a.dataset.amGlass !== b.dataset.amGlass && b.dataset.amGlass === was; a.remove(); b.remove(); return own; }));
  });

  await check('every row of our menus has its icon, in Apple Music\'s icon column', async () => {
    await page.click('.am-more');
    await page.waitForTimeout(150); // the opening animation scales the menu
    // The icon centred in a 14px column where text starts (10px in), the label 22px from there.
    assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll('#am-popover .am-popover-item')].map(item => {
      const icon = item.querySelector('.am-menu-icon'), range = document.createRange(); range.selectNodeContents(item.lastChild);
      const left = item.getBoundingClientRect().left;
      return icon && [icon.getBoundingClientRect().left - left, icon.getBoundingClientRect().width, range.getBoundingClientRect().left - left].map(Math.round).join(); }).filter(Boolean).every(v => v === '11,12,32')), true);
    await page.keyboard.press('Escape');
  });

  await check('menus open at once; rows that need the library arrive after (#59)', async () => {
    // Spotify slow to answer: the menu is up within the right-click, its library rows join when they come.
    assert.deepEqual(await page.evaluate(() => { window.__apiDelay = 400; const row = document.querySelector('#am-sidebar .am-list-row[title="Yol Şarkıları"]'), b = row.getBoundingClientRect();
      row.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: b.left + 20, clientY: b.top + 5 }));
      const items = [...document.querySelectorAll('#am-popover .am-popover-item')].map(i => i.textContent); return [!document.getElementById('am-popover').hidden, items.includes('Çal'), items.includes('Sil')]; }), [true, true, false]);
    await page.waitForSelector('#am-popover .am-popover-item:has-text("Sil")');
    await page.evaluate(() => { window.__apiDelay = 0; });
    await page.keyboard.press('Escape');
    // A folder opens titled with its name, as Spotify's folder page is.
    await page.click('#am-sidebar .am-list-row[title="Ruh Hali"]');
    await page.waitForFunction(() => document.querySelector('.am-library-title')?.textContent === 'Ruh Hali');
    await page.evaluate(() => Spicetify.Platform.History.push('/'));
    await page.waitForFunction(() => !document.body.classList.contains('am-library-open'));
    // A folder has a menu too.
    await page.click('#am-sidebar .am-list-row[title="Ruh Hali"]', { button: 'right' });
    assert.deepEqual(await page.locator('#am-popover .am-popover-item').allTextContents(), ['Klasörü Aç', 'Yeni Çalma Listesi']);
    await page.keyboard.press('Escape');
  });

  await check('library actions on playlists and the playing track (#59)', async () => {
    // Your own playlist: on or off your profile, and delete confirmed in a submenu.
    const row = name => `#am-sidebar .am-list-row[title="${name}"]`;
    await page.click(row('Sabah Kahvesi'), { button: 'right' });
    await page.waitForSelector('#am-popover .am-popover-item:has-text("Sil")');
    const items = await page.locator('#am-popover .am-popover-item').allTextContents();
    assert.ok(['Ayrıntıları Düzenle', 'Gizli Yap', 'Sil'].every(t => items.includes(t)) && items.some(t => /^Profil(den Kaldır|e Ekle)$/.test(t)), items.join());
    // Edit details: a small sheet, saved through PlaylistAPI.updateDetails.
    await page.click('#am-popover .am-popover-item:has-text("Ayrıntıları Düzenle")');
    await page.fill('#am-edit-details .am-edit-name', 'Sabah Kahvesi 2');
    await page.click('#am-edit-details .am-edit-save');
    await page.waitForSelector('#am-edit-details', { state: 'detached' });
    assert.equal(await page.evaluate(() => window.__details?.at(-1)?.name), 'Sabah Kahvesi 2');
    await page.click(row('Sabah Kahvesi'), { button: 'right' });
    await page.waitForSelector('#am-popover .am-popover-item:has-text("Sil")');
    await page.hover('#am-popover .am-popover-item:has-text("Sil")');
    await page.click('#am-popover-sub .am-popover-item:has-text("Silinsin")');
    const uri = await page.getAttribute(row('Sabah Kahvesi'), 'data-uri');
    assert.deepEqual(await page.evaluate(() => window.__rootlistRemoves), [uri]);
    // A playlist you follow is only removed from the library.
    await page.evaluate(uri => { window.__followed = [uri]; }, await page.getAttribute(row('Koşu'), 'data-uri'));
    await page.click(row('Koşu'), { button: 'right' });
    await page.waitForSelector('#am-popover .am-popover-item:has-text("Kitaplıktan Çıkar")');
    assert.ok(!(await page.locator('#am-popover .am-popover-item').allTextContents()).includes('Sil'));
    await page.keyboard.press('Escape');
    // The playing track from your own playlist: "Remove from this Playlist" names its row by uid.
    await page.evaluate(uri => { const d = Spicetify.Player.data; window.__ctx = d.context; d.context = { uri }; d.item.uid = 'u1'; }, uri);
    await page.click('.am-more');
    await page.click('#am-popover .am-popover-item:has-text("Bu Listeden Çıkar")');
    assert.deepEqual(await page.evaluate(() => window.__playlistRemoves), [{ uri, items: [{ uri: 'spotify:track:1', uid: 'u1' }] }]);
    await page.evaluate(() => { Spicetify.Player.data.context = window.__ctx; delete Spicetify.Player.data.item.uid; });
  });
  await check('drag and drop onto the sidebar, with Spotify\'s drag data (#59)', async () => {
    // A drag as Spotify's pages start one; edge: 'top' drops on a row's top edge, else its middle.
    const drop = (sel, data, edge) => page.evaluate(([sel, data, edge]) => { const row = [...document.querySelectorAll(sel)].find(n => n.offsetParent), b = row.getBoundingClientRect(), dt = new DataTransfer();
      for (const [k, v] of Object.entries(data)) dt.setData(k, v);
      const opts = { bubbles: true, cancelable: true, dataTransfer: dt, clientX: b.left + 20, clientY: edge === 'top' ? b.top + 2 : b.top + b.height / 2 }, over = new DragEvent('dragover', opts);
      row.dispatchEvent(over); const seen = [over.defaultPrevented, ['am-drop-into', 'am-drop-before', 'am-drop-after'].find(c => row.classList.contains(c)) || '']; row.dispatchEvent(new DragEvent('drop', opts)); return seen; }, [sel, data, edge]);
    const track = { 'text/uri-list': 'https://open.spotify.com/track/9', 'text/x-spotify-tracks': 'spotify:track:9' };
    await drop('#am-sidebar .am-list-row[title="Odak"]', track);   // the first dragover loads the playlists you can add to
    await page.waitForTimeout(100);
    assert.deepEqual(await drop('#am-sidebar .am-list-row[title="Odak"]', track), [true, 'am-drop-into']);
    await page.waitForFunction(() => window.__playlistAdds?.some(a => a.playlistUri === 'spotify:playlist:2' && a.uris.join() === 'spotify:track:9'));
    // A drag without Spotify's data is left alone; an album onto Albums saves it; a playlist onto a pinned row's top
    // edge is pinned above it.
    assert.deepEqual(await drop('#am-sidebar .am-list-row[title="Odak"]', { 'text/plain': 'hello' }), [false, '']);
    const albums = await page.evaluate(() => [...document.querySelectorAll('#am-sidebar .am-nav-row')].findIndex(n => n.textContent === 'Albümler'));
    assert.deepEqual(await page.evaluate(i => { const row = document.querySelectorAll('#am-sidebar .am-nav-row')[i], b = row.getBoundingClientRect(), dt = new DataTransfer(); dt.setData('text/x-spotify-albums', 'spotify:album:7');
      const opts = { bubbles: true, cancelable: true, dataTransfer: dt, clientX: b.left + 20, clientY: b.top + b.height / 2 }, over = new DragEvent('dragover', opts); row.dispatchEvent(over); row.dispatchEvent(new DragEvent('drop', opts)); return over.defaultPrevented; }, albums), true);
    await page.waitForFunction(() => window.__libraryAdds?.includes('spotify:album:7'));
    // The pointer stays over the sidebar after a drop, where rows otherwise hold still; your own move shows at once.
    await page.hover('#am-sidebar .am-list-row[title="Koşu"]');
    assert.deepEqual(await drop('#am-sidebar .am-list-row[title="Sabah Kahvesi"]', { 'text/x-spotify-playlists': 'spotify:playlist:2' }, 'top'), [true, 'am-drop-before']);
    await page.waitForFunction(() => JSON.stringify(window.__pins?.at(-1)) === JSON.stringify(['spotify:playlist:2', { before: { uri: 'spotify:playlist:0' } }]));
    // Spotify tells of a pin only through update_pin. Then the library is put back.
    await page.waitForFunction(() => [...document.querySelectorAll('#am-sidebar .am-list-row')].filter(r => r.querySelector('.am-list-pin')).map(r => r.title).join().includes('Odak,Sabah Kahvesi'));
    await page.evaluate(() => { const l = window.__mockLibrary, [item] = l.splice(l.findIndex(i => i.uri === 'spotify:playlist:2'), 1); item.pinned = false; l.splice(l.findIndex(i => i.uri === 'spotify:playlist:1') + 1, 0, item); window.__libraryUpdate(); });
    await page.mouse.move(0, 0);
    await page.waitForFunction(() => !document.querySelector('#am-sidebar .am-list-row[title="Odak"] .am-list-pin'));
    // A playlist onto the middle of a folder goes into it, at its top.
    assert.deepEqual(await drop('#am-sidebar .am-list-row[title="Ruh Hali"]', { 'text/x-spotify-playlists': 'spotify:playlist:2' }), [true, 'am-drop-into']);
    await page.waitForFunction(() => JSON.stringify(window.__rootlistMoves?.at(-1)) === JSON.stringify(['spotify:playlist:2', { after: { uri: 'spotify:folder:ruh' } }]));
    assert.equal(await page.locator('#am-sidebar .am-drop-into, #am-sidebar .am-drop-before').count(), 0);
    // The sidebar's rows start drags Spotify's pages understand.
    assert.equal(await page.evaluate(() => { const row = document.querySelector('#am-sidebar .am-list-row[title="Odak"]'), dt = new DataTransfer(); row.dispatchEvent(new DragEvent('dragstart', { bubbles: true, dataTransfer: dt })); return row.draggable && dt.getData('text/x-spotify-playlists'); }), 'spotify:playlist:2');
    // #130: the player's artist — album line drags the album; an artist's name drags the artist.
    const lineDrag = sel => page.evaluate(sel => { const node = document.querySelector(sel), dt = new DataTransfer(); node.dispatchEvent(new DragEvent('dragstart', { bubbles: true, cancelable: true, dataTransfer: dt }));
      return [node.closest('[draggable="true"]') === node, dt.getData('text/x-spotify-albums'), dt.getData('text/x-spotify-artists'), dt.getData('text/uri-list')]; }, sel);
    assert.deepEqual(await lineDrag('#am-player .am-track-subtitle'), [true, 'spotify:album:0', '', 'https://open.spotify.com/album/0']);
    assert.deepEqual(await lineDrag('#am-player .am-track-subtitle .am-lcd-link[data-uri="spotify:artist:0"]'), [true, '', 'spotify:artist:0', 'https://open.spotify.com/artist/0']);
    assert.deepEqual(await lineDrag('#am-player .am-track-subtitle .am-lcd-link[data-uri="spotify:album:0"]'), [true, 'spotify:album:0', '', 'https://open.spotify.com/album/0']);
  });
  await check('Spotify\'s menus in the theme\'s measure, their icons in Apple Music\'s column (#59)', async () => {
    // Spotify's rows: [icon | label], and a submenu row [icon + label | chevron].
    const shown = () => page.evaluate(() => [...document.querySelectorAll('#mock-tip svg')].map(s => s.getBoundingClientRect().width > 0));
    await page.evaluate(() => { const tip = document.createElement('div'); tip.id = 'mock-tip'; tip.setAttribute('data-tippy-root', '');
      const icon = '<svg width="16" height="16"><rect width="16" height="16"/></svg>';
      // Spotify's rows are flex rows.
      tip.innerHTML = `<style>#mock-tip :is(button,[role="menuitem"]) { display: flex; align-items: center; border: 0; font: inherit }</style><ul role="menu"><li><button role="menuitem"><div>${icon}</div><div><span>Add to queue</span></div></button></li><div></div><li><div role="menuitem"><div><div role="search"><input placeholder="Find a playlist"><div><span>${icon}</span></div></div></div></div></li><li><button role="menuitem" aria-expanded="false"><div><span>${icon}</span>Share</div><div>${icon}</div></button></li><li><button role="link" disabled><div>${icon}</div><div><span>Report</span></div><div>${icon}</div></button></li><li><button role="menuitem"><span>${icon}Experimental features</span></button></li><li><button><div>${icon}</div><div>Home config</div></button></li><li><button role="menuitem"><div><span>Profile</span></div></button></li><li><button role="menuitem" id="mock-update"><div data-encore-id="listRow"><div class="e-legacy-list-row__header-side"><img width="56" height="56" src="data:image/gif;base64,R0lGODlhAQABAAAAACw="></div><div class="e-legacy-list-row__header"><div class="e-legacy-list-row__column"><p>New show near you</p></div><div class="e-legacy-list-row__slot"><div></div></div></div></div></button></li></ul>`;
      document.body.append(tip); });
    await page.waitForFunction(() => document.querySelector('#mock-tip [role="menuitem"][data-am-iconed]'));
    // The search icon is part of its field: it stays, at 12px.
    // Report, a role="link" row: its leading icon goes too, its "opens outside" mark stays, in the same measure.
    // Your Updates rows keep their picture at its size; the unread dot takes the accent.
    assert.deepEqual(await page.evaluate(() => { const row = document.getElementById('mock-update'), img = row.querySelector('img'), dot = row.querySelector('[class*="list-row__slot"] > div');
      return [getComputedStyle(img.parentElement).display !== 'none' && img.getBoundingClientRect().width, getComputedStyle(dot).backgroundColor === getComputedStyle(document.body).getPropertyValue('--am-accent').trim().replace(/^#(..)(..)(..)$/, (m, r, g, b) => `rgb(${parseInt(r, 16)}, ${parseInt(g, 16)}, ${parseInt(b, 16)})`)]; }), [56, true]);
    // Every leading icon shows (Spicetify's rows hold the icon and the label in one part); a submenu's chevron gives way
    // to the theme's ›.
    assert.deepEqual(await shown(), [true, true, true, false, true, true, true, true]);
    // Spicetify's own rows are bare buttons: same measure.
    assert.equal(await page.evaluate(() => getComputedStyle([...document.querySelectorAll('#mock-tip li > button')].find(b => b.textContent === 'Home config')).padding), '3px 10px');
    assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('#mock-tip [role="link"]')).padding), '3px 10px');
    // "Find a playlist" as a macOS search field.
    assert.deepEqual(await page.evaluate(() => { const i = getComputedStyle(document.querySelector('#mock-tip [role="search"] input')); return [i.height, i.borderRadius, i.fontSize]; }), ['24px', '7px', '13px']);
    // A submenu row (aria-expanded) ends in the theme's thin ›, not Spotify's triangle.
    assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('#mock-tip [aria-expanded] > :last-child'), '::after').content), '"›"');
    // In the theme's menu measure: 13px labels on 21px rows, separators as the theme's.
    assert.deepEqual(await page.evaluate(() => { const item = document.querySelector('#mock-tip [role="menuitem"]'), sep = document.querySelector('#mock-tip ul > div');
      return [getComputedStyle(item).padding, getComputedStyle(item.querySelector('span')).fontSize, getComputedStyle(sep).height, getComputedStyle(sep).marginLeft]; }), ['3px 10px', '13px', '1px', '11px']);
    // As in Apple Music's menus: icons at 12px in a 14px column where a plain row's text starts, the label 22px from
    // there; a row without an icon is not indented.
    assert.deepEqual(await page.evaluate(() => { const slot = document.querySelector('#mock-tip [data-am-icon]'), at = sel => [...document.querySelectorAll('#mock-tip span')].find(n => n.textContent === sel).getBoundingClientRect().left;
      return [getComputedStyle(slot).width, slot.querySelector('svg').getBoundingClientRect().width, Math.round(at('Add to queue') - at('Profile'))]; }), ['14px', 12, 22]);
    // Liked Songs rows take the theme's star for Spotify's purple tile, filled when the row removes the song.
    assert.deepEqual(await page.evaluate(async () => {
      const rows = ['Remove from Liked Songs', 'Add to Liked Songs'].map(label => { const li = document.createElement('li');
        li.innerHTML = `<button role="menuitem"><div><img src="https://misc.scdn.co/liked-songs/liked-songs-64.jpg" width="16" height="16"></div><div><span>${label}</span></div></button>`; document.querySelector('#mock-tip ul').append(li); return li; });
      await new Promise(r => requestAnimationFrame(r));
      const out = rows.map(li => { const slot = li.querySelector('[data-am-liked]'), before = getComputedStyle(slot, '::before'), mask = before.maskImage || before.webkitMaskImage;
        return [slot.dataset.amLiked, getComputedStyle(slot.querySelector('img')).display, mask.includes("fill='black'")]; });
      // The first menu after a launch says Add until the song's state arrives: the star follows the text.
      rows[1].querySelector('span').textContent = 'Remove from Liked Songs'; await new Promise(r => setTimeout(r));
      out.push(rows[1].querySelector('[data-am-liked]').dataset.amLiked);
      rows.forEach(li => li.remove()); return out; }), [['on', 'none', true], ['off', 'none', false], 'on']);
    // A submenu opening down from its row (anchored by its top) rises by the list's padding, so its first row is level
    // with the parent row; one anchored by its bottom (pushed up to fit) stays.
    assert.deepEqual(await page.evaluate(() => ['inset: 0px auto auto 0px', 'inset: auto auto 0px 0px'].map(inset => { const sub = document.createElement('div'); sub.setAttribute('data-tippy-root', ''); sub.style.cssText = 'position: absolute; ' + inset;
      document.querySelector('#mock-tip ul').append(sub); const m = getComputedStyle(sub).marginTop; sub.remove(); return m; })), ['-5px', '0px']);
    await page.evaluate(() => document.getElementById('mock-tip').remove());
  });

  await check('a scrolling menu list feathers out at its edge (#59)', async () => {
    await page.evaluate(() => { const tip = document.createElement('div'); tip.id = 'mock-scroll-tip'; tip.setAttribute('data-tippy-root', '');
      tip.innerHTML = '<ul role="menu" style="display:block;max-height:100px;overflow-y:auto;margin:0;padding:0">' + Array.from({ length: 12 }, (_, i) => `<li><button role="menuitem"><div><span>List ${i}</span></div></button></li>`).join('') + '</ul>';
      document.body.append(tip); });
    // The rows over the bottom 20px fade out to the edge; the top ones stay whole until the list scrolls.
    await page.waitForFunction(() => [...document.querySelectorAll('#mock-scroll-tip [role="menuitem"]')].some(b => b.style.getPropertyValue('--am-mask')));
    assert.deepEqual(await page.evaluate(() => { const rows = [...document.querySelectorAll('#mock-scroll-tip [role="menuitem"]')], cut = rows.find(b => b.style.getPropertyValue('--am-mask'));
      return [rows[0].style.getPropertyValue('--am-mask'), /linear-gradient/.test(getComputedStyle(cut).maskImage || getComputedStyle(cut).webkitMaskImage)]; }), ['', true]);
    await page.evaluate(() => { const ul = document.querySelector('#mock-scroll-tip ul'); ul.scrollTop = 40; });
    // Scrolled, the top edge feathers too.
    await page.waitForFunction(() => [...document.querySelectorAll('#mock-scroll-tip [role="menuitem"]')].some(b => b.style.getPropertyValue('--am-mask').startsWith('linear-gradient(transparent')));
    await page.evaluate(() => document.getElementById('mock-scroll-tip').remove());
    // Spotify counts a submenu list's height in its own rows (40px, a 32px search); in the theme's rows it ends at the
    // last one: a search, Create, a separator and three folders.
    assert.deepEqual(await page.evaluate(() => { const tip = document.createElement('div'); tip.id = 'mock-folder-tip'; tip.setAttribute('data-tippy-root', '');
      tip.innerHTML = '<style>.mock-section{height:calc(var(--context-menu-submenu-length) * var(--context-menu-submenu-item-height,40px) + var(--context-menu-submenu-item-height,40px) + var(--context-menu-submenu-filter-height,32px) + var(--context-menu-submenu-divider-count,0) * var(--context-menu-submenu-divider-height,0px))}</style>'
        + '<ul role="menu" style="display:block;margin:0;padding:0;list-style:none"><div class="mock-section" style="--context-menu-submenu-length:3;--context-menu-submenu-divider-count:1">'
        + '<li><div role="menuitem"><div><div role="search"><input></div></div></div></li><li><button role="menuitem" style="display:flex;border:0;font:inherit"><span>Create folder</span></button></li><div></div>'
        + ['a', 'b', 'c'].map(n => `<li><button role="menuitem" style="display:flex;border:0;font:inherit"><span>${n}</span></button></li>`).join('') + '</div></ul>';
      document.body.append(tip); const section = tip.querySelector('.mock-section'), last = section.lastElementChild;
      const height = section.getBoundingClientRect().height, content = last.getBoundingClientRect().bottom - section.getBoundingClientRect().top; tip.remove();
      return [height < 140, Math.abs(height - content) <= 6]; }), [true, true], 'Spotify\'s count would be 192px (the preview\'s font is a little taller than the client\'s)');
  });

  await check('a folder\'s submenu in Add to playlist has no "New playlist" of its own (#202)', async () => {
    // Spotify's shape: Add to playlist's list (New playlist at its top stays) and, nested in its rows, a folder's submenu
    // that starts with New playlist and a separator; an empty folder's has nothing else.
    const out = await page.evaluate(async () => {
      const frame = () => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
      const row = (text, more = '') => `<li><button role="menuitem" ${more}><div><span>${text}</span></div></button>`;
      const folder = (id, rows) => `<div data-tippy-root id="${id}" style="position:absolute;inset:0px auto auto 0px;transform:translate3d(300px,0px,0px)"><ul role="menu" style="display:block;height:69px;margin:0;padding:0;list-style:none"><div>${row('New playlist')}</li><div></div>${rows}</div></ul></div>`;
      const tip = document.createElement('div'); tip.id = 'mock-new-tip'; tip.setAttribute('data-tippy-root', ''); tip.style.cssText = 'position:absolute;inset:0px auto auto 0px;transform:translate3d(200px,200px,0px)';
      tip.innerHTML = `<div><ul role="menu" style="display:block;margin:0;padding:0;list-style:none">${row('Add to playlist', 'aria-expanded="true"')}<div data-tippy-root id="mock-new-list" style="position:absolute;inset:0px auto auto 0px;transform:translate3d(200px,0px,0px)"><ul role="menu" style="display:block;margin:0;padding:0;list-style:none">`
        + `${row('New playlist')}</li><div></div>${row('Folder', 'aria-expanded="true"')}${folder('mock-new-folder', row('Playlist') + '</li>')}</li>${row('Empty folder', 'aria-expanded="true"')}${folder('mock-new-empty', '')}</li></ul></div></li></ul></div>`;
      document.body.append(tip); await frame();
      const shown = el => getComputedStyle(el).display !== 'none', f = document.getElementById('mock-new-folder'), rows = f.querySelectorAll('li');
      const result = [shown(document.querySelector('#mock-new-list > ul > li')), shown(rows[0]), shown(rows[0].nextElementSibling), shown(rows[1]),
        Math.abs(f.querySelector('ul').getBoundingClientRect().height - rows[1].getBoundingClientRect().height - 10) <= 1, shown(document.getElementById('mock-new-empty'))];
      tip.remove(); return result; });
    // The list's New playlist stays; the folder's goes with its separator and the list is as tall as its one row; the empty folder opens nothing.
    assert.deepEqual(out, [true, false, false, true, true, false]);
  });

  await check('Spotify 1.3.10\'s Encore menus get the glass, rows, separators and submenus of the old lists', async () => {
    // 1.3.10's shape: the list is a div[data-encore-id="menu"] of menuRow divs (a link row without li, an empty icon slot),
    // menuDivider separators, a submenu row ending in its trailing slot and a hidden svg; a submenu opens in a popover
    // inside the parent's root, its list marked by depth, its shadow a drop-shadow filter, which the glass drops (#246). A folder's popover (depth 2) holding only New playlist opens nothing.
    // The account menu's Your Updates rows hold a 64px Encore listRow after an empty icon slot; they keep their height and
    // sit 10px in from both edges (#236).
    const out = await page.evaluate(async () => {
      const frame = () => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
      const row = (text, more = '', icon = '<svg width="16" height="16"></svg>') => `<div data-encore-id="menuRow" role="menuitem" ${more} style="display:flex;padding:8px 12px;gap:12px;min-height:32px"><div>${icon}</div><div><span>${text}</span></div><div style="min-height:20px"><div style="width:16px;height:16px"><svg></svg></div></div>${more.includes('submenu') ? '<svg style="display:none"></svg>' : ''}</div>`;
      const popover = (depth, rows) => `<div><div data-encore-id="popover" style="position:absolute;z-index:100000;top:0;left:300px;padding:8px;background:#292929;border-radius:8px;filter:drop-shadow(rgba(0,0,0,.3) 0 4px 6px)"><div data-encore-id="menu" role="menu" data-depth="${depth}">${rows}</div></div></div>`;
      const tip = document.createElement('div'); tip.id = 'mock-encore-tip'; tip.setAttribute('data-tippy-root', ''); tip.style.cssText = 'position:absolute;inset:0px auto auto 0px;z-index:9999;transform:translate(200px,200px)';
      tip.innerHTML = `<div id="context-menu"><div data-encore-id="menu" role="menu" style="padding:8px;background:#292929;border-radius:8px;overflow-y:auto">${row('Add to queue')}${row('Report', 'role="link" aria-disabled="true"', '')}<div data-encore-id="menuDivider" role="separator"></div>${row('Add to playlist', 'aria-haspopup="menu" aria-expanded="true" data-has-submenu="true"', '')}</div>`
        + popover(1, row('New playlist') + '<div data-encore-id="menuDivider" role="separator"></div>' + row('Folder', 'aria-haspopup="menu" data-has-submenu="true"', '')) + popover(2, row('New playlist') + '<div data-encore-id="menuDivider" role="separator"></div>') + '</div>';
      const update = text => `<div data-encore-id="menuRow" role="menuitem" style="display:flex;padding:8px 12px;margin:0 -8px"><div></div><div style="flex:1"><div data-encore-id="listRow" role="group" style="display:flex;gap:12px;height:64px;padding-inline:12px"><img alt="" width="48" height="48"><div><span>${text}</span><span>3w</span></div></div></div></div>`;
      tip.querySelector('#context-menu > [role="menu"]').insertAdjacentHTML('beforeend', '<div data-encore-id="menuDivider" role="separator"></div><section data-encore-id="menuSection" role="presentation" style="display:flex;flex-direction:column;padding:8px;overflow-y:scroll;max-height:300px"><h2>Your Updates</h2>' + update('Someone saved your playlist') + update('A concert near you') + '</section>');
      document.body.append(tip); await frame();
      const [sub, folder] = tip.querySelectorAll('[data-encore-id="popover"]'), rows = tip.querySelectorAll('#context-menu > [role="menu"] > [data-encore-id="menuRow"]'), divider = tip.querySelector('[data-encore-id="menuDivider"]');
      const result = [/^\d+$/.test(tip.dataset.amGlass), /^\d+$/.test(sub.dataset.amGlass), getComputedStyle(sub, '::before').backdropFilter.startsWith('url('), getComputedStyle(sub).borderRadius, getComputedStyle(sub).filter,
        Math.round(rows[0].getBoundingClientRect().height) <= 26, getComputedStyle(rows[1].firstElementChild).height !== '1px', getComputedStyle(divider).marginLeft,
        getComputedStyle(rows[2].querySelector(':scope > div:last-of-type'), '::after').content, getComputedStyle(sub.querySelector('[data-encore-id="menuRow"]')).display !== 'none', getComputedStyle(folder).display];
      const updates = [...tip.querySelectorAll('#context-menu [data-encore-id="menuRow"]')].filter(r => r.querySelector('[data-encore-id="listRow"]')), [first, second] = updates.map(r => r.getBoundingClientRect());
      // In their section (Spotify's overflow-y:scroll and 8px padding, the rows pulled out by -8px) they span the menu as
      // its other rows do: no scrollbar gutter on the right while the section doesn't scroll.
      const menuBox = tip.querySelector('#context-menu > [role="menu"]').getBoundingClientRect(), plain = rows[0].getBoundingClientRect();
      // The picture and the list row's end sit the row's own 10px in, as the other rows' icons do (no empty slot, no list padding).
      const list = updates[0].querySelector('[data-encore-id="listRow"]').getBoundingClientRect(), picture = updates[0].querySelector('img').getBoundingClientRect();
      result.push(Math.round(first.height) >= 64, second.top >= first.bottom - .5, Math.round(picture.left - first.left), Math.round(first.right - list.right),
        Math.round(first.left - plain.left), Math.round(plain.right - first.right), Math.round(first.left - menuBox.left) === Math.round(menuBox.right - first.right),
        // Headless Chromium hides scrollbars, so the gutter itself is checked by its cause.
        getComputedStyle(updates[0].closest('[data-encore-id="menuSection"]')).overflowY);
      tip.remove(); return result; });
    assert.deepEqual(out, [true, true, true, '13px', 'none', true, true, '11px', '"›"', true, 'none', true, true, 10, 10, 0, 0, true, 'auto']);
  });

  // A long submenu's list (Add to playlist) is as tall as its rows (#248): Spotify 1.3.10 sets its row and separator sizes
  // again on the Encore menu (32px and 17px) and gives the list a min-height counted in them, which left empty glass.
  await check('a long Encore submenu is as tall as its rows, with no empty space under them (#248)', async () => {
    assert.deepEqual(await page.evaluate(async () => {
      const frame = () => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
      const css = document.createElement('style');
      css.textContent = '.mock-encore-menu{--context-menu-submenu-item-height:32px;--context-menu-submenu-divider-height:17px}.mock-encore-section[data-encore-id="menuSection"]{--context-menu-submenu-filter-height:0px;min-height:calc(var(--context-menu-submenu-length) * var(--context-menu-submenu-item-height,40px) + var(--context-menu-submenu-item-height,40px) + var(--context-menu-submenu-filter-height,32px) + var(--context-menu-submenu-divider-count,0) * var(--context-menu-submenu-divider-height,0px));height:auto}';
      const row = text => `<div data-encore-id="menuRow" role="menuitem" style="display:flex"><div></div><div><span>${text}</span></div></div>`;
      const tip = document.createElement('div'); tip.setAttribute('data-tippy-root', ''); tip.style.cssText = 'position:absolute;inset:0px auto auto 0px;z-index:9999;transform:translate(200px,100px)';
      tip.innerHTML = `<div id="context-menu"><div data-encore-id="menu" role="menu">${row('Add to playlist')}</div><div><div data-encore-id="popover" style="position:absolute;z-index:100000;top:0;left:300px"><div data-encore-id="menu" role="menu" class="mock-encore-menu" data-depth="1"><section data-encore-id="menuSection" role="presentation" class="mock-encore-section" style="--context-menu-submenu-length:5;--context-menu-submenu-divider-count:1;display:flex;flex-direction:column">${row('New playlist')}<div data-encore-id="menuDivider" role="separator"></div>${['One', 'Two', 'Three', 'Four', 'Five'].map(row).join('')}</section></div></div></div></div>`;
      document.head.append(css); document.body.append(tip); await frame();
      const section = tip.querySelector('section'), rows = section.querySelectorAll('[data-encore-id="menuRow"]');
      const empty = Math.round(section.getBoundingClientRect().bottom - rows[rows.length - 1].getBoundingClientRect().bottom), height = section.offsetHeight;
      tip.remove(); css.remove(); return [empty, height];
    }), [0, 6 * 24 + 11]);
  });

  // The account menu (#236): its rows get the theme's line icons in their empty slot (found by link, role and Spotify's
  // own label), Spicetify's own icon gives way to the theme's, an unknown extension's row keeps its empty slot, and a menu
  // that isn't the account menu gets none.
  await check('the account menu\'s rows get the theme\'s icons, one column (#236)', async () => {
    assert.deepEqual(await page.evaluate(async () => {
      const frame = () => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
      const row = (label, attrs = 'role="menuitem"', tag = 'div', slot = '') => `<${tag} data-encore-id="menuRow" ${attrs} style="display:flex;gap:8px"><div>${slot}</div><div><span>${label}</span></div></${tag}>`;
      const menu = (id, rows) => { const tip = document.createElement('div'); tip.id = id; tip.setAttribute('data-tippy-root', ''); tip.style.cssText = 'position:absolute;inset:0px auto auto 0px;z-index:9999;transform:translate(200px,200px)';
        tip.innerHTML = `<div><div data-encore-id="menu" role="menu">${rows}</div></div>`; document.body.append(tip); return tip; };
      const account = menu('mock-account', row('Experimental features', undefined, 'div', '<svg viewBox="0 0 16 16" width="16" height="16"><path d="M1 1h14v14H1z"/></svg>') + row('Account') + row('Profile', 'role="menuitem" href="/user/someone"', 'a') + row('Settings', 'role="menuitem" href="/preferences"', 'a') + row('Private session', 'role="menuitemcheckbox" aria-checked="false"') + row('Log out') + row('Another extension'));
      const other = menu('mock-not-account', row('Add to queue') + row('Log out'));
      await frame();
      const rows = [...account.querySelectorAll('[data-encore-id="menuRow"]')], slot = r => r.firstElementChild;
      const out = rows.map(r => slot(r).hasAttribute('data-am-glyph'));
      out.push(/data:image\/svg\+xml/.test(getComputedStyle(slot(rows[0]), '::before').maskImage || getComputedStyle(slot(rows[0]), '::before').webkitMaskImage), getComputedStyle(slot(rows[0]).firstElementChild).display);
      out.push(new Set(rows.map(r => Math.round(r.lastElementChild.getBoundingClientRect().left))).size, [...other.querySelectorAll('[data-am-glyph]')].length);
      account.remove(); other.remove(); return out;
    }), [true, true, true, true, true, true, false, true, 'none', 1, 0]);
  });

  // Spotify 1.3.13's menu layout empties the icon slot of most rows (hidden by its own CSS when a list has no icon at all,
  // as Share's): they get the theme's icon by their label, before the shortcut key. Rows with an icon keep Spotify's, and
  // a label the theme does not know keeps the empty slot.
  await check('menu rows Spotify leaves without their icon get the theme\'s (Share, Go to artist, …)', async () => {
    await page.evaluate(async () => {
      const row = (label, slot = '', key = '', more = '') => `<div data-encore-id="menuRow" role="menuitem" ${more} style="display:flex;align-items:center;gap:8px"><div class="mock-slot">${slot}</div><div style="flex:1"><span>${label}</span></div><div>${key && `<span>${key}</span>`}</div></div>`;
      const icon = '<svg viewBox="0 0 16 16" width="16" height="16"><path d="M7 1h2v6h6v2H9v6H7V9H1V7h6z"/></svg>', line = '<div data-encore-id="menuDivider" role="separator"></div>';
      const tip = document.createElement('div'); tip.id = 'mock-v2'; tip.setAttribute('data-tippy-root', ''); tip.style.cssText = 'position:absolute;inset:0px auto auto 0px;z-index:9999;transform:translate(420px,200px)';
      tip.innerHTML = `<style>#mock-v2 .mock-slot { width: 16px; display: none } #mock-v2 [role="menu"]:has(.mock-slot:not(:empty)) .mock-slot { display: flex } #mock-v2 [role="menu"] { width: 270px; line-height: 0 }</style><div id="context-menu"><div data-encore-id="menu" role="menu">${row('Add to queue', icon, 'Q')}${row('Exclude from your taste profile')}${line}${row('Go to song radio', '', 'R')}${row('Go to artist', '', 'A')}${row('Go to album', '', 'A')}${row('View credits')}${row('Another extension')}${line}${row('Share', icon, 'S', 'aria-haspopup="menu" aria-expanded="true" data-has-submenu="true"')}</div>`
        + `<div><div data-encore-id="popover" style="position:absolute;z-index:100000;top:180px;left:285px"><div data-encore-id="menu" role="menu" data-depth="1" style="width:190px">${row('Copy link to Song')}${row('Embed track')}</div></div></div></div>`;
      document.body.append(tip); await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
    });
    await shot('menu-icons');
    assert.deepEqual(await page.evaluate(() => { const tip = document.getElementById('mock-v2'), rows = [...tip.querySelectorAll('[data-encore-id="menuRow"]')];
      const out = rows.map(r => { const s = r.firstElementChild, before = getComputedStyle(s, '::before'); return s.hasAttribute('data-am-glyph') && s.getBoundingClientRect().width === 14 && before.width === '14px' && /^url\("data:image\/svg/.test(before.maskImage || before.webkitMaskImage) && s.style.getPropertyValue('--am-glyph'); });
      const icons = out.filter(Boolean), kept = getComputedStyle(rows[0].querySelector('svg')).display !== 'none'; tip.remove();
      return [out.map(Boolean), new Set(icons).size, kept]; }), [[false, true, true, true, true, true, false, false, true, true], 7, true]);
  });

  await check('a Spotify menu that opens inside a sheet gets the theme\'s menu (#59)', async () => {
    // Shared with: the Listener ▾ menu (Leave playlist) is a [data-tippy-root] inside the react-modal's dialog.
    await page.evaluate(() => { const portal = document.createElement('div'); portal.className = 'ReactModalPortal'; portal.id = 'mock-sheet-menu';
      portal.innerHTML = '<div><div role="dialog" tabindex="-1"><div data-testid="playlist-permissions-modal"><button>Listener</button><div class="mock-slot"></div></div></div></div>'; document.body.append(portal);
      portal.querySelector('[role="dialog"]').focus(); });
    await page.waitForTimeout(50);
    await page.evaluate(() => { const tip = document.createElement('div'); tip.setAttribute('data-tippy-root', '');
      tip.innerHTML = '<div><ul role="menu"><li><button role="menuitemradio" style="padding:8px 8px 8px 12px"><div><svg width="16" height="16"></svg></div><div><span>Leave playlist</span></div></button></li></ul></div>';
      document.querySelector('#mock-sheet-menu .mock-slot').append(tip); });
    await page.waitForFunction(() => document.querySelector('#mock-sheet-menu [data-tippy-root]')?.dataset.amGlass !== undefined);
    assert.deepEqual(await page.evaluate(() => { const row = document.querySelector('#mock-sheet-menu [role="menuitemradio"]'), style = getComputedStyle(row);
      return [style.paddingTop, style.paddingLeft, Math.round(row.querySelector('svg').getBoundingClientRect().width)]; }), ['3px', '10px', 12]);
    await page.evaluate(() => document.getElementById('mock-sheet-menu').remove());
  });

  await check('Spotify\'s snackbars come up as the theme\'s glass toast, with their button (#59)', async () => {
    await page.evaluate(() => { const c = document.createElement('div'); c.className = 'notistack-SnackbarContainer';
      c.innerHTML = '<div class="notistack-Snackbar"><div role="alert"><div><span data-encore-id="text">Removed from Your Library.</span><button>Undo</button></div></div></div>';
      c.querySelector('button').onclick = () => { window.__undo = true; }; c.firstChild.__reactFiber$mock = { memoizedProps: {}, return: { memoizedProps: { open: true, id: 'undo' } } };
      document.querySelector('.mock-snackbar-host').append(c); });
    await page.waitForFunction(() => document.querySelector('.am-toasts > .am-toast-show:last-child')?.firstChild?.textContent === 'Removed from Your Library.');
    assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('.notistack-SnackbarContainer')).visibility), 'hidden');
    await page.click('.am-toasts > :last-child .am-toast-action');
    assert.ok(await page.evaluate(() => window.__undo));
    assert.deepEqual(await page.evaluate(() => window.__closedSnacks), ['undo'], 'one with a button closes with our toast, after its click');
    await page.evaluate(() => document.querySelector('.notistack-SnackbarContainer').remove());
    // Two at once stack: the newest at the bottom, the other above it, apart.
    await page.evaluate(() => { const c = document.createElement('div'); c.className = 'notistack-SnackbarContainer'; document.querySelector('.mock-snackbar-host').append(c);
      for (const m of ['Added to queue', 'Added to Your Library.']) { const s = document.createElement('div'); s.className = 'notistack-Snackbar'; s.innerHTML = `<div role="alert"><span data-encore-id="text">${m}</span></div>`; s.__reactFiber$mock = { memoizedProps: { open: true, id: m } }; c.append(s); } });
    await page.waitForFunction(() => document.querySelectorAll('.am-toasts > .am-toast-show').length >= 2);
    // Closed at once, so Spotify's provider (preventDuplicate) shows the next one with the same text right away.
    assert.deepEqual(await page.evaluate(() => window.__closedSnacks.slice(1)), ['Added to queue', 'Added to Your Library.']);
    await page.waitForTimeout(350);
    assert.ok(await page.evaluate(() => { const [a, b] = [...document.querySelectorAll('.am-toasts > .am-toast-show')].slice(-2), ra = a.getBoundingClientRect(), rb = b.getBoundingClientRect();
      return a.textContent === 'Added to queue' && b.textContent === 'Added to Your Library.' && ra.bottom <= rb.top; }), 'the newest sits under the older one, without overlap');
    await page.evaluate(() => document.querySelector('.notistack-SnackbarContainer').remove());
  });
  await shot('library');

  await check('the toolbar Home leaves a library view (#59)', async () => {
    // Library views are /?am-library=…; Spotify's Home does nothing where the path is already '/'.
    await page.click('text=Albümler');
    await page.waitForSelector('body.am-library-open');
    // A stand-in for Spotify's Home in the toolbar's centre group, for this check only (the toolbar glass counts shapes).
    await page.evaluate(() => { const b = document.createElement('button'); b.className = 'mock-home'; b.textContent = 'H'; b.onclick = () => { if (Spicetify.Platform.History.location.pathname !== '/') Spicetify.Platform.History.push('/'); }; document.querySelector('#global-nav-bar .am-toolbar-center').prepend(b); });
    // It does not look selected there: its filled house is drawn as Spotify's outline one.
    await page.evaluate(() => { document.querySelector('#global-nav-bar .mock-home').innerHTML = '<svg viewBox="0 0 24 24" width="16" height="16"><path d="M0 0h24v24H0z"/></svg>'; });
    assert.deepEqual(await page.evaluate(() => { const b = document.querySelector('#global-nav-bar .mock-home'); return [getComputedStyle(b.querySelector('svg')).webkitMaskImage.includes('svg'), getComputedStyle(b.querySelector('path')).opacity]; }), [true, '0']);
    await page.click('#global-nav-bar .mock-home');
    await page.waitForFunction(() => !document.body.classList.contains('am-library-open'));
    assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('#global-nav-bar .mock-home svg')).webkitMaskImage), 'none', 'Home stays outlined at home');
    assert.equal(await page.evaluate(() => Spicetify.Platform.History.location.search), '');
    await page.evaluate(() => document.querySelector('#global-nav-bar .mock-home').remove());
    await page.click('text=Albümler');
    await page.waitForSelector('body.am-library-open .am-library-card');
  });

  await check('a sheet over the library opens without a grey fade', async () => {
    // Spotify fades .Root's background; #main is lifted over the library while a sheet is open.
    await page.click('#am-sidebar [aria-label="Arkadaş etkinliği"]');
    await page.waitForFunction(() => document.body.classList.contains('am-panel-open'));
    assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('.Root')).backgroundColor), 'rgba(0, 0, 0, 0)');
    // #main is lifted over the library while a sheet is open; the library must still take clicks.
    assert.equal(await page.evaluate(() => { const card = document.querySelector('.am-library-card'), b = card.getBoundingClientRect(); return card.contains(document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2)); }), true, 'library cards are covered while a sheet is open');
    await page.click('#am-sidebar [aria-label="Arkadaş etkinliği"]');
    await page.waitForFunction(() => !document.body.classList.contains('am-panel-open'));
  });

  await check('back to the library: its last contents at once, refreshed behind them', async () => {
    // Albums is open: leave for one of Spotify's pages and come back. No "Loading your library…": the cards are there
    // in the same task, and LibraryAPI is asked again in the background.
    assert.deepEqual(await page.evaluate(async () => {
      const api = Spicetify.Platform.LibraryAPI, get = api.getContents; let calls = 0; api.getContents = (...a) => { calls++; return get.apply(api, a); };
      Spicetify.Platform.History.push('/playlist/mock');
      await new Promise(r => setTimeout(r, 800));
      Spicetify.Platform.History.push({ pathname: '/', search: '?am-library=albums' });
      const now = [document.querySelectorAll('.am-library-card').length, document.querySelector('.am-library-status').textContent];
      await new Promise(r => setTimeout(r, 100)); api.getContents = get;
      return [...now, calls > 0];
    }), [20, '20 öğe', true]);
  });

  // System Settings' traffic lights at the sidebar's top: close (red, its glyph under the pointer) closes the window;
  // minimise and zoom are grey and disabled.
  await check('settings window: macOS traffic lights, close works, minimise and zoom greyed', async () => {
    await page.evaluate(() => window.__menuItems.find(i => ['mcloud Ayarları', 'mcloud Settings'].includes(i.name)).onClick());
    await page.waitForSelector('#am-settings .am-settings-sidetop .am-settings-lights');
    await page.hover('#am-settings .am-settings-lights .am-traffic-close');
    assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll('#am-settings .am-settings-lights button')].map(b => {
      const c = getComputedStyle(b), svg = getComputedStyle(b.querySelector('svg'));
      return [b.className.split(' ')[0], c.width, c.borderRadius, b.disabled, b.disabled ? svg.display : svg.opacity];
    })), [['am-traffic-close', '14px', '50%', false, '1'], ['am-traffic-minimize', '14px', '50%', true, 'none'], ['am-traffic-zoom', '14px', '50%', true, 'none']]);
    await page.click('#am-settings .am-settings-lights .am-traffic-close');
    await page.waitForFunction(() => !document.querySelector('#am-settings .am-settings-lights'));
  });

  await check('settings window: the profile menu\'s mcloud opens the settings, drawn from the definitions (#76, #179)', async () => {
    // The profile menu holds one "mcloud Settings" entry; the old submenu is only the fallback.
    assert.deepEqual(await page.evaluate(() => [window.__menuItems.map(i => i.name), window.__menus.length]), [['mcloud Ayarları'], 0]);
    await page.evaluate(() => window.__menuItems.find(i => i.name === 'mcloud Ayarları').onClick());
    // System Settings' sidebar of panes with a search field: a pane per part of the window, groups apart by a gap; Now
    // Playing's icon is the player's Now Playing button, not a lyrics bubble (Spicy Lyrics has that one).
    await page.waitForSelector('#am-settings .am-settings-box[role="dialog"]');
    const tabs = () => page.locator('#am-settings .am-settings-tab').allTextContents();
    assert.deepEqual(await tabs(), ['Genel', 'Kenar Çubuğu', 'Oynatıcı', 'Şimdi Çalan', 'Ana Sayfa ve Arama', 'Albümler ve Listeler', 'Yenilikler']);
    assert.deepEqual(await page.locator('#am-settings .am-settings-tab.am-settings-gap').evaluateAll(t => t.map(n => n.dataset.group)), ['sidebar', 'home', 'news']);
    assert.equal(await page.evaluate(() => document.querySelector('#am-settings .am-settings-icon[data-pane="nowplaying"] svg').innerHTML.includes('M14.5 4v16')), true);
    // It reopens on the last pane (Sidebar, where the All Playlists filter check left it), as macOS does; the title names it.
    assert.equal(await page.textContent('#am-settings .am-settings-title'), 'Kenar Çubuğu');
    // Rows: the label on the left, the control at the right; the "Apple Music or Spotify" choices last, under their heading.
    await page.click('#am-settings .am-settings-tab:has-text("Oynatıcı")');
    assert.deepEqual(await page.locator('#am-settings .am-settings-label').allTextContents(), ['Albüm kapağı', 'Kapağa tıklama', 'Liquid Glass', 'Düğmeler', 'Oynatıcıda sağ tık', 'Şarkı adına tıklama']);
    assert.deepEqual(await page.locator('#am-settings .am-settings-section').allTextContents(), ['Apple Music mı, Spotify mı?']);
    assert.ok(await page.evaluate(() => {
      const row = document.querySelector('#am-settings [data-key="artwork"]').getBoundingClientRect(), label = document.querySelector('#am-settings [data-key="artwork"] .am-settings-label').getBoundingClientRect(), sw = document.querySelector('#am-settings [data-key="artwork"] .am-settings-switch').getBoundingClientRect();
      return label.left - row.left < 20 && row.right - sw.right < 20;
    }));
    await page.click('#am-settings [data-key="artwork"] .am-settings-switch');
    assert.ok(await page.evaluate(() => document.body.classList.contains('am-no-artwork')));
    assert.equal(await page.getAttribute('#am-settings [data-key="artwork"] .am-settings-switch', 'aria-checked'), 'false');
    // Frosted; the selected pane in the accent.
    assert.deepEqual(await page.evaluate(() => {
      const box = document.querySelector('#am-settings .am-settings-box'), tab = document.querySelector('#am-settings .am-settings-tab.am-selected');
      return [getComputedStyle(box).backdropFilter.split('(')[0], getComputedStyle(tab).backgroundColor === getComputedStyle(document.documentElement).getPropertyValue('--am-accent').trim().replace(/^#(..)(..)(..)$/, (_, r, g, b) => `rgb(${parseInt(r, 16)}, ${parseInt(g, 16)}, ${parseInt(b, 16)})`)];
    }), ['blur', true]);
    await shot('settings-window');
    // General: the look in pictures, the accent, glass with a one-line note (no "?"), the language on a card of its own,
    // and last the version and Restore Defaults…, which asks in place first.
    await page.click('#am-settings .am-settings-tab:has-text("Genel")');
    assert.deepEqual(await page.locator('#am-settings .am-settings-row[data-key]').evaluateAll(r => r.map(n => n.dataset.key)), ['appearance', 'accent', 'optimized', 'glass', 'reduceMotion', 'lang']);
    assert.deepEqual([await page.locator('#am-settings .am-settings-card').count(), await page.locator('#am-settings .am-settings-section').count(), await page.locator('#am-settings .am-settings-help-button').count()], [3, 0, 0]);
    assert.deepEqual(await page.locator('#am-settings [data-key="appearance"] .am-settings-tile-label').allTextContents(), ['Koyu', 'Açık']);
    await page.click('#am-settings [data-key="accent"] [aria-label="Mavi"]');
    assert.equal(await page.evaluate(() => document.documentElement.style.getPropertyValue('--am-accent')), '#0a84ff');
    assert.equal(await page.textContent('#am-settings .am-settings-about .am-settings-value'), '2.12');
    await page.click('#am-settings .am-settings-about .am-settings-button:has-text("Varsayılanlara Dön…")');
    assert.deepEqual(await page.locator('#am-settings .am-settings-about .am-settings-button').allTextContents(), ['Yenilikler', 'Vazgeç', 'Varsayılanlara Dön']);
    await page.click('#am-settings .am-settings-about .am-settings-button:has-text("Vazgeç")');
    assert.deepEqual(await page.locator('#am-settings .am-settings-about .am-settings-button').allTextContents(), ['Yenilikler', 'Varsayılanlara Dön…']);
    // What's New, from the version's button or the last tab: a card per release, newest first, the one installed on top.
    await page.click('#am-settings .am-settings-about .am-settings-button:has-text("Yenilikler")');
    assert.deepEqual([await page.textContent('#am-settings .am-settings-title'), await page.textContent('#am-settings .am-settings-tab.am-selected')], ['Yenilikler', 'Yenilikler']);
    const news = await page.evaluate(() => [...document.querySelectorAll('#am-settings .am-news')].map(n => ({ v: n.querySelector('.am-news-version').textContent, on: !!n.querySelector('.am-news-current'), date: n.querySelector('.am-news-date').textContent, kinds: [...n.querySelectorAll('.am-news-kind')].map(k => k.textContent).join(), notes: [...n.querySelectorAll('li')].every(l => l.textContent.trim()) && n.querySelectorAll('li').length > 0 })));
    assert.deepEqual(news.map(n => n.v), ['2.12', '2.11', '2.10', '2.9', '2.8', '2.7', '2.6'].map(v => 'mcloud ' + v));
    assert.deepEqual([news[0].on, news.filter(n => n.on).length, news[0].date, news[0].kinds, news.every(n => n.notes)], [true, 1, 'Aralık 2026', 'Geliştirildi,Düzeltildi', true]);
    await shot('settings-news');
    await page.click('#am-settings .am-settings-tab:has-text("Genel")');
    // Search: options from every pane, case aside; nothing found says so; Escape empties the field, not the window.
    const field = '#am-settings .am-settings-search-field';
    await page.fill(field, 'KAPAK');
    assert.equal(await page.textContent('#am-settings .am-settings-title'), 'Arama sonuçları');
    const hits = await page.locator('#am-settings .am-settings-row').evaluateAll(rows => rows.map(r => r.dataset.key));
    assert.ok(['artwork', 'mixCovers', 'albumTint'].every(k => hits.includes(k)), 'search hits: ' + hits);
    assert.equal(await page.locator('#am-settings .am-settings-tab.am-selected').count(), 0);
    await page.fill(field, 'zzzz');
    assert.equal(await page.textContent('#am-settings .am-settings-empty'), 'Sonuç yok');
    await page.focus(field);
    await page.keyboard.press('Escape');
    assert.deepEqual([await page.inputValue(field), await page.textContent('#am-settings .am-settings-title'), await page.locator('#am-settings').count()], ['', 'Genel', 1]);
    // Arrow keys move between panes.
    await page.focus('#am-settings .am-settings-tab.am-selected');
    await page.keyboard.press('ArrowDown');
    assert.equal(await page.textContent('#am-settings .am-settings-title'), 'Kenar Çubuğu');
    // Not modal: no dimming, the page stays usable, and the top bar moves the window.
    assert.equal(await page.evaluate(() => getComputedStyle(document.getElementById('am-settings')).pointerEvents), 'none');
    await page.evaluate(() => document.querySelector('#am-settings .am-settings-box').getAnimations().forEach(a => a.finish()));
    const box = await page.locator('#am-settings .am-settings-box').boundingBox();
    await page.mouse.move(box.x + box.width / 2 + 60, box.y + 14);await page.mouse.down();await page.mouse.move(box.x + box.width / 2 + 160, box.y + 64);await page.mouse.up();
    const moved = await page.locator('#am-settings .am-settings-box').boundingBox();
    assert.deepEqual([Math.round(moved.x - box.x), Math.round(moved.y - box.y)], [100, 50]);
    // Dragged past an edge it stops 8px inside, whole; a smaller window brings it back in, a larger one returns it.
    const view = page.viewportSize(), gaps = () => page.evaluate(() => { const r = document.querySelector('#am-settings .am-settings-box').getBoundingClientRect(); return [r.left, r.top, innerWidth - r.right, innerHeight - r.bottom].map(Math.round); });
    const dragTo = async (x, y) => { const b = await page.locator('#am-settings .am-settings-box').boundingBox(); await page.mouse.move(b.x + b.width / 2 + 60, b.y + 14); await page.mouse.down(); await page.mouse.move(x, y, { steps: 4 }); await page.mouse.up(); };
    await dragTo(view.width - 2, view.height - 2);
    assert.deepEqual((await gaps()).slice(2), [8, 8]);
    await shot('settings-window-edge');
    await page.setViewportSize({ width: view.width - 120, height: view.height - 80 });
    await page.waitForFunction(() => Math.round(innerWidth - document.querySelector('#am-settings .am-settings-box').getBoundingClientRect().right) === 8);
    assert.deepEqual((await gaps()).slice(2), [8, 8]);
    await page.setViewportSize(view);
    await page.waitForFunction(() => Math.round(innerWidth - document.querySelector('#am-settings .am-settings-box').getBoundingClientRect().right) === 8);
    await dragTo(2, 2);
    assert.deepEqual((await gaps()).slice(0, 2), [8, 8]);
    // The close button closes; Escape closes; ⌘⌥, opens and closes it.
    await page.click('#am-settings .am-settings-close');
    assert.equal(await page.locator('#am-settings').count(), 0);
    await page.keyboard.press('Meta+Alt+Comma');
    assert.equal(await page.locator('#am-settings').count(), 1);
    await page.focus('#am-settings .am-settings-tab.am-selected');
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('#am-settings').count(), 0);
    await page.keyboard.press('Meta+Alt+Comma');
    await page.keyboard.press('Meta+Alt+Comma');
    assert.equal(await page.locator('#am-settings').count(), 0);
    const saved = JSON.parse(await page.evaluate(() => localStorage.getItem('mcloud:settings')));
    assert.deepEqual([saved.accent, saved.artwork, saved.sort], ['blue', false, 'name']);
  });

  await check('settings: Now Playing\'s rows wait dimmed while the pane is off; "?" opens a bubble (#179)', async () => {
    await page.keyboard.press('Meta+Alt+Comma');
    await page.click('#am-settings .am-settings-tab:has-text("Şimdi Çalan")');
    const rows = () => page.locator('#am-settings .am-settings-row[data-key]').evaluateAll(r => r.map(n => n.dataset.key + (n.classList.contains('am-settings-dim') && n.inert ? '~' : '')));
    assert.equal((await page.evaluate(() => JSON.parse(localStorage.getItem('mcloud:settings')))).nowPlaying ?? 'off', 'off');
    assert.deepEqual(await rows(), ['nowPlaying', 'npLayout~', 'npWidth~', 'npBg~', 'npArtSize~', 'npArt~', 'npLyricsPlace~', 'npQueue~']);
    assert.deepEqual(await page.locator('#am-settings .am-settings-section').allTextContents(), ['Görünüm', 'Sözler ve sıra']);
    // On, the same rows wake up; the background's "?" opens over the rows below and closes on Escape, the window stays.
    await page.click('#am-settings [data-key="nowPlaying"] .am-settings-option:has-text("Oynatıcıyla")');
    await page.waitForFunction(() => !document.querySelector('#am-settings [data-key="npBg"]').inert);
    const help = '#am-settings [data-key="npBg"] .am-settings-help';
    assert.equal(await page.isVisible(help), false);
    await page.evaluate(() => document.querySelector('#am-settings .am-settings-box').getAnimations().forEach(a => a.finish()));
    const below = await page.locator('#am-settings [data-key="npArtSize"]').boundingBox();
    await page.click('#am-settings [data-key="npBg"] .am-settings-help-button');
    await page.waitForFunction(h => getComputedStyle(document.querySelector(h)).opacity === '1', help);
    assert.deepEqual([await page.isVisible(help), await page.getAttribute('#am-settings [data-key="npBg"] .am-settings-help-button', 'aria-expanded')], [true, 'true']);
    assert.ok(Math.abs((await page.locator('#am-settings [data-key="npArtSize"]').boundingBox()).y - below.y) < 1);
    await page.keyboard.press('Escape');
    await page.waitForFunction(h => getComputedStyle(document.querySelector(h)).visibility === 'hidden', help);
    assert.equal(await page.locator('#am-settings').count(), 1);
    await page.click('#am-settings [data-key="nowPlaying"] .am-settings-option:has-text("Kapalı")');
    await page.click('#am-settings .am-settings-close');
  });

  await check('settings tiles: every picture choice is a drawing of what it changes; Full follows the fill (#179)', async () => {
    await page.keyboard.press('Meta+Alt+Comma');
    const missing = await page.evaluate(() => {
      const out = [];
      for (const t of document.querySelectorAll('#am-settings .am-settings-tab')) { t.click(); for (const o of document.querySelectorAll('#am-settings .am-settings-tiles .am-settings-option')) if (!o.querySelector('.am-settings-tile > svg.am-mini rect')) out.push(o.closest('[data-key]').dataset.key + ':' + o.dataset.value); }
      return out;
    });
    assert.deepEqual(missing, []);
    await page.click('#am-settings .am-settings-close');
    const full = () => page.evaluate(() => document.querySelector('#am-settings [data-key="albumTint"] [data-value="full"] svg').innerHTML.includes('#1c4a50'));
    const { albumTint: tint, albumTintFill: fill } = await page.evaluate(() => JSON.parse(localStorage.getItem('mcloud:settings')));
    await settingsWindow.pick('albumTint', 'Tam', true);
    await settingsWindow.pick('albumTintFill', 'Apple Music', true);
    assert.equal(await full(), true);
    await settingsWindow.pick('albumTintFill', { gradient: 'Geçişli', solid: 'Tek renk', apple: 'Apple Music' }[fill || 'gradient'], true);
    assert.equal(await full(), (fill || 'gradient') === 'apple');
    await settingsWindow.pick('albumTint', { off: 'Kapalı', subtle: 'Hafif', full: 'Tam' }[tint || 'off']);
  });

  await check('in-place settings: the player, Now Playing, the Playlists heading, column headings and ⌘J View Options (#179)', async () => {
    const items = sel => page.evaluate(sel => { const p = document.querySelector(sel); return p.hidden ? null : [...p.querySelectorAll('.am-popover-item')].map(i => i.textContent); }, sel || '#am-popover');
    const rightClick = sel => page.evaluate(sel => { const n = document.querySelector(sel), r = n.getBoundingClientRect(); n.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2, clientX: r.left + 4, clientY: r.top + 4 })); }, sel);
    // The player, away from the song: its own options, then the window.
    await rightClick('#am-player .am-transport');
    assert.deepEqual(await items(), ['Albüm kapağı', 'Liquid Glass', 'Düğmeler', 'Şimdi Çalan paneli', 'Tüm Ayarlar…']);
    await page.click('#am-popover .am-popover-item:has-text("Liquid Glass")');
    assert.equal((await page.evaluate(() => JSON.parse(localStorage.getItem('mcloud:settings')))).liquid, false);
    await rightClick('#am-player .am-transport');
    assert.equal(await page.getAttribute('#am-popover .am-popover-item:has-text("Liquid Glass")', 'aria-checked'), 'false');
    await page.click('#am-popover .am-popover-item:has-text("Liquid Glass")');
    await rightClick('#am-player .am-transport');
    await page.click('#am-popover .am-popover-item:has-text("Düğmeler")');
    assert.ok((await items('#am-popover-sub')).includes('Karıştır'));
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await rightClick('#am-player .am-transport');
    await page.click('#am-popover .am-popover-item:has-text("Tüm Ayarlar")');
    assert.equal(await page.textContent('#am-settings .am-settings-title'), 'Oynatıcı');
    await page.click('#am-settings .am-settings-close');
    // Now Playing's options button: the pane's settings (only its switch while it is off), each choice a submenu.
    await page.evaluate(() => document.querySelector('#am-nowplaying .am-np-options').click());
    assert.deepEqual(await items(), ['Şimdi Çalan paneli', 'Tüm Ayarlar…']);
    await page.click('#am-popover .am-popover-item:has-text("Şimdi Çalan paneli")');
    assert.deepEqual(await items('#am-popover-sub'), ['Kapalı', 'Oynatıcıyla', 'Oynatıcı yerine']);
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    // The Playlists heading's menu has Recent Playlists.
    await page.click('#am-sidebar .am-nav-heading:has(.am-nav-add)', { button: 'right', position: { x: 10, y: 5 } });
    assert.equal((await items()).at(-1), 'Son listeler');
    await page.keyboard.press('Escape');
    // Column headings: the list's options (an album's here).
    await page.evaluate(() => Spicetify.Platform.History.push('/album/0'));
    await page.evaluate(() => { const h = document.createElement('div'); h.className = 'main-trackList-trackListHeaderRow mock-header-row'; h.textContent = '# Başlık'; document.querySelector('.am-native-main').append(h); });
    await rightClick('.mock-header-row');
    assert.deepEqual(await items(), ['Sütun başlıkları', 'Albümlerde numaralar', 'Sanatçıyı yalnız konuklarda göster', 'Konuk sanatçılar', 'Tüm Ayarlar…']);
    await page.keyboard.press('Escape');
    await page.evaluate(() => document.querySelector('.mock-header-row').remove());
    // ⌘J: View Options for the page; again closes it. Home has its own.
    await page.keyboard.press('Meta+J');
    assert.deepEqual(await items(), ['Sütun başlıkları', 'Albümlerde numaralar', 'Sanatçıyı yalnız konuklarda göster', 'Konuk sanatçılar', 'Sayfa rengi', 'Tüm Ayarlar…']);
    await page.keyboard.press('Meta+J');
    assert.equal(await items(), null);
    await page.evaluate(() => Spicetify.Platform.History.push('/'));
    await page.keyboard.press('Meta+J');
    assert.deepEqual(await items(), ['Kartlar', 'Üstteki kısayollar', 'Mix kapakları', 'Tüm Ayarlar…']);
    await page.keyboard.press('Escape');
  });

  await check('settings pop-up buttons: the theme\'s menu, the chosen row over the button, keys as macOS (#102)', async () => {
    await page.evaluate(() => window.__menuItems.find(i => i.name === 'mcloud Ayarları').onClick());
    await page.click('#am-settings .am-settings-tab:has-text("Kenar Çubuğu")');
    const button = '#am-settings [data-key="sideLists"] .am-settings-control';
    assert.deepEqual(await page.evaluate(b => { const c = document.querySelector(b); return [c.tagName, c.getAttribute('aria-haspopup'), c.textContent]; }, button), ['BUTTON', 'menu', 'Tümü']);
    const menu = () => page.evaluate(b => {
      const pop = document.getElementById('am-popover'), c = document.querySelector(b), on = pop.querySelector('[aria-checked="true"]');
      if (pop.hidden) return null;
      const r = c.getBoundingClientRect(), o = on.getBoundingClientRect();
      return { items: [...pop.querySelectorAll('[role="menuitemradio"]')].map(i => i.textContent), checked: on.textContent, focused: document.activeElement === on, above: +getComputedStyle(pop).zIndex > +getComputedStyle(document.getElementById('am-settings')).zIndex, centred: Math.abs((o.top + o.bottom) / 2 - (r.top + r.bottom) / 2) <= 1, expanded: c.getAttribute('aria-expanded') };
    }, button);
    await page.click(button);
    assert.deepEqual(await menu(), { items: ['Tümü', 'Senin Listelerin', 'Spotify’ın Listeleri'], checked: 'Tümü', focused: true, above: true, centred: true, expanded: 'true' });
    // Arrow keys move and Enter picks: the menu closes, focus returns to the button, which shows the choice.
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    assert.equal(await menu(), null);
    assert.deepEqual(await page.evaluate(b => [document.activeElement === document.querySelector(b), document.querySelector(b).textContent, JSON.parse(localStorage.getItem('mcloud:settings')).sideLists], button), [true, 'Senin Listelerin', 'own']);
    // ArrowDown opens it from the keyboard; Escape closes it back to the button.
    await page.keyboard.press('ArrowDown');
    assert.equal((await menu())?.checked, 'Senin Listelerin');
    await page.keyboard.press('Escape');
    assert.equal(await menu(), null);
    assert.equal(await page.evaluate(b => document.activeElement === document.querySelector(b), button), true);
    await settingsWindow.pick('sideLists', 'Tümü');
  });

  await check('player transport: laid out as Music\'s mini player (centres 23, 51, 83, 115, 143pt; play 36pt)', async () => {
    const boxes = await page.evaluate(() => { const p = document.querySelector('#am-player').getBoundingClientRect();
      return [...document.querySelectorAll('#am-player .am-transport button')].filter(b => b.checkVisibility()).map(b => { const r = b.getBoundingClientRect(); return [r.x - p.x + r.width / 2, r.width]; }); });
    assert.deepEqual(boxes, [[23, 28], [51, 28], [83, 36], [115, 28], [143, 28]]);
  });
  await check('appearance: light swaps the colour tokens, the accent and the glass tone; no system choice (#74, #179)', async () => {
    // In the settings window (#76): Appearance tab, a segmented control.
    const pick = async name => {
      if (!await page.locator('#am-settings').count()) await page.evaluate(() => window.__menuItems.find(i => i.name === 'mcloud Ayarları').onClick());
      await page.click('#am-settings .am-settings-tab:has-text("Genel")');
      await page.click(`#am-settings [data-key="appearance"] .am-settings-option:has-text("${name.replace('Görünüm: ', '')}")`);
    };
    const state = () => page.evaluate(() => ({
      light: document.body.classList.contains('am-light') && document.documentElement.classList.contains('am-light'),
      bg: getComputedStyle(document.body).backgroundColor, row: getComputedStyle(document.querySelector('#am-sidebar .am-nav-row')).color,
      ink: getComputedStyle(document.querySelector('.am-nav-heading')).color, accent: document.documentElement.style.getPropertyValue('--am-accent'),
      steps: document.querySelectorAll('filter [data-am-scheme]').length, scheme: getComputedStyle(document.documentElement).colorScheme,
      spice: getComputedStyle(document.body).getPropertyValue('--spice-main').trim(),
    }));
    const dark = await state();
    assert.deepEqual([dark.light, dark.bg, dark.row, dark.ink, dark.accent, dark.steps, dark.scheme], [false, 'rgb(31, 31, 31)', 'rgba(255, 255, 255, 0.847)', 'rgba(255, 255, 255, 0.36)', '#0a84ff', 0, 'dark']);
    await pick('Görünüm: Açık');
    const light = await state();
    assert.deepEqual([light.light, light.bg, light.row, light.ink, light.accent, light.scheme, light.spice], [true, 'rgb(255, 255, 255)', 'rgb(29, 29, 31)', 'rgba(0, 0, 0, 0.36)', '#0088ff', 'light', '#fff']);
    // Every glass filter (toast, menus, player and toolbar tone layers) carries the light tone step.
    assert.ok(light.steps >= 9, 'glass filters take the light tone: ' + light.steps);
    // Menus take their own light tone (their filter's tone primitives are swapped, not mapped).
    assert.equal(await page.evaluate(() => document.querySelectorAll('filter[id^="am-menu-glass-"]:not([data-am-tone="light"])').length), 0);
    assert.notEqual(await page.$eval('#am-search-glass feColorMatrix', e => e.getAttribute('values')), await page.$eval('#am-search-glass feColorMatrix', e => e.dataset.amDark));
    // The glass hairlines take Music's light line (b8): their own table, and a line along the top and bottom too.
    const rims = () => page.evaluate(() => [...document.querySelectorAll('[data-am-rim] > *')].map(f => f.getAttribute('tableValues') === f.dataset.amDark));
    const lightRims = await rims();
    assert.ok(lightRims.length >= 3 && lightRims.every(dark => !dark), 'hairlines take the light table: ' + lightRims);
    // The search field's magnifier and placeholder: Music's light grey, half black.
    assert.deepEqual(await page.evaluate(() => [getComputedStyle(document.querySelector('#global-nav-bar form[role="search"] > :first-child svg')).fill, getComputedStyle(document.querySelector('#global-nav-bar input'), '::placeholder').color]), ['rgba(0, 0, 0, 0.5)', 'rgba(0, 0, 0, 0.5)']);
    shots && await page.screenshot({ path: path.join(shots, 'light-home.png') });
    // The artist page keeps its dark artist colours in light mode, as Music does; the submenu holds only the appearance.
    assert.ok(await page.evaluate(() => document.body.classList.contains('am-artist-stays-dark')));
    // No "follow the system" choice (#179); the OS turning light leaves dark alone.
    assert.deepEqual(await page.locator('#am-settings [data-key="appearance"] .am-settings-option').allTextContents(), ['Koyu', 'Açık']);
    await pick('Görünüm: Koyu');
    await page.emulateMedia({ colorScheme: 'light' });
    assert.equal((await state()).light, false);
    await page.emulateMedia({ colorScheme: null });
    await pick('Görünüm: Koyu');
    const back = await state();
    assert.deepEqual([back.light, back.bg, back.accent, back.steps], [false, 'rgb(31, 31, 31)', '#0a84ff', 0]);
    assert.ok((await rims()).every(dark => dark), 'hairlines back on the dark table');
    assert.equal(JSON.parse(await page.evaluate(() => localStorage.getItem('mcloud:settings'))).appearance, 'dark');
    await page.click('#am-settings .am-settings-close');
  });

  await check('Windows light mode: dark capsules under the native caption buttons and the "…"; none on macOS or in dark (#150)', async () => {
    const caps = (classes) => page.evaluate(classes => {
      const b = document.body, root = document.documentElement, was = ['am-windows', 'am-light', 'am-solid'].filter(c => b.classList.contains(c)), rootLight = root.classList.contains('am-light');
      for (const c of ['am-windows', 'am-light', 'am-solid']) b.classList.toggle(c, classes.includes(c));
      root.classList.toggle('am-light', classes.includes('am-light'));
      const out = ['::before', '::after'].map(p => { const cs = getComputedStyle(b, p); return cs.content === 'none' ? null : { bg: cs.backgroundColor, pos: cs.position, top: cs.top, h: cs.height, w: cs.width, events: cs.pointerEvents, blur: cs.backdropFilter !== 'none', side: p === '::before' ? cs.left : cs.right }; });
      for (const c of ['am-windows', 'am-light', 'am-solid']) b.classList.toggle(c, was.includes(c));
      root.classList.toggle('am-light', rootLight);
      return out;
    }, classes);
    const [menu, buttons] = await caps(['am-windows', 'am-light']);
    for (const c of [menu, buttons]) {
      assert.ok(c, 'capsule drawn');
      assert.deepEqual([c.pos, c.top, c.h, c.events, c.blur], ['fixed', '16px', '32px', 'none', true]);
      // Dark enough for white glyphs over the white page: alpha-composite over #fff stays at or below #808080.
      const [r, , , a = 1] = c.bg.match(/[\d.]+/g).map(Number), over = r * a + 255 * (1 - a);
      assert.ok(over <= 128, 'capsule darkens white to ' + over);
    }
    assert.deepEqual([menu.side, menu.w, buttons.side, buttons.w], ['12px', '46px', '2px', '134px']);
    const solid = await caps(['am-windows', 'am-light', 'am-solid']);
    assert.deepEqual(solid.map(c => [c.bg, c.blur]), [['rgb(110, 110, 110)', false], ['rgb(110, 110, 110)', false]]);
    for (const classes of [['am-light'], ['am-windows'], []]) assert.deepEqual(await caps(classes), [null, null], 'no capsules with ' + classes);
  });

  await check('player buttons: the Player tab picks which show, on a small bar that follows; play, title and scrubber stay', async () => {
    await page.evaluate(() => window.__menuItems.find(i => i.name === 'mcloud Ayarları').onClick());
    await page.click('#am-settings .am-settings-tab:has-text("Oynatıcı")');
    const chips = () => page.locator('#am-settings .am-pb-chip').allTextContents();
    // Every tagged button, in the player's order, by its short name; locked ones (play, the LCD) have no chip.
    assert.deepEqual(await chips(), ['Karıştır', 'Önceki', 'Sonraki', 'Yinele', 'Beğen', 'Diğer', 'Sözler', 'Şimdi Çalan', 'Cihazlar', 'Çalma sırası', 'Ses']);
    const preview = () => page.evaluate(() => [...document.querySelectorAll('#am-settings .am-pb-icon')].map(i => i.classList.contains('am-pb-off') ? 0 : 1).join(''));
    assert.equal(await preview(), '111111111111');
    const shown = sel => page.evaluate(s => getComputedStyle(document.querySelector(s)).display !== 'none', sel);
    await page.click('#am-settings .am-pb-chip:has-text("Karıştır")');
    await page.click('#am-settings .am-pb-chip:has-text("Cihazlar")');
    assert.equal(await preview(), '011111111011');
    assert.deepEqual([await shown('#am-player [data-am-button="shuffle"]'), await shown('#am-player [data-am-button="connect"]'), await shown('#am-player .am-play')], [false, false, true]);
    assert.equal(await page.getAttribute('#am-settings .am-pb-chip[data-id="shuffle"]', 'aria-checked'), 'false');
    // The rule is on the node, not the player: a button moved elsewhere (Now Playing's pane) stays hidden there.
    assert.equal(await page.evaluate(() => { const b = document.querySelector('#am-player [data-am-button="shuffle"]').cloneNode(true); document.body.append(b); const d = getComputedStyle(b).display; b.remove(); return d; }), 'none');
    assert.deepEqual(JSON.parse(await page.evaluate(() => localStorage.getItem('mcloud:settings'))).playerHidden, ['shuffle', 'connect']);
    await shot('settings-player-buttons');
    // A button its feature hides (say, the lyrics button until Spicy Lyrics loads) leaves the list when any setting changes, and comes back.
    await page.evaluate(() => { document.querySelector('#am-player [data-am-button="lyrics"]').hidden = true; });
    await page.click('#am-settings .am-pb-chip:has-text("Karıştır")');
    assert.ok(!(await chips()).includes('Sözler'));
    await page.evaluate(() => { document.querySelector('#am-player [data-am-button="lyrics"]').hidden = false; });
    await page.click('#am-settings .am-pb-chip:has-text("Karıştır")');
    assert.ok((await chips()).includes('Sözler'));
    await page.click('#am-settings .am-pb-chip:has-text("Karıştır")');
    await page.click('#am-settings .am-pb-chip:has-text("Cihazlar")');
    assert.equal(await preview(), '111111111111');
    assert.ok(await shown('#am-player [data-am-button="shuffle"]'));
    await page.click('#am-settings .am-settings-close');
  });

  await check('glass modes: balanced runs the lite glass on the Spicy page only, full keeps the layers, eco is solid', async () => {
    // player/toolbar: the glass layers that run (null when the glass is not built); rims: hairline filters that run.
    const state = () => page.evaluate(() => {
      const shown = e => !!e && e.getClientRects().length > 0 && getComputedStyle(e).display !== 'none';
      const layers = sel => { const host = document.querySelector(sel); return host ? [...host.querySelectorAll('.am-tglass-layer')].filter(shown).map(l => l.classList[1].slice(10)).join() : null; };
      return { mode: ['am-balanced', 'am-glass-lite', 'am-solid'].filter(c => document.body.classList.contains(c)).join() || 'full', player: layers('#am-player .am-player-face'), toolbar: layers('#am-toolbar-glass > .am-tglass-pane'),
        rims: [...document.querySelectorAll('#am-player > .am-tglass-rim, #am-toolbar-glass > .am-tglass-pane-rim')].filter(e => shown(e) && getComputedStyle(e).backdropFilter !== 'none').length,
        sidebar: /blur/.test(getComputedStyle(document.getElementById('am-sidebar')).backdropFilter), glow: shown(document.getElementById('am-sidebar-glow')) };
    });
    const pick = (key, option) => settingsWindow.pick(key, option);
    const glass = { player: 'soft,bend,thin,mid,tone', toolbar: 'soft,bend,thin,mid,tone', rims: 2, sidebar: true, glow: true };
    assert.deepEqual(await state(), { mode: 'am-balanced', ...glass });
    await page.evaluate(() => Spicetify.Platform.History.push('/SpicyLyrics'));
    await page.waitForFunction(() => document.body.classList.contains('am-spicy-route'));
    assert.deepEqual(await state(), { mode: 'am-balanced', player: 'lite', toolbar: 'lite', rims: 0, sidebar: false, glow: false });
    // The lite filter: one displacement, read from the same maps as the bend.
    assert.deepEqual(await page.evaluate(() => { const id = getComputedStyle(document.querySelector('#am-player .am-tglass-lite')).backdropFilter.match(/#([\w-]+)/)[1], f = document.getElementById(id);
      return [f.querySelectorAll('feDisplacementMap').length, f.querySelectorAll('feGaussianBlur').length, !!f.querySelector('feImage[data-map="map"]').getAttribute('href')]; }), [1, 0, true]);
    // The Liquid Glass setting is the player's (#137): off, the player loses its glass and the toolbar keeps its own.
    await pick('liquid');
    await page.waitForFunction(() => !document.getElementById('am-player').classList.contains('am-player-glass'));
    assert.deepEqual((s => [s.player, s.toolbar])(await state()), [null, 'lite']);
    assert.ok(await page.evaluate(() => document.body.classList.contains('am-tglass-on') && document.body.classList.contains('am-liquid') && !document.body.classList.contains('am-liquid-player')));
    await pick('liquid');
    await page.waitForFunction(() => document.getElementById('am-player').classList.contains('am-player-glass'));
    await pick('glass', 'Tam');
    assert.deepEqual(await state(), { mode: 'full', ...glass });
    await pick('glass', 'Eko');
    // Eco keeps the toolbar's circles and capsules, as solid faces: no lens, no filter anywhere in them.
    await page.waitForFunction(() => document.querySelectorAll('#am-toolbar-glass > .am-tglass-solid').length >= 2);
    assert.deepEqual(await state(), { mode: 'am-solid', player: null, toolbar: null, rims: 0, sidebar: false, glow: false });
    assert.deepEqual(await page.evaluate(() => [document.body.classList.contains('am-tglass-on'), [...document.querySelectorAll('#am-toolbar-glass *')].filter(e => getComputedStyle(e).backdropFilter !== 'none' || getComputedStyle(e).filter !== 'none').length,
      getComputedStyle(document.querySelector('#global-nav-bar .am-toolbar-leading button')).width]), [true, 0, '36px']);
    assert.equal(JSON.parse(await page.evaluate(() => localStorage.getItem('mcloud:settings'))).glass, 'eco');
    await pick('glass', 'Dengeli');
    await page.evaluate(() => Spicetify.Platform.History.push('/'));
    await page.waitForSelector('#am-toolbar-glass > .am-tglass-pane');
    assert.deepEqual(await state(), { mode: 'am-balanced', ...glass });
    // Light (#217): the lite lens on every page (here Home), the sidebar's blur and glow kept.
    await pick('glass', 'Hafif');
    assert.deepEqual(await state(), { mode: 'am-balanced,am-glass-lite', player: 'lite', toolbar: 'lite', rims: 0, sidebar: true, glow: true });
    await pick('glass', 'Dengeli');
    // Reduced transparency in the OS keeps Eco: the window shows Eco and says why another pick changes nothing.
    const checks = async () => { const v = await settingsWindow.state('glass'); await settingsWindow.close(); return v; };
    assert.equal(await checks(), 'Dengeli');
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-transparency', value: 'reduce' }] });
    await page.waitForFunction(() => document.body.classList.contains('am-solid'));
    assert.equal(await checks(), 'Eko');
    await pick('glass', 'Tam');
    assert.match(await page.textContent('.am-toasts > :last-child'), /saydamlık/);
    assert.equal(await checks(), 'Eko');
    await pick('glass', 'Dengeli');
    await cdp.send('Emulation.setEmulatedMedia', { features: [] });
    await page.waitForFunction(() => !document.body.classList.contains('am-solid'));
    assert.equal(await checks(), 'Dengeli');
    await cdp.detach();
  });

  // Compact album rows (#175): Spotify 1.3.10's list, which sets --row-height and places everything by index × 56 in
  // inline styles. An album of up to 50 rows gets Music's 48px with each of those mirrored; a longer one, and Spotify's
  // own Compact view, keep theirs, as does a list whose rows aren't placed by translateY, and the rows are Spotify's
  // again with "Artist only on guest tracks" off.
  await check('compact album rows (#175): 48px on albums of up to 50 rows, Spotify\'s own arithmetic mirrored', async () => {
    assert.deepEqual(await page.evaluate(async () => {
      const frame = () => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
      const album = (id, n, height = 56, shift = 'transform: translateY(0px);') => {
        const s = document.createElement('section'); s.dataset.testid = 'album-page'; s.id = id;
        const rows = Array.from({ length: Math.min(n, 13) }, (_, i) => `<div role="presentation"><div role="row" aria-rowindex="${i + 2}" style="height:var(--row-height)">Song ${i + 1}</div></div>`).join('');
        s.innerHTML = `<div role="grid" aria-rowcount="${n + 1}" style="--row-height: ${height}px"><div><div role="row" aria-rowindex="1"><div role="columnheader">Title</div></div></div><div style="height: ${n * height}px"><div style="height: 1008px"></div><div style="${shift}">${rows}</div><div style="height: calc(100% - 728px);"></div></div></div>`;
        document.querySelector('.am-native-main main').append(s); return s;
      };
      const short = album('mock-rows13', 13), long = album('mock-rows102', 102), compact = album('mock-rows32', 13, 32), moved = album('mock-rowsTop', 13, 56, 'position: relative; top: 0px;');
      await frame();
      const grid = short.querySelector('[role="grid"]'), box = grid.children[1], [top, shift, rest] = box.children, row = () => getComputedStyle(short.querySelector('[aria-rowindex="2"]')).height;
      const out = [grid.classList.contains('am-rows-compact'), row(), getComputedStyle(box).height, getComputedStyle(top).height];
      shift.style.transform = 'translateY(560px)'; rest.style.height = 'calc(100% - 1288px)'; await frame();
      out.push(new DOMMatrix(getComputedStyle(shift).transform).m42, rest.style.getPropertyValue('--am-rows-h'));
      out.push(long.querySelector('[role="grid"]').classList.contains('am-rows-compact'), getComputedStyle(long.querySelector('[aria-rowindex="2"]')).height);
      out.push(compact.querySelector('[role="grid"]').classList.contains('am-rows-compact'));
      // Rows placed another way (no translateY offset to mirror): the list keeps Spotify's own height.
      out.push(moved.querySelector('[role="grid"]').classList.contains('am-rows-compact'), getComputedStyle(moved.querySelector('[aria-rowindex="2"]')).height);
      document.body.classList.remove('am-album-clean'); out.push(row(), getComputedStyle(box).height); document.body.classList.add('am-album-clean');
      short.remove(); long.remove(); compact.remove(); moved.remove(); return out;
    }), [true, '48px', '624px', '864px', 480, 'calc(100% - 1104px)', false, '56px', false, false, '56px', '56px', '728px']);
  });

  // Local Files (#239): Spotify's list of the computer's files (spotify:local-files, its page at /collection/local-files),
  // pinned here, is a sidebar row and an All Playlists card, and a local track's title, whose album is a spotify:local:
  // URI without a page (the client gives "spotify:local::" for an untagged file), leads to it.
  await check('Local Files is listed with the playlists, and a local track\'s links lead to it (#239)', async () => {
    await page.evaluate(() => { window.__mockLibrary.unshift({ uri: 'spotify:local-files', type: 'local-files', name: 'Yerel Dosyalar', pinned: true, images: [] }); window.__libraryUpdate(); });
    await page.waitForSelector('#am-sidebar .am-list-row[data-uri="spotify:local-files"]');
    assert.ok(await page.evaluate(() => !!document.querySelector('#am-sidebar .am-list-row[data-uri="spotify:local-files"] .am-list-art svg')), 'the row draws an icon');
    // "By you" (Spotify's filter 102) leaves it out; the files are the user's own, so it is still listed.
    await settingsWindow.pick('sideLists', 'Senin Listelerin');
    await page.waitForFunction(() => document.querySelector('#am-sidebar .am-list-row[data-uri="spotify:local-files"]') && window.__libraryFilters.at(-1) === '2');
    await settingsWindow.pick('sideLists', 'Tümü');
    await page.waitForSelector('#am-sidebar .am-list-row[data-uri="spotify:local-files"]');
    await page.evaluate(() => document.querySelector('#am-sidebar .am-list-row[data-uri="spotify:local-files"]').click());
    assert.equal(await page.evaluate(() => Spicetify.Platform.History.location.pathname), '/collection/local-files');
    await page.evaluate(() => Spicetify.Platform.History.push({ pathname: '/', search: '?am-library=playlists' }));
    await page.waitForSelector('#am-library .am-library-card[data-uri="spotify:local-files"]');
    assert.equal(await page.evaluate(() => document.querySelector('#am-library .am-library-card[data-uri="spotify:local-files"] .am-library-sub')?.textContent), 'Bilgisayarındaki dosyalar');
    assert.equal(await page.evaluate(() => {
      const data = Spicetify.Player.data, item = data.item;
      data.item = { uri: 'spotify:local:::Test+Song:3', name: 'Test Song', artists: [{ name: '', uri: 'spotify:local:' }], album: { uri: 'spotify:local::', name: '' }, metadata: {} };
      document.querySelector('.am-np-title').click(); data.item = item; return Spicetify.Platform.History.location.pathname;
    }), '/collection/local-files');
    await page.evaluate(() => { window.__mockLibrary.splice(window.__mockLibrary.findIndex(i => i.type === 'local-files'), 1); window.__libraryUpdate(); Spicetify.Platform.History.push('/'); });
    await page.waitForFunction(() => !document.querySelector('#am-sidebar .am-list-row[data-uri="spotify:local-files"]'));
  });

  // An artist's discography in list view (#230, Spotify 1.3.10's markup): each release, a header over its track list,
  // is marked and takes the album page's look: the cover at 152px, the title over the year alone, the play pill and the
  // star, and "Artist only on guest tracks" with the page's artist as the album's.
  await check('a discography release takes the album page\'s header and track list (#230)', async () => {
    const release = (n, guest) => `<div role="presentation"><div><div><div><img alt="" src="${'data:image/svg+xml,' + encodeURIComponent('<svg xmlns=\'http://www.w3.org/2000/svg\' width=\'64\' height=\'64\'/>')}"></div><div><span data-encore-id="text"><a href="/album/r${n}">Release ${n}</a></span><div></div><div><span data-encore-id="text">Album</span><span data-encore-id="text">•</span><span data-encore-id="text" data-testid="release-date">2024</span><span data-encore-id="text">•</span><span data-encore-id="text">1 song</span></div><div><div role="div"><button aria-label="Play" data-encore-id="buttonPrimary"><span><span aria-hidden="true"><svg viewBox="0 0 16 16"></svg></span></span></button></div><button aria-checked="false" aria-label="Save to Your Library" data-encore-id="buttonTertiary"><span><svg viewBox="0 0 24 24"></svg></span></button><div><div><button aria-checked="false" aria-label="Download" data-encore-id="buttonTertiary"><span><svg viewBox="0 0 24 24"></svg></span></button></div></div><button aria-haspopup="menu" aria-label="More options for Release ${n}" data-encore-id="buttonTertiary"><span><svg viewBox="0 0 24 24"></svg></span></button></div></div></div>`
      + `<div><div><div role="grid" aria-rowcount="2" style="--row-height: 56px"><div><div role="row" aria-rowindex="1"><div role="columnheader">Title</div></div></div><div><div role="presentation"><div role="row" aria-rowindex="2"><div role="gridcell" aria-colindex="1">1</div><div role="gridcell" aria-colindex="2"><div><div>Song ${n}</div><span><a href="/artist/disco">Sena</a>${guest ? ', <a href="/artist/guest">Konuk</a>' : ''}</span></div></div></div></div></div></div></div></div></div></div>`;
    await page.evaluate(html => {
      Spicetify.Platform.History.push('/artist/disco/discography/all');
      const s = document.createElement('section'); s.dataset.testid = 'artist-page'; s.id = 'mock-discography';
      s.innerHTML = '<div style="position:sticky;top:64px;background:#1f1f1f"><div>Sena</div><button>All</button><button>Release date</button></div><div role="presentation">' + html + '</div>'; document.querySelector('.am-native-main main').append(s);
    }, release(1, false) + release(2, true));
    await page.waitForFunction(() => document.querySelectorAll('#mock-discography [data-am-release]').length === 2);
    assert.deepEqual(await page.evaluate(() => {
      const [one, two] = document.querySelectorAll('#mock-discography [data-am-release]'), head = one.querySelector('[data-am-release-head]'), line = r => getComputedStyle(r.querySelector('[aria-rowindex="2"] span')).display;
      const shown = [...head.querySelectorAll('div:has(> [data-testid="release-date"]) > span')].filter(e => getComputedStyle(e).display !== 'none').map(e => e.textContent);
      return [Math.round(head.querySelector('img').getBoundingClientRect().width), shown.join(), getComputedStyle(head.querySelector('button[data-encore-id="buttonPrimary"] > span'), '::after').content, getComputedStyle(head.querySelector('button[aria-checked]')).borderRadius, line(one), line(two) !== 'none'];
    }), [152, '2024', '"Çal"', '50%', 'none', true]);
    // Its own sticky header is its one bar, the theme's glass, at the top; each release's column headings scroll with it.
    assert.deepEqual(await page.evaluate(() => { const bar = document.querySelector('#mock-discography > div:first-child'), s = getComputedStyle(bar), glass = getComputedStyle(bar, '::before');
      return [document.body.classList.contains('am-discography'), s.top, s.backgroundColor, /blur\(30px\)/.test(glass.backdropFilter), getComputedStyle(document.querySelector('#mock-discography [data-am-release] .main-trackList-trackListHeader') || bar).position]; }),
      [true, '0px', 'rgba(0, 0, 0, 0)', true, 'static']);
    await page.evaluate(() => { document.getElementById('mock-discography').remove(); Spicetify.Platform.History.push('/'); });
  });

  await check('album page: artwork, title column and play controls laid out like Apple Music', async () => {
    await page.evaluate(() => Spicetify.Platform.History.push('/album/0'));
    // The shape of Spotify's album page: header, then the action bar inside an OverlayScrollbars host. Spotify's
    // .contentSpacing padding and button resets are inlined.
    await page.evaluate(() => {
      document.querySelector('.mock-page').hidden = true;
      document.querySelector('main').insertAdjacentHTML('beforeend', `<header class="main-topBar-container" style="position:sticky;top:0;height:64px;z-index:2"><div class="main-topBar-topbarContentWrapper"><div class="main-topBar-topbarContent">Blonde</div></div></header>
        <section data-testid="album-page" id="mock-album"><div data-testid="entity-header" style="height:340px"><div style="--background-base:#335"></div>
          <div class="main-entityHeader-contentWrapper contentSpacing" style="display:flex;height:300px;padding-inline:var(--content-spacing)"><div></div>
            <button class="main-entityHeader-imageContainer" style="width:232px;height:232px;position:relative"><img src="${Spicetify.Player.data.item.images[0].url}"><img src="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='502' height='192'/%3E#lens-flare" alt="" style="position:absolute;top:0;left:50%;width:80%"></button>
            <div class="main-entityHeader-headerText" style="display:flex;flex-direction:column"><span class="encore-text-body-small">Album</span><span><span class="main-entityHeader-title"><h1 style="font-size:6rem;white-space:nowrap">Blonde</h1></span></span>
              <div><div class="main-entityHeader-creatorWrapper"><figure></figure><span><a data-testid="creator-link">Frank Ocean</a></span></div><span>•</span><span>2016</span></div></div></div></div>
          <div style="--background-base:#335"></div>
          <div><div style="overflow:hidden"><style>#mock-album button{padding:0;border:0;background:none;color:inherit}</style><div class="main-actionBar-ActionBar contentSpacing" data-testid="action-bar" style="padding:32px"><div data-testid="action-bar-row" style="display:flex;gap:32px">
            <div role="div"><button data-encore-id="buttonPrimary" aria-label="Play"><span style="width:56px;height:56px;display:flex"><svg viewBox="0 0 16 16"><path d="M3 2l11 6-11 6z"/></svg></span></button></div>
            <div data-testid="action-bar-row-actions"><button data-encore-id="buttonTertiary" class="e-1-button-tertiary--condensed-all" aria-label="Shuffle"><svg viewBox="0 0 16 16"></svg></button><button data-encore-id="buttonTertiary" aria-label="Download"><svg viewBox="0 0 16 16"></svg></button></div>
            <button data-encore-id="buttonTertiary" aria-label="More"><svg viewBox="0 0 16 16"></svg></button><div data-testid="action-bar-row-trailing"></div></div></div></div></div>
          <div class="contentSpacing" data-testid="playlist-toolbar"><div><div style="margin-right:-60px"><div><button data-encore-id="buttonPrimary"><span>Add<span class="e-1-button__icon-wrapper"><svg viewBox="0 0 16 16"></svg></span></span></button><button data-encore-id="buttonPrimary" aria-label="Mix"><span>Mix<span class="e-1-button__icon-wrapper"><svg viewBox="0 0 16 16"></svg></span></span></button></div></div></div></div></section>`);
    });
    const box = sel => page.locator(sel).boundingBox();
    const art = await box('#mock-album .main-entityHeader-imageContainer'), row = await box('#mock-album [data-testid="action-bar-row"]');
    const title = await box('#mock-album h1'), play = await box('#mock-album [data-testid="action-bar-row"] button[data-encore-id="buttonPrimary"]');
    const shuffle = await box('#mock-album [aria-label="Shuffle"]');
    assert.ok(Math.abs(art.width - art.height) < 1, 'artwork stays square');
    // Mix's lens flare shares the artwork's container; stretched to the artwork it was a hard-edged beam.
    const flare = await page.$eval('#mock-album img[src*="lens-flare"]', e => [e.getBoundingClientRect().width, getComputedStyle(e).objectFit]);
    assert.ok(Math.abs(flare[0] - .8 * art.width) < 1 && flare[1] !== 'cover', 'Mix\'s lens flare keeps its own size');
    assert.ok(Math.abs(row.y + row.height - (art.y + art.height)) <= 1, 'controls line up with the artwork bottom');
    assert.ok(row.x >= art.x + art.width && title.x >= art.x + art.width, 'title and controls sit beside the artwork');
    assert.ok(shuffle.x < play.x, 'shuffle leads the play button');
    assert.ok(play.width > 90 && play.height <= 40, 'play is a pill');
    // Spotify's editing row sits in a capsule at the header's top right instead of its own row.
    const tools = await box('#mock-album [data-testid="playlist-toolbar"] > div > div > div'), header = await box('#mock-album [data-testid="entity-header"]');
    assert.ok(Math.abs(tools.y - art.y) <= 4 && header.x + header.width - (tools.x + tools.width) < 60, 'editing buttons sit at the top right');
    assert.ok((await box('#mock-album [data-testid="playlist-toolbar"] button >> nth=0')).height <= 36, 'editing buttons are icons');
    const label = () => page.evaluate(() => getComputedStyle(document.querySelector('#mock-album [data-testid="action-bar-row"] button[data-encore-id="buttonPrimary"] > span'), '::after').content);
    assert.equal(await label(), '"Duraklat"');
    const pill = () => page.$eval('#mock-album [data-testid="action-bar-row"] button[data-encore-id="buttonPrimary"] > span', e => [e.getBoundingClientRect().width, e.scrollWidth <= e.clientWidth]);
    const playingPill = await pill();
    await page.evaluate(() => { window.__mockState.playing = false; Spicetify.Platform.History.push('/album/0'); });
    assert.equal(await label(), '"Çal"');
    assert.deepEqual(await pill(), playingPill, 'the pill keeps its width when the label changes');
    assert.ok(playingPill[1], '"Duraklat" fits the pill');
    await page.waitForFunction(() => document.body.classList.contains('am-entity-top'));
    assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('.main-topBar-topbarContentWrapper')).visibility), 'hidden');
    // A slow page renders its controls after the 600ms check; the title bar must stay hidden at its top.
    assert.ok(await page.evaluate(async () => {
      const row = document.querySelector('#mock-album [data-testid="action-bar-row"]'), host = row.parentElement;
      row.remove(); Spicetify.Platform.History.push('/album/0');
      await new Promise(r => setTimeout(r, 700)); host.append(row);
      return document.body.classList.contains('am-entity-top');
    }), 'a slow page keeps the title bar hidden');
    await shot('album');
    await page.evaluate(() => { window.__mockState.playing = true; document.querySelector('.main-topBar-container').remove(); document.getElementById('mock-album').remove(); document.querySelector('.mock-page').hidden = false; });
  });

  let albumCss = ''; // #am-album-style's rule, for the :has() shape check (#137)
  await check('album pages: clean track list, artwork colour, heading and text rendering (#72)', async () => {
    // Spotify 1.3's album rows: title, badges (explicit, music video), then the artist links; a Plays column.
    await page.evaluate(() => { Spicetify.GraphQL.Request = window.__graphqlRequest; });
    const albumPage = id => page.evaluate(id => {
      document.querySelector('.mock-page').hidden = true; document.getElementById('mock-album72')?.remove();
      const row = (n, title, artists) => `<div role="row" aria-rowindex="${n + 1}"><div class="main-trackList-trackListRow main-trackList-trackListRowGrid" role="presentation"><div class="main-trackList-rowSectionIndex" role="gridcell"><div class="main-trackList-rowMarker" style="position:relative;height:16px"><span style="position:absolute;top:-4px;line-height:20px">${n}</span></div></div><div class="main-trackList-rowSectionStart" role="gridcell"><div class="main-trackList-rowMainContent"><div class="main-trackList-rowTitle">${title}</div><span class="mock-badges"><span data-encore-id="tagIcon">E</span><span class="mock-video">Music video</span></span><span class="mock-artists"><span>${artists.map(([a, name]) => `<a href="/artist/${a}">${name}</a>`).join(', ')}</span></span></div></div><div class="main-trackList-rowSectionVariable" role="gridcell"><div>1,000</div></div><div class="main-trackList-rowSectionEnd" role="gridcell"><button aria-checked="${n === 1}" class="mock-like"><svg></svg></button><div class="main-trackList-rowDuration">3:50</div></div></div></div>`;
      document.querySelector('main').insertAdjacentHTML('beforeend', `<section data-testid="album-page" id="mock-album72" style="position:relative">
        <div data-testid="entity-header"><div class="main-entityHeader-contentWrapper"><div class="main-entityHeader-imageContainer"></div><div class="main-entityHeader-headerText"><span class="encore-text-body-small">Album</span><h1 style="font-size:6rem;letter-spacing:-.04em">Blonde</h1><div><div class="main-entityHeader-creatorWrapper"><a href="/artist/frank">Frank Ocean</a></div><span>•</span><span class="mock-year">2016</span><span class="mock-dot">•</span><div class="mock-count"><span>3 songs</span><span>,</span><span><span>12 min</span></span></div></div></div></div></div>
        <style>#mock-album72 .main-trackList-trackListRowGrid{display:grid;grid-template-columns:var(--grid-template-columns);height:56px}#mock-album72 .main-trackList-rowMainContent{display:grid;grid-template-areas:"title title title" "badges prefix subtitle"}#mock-album72 .mock-badges{grid-area:badges;display:flex;justify-content:center}#mock-album72 .mock-artists{grid-area:subtitle}</style>
        <style>#mock-album72 .main-trackList-trackListHeader{height:36px;margin:0 calc(var(--content-spacing) * -1) calc(var(--content-spacing) - 8px)}</style>
        <div class="main-trackList-trackListContainer"><div class="main-trackList-trackList main-trackList-indexable" style="--grid-template-columns:[index] 16px [first] 4fr [var1] 2fr [last] 1fr">
          <div class="main-trackList-trackListHeader"><div class="main-trackList-trackListHeaderRow" role="row">Title</div></div>
          ${row(1, 'Solo', [['frank', 'Frank Ocean']])}${row(2, 'Guest', [['frank', 'Frank Ocean'], ['guest', 'André 3000']])}${row(3, 'Pair', [['jay', 'JAY-Z'], ['kanye', 'Kanye West']])}</div></div><div><div><p class="mock-date">August 20, 2016</p><div><p>© 2016 Boys Don't Cry</p></div></div><button class="mock-releases" type="button"><span class="encore-text-body-small" data-encore-id="text">1 more release</span><svg data-encore-id="icon" viewBox="0 0 16 16"><path d="m14 6-6 6-6-6z"></path></svg></button></div><style>.mock-releases{display:grid;grid-auto-flow:column;align-items:center;gap:8px;height:40px;padding:0 16px;border:0;border-radius:4px;background-color:#1e1e1e}</style></section>`);
      Spicetify.Platform.History.push('/album/' + id);
    }, id);
    const shown = () => page.$$eval('#mock-album72 .mock-artists', l => l.map(e => getComputedStyle(e).display !== 'none'));
    const tint = option => flip('albumTint', 'Sayfa rengi: ' + option, option);
    // Spicetify 2.46.2 can skip its webpack bindings on a cold start: GraphQL keeps only Definitions, and Request (a getter
    // for Platform.GraphQLLoader) never comes. An album opened before the loader is there waits for it, then uses it.
    await page.evaluate(() => { Spicetify.GraphQL = { Definitions: Spicetify.GraphQL.Definitions }; window.__graphqlLoader = Spicetify.Platform.GraphQLLoader; delete Spicetify.Platform.GraphQLLoader; });
    await albumPage(1);
    await page.waitForTimeout(700);
    assert.equal(await page.$eval('#am-album-style', e => e.textContent), '', 'no rule without a GraphQL client');
    await page.evaluate(() => { Spicetify.Platform.GraphQLLoader = window.__graphqlLoader; });
    await page.waitForFunction(() => document.getElementById('am-album-style')?.textContent.includes('kanye'), null, { timeout: 3000 });
    assert.deepEqual(await shown(), [true, true, false]);
    await page.evaluate(() => { Spicetify.GraphQL.Request = window.__graphqlRequest; });
    await albumPage(0);
    await page.waitForFunction(() => document.getElementById('am-album-style')?.textContent.includes('frank'));
    albumCss = await page.$eval('#am-album-style', e => e.textContent);
    // Only Frank Ocean's own track loses its artist line; the play count column goes and the grid closes up.
    assert.deepEqual(await shown(), [false, true, true]);
    // #93: without its artist line a row's number is centred on its title, not lifted as Spotify lifts it for a title
    // on the top line; an album's lines start under the titles.
    assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll('#mock-album72 .main-trackList-rowMarker')].map(m => { const s = m.firstElementChild.getBoundingClientRect(), r = m.getBoundingClientRect(); return Math.round(s.top + s.height / 2 - r.top - r.height / 2); })), [0, -2, -2]);
    assert.equal(await page.$eval('#mock-album72 .main-trackList-trackListRow', e => getComputedStyle(e, '::after').left), '48px');
    // #97: the length moves from the header to the end of the list, under the release date, in Music's words.
    await page.waitForFunction(() => document.body.classList.contains('am-list-info'));
    assert.deepEqual(await page.evaluate(() => { const p = document.getElementById('mock-album72'), d = e => getComputedStyle(p.querySelector(e)).display;
      return [getComputedStyle(document.documentElement).getPropertyValue('--am-list-info'), d('.mock-count'), d('.mock-dot'), d('.mock-year'), getComputedStyle(p.querySelector('.mock-date'), '::after').content]; }),
      ['"3 şarkı, 1 saat, 2 dakika"', 'none', 'none', 'block', '"3 şarkı, 1 saat, 2 dakika"']);
    // #121: Spotify's "N more releases" (a hashed 40px card box with a triangle) is the library sort's pop-up button.
    assert.deepEqual(await page.$eval('#mock-album72 .mock-releases', b => { const c = getComputedStyle(b); return [c.height, c.borderRadius, /^url\("data:image\/svg/.test(c.backgroundImage), getComputedStyle(b.querySelector('svg')).display, getComputedStyle(b.firstElementChild).fontSize]; }),
      ['30px', '8px', true, 'none', '13px']);
    // #97: a song's like button is Music's favourite star, outlined until it is liked, then filled.
    assert.deepEqual(await page.$$eval('#mock-album72 .mock-like', l => l.map(b => [/fill='none'/.test(getComputedStyle(b.querySelector('svg')).webkitMaskImage), /fill='%23000'/.test(getComputedStyle(b.querySelector('svg')).webkitMaskImage)])), [[false, true], [true, false], [true, false]]);
    // Spotify spaces the column header from the first row by the page padding minus 8px; the first row follows it directly, as in Apple Music.
    assert.equal(await page.evaluate(() => { const h = document.querySelector('#mock-album72 .main-trackList-trackListHeader'), r = document.querySelector('#mock-album72 .main-trackList-trackListRow'); return Math.round(r.getBoundingClientRect().top - h.getBoundingClientRect().bottom); }), 0);
    // The column header can be switched off (B6): it leaves the flow, the first row takes its place, and it comes back.
    const headerBox = () => page.evaluate(() => { const h = document.querySelector('#mock-album72 .main-trackList-trackListHeader'), r = document.querySelector('#mock-album72 .main-trackList-trackListRow'), l = document.querySelector('#mock-album72 .main-trackList-trackList'); return [getComputedStyle(h).display, Math.round(r.getBoundingClientRect().top - l.getBoundingClientRect().top)]; });
    const [, rowTop] = await headerBox();
    await flip('tracklistHeader', ['Sütun başlıkları']);
    assert.equal(await saved('tracklistHeader'), false);
    assert.deepEqual(await headerBox(), ['none', 0]);
    assert.ok(rowTop >= 36);
    await flip('tracklistHeader', ['Sütun başlıkları']);
    assert.deepEqual(await headerBox(), ['block', rowTop]);
    assert.equal(await page.$eval('#mock-album72 .main-trackList-rowSectionVariable', e => getComputedStyle(e).display), 'none');
    assert.equal(await page.$eval('#mock-album72 .main-trackList-trackListRow', e => getComputedStyle(e).gridTemplateColumns.match(/[\d.]+px/g).length), 3);
    assert.deepEqual(await page.$eval('#mock-album72 .mock-badges', e => [getComputedStyle(e).gridArea, getComputedStyle(e).justifyContent, getComputedStyle(e.lastElementChild).display]), ['badges', 'flex-start', 'none']);
    // A two-artist album: a track by both is the album's own.
    await albumPage(1);
    await page.waitForFunction(() => document.getElementById('am-album-style')?.textContent.includes('kanye'));
    assert.deepEqual(await shown(), [true, true, false]);
    // #187: a guest's line (Frank Ocean with André 3000) can go too, or move into the title as Apple Music writes it;
    // a track by other artists keeps its line either way.
    await albumPage(0);
    await page.waitForFunction(() => document.getElementById('am-album-style')?.textContent.includes('frank'));
    const feat = () => page.$$eval('#mock-album72 .main-trackList-rowTitle', l => l.map(t => getComputedStyle(t, '::after').content));
    const centred = () => page.evaluate(() => [...document.querySelectorAll('#mock-album72 .main-trackList-rowMarker')].map(m => { const s = m.firstElementChild.getBoundingClientRect(), r = m.getBoundingClientRect(); return Math.round(s.top + s.height / 2 - r.top - r.height / 2); }));
    await settingsWindow.pick('albumFeatures', 'Gizle');
    await page.waitForFunction(() => document.getElementById('am-album-style').textContent.split('{display:none').length === 3);
    assert.deepEqual(await shown(), [false, false, true]);
    assert.deepEqual(await centred(), [0, 0, -2]);
    assert.deepEqual(await feat(), ['none', 'none', 'none']);
    await settingsWindow.pick('albumFeatures', 'Apple Music gibi');
    await page.waitForFunction(() => document.querySelector('#mock-album72 [data-am-feat]'));
    assert.deepEqual(await shown(), [false, false, true]);
    assert.deepEqual(await feat(), ['none', '" (feat. André 3000)"', 'none']);
    assert.equal(await saved('albumFeatures'), 'apple');
    await settingsWindow.pick('albumFeatures', 'Satırda göster');
    await page.waitForFunction(() => document.getElementById('am-album-style').textContent.split('{display:none').length === 2);
    assert.deepEqual(await shown(), [false, true, true]);
    assert.deepEqual(await feat(), ['none', 'none', 'none']);
    await albumPage(1);
    await page.waitForFunction(() => document.getElementById('am-album-style')?.textContent.includes('kanye'));
    // Switched off, Spotify's rows come back as they were.
    await flip('albumClean', 'Sanatçıyı yalnız konuklarda göster');
    assert.deepEqual(await shown(), [true, true, true]);
    assert.equal(await saved('albumClean'), false);
    await flip('albumClean', 'Sanatçıyı yalnız konuklarda göster');
    // Artwork colour: off by default; subtle washes the page top, full also colours the window.
    assert.equal(await page.evaluate(() => document.body.classList.contains('am-album-tint-off') && !document.body.classList.contains('am-album-tinted')), true);
    await tint('Hafif');
    await page.waitForFunction(() => document.body.classList.contains('am-album-tinted'));
    const hue = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--am-album-tint'));
    assert.match(hue, /^hsl\(4\d /, 'the gold cover gives a gold hue');
    assert.notEqual(await page.$eval('#mock-album72', e => getComputedStyle(e, '::before').backgroundImage), 'none');
    const mainBg = () => page.evaluate(() => getComputedStyle(document.querySelector('.am-native-main')).backgroundColor);
    const plain = await mainBg();
    await tint('Tam');
    assert.notEqual(await mainBg(), plain, 'full colours the window');
    // Leaving the album drops the colour; numbers and colour do not leak to other pages.
    await page.evaluate(() => Spicetify.Platform.History.push('/'));
    await page.waitForFunction(() => !document.body.classList.contains('am-album-tinted'));
    // A playlist takes its cover's colour too (#97), from the cover in its metadata.
    await page.evaluate(() => { const c = document.createElement('canvas'); c.width = c.height = 8; const x = c.getContext('2d'); x.fillStyle = '#2050e0'; x.fillRect(0, 0, 8, 8);
      window.__mockPlaylistMeta = { 'spotify:playlist:mock97': { images: [{ url: c.toDataURL(), label: 'standard' }] } };
      document.querySelector('main').insertAdjacentHTML('beforeend', `<section data-testid="playlist-page" id="mock-pl97"><div data-testid="entity-header"><div class="main-entityHeader-imageContainer"><img src="${c.toDataURL()}"></div></div></section>`);
      Spicetify.Platform.History.push('/playlist/mock97'); });
    await page.waitForFunction(() => document.body.classList.contains('am-album-tinted'));
    assert.match(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--am-album-tint')), /^hsl\(22\d /, 'the blue cover gives a blue hue');
    await page.evaluate(() => { document.getElementById('mock-pl97').remove(); delete window.__mockPlaylistMeta; Spicetify.Platform.History.push('/'); });
    await page.waitForFunction(() => !document.body.classList.contains('am-album-tinted'));
    await tint('Kapalı');
    // Text is drawn as Music draws it: the system's smoothing, no negative tracking (Spotify's or the theme's).
    assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll('#am-sidebar .am-nav-row, #mock-album72 h1')].slice(-2).map(e => [getComputedStyle(e).webkitFontSmoothing, getComputedStyle(e).letterSpacing])), [['auto', 'normal'], ['auto', 'normal']]);
    // The heading at Music's sizes: title 26pt bold, artist 26pt, the year line semibold.
    assert.deepEqual(await page.evaluate(() => { const style = s => getComputedStyle(document.querySelector('#mock-album72 ' + s)); return [style('h1').fontSize, style('h1').fontWeight, style('h1').letterSpacing, style('.main-entityHeader-creatorWrapper').fontSize, style('.mock-year').fontWeight]; }), ['26px', '700', 'normal', '26px', '600']);
    await page.evaluate(() => { document.getElementById('mock-album72').remove(); document.querySelector('.mock-page').hidden = false; });
  });

  await check('album and playlist pages: Music\'s artwork, description, list line, save star and colour (#97)', async () => {
    await page.evaluate(() => { Spicetify.GraphQL.Request = window.__graphqlRequest; });
    // Spotify 1.3's page: header (artwork, title, description on playlists, the creator line with the count), the action
    // bar (shuffle, Save, Download: both with aria-checked), the track list, and an album's date and ℗ lines after it.
    const mount = (kind, id) => page.evaluate(([kind, id]) => {
      document.querySelector('.mock-page').hidden = true; document.getElementById('mock-97')?.remove();
      const svg = '<svg viewBox="0 0 24 24" style="width:16px;height:16px"><path d="M1 1h22v22z"/></svg>';
      document.querySelector('main').insertAdjacentHTML('beforeend', `<section data-testid="${kind}-page" id="mock-97" style="position:relative"><style>#mock-97 button{padding:0;border:0;background:none;color:inherit}</style>
        <div data-testid="entity-header"><div class="main-entityHeader-contentWrapper contentSpacing" style="display:flex"><div></div><div class="main-entityHeader-imageContainer" style="width:232px;height:232px"></div>
          <div class="main-entityHeader-headerText" style="display:flex;flex-direction:column"><span class="encore-text-body-small">Playlist</span><span><span class="main-entityHeader-title" data-testid="entityTitle"><h1>Mock</h1></span></span>
            ${kind === 'playlist' ? '<div><span><div class="playlist-playlist-playlistDescription">chill beats, lofi vibes</div></span></div>' : ''}
            <div><div class="main-entityHeader-creatorWrapper"><span><a>Frank Ocean</a></span></div><span class="mock-dot">•</span><span class="mock-year">2016</span><span class="mock-dot2">•</span><div class="mock-count"><span>3 songs</span><span>, </span><span>1 hr 2 min</span></div></div></div></div></div>
        <div><div style="overflow:hidden"><div data-testid="action-bar" class="contentSpacing"><div data-testid="action-bar-row" style="display:flex">
          <div><button data-encore-id="buttonPrimary" aria-label="Play"><span>${svg}</span></button></div>
          <div data-testid="action-bar-row-actions"><button data-encore-id="buttonTertiary" class="e-1-button-tertiary--condensed-all" aria-label="Shuffle"><span>${svg}</span></button><button data-encore-id="buttonTertiary" class="mock-save" aria-label="Save to Your Library" aria-checked="false"><span>${svg}</span></button><button data-encore-id="buttonTertiary" class="mock-download" aria-label="Download" aria-checked="false"><span>${svg}</span></button></div></div></div></div></div>
        <div class="contentSpacing"><div class="main-trackList-trackListContainer"><div class="main-trackList-trackList" role="grid"><div role="row"><div class="main-trackList-trackListRow"><button class="mock-hide" role="switch" aria-label="Hide in this playlist" aria-checked="false">${svg}</button><button class="mock-like" aria-label="Add to Liked Songs" aria-checked="false">${svg}</button><button class="mock-liked" aria-label="Add to playlist" aria-checked="true">${svg}</button></div></div></div></div>
          ${kind === 'album' ? '<div><div><p class="mock-date">August 20, 2016</p><div><p class="mock-c">© 2016 Boys Don\'t Cry</p><p class="mock-p">℗ 2016 Boys Don\'t Cry</p></div></div></div>' : ''}</div></section>`);
      Spicetify.Platform.History.push(`/${kind}/${id}`);
    }, [kind, id]);
    const css = (sel, prop, pseudo) => page.$eval('#mock-97 ' + sel, (e, [prop, pseudo]) => getComputedStyle(e, pseudo)[prop], [prop, pseudo]);
    const info = () => page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--am-list-info'));
    await mount('album', 0);
    await page.waitForFunction(() => document.body.classList.contains('am-list-info'));
    // Music's line under the list, between the release date and ℗; the header keeps the year and drops the count.
    assert.equal(await info(), '"3 şarkı, 1 saat, 2 dakika"');
    assert.equal(await css('.mock-date', 'content', '::after'), '"3 şarkı, 1 saat, 2 dakika"');
    assert.deepEqual([await css('.mock-count', 'display'), await css('.mock-dot2', 'display'), await css('.mock-year', 'display') !== 'none'], ['none', 'none', true]);
    // One copyright line, the ℗ one, as Music.
    assert.deepEqual([await css('.mock-c', 'display'), await css('.mock-p', 'display')], ['none', 'block']);
    // Music's artwork is 270pt at every window width.
    assert.equal(await css('.main-entityHeader-imageContainer', 'width'), '270px');
    // Save is a star, outlined until saved, in the accent like shuffle; Download keeps its glyph. Rows: the liked one is filled.
    const accent = await css('.e-1-button-tertiary--condensed-all', 'color');
    const mask = sel => css(sel + ' svg', 'maskImage');
    assert.match(await mask('.mock-save'), /fill='none'/);
    assert.equal(await mask('.mock-download'), 'none');
    assert.equal(await css('.mock-save svg path', 'display'), 'none');
    assert.equal(await css('.mock-save', 'color'), accent);
    await page.$eval('#mock-97 .mock-save', e => { e.setAttribute('aria-checked', 'true'); e.setAttribute('aria-label', 'Remove from Your Library'); });
    assert.match(await mask('.mock-save'), /fill='%23000'/);
    assert.match(await mask('.mock-like'), /fill='none'/);
    assert.match(await mask('.mock-liked'), /fill='%23000'/);
    assert.equal(await css('.mock-liked', 'color'), accent);
    // A mix's "Hide in this playlist" is a switch beside it: Music's minus.circle, not a second star, and not the accent once hidden.
    assert.match(await mask('.mock-hide'), /circle/);
    await page.$eval('#mock-97 .mock-hide', e => e.setAttribute('aria-checked', 'true'));
    assert.match(await mask('.mock-hide'), /evenodd/);
    assert.notEqual(await css('.mock-hide', 'color'), accent);
    // While a save plays, Spotify swaps the icon for its + / tick Lottie in a box of the icon's size: the box is the star
    // (filled once saved) and the animation inside it is hidden.
    await page.$$eval('#mock-97 :is(.mock-save,.mock-like) span, #mock-97 .mock-like', els => els.forEach(e => { e.innerHTML = '<div style="position: relative; pointer-events: none; width: 32px; height: 32px;"><div></div></div>'; }));
    const lottie = sel => sel + ' div[style*="pointer-events"]';
    assert.match(await css(lottie('.mock-save'), 'maskImage'), /fill='%23000'/);
    assert.match(await css(lottie('.mock-like'), 'maskImage'), /fill='none'/);
    assert.equal(await css(lottie('.mock-save') + ' > div', 'opacity'), '0');
    assert.equal(await css(lottie('.mock-like') + ' > div', 'opacity'), '0');
    assert.equal(await css(lottie('.mock-save'), 'backgroundColor'), accent);
    // The box is Spotify's icon size (32px); it takes the star's size here, or the star grows while the animation plays.
    assert.equal(await css(lottie('.mock-save'), 'width'), await css('.mock-download svg', 'width'));
    // A playlist: the description sits under the creator line, just above the play controls; the line counts items.
    await page.evaluate(() => { window.__mockPlaylistMeta = { 'spotify:playlist:p97': { totalLength: 12, duration: { milliseconds: 2712000 }, images: [{ url: 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64" fill="#c8a040"/></svg>'), label: 'standard' }] } }; });
    await mount('playlist', 'p97');
    await page.waitForFunction(() => getComputedStyle(document.documentElement).getPropertyValue('--am-list-info').includes('öğe'));
    assert.equal(await info(), '"12 öğe, 45 dakika"');
    assert.equal(await css('.main-trackList-trackListContainer', 'content', '::after'), '"12 öğe, 45 dakika"');
    const box = sel => page.locator('#mock-97 ' + sel).boundingBox();
    const [desc, creator, row] = [await box('.playlist-playlist-playlistDescription'), await box('.main-entityHeader-creatorWrapper'), await box('[data-testid="action-bar-row"]')];
    assert.ok(desc.y > creator.y + creator.height, 'the description follows the creator line');
    assert.ok(desc.y + desc.height <= row.y && row.y - (desc.y + desc.height) < 40, 'the description sits just above the play controls');
    // Album and playlist colour (albumTint): off by default; full colours the page and takes shuffle and the star with it.
    assert.equal(await page.evaluate(() => document.body.classList.contains('am-album-tinted')), false);
    const shuffleBg = await css('.e-1-button-tertiary--condensed-all', 'backgroundColor');
    await flip('albumTint', 'Sayfa rengi: Tam', 'Tam');
    await page.waitForFunction(() => document.body.classList.contains('am-album-tinted') && document.body.classList.contains('am-album-tint-full'));
    assert.match(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--am-album-tint')), /^hsl\(4\d /, 'the gold cover gives a gold hue');
    assert.notEqual(await css('.e-1-button-tertiary--condensed-all', 'backgroundColor'), shuffleBg, 'shuffle takes the colour');
    assert.notEqual(await css('.mock-save', 'color'), accent, 'the star takes the colour');
    assert.equal(await saved('albumTint'), 'full');
    // Full's fill (#175): a wash by default; Solid is one flat colour, deeper than the wash's end. The choice shows only under Full.
    const pageBg = () => page.evaluate(() => getComputedStyle(document.querySelector('.am-native-main')).backgroundColor);
    const washed = await pageBg();
    await settingsWindow.pick('albumTintFill', 'Tek renk');
    await page.waitForFunction(() => document.body.classList.contains('am-album-solid'));
    assert.notEqual(await pageBg(), washed, 'solid changes the page colour');
    const before = await page.evaluate(() => { const s = getComputedStyle(document.querySelector('#mock-97'), '::before'); return s.backgroundImage; });
    assert.equal(new Set(before.match(/(rgb|oklab|color)\([^)]*\)/g)).size, 1, 'solid draws no gradient: ' + before);
    assert.equal(await saved('albumTintFill'), 'solid');
    // Apple Music's fill: the cover's edge colour, flat; in dark mode its lightness is capped (the gold cover goes deep
    // gold) and the play button is Apple's white one.
    await settingsWindow.pick('albumTintFill', 'Apple Music');
    await page.waitForFunction(() => document.body.classList.contains('am-album-fill-apple') && getComputedStyle(document.documentElement).getPropertyValue('--am-album-apple-dark'));
    const appleDark = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--am-album-apple-dark').trim());
    assert.match(appleDark, /^#[0-9a-f]{6}$/);
    const [r, g, b] = [1, 3, 5].map(i => parseInt(appleDark.slice(i, i + 2), 16));
    assert.ok(r > g && g > b && r < 120, 'a deep gold from the gold cover: ' + appleDark);
    assert.equal(await pageBg(), `rgb(${r}, ${g}, ${b})`, 'the page is that colour, flat');
    await page.waitForTimeout(250); // the grey capsule's ease to the colour (#183)
    assert.equal(await css('[data-encore-id="buttonPrimary"] > span', 'backgroundColor'), 'rgba(255, 255, 255, 0.92)', "Apple's white play button");
    // Its glyph is knocked out, as music.apple.com blends the pill (lighten): it shows the page colour, not black.
    assert.equal(await css('[data-encore-id="buttonPrimary"] > span', 'color'), `rgb(${r}, ${g}, ${b})`, 'the play glyph takes the page colour');
    // A page whose colour is not known yet (#183): play and shuffle show at once as a grey capsule instead of the
    // accent, then ease to the colour.
    await page.evaluate(() => { window.__apiDelay = 400; window.__mockPlaylistMeta['spotify:playlist:p184'] = { images: [{ url: 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64" fill="#30a050"/></svg>'), label: 'standard' }] }; });
    await page.evaluate(() => Spicetify.Platform.History.push('/')); // no colour left over from the page before
    await mount('playlist', 'p184');
    // The owner's name waits in the text colour too, not the accent.
    assert.equal(await page.evaluate(() => document.body.classList.contains('am-album-tinted')), false);
    assert.notEqual(await css('.main-entityHeader-creatorWrapper a', 'color'), accent, 'the name does not wait in the accent');
    assert.equal(await page.evaluate(() => document.body.classList.contains('am-album-pending')), true);
    assert.deepEqual([await css('[data-encore-id="buttonPrimary"]', 'visibility'), await css('[data-encore-id="buttonPrimary"] > span', 'backgroundColor'), await css('.e-1-button-tertiary--condensed-all', 'backgroundColor')], ['visible', 'rgba(255, 255, 255, 0.1)', 'rgba(255, 255, 255, 0.1)']);
    await page.waitForFunction(() => !document.body.classList.contains('am-album-pending') && document.body.classList.contains('am-album-tinted'));
    await page.waitForTimeout(250);
    assert.equal(await css('[data-encore-id="buttonPrimary"] > span', 'backgroundColor'), 'rgba(255, 255, 255, 0.92)');
    await page.evaluate(() => { window.__apiDelay = 0; });
    await settingsWindow.pick('albumTintFill', 'Geçişli');
    assert.equal(await page.evaluate(() => document.body.classList.contains('am-album-solid') || document.body.classList.contains('am-album-fill-apple')), false);
    // Other pages have no colour level.
    await page.evaluate(() => Spicetify.Platform.History.push('/'));
    await page.waitForFunction(() => document.body.classList.contains('am-album-tint-off') && !document.body.classList.contains('am-album-tinted'));
    await flip('albumTint', 'Sayfa rengi: Kapalı', 'Kapalı');
    await page.evaluate(() => { document.getElementById('mock-97').remove(); delete window.__mockPlaylistMeta; document.querySelector('.mock-page').hidden = false; Spicetify.Platform.History.push('/'); });
    await page.waitForFunction(() => !document.body.classList.contains('am-list-info'));
  });

  await check('artwork viewer covers the sidebar and player and grows from its centre', async () => {
    // Spotify's "View album artwork" modal: react-modal's portal with an absolute backdrop and no z-index (styles inlined).
    await page.evaluate(() => document.body.insertAdjacentHTML('beforeend', `<div class="ReactModalPortal" id="mock-artwork"><div style="position:absolute;inset:0;display:flex;align-items:center;justify-content:center;background:#000b">
      <div role="dialog" aria-modal="true" style="position:relative;transform:translateY(25%) scale(.6)"><div style="--image-aspect-ratio:1"><div role="img" style="width:400px;height:400px;background:#888"></div></div></div></div></div>`));
    const covers = await page.evaluate(() => ['#am-sidebar', '#am-player'].map(s => { const b = document.querySelector(s).getBoundingClientRect(); return document.getElementById('mock-artwork').contains(document.elementFromPoint(b.x + 20, b.y + b.height / 2)); }));
    assert.deepEqual(covers, [true, true], 'the backdrop is above the sidebar and the player');
    const dialog = await page.$eval('#mock-artwork [role="dialog"]', e => [getComputedStyle(e).transform, getComputedStyle(e).animationName]);
    assert.deepEqual(dialog, ['none', 'am-artwork-in']);
    await page.evaluate(() => document.getElementById('mock-artwork').remove());
  });

  await check('no :has() rule in user.css or #am-album-style ends in a compound that names nothing (#137)', async () => {
    // Each such selector widened the restyle of a scrolled track list, ~2550 elements to ~4000 (measured in the client).
    const css = fs.readFileSync(path.join(here, '..', 'user.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/url\("?data:[^)]*\)/g, 'url()');
    const split = (text, seps) => { const parts = []; let depth = 0, cur = '', quote = null; for (const ch of text) { if (quote) { cur += ch; if (ch === quote) quote = null; continue; } if (ch === '"' || ch === "'") { quote = ch; cur += ch; continue; } if ('(['.includes(ch)) depth++; if (')]'.includes(ch)) depth--; if (!depth && seps.includes(ch)) { parts.push(cur); cur = ''; } else cur += ch; } parts.push(cur); return parts.map(p => p.trim()).filter(Boolean); };
    // Leaves out the insides of :has(), :not() and the like, which name nothing the browser can key on here; :is() and :where() count when every alternative names something.
    const named = compound => { let out = '', depth = 0, quote = null; for (let i = 0; i < compound.length; i++) { const ch = compound[i]; if (quote) { if (!depth) out += ch; if (ch === quote) quote = null; continue; } if (ch === '"' || ch === "'") { quote = ch; if (!depth) out += ch; continue; } if (ch === '(') { if (depth) { depth++; continue; } if (/:(has|not|nth-[a-z-]+|lang|dir)\($/.test(compound.slice(0, i + 1))) { depth = 1; continue; } } if (depth) { if (ch === ')') depth--; continue; } out += ch; }
      const text = out.replace(/::[a-z-]+(\([^)]*\))?/g, ''), is = text.match(/:(?:is|where)\(/);
      if (is) { const open = text.indexOf(is[0]) + is[0].length; let d = 1, j = open; while (j < text.length && d) { if (text[j] === '(') d++; if (text[j] === ')') d--; j++; } if (/[.#[]|^[a-z]/i.test((text.slice(0, open - is[0].length) + text.slice(j)).replace(/:[a-z-]+/g, ''))) return true; return split(text.slice(open, j - 1), [',']).every(alt => named(split(alt, [' ', '>', '+', '~']).at(-1) || '')); }
      return /[.#[]|^[a-z]/i.test(text.replace(/:[a-z-]+/g, '')); };
    assert.ok(albumCss.includes(':has('), 'the album rule was captured');
    const bad = [];
    for (const m of (css + albumCss).matchAll(/([^{}@;]+)\{/g)) for (const selector of split(m[1], [','])) { if (!selector.includes(':has(')) continue; const compounds = split(selector, [' ', '>', '+', '~']); if (compounds.length > 1 && compounds.slice(0, -1).some(c => c.includes(':has(')) && !named(compounds.at(-1))) bad.push(selector.slice(-110)); }
    assert.deepEqual(bad, []);
  });

  await check('no class-attribute selector left of a subject in user.css (#137)', async () => {
    // Blink keys such a selector's invalidation on the class attribute: any class change in the window restyled the
    // element's whole subtree, ~11,000 elements for a body class (30–60ms, measured in the client). Inside
    // :nth-child(n of …) or :has() it stays off that path; :where(:nth-child(n of [class…])):not(.am-none) keeps the match and specificity.
    const css = fs.readFileSync(path.join(here, '..', 'user.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/url\("?data:[^)]*\)/g, 'url()');
    const split = (text, seps) => { const parts = []; let depth = 0, cur = '', quote = null; for (const ch of text) { if (quote) { cur += ch; if (ch === quote) quote = null; continue; } if (ch === '"' || ch === "'") { quote = ch; cur += ch; continue; } if ('(['.includes(ch)) depth++; if (')]'.includes(ch)) depth--; if (!depth && seps.includes(ch)) { parts.push(cur); cur = ''; } else cur += ch; } parts.push(cur); return parts.map(p => p.trim()).filter(Boolean); };
    const strip = c => { let out = '', i = 0; while (i < c.length) { const m = /^:(has|nth-child|nth-last-child)\(/.exec(c.slice(i)); if (m) { let d = 0, j = i + m[0].length - 1; do { if (c[j] === '(') d++; if (c[j] === ')') d--; j++; } while (d && j < c.length); i = j; continue; } out += c[i++]; } return out; };
    const bad = [];
    for (const m of css.matchAll(/([^{}@;]+)\{/g)) for (const selector of split(m[1], [','])) { const compounds = split(selector, [' ', '>', '+', '~']); if (compounds.slice(0, -1).some(c => /\[class\s*[*^$~|]?=/.test(strip(c)))) bad.push(selector.slice(-110)); }
    assert.ok(css.includes(':where(:nth-child(n of [class*='), 'the rewritten form is there');
    assert.deepEqual(bad, []);
  });

  await check('no :has() in user.css tests inline style', async () => {
    // Spicy Lyrics writes inline styles every frame. With `style` inside a :has() argument each write re-matched the
    // writer's ancestors up to <html>, ~1700 elements restyled per frame instead of a few (issue #53).
    const css = fs.readFileSync(path.join(here, '..', 'user.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    const args = [...css.matchAll(/:has\(/g)].map(m => { let depth = 0, i = m.index + 4; do { depth += css[i] === '(' ? 1 : css[i] === ')' ? -1 : 0; i++; } while (depth && i < css.length); return css.slice(m.index, i); });
    assert.ok(args.length > 0);
    assert.deepEqual(args.filter(a => /\[style\b/.test(a)), []);
  });

  await check('watch feed sits between the sidebar and the player', async () => {
    // Spotify's Explore overlay: a dimmed layer over .Root that centres the feed, sized from the window (styles inlined).
    const box = await page.evaluate(() => {
      document.querySelector('.Root').insertAdjacentHTML('beforeend', `<div id="mock-feed" style="position:absolute;left:0;top:0;width:100%;height:100%;box-sizing:border-box;display:flex;justify-content:center;align-items:center;background:#000000e6;z-index:6">
        <div data-testid="watch-feed-view" style="--aspect-ratio:16 / 10;position:relative;width:min(85%,min(1680px,85vh * (var(--aspect-ratio))));max-width:1680px;aspect-ratio:var(--aspect-ratio)"></div></div>`);
      const r = el => document.querySelector(el).getBoundingClientRect();
      return { feed: r('[data-testid="watch-feed-view"]').toJSON(), layer: r('#mock-feed').toJSON(), side: r('#am-sidebar').right, player: r('#am-player').top };
    });
    assert.ok(box.feed.left >= box.side, 'the feed clears the sidebar');
    assert.ok(box.feed.bottom <= box.player, 'the feed clears the player');
    assert.ok(box.feed.width > 300, 'the feed keeps a usable size');
    assert.equal(box.layer.left, 0, 'the dimmed layer still covers the window');
    await shot('watch-feed');
    await page.evaluate(() => document.getElementById('mock-feed').remove());
  });

  await check('song preview in light mode: the card keeps its own text colour, its menus the page\'s', async () => {
    // Spotify colours links and tertiary buttons with --spice-text, dark in light mode, over a card that stays dark.
    const colours = await page.evaluate(() => { const root = document.documentElement, was = root.classList.contains('am-light'); root.classList.add('am-light'); document.body.classList.add('am-light');
      document.querySelector('.Root').insertAdjacentHTML('beforeend', '<div id="mock-feed-light" role="presentation" data-am-preview><div data-testid="watch-feed-view"><a href="/track/1">Song</a><img src="data:image/gif;base64,R0lGODlhAQABAAAAACw=#equaliser-animated-white"><div data-tippy-root><a href="/artist/1">Go to artist</a></div></div></div>');
      const view = document.querySelector('#mock-feed-light [data-testid="watch-feed-view"]'), read = (e, n) => getComputedStyle(e).getPropertyValue(n).trim();
      const out = [read(view, '--spice-text') === read(view, '--am-pv-text'), read(view.querySelector('[data-tippy-root]'), '--spice-text').replace(/\s/g, '')];
      // On the light glass card Spotify's white playing equaliser takes the icons' dark tone.
      const glass = document.body.classList.contains('am-pv-glass'); document.body.classList.add('am-pv-glass');
      const eq = getComputedStyle(view.querySelector('img')); out.push(eq.filter, eq.opacity); document.body.classList.toggle('am-pv-glass', glass);
      if (!was) { root.classList.remove('am-light'); document.body.classList.remove('am-light'); } document.getElementById('mock-feed-light').remove(); return out; });
    await page.waitForFunction(() => !document.body.classList.contains('am-preview-open'));
    assert.deepEqual(colours, [true, 'rgb(39,39,39)', 'brightness(0)', '0.65']);
  });

  await check('song preview: an Apple sheet, its background from settings, the dimmed player closes it (#75)', async () => {
    // Spotify 1.3's watch feed, reduced to the structure user.css relies on: info column (feed title, song, artist,
    // cover + progress, artist row), canvas column, button column (mute/close, actions, previous/next).
    const cover = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64" fill="#c33"/></svg>');
    await page.evaluate(cover => {
      document.querySelector('.Root').insertAdjacentHTML('beforeend', `<div id="mock-feed" role="presentation" style="position:absolute;left:0;top:0;width:100%;height:100%;box-sizing:border-box;display:flex;justify-content:center;align-items:center;background:#000000e6;z-index:6">
        <div data-testid="watch-feed-view" style="--aspect-ratio:16 / 10;position:relative;display:flex;flex-direction:column;container-type:inline-size;width:min(85%,min(1680px,85vh * (var(--aspect-ratio))));aspect-ratio:var(--aspect-ratio);background-color:rgb(40,60,90)">
          <div style="display:flex;flex:1;position:relative">
            <div style="display:flex;flex-direction:column;flex-basis:50%"><div><span data-testid="watch-feed-title">Midnight Sun</span></div>
              <div><div><span><a href="/track/1">Midnight Sun</a></span></div><div><span data-encore-id="tagIcon" role="img" aria-label="Explicit" style="width:16px;height:16px;padding:4px;font-size:12px">E</span><div><a href="/artist/1"><span>Zara Larsson</span></a></div></div>
                <div><div><img src="${cover}"></div><div role="progressbar" data-testid="watch-feed-progress-bar"><div style="inline-size:20%"></div></div></div></div>
              <div><div style="display:flex;flex-wrap:wrap;gap:8px"><figure style="margin:0;width:32px;height:32px"></figure><div style="display:flex"><div><div><span><a href="/artist/1">Zara Larsson with a name long enough to take the whole of the card's first column</a></span></div></div><div><span>53M</span></div></div><div><button class="mock-secondary">Follow</button></div></div><div><button class="e-10860-legacy-chip"><span>pop</span></button></div></div></div>
            <div style="display:flex;flex-basis:50%"><div style="position:absolute;top:0;width:41%;height:100%"><div><img src="${cover}"></div></div></div>
            <div style="display:flex;flex-direction:column;width:128px"><div><div><button aria-label="Unmute">m</button></div><button data-testid="watch-feed-close-button" aria-label="Close" onclick="document.getElementById('mock-feed').remove()">x</button></div>
              <div style="display:flex;flex-direction:column"><button aria-label="More" style="color:rgb(187,214,163)">…</button><button aria-label="Add to queue">+</button><button aria-label="Add to Liked Songs" aria-checked="false"><svg viewBox="0 0 24 24"><path d="M2 2h20v20H2z"/></svg></button></div>
              <div style="display:flex;flex-direction:column"><button aria-label="Previous"><span>Previous</span></button><button data-testid="watch-feed-next-button" aria-label="Next"><span>Next</span></button></div></div>
          </div></div></div>`);
    }, cover);
    await page.waitForFunction(() => document.body.classList.contains('am-preview-open'));
    const look = await page.evaluate(() => {
      const view = document.querySelector('[data-testid="watch-feed-view"]'), cs = (e, p) => getComputedStyle(e, p);
      const close = document.querySelector('[data-testid="watch-feed-close-button"]'), pill = view.querySelector(':scope > div > div:first-child > div:first-child');
      return { marked: document.getElementById('mock-feed').hasAttribute('data-am-preview'), classes: ['am-pv-artwork'].map(c => document.body.classList.contains(c)),
        art: document.documentElement.style.getPropertyValue('--am-preview-art'), grid: cs(view.firstElementChild).display, pill: cs(pill).gridArea.split(' ')[0],
        close: [cs(close).width, cs(close).borderRadius], radius: cs(view).borderTopLeftRadius, dim: cs(document.getElementById('am-player'), '::after').content,
        frost: cs(close).backdropFilter };
    });
    assert.ok(look.marked, 'the overlay is marked');
    assert.deepEqual(look.classes, [true], 'blurred artwork by default');
    assert.match(look.art, /^url\("data:image\/svg/, 'the cover feeds the artwork material');
    assert.deepEqual([look.grid, look.pill, look.close, look.radius], ['grid', 'pill', ['40px', '50%'], '26px']);
    assert.notEqual(look.dim, 'none', 'the player dims with the page');
    assert.match(look.frost, /^(blur\(12px\) saturate\(1\.4\)|none)$/, 'frosted buttons (plain in Eco)');
    await shot('song-preview');
    // #151: the first song has only Next, absolute in a 0×0 box, the others previous and next in the flow; the song's
    // name and the actions stay where they are. The artist stays on one line, however long the name.
    // Tops are compared within a pixel: with Windows' text metrics a row is 39.125px and the actions sit at 273.46px,
    // where rounding alone turned a sub-pixel difference into 273 vs 274.
    const placed = () => page.evaluate(() => {
      const grid = document.querySelector('[data-testid="watch-feed-view"] > div'), top = e => e.getBoundingClientRect().top;
      const meta = grid.querySelector(':scope > div:first-child > div:nth-child(3)'), follow = meta.querySelector('button'), name = meta.querySelector('a');
      return { rows: getComputedStyle(grid).gridTemplateRows, info: top(grid.querySelector(':scope > div:first-child > div:nth-child(2)')), acts: top(grid.querySelector(':scope > div:last-child > div:nth-child(2)')), meta: top(meta),
        row: Math.abs(follow.getBoundingClientRect().top - name.getBoundingClientRect().top) < 24 };
    });
    const later = await placed();
    assert.ok(later.row, 'Follow stays beside a long artist name');
    await page.evaluate(() => { document.querySelector('[data-testid="watch-feed-view"] > div > div:last-child > div:last-child').innerHTML = '<div style="position:absolute;right:0;bottom:0"><button data-testid="watch-feed-next-button" aria-label="Next"><span>Next</span></button></div><div></div>'; });
    const first = await placed();
    assert.deepEqual([first.rows, first.row], [later.rows, later.row], 'the first song is laid out as the others');
    for (const k of ['info', 'acts', 'meta']) assert.ok(Math.abs(first[k] - later[k]) < 1, `the first song's ${k} stays put (${first[k]} vs ${later[k]})`);
    // #151: the grid is the card's height at any window size (as a flex item it grew past the card, which clips it, and
    // the hashtags and Next fell off); the card has a cap; the explicit mark and the action icons follow the card.
    const fitted = () => page.evaluate(() => {
      const view = document.querySelector('[data-testid="watch-feed-view"]'), grid = view.firstElementChild, card = view.getBoundingClientRect();
      const bottom = e => Math.round(e.getBoundingClientRect().bottom), last = grid.querySelector(':scope > div:first-child > div:nth-child(3)');
      return { width: Math.round(card.width), grid: Math.abs(grid.getBoundingClientRect().height - card.height) < 1, meta: bottom(last) <= Math.round(card.bottom), next: bottom(document.querySelector('[data-testid="watch-feed-next-button"]')) < card.bottom, avatar: getComputedStyle(last.firstElementChild.firstElementChild).display };
    });
    const windowSize = page.viewportSize();
    for (const [width, height] of [[893, 699], [800, 600], [720, 520]]) {
      await page.setViewportSize({ width, height });
      const fit = await fitted();
      assert.deepEqual([fit.grid, fit.meta, fit.next], [true, true, true], `everything stays in the card at ${width}×${height}`);
      // Under 520px the avatar goes, so a short artist name is not cut to a letter (the selector once never matched it).
      assert.equal(fit.avatar === 'none', fit.width <= 520, `the avatar goes only under 520px (${fit.width}px at ${width}×${height})`);
    }
    await page.setViewportSize({ width: 1800, height: 1100 });
    assert.ok((await fitted()).width <= 980, 'the card has a cap in a large window');
    await page.setViewportSize(windowSize);
    assert.deepEqual(await page.evaluate(() => { const view = document.querySelector('[data-testid="watch-feed-view"]'), mark = view.querySelector('[data-encore-id="tagIcon"]'), cs = getComputedStyle(mark), art = getComputedStyle(view.querySelector('[aria-label="More"]'));
      return [cs.width, cs.fontSize, cs.borderTopLeftRadius, cs.color === cs.backgroundColor, art.color]; }), ['14px', '10px', '3px', false, 'rgb(255, 255, 255)']);
    // Save is Apple's star (#97): outlined, then filled in the accent once saved, Spotify's tick hidden.
    const star = () => page.evaluate(() => { const save = document.querySelector('[data-testid="watch-feed-view"] [aria-label="Add to Liked Songs"]'), svg = getComputedStyle(save.querySelector('svg')), probe = document.createElement('i');
      probe.style.color = 'var(--am-accent)'; save.after(probe); const accent = getComputedStyle(probe).color; probe.remove();
      return [(svg.maskImage || svg.webkitMaskImage).includes("fill='none'"), getComputedStyle(save.querySelector('path')).display, getComputedStyle(save).color === accent]; });
    assert.deepEqual(await star(), [true, 'none', false], 'an unsaved song shows the outlined star');
    await page.evaluate(() => document.querySelector('[data-testid="watch-feed-view"] [aria-label="Add to Liked Songs"]').setAttribute('aria-checked', 'true'));
    assert.deepEqual(await star(), [false, 'none', true], 'a saved song shows the filled star in the accent');
    // Settings: the window lists the backgrounds; Glass switches to the sheets' frosted glass and is saved.
    await settingsWindow.pick('previewMaterial', 'Cam');
    assert.deepEqual(await page.evaluate(() => [document.body.classList.contains('am-pv-glass'), document.body.classList.contains('am-pv-artwork'), getComputedStyle(document.querySelector('[data-testid="watch-feed-view"]'), '::before').content, JSON.parse(localStorage.getItem('mcloud:settings')).previewMaterial]), [true, false, 'none', 'glass']);
    await settingsWindow.pick('previewMaterial', 'Bulanık kapak');
    // The overlay covers the sidebar (#195); a click on the dimmed player closes it, as one on Spotify's backdrop does.
    assert.ok(await page.evaluate(() => !!document.elementFromPoint(100, 400)?.closest('#mock-feed')), 'the overlay is over the sidebar');
    await page.click('#am-player', { position: { x: 4, y: 27 } });
    await page.waitForFunction(() => !document.getElementById('mock-feed') && !document.body.classList.contains('am-preview-open'));
    assert.equal(await page.evaluate(() => document.documentElement.style.getPropertyValue('--am-preview-art')), '');
  });

  await check('a Spotify menu inside a song preview gets the theme\'s menu, and its submenu fits the card (#152)', async () => {
    // The menu's [data-tippy-root] sits in the card's actions cell; the overlay's role is presentation, not a dialog's.
    await page.evaluate(() => document.querySelector('.Root').insertAdjacentHTML('beforeend', `<div id="mock-feed-menus" role="presentation" style="position:absolute;inset:0;z-index:6"><div data-testid="watch-feed-view" style="--aspect-ratio:16 / 10;position:relative;container-type:inline-size;aspect-ratio:var(--aspect-ratio)"><div><div></div><div></div><div><div></div><div id="mock-feed-actions"></div><div></div></div></div></div></div>`));
    await page.waitForFunction(() => document.body.classList.contains('am-preview-open'));
    await page.evaluate(() => { const tip = document.createElement('div'); tip.setAttribute('data-tippy-root', ''); tip.id = 'mock-feed-menu';
      tip.innerHTML = '<div><ul role="menu"><li><button role="menuitem"><div><svg width="16" height="16"></svg></div><span>Add to playlist</span></button><div data-tippy-root id="mock-feed-sub"><div><ul role="menu" style="overflow:auto"><li><button role="menuitem"><span>Find a playlist</span></button></li><div style="height:3000px"></div></ul></div></div></li></ul></div>';
      document.getElementById('mock-feed-actions').append(tip); });
    await page.waitForFunction(() => document.getElementById('mock-feed-menu').dataset.amGlass !== undefined);
    assert.deepEqual(await page.evaluate(() => { const tip = document.getElementById('mock-feed-menu'), list = tip.querySelector('ul'), card = document.querySelector('[data-testid="watch-feed-view"]').getBoundingClientRect().height;
      return [list.dataset.amGlassList, getComputedStyle(list).borderTopLeftRadius, getComputedStyle(tip, '::before').content !== 'none', document.querySelector('#mock-feed-sub ul').getBoundingClientRect().height <= card * .53]; }), ['', '13px', true, true]);
    await page.evaluate(() => document.getElementById('mock-feed-menus').remove());
    await page.waitForFunction(() => !document.body.classList.contains('am-preview-open'));
  });

  await check('Browse all tiles: Apple\'s Browse Categories (#75)', async () => {
    await page.evaluate(() => {
      const tile = (name, color) => `<div role="listitem" style="padding:12px"><a href="/genre/${name}" style="display:block;position:relative"><div style="background-color: ${color};position:relative;overflow:hidden;border-radius:8px;padding-bottom:56.25%"><img src="data:image/gif;base64,R0lGODlhAQABAIAAAP///wAAACwAAAAAAQABAAACAkQBADs=" style="position:absolute;bottom:0;right:0;width:45%;transform:rotate(25deg)"><span style="position:absolute;padding:16px;font-size:24px"><span>${name}</span></span></div></a></div>`;
      document.querySelector('main').insertAdjacentHTML('afterbegin', `<section id="mock-browse" data-shelf="shelf"><div><h2>Browse all</h2></div><div class="main-gridContainer-gridContainer" style="--min-column-width:254px">${tile('Music', 'rgb(220, 20, 140)')}${tile('Pop', 'rgb(70, 130, 180)')}</div></section>`);
      Spicetify.Platform.History.push('/search');
    });
    await page.waitForFunction(() => document.body.classList.contains('am-search-open'));
    const look = () => page.evaluate(() => {
      const t = document.querySelector('#mock-browse a > div'), s = getComputedStyle(t.querySelector('span')), img = getComputedStyle(t.querySelector('img')), grid = getComputedStyle(t.closest('[role="listitem"]').parentElement);
      const item = t.closest('[role="listitem"]').getBoundingClientRect(), label = t.querySelector('span > span').getBoundingClientRect(), box = t.getBoundingClientRect();
      return { label: [s.fontSize, s.fontWeight, Math.round(box.bottom - label.bottom), Math.round(label.left - box.left)], img: img.visibility, duo: t.hasAttribute('data-am-duo') && getComputedStyle(t, '::before').backgroundImage.slice(0, 10), gap: grid.columnGap, pad: getComputedStyle(t.closest('[role="listitem"]')).paddingTop, h2: getComputedStyle(document.querySelector('#mock-browse h2')).fontSize, width: Math.round(item.width) };
    });
    // The whole picture becomes a duotone in the tile's colour, drawn once into a blob.
    await page.waitForFunction(() => document.querySelector('#mock-browse a > div')?.hasAttribute('data-am-duo'));
    const apple = await look();
    assert.deepEqual(apple.label.slice(0, 2), ['13px', '700'], 'the name is 13pt bold');
    assert.ok(apple.label[2] >= 11 && apple.label[2] <= 14 && apple.label[3] === 12, 'at the bottom left, 12pt in: ' + apple.label);
    assert.deepEqual([apple.img, apple.duo], ['hidden', 'url("blob:'], 'Spotify\'s tilted cover gives way to the duotone');
    // A white picture is the tile's colour (made as vivid as Apple's: 220,20,140 becomes 222,0,140), as a photo's whites
    // are in Apple's tiles.
    const pixel = await page.evaluate(async () => {
      const url = getComputedStyle(document.querySelector('#mock-browse a > div')).getPropertyValue('--am-duo').match(/blob:[^"]+/)[0];
      const bitmap = await createImageBitmap(await (await fetch(url)).blob()), canvas = new OffscreenCanvas(1, 1), context = canvas.getContext('2d');
      context.drawImage(bitmap, 0, 0, 1, 1); return [...context.getImageData(0, 0, 1, 1).data].slice(0, 3);
    });
    assert.deepEqual(pixel, [222, 0, 140]);
    assert.deepEqual([apple.gap, apple.pad, apple.h2], ['16px', '0px', '15px']);
    assert.ok(apple.width < 254, 'smaller tiles than Spotify\'s');
    // Spotify renders the page again and rewrites the grid's class, dropping the readable name the theme gave it (#167):
    // the duotones and the grid stay, with no visibility change to sync again.
    await page.evaluate(() => { document.querySelector('#mock-browse a').parentElement.parentElement.className = 'x7Hashed9Grid'; });
    await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
    const rerendered = await look();
    assert.deepEqual([rerendered.img, rerendered.duo, rerendered.label.slice(0, 2), rerendered.gap, rerendered.width], ['hidden', 'url("blob:', ['13px', '700'], '16px', apple.width], 'the duotones and the grid survive Spotify rewriting the grid\'s class');
    // Only on Search: elsewhere Spotify's tiles keep their own look.
    await page.evaluate(() => Spicetify.Platform.History.push('/'));
    await page.waitForFunction(() => !document.body.classList.contains('am-search-open'));
    const off = await look();
    assert.deepEqual([off.label.slice(0, 2), off.duo], [['24px', '400'], false], 'Spotify\'s tiles off Search, the duotone released');
    await page.evaluate(() => document.getElementById('mock-browse').remove());
  });

  await check('toolbar glass at 125%: shared, its shapes and hairlines on device pixels', async () => {
    // The shared glass draws each shape's maps on the device pixels of its own box, so on a fractional scale the shapes
    // (and the hairlines, the glass grown by 2 device px) are placed on them.
    const scaled = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1.25 }), scaledErrors = [];
    scaled.on('pageerror', e => scaledErrors.push(e.message));
    try {
      await scaled.goto(pathToFileURL(path.join(here, 'preview.html')).href);
      await scaled.waitForSelector('body.am-ready #am-toolbar-glass > .am-tglass-pane > .am-tglass-layer');
      await scaled.waitForFunction(() => document.querySelector('#am-toolbar-glass > .am-tglass-pane').style.width);
      const info = await scaled.evaluate(() => { const off = v => Math.abs(v * 1.25 - Math.round(v * 1.25)), boxes = [...document.querySelectorAll('#am-toolbar-glass .am-tglass, #am-toolbar-glass .am-tglass-rim, #am-toolbar-glass > .am-tglass-pane')].map(e => e.getBoundingClientRect());
        return { panes: document.querySelectorAll('#am-toolbar-glass > .am-tglass-pane').length, grow: document.querySelector('#am-toolbar-glass .am-tglass-rim').dataset.grow, aligned: boxes.every(r => [r.left, r.top, r.width, r.height].every(v => off(v) < .05)) }; });
      assert.deepEqual(info, { panes: 1, grow: '1.6', aligned: true });
      assert.deepEqual(scaledErrors, []);
    } finally { await scaled.close(); }
  });

  await check('Spicy Lyrics view controls clear the toolbar and the player', async () => {
    // Spicy's page in Spotify's scroll viewport, with the rules from its default.css that place the controls.
    await page.evaluate(() => {
      document.querySelector('.main-view-container__scroll-node > [data-overlayscrollbars-viewport]').insertAdjacentHTML('beforeend', `<style id="mock-spicy-css">#SpicyLyricsPage{position:absolute;inset:0}
        #SpicyLyricsPage:not(.Fullscreen) .ViewControls{position:absolute;width:100%;height:44px;display:flex;justify-content:center;z-index:101}
        #SpicyLyricsPage.ViewControlsPosition_Top:not(.Fullscreen) .ViewControls{top:24px}#SpicyLyricsPage.ViewControlsPosition_Bottom:not(.Fullscreen) .ViewControls{bottom:24px}
        .NowBar{position:absolute;left:0;top:0;bottom:0;width:294px}.NowBar .CenteredView{height:100%}.NowBar .Header{display:flex;flex-direction:column;justify-content:flex-end;box-sizing:border-box;height:100%;padding-bottom:15px}.NowBar .Metadata{height:29px}</style>
        <div id="SpicyLyricsPage" class="ViewControlsPosition_Top"><div class="ContentBox"><div class="NowBar LeftSide Active"><div class="CenteredView"><div class="Header"><div class="Metadata">Şarkı</div></div></div></div><div class="ViewControls"><button class="ViewControl">×</button></div></div></div>`);
      Spicetify.Platform.History.push('/SpicyLyrics');
    });
    await page.waitForFunction(() => document.body.classList.contains('am-spicy-route'));
    const rect = sel => page.$eval(sel, e => { const r = e.getBoundingClientRect(); return { top: r.top, bottom: r.bottom }; });
    const toolbar = await page.$eval('#global-nav-bar .am-toolbar-leading', e => e.getBoundingClientRect().bottom);
    assert.ok((await rect('#SpicyLyricsPage .ViewControls')).top >= toolbar, 'top controls sit below the toolbar');
    await page.evaluate(() => { document.getElementById('SpicyLyricsPage').className = 'ViewControlsPosition_Bottom'; });
    assert.ok((await rect('#SpicyLyricsPage .ViewControls')).bottom <= (await rect('#am-player')).top, 'bottom controls sit above the player');
    // The NowBar stacks the cover and title at the page's bottom edge; the title stays above the player.
    assert.ok((await rect('#SpicyLyricsPage .NowBar .Metadata')).bottom <= (await rect('#am-player')).top, 'the NowBar title sits above the player');
    // Spicy's content a little past its page must not make Spotify's viewport scroll (scrollbars at the window's edges),
    // while its background still reaches under the sidebar. Spotify's viewport is positioned, as here.
    const spill = await page.evaluate(() => {
      const spicy = document.getElementById('SpicyLyricsPage'), view = spicy.parentElement, css = document.getElementById('mock-spicy-css');
      css.textContent += '.main-view-container__scroll-node > [data-overlayscrollbars-viewport]{position:relative}.main-view-container__scroll-node-child{display:none}.spicy-dynamic-bg{position:absolute;inset:0;scale:1.05}';
      const over = () => [view.scrollWidth - view.clientWidth, view.scrollHeight - view.clientHeight], bare = over();
      spicy.querySelector('.ContentBox').insertAdjacentHTML('afterbegin', '<div class="spicy-dynamic-bg"></div>');
      return { bare, over: over(), bg: spicy.querySelector('.spicy-dynamic-bg').getBoundingClientRect().left <= 0, clip: getComputedStyle(spicy).overflowClipMargin };
    });
    assert.deepEqual(spill, { bare: [0, 0], over: [0, 0], bg: true, clip: '800px' });
    await page.evaluate(() => { document.getElementById('SpicyLyricsPage').remove(); document.getElementById('mock-spicy-css').remove(); Spicetify.Platform.History.push('/'); });
  });

  await check('Now Playing sidebar: off, beside the player, sidebar only; Spotify lyrics, Canvas and Apple motion artwork', async () => {
    // In the settings window, on its Now Playing tab.
    const pick = (key, value) => settingsOf(page).pick(key, value);
    const rect = sel => page.evaluate(s => { const r = document.querySelector(s).getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width }; }, sel);
    const requests = [];
    const onRequest = r => { if (/canvaz|m8tec|mvod/.test(r.url())) requests.push(r.url()); };
    page.on('request', onRequest);
    // Apple's motion artwork: m8tec's index, then the HLS master (an H.264 and an HEVC variant), then the variant's map.
    await page.route(/artwork\.m8tec\.top/, r => r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' },
      body: JSON.stringify({ url: 'https://mvod.itunes.apple.com/a/master.m3u8', url_tall: null }) }));
    await page.route(/mvod\.itunes\.apple\.com\/a\/master\.m3u8/, r => r.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*' }, body: [
      '#EXTM3U', '#EXT-X-STREAM-INF:BANDWIDTH=900,CODECS="hvc1.2.20000000.L123.B0",RESOLUTION=768x768', 'hevc/768.m3u8',
      '#EXT-X-STREAM-INF:AVERAGE-BANDWIDTH=500,BANDWIDTH=600,CODECS="avc1.64001f",RESOLUTION=486x486', 'v/486.m3u8',
      '#EXT-X-STREAM-INF:AVERAGE-BANDWIDTH=900,BANDWIDTH=1000,CODECS="avc1.64001f",RESOLUTION=768x768', 'v/768.m3u8',
      '#EXT-X-STREAM-INF:BANDWIDTH=4000,CODECS="avc1.640020",RESOLUTION=1080x1080', 'v/1080.m3u8'].join('\n') }));
    await page.route(/mvod\.itunes\.apple\.com\/a\/v\/\d+\.m3u8/, r => r.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*' },
      body: '#EXTM3U\n#EXT-X-MAP:URI="clip-.mp4",BYTERANGE="898@0"\n#EXTINF:4,\n#EXT-X-BYTERANGE:5000@898\nclip-.mp4\n#EXT-X-ENDLIST' }));
    await page.route(/\.mp4$/, r => r.fulfill({ status: 200, contentType: 'video/mp4', body: 'not a video' }));
    try {
      // Off by default: no pane, nothing requested, the lyrics button as before. The Now Playing button is always in the
      // player. The player's optional buttons are named for the settings window's button picker.
      assert.ok(await page.evaluate(() => document.getElementById('am-nowplaying').hidden && !document.body.classList.contains('am-np-open')));
      assert.equal(await page.getAttribute('#am-lyrics-toggle', 'aria-label'), 'Spicy Lyrics sözlerini aç / kapat');
      assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll('#am-player [data-am-button]')].map(b => b.dataset.amButton).sort()),
        ['connect', 'love', 'lyrics', 'more', 'next', 'nowplaying', 'popup-lyrics', 'previous', 'queue', 'repeat', 'shuffle', 'volume']);
      assert.deepEqual(await page.evaluate(() => { const b = document.querySelector('#am-player .am-np-toggle'); return [b.hidden, b.getAttribute('aria-pressed'), b.title, b.dataset.amLabel]; }), [false, 'false', 'Şimdi Çalan\'ı göster', 'Şimdi Çalan']);
      assert.ok(await page.isVisible('#am-player .am-np-toggle'), 'the Now Playing button is always in the player');

      // The button turns the pane on (beside the player): a glass card that floats over the page like the queue sheet (same
      // inset, radius and shadow), so the page and the player keep their width. Spotify's lyrics under the cover.
      await page.evaluate(() => { window.__mockState.progress = 83000; });
      // Shown at once; saved after the frame that shows it.
      await page.click('#am-player .am-np-toggle');
      assert.ok(await page.isVisible('#am-nowplaying'));
      // It slides in; the geometry below is where it comes to rest.
      await page.waitForFunction(() => !document.querySelector('#am-nowplaying').getAnimations().length);
      await page.waitForFunction(() => JSON.parse(localStorage.getItem('mcloud:settings')).nowPlaying === 'beside');
      // Out of the box: Spicy Lyrics' colours and lyrics (the cover's colours and Spotify's lyrics while Spicy's card is missing).
      assert.deepEqual(await page.evaluate(() => ['am-np-spicybg', 'am-np-artbg', 'am-np-spicy'].map(c => document.body.classList.contains(c))), [true, true, false]);
      const pane = await rect('#am-nowplaying');
      assert.ok(pane.right === 1424 && pane.top === 76 && pane.bottom === 900 - 96 && pane.width >= 300, JSON.stringify(pane));
      assert.deepEqual(await page.evaluate(() => { const c = getComputedStyle(document.getElementById('am-nowplaying')); return [c.borderRadius, c.boxShadow.includes('0px 18px 50px')]; }), ['18px', true]);
      assert.ok((await rect('.am-native-main')).right > 1430, 'the page runs under the card');
      assert.ok((await rect('#am-player')).bottom < pane.bottom + 96 && (await rect('#am-player')).top > pane.bottom, 'the player stays below the card');
      assert.equal(await page.textContent('#am-nowplaying .am-np-title .am-marquee-inner > span'), 'Nights');
      // #153: the explicit mark follows the song.
      assert.equal(await page.isVisible('#am-nowplaying .am-explicit'), false, 'no mark on a clean song');
      await page.evaluate(() => { const i = Spicetify.Player.data.item; i.isExplicit = true; i.uri = 'spotify:track:1e'; window.__firePlayer('songchange'); });
      await page.waitForSelector('#am-nowplaying .am-explicit', { state: 'visible' });
      await page.evaluate(() => { const i = Spicetify.Player.data.item; delete i.isExplicit; i.uri = 'spotify:track:1'; window.__firePlayer('songchange'); });
      await page.waitForSelector('#am-nowplaying .am-explicit', { state: 'hidden' });
      // #153: compact puts the small cover beside the title and gives the big cover's room to the lyrics; Plain has no artwork to shrink.
      const npLook = () => page.evaluate(() => { const box = s => document.querySelector('#am-nowplaying ' + s).getBoundingClientRect(); return { compact: document.body.classList.contains('am-np-compact'), art: box('.am-np-art').height, thumb: box('.am-np-thumb').width, lyrics: box('.am-np-lyrics').height }; });
      const npLarge = await npLook();
      assert.deepEqual([npLarge.compact, npLarge.art > 100, npLarge.thumb], [false, true, 0]);
      await pick('npArtSize', 'Küçük');
      await page.waitForFunction(() => document.body.classList.contains('am-np-compact'));
      const npSmall = await npLook();
      assert.deepEqual([npSmall.art, npSmall.thumb, npSmall.lyrics > npLarge.lyrics + npLarge.art / 2], [0, 50, true], JSON.stringify([npLarge, npSmall]));
      await pick('npBg', 'Sade');
      assert.equal((await npLook()).compact, false, 'Plain has no artwork to shrink');
      await pick('npBg', 'Spicy Lyrics');
      // #153: blended runs the cover to the pane's edges and fades it; only over the cover's own colours.
      await pick('npArtSize', 'Kenara eriyen');
      await page.waitForFunction(() => document.body.classList.contains('am-np-blend'));
      assert.deepEqual(await page.evaluate(() => { const pane = document.getElementById('am-nowplaying').getBoundingClientRect(), art = document.querySelector('#am-nowplaying .am-np-art'), box = art.getBoundingClientRect(), cover = getComputedStyle(art.querySelector('.am-np-cover'));
        return [box.left === pane.left, box.top === pane.top, box.width === pane.width, cover.borderTopLeftRadius, getComputedStyle(art).webkitMaskImage.startsWith('linear-gradient'), document.querySelector('#am-nowplaying .am-np-meta').getBoundingClientRect().top < box.bottom]; }), [true, true, true, '0px', true, true]);
      await pick('npBg', 'Cam');
      assert.equal(await page.evaluate(() => document.body.classList.contains('am-np-blend')), false, 'not over glass');
      await pick('npBg', 'Spicy Lyrics');
      await pick('npArtSize', 'Büyük');
      assert.equal((await npLook()).compact, false);
      assert.equal(await page.evaluate(() => document.body.classList.contains('am-np-blend')), false);
      assert.ok(await page.isVisible('#am-player .am-transport'), 'the floating player keeps its controls');
      assert.equal(await page.locator('#am-nowplaying .am-transport').count(), 0, 'no second set of transport controls');
      assert.equal(await page.locator('#am-nowplaying .am-np-lyrics-toggle').count(), 0, 'no lyrics button in the pane');
      await page.waitForSelector('#am-nowplaying .am-np-line.am-current');
      assert.equal(await page.textContent('#am-nowplaying .am-np-line.am-current'), 'No, you can\'t make everybody equal');
      assert.ok(await page.evaluate(() => window.__cosmos.some(u => u.includes('spclient.wg.spotify.com/color-lyrics/v2/track/1?'))));
      // A line plays from where it is clicked.
      await page.click('#am-nowplaying .am-np-line >> nth=3');
      assert.equal(await page.evaluate(() => window.__mockState.progress), 90000);
      // The button turns it off again; the lyrics button is untouched.
      assert.deepEqual(await page.evaluate(() => { const b = document.querySelector('#am-player .am-np-toggle'); return [b.getAttribute('aria-pressed'), b.title]; }), ['true', 'Şimdi Çalan\'ı gizle']);
      await page.click('#am-player .am-np-toggle');
      // It slides out, then goes.
      await page.waitForFunction(() => document.getElementById('am-nowplaying').hidden && !document.body.classList.contains('am-np-open'));
      assert.equal(await page.getAttribute('#am-player .am-np-toggle', 'aria-pressed'), 'false');
      await page.waitForFunction(() => JSON.parse(localStorage.getItem('mcloud:settings')).nowPlaying === 'off');
      assert.equal(await page.getAttribute('#am-lyrics-toggle', 'aria-label'), 'Spicy Lyrics sözlerini aç / kapat');
      await page.click('#am-player .am-np-toggle');
      assert.ok(await page.isVisible('#am-nowplaying'));

      // Full screen without Spicy Lyrics: the pane fills the window, artwork left and lyrics right, the floating player
      // over it; lyrics kept for full screen only show there. Esc or the button again brings the card back as it was.
      await pick('npLyricsPlace', 'Yalnız tam ekranda');
      assert.ok(!(await page.isVisible('#am-nowplaying .am-np-lyrics')) && await page.isVisible('#am-nowplaying .am-np-art'));
      // #182: the artwork stays at the top, the title and buttons sit at the pane's bottom (iOS), in both layouts.
      // Measured once the pane has come to rest (it slides on a mode change; a measure mid-way read it out of place).
      const npEnds = async () => { await page.waitForFunction(() => !document.getElementById('am-nowplaying').getAnimations({ subtree: true }).length); await page.waitForTimeout(100);
        return page.evaluate(() => { const box = s => document.querySelector(s).getBoundingClientRect(), np = box('#am-nowplaying'), cover = box('#am-nowplaying .am-np-cover'), meta = box('#am-nowplaying .am-np-meta'), last = box('#am-nowplaying .am-np-actions');
          return { top: Math.round(cover.top - np.top), gap: Math.round(meta.top - cover.bottom), bottom: Math.round(np.bottom - last.bottom) }; }); };
      for (const layout of ['Yüzen kart', 'Kenarda']) {
        await pick('npLayout', layout);
        const ends = await npEnds();
        assert.ok(ends.top <= 50 && ends.gap > 60 && ends.bottom <= 30, layout + ' ' + JSON.stringify(ends));
      }
      await pick('npLayout', 'Yüzen kart');
      assert.equal(await page.getAttribute('#am-nowplaying .am-np-fullscreen', 'title'), 'Tam ekran sözler');
      await page.evaluate(() => { window.__mockState.progress = 125000; });
      await page.click('#am-nowplaying .am-np-fullscreen');
      const full = await rect('#am-nowplaying');
      assert.ok(full.left === 0 && full.top === 0 && full.right === 1440 && full.bottom === 900, JSON.stringify(full));
      await page.waitForSelector('#am-nowplaying .am-np-line.am-current');
      assert.equal(await page.textContent('#am-nowplaying .am-np-line.am-current'), 'Every day patches the night up');
      assert.ok((await rect('#am-nowplaying .am-np-lyrics')).left > (await rect('#am-nowplaying .am-np-art')).right, 'lyrics right of the artwork');
      assert.ok(await page.evaluate(() => { const box = document.querySelector('#am-nowplaying .am-np-lyrics'), line = box.querySelector('.am-current'); return line.offsetTop >= box.scrollTop && line.offsetTop < box.scrollTop + box.clientHeight; }));
      assert.ok(await page.evaluate(() => { const r = document.querySelector('#am-player .am-play').getBoundingClientRect(); return document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)?.closest('#am-player'); }), 'the player stays on top');
      assert.deepEqual([await page.getAttribute('#am-nowplaying .am-np-fullscreen', 'aria-pressed'), await page.getAttribute('#am-nowplaying .am-np-fullscreen', 'title')], ['true', 'Tam ekrandan çık']);
      await page.keyboard.press('Escape');
      assert.ok(!(await page.evaluate(() => document.body.classList.contains('am-np-full'))) && !(await page.isVisible('#am-nowplaying .am-np-lyrics')));
      assert.deepEqual(await rect('#am-nowplaying'), pane);
      await page.click('#am-nowplaying .am-np-fullscreen');
      await page.click('#am-nowplaying .am-np-fullscreen');
      assert.ok(!(await page.evaluate(() => document.body.classList.contains('am-np-full'))));
      await pick('npLyricsPlace', 'Kapağın altında');
      // #182: lyrics under the artwork at 19-24px (1.5vw: 21.6px in this 1440px window).
      await page.waitForSelector('#am-nowplaying .am-np-line');
      assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('#am-nowplaying .am-np-line')).fontSize), '21.6px');

      // Plain (Apple Music's lyrics pane): opaque, no artwork or header, only the lyrics; paused every line is grey, playing
      // the line being sung is bright; the pane's buttons show on hover.
      await pick('npBg', 'Sade');
      await page.waitForSelector('#am-nowplaying .am-np-line.am-current');
      const plain = () => page.evaluate(() => { const np = document.getElementById('am-nowplaying'), shown = s => !!np.querySelector(s)?.getClientRects().length;
        return { bg: getComputedStyle(np).backgroundColor, art: shown('.am-np-art'), meta: shown('.am-np-meta'), lyrics: shown('.am-np-lyrics'), current: getComputedStyle(np.querySelector('.am-np-line.am-current')).opacity, other: getComputedStyle(np.querySelector('.am-np-line:not(.am-current)')).opacity }; });
      await page.evaluate(() => { window.__mockState.playing = false; window.__firePlayer('onplaypause'); });
      await page.waitForFunction(() => !document.getElementById('am-nowplaying').classList.contains('am-np-playing'));
      // The line fades over .35s; wait for it to settle (slow CI runners) rather than a fixed time.
      await page.waitForFunction(() => getComputedStyle(document.querySelector('#am-nowplaying .am-np-line.am-current')).opacity === '0.42');
      assert.deepEqual(await plain(), { bg: 'rgb(44, 44, 44)', art: false, meta: false, lyrics: true, current: '0.42', other: '0.42' });
      await page.evaluate(() => { window.__mockState.playing = true; window.__firePlayer('onplaypause'); });
      await page.waitForFunction(() => getComputedStyle(document.querySelector('#am-nowplaying .am-np-line.am-current')).opacity === '1');
      await pick('npBg', 'Kapak renkleri');

      // With Spicy Lyrics, beside the player, the full-screen button opens Spicy's page (its own button, clicked) in either
      // layout. On that page the pane stays where it was (#120) with the artwork and title but no lyrics (the page has
      // them; Plain too), and its full-screen button clicks Spicy's own. Back from the page the lyrics return.
      await page.evaluate(() => { const H = Spicetify.Platform.History, b = document.createElement('button'), f = document.createElement('button'); b.id = 'SpicyLyrics_PageButton'; f.id = 'SpicyLyrics_FullscreenButton';
        b.onclick = () => { window.__spicyClicks = (window.__spicyClicks || 0) + 1; H.push(H.location.pathname === '/SpicyLyrics' ? '/' : '/SpicyLyrics'); };
        f.onclick = () => { window.__spicyFullClicks = (window.__spicyFullClicks || 0) + 1; }; document.body.append(b, f); });
      const route = () => page.evaluate(() => Spicetify.Platform.History.location.pathname);
      const paneShown = () => page.evaluate(() => !document.getElementById('am-nowplaying').hidden && document.body.classList.contains('am-np-open'));
      const paneParts = () => page.evaluate(() => { const np = document.getElementById('am-nowplaying'), shown = s => !!np.querySelector(s)?.getClientRects().length; return [shown('.am-np-art'), shown('.am-np-meta'), shown('.am-np-lyrics')]; });
      for (const layout of ['Yüzen kart', 'Kenarda']) {
        await pick('npLayout', layout);
        const before = await rect('#am-nowplaying');
        await page.waitForFunction(() => document.querySelector('#am-nowplaying .am-np-fullscreen').title === 'Spicy Lyrics\'te aç');
        await page.click('#am-nowplaying .am-np-fullscreen');
        await page.waitForFunction(() => document.body.classList.contains('am-spicy-route'));
        assert.deepEqual([await route(), await paneShown(), await page.evaluate(() => document.body.classList.contains('am-np-full'))], ['/SpicyLyrics', true, false], layout);
        assert.deepEqual(await rect('#am-nowplaying'), before, 'the pane stays on Spicy\'s page: ' + layout);
        assert.deepEqual(await paneParts(), [true, true, false], 'no lyrics in the pane on Spicy\'s page: ' + layout);
        assert.equal(await page.evaluate(() => document.querySelector('#am-nowplaying .am-np-line')), null, 'no lyrics loaded on Spicy\'s page');
        // #182: with no lyrics there, the artwork stays at the top and the title and buttons sit at the bottom (the full-screen-only layout).
        assert.ok(await page.evaluate(() => { const np = document.getElementById('am-nowplaying'), r = s => np.querySelector(s).getBoundingClientRect(), pane = np.getBoundingClientRect();
          return r('.am-np-art').top - pane.top < 60 && pane.bottom - r('.am-np-actions').bottom < 30 && r('.am-np-actions').top - r('.am-np-meta').bottom < 30; }), 'title and buttons at the bottom on Spicy\'s page: ' + layout);
        await page.waitForFunction(() => document.querySelector('#am-nowplaying .am-np-fullscreen').title === 'Tam ekran');
        await page.click('#am-nowplaying .am-np-fullscreen');
        await page.click('#am-lyrics-toggle');
        assert.equal(await route(), '/');
        await page.waitForSelector('#am-nowplaying .am-np-line.am-current');
        assert.deepEqual(await rect('#am-nowplaying'), before, 'the pane stays as it was: ' + layout);
      }
      assert.deepEqual(await page.evaluate(() => [window.__spicyClicks, window.__spicyFullClicks]), [4, 2]);
      await pick('npBg', 'Sade');
      await page.click('#am-lyrics-toggle');
      await page.waitForFunction(() => document.body.classList.contains('am-spicy-route'));
      assert.deepEqual(await paneParts(), [true, true, false], 'Plain on Spicy\'s page: artwork and title, no lyrics');
      await page.click('#am-lyrics-toggle');
      await page.waitForSelector('#am-nowplaying .am-np-line.am-current');
      assert.deepEqual(await paneParts(), [false, false, true], 'Plain off the page: lyrics only');
      await pick('npBg', 'Kapak renkleri');
      await page.evaluate(() => document.getElementById('SpicyLyrics_FullscreenButton').remove());
      await pick('npLayout', 'Yüzen kart');

      // Spicy Lyrics as the lyrics source: Spicy's card lives in Spotify's own Now Playing view (the right column), so the
      // pane steps aside and that column takes its place and shape, the card expanded by its own button and its header
      // hidden. Without the card (the queue took the column) the pane comes back; back on Spotify the card shrinks again.
      // The mock keeps outgoing panels mounted; Spotify unmounts them, so only the current view stays here.
      const addCard = () => page.evaluate(() => { document.getElementById('SpicyLyricsNPVCard')?.remove(); const aside = [...document.querySelectorAll('.am-native-right aside[data-testid="mock-npv"]')].pop();
        document.querySelectorAll('.am-native-right aside').forEach(a => { if (a !== aside) a.parentElement.remove(); });
        aside.insertAdjacentHTML('beforeend', '<div id="SpicyLyricsNPVCard" class="Collapsed"><div class="CardHeader"><span>Lyrics</span><button id="NPVCardMaximize"></button></div><div class="CardBody"><div id="SpicyLyricsPage" class="CardMode" style="position:absolute;inset:0"></div></div></div>');
        // Spicy's "Animated Background": a canvas over the whole view.
        aside.insertAdjacentHTML('afterbegin', '<canvas class="spicy-dynamic-bg" style="position:absolute;inset:0;width:100%;height:100%;z-index:-1"></canvas>');
        // Expanded, Spicy hides the view's other sections (here the cover).
        aside.querySelector('#NPVCardMaximize').onclick = e => { window.__expandClicks = (window.__expandClicks || 0) + 1; const c = e.target.closest('#SpicyLyricsNPVCard'); c.classList.remove('Collapsed'); c.classList.toggle('Expanded'); aside.querySelector('img').hidden = c.classList.contains('Expanded'); }; });
      const paneRect = await rect('#am-nowplaying');
      await addCard();
      await pick('npLyricsSource', 'Spicy Lyrics');
      await page.waitForFunction(() => document.body.classList.contains('am-np-spicy'));
      const spicyState = () => page.evaluate(() => { const c = document.getElementById('SpicyLyricsNPVCard'), col = document.querySelector('.am-native-right'), r = col.getBoundingClientRect();
        return { pane: !document.getElementById('am-nowplaying').hidden, card: c?.className, header: !!c?.querySelector('.CardHeader').getClientRects().length,
          page: c && Math.round(c.querySelector('#SpicyLyricsPage').getBoundingClientRect().left - r.left), radius: getComputedStyle(col).borderTopLeftRadius,
          col: { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width } }; });
      // Under the artwork: the column takes the pane's place and draws the background; the pane, cleared and cut where its
      // lyrics start, keeps its artwork and title on top.
      let state = await spicyState();
      const lyricsTop = (await rect('#am-nowplaying .am-np-lyrics')).top;
      assert.deepEqual([state.pane, state.card, state.header, state.page], [true, 'Expanded', false, 0]);
      // The cut is measured by a ResizeObserver, a frame after the switch.
      await page.waitForFunction(top => Math.abs(document.getElementById('SpicyLyricsNPVCard').getBoundingClientRect().top - top) <= 1, lyricsTop);
      const asideTop = await page.evaluate(() => document.getElementById('SpicyLyricsNPVCard').getBoundingClientRect().top);
      assert.deepEqual([state.col, Math.abs(asideTop - lyricsTop) <= 1], [paneRect, true], 'one background in the pane\'s place; Spicy\'s view starts where the lyrics did');
      // #153: in compact Spicy's view moves up with them, into the big cover's room.
      await pick('npArtSize', 'Küçük');
      await page.waitForFunction(() => document.body.classList.contains('am-np-compact'));
      await page.waitForFunction(() => { const card = document.getElementById('SpicyLyricsNPVCard').getBoundingClientRect().top, lyrics = document.querySelector('#am-nowplaying .am-np-lyrics').getBoundingClientRect().top; return Math.abs(card - lyrics) <= 1; });
      assert.ok((await rect('#am-nowplaying .am-np-lyrics')).top < lyricsTop - 100, 'the lyrics start higher in compact');
      await pick('npArtSize', 'Büyük');
      await page.waitForFunction(top => Math.abs(document.getElementById('SpicyLyricsNPVCard').getBoundingClientRect().top - top) <= 1, lyricsTop);
      // #153: in a short window Large and Blended give the lyrics box the same size in another place, so only npApply's own
      // measure moves Spicy's view (with the ResizeObserver alone, Blended to Large cut the title in half).
      const fullSize = page.viewportSize();
      await page.setViewportSize({ width: 1000, height: 620 });
      const cutAt = () => page.evaluate(() => [document.querySelector('#am-nowplaying .am-np-lyrics'), document.getElementById('SpicyLyricsNPVCard')].map(e => Math.round(e.getBoundingClientRect().top)));
      await page.waitForFunction(() => { const [l, c] = [document.querySelector('#am-nowplaying .am-np-lyrics'), document.getElementById('SpicyLyricsNPVCard')].map(e => e.getBoundingClientRect().top); return Math.abs(l - c) <= 1; });
      for (const size of ['Kenara eriyen', 'Büyük']) { await pick('npArtSize', size); await page.waitForTimeout(300); const [l, c] = await cutAt(); assert.ok(Math.abs(l - c) <= 1, `Spicy's view starts where the lyrics do after ${size} in a short window (${l}, ${c})`); }
      await page.setViewportSize(fullSize);
      await page.waitForFunction(top => Math.abs(document.getElementById('SpicyLyricsNPVCard').getBoundingClientRect().top - top) <= 1, lyricsTop);
      const topAt = (x, y) => page.evaluate(([x, y]) => { const e = document.elementFromPoint(x, y); return e?.closest('.am-native-right') ? 'column' : e?.closest('#am-nowplaying') ? 'pane' : e?.tagName; }, [x, y]);
      const art = await rect('#am-nowplaying .am-np-cover');
      assert.deepEqual([await topAt(art.left + 20, art.top + 20), await topAt(state.col.left + state.col.width / 2, lyricsTop + 40)], ['pane', 'column']);
      // Spicy Lyrics' colours (the default background): Spicy's own moving background fills the whole sidebar, behind the
      // artwork too; with another background it is hidden.
      const spicyBg = () => page.evaluate(() => { const c = [...document.querySelectorAll('.am-native-right aside > .spicy-dynamic-bg')].pop(), r = c.getBoundingClientRect(); return c.getClientRects().length ? { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width } : null; });
      assert.equal(await spicyBg(), null, 'hidden with the artwork colours');
      await pick('npBg', 'Spicy Lyrics');
      assert.deepEqual(await spicyBg(), paneRect, 'Spicy\'s colours fill the sidebar');
      assert.ok(await page.evaluate(() => document.body.classList.contains('am-np-artbg')), 'the cover\'s colours stay under them');
      await pick('npBg', 'Kapak renkleri');
      // Plain: the column is the whole sidebar.
      await pick('npBg', 'Sade');
      await page.waitForFunction(() => document.getElementById('am-nowplaying').hidden);
      state = await spicyState();
      assert.deepEqual([state.pane, state.radius, state.col], [false, '18px', paneRect]);
      // #182: the queue button brings the pane back with Playing Next; Spicy's column steps aside meanwhile and returns after.
      // Each frame from the click on (the click in a frame's rAF, then that frame and the next 23): the list, the pane fully
      // shown and still, Spicy's column. The pane takes the column's place at once both ways: it slid in (npAnimate) from
      // nothing over the bare page while the column was already gone, a flicker.
      const npFrames = sel => page.evaluate(sel => new Promise(done => {
        const np = document.getElementById('am-nowplaying'), col = document.querySelector('.am-native-right'), frames = [];
        const frame = () => { const p = getComputedStyle(np), c = getComputedStyle(col);
          frames.push({ list: document.body.classList.contains('am-np-queue-open') && !!np.querySelector('.am-np-queue').getClientRects().length,
            pane: !np.hidden && p.display !== 'none' && p.opacity === '1' && p.transform === 'none', column: c.display !== 'none' && c.visibility !== 'hidden', slide: np.getAnimations().length,
            covers: [...np.querySelectorAll('.am-np-queue-next .am-np-queue-row img')].filter(i => i.complete && i.naturalWidth).length });
          if (frames.length < 24) requestAnimationFrame(frame); else done(frames); };
        requestAnimationFrame(() => { document.querySelector(sel).click(); frame(); });
      }), sel);
      const swapOk = (frames, list) => frames.every(f => (f.pane || f.column) && !f.slide) && frames.every(f => f.list === list);
      let frames = await npFrames('#am-player button[aria-label="Çalma sırası"]');
      assert.ok(swapOk(frames, true), 'Playing Next replaces Spicy\'s column in one frame: ' + JSON.stringify(frames.slice(0, 4)));
      await page.waitForFunction(() => !document.getElementById('am-nowplaying').hidden && !document.body.classList.contains('am-np-spicy') && document.body.classList.contains('am-np-queue-open'));
      assert.equal(await page.evaluate(() => document.body.classList.contains('am-panel-open')), false, 'Spotify\'s queue panel stays shut');
      frames = await npFrames('#am-player button[aria-label="Çalma sırası"]');
      assert.ok(swapOk(frames, false), 'Spicy\'s column comes back in one frame: ' + JSON.stringify(frames.slice(0, 4)));
      await page.waitForFunction(() => document.body.classList.contains('am-np-spicy') && document.getElementById('am-nowplaying').hidden && !document.body.classList.contains('am-np-queue-open'));
      assert.ok(await page.evaluate(() => { const c = document.querySelector('.am-native-right'), r = c.getBoundingClientRect(); return document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)?.closest('.am-native-right') === c; }), 'Spicy\'s column is on top');
      await pick('npLayout', 'Kenarda');
      state = await spicyState();
      assert.deepEqual([state.col.top, state.col.right, state.radius], [0, await page.evaluate(() => innerWidth), '0px'], 'docked: full height at the edge, square corners');
      assert.ok(await page.evaluate(() => [...document.querySelectorAll('.am-native-right [data-am-np-fill]')].every(n => getComputedStyle(n).borderTopLeftRadius === '0px')), 'no rounded corner inside the column');
      await pick('npLayout', 'Yüzen kart');
      await page.evaluate(() => document.querySelector('[data-testid="control-button-queue"]').click());
      const lastPanel = () => [...document.querySelectorAll('.right aside')].pop();
      await page.waitForFunction(`(${lastPanel})().getAttribute('aria-label') === 'Sıraya Ekle' && !document.getElementById('am-nowplaying').hidden && !document.body.classList.contains('am-np-spicy')`);
      await page.evaluate(`(${lastPanel})().querySelector('button[aria-label="Kapat"]').click()`);
      await page.waitForFunction(`(${lastPanel})().dataset.testid === 'mock-npv'`);
      await addCard();
      await page.waitForFunction(() => document.body.classList.contains('am-np-spicy') && document.getElementById('am-nowplaying').hidden);
      await page.waitForFunction(() => document.getElementById('SpicyLyricsNPVCard').classList.contains('Expanded'));
      // #182: instead of the player Spicy's view shows too, between the pane's artwork and title above and the player's
      // controls below: the pane is cut twice, the column pads its content to both cuts.
      const cutsMatch = () => page.waitForFunction(() => { const l = document.querySelector('#am-nowplaying .am-np-lyrics').getBoundingClientRect(), a = [...document.querySelectorAll('.am-native-right aside[data-am-np-fill]')].pop(), s = getComputedStyle(a), r = a.getBoundingClientRect();
        return Math.abs(r.top + parseFloat(s.paddingTop) - l.top) <= 1 && Math.abs(r.bottom - parseFloat(s.paddingBottom) - l.bottom) <= 1; });
      for (const bg of ['Kapak renkleri', 'Sade']) {
        await pick('npBg', bg);
        await pick('nowPlaying', 'Oynatıcı yerine');
        await page.waitForFunction(() => ['am-np-only', 'am-np-spicy', 'am-np-spicy-split'].every(c => document.body.classList.contains(c)) && !document.getElementById('am-nowplaying').hidden);
        await page.waitForFunction(() => !document.getElementById('am-nowplaying').getAnimations().length);
        await cutsMatch();
        const pane = await rect('#am-nowplaying'), lyr = await rect('#am-nowplaying .am-np-lyrics'), play = await rect('#am-nowplaying .am-play'), meta = await rect('#am-nowplaying .am-np-actions');
        assert.deepEqual([(await spicyState()).col, await topAt(lyr.left + lyr.width / 2, (lyr.top + lyr.bottom) / 2), await topAt(play.left + play.width / 2, (play.top + play.bottom) / 2), await topAt(meta.left + 8, (meta.top + meta.bottom) / 2)],
          [pane, 'column', 'pane', 'pane'], `instead of the player (${bg}): Spicy's view between the pane's top and its controls`);
        assert.ok(await page.evaluate(() => getComputedStyle(document.getElementById('am-player')).display === 'none'), 'the floating player stays hidden');
      }
      // #182: the pane's width, Narrow, Normal or Wide; Spicy's column and, docked, the page's column follow, and a change eases.
      await pick('npBg', 'Kapak renkleri');
      const widths = [];
      for (const w of ['Dar', 'Geniş', 'Normal']) {
        await pick('npWidth', w);
        const eased = await page.evaluate(() => document.body.classList.contains('am-np-resize') && document.getAnimations().some(a => a.transitionProperty === '--am-np-w'));
        await page.waitForFunction(() => !document.body.classList.contains('am-np-resize'));
        await cutsMatch();
        const pane = await rect('#am-nowplaying');assert.deepEqual((await spicyState()).col, pane, `Spicy's column follows the width (${w})`);
        widths.push([eased, Math.round(pane.width)]);
      }
      assert.ok(widths.every(([eased]) => eased) && widths[0][1] < widths[2][1] && widths[2][1] < widths[1][1], 'Narrow < Normal < Wide, eased: ' + JSON.stringify(widths));
      await pick('npLayout', 'Kenarda');
      await pick('npWidth', 'Geniş');
      await page.waitForFunction(() => !document.body.classList.contains('am-np-resize'));
      assert.deepEqual(await page.evaluate(() => [Math.round(document.getElementById('am-nowplaying').getBoundingClientRect().width), Math.round(parseFloat(getComputedStyle(document.querySelector('.am-layout')).gridTemplateColumns.split(' ').pop()))]).then(([a, b]) => a === b), true, 'docked: the page\'s column is the pane\'s width');
      await pick('npWidth', 'Normal');
      await pick('npLayout', 'Yüzen kart');
      await pick('npBg', 'Sade');
      await pick('nowPlaying', 'Oynatıcıyla');
      await page.waitForFunction(() => document.body.classList.contains('am-np-spicy') && document.getElementById('am-nowplaying').hidden);
      await pick('npLyricsSource', 'Spotify');
      state = await spicyState();
      assert.deepEqual([state.pane, state.card, await page.evaluate(() => document.body.classList.contains('am-np-spicy'))], [true, '', false], 'back on Spotify\'s lyrics');
      assert.equal(await page.evaluate(() => window.__expandClicks), 3);
      await page.evaluate(() => document.getElementById('SpicyLyricsNPVCard').remove());
      await pick('npBg', 'Kapak renkleri');
      await page.evaluate(() => document.getElementById('SpicyLyrics_PageButton').remove());
      // #182: with the pane open the queue button shows Playing Next inside it (Spicetify.Queue, delimiters left out) instead
      // of Spotify's queue panel: the small cover beside the title in the artwork's and lyrics' place. A row skips to its song.
      const queueButton = '#am-player button[aria-label="Çalma sırası"]';
      // The list shows from the click's frame on, in the pane as it was (no slide, no frame without it).
      assert.ok((await npFrames(queueButton)).every(f => f.list && f.pane && !f.slide), 'the list shows at once');
      await page.waitForSelector('#am-nowplaying .am-np-queue-row');
      assert.deepEqual(await page.evaluate(() => { const np = document.getElementById('am-nowplaying'), shown = s => !!np.querySelector(s)?.getClientRects().length;
        return [[...np.querySelectorAll('.am-np-queue-next .am-np-queue-title')].map(t => t.textContent).join(), shown('.am-np-art'), shown('.am-np-lyrics'), np.querySelector('.am-np-thumb').getBoundingClientRect().width > 0,
          document.body.classList.contains('am-panel-open'), document.querySelector('#am-player button[aria-label="Çalma sırası"]').getAttribute('aria-pressed')]; }),
        ['Pink + White,Ivy,Self Control,Solo,Godspeed', false, false, true, false, 'true']);
      await page.click('#am-nowplaying .am-np-queue-next .am-np-queue-row >> nth=1');
      assert.deepEqual(await page.evaluate(() => window.__skips.pop()), { uri: 'spotify:track:q1', uid: 'u1' });
      // #210: right-clicking a row opens that song's menu, not the pane's options; a song the user queued can be taken back.
      const rowMenu = async n => { await page.click(`#am-nowplaying .am-np-queue-next .am-np-queue-row >> nth=${n}`, { button: 'right' }); return page.locator('#am-popover .am-popover-item').allTextContents(); };
      const songMenu = ['Çalma Listesine Ekle', 'Çal', 'Sıraya Ekle', 'Katkıda Bulunanları Görüntüle', 'Sanatçıya Git', 'Albüme Git', 'Şarkı Bağlantısını Kopyala'];
      assert.deepEqual(await rowMenu(2), songMenu, 'a song from the context: its menu');
      await page.keyboard.press('Escape');
      assert.deepEqual(await rowMenu(0), [...songMenu, 'Sıradan Çıkar'], 'a queued song: its menu and Remove from Queue');
      await page.locator('#am-popover .am-popover-item', { hasText: 'Sıradan Çıkar' }).click();
      assert.deepEqual(await page.evaluate(() => window.__queueRemoves.pop()), { uri: 'spotify:track:q0', uid: 'u0' });
      assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('#am-nowplaying .am-np-queue-title')).fontWeight), '400', 'titles in regular weight');
      // #210: History (Spotify's play history, the song playing now left out) sits above Playing Next, the latest nearest it;
      // the list opens on Playing Next, and scrolling up shows it. A history row plays its song.
      await page.waitForSelector('#am-nowplaying .am-np-history .am-np-queue-row');
      const hist = () => page.evaluate(() => { const list = document.querySelector('#am-nowplaying .am-np-queue-list'), heads = [...list.querySelectorAll(':scope > .am-np-queue-head')];
        return { titles: [...list.querySelectorAll('.am-np-history .am-np-queue-title')].map(t => t.textContent).join(), heads: heads.map(h => h.textContent).join(),
          next: Math.round(heads[1].getBoundingClientRect().top - list.getBoundingClientRect().top), top: list.scrollTop }; });
      let h = await hist();
      assert.deepEqual([h.titles, h.heads, h.next], ['Super Rich Kids,An episode,Lost,Thinkin Bout You', 'Geçmiş,Sıradaki', 0], 'History above, the list on Playing Next');
      assert.ok(h.top > 0, 'History is above the view');
      await page.evaluate(() => { document.querySelector('#am-nowplaying .am-np-queue-list').scrollTop = 0; });
      await page.click('#am-nowplaying .am-np-history .am-np-queue-row >> nth=2');
      assert.equal(await page.evaluate(() => window.__playedUri), 'spotify:track:h2');
      assert.ok((await hist()).next > 0, 'scrolled up, it stays where the user left it');
      // #182: a song drags to a new place (Spotify's PlayerAPI.reorderQueue, by uid); dropped before a queued song it joins the
      // queue. The row moves at once, the list then redraws in Spotify's order. A handle shows on hover.
      const nextTitles = () => page.evaluate(() => [...document.querySelectorAll('#am-nowplaying .am-np-queue-next .am-np-queue-title')].map(t => t.textContent).join());
      await page.hover('#am-nowplaying .am-np-queue-next .am-np-queue-row >> nth=2');
      await page.waitForFunction(() => getComputedStyle(document.querySelectorAll('#am-nowplaying .am-np-queue-next .am-np-queue-grip')[2]).opacity === '1'); // the handle shows on hover
      await page.dragAndDrop('#am-nowplaying .am-np-queue-next .am-np-queue-row >> nth=2', '#am-nowplaying .am-np-queue-next .am-np-queue-row >> nth=0', { targetPosition: { x: 40, y: 4 } });
      assert.deepEqual(await page.evaluate(() => window.__queueMoves.pop()), { items: [{ uri: 'spotify:track:q2', uid: 'u2' }], place: { before: { uri: 'spotify:track:q0', uid: 'u0' } } });
      assert.equal(await nextTitles(), 'Self Control,Pink + White,Ivy,Solo,Godspeed', 'the row moves at once');
      await page.waitForFunction(() => document.querySelector('#am-nowplaying .am-np-queue-next .am-np-queue-row')?.dataset.uid === 'u2' && !document.querySelector('.am-np-queue-drop')?.isConnected);
      await page.waitForTimeout(1200);
      assert.equal(await nextTitles(), 'Self Control,Pink + White,Ivy,Solo,Godspeed', "Spotify's order after the redraw");
      await page.dragAndDrop('#am-nowplaying .am-np-queue-next .am-np-queue-row >> nth=0', '#am-nowplaying .am-np-queue-next .am-np-queue-row >> nth=4', { targetPosition: { x: 40, y: 40 } });
      assert.deepEqual((await page.evaluate(() => window.__queueMoves.pop())).place, { after: { uri: 'spotify:track:q5', uid: 'u5' } }, 'after the last song');
      assert.equal(await nextTitles(), 'Pink + White,Ivy,Solo,Godspeed,Self Control');
      await page.click(queueButton);
      await page.waitForFunction(() => !document.body.classList.contains('am-np-queue-open'));
      assert.ok(await page.isVisible('#am-nowplaying .am-np-art') && await page.isVisible('#am-nowplaying .am-np-lyrics'), 'the artwork and lyrics come back');
      assert.equal(await page.getAttribute(queueButton, 'aria-pressed'), 'false');
      // Docked, the close button sits on the big cover's corner; over the list it keeps its strip above the small cover.
      await pick('npLayout', 'Kenarda');
      // Opened again, the list has its covers in its first frame (they loaded before; they popped in a few frames late).
      assert.equal((await npFrames(queueButton))[0].covers, 5, 'the covers show with the list');
      await page.waitForSelector('#am-nowplaying .am-np-queue-row');
      assert.ok(await page.evaluate(() => document.querySelector('#am-nowplaying .am-np-close').getBoundingClientRect().bottom <= document.querySelector('#am-nowplaying .am-np-thumb').getBoundingClientRect().top), 'the × clears the small cover');
      await page.click(queueButton);
      await pick('npLayout', 'Yüzen kart');
      // npQueue 'spotify' keeps Spotify's own queue panel beside the pane, as before #182: picking it closes an open list,
      // the button then opens Spotify's panel and nothing of the list shows; back on 'pane', the list again.
      await page.click(queueButton);
      await page.waitForSelector('#am-nowplaying .am-np-queue-row');
      await pick('npQueue', 'Ayrı panel (Spotify)');
      await page.waitForFunction(() => !document.body.classList.contains('am-np-queue-open'));
      await page.click(queueButton);
      await page.waitForFunction(() => document.body.classList.contains('am-panel-open') && !document.getElementById('am-nowplaying').hidden);
      assert.deepEqual(await page.evaluate(() => [document.body.classList.contains('am-np-queue-open'), !!document.querySelector('#am-nowplaying .am-np-queue').getClientRects().length]), [false, false], 'no list in the pane');
      await page.click(queueButton);
      await page.waitForFunction(() => !document.body.classList.contains('am-panel-open'));
      await pick('npQueue', 'Panelin içinde');
      await page.click(queueButton);
      await page.waitForFunction(() => document.body.classList.contains('am-np-queue-open') && !document.body.classList.contains('am-panel-open'));
      await page.click(queueButton);
      await page.waitForFunction(() => !document.body.classList.contains('am-np-queue-open'));
      // Closing the pane closes the list with it.
      await page.click(queueButton);
      await page.click('#am-nowplaying .am-np-close');
      await page.waitForFunction(() => document.getElementById('am-nowplaying').hidden && !document.body.classList.contains('am-np-queue-open'));
      await page.click('#am-player .am-np-toggle');
      await page.waitForFunction(() => !document.getElementById('am-nowplaying').hidden);
      // The × turns the pane off, and so does the player's "…" menu.
      await page.click('#am-nowplaying .am-np-close');
      await page.waitForFunction(() => document.getElementById('am-nowplaying').hidden && !document.body.classList.contains('am-np-open'));
      await page.click('#am-player .am-np-toggle');
      await page.click('#am-player .am-more');
      await page.click('#am-popover .am-popover-item:has-text("Şimdi Çalan\'ı Gizle")');
      await page.waitForFunction(() => document.getElementById('am-nowplaying').hidden);
      await page.click('#am-player .am-np-toggle');
      assert.ok(await page.isVisible('#am-nowplaying'));

      // Sidebar only: the floating player goes, its own controls move into the pane and still work.
      await pick('nowPlaying', 'Oynatıcı yerine');
      assert.ok(!(await page.isVisible('#am-player')));
      assert.equal(await page.locator('#am-nowplaying .am-np-controls .am-transport').count(), 1);
      assert.equal(await page.locator('#am-nowplaying .am-np-controls .am-scrub .am-seek').count(), 1);
      assert.equal(await page.locator('#am-nowplaying .am-np-actions [aria-label="Çalma sırası"]').count(), 1);
      assert.ok(await page.isVisible('#am-nowplaying .am-time-elapsed'), 'the times show without hovering');
      const playing = await page.evaluate(() => window.__mockState.playing);
      await page.click('#am-nowplaying .am-transport .am-play');
      assert.equal(await page.evaluate(() => window.__mockState.playing), !playing);
      await page.click('#am-nowplaying .am-transport .am-play');
      // #182: with the lyrics only in full screen the controls sit at the bottom, and the queue button opens Playing Next in the pane.
      await pick('npLyricsPlace', 'Yalnız tam ekranda');
      const onlyEnds = await npEnds();
      assert.ok(onlyEnds.top <= 50 && onlyEnds.gap > 20 && onlyEnds.bottom <= 30, JSON.stringify(onlyEnds));
      await page.click('#am-nowplaying .am-np-actions [aria-label="Çalma sırası"]');
      await page.waitForFunction(() => document.body.classList.contains('am-np-queue-open') && !document.body.classList.contains('am-panel-open'));
      assert.ok(await page.isVisible('#am-nowplaying .am-np-queue-row') && await page.isVisible('#am-nowplaying .am-np-controls .am-transport'), 'the list above the controls');
      await page.click('#am-nowplaying .am-np-actions [aria-label="Çalma sırası"]');
      await page.waitForFunction(() => !document.body.classList.contains('am-np-queue-open'));
      await pick('npLyricsPlace', 'Kapağın altında');
      await pick('npLayout', 'Kenarda');
      // The pane slides into place (npAnimate); measure where it lands, not a frame of the slide (a slow renderer
      // was still mid-way when the rect was read).
      await page.waitForFunction(() => !document.getElementById('am-nowplaying').getAnimations().length);
      const docked = await rect('#am-nowplaying');
      assert.ok(docked.top === 0 && docked.right === 1440, JSON.stringify(docked));

      // Spotify Canvas: Spotify's Chromium cannot decode the clip (H.264), so the pane shows the frames of the clip Spotify's own
      // (hidden) Now Playing view plays, through captureStream(), and requests nothing itself.
      await page.evaluate(() => {
        const c = document.createElement('canvas'); c.width = 90; c.height = 160; const x = c.getContext('2d');
        window.__canvasTimer = setInterval(() => { x.fillStyle = `hsl(${Date.now() / 10 % 360} 70% 50%)`; x.fillRect(0, 0, 90, 160); }, 50);
        const v = document.createElement('video'); v.id = 'mock-canvas'; v.muted = true; v.srcObject = c.captureStream(20); v.play().catch(() => {});
        document.querySelector('[data-testid="mock-npv"]').append(v); window.__mockState.playing = true;
      });
      await pick('npArt', 'Spotify Canvas');
      // The frames are shared (srcObject); the clip shows once it plays, which headless Chrome may delay.
      await page.waitForFunction(() => document.querySelector('#am-nowplaying .am-np-bleed').srcObject instanceof MediaStream && document.getElementById('am-nowplaying').classList.contains('am-np-bleed-canvas'), null, { timeout: 10000 });
      assert.ok(!requests.some(u => u.includes('canvaz')), requests.join());
      // #182: with Spicy Lyrics' card under the artwork the pane is cut where the lyrics start, so the clip plays inside the
      // cover (it showed the still cover there before); back on Spotify's lyrics it runs behind the pane's top again.
      await page.evaluate(() => document.getElementById('mock-canvas').closest('aside').insertAdjacentHTML('beforeend', '<div id="SpicyLyricsNPVCard" class="Expanded"><div class="CardHeader"><button id="NPVCardMaximize"></button></div></div><button id="SpicyLyrics_PageButton"></button>'));
      await pick('npLyricsSource', 'Spicy Lyrics');
      await page.waitForFunction(() => { const np = document.getElementById('am-nowplaying'); return document.body.classList.contains('am-np-spicy-split') && np.querySelector('.am-np-motion').srcObject instanceof MediaStream && !np.querySelector('.am-np-bleed').srcObject && !np.classList.contains('am-np-bleed-canvas'); }, null, { timeout: 10000 });
      await pick('npLyricsSource', 'Spotify');
      await page.evaluate(() => ['SpicyLyricsNPVCard', 'SpicyLyrics_PageButton'].forEach(id => document.getElementById(id).remove()));
      await page.waitForFunction(() => { const np = document.getElementById('am-nowplaying'); return np.querySelector('.am-np-bleed').srcObject instanceof MediaStream && !np.querySelector('.am-np-motion').srcObject; }, null, { timeout: 10000 });
      // A track without Canvas: the still cover.
      await page.evaluate(() => { delete Spicetify.Player.data.item.metadata['canvas.url']; });
      await page.evaluate(() => window.__firePlayer('songchange'));
      await page.waitForFunction(() => !document.querySelector('#am-nowplaying .am-np-bleed').srcObject);
      await page.evaluate(() => { Spicetify.Player.data.item.metadata['canvas.url'] = 'https://canvaz.scdn.co/upload/mock/video/nights.cnvs.mp4'; clearInterval(window.__canvasTimer); document.getElementById('mock-canvas').remove(); });

      // Video podcasts: Spotify plays the episode's video in its hidden Now Playing view; the pane shows its frames in the
      // cover's place at 16:9 (whatever the artwork option), Spicy's card (no lyrics, and it hides that video) stays out, and
      // the artwork's click opens the video over the window (#am-video), Esc closes it.
      await page.evaluate(() => {
        window.__songItem = Spicetify.Player.data.item;
        Spicetify.Player.data.item = { uri: 'spotify:episode:1', type: 'episode', mediaType: 'mixed', name: 'Episode', images: window.__songItem.images, metadata: { title: 'Episode', artist_name: 'Show', 'media.type': 'mixed' } };
        const c = document.createElement('canvas'); c.width = 160; c.height = 90; const x = c.getContext('2d');
        window.__videoTimer = setInterval(() => { x.fillStyle = `hsl(${Date.now() / 10 % 360} 70% 50%)`; x.fillRect(0, 0, 160, 90); }, 50);
        const v = document.createElement('video'); v.id = 'mock-episode'; v.muted = true; v.srcObject = c.captureStream(20); v.play().catch(() => {});
        const npv = document.querySelector('[data-testid="mock-npv"]'); npv.append(v);
        npv.insertAdjacentHTML('beforeend', '<div id="SpicyLyricsNPVCard" class="Expanded"><div class="CardHeader"><button id="NPVCardMaximize"></button></div></div><button id="SpicyLyrics_PageButton"></button>');
        window.__firePlayer('songchange');
      });
      await pick('npLyricsSource', 'Spicy Lyrics');
      await page.waitForFunction(() => { const np = document.getElementById('am-nowplaying'); return np.classList.contains('am-np-video') && np.querySelector('.am-np-motion').srcObject instanceof MediaStream && !np.querySelector('.am-np-bleed').srcObject; }, null, { timeout: 10000 });
      assert.ok(!(await page.evaluate(() => document.body.classList.contains('am-np-spicy'))), 'Spicy\'s card does not take a video podcast\'s pane');
      const videoBox = await rect('#am-nowplaying .am-np-cover');
      assert.ok(Math.abs(videoBox.width / (videoBox.bottom - videoBox.top) - 16 / 9) < .03, JSON.stringify(videoBox));
      await page.click('#am-nowplaying .am-np-cover');
      await page.waitForFunction(() => { const v = document.getElementById('am-video'); return !v.hidden && v.querySelector('video').srcObject instanceof MediaStream; }, null, { timeout: 10000 });
      const videoView = await rect('#am-video');
      assert.ok(videoView.width === 1440 && videoView.top === 0, JSON.stringify(videoView));
      // The view names the episode and its show; its buttons fade once the pointer rests while it plays.
      assert.deepEqual(await page.evaluate(() => ['.am-video-title', '.am-video-show'].map(s => document.querySelector('#am-video ' + s).textContent)), ['Episode', 'Show']);
      await page.mouse.move(700, 400);
      await page.waitForFunction(() => document.body.classList.contains('am-video-idle'), null, { timeout: 5000 });
      await page.mouse.move(720, 420);
      assert.ok(!(await page.evaluate(() => document.body.classList.contains('am-video-idle'))), 'a pointer move wakes the view');
      await page.keyboard.press('Escape');
      await page.waitForFunction(() => document.getElementById('am-video').hidden && !document.querySelector('#am-video video').srcObject);
      // An episode's lyrics are its transcript, with the speaker's name; the player trades shuffle/back/next/repeat for
      // 15 s back, 30 s forward and the speed.
      await page.waitForFunction(() => { const np = document.getElementById('am-nowplaying'); return np.classList.contains('am-np-transcript') && np.querySelector('.am-np-speaker')?.textContent === 'Speaker 1' && np.querySelectorAll('.am-np-lyrics .am-np-line').length === 2; });
      await page.waitForFunction(() => document.body.classList.contains('am-episode'));
      // (The pane may hold the player's controls here, so they are looked for anywhere; display, as the pane can be hidden.)
      assert.deepEqual(await page.evaluate(() => ['.am-transport [data-am-button="shuffle"]', '.am-transport [data-am-button="next"]', '.am-transport .am-skip', 'button.am-speed'].map(s => getComputedStyle(document.querySelector(s)).display !== 'none')), [false, false, true, true]);
      await page.evaluate(() => { window.__skipBy = []; document.querySelectorAll('.am-transport .am-skip').forEach(b => b.click()); });
      assert.deepEqual(await page.evaluate(() => window.__skipBy), [-15000, 30000]);
      await page.evaluate(() => document.querySelector('button.am-speed').click());
      await page.click('#am-popover .am-popover-item:has-text("1,5×")');
      await page.waitForFunction(() => window.__speed === 1.5 && document.querySelector('button.am-speed').textContent === '1,5×');
      await page.evaluate(() => Spicetify.Platform.PlayerAPI.setSpeed(1));
      await pick('npLyricsSource', 'Spotify');
      await page.evaluate(() => { Spicetify.Player.data.item = window.__songItem; clearInterval(window.__videoTimer); ['mock-episode', 'SpicyLyricsNPVCard', 'SpicyLyrics_PageButton'].forEach(id => document.getElementById(id).remove()); window.__firePlayer('songchange'); });
      await page.waitForFunction(() => !document.getElementById('am-nowplaying').classList.contains('am-np-video'));

      // Apple's motion artwork is H.264 (or HEVC): offered only where the browser plays it (Spotify's Chromium does not).
      const h264 = await page.evaluate(() => !!document.createElement('video').canPlayType('video/mp4; codecs="avc1.64001f"'));
      const appleItems = await page.evaluate(() => {
        if (!document.getElementById('am-settings')) window.__menuItems.find(i => i.name === 'mcloud Ayarları').onClick();
        [...document.querySelectorAll('#am-settings .am-settings-tab')].find(t => t.textContent === 'Şimdi Çalan').click();
        const c = document.querySelector('#am-settings [data-key="npArt"] .am-settings-control'); c.click();
        const n = [...document.querySelectorAll('#am-popover .am-popover-item')].filter(o => o.textContent.includes('Apple Music')).length;
        c.click(); document.querySelector('#am-settings .am-settings-close').click(); return n;
      });
      assert.equal(appleItems, h264 ? 2 : 0);
      if (h264) {
        // Tagged lookup, the H.264 variant nearest the pane, the variant's MP4.
        await pick('npArt', 'Apple Music (kare)');
        await page.waitForFunction(() => JSON.parse(localStorage.getItem('mcloud:motion') || '{}')['spotify:album:0']?.url);
        const lookup = new URL(requests.find(u => u.includes('m8tec')));
        assert.deepEqual([lookup.searchParams.get('artist'), lookup.searchParams.get('album')], ['Frank Ocean', 'Blonde']);
        assert.match(lookup.searchParams.get('client'), /^mcloud-spicetify\/\d/);
        assert.ok(!requests.some(u => u.includes('hevc')), 'HEVC variants are skipped');
        for (let i = 0; i < 50 && !requests.some(u => u.endsWith('/a/v/clip-.mp4')); i++) await page.waitForTimeout(100);
        assert.ok(requests.some(u => u.endsWith('/a/v/clip-.mp4')), requests.join());
        await page.waitForFunction(() => !document.querySelector('#am-nowplaying .am-np-motion').getAttribute('src'));
      }
    } finally {
      page.off('request', onRequest);
      await page.unrouteAll({ behavior: 'ignoreErrors' });
      // The rows below the first show only while the pane is on; a failure above may have left it off.
      for (const [key, value] of [['nowPlaying', 'Oynatıcıyla'], ['npArt', 'Kapalı (sabit kapak)'], ['npLayout', 'Yüzen kart'], ['nowPlaying', 'Kapalı']]) await pick(key, value).catch(() => {});
    }
    // Back off: the controls are home in the floating player, the pane is gone.
    assert.ok(await page.isVisible('#am-player .am-transport'));
    assert.equal(await page.locator('#am-player .am-player-track > .am-scrub .am-seek').count(), 1);
    assert.equal(await page.locator('#am-player .am-player-extras > .am-volume-wrap:last-child').count(), 1);
    await page.waitForFunction(() => document.getElementById('am-nowplaying').hidden && !document.body.classList.contains('am-np-only'), null, { timeout: 3000 }).catch(() => {});
    assert.ok(await page.evaluate(() => document.getElementById('am-nowplaying').hidden && !document.body.classList.contains('am-np-only')));
    assert.equal(await page.getAttribute('#am-lyrics-toggle', 'aria-label'), 'Spicy Lyrics sözlerini aç / kapat', 'off again: the lyrics button drives Spicy Lyrics');
  });

  await check('podcast pages: Apple Podcasts\' layout, a Latest Episode pill on a show, Spotify\'s with podcastStyle', async () => {
    const settings = settingsOf(page);
    await page.evaluate(() => { document.querySelector('.am-native-main .main-view-container__scroll-node-child, .am-native-main').insertAdjacentHTML('afterbegin', '<div id="mock-show-bar" data-testid="action-bar-row"><button data-encore-id="buttonSecondary">Follow</button></div>'); window.__playedUri = null; Spicetify.Platform.History.push('/show/abc'); });
    await page.waitForFunction(() => document.querySelector('#mock-show-bar > .am-podcast-play:first-child')?.textContent === 'Son Bölüm' && document.body.matches('.am-podcast-page.am-show-page:not(.am-episode-page)'));
    await page.evaluate(() => document.querySelector('#mock-show-bar .am-podcast-play').click());
    assert.equal(await page.evaluate(() => window.__playedUri), 'spotify:episode:latest');
    // Spotify 1.3.9's show header: the colour under a hashed class, an empty first column (the sticky title's sentinel, so
    // it stays rendered) and the artwork; and episode rows with and without the explicit mark.
    assert.deepEqual(await page.evaluate(() => {
      const row = mark => `<li><hr><div data-testid="episode-0"><div data-encore-id="listRow"><div></div><div><div><a data-encore-id="listRowTitle">Title</a></div></div><div><div><p data-encore-id="listRowDetails">About</p><div>${mark}<div><p>Dec 9</p><p>1 hr 57 min</p></div></div></div></div><div><div></div></div></div></div></li>`;
      document.getElementById('mock-show-bar').insertAdjacentHTML('beforebegin', `<section id="mock-show"><div data-testid="entity-header" style="display:flex"><div id="mock-wash" style="--background-base:#003d00;position:absolute;inset:0"></div><div class="main-entityHeader-contentWrapper" style="display:flex"><div id="mock-sentinel"></div><button class="main-entityHeader-imageContainer"></button></div></div><ul style="width:600px;margin:0;padding:0;list-style:none">${row('')}${row('<div><span data-encore-id="tagIcon" style="width:12px"></span></div>')}</ul></section>`);
      const $ = s => document.querySelector('#mock-show ' + s), x = n => n.getBoundingClientRect().x, left = x($('.main-entityHeader-contentWrapper')), rows = [...document.querySelectorAll('#mock-show li')];
      const out = [getComputedStyle($('#mock-wash')).display, getComputedStyle($('#mock-sentinel')).display, x($('.main-entityHeader-imageContainer')) - left, ...rows.map(r => Math.round(x([...r.querySelectorAll('p')].find(p => p.textContent === 'Dec 9')) - x(r.querySelector('hr')) + parseFloat(getComputedStyle(r.querySelector('hr')).marginLeft)))];
      document.getElementById('mock-show').remove();
      return out;
    }), ['none', 'block', 0, 0, 18]);
    await settings.pick('podcastStyle', 'Spotify');
    assert.deepEqual(await page.evaluate(() => [document.body.matches('.am-podcast-page, .am-show-page'), !!document.querySelector('.am-podcast-play')]), [false, false]);
    await settings.pick('podcastStyle', 'Apple Podcasts');
    await page.evaluate(() => Spicetify.Platform.History.push('/episode/1'));
    await page.waitForFunction(() => document.body.matches('.am-podcast-page.am-episode-page:not(.am-show-page)') && !document.querySelector('.am-podcast-play'));
    await page.evaluate(() => { Spicetify.Platform.History.push('/'); document.getElementById('mock-show-bar').remove(); });
    await page.waitForFunction(() => !document.body.classList.contains('am-podcast-page'));
  });

  await check('the search field\'s live results draw over the Now Playing pane, which stays over the page (#181)', async () => {
    await page.setViewportSize({ width: 1100, height: 800 }); // narrow enough for the results to reach the pane
    await page.click('#am-player .am-np-toggle');
    await page.waitForFunction(() => !document.getElementById('am-nowplaying').hidden && !document.querySelector('#am-nowplaying').getAnimations().length);
    try {
      await page.fill('#global-nav-bar input', 'sena');
      await page.waitForSelector('#search-dropdown [role="row"]');
      assert.deepEqual(await page.evaluate(() => {
        const d = document.querySelector('#search-dropdown > :first-child').getBoundingClientRect(), p = document.getElementById('am-nowplaying').getBoundingClientRect();
        const x = (Math.max(d.left, p.left) + Math.min(d.right, p.right)) / 2, y = (Math.max(d.top, p.top) + Math.min(d.bottom, p.bottom)) / 2;
        return [x > Math.max(d.left, p.left) && y > Math.max(d.top, p.top), !!document.elementFromPoint(x, y)?.closest('#search-dropdown'), getComputedStyle(document.getElementById('main')).zIndex];
      }), [true, true, 'auto']);
      await page.mouse.click(700, 500);
      await page.waitForFunction(() => !document.getElementById('search-dropdown'));
      // Closed, #main isolates again and the pane is back over the page.
      assert.deepEqual(await page.evaluate(() => { const p = document.getElementById('am-nowplaying').getBoundingClientRect(); return [getComputedStyle(document.getElementById('main')).isolation, !!document.elementFromPoint(p.left + p.width / 2, p.top + p.height / 2)?.closest('#am-nowplaying')]; }), ['isolate', true]);
    } finally {
      await page.click('#am-player .am-np-toggle');
      await page.waitForFunction(() => document.getElementById('am-nowplaying').hidden, null, { timeout: 3000 }).catch(() => {});
      await page.setViewportSize({ width: 1440, height: 900 });
    }
  });

  await check('English when Spotify is not in Turkish; the menu switches the language and reloads', async () => {
    const english = await browser.newPage({ viewport: { width: 1440, height: 900 } }), englishErrors = [];
    english.on('pageerror', e => englishErrors.push(e.message));
    try {
      await english.goto(pathToFileURL(path.join(here, 'preview.html')).href + '?locale=en');
      await english.waitForSelector('body.am-ready #am-sidebar');
      assert.deepEqual((await english.locator('#am-sidebar .am-nav-row').allTextContents()).slice(0, 2), ['Search', 'Home']);
      assert.equal(await english.getAttribute('#am-player .am-play', 'aria-label'), 'Pause');
      assert.equal(await english.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--am-t-play')), '"Play"');
      assert.deepEqual(await english.evaluate(() => window.__menuItems.map(i => i.name)), ['mcloud Settings']);
      const englishSettings = settingsOf(english);
      assert.equal(await englishSettings.state('lang'), 'Same as Spotify');
      assert.deepEqual(await english.locator('#am-settings .am-settings-tab').allTextContents(), ['General', 'Sidebar', 'Player', 'Now Playing', 'Home & Search', 'Albums & Playlists', 'What’s New']);
      await Promise.all([english.waitForEvent('load'), englishSettings.pick('lang', 'Türkçe', true)]);
      await english.waitForSelector('body.am-ready #am-sidebar');
      assert.equal(await english.textContent('#am-sidebar .am-nav-row >> nth=1'), 'Ana Sayfa');
      assert.equal(JSON.parse(await english.evaluate(() => localStorage.getItem('mcloud:settings'))).lang, 'tr');
      assert.deepEqual(englishErrors, []);
    } finally { await english.close(); }
  });

  await check('a song preview covers the Now Playing pane, the player stays over it (#195)', async () => {
    await page.click('#am-player .am-np-toggle');
    await page.waitForFunction(() => !document.getElementById('am-nowplaying').hidden && !document.querySelector('#am-nowplaying').getAnimations().length);
    try {
      await page.evaluate(() => document.querySelector('.Root').insertAdjacentHTML('beforeend', `<div id="mock-feed-np" role="presentation" style="position:absolute;inset:0;display:flex;justify-content:center;align-items:center;z-index:6">
        <div data-testid="watch-feed-view" style="--aspect-ratio:16 / 10;position:relative;aspect-ratio:var(--aspect-ratio)"><button data-testid="watch-feed-close-button" aria-label="Close" style="position:absolute;top:0;right:0">x</button></div></div>`));
      await page.waitForFunction(() => document.body.classList.contains('am-preview-open'));
      assert.deepEqual(await page.evaluate(() => {
        const v = document.querySelector('#mock-feed-np [data-testid="watch-feed-view"]').getBoundingClientRect(), p = document.getElementById('am-nowplaying').getBoundingClientRect(), c = document.querySelector('#mock-feed-np [data-testid="watch-feed-close-button"]').getBoundingClientRect();
        const at = (x, y) => document.elementFromPoint(x, y), pl = document.getElementById('am-player').getBoundingClientRect();
        return [v.right > p.left, !!at((p.left + v.right) / 2, p.top + 100)?.closest('#mock-feed-np'), !!at(c.left + c.width / 2, c.top + c.height / 2)?.closest('[data-testid="watch-feed-close-button"]'),
          !!at(pl.left + pl.width / 2, pl.top + pl.height / 2)?.closest('#am-player'), getComputedStyle(document.getElementById('main')).zIndex];
      }), [true, true, true, true, 'auto'], 'the card and its close button over the pane, the player over the overlay');
      await page.evaluate(() => document.getElementById('mock-feed-np').remove());
      await page.waitForFunction(() => !document.body.classList.contains('am-preview-open'));
      // Closed, #main isolates again and the pane is back over the page.
      assert.deepEqual(await page.evaluate(() => { const p = document.getElementById('am-nowplaying').getBoundingClientRect(); return [getComputedStyle(document.getElementById('main')).isolation, !!document.elementFromPoint(p.left + p.width / 2, p.top + p.height / 2)?.closest('#am-nowplaying')]; }), ['isolate', true]);
    } finally {
      await page.evaluate(() => document.getElementById('mock-feed-np')?.remove());
      await page.click('#am-player .am-np-toggle');
      await page.waitForFunction(() => document.getElementById('am-nowplaying').hidden, null, { timeout: 3000 }).catch(() => {});
    }
  });

  await check('Spicetify without its webpack bindings (2.46.2 cold start): the player, CosmosAsync and Spotify labels still work', async () => {
    const bare = await browser.newPage({ viewport: { width: 1440, height: 900 } }), bareErrors = [];
    bare.on('pageerror', e => bareErrors.push(e.message));
    try {
      await bare.goto(pathToFileURL(path.join(here, 'preview.html')).href + '?spicetify=nobindings');
      await bare.waitForSelector('body.am-ready #am-sidebar');
      // The theme gives Spicetify the two getters its bindings add; Spicetify's own loops then set Player.data and CosmosAsync.
      assert.deepEqual(await bare.evaluate(() => window.__amSpicetifyRepairs), ['Player.origin', 'GraphQL.Request']);
      assert.equal(await bare.evaluate(() => Spicetify.Player.origin === Spicetify.Platform.PlayerAPI && Spicetify.GraphQL.Request === Spicetify.Platform.GraphQLLoader), true);
      await bare.waitForFunction(() => Spicetify.Player.data?.item && Spicetify.CosmosAsync?.get);
      await bare.waitForFunction(() => document.querySelector('#am-player')?.textContent.includes('Nights'));
      // Language from Platform.Session, Spotify's labels from Platform.Translations (Spicetify.Locale's own dictionary).
      assert.equal(await bare.textContent('#am-sidebar .am-nav-row >> nth=1'), 'Ana Sayfa');
      assert.match(await bare.$eval('#am-star-style', e => e.textContent), /Kitaplığına Kaydet/);
      assert.deepEqual(bareErrors, []);
    } finally { await bare.close(); }
  });

  await check('Marketplace installs move to GitHub Pages, and a stamped theme.js loads its own commit\'s CSS', async () => {
    // A local copy (the preview) has no Marketplace and no stamp: nothing is written or fetched.
    assert.deepEqual(await page.evaluate(async () => [await __amPages.migration, await __amPages.css]), ['not-active', 'unstamped']);
    const sha = 'a'.repeat(40), REPO = 'mcloudHQ/mcloud', OLD_REPO = 'bulutakbulutt/mcloud', PAGES = 'https://mcloudhq.github.io/mcloud/';
    const source = fs.readFileSync(path.join(here, '..', 'theme.js'), 'utf8');
    const stamped = source.replace("const BUILD = 'dev'", `const BUILD = '${sha}'`);
    assert.notEqual(stamped, source, 'theme.js keeps the BUILD the Pages deploy stamps');
    const ctx = await browser.newContext(), fetched = [];
    try {
      const mp = await ctx.newPage();
      await mp.route('https://xpui.app.spotify.com/**', r => r.fulfill({ contentType: 'text/html', body: '<!doctype html><body></body>' }));
      await mp.route('https://cdn.jsdelivr.net/**', r => { fetched.push(r.request().url()); r.fulfill({ contentType: 'text/css', headers: { 'access-control-allow-origin': '*' }, body: '/* AppleMusicMac at the commit */' }); });
      let pagesUp = false;
      await mp.route('https://mcloudhq.github.io/**', r => r.fulfill({ status: pagesUp ? 200 : 404, headers: { 'access-control-allow-origin': '*' }, body: '' }));
      // What Marketplace 1.0.12 keeps for an install from the old manifest (Dexie db, IDB version 20, store "settings"),
      // made before the repo moved to mcloudHQ, and the CSS it injected: Pages' other build.
      const key = `marketplace:installed:${OLD_REPO}/user.css`, old = `https://cdn.jsdelivr.net/gh/${OLD_REPO}@main/theme.js`;
      const record = { manifest: { name: 'mcloud', usercss: 'user.css', include: [old] }, type: 'theme', user: 'bulutakbulutt', repo: 'mcloud', branch: 'main',
        cssURL: `https://raw.githubusercontent.com/${OLD_REPO}/main/user.css`, include: [old], schemes: { Dark: { text: 'ffffff' } }, activeScheme: 'Dark' };
      const start = async css => {
        await mp.goto('https://xpui.app.spotify.com/index.html');
        await mp.evaluate(css => { const s = document.body.appendChild(document.createElement('style')); s.className = 'marketplaceCSS marketplaceUserCSS'; s.textContent = css; }, css);
        await mp.addScriptTag({ content: stamped });
        return mp.evaluate(async () => ({ migration: await __amPages.migration, css: await __amPages.css, style: document.querySelector('style.marketplaceUserCSS').textContent }));
      };
      await mp.goto('https://xpui.app.spotify.com/index.html');
      await mp.evaluate(rows => new Promise((res, rej) => {
        const q = indexedDB.open('spicetify-marketplace', 20);
        q.onupgradeneeded = () => q.result.createObjectStore('settings', { keyPath: 'key' });
        q.onerror = () => rej(q.error);
        q.onsuccess = () => { const db = q.result, tx = db.transaction('settings', 'readwrite'); for (const r of rows) tx.objectStore('settings').put(r); tx.oncomplete = () => { db.close(); res(); }; };
      }), [{ key: 'marketplace:theme-installed', value: key }, { key, value: JSON.stringify(record) }]);
      // Pages not live yet (the owner has not enabled it): the install keeps its URLs.
      const early = await start('/* AppleMusicMac 2.8 */');
      assert.deepEqual([early.migration, early.css], ['pages-down', 'replaced']);
      pagesUp = true; fetched.length = 0;
      const first = await start(`/* mcloud build ${'b'.repeat(40)} */\n/* AppleMusicMac 2.8 */`);
      assert.equal(first.migration, 'migrated');
      assert.equal(first.css, 'replaced');
      assert.equal(first.style, `/* mcloud build ${sha} */\n/* AppleMusicMac at the commit */`);
      assert.deepEqual(fetched, [`https://cdn.jsdelivr.net/gh/${REPO}@${sha}/user.css`]);
      const stored = JSON.parse(await mp.evaluate(key => new Promise(res => { indexedDB.open('spicetify-marketplace').onsuccess = e => {
        e.target.result.transaction('settings').objectStore('settings').get(key).onsuccess = g => res(g.target.result.value); }; }), key));
      assert.deepEqual([stored.cssURL, stored.include, stored.manifest.include, stored.manifest.usercss, stored.activeScheme],
        [PAGES + 'user.css', [PAGES + 'theme.js'], [PAGES + 'theme.js'], 'user.css', 'Dark']);
      // Next start: nothing left to migrate. A CSS with no stamp (from jsDelivr) is replaced too.
      const second = await start('/* AppleMusicMac 2.8 */');
      assert.equal(second.migration, 'unchanged');
      assert.equal(second.css, 'replaced');
      assert.equal(fetched.length, 2);
      const third = await start(`/* mcloud build ${sha} */\n/* AppleMusicMac 2.8 */`);
      assert.deepEqual([third.migration, third.css, fetched.length], ['unchanged', 'match', 2]);
      // An install made after the move (Marketplace's owner casing): theme.js already from Pages, the CSS from
      // jsDelivr, which moves too.
      const newKey = 'marketplace:installed:mcloudHQ/mcloud/user.css', pagesJs = PAGES + 'theme.js';
      const newRecord = { ...record, user: 'mcloudHQ', manifest: { ...record.manifest, include: [pagesJs] }, include: [pagesJs], cssURL: `https://cdn.jsdelivr.net/gh/${REPO}@main/user.css` };
      await mp.evaluate(rows => new Promise(res => { indexedDB.open('spicetify-marketplace').onsuccess = e => { const db = e.target.result, tx = db.transaction('settings', 'readwrite');
        for (const r of rows) tx.objectStore('settings').put(r); tx.oncomplete = () => { db.close(); res(); }; }; }), [{ key: 'marketplace:theme-installed', value: newKey }, { key: newKey, value: JSON.stringify(newRecord) }]);
      assert.equal((await start(`/* mcloud build ${sha} */\n/* AppleMusicMac 2.8 */`)).migration, 'migrated');
      const moved = JSON.parse(await mp.evaluate(key => new Promise(res => { indexedDB.open('spicetify-marketplace').onsuccess = e => {
        e.target.result.transaction('settings').objectStore('settings').get(key).onsuccess = g => res(g.target.result.value); }; }), newKey));
      assert.deepEqual([moved.cssURL, moved.include], [PAGES + 'user.css', [pagesJs]]);
    } finally { await ctx.close(); }
  });

  await check('settings fallback: the mcloud submenu, drawn from the same definitions, when the window cannot open', async () => {
    const other = await browser.newPage({ viewport: { width: 1440, height: 900 } }), otherErrors = [];
    other.on('pageerror', e => otherErrors.push(e.message));
    try {
      // A Spicetify whose menu items cannot register: the submenu, as before the window.
      await other.goto(pathToFileURL(path.join(here, 'preview.html')).href + '?menu=submenu');
      await other.waitForSelector('body.am-ready #am-sidebar');
      const names = () => other.evaluate(() => window.__menus[0]?.items.map(i => i.name));
      const list = await names();
      // Every definition but the window's own, in tab order (General first); a choice gives a row per option.
      assert.equal(list[0], 'Dil: Spotify ile aynı');
      assert.ok(['Dil: Türkçe', 'Vurgu rengi: Spotify Yeşili', 'Albüm kapağı', 'Düğme: Karıştır', 'Son listeler: 20', 'Çalma listelerinde numaralar'].every(n => list.includes(n)));
      assert.ok(list.includes('Vurgu rengi: Mavi') && list.includes('Cam efekti: Eko') && list.includes('Son listeler: Yok'));
      await other.evaluate(() => window.__menus[0].items.find(i => i.name === 'Liquid Glass').onClick());
      assert.ok(await other.evaluate(() => !document.body.classList.contains('am-liquid-player') && document.body.classList.contains('am-liquid') && window.__menus[0].items.find(i => i.name === 'Liquid Glass').checked === false));
      await other.evaluate(() => window.__menus[0].items.find(i => i.name === 'Liquid Glass').onClick());
      // Saved values of settings this build does not define are kept when it saves.
      await other.evaluate(() => localStorage.setItem('mcloud:settings', JSON.stringify({ ...JSON.parse(localStorage.getItem('mcloud:settings')), futureKey: 'kept' })));
      // A window that fails to open: the entry gives way to the submenu, and a toast says where the settings went.
      await other.goto(pathToFileURL(path.join(here, 'preview.html')).href);
      await other.waitForSelector('body.am-ready #am-sidebar');
      await other.evaluate(() => { const append = document.body.append; document.body.append = () => { throw new Error('test'); }; try { window.__menuItems.find(i => i.name === 'mcloud Ayarları').onClick(); } finally { document.body.append = append; } });
      assert.deepEqual(await other.evaluate(() => [window.__menuItems.length, window.__menus.length, document.getElementById('am-settings')]), [0, 1, null]);
      assert.match(await other.textContent('.am-toasts > :last-child'), /mcloud/);
      const artwork = await other.evaluate(() => JSON.parse(localStorage.getItem('mcloud:settings')).artwork);
      await other.evaluate(() => window.__menus[0].items.find(i => i.name === 'Albüm kapağı').onClick());
      assert.deepEqual(await other.evaluate(() => { const s = JSON.parse(localStorage.getItem('mcloud:settings')); return [s.futureKey, s.artwork]; }), ['kept', !artwork]);
      assert.deepEqual(otherErrors, []);
    } finally { await other.close(); }
  });

  await check('stored Optimized mode applies its glass and motion at startup (#217)', async () => {
    // applySettings runs before defineSetting reads the rest of the saved values: Optimized must be among the first.
    const other = await browser.newPage({ viewport: { width: 1440, height: 900 } }), otherErrors = [];
    other.on('pageerror', e => otherErrors.push(e.message));
    await other.addInitScript(() => { if (!sessionStorage.getItem('am-seeded')) { sessionStorage.setItem('am-seeded', '1'); localStorage.setItem('mcloud:settings', JSON.stringify({ optimized: true })); } });
    try {
      await other.goto(pathToFileURL(path.join(here, 'preview.html')).href);
      await other.waitForSelector('body.am-ready #am-sidebar');
      assert.deepEqual(await other.evaluate(() => ['am-balanced', 'am-glass-lite', 'am-reduce-motion', 'am-solid'].map(c => document.body.classList.contains(c))), [true, true, true, false]);
      assert.deepEqual(otherErrors, []);
    } finally { await other.evaluate(() => localStorage.removeItem('mcloud:settings')).catch(() => {}); await other.close(); }
  });

  await check('stored settings: a twice-encoded value is read through, digit keys from a spread string are dropped', async () => {
    const other = await browser.newPage({ viewport: { width: 1440, height: 900 } }), otherErrors = [];
    other.on('pageerror', e => otherErrors.push(e.message));
    const before = await page.evaluate(() => localStorage.getItem('mcloud:settings'));
    const stored = () => other.evaluate(() => JSON.parse(localStorage.getItem('mcloud:settings')));
    const load = async value => {
      await other.evaluate(v => localStorage.setItem('mcloud:settings', v), value);
      await other.reload(); await other.waitForSelector('body.am-ready #am-sidebar');
      await other.evaluate(() => window.__menuItems.find(i => i.name === 'mcloud Ayarları').onClick());
      await other.click('#am-settings .am-settings-tab:has-text("Oynatıcı")');
      await other.click('#am-settings [data-key="artwork"] .am-settings-switch');
      await other.click('#am-settings .am-settings-close');
    };
    try {
      await other.goto(pathToFileURL(path.join(here, 'preview.html')).href);
      await other.waitForSelector('body.am-ready #am-sidebar');
      // Twice encoded: read through, and saved back as a plain object.
      await load(JSON.stringify(JSON.stringify({ accent: 'green', recent: 3, artwork: true, futureKey: 'kept' })));
      assert.equal(await other.evaluate(() => document.documentElement.style.getPropertyValue('--am-accent')), '#30d158');
      let s = await stored();
      assert.deepEqual([typeof s, s.accent, s.recent, s.artwork, s.futureKey], ['object', 'green', 3, false, 'kept']);
      // A string spread into the object: its digit keys go, the real ones stay.
      const junk = Object.assign({ accent: 'teal', artwork: true }, { ...'{"appearance":"light"}' });
      await load(JSON.stringify(junk));
      s = await stored();
      assert.deepEqual([Object.keys(s).filter(k => /^\d+$/.test(k)).length, s.accent, s.artwork], [0, 'teal', false]);
      // Anything but an object reads as nothing saved.
      await load('[1,2]');
      assert.equal(Array.isArray(await stored()), false);
      assert.deepEqual(otherErrors, []);
    } finally { await other.evaluate(v => localStorage.setItem('mcloud:settings', v), before); await other.close(); }
  });

  await check('Home: Apple cards with "…", mix covers redrawn from the photo their image names', async () => {
    // A 1x1 PNG for Spotify's image CDNs, which send CORS headers as these do.
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==', 'base64');
    for (const host of ['https://pickasso.spotifycdn.com/**', 'https://i.scdn.co/**'])
      await page.route(host, r => r.fulfill({ contentType: 'image/png', headers: { 'access-control-allow-origin': '*' }, body: png }));
    await page.evaluate(() => { Spicetify.GraphQL.Request = window.__graphqlRequest; });
    await page.evaluate(() => {
      const card = (name, src) => `<div data-encore-id="card" role="listitem" style="position:relative"><div class="card__on-click" style="position:absolute;inset:0" onclick="window.__cardOpened=true"></div><div style="pointer-events:none"><div class="mock-art" style="position:relative;padding-bottom:100%"><div><img style="position:absolute;inset:0;width:100%;height:100%" src="${src}"></div><div style="position:absolute;left:8px;bottom:8px;pointer-events:auto"><div><button data-encore-id="buttonPrimary"><span></span></button></div></div></div></div><a><p data-encore-id="cardTitle" style="height:0"><span><span>${name}</span></span></p></a></div>`;
      const pick = 'https://pickasso.spotifycdn.com/image/ab67c0de0000deef/dt/v1/img/';
      const s = document.createElement('section');s.id = 'mock-home';s.dataset.testid = 'component-shelf';s.style.width = '600px';
      s.innerHTML = '<div style="display:flex">' + card('Daily Mix 2', pick + 'daily/2/ab6761610000e5eb97f323784adb2a66291c0cd4/en') + card('Chill Mix', pick + 'topic/chill/0ECwFtbIWEVNwjlrfc6xoL/en')
        + card('Ginkgo Radio', pick + 'radio/track/1Czqh6tbb9gqCQpSkXsqDT/en') + card('Rebel', 'https://i.scdn.co/image/ab67616d00001e02cff4bd68d5d0dd9a0a748045') + '</div>';
      document.querySelector('.am-native-main main').prepend(s);
    });
    await page.waitForFunction(() => document.querySelectorAll('#mock-home .am-mix-ready').length === 3);
    const covers = () => page.evaluate(() => [...document.querySelectorAll('#mock-home .mock-art')].map(b => [b.dataset.amMix || '', b.dataset.amMixStyle || '', b.classList.contains('am-mix-ready')]));
    assert.deepEqual(await covers(), [['Daily Mix 2', 'band', true], ['Chill Mix', 'band', true], ['Ginkgo Radio', 'station', true], ['', '', false]]);
    // A Daily Mix names its photo in the URL; the others are looked up once, by artist and by track. Each lookup starts
    // when its image loads, and the images load in any order, so the order of the lookups is not checked.
    assert.match(await page.evaluate(() => document.querySelector('#mock-home .am-mix').style.getPropertyValue('--am-mix-photo')), /i\.scdn\.co\/image\/ab6761610000e5eb97f3/);
    assert.deepEqual((await page.evaluate(() => window.__mixRequests)).sort(), ['spotify:artist:0ECwFtbIWEVNwjlrfc6xoL', 'spotify:track:1Czqh6tbb9gqCQpSkXsqDT']);
    assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('mcloud:mix-covers')).length), 3);
    // The hidden title shows under a redrawn cover, the image under it is hidden, and the band is drawn.
    assert.deepEqual(await page.evaluate(() => { const b = document.querySelector('#mock-home .am-mix'), t = b.closest('[data-encore-id="card"]').querySelector('[data-encore-id="cardTitle"]');
      return [t.offsetHeight > 0, getComputedStyle(b.querySelector('img')).opacity, getComputedStyle(b, '::after').content]; }), [true, '0', '"Daily Mix 2"']);
    // #160: the band as Apple's Essentials (measured on Apple's originals): 31.5% tall, the name on its lower edge at
    // weight 550, the photo full width from under it with its top 13.5% hidden.
    assert.deepEqual(await page.evaluate(() => { const b = document.querySelector('#mock-home .am-mix'), w = b.getBoundingClientRect().width, a = getComputedStyle(b, '::after'), f = getComputedStyle(b, '::before');
      const r = v => Math.round(parseFloat(v) / w * 1000) / 10;
      return [r(a.bottom), r(a.paddingLeft), r(a.paddingBottom), r(a.fontSize), a.fontWeight, f.backgroundSize.split(',')[1].trim().replace(/ auto$/, ''), r(f.backgroundPositionY.split(',')[1])]; }),
      [68.5, 4.1, 1.7, 12.9, '550', '100%', 18]);
    await settingsWindow.pick('mixCovers', 'Renk geçişi (kişisel mix)');
    assert.deepEqual((await covers()).map(c => c[1]), ['gradient', 'gradient', 'gradient', '']);
    await settingsWindow.pick('mixCovers', 'Spotify');
    assert.deepEqual(await page.evaluate(() => document.querySelectorAll('#mock-home .am-mix').length), 0);
    await settingsWindow.pick('mixCovers', 'Apple Music gibi');
    await page.waitForFunction(() => document.querySelectorAll('#mock-home .am-mix-ready').length === 3);
    // "…" comes on the first hover and opens Spotify's card menu (a contextmenu on the card).
    assert.ok(await page.evaluate(() => document.body.classList.contains('am-home-apple')));
    // The pointer lands on the card's click layer over the artwork, as in Spotify.
    const art = await page.locator('#mock-home [data-encore-id="card"]:nth-child(4) img').boundingBox();
    await page.mouse.move(art.x + art.width / 2, art.y + art.height / 2);
    await page.evaluate(() => document.querySelector('#mock-home [data-encore-id="card"]:nth-child(4)').addEventListener('contextmenu', e => { window.__cardMenu = e.clientX > 0; e.preventDefault(); }));
    // A real click at the button: Spotify's card layer sits under it and must not get it.
    const more = await page.locator('#mock-home [data-encore-id="card"]:nth-child(4) .am-card-more').boundingBox();
    await page.mouse.click(more.x + more.width / 2, more.y + more.height / 2);
    assert.deepEqual(await page.evaluate(() => [window.__cardMenu, !!window.__cardOpened]), [true, false], '"…" opens the card menu, not the item');
    // A mix seen before is drawn as its image is added, before it loads; a carousel's arrows become frosted buttons.
    assert.deepEqual(await page.evaluate(async () => {
      const src = document.querySelector('#mock-home .am-mix-ready img').getAttribute('src');
      const s = document.createElement('section');s.id = 'mock-home-again';
      s.innerHTML = `<div data-encore-id="card"><div class="mock-art2"><div><img alt="" src="${src}"></div></div><div data-encore-id="cardTitle">Daily Mix 2</div></div>`
        + '<div class="mock-chevrons"><div aria-hidden="true"><svg data-encore-id="icon"></svg></div><div aria-hidden="true"><svg data-encore-id="icon"></svg></div></div>';
      document.querySelector('.am-native-main main').prepend(s);
      await Promise.resolve();
      const before = s.querySelector('.mock-art2').classList.contains('am-mix-ready');
      await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
      const arrows = [...s.querySelectorAll('.mock-chevrons > div')], st = getComputedStyle(arrows[0]);
      const out = [before, arrows.every(a => a.classList.contains('am-chevron')), st.getPropertyValue('--chevrons-button-color').trim(), st.getPropertyValue('--chevrons-button-backdrop-filter').trim()];
      s.remove();return out;
    }), [true, true, 'transparent', 'blur(21px) url(#am-search-glass)']);
    // A shelf's arrows are Apple Music's 22×40 glass capsules, on the covers' middle once the pointer comes over the shelf.
    assert.deepEqual(await page.evaluate(async () => {
      const s = document.createElement('section');s.id = 'mock-shelf-arrows';s.setAttribute('data-shelf', '');s.style.position = 'relative';
      s.innerHTML = '<div style="display:flex"><div data-encore-id="card" style="padding:0 8px;width:180px"><div><div style="width:164px;height:164px"><img alt="" style="display:block;width:164px;height:164px"></div></div><div data-encore-id="cardTitle" style="height:40px">Mix</div></div></div>'
        + '<div class="mock-chevrons" style="position:absolute;inset:0 8px;display:flex;justify-content:space-between"><div aria-hidden="true" style="position:relative"><svg data-encore-id="icon"></svg></div><div aria-hidden="true" style="position:relative"><svg data-encore-id="icon"></svg></div></div>';
      document.querySelector('.am-native-main main').prepend(s);
      await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
      s.querySelector('img').dispatchEvent(new PointerEvent('pointerover', { bubbles: true }));
      const arrow = s.querySelector('.mock-chevrons > div'), cs = getComputedStyle(arrow), img = s.querySelector('img').getBoundingClientRect(), box = arrow.getBoundingClientRect();
      const liquid = document.body.classList.contains('am-liquid'), map = document.querySelector('#am-glass-chevron feImage')?.getAttribute('href') || '';
      document.body.classList.add('am-solid');const eco = getComputedStyle(arrow).getPropertyValue('--chevrons-button-backdrop-filter').trim();document.body.classList.remove('am-solid');
      const out = [arrow.classList.contains('am-chevron'), box.width, box.height, cs.borderRadius, Math.round(box.top + box.height / 2 - (img.top + img.height / 2)), liquid && cs.getPropertyValue('--chevrons-button-backdrop-filter').trim(), map.startsWith('data:image/png'), eco];
      s.remove();return out;
    }), [true, 22, 40, '11px', 0, 'blur(10px) url(#am-glass-chevron)', true, 'none']);
    // Where Spicetify's css-map names the card (macOS), its image box is main-cardImage-imageWrapper, not the image's
    // parent inside it: the box keeps the corners and the hairline that replace Spotify's drop shadow (#109).
    assert.deepEqual(await page.evaluate(() => {
      const s = document.createElement('section');s.id = 'mock-home-named';
      s.innerHTML = '<div class="main-card-cardContainer" data-encore-id="card"><div class="main-card-imageContainer"><div class="main-cardImage-imageWrapper"><div><img alt="" class="main-cardImage-image"></div></div></div></div>';
      document.querySelector('.am-native-main main').prepend(s);
      const box = s.querySelector('.main-cardImage-imageWrapper'), inner = box.firstElementChild, out = [getComputedStyle(box).borderRadius, /inset/.test(getComputedStyle(box).boxShadow), getComputedStyle(inner).borderRadius, getComputedStyle(inner).boxShadow];
      s.remove();return out;
    }), ['8px', true, '0px', 'none']);
    // Artists and profiles stay circles, centred and without hover controls (#127): by uri, or by Spotify's circular class.
    assert.deepEqual(await page.evaluate(() => {
      const s = document.createElement('section');s.id = 'mock-home-round';
      const card = (uri, cls = '') => `<div class="main-card-cardContainer" data-encore-id="card" aria-labelledby="card-title-${uri}-0"><div class="main-card-imageContainer"><div class="main-cardImage-imageWrapper ${cls}"><div><img alt="" class="main-cardImage-image"></div></div><div><div><button data-encore-id="buttonPrimary"><span></span></button></div></div></div><div class="mock-col" style="display:flex;flex-direction:column;align-items:flex-start"><a><p data-encore-id="cardTitle">Name</p></a><div data-encore-id="cardSubtitle">Artist</div></div></div>`;
      s.innerHTML = card('spotify:artist:1') + card('spotify:user:2') + card('spotify:album:3', 'main-cardImage-circular') + card('spotify:album:4');
      document.querySelector('.am-native-main main').prepend(s);
      const out = [...s.children].map(c => [getComputedStyle(c.querySelector('.main-cardImage-imageWrapper')).borderRadius, getComputedStyle(c.querySelector('img')).borderRadius, getComputedStyle(c.querySelector('.mock-col')).alignItems, getComputedStyle(c.querySelector('[data-encore-id="cardTitle"]')).textAlign, getComputedStyle(c.querySelector('button').parentElement.parentElement).display]);
      // Without a photo: Apple's grey circle and microphone instead of Spotify's icon, here and in our library.
      const bare = document.createElement('div');bare.innerHTML = card('spotify:artist:5').replace('<img alt="" class="main-cardImage-image">', '<div class="main-card-imagePlaceholder" style="position:absolute;inset:0"><svg></svg></div>');
      s.append(bare.firstElementChild);
      const lib = document.createElement('span');lib.className = 'am-library-art am-artist-art';s.append(lib);
      const ph = s.querySelector('.main-card-imagePlaceholder'), mic = el => { const a = getComputedStyle(el, '::after'); return [a.content, /^url\("data:image\/svg\+xml/.test(a.maskImage || a.webkitMaskImage)]; };
      // Our round cards (artist page, search shelves) centre their column: a photo-less artwork still fills the card.
      const own = document.createElement('div');own.className = 'am-card am-card-round';own.dataset.uri = 'spotify:artist:9';own.style.width = '144px';
      own.innerHTML = '<button class="am-card-open" style="display:flex;flex-direction:column;width:100%;padding:0;border:0"><span class="am-card-art"><img alt=""></span><span class="am-card-name">Name</span></button>';s.append(own);
      const ownArt = own.querySelector('.am-card-art');
      out.push([getComputedStyle(ph).borderRadius, getComputedStyle(ph.querySelector('svg')).display, ...mic(ph), ...mic(lib), ownArt.getBoundingClientRect().width, ...mic(ownArt)]);
      s.remove();return out;
    }), [['50%', '50%', 'center', 'center', 'none'], ['50%', '50%', 'center', 'center', 'none'], ['50%', '50%', 'center', 'center', 'none'], ['8px', '8px', 'flex-start', 'start', 'block'], ['50%', 'none', '""', true, '""', true, 144, '""', true]]);
    // An artist whose picture is Spotify's placeholder (theme.js marks data-am-no-photo after reading it) gets the same
    // circle and microphone, on Spotify's cards and on ours; the picture itself is hidden.
    assert.deepEqual(await page.evaluate(() => {
      const s = document.createElement('section');
      s.innerHTML = '<div class="main-card-cardContainer" data-encore-id="card" aria-labelledby="card-title-spotify:artist:7-0" data-am-no-photo><div class="main-card-imageContainer"><div class="main-cardImage-imageWrapper" style="position:relative"><div><img alt="" class="main-cardImage-image"></div></div></div></div>'
        + '<div class="am-card am-card-round" data-uri="spotify:artist:8"><button class="am-card-open"><span class="am-card-art" data-am-no-photo><img alt=""></span></button></div>';
      document.querySelector('.am-native-main main').prepend(s);
      const box = s.querySelector('.main-cardImage-imageWrapper'), own = s.querySelector('.am-card-art'), mic = el => /^url\("data:image\/svg\+xml/.test(getComputedStyle(el, '::after').webkitMaskImage);
      const probe = document.createElement('i');probe.style.background = 'var(--am-art-empty)';s.append(probe);
      const out = [getComputedStyle(box).backgroundColor === getComputedStyle(probe).backgroundColor, getComputedStyle(box.querySelector('img')).opacity, mic(box), getComputedStyle(own.querySelector('img')).opacity, mic(own)];
      s.remove();return out;
    }), [true, '0', true, '0', true]);
    await settingsWindow.pick('homeShortcuts');
    assert.ok(await page.evaluate(() => document.body.classList.contains('am-home-no-shortcuts')));
    await settingsWindow.pick('homeShortcuts');
    await settingsWindow.pick('homeStyle', 'Spotify');
    assert.ok(await page.evaluate(() => !document.body.classList.contains('am-home-apple')));
    await settingsWindow.pick('homeStyle', 'Apple Music');
    await page.evaluate(() => document.getElementById('mock-home').remove());
  });

  await check('Home (#194): big "Made for you" cards and shortcuts name their mix cover; the big card\'s buttons are glass on the description', async () => {
    // Spotify's big card: no encore card or cardTitle (the name is the header's h2), and a footer that reserves four lines
    // for the description above a 48px row of buttons; its own CSS is copied here. The covers were drawn before (cache).
    const pick = 'https://pickasso.spotifycdn.com/image/ab67c0de0000deef/dt/v1/img/';
    assert.deepEqual(await page.evaluate(async pick => {
      const s = document.createElement('section');s.id = 'mock-bigcard';
      s.innerHTML = `<style>#mock-bigcard footer{--footer-height:80px;height:calc(var(--footer-height) + 8px + 48px);display:flex;flex-direction:column;justify-content:space-between;transform:translateY(56px)}#mock-bigcard footer>div:first-child{height:var(--footer-height);margin-bottom:8px;display:-webkit-box;-webkit-line-clamp:14;-webkit-box-orient:vertical;overflow:hidden;line-height:20px}#mock-bigcard footer>div:last-child{display:flex;flex:0 0 0%;height:48px;align-items:center;justify-content:space-between}</style>`
        + `<div data-encore-id="box" style="position:relative;width:456px;height:592px;display:flex;flex-direction:column;justify-content:space-between"><header><div><div class="main-cardImage-imageWrapper" style="width:96px;height:96px"><div style="position:relative;width:96px;height:96px"><img alt="" style="width:96px;height:96px" src="${pick}daily/2/ab6761610000e5eb97f323784adb2a66291c0cd4/en"></div></div></div>`
        + `<div><a href="/playlist/37i9dQZF1EQpj7X7UK8OOF"><h2 data-encore-id="text">Rock Mix</h2></a></div></header>`
        + `<footer><div><span data-encore-id="text"><a href="/playlist/37i9dQZF1EIYTvhRGazpU1">Nirvana</a> and more</span></div><div><div><button data-testid="big-card-toggle-preview-button" data-encore-id="buttonSecondary"><span><svg viewBox="0 0 16 16"></svg></span><span>Preview</span></button></div>`
        + `<div><button aria-label="More" data-encore-id="buttonTertiary"><span><svg viewBox="0 0 24 24"></svg></span></button><button aria-checked="false" data-encore-id="buttonTertiary"><span><svg viewBox="0 0 24 24"></svg></span></button><div><div><button data-encore-id="buttonPrimary"><span><span><svg viewBox="0 0 24 24"></svg></span></span></button></div></div></div></div></footer></div>`
        + `<div data-am-shortcut><div draggable="true"><a aria-hidden="true" href="/playlist/37i9dQZF1EIVtWqDHkZ7t4"><div><div class="mock-short" style="position:relative;width:48px;height:48px"><img alt="" style="width:48px;height:48px" src="${pick}topic/chill/0ECwFtbIWEVNwjlrfc6xoL/en"></div></div></a><div><div><a title="Chill Mix" href="/playlist/37i9dQZF1EIVtWqDHkZ7t4"><p>Chill Mix</p></a></div></div></div></div>`;
      document.querySelector('.am-native-main main').prepend(s);
      await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
      const art = s.querySelector('.main-cardImage-imageWrapper > div'), short = s.querySelector('.mock-short'), footer = s.querySelector('footer');
      const text = footer.firstElementChild.getBoundingClientRect(), row = footer.lastElementChild.getBoundingClientRect(), more = getComputedStyle(footer.querySelector('[aria-label="More"]'));
      const play = getComputedStyle(footer.querySelector('[data-encore-id="buttonPrimary"] > span')), preview = getComputedStyle(footer.querySelector('[data-encore-id="buttonSecondary"]'));
      document.body.classList.add('am-solid');const eco = getComputedStyle(footer.querySelector('[aria-label="More"]')).backdropFilter;document.body.classList.remove('am-solid');
      // Save is Apple's star (the album pages' masks): outlined and white, filled in the accent once Spotify checks it; More keeps its glyph.
      const save = footer.querySelector('[aria-checked]'), mask = () => getComputedStyle(save.querySelector('svg')).maskImage, accent = getComputedStyle(document.body).getPropertyValue('--am-accent').trim();
      const probe = document.createElement('i');probe.style.color = accent;document.body.append(probe);const accentRgb = getComputedStyle(probe).color;probe.remove();
      const star = [mask().includes("fill='none'") && mask().includes('m12 3.2'), getComputedStyle(save).color, getComputedStyle(save).width,
        getComputedStyle(footer.querySelector('[aria-label="More"] svg')).maskImage];
      save.setAttribute('aria-checked', 'true');star.push(mask().includes("fill='%23000'"), getComputedStyle(save).color === accentRgb, getComputedStyle(save).backdropFilter);
      const out = [art.dataset.amMix, getComputedStyle(art, '::after').content, short.dataset.amMix, Math.round(text.height), Math.round(row.top - text.bottom), Math.round(row.height),
        more.width, more.borderRadius, more.backdropFilter, play.width, play.backdropFilter, preview.height, preview.backgroundColor, eco, ...star];
      s.remove();return out;
    }, pick), ['Rock Mix', '"Rock Mix"', 'Chill Mix', 20, 8, 48, '40px', '999px', 'blur(12px) saturate(1.4)', '44px', 'blur(12px) saturate(1.4)', '36px', 'rgba(255, 255, 255, 0.12)', 'none',
      true, 'rgb(255, 255, 255)', '40px', 'none', true, true, 'blur(12px) saturate(1.4)']);
  });

  await check('mix covers in the search suggestions (#218) and artist and song stations with two similar artists (#219, #229)', async () => {
    const pick = 'https://pickasso.spotifycdn.com/image/ab67c0de0000deef/dt/v1/img/';
    assert.deepEqual(await page.evaluate(async pick => {
      const d = document.createElement('div');d.id = 'search-dropdown';
      d.innerHTML = `<div role="row"><div><div><div class="mock-sdmix" style="position:relative;width:46px;height:46px"><img alt="" style="width:46px;height:46px" src="${pick}topic/chill/0ECwFtbIWEVNwjlrfc6xoL/en"></div><div id="m1-play"></div></div></div><div id="m1-title"><a href="/playlist/1">Chill Mix</a></div></div>`;
      document.body.append(d);
      const s = document.createElement('section');s.id = 'mock-trio';
      const station = (src, name) => `<div data-encore-id="card" style="position:relative;width:180px"><div class="mock-trio-art" style="position:relative;width:180px;height:180px"><div><img alt="" style="position:absolute;inset:0;width:100%;height:100%" src="${pick}${src}"></div></div><a><p data-encore-id="cardTitle">${name}</p></a></div>`;
      s.innerHTML = station('radio/artist/1Xyo4u8uXC1ZmMpatF05PJ/en', 'Sena Radio') + station('radio/track/7mx3o5H3YzWolHZe0Wtbam/en', 'Pop Sound Radio');
      document.querySelector('.am-native-main main').prepend(s);
      const box = d.querySelector('.mock-sdmix'), [trio, song] = s.querySelectorAll('.mock-trio-art');
      for (let i = 0; i < 100 && !(box.classList.contains('am-mix-ready') && trio.classList.contains('am-mix-trio') && song.classList.contains('am-mix-trio')); i++) await new Promise(r => setTimeout(r, 20));
      const masks = ['::before', '::after'].map(p => { const a = getComputedStyle(trio, p); return ((a.webkitMaskImage || a.maskImage).match(/radial-gradient/g) || []).length; }).join('+');
      const out = [box.dataset.amMix, box.classList.contains('am-mix-ready'), getComputedStyle(box, '::after').content, trio.dataset.amMixStyle, trio.classList.contains('am-mix-trio'),
        !!trio.style.getPropertyValue('--am-mix-photo2') && !!trio.style.getPropertyValue('--am-mix-photo3'), masks, getComputedStyle(trio).backgroundImage.startsWith('linear-gradient'),
        JSON.parse(localStorage.getItem('mcloud:mix-covers')).find(([u]) => u.includes('/radio/artist/'))[1].related.length,
        // A song's station: its album's cover in the middle, two artists like its artist's either side (#229).
        song.dataset.amMixStyle, song.classList.contains('am-mix-trio'), />Ra</.test(decodeURIComponent(song.style.getPropertyValue('--am-mix-photo'))), />Re</.test(decodeURIComponent(song.style.getPropertyValue('--am-mix-photo2')))];
      d.remove();s.remove();return out;
    }, pick), ['Chill Mix', true, '"Chill Mix"', 'station', true, true, '1+2', true, 2, 'station', true, true, true]);
  });

  // Recents' rows (#263): the artwork sits in static boxes, so the drawn cover filled the whole row, and the row's only
  // link is the owner's, so the cover had no name.
  await check('a mix cover in a list row keeps to its artwork and takes the row\'s title (#263)', async () => {
    assert.deepEqual(await page.evaluate(async () => {
      const s = document.createElement('section');
      s.innerHTML = '<div data-encore-id="listRow" role="group" style="position:relative;width:700px;height:72px;display:flex"><div><div><div><div><div style="width:64px;height:64px"><img alt="" style="width:64px;height:64px" src="https://pickasso.spotifycdn.com/image/ab67c0de0000deef/dt/v1/img/repeat/or/en"></div></div></div></div></div><div><p data-encore-id="listRowTitle">On Repeat</p><p data-encore-id="listRowSubtitle">Playlist • <a href="/user/spotify">Spotify</a></p></div></div>';
      document.querySelector('.am-native-main main').prepend(s);
      const box = s.querySelector('img').parentElement;
      for (let i = 0; i < 150 && !box.classList.contains('am-mix-ready'); i++) await new Promise(r => setTimeout(r, 20));
      const cover = getComputedStyle(box, '::before'), out = [box.classList.contains('am-mix-ready'), box.dataset.amMix, cover.width, cover.height];
      s.remove(); return out;
    }), [true, 'On Repeat', '64px', '64px']);
  });

  await check('repeat one has its own glyph and name, apart from repeat (#264)', async () => {
    const states = await page.evaluate(async () => {
      const b = document.querySelector('#am-player [data-am-button="repeat"]'), out = [], start = window.__mockState.repeat; window.__mockState.repeat = 0; window.__firePlayer('onplaypause');
      for (let i = 0; i < 4; i++) { out.push([b.innerHTML, b.getAttribute('aria-label'), b.getAttribute('aria-pressed'), b.classList.contains('am-active')]); b.click(); await new Promise(r => setTimeout(r, 250)); }
      window.__mockState.repeat = start; window.__firePlayer('onplaypause'); return out;
    });
    const [off, all, one, again] = states;
    assert.deepEqual([off[2], all[2], one[2]], ['false', 'true', 'true']);
    assert.deepEqual([off[3], all[3], one[3]], [false, true, true]);
    assert.equal(off[0], all[0]); assert.notEqual(one[0], all[0]); assert.notEqual(one[1], all[1]);
    assert.deepEqual(again, off);
  });

  // The Monochrome accent is white in dark and black in light, so what sits on an accent fill flips with it, also in the
  // regions that stay dark in light mode (Now Playing over its artwork, the previews).
  await check('the Monochrome accent: white in dark, black in light, readable on its own fill', async () => {
    const read = () => page.evaluate(() => {
      const probe = cls => { const box = document.createElement('div'), fill = document.createElement('button'); box.className = cls; fill.className = 'am-edit-save'; box.append(fill); document.body.append(box); const c = getComputedStyle(fill), out = [c.backgroundColor, c.color]; box.remove(); return out; };
      const on = document.createElement('button'); on.className = 'am-settings-switch'; on.setAttribute('aria-checked', 'true'); document.body.append(on);
      const knob = getComputedStyle(on, '::after').backgroundColor; on.remove();
      return { page: probe(''), dark: probe('am-scheme-dark'), knob, nav: getComputedStyle(document.querySelector('#am-sidebar .am-nav-row svg')).color };
    });
    const saved = await page.evaluate(() => localStorage.getItem('mcloud:settings')), W = 'rgb(255, 255, 255)', B = 'rgb(0, 0, 0)';
    const choose = (key, value) => page.click(`#am-settings [data-key="${key}"] .am-settings-option[data-value="${value}"]`);
    const was = JSON.parse(saved || '{}');
    if (!await page.locator('#am-settings').count()) await page.evaluate(() => window.__menuItems.find(i => /^mcloud/.test(i.name)).onClick());
    await page.click('#am-settings .am-settings-tab:has-text("Genel")');
    await choose('appearance', 'dark'); await choose('accent', 'mono');
    assert.deepEqual(await read(), { page: [W, B], dark: [W, B], knob: B, nav: W });
    await choose('appearance', 'light');
    assert.deepEqual(await read(), { page: [B, W], dark: [W, B], knob: W, nav: B });
    assert.deepEqual(await page.evaluate(() => ['dark', 'light'].map(m => getComputedStyle(document.querySelector(`#am-settings [data-key="appearance"] [data-value="${m}"] .ac`)).fill)), [W, B]);
    shots && await page.locator('#am-settings [data-key="appearance"]').screenshot({ path: path.join(shots, 'mono-appearance.png') });
    // The other accents keep white on their fill in both.
    await choose('accent', 'red');
    const red = await read(); assert.deepEqual([red.page[1], red.dark[1], red.knob], [W, W, W]);
    await choose('appearance', was.appearance || 'dark'); await choose('accent', was.accent || 'red');
    await page.keyboard.press('Escape');
  });

  // "This Is" playlists whose cover Spotify's editors uploaded (i.scdn.co ab67706f…) name no artist in the URL (#228):
  // a Spotify-owned one takes its most frequent artist and Apple's Essentials band, as generated ones do; a user's
  // playlist with an uploaded cover and the same kind of name keeps its own.
  await check('an uploaded "This Is" cover is redrawn as the generated ones are, a user\'s is not (#228)', async () => {
    assert.deepEqual(await page.evaluate(async () => {
      const api = Spicetify.Platform.PlaylistAPI, meta = api.getMetadata, contents = api.getContents;
      api.getMetadata = async uri => ({ uri, owner: { uri: uri.endsWith('thisis') ? 'spotify:user:spotify' : 'spotify:user:emir' } });
      api.getContents = async () => ({ items: [{ artists: [{ uri: 'spotify:artist:1Xyo4u8uXC1ZmMpatF05PJ' }] }, { artists: [{ uri: 'spotify:artist:1Xyo4u8uXC1ZmMpatF05PJ' }, { uri: 'spotify:artist:0ECwFtbIWEVNwjlrfc6xoL' }] }] });
      const card = (id, name, hex) => `<div data-encore-id="card" aria-labelledby="card-title-spotify:playlist:${id}-0" style="position:relative;width:180px"><div style="position:relative;width:180px;height:180px"><div><img alt="" style="position:absolute;inset:0;width:100%;height:100%" src="https://i.scdn.co/image/ab67706f00000002${hex}"></div></div><a><p data-encore-id="cardTitle">${name}</p></a></div>`;
      const s = document.createElement('section'); s.id = 'mock-thisis'; s.innerHTML = card('thisis', 'This Is Sena Şener', 'aaaa1111') + card('mine', 'This Is Me', 'bbbb2222');
      document.querySelector('.am-native-main main').prepend(s);
      const [spotify, mine] = [...s.querySelectorAll('[data-encore-id="card"] > div')];
      for (let i = 0; i < 150 && !spotify.classList.contains('am-mix-ready'); i++) await new Promise(r => setTimeout(r, 20));
      await new Promise(r => setTimeout(r, 200));
      const out = [spotify.classList.contains('am-mix-ready'), spotify.dataset.amMixStyle, spotify.dataset.amMix, /^url\("?data:/.test(spotify.style.getPropertyValue('--am-mix-photo')), mine.classList.contains('am-mix')];
      api.getMetadata = meta; api.getContents = contents; s.remove(); return out;
    }), [true, 'band', 'This Is Sena Şener', true, false]);
  });

  // The search suggestions' explicit mark is Apple's, as Spotify's lists' (#238): white with the accent's letter on a
  // highlighted row.
  await check('the search suggestions\' explicit mark is Apple\'s small square (#238)', async () => {
    assert.deepEqual(await page.evaluate(() => {
      const d = document.createElement('div'); d.id = 'search-dropdown';
      d.innerHTML = '<div role="row" aria-selected="false"><p data-encore-id="listRowSubtitle"><span><span role="img" aria-label="Explicit" data-encore-id="tagIcon">E</span></span>Song</p></div><div role="row" aria-selected="true"><p data-encore-id="listRowSubtitle"><span><span role="img" aria-label="Explicit" data-encore-id="tagIcon">E</span></span>Song</p></div>';
      document.body.append(d);
      const [plain, picked] = [...d.querySelectorAll('[data-encore-id="tagIcon"]')].map(e => getComputedStyle(e)), probe = document.body.appendChild(Object.assign(document.createElement('i'), { style: 'color:var(--am-accent)' }));
      const out = [plain.width, plain.height, plain.borderRadius, picked.backgroundColor, picked.color === getComputedStyle(probe).color];
      probe.remove(); d.remove(); return out;
    }), ['12px', '12px', '3px', 'rgb(255, 255, 255)', true]);
  });

  // An album page's "More by …" shelf (Spotify 1.3.10's markup): the title opens the discography with Apple's chevron at
  // the shelf titles' 17px, and "See discography" goes (#238).
  await check('an album page\'s "More by" heading ends in the chevron, without "See discography" (#238)', async () => {
    assert.deepEqual(await page.evaluate(() => {
      const s = document.createElement('section'); s.dataset.testid = 'album-page'; s.id = 'mock-moreby';
      s.innerHTML = '<section data-shelf="shelf" aria-label="More by Sena"><div><div data-encore-id="listRow" role="group"><div><div><h2 data-encore-id="listRowTitle"><span><a href="/artist/2/discography">More by Sena</a></span></h2></div><div><a href="/artist/2/discography"><span>See discography</span></a></div></div></div></div></section>';
      document.querySelector('.am-native-main main').append(s);
      const [title, see] = s.querySelectorAll('a'), out = [getComputedStyle(title, '::after').content, getComputedStyle(s.querySelector('h2')).fontSize, getComputedStyle(see).display];
      s.remove(); return out;
    }), ['""', '17px', 'none']);
  });

  // An album with an explicit song ends its header title in Apple's explicit mark; one without has none (#238).
  await check('an album with an explicit song has the explicit mark after its title (#238)', async () => {
    const mark = id => page.evaluate(async id => {
      window.__mockAlbums[id] = { __typename: 'Album', name: 'Mock ' + id, uri: 'spotify:album:' + id, artists: { items: [] }, coverArt: { sources: [] },
        tracksV2: { totalCount: 2, items: [{ track: { duration: { totalMilliseconds: 1000 }, contentRating: { label: id === 'explicit' ? 'EXPLICIT' : 'NONE' } } }, { track: { duration: { totalMilliseconds: 1000 }, contentRating: { label: 'NONE' } } }] } };
      const s = document.createElement('section'); s.dataset.testid = 'album-page'; s.id = 'mock-explicit';
      s.innerHTML = '<div data-testid="entity-header"><h1>Mock ' + id + '</h1></div>'; document.querySelector('.am-native-main main').append(s);
      Spicetify.Platform.History.push('/album/' + id);
      for (let i = 0; i < 50 && !(window.__albumRequests || []).some(v => v.uri === 'spotify:album:' + id); i++) await new Promise(r => setTimeout(r, 20));
      await new Promise(r => setTimeout(r, 100));
      const after = getComputedStyle(s.querySelector('h1'), '::after'), out = [after.content, after.content === 'none' ? '' : after.width];
      s.remove(); return out;
    }, id);
    assert.deepEqual(await mark('explicit'), ['"E" / "Müstehcen"', '16px']);
    assert.deepEqual(await mark('clean'), ['none', '']);
    await page.evaluate(() => Spicetify.Platform.History.push('/'));
  });

  // An explicit album is marked after its name in the suggestions (#238), looked up as the glass mode allows: Balanced
  // once a row has stayed in view (one at a time), Light only from what is known, Eco not at all.
  await check('explicit albums in the suggestions are marked, looked up as the glass mode allows (#238)', async () => {
    const rows = ids => page.evaluate(ids => {
      document.querySelector('.mock-explicit')?.remove();
      const d = document.createElement('div'); d.id = 'search-dropdown'; d.className = 'mock-explicit';
      d.innerHTML = ids.map(id => `<div role="row" aria-selected="false"><div><img alt="" src="data:image/gif;base64,R0lGODlhAQABAIAAAMMzN////yH5BAAAAAAALAAAAAABAAEAAAICRAEAOw==#${id}"></div><div role="gridcell" id="${id}-title"><a href="/album/${id}"><span data-encore-id="listRowTitle"><span>${id}</span></span></a></div></div>`).join('');
      document.body.append(d);
    }, ids);
    const marks = () => page.evaluate(() => [...document.querySelectorAll('.mock-explicit [role="row"]')].map(r => 'amExplicit' in r.dataset));
    const requests = () => page.evaluate(() => (window.__albumRequests || []).filter(v => /:x[EC]\d$/.test(v.uri)).length);
    await page.evaluate(() => {
      const track = label => ({ track: { duration: { totalMilliseconds: 1000 }, contentRating: { label } } });
      Object.assign(window.__mockAlbums, { xE1: { __typename: 'Album', name: 'E', tracksV2: { totalCount: 2, items: [track('NONE'), track('EXPLICIT')] } }, xC1: { __typename: 'Album', name: 'C', tracksV2: { totalCount: 1, items: [track('NONE')] } },
        xE2: { __typename: 'Album', name: 'E2', tracksV2: { totalCount: 1, items: [track('EXPLICIT')] } } });
    });
    await rows(['xE1', 'xC1']);
    await page.waitForFunction(() => document.querySelector('.mock-explicit [role="row"]')?.dataset.amExplicit === '', null, { timeout: 3000 });
    await page.waitForTimeout(400);
    assert.deepEqual([await marks(), await requests()], [[true, false], 2]);
    const style = await page.evaluate(() => { const a = getComputedStyle(document.querySelector('.mock-explicit [data-encore-id="listRowTitle"]'), '::after'); return [a.content.startsWith('"E"'), a.width, a.borderRadius]; });
    assert.deepEqual(style, [true, '12px', '3px']);
    // Known ones come back at once, without a request; Light looks up nothing new, Eco shows nothing.
    await settingsWindow.pick('glass', 'Hafif');
    await rows(['xE1', 'xE2']); await page.waitForTimeout(500);
    assert.deepEqual([await marks(), await requests()], [[true, false], 2]);
    await settingsWindow.pick('glass', 'Eko');
    await rows(['xE1']); await page.waitForTimeout(100);
    assert.deepEqual(await marks(), [false]);
    await settingsWindow.pick('glass', 'Tam');
    await rows(['xE1', 'xE2']);
    await page.waitForFunction(() => [...document.querySelectorAll('.mock-explicit [role="row"]')].every(r => 'amExplicit' in r.dataset), null, { timeout: 3000 });
    assert.equal(await requests(), 3);
    await page.waitForTimeout(1100); // the answers are saved a second after the last one
    assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem('mcloud:explicit') || '[]').filter(([id]) => /^x[EC]\d$/.test(id)).sort()), [['xC1', 0], ['xE1', 1], ['xE2', 1]]);
    await settingsWindow.pick('glass', 'Dengeli');
    await page.evaluate(() => document.querySelector('.mock-explicit')?.remove());
  });

  // "This Is …" or Apple's "… Essentials" on the cover (#228b); the band's name glides only on the page's own cover or
  // a card under the pointer, and not with Reduce motion (#228c).
  await check('This Is covers: "… Essentials" on the cover only, the name glides where one cover is looked at (#228)', async () => {
    const read = () => page.evaluate(async () => {
      for (let i = 0; i < 100 && !document.querySelector('#mock-ess .am-mix-ready'); i++) await new Promise(r => setTimeout(r, 20));
      const box = document.querySelector('#mock-ess .am-mix-ready');
      return [box?.dataset.amMix, document.querySelector('#mock-ess [data-encore-id="cardTitle"]').textContent, getComputedStyle(box, '::after').animationName];
    });
    await page.evaluate(() => {
      const s = document.createElement('section'); s.id = 'mock-ess';
      s.innerHTML = `<div data-encore-id="card" style="position:relative;width:180px"><div style="position:relative;width:180px;height:180px"><div><img alt="" style="position:absolute;inset:0;width:100%;height:100%" src="https://pickasso.spotifycdn.com/image/ab67c0de0000deef/dt/v1/img/thisisv3/1Xyo4u8uXC1ZmMpatF05PJ/en"></div></div><a><p data-encore-id="cardTitle">This Is Sena Şener</p></a></div>`;
      document.querySelector('.am-native-main main').prepend(s);
    });
    assert.deepEqual(await read(), ['This Is Sena Şener', 'This Is Sena Şener', 'none']);
    await settingsWindow.pick('thisIsName', '… Essentials');
    await page.hover('#mock-ess [data-encore-id="card"]');
    assert.deepEqual(await read(), ['Sena Şener Essentials', 'This Is Sena Şener', 'am-mix-glide']);
    await settingsWindow.pick('reduceMotion');
    await page.hover('#mock-ess [data-encore-id="card"]');
    assert.equal((await read())[2], 'none');
    await settingsWindow.pick('reduceMotion');
    await settingsWindow.pick('thisIsName', 'This Is …');
    assert.equal((await read())[0], 'This Is Sena Şener');
    await page.evaluate(() => document.getElementById('mock-ess').remove());
  });

  await check('photo headers (Daily Mix, Today\'s Top Hits) are laid out as playlists, with the mix cover as artwork', async () => {
    // Spotify's page for a mix: no artwork container, an empty slot before the text, the photo in .before-scroll-node,
    // and "About recommendations" as a button under the creator line. The cover comes from the playlist's metadata.
    await page.evaluate(() => {
      document.querySelector('.mock-page').hidden = true;
      window.__mockPlaylistMeta = { 'spotify:playlist:mockmix': { images: [{ url: 'https://pickasso.spotifycdn.com/image/ab67c0de0000deef/dt/v1/img/daily/1/ab6761610000e5eb97f323784adb2a66291c0cd4/en', label: 'standard' }] } };
      document.querySelector('main').insertAdjacentHTML('beforeend', `<section data-testid="playlist-page" id="mock-mixpage" style="position:relative">
        <div data-testid="entity-header" style="position:relative"><div class="main-entityHeader-contentWrapper contentSpacing" style="display:flex"><div style="height:200px"></div>
          <div class="main-entityHeader-headerText" style="display:flex;flex-direction:column"><span class="encore-text-body-small">Public Playlist</span><span><span class="main-entityHeader-title"><h1>Daily Mix 1</h1></span></span>
            <div><div class="main-entityHeader-creatorWrapper"><span>Made for</span><span><a>someone</a></span></div></div><button class="mock-about"><span>About recommendations</span></button></div></div></div>
        <div><div><div data-testid="action-bar" class="contentSpacing"><div data-testid="action-bar-row" style="display:flex"><div><button data-encore-id="buttonPrimary" aria-label="Play"><span>▶</span></button></div></div></div></div></div>
        <div class="contentSpacing"><div class="main-trackList-trackListContainer" style="height:300px"></div></div></section>`);
      Spicetify.Platform.History.push('/playlist/mockmix');
    });
    await page.waitForFunction(() => document.querySelector('#mock-mixpage .am-photo-art.am-mix-ready'));
    assert.deepEqual(await page.evaluate(() => { const a = document.querySelector('#mock-mixpage .am-photo-art'), photo = document.querySelector('.before-scroll-node > :has(> [data-testid="background-image"])');
      return [document.body.classList.contains('am-photo-page'), document.body.classList.contains('am-image-header'), getComputedStyle(a).width, a.dataset.amMix, a.dataset.amMixStyle, getComputedStyle(photo).display]; }),
      [true, false, '270px', 'Daily Mix 1', 'band', 'none']);
    // "About recommendations" leaves the header for the line under the track list.
    assert.ok(await page.evaluate(() => document.querySelector('#mock-mixpage .mock-about').getBoundingClientRect().top >= document.querySelector('#mock-mixpage .main-trackList-trackListContainer').getBoundingClientRect().bottom));
    // Off: Spotify's photo header comes back.
    await settingsWindow.pick('photoHeaders');
    await page.waitForFunction(() => !document.body.classList.contains('am-photo-page') && !document.querySelector('.am-photo-art') && document.body.classList.contains('am-image-header'));
    await settingsWindow.pick('photoHeaders');
    await page.waitForFunction(() => document.querySelector('#mock-mixpage .am-photo-art.am-mix-ready'));
    await page.evaluate(() => { document.getElementById('mock-mixpage').remove(); delete window.__mockPlaylistMeta; document.querySelector('.mock-page').hidden = false; Spicetify.Platform.History.push('/'); });
    await page.waitForFunction(() => !document.body.classList.contains('am-photo-page') && document.body.classList.contains('am-image-header'));
  });

  await check('Home (#125): shelf titles line up with the artwork and end in a chevron, one text size, the shortcuts as Apple\'s list', async () => {
    await page.evaluate(() => {
      const host = document.querySelector('.am-native-main main');
      const css = document.createElement('style');css.id = 'mock-home125-css';
      // Spotify's own rules for these nodes (1.3.6.1921), by the mock's class names.
      css.textContent = '.m125-wrap{margin-inline:-12px}.m125-row{display:grid;grid-template-columns:repeat(3,1fr)}.m125-card{padding:12px;position:relative}.m125-sub{font-size:14px}.m125-head a:hover,.m125-card a:hover{text-decoration:underline}'
        + '.m125-sgrid{--item-height:64px;display:grid;grid-template-columns:repeat(2,1fr);grid-auto-rows:var(--item-height);gap:12px}.m125-sc{height:var(--item-height);position:relative;overflow:hidden;border-radius:4px;background:#333}'
        + '.m125-drag{display:flex}.m125-hold{display:flex}.m125-ic{min-width:var(--item-height);min-height:var(--item-height)}.m125-iw{position:relative;width:100%;height:100%}.m125-iw img{position:absolute;inset:0;width:100%;height:100%}'
        + '.m125-main{flex:1;display:flex;align-items:center}.m125-content{margin-inline:16px}.m125-name{font-size:14px;font-weight:700}.m125-trail{position:absolute;inset-inline-end:0;width:64px;display:flex}.m125-trail button{padding:0;border:0;background:none}.m125-layer{position:absolute;inset:0;z-index:0}';
      document.head.append(css);
      const card = n => `<div role="gridcell" aria-colindex="${n}"><div><div class="m125-card" data-encore-id="card" role="listitem"><div><div><img alt="" style="display:block;width:100%;aspect-ratio:1"></div></div>`
        + `<a href="/album/${n}"><p data-encore-id="cardTitle">Album ${n}</p></a><div data-encore-id="cardSubtitle"><span><div class="m125-sub" data-encore-id="text"><a href="/artist/${n}">Artist ${n}</a></div></span></div></div></div></div>`;
      const shortcut = n => `<div class="m125-sc"><div class="m125-drag" draggable="true"><a class="m125-hold" href="/playlist/${n}"><div class="m125-ic"><div class="m125-iw"><img alt=""></div></div></a>`
        + `<div class="m125-main"><div class="m125-content"><div><a href="/playlist/${n}"><p class="m125-name" data-encore-id="text">Shortcut ${n}</p></a></div></div><div class="m125-trail"><div><div role="div"><button data-encore-id="buttonPrimary"><span><svg></svg></span></button></div></div></div></div>`
        + `<div class="m125-layer" data-testid="shortcut-background"></div></div></div>`;
      const s = document.createElement('div');s.id = 'mock-home125';s.style.width = '700px';
      s.innerHTML = `<section aria-label="Good afternoon"><div class="m125-sgrid">${[1, 2, 3, 4].map(shortcut).join('')}</div></section>`
        + `<section data-testid="component-shelf"><div data-encore-id="listRow"><div><div><h2 class="m125-head" data-encore-id="listRowTitle"><span><a href="/section/1">New Music</a></span></h2></div></div><div><a href="/section/1">Show all</a></div></div>`
        + `<div class="m125-wrap"><div role="grid"><div class="m125-row" role="row">${[1, 2, 3].map(card).join('')}</div></div></div></section>`;
      host.prepend(s);
    });
    await page.waitForFunction(() => document.querySelectorAll('#mock-home125 [data-am-shortcut]').length === 4);
    const box = (sel, i = 0) => page.evaluate(([sel, i]) => { const r = document.querySelectorAll('#mock-home125 ' + sel)[i].getBoundingClientRect(); return { left: r.left, right: r.right, width: r.width, height: r.height }; }, [sel, i]);
    // The first and the last artwork line up with the shelf's edges, as the title does.
    const head = await box('[data-encore-id="listRowTitle"]'), first = await box('[data-encore-id="card"] img'), last = await box('[data-encore-id="card"] img', 2), shelf = await box('[data-testid="component-shelf"]');
    assert.equal(first.left, head.left, 'the artwork starts where the shelf title does');
    assert.ok(Math.abs(last.right - shelf.right) < 1, `the last artwork ends at the shelf's edge (${last.right} vs ${shelf.right})`);
    assert.deepEqual(await page.evaluate(() => {
      const q = s => document.querySelector('#mock-home125 ' + s), cs = (s, p) => getComputedStyle(q(s))[p];
      return [cs('[data-encore-id="cardTitle"]', 'fontSize'), cs('[data-encore-id="cardSubtitle"] a', 'fontSize'), cs('[data-encore-id="listRowTitle"] [href]', 'textDecorationLine'),
        getComputedStyle(q('[data-encore-id="listRowTitle"] a'), '::after').maskImage.startsWith('url('), cs('[data-encore-id="listRow"] > div:last-child a', 'display'),
        cs('[data-encore-id="cardTitle"]', 'fontWeight'), cs('[data-encore-id="cardTitle"]', 'lineHeight'), cs('[data-encore-id="listRowTitle"]', 'fontSize'), cs('[data-encore-id="listRowTitle"]', 'fontWeight')];
    }), ['12px', '12px', 'none', true, 'none', '400', '15px', '15px', '600'], 'text at the sizes measured in Music');
    await page.hover('#mock-home125 [data-encore-id="card"] a[href^="/album"]');
    assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('#mock-home125 [data-encore-id="card"] a[href^="/album"]')).textDecorationLine), 'none', 'a card title is not underlined on hover');
    // #163: a title hidden in the artwork keeps its flex gap, so the subtitle started lower than another card's title;
    // a long title takes one line.
    assert.deepEqual(await page.evaluate(() => {
      const card = (title, style) => `<div class="m163" data-encore-id="card" style="width:180px"><div><img alt="" style="display:block;width:100%;aspect-ratio:1"></div><div style="display:flex;flex-direction:column;gap:4px"><a href="/album/163"><p data-encore-id="cardTitle" style="margin:0;${style}"><span style="--encore-line-clamp:2;display:-webkit-box;-webkit-box-orient:vertical;overflow:hidden;-webkit-line-clamp:var(--encore-line-clamp)">${title}</span></p></a><div data-encore-id="cardSubtitle">Subtitle</div></div></div>`;
      const host = document.getElementById('mock-home125'), box = document.createElement('div');
      box.innerHTML = card('Album', '') + card('Hidden in the artwork', 'height:0;visibility:hidden') + card('A title long enough to take more than one line of the card, however wide it is', '');
      host.append(box);
      const rect = (c, s) => c.querySelector(s).getBoundingClientRect(), [titled, hidden, long] = box.children;
      const under = (c, s) => Math.round(rect(c, s).top - rect(c, 'img').bottom), out = [under(titled, '[data-encore-id="cardTitle"]') === under(hidden, '[data-encore-id="cardSubtitle"]'), Math.round(rect(titled, '[data-encore-id="cardSubtitle"]').top - rect(titled, '[data-encore-id="cardTitle"]').bottom), rect(long, '[data-encore-id="cardTitle"]').height === rect(titled, '[data-encore-id="cardTitle"]').height];
      box.remove();
      return out;
    }), [true, 0, true]);
    // Shortcuts as the song rows: 56px rows, 48px artwork, a rule under the row from its text, 13px names, and "…" at
    // the end opens Spotify's menu.
    const sc = await box('[data-am-shortcut]'), art = await box('[data-am-shortcut] img');
    assert.deepEqual([sc.height, art.width, art.height], [56, 48, 48]);
    assert.deepEqual(await page.evaluate(() => { const c = document.querySelector('#mock-home125 [data-am-shortcut]'), st = getComputedStyle(c), rule = getComputedStyle(c, '::after');
      return [st.backgroundColor, rule.left, rule.bottom, getComputedStyle(c.parentElement).overflow, getComputedStyle(c.querySelector('p')).fontSize, c.parentElement.hasAttribute('data-am-shortcuts')]; }), ['rgba(0, 0, 0, 0)', '60px', '-1px', 'clip', '13px', true]);
    await page.mouse.move(sc.left + sc.width / 2, (await page.evaluate(() => document.querySelector('#mock-home125 [data-am-shortcut]').getBoundingClientRect().top)) + sc.height / 2);
    const play = await box('[data-am-shortcut] button[data-encore-id="buttonPrimary"] > span');
    assert.deepEqual([play.left, play.width], [art.left, 48], 'play sits over the artwork');
    await page.evaluate(() => document.querySelector('#mock-home125 [data-am-shortcut] [data-testid="shortcut-background"]').addEventListener('contextmenu', e => { window.__shortcutMenu = e.clientX > 0; e.preventDefault(); }));
    const more = await box('[data-am-shortcut] .am-shortcut-more');
    assert.ok(Math.abs(more.right - sc.right) < 1, '"…" ends the row');
    await page.mouse.click(more.left + more.width / 2, more.height / 2 + (await page.evaluate(() => document.querySelector('#mock-home125 .am-shortcut-more').getBoundingClientRect().top)));
    assert.equal(await page.evaluate(() => window.__shortcutMenu), true, '"…" opens the shortcut\'s menu');
    // A long name stays on one line, inside its own row, and ends in an ellipsis.
    assert.deepEqual(await page.evaluate(() => {
      const c = document.querySelector('#mock-home125 [data-am-shortcut]'), p = c.querySelector('p');p.textContent = 'A shortcut whose name is far too long for one row of this grid, and longer still, so it has to end early';
      const r = p.getBoundingClientRect(), row = c.getBoundingClientRect();
      const full = document.createElement('span');full.style.cssText = 'position:absolute;white-space:nowrap;font:' + getComputedStyle(p).font;full.textContent = p.textContent;document.body.append(full);
      const natural = full.getBoundingClientRect().width;full.remove();
      return [r.height < 20, r.right <= row.right, natural > r.width, getComputedStyle(p).textOverflow];
    }), [true, true, true, 'ellipsis']);
    await page.evaluate(() => { document.getElementById('mock-home125').remove(); document.getElementById('mock-home125-css').remove(); });
  });

  // Spotify 1.3.6.19xx (Windows) renders track lists, cards and Browse all with hashed CSS-module class names; the
  // theme tags them by role so its rules still match (#109).
  await check('What\'s New: the reporter\'s frosted cards in a grid, the chips as a pop-up button (#128)', async () => {
    // Spotify's feed: a header with the Music / Podcasts chips (checkboxes in a listbox), then an infinite list whose items
    // are a wrapper > li[role=row] > (h2?) hr listRow, and a sentinel that loads more.
    await page.evaluate(() => {
      const row = (n, h) => `<div><li role="row">${h ? `<h2>${h}</h2>` : ''}<hr aria-hidden="true"><div data-encore-id="listRow" role="group" draggable="true"><div role="button"></div><div><div><div><div style="width:112px;height:112px"><img data-testid="entity-image" alt=""></div></div></div></div><div><div><h3 data-encore-id="listRowTitle"><span><a href="/album/${n}">Album ${n}</a></span></h3><p data-encore-id="listRowSubtitle"><span><a href="/artist/${n}">Artist</a></span></p></div></div><div><span data-encore-id="text">Album<span><span data-encore-id="text">15 hours ago</span></span></span></div><div><div><div><button data-testid="add-button" aria-checked="false"><span><svg></svg></span></button><button aria-label="Download"><span><svg></svg></span></button><button data-testid="more-button"><span><svg></svg></span></button></div><div><div role="div"><button data-testid="play-button"><span><svg></svg></span></button></div></div></div></div></div></li></div>`;
      const chip = t => `<div role="presentation"><div role="option"><button data-encore-id="chip" role="checkbox" aria-checked="false">${t}</button></div></div>`;
      const s = document.createElement('section');s.id = 'mock-feed';s.style.maxWidth = '800px';
      s.innerHTML = `<div><h1>What's New</h1></div><div><div role="presentation"><div role="presentation"><div role="listbox">${chip('Music')}${chip('Podcasts')}</div></div></div></div>`
        + `<ul role="treegrid"><div data-testid="infinite-scroll-list">${row(1, 'New')}${row(2)}${row(3)}${row(4, 'Earlier')}<div class="mock-sentinel" style="height:1px"></div></div></ul>`;
      for (const c of s.querySelectorAll('[role="checkbox"]')) c.addEventListener('click', () => { const on = c.getAttribute('aria-checked') !== 'true'; for (const o of s.querySelectorAll('[role="checkbox"]')) o.setAttribute('aria-checked', 'false'); c.setAttribute('aria-checked', String(on)); });
      document.querySelector('.am-native-main main').prepend(s);
      Spicetify.Platform.History.push('/content-feed');
    });
    await page.waitForFunction(() => document.querySelector('#mock-feed .am-feed-filter'));
    const state = () => page.evaluate(() => {
      const s = document.getElementById('mock-feed'), list = s.querySelector('[data-testid="infinite-scroll-list"]'), cards = [...list.querySelectorAll('[data-encore-id="listRow"]')];
      const button = s.querySelector('.am-feed-filter');
      return [document.body.classList.contains('am-feed'), button?.textContent, button?.nextElementSibling && getComputedStyle(button.nextElementSibling).display,
        new Set(cards.map(c => Math.round(c.getBoundingClientRect().top))).size < cards.length, getComputedStyle(list.querySelector('li > hr')).display,
        getComputedStyle(list.querySelector('h2')).gridColumn, list.querySelector('.mock-sentinel').getBoundingClientRect().height > 0,
        cards[0].querySelector('img').getBoundingClientRect().width, [...cards[0].querySelectorAll('button')].filter(b => getComputedStyle(b).display !== 'none').map(b => b.dataset.testid).join()];
    });
    assert.deepEqual(await state(), [true, 'Tümü', 'none', true, 'none', '1 / -1', true, 96, 'add-button,play-button']);
    // The button clicks Spotify's chips: Music, then Podcasts (Spotify's chip goes off first), then All.
    const choose = async label => { await page.click('#mock-feed .am-feed-filter'); await page.locator('#am-popover .am-popover-item', { hasText: label }).first().click(); await page.waitForTimeout(500); };
    const checked = () => page.evaluate(() => [...document.querySelectorAll('#mock-feed [role="checkbox"]')].map(c => c.getAttribute('aria-checked')).join());
    await choose('Music');assert.equal(await checked(), 'true,false');
    await choose('Podcasts');assert.equal(await checked(), 'false,true');
    assert.equal(await page.textContent('#mock-feed .am-feed-filter'), 'Podcasts');
    await choose('Tümü');assert.equal(await checked(), 'false,false');
    // Spotify's own layout stays a setting away.
    await settingsWindow.pick('feedStyle', 'Spotify');
    assert.deepEqual(await page.evaluate(() => [document.body.classList.contains('am-feed'), !!document.querySelector('#mock-feed .am-feed-filter')]), [false, false]);
    await settingsWindow.pick('feedStyle', 'Apple Music');
    await page.evaluate(() => { document.getElementById('mock-feed').remove(); Spicetify.Platform.History.push('/'); });
    assert.equal(await page.evaluate(() => document.body.classList.contains('am-feed')), false);
  });
  await check('Spotify\'s text callout ("Unlock downloads…") reads as a tooltip (#148)', async () => {
    const look = await page.evaluate(() => { const tip = document.createElement('div'); tip.setAttribute('data-tippy-root', '');
      tip.innerHTML = '<div id="context-menu" data-placement="top-start"><div><span>Unlock downloads and other features with Premium</span><div data-popper-arrow=""></div></div></div>'; document.body.append(tip);
      const box = tip.querySelector('#context-menu > div'), cs = getComputedStyle(box), out = [cs.borderTopLeftRadius, cs.paddingTop, getComputedStyle(box.firstElementChild).fontSize, getComputedStyle(box.lastElementChild).display, cs.transform];
      tip.remove(); return out; });
    assert.deepEqual(look, ['8px', '4px', '12px', 'none', 'matrix(1, 0, 0, 1, 0, 12)']);
  });
  await check('What\'s New: the macOS client\'s feed markup (no test ids) gets the same cards (#128)', async () => {
    // Spotify 1.3.6 on macOS: the list has no data-testid, the cover no entity-image, and the buttons no test ids: save and
    // download both carry aria-checked, "…" opens a menu, play is the primary button in its own [role=div].
    await page.evaluate(() => {
      const row = n => `<div><li role="row"><hr><div data-encore-id="listRow" role="group"><div role="button"></div><div style="position:absolute;width:1px;height:1px;overflow:hidden"></div><div><div><div><div><img alt="" style="width:99px;height:99px"></div></div></div></div><div><div><h3 data-encore-id="listRowTitle"><span><a href="/album/${n}">Album ${n}</a></span></h3><p data-encore-id="listRowSubtitle"><span><a href="/artist/${n}">Artist</a></span></p></div></div><div><span data-encore-id="text"><span><span data-encore-id="text">17 hours ago</span></span></span></div><div><div><div><button aria-label="Save to Your Library" aria-checked="false" data-encore-id="buttonTertiary"><span><svg></svg></span></button>${n === 2 ? '<div><div>' : ''}<button aria-label="Download" aria-checked="false" data-encore-id="buttonTertiary"><span><svg></svg></span></button>${n === 2 ? '</div></div>' : ''}<button aria-label="More" aria-haspopup="menu" data-encore-id="buttonTertiary"><span><svg></svg></span></button></div><div><div role="div"><button aria-label="Play" data-encore-id="buttonPrimary"><span><svg></svg></span></button></div></div></div></div></div></li></div>`;
      const chip = t => `<div role="presentation"><div role="option"><button data-encore-id="chip" role="checkbox" aria-checked="false">${t}</button></div></div>`;
      const s = document.createElement('section');s.id = 'mock-feed';s.style.maxWidth = '800px';
      s.innerHTML = `<div><h1>What's New</h1></div><div><div role="presentation"><div role="presentation"><div role="listbox">${chip('Music')}${chip('Podcasts')}</div></div></div></div>`
        + `<ul role="treegrid"><div><div><li role="row"><h2>Earlier</h2></li></div>${row(1)}${row(2)}${row(3)}<div style="height:32px"></div></div></ul>`;
      document.querySelector('.am-native-main main').prepend(s);
      Spicetify.Platform.History.push('/content-feed');
    });
    await page.waitForFunction(() => document.querySelector('#mock-feed .am-feed-filter'));
    assert.deepEqual(await page.evaluate(() => {
      const cards = [...document.querySelectorAll('#mock-feed [data-encore-id="listRow"]')], img = cards[0].querySelector('img');
      const buttons = card => [...card.querySelectorAll('button')].filter(b => b.getBoundingClientRect().width > 0).map(b => b.getAttribute('aria-label')).join();
      // Card 2 is a free account's: Download wrapped on its own (#148).
      return [new Set(cards.map(c => Math.round(c.getBoundingClientRect().top))).size < cards.length, img.getBoundingClientRect().width, getComputedStyle(img).borderRadius, buttons(cards[0]), buttons(cards[1]), getComputedStyle(cards[0]).borderRadius];
    }), [true, 96, '10px', 'Save to Your Library,Play', 'Save to Your Library,Play', '22px']);
    // The save button is the theme's star: outlined, then filled in the accent once saved.
    assert.deepEqual(await page.evaluate(() => {
      const save = document.querySelector('#mock-feed [data-encore-id="listRow"] button[aria-checked]'), icon = () => getComputedStyle(save.querySelector('svg')).webkitMaskImage;
      const line = icon(), plain = getComputedStyle(save).color;
      save.setAttribute('aria-checked', 'true');
      return [line === getComputedStyle(document.documentElement).getPropertyValue('--am-star-line').trim(), icon() !== line, getComputedStyle(save).color !== plain];
    }), [true, true, true]);
    await page.evaluate(() => { document.getElementById('mock-feed').remove(); Spicetify.Platform.History.push('/'); });
  });
  await check('What\'s New: a podcast episode is Apple\'s episode card, as tall as the music cards (#136)', async () => {
    // Spotify 1.3.9's episode row: the description (listRowDetails) in its own box, then one box holding the
    // "Episode · 2 days ago · 43 min" line (the time in episode-progress-*) and the buttons. A started episode has the
    // time left and a progress bar instead of the duration.
    await page.evaluate(() => {
      const buttons = save => `<div><div><button aria-label="${save}" aria-checked="false" data-encore-id="buttonTertiary"><span><svg></svg></span></button><button aria-label="Download" aria-checked="false" data-encore-id="buttonTertiary"><span><svg></svg></span></button><button aria-label="More" aria-haspopup="menu" data-encore-id="buttonTertiary"><span><svg></svg></span></button></div><div><div role="div"><button aria-label="Play" data-encore-id="buttonPrimary"><span><svg></svg></span></button></div></div></div>`;
      const head = (href, title, sub) => `<div role="button"></div><div style="position:absolute;width:1px;height:1px;overflow:hidden"></div><div><div><div><div style="width:112px;height:112px"><img alt="" style="width:99px;height:99px"></div></div></div></div><div><div><h3 data-encore-id="listRowTitle"><span style="--encore-line-clamp:2;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:var(--encore-line-clamp);overflow:hidden"><a href="${href}">${title}</a></span></h3><p data-encore-id="listRowSubtitle" style="padding-block-end:8px"><span><a href="/show/1">${sub}</a></span></p></div></div>`;
      const time = started => started
        ? '<div class="mock-progress" style="display:flex;flex-direction:column"><div><p data-encore-id="text">31 min left</p></div><div><div role="progressbar" aria-valuenow="720000" aria-valuemax="2580000"><div></div><div><div data-testid="progressBarFg" style="transform:translateX(-72%)"></div></div></div></div></div>'
        : '<div><p data-encore-id="text" data-testid="episode-progress-not-played"><span>43 min</span></p></div>';
      const episode = (n, started) => `<div><li role="row"><hr><div data-encore-id="listRow" role="group">${head('/episode/' + n, 'A rather long episode title that would wrap onto a second line / Part ' + n, 'The Show')}<div><p data-encore-id="listRowDetails" style="padding-block-end:4px"><span><span data-encore-id="text">${'A long description of the episode. '.repeat(12)}</span></span></p></div><div><div style="display:flex;flex-wrap:wrap;gap:8px"><span data-encore-id="text">Episode</span><span></span><span data-encore-id="text">2 days ago</span><span></span>${time(started)}</div>${buttons('Add to Your Episodes')}</div></div></li></div>`;
      const album = n => `<div><li role="row"><hr><div data-encore-id="listRow" role="group">${head('/album/' + n, 'Album ' + n, 'Artist')}<div><span data-encore-id="text"><span><span data-encore-id="text">2 days ago</span></span></span></div><div>${buttons('Save to Your Library')}</div></div></li></div>`;
      const chip = t => `<div role="presentation"><div role="option"><button data-encore-id="chip" role="checkbox" aria-checked="false">${t}</button></div></div>`;
      const s = document.createElement('section');s.id = 'mock-feed';s.style.maxWidth = '960px';
      s.innerHTML = `<div><h1>What's New</h1></div><div><div role="presentation"><div role="presentation"><div role="listbox">${chip('Music')}${chip('Podcasts')}</div></div></div></div>`
        + `<ul role="treegrid"><div><div><li role="row"><h2>Earlier</h2></li></div>${episode(1)}${album(2)}${episode(3, true)}${album(4)}<div style="height:32px"></div></div></ul>`;
      document.querySelector('.am-native-main main').prepend(s);
      Spicetify.Platform.History.push('/content-feed');
    });
    await page.waitForFunction(() => document.querySelector('#mock-feed .am-feed-filter'));
    const look = await page.evaluate(() => {
      const cards = [...document.querySelectorAll('#mock-feed [data-encore-id="listRow"]')], [ep, album, started] = cards, box = e => e.getBoundingClientRect();
      const meta = card => card.querySelector(':scope > div > [data-encore-id="text"], :scope > div > div > [data-encore-id="text"]').parentElement, title = card => card.querySelector('[data-encore-id="listRowTitle"]');
      const visible = card => [...card.querySelectorAll('button')].filter(b => box(b).width > 0).map(b => b.getAttribute('aria-label')).join();
      const bar = started.querySelector('[role="progressbar"]'), left = started.querySelector('.mock-progress p');
      return { heights: [...new Set(cards.map(c => Math.round(box(c).height)))], description: getComputedStyle(ep.querySelector('[data-encore-id="listRowDetails"]').parentElement).display,
        metaAbove: box(meta(ep)).bottom <= box(title(ep)).top + 1, metaLine: Math.round(box(meta(ep)).height), metaText: [ep, started].every(card => [...meta(card).querySelectorAll('p')].every(t => box(t).top >= box(meta(card)).top - 1 && box(t).bottom <= box(meta(card)).bottom + 1)), metaX: Math.round(box(meta(ep)).left - box(title(ep)).left),
        titleLine: Math.round(box(title(ep)).height) === Math.round(box(title(album)).height), starRight: box(ep.querySelector('button[aria-checked]')).left > box(title(ep)).right,
        buttons: visible(ep), bar: [Math.round(box(bar).width), Math.round(box(bar).height), box(bar).right <= box(left).left, Math.abs(box(bar).top + box(bar).height / 2 - (box(left).top + box(left).height / 2)) < 2],
        startedLine: Math.round(box(meta(started)).height) };
    });
    assert.deepEqual(look, { heights: [124], description: 'none', metaAbove: true, metaLine: 18, metaText: true, metaX: 0, titleLine: true, starRight: true, buttons: 'Add to Your Episodes,Play', bar: [36, 4, true, true], startedLine: 18 });
    await shot('feed-episodes');
    await page.evaluate(() => { document.getElementById('mock-feed').remove(); Spicetify.Platform.History.push('/'); });
  });
  await check('a track list, a shelf and Browse all without Spotify\'s readable class names get them back (#109)', async () => {
    await page.evaluate(() => {
      const host = document.querySelector('.am-native-main');
      const section = document.createElement('section');
      section.dataset.testid = 'album-page';
      section.id = 'mock-hashed';
      section.innerHTML = `<div role="grid" style="--grid-template-columns:[index] 16px [first] 1fr [var1] 1fr [last] 1fr">
        <div role="presentation" style="top:64px"><div role="row" aria-rowindex="1">
          <div role="columnheader" aria-colindex="1"><div>#</div></div>
          <div role="columnheader" aria-colindex="2"><div>Title</div></div>
          <div role="columnheader" aria-colindex="3"><div>Plays</div></div>
          <div role="columnheader" aria-colindex="4"><div>Duration</div></div></div></div>
        <div role="presentation"><div role="presentation" style="transform:translateY(0)"><div role="row" aria-rowindex="2"><div role="presentation">
          <div role="gridcell" aria-colindex="1"><div><span>1</span></div></div>
          <div role="gridcell" aria-colindex="2"><div><div data-encore-id="text">Song</div><span><span data-encore-id="tagIcon">E</span></span><span><a href="/artist/0">Artist</a></span></div></div>
          <div role="gridcell" aria-colindex="3"><div data-encore-id="text">1,000</div></div>
          <div role="gridcell" aria-colindex="4"><button>…</button><div data-encore-id="text">3:12</div></div>
        </div></div></div></div></div>
        <section class="Shelf" style="display:none"><div role="list"><div role="listitem"><a href="/genre/0"><div></div></a></div></div><div data-encore-id="card"></div></section>`;
      host.append(section);
    });
    await page.waitForFunction(() => document.querySelector('#mock-hashed .main-trackList-trackListRow'));
    await page.waitForFunction(() => document.querySelector('#mock-hashed .main-gridContainer-gridContainer'));
    assert.deepEqual(await page.evaluate(() => {
      const section = document.querySelector('#mock-hashed');
      const row = section.querySelector('[aria-rowindex="2"]');
      const header = section.querySelector('[aria-rowindex="1"]');
      const cells = (r) => [...r.querySelectorAll('[role="gridcell"],[role="columnheader"]')].map(c => ['main-trackList-rowSectionIndex', 'main-trackList-rowSectionStart', 'main-trackList-rowSectionVariable', 'main-trackList-rowSectionEnd'].find(n => c.classList.contains(n)));
      return [
        section.querySelector('[role="grid"]').classList.contains('main-trackList-trackList'),
        section.querySelector('[role="grid"]').classList.contains('main-trackList-indexable'),
        header.classList.contains('main-trackList-trackListHeaderRow'),
        header.parentElement.classList.contains('main-trackList-trackListHeader'),
        cells(row),
        row.querySelector('[role="gridcell"] > div').classList.contains('main-trackList-rowMarker'),
        row.querySelector('.main-trackList-rowMainContent') !== null,
        row.querySelector('[data-encore-id="text"]').classList.contains('main-trackList-rowDuration') || row.querySelector('.main-trackList-rowDuration') !== null,
        section.querySelector('[role="list"]').classList.contains('main-gridContainer-gridContainer'),
        section.querySelector('.Shelf').hasAttribute('data-shelf'),
      ];
    }), [true, true, true, true, ['main-trackList-rowSectionIndex', 'main-trackList-rowSectionStart', 'main-trackList-rowSectionVariable', 'main-trackList-rowSectionEnd'], true, true, true, true, true]);
    // An album's clean list hides the Plays column, on the hashed DOM too.
    assert.equal(await page.evaluate(() => { const row = document.querySelector('#mock-hashed [aria-rowindex="2"]'); return getComputedStyle(row.querySelector('.main-trackList-rowSectionVariable')).display; }), 'none');
    // The names go on the row's real grid, the cells' parent: the separator is placed against it, the rules' ">" reach
    // the cells; a header is no track row; a card is no shelf.
    assert.deepEqual(await page.evaluate(() => {
      const row = document.querySelector('#mock-hashed [aria-rowindex="2"]'), box = row.firstElementChild, header = document.querySelector('#mock-hashed [aria-rowindex="1"]');
      return [row.classList.contains('main-trackList-trackListRow'), box.classList.contains('main-trackList-trackListRow'), getComputedStyle(box).position, getComputedStyle(box, '::after').left, header.classList.contains('main-trackList-trackListRow'), document.querySelector('#mock-hashed [data-encore-id="card"]').hasAttribute('data-shelf')];
    }), [false, true, 'relative', '48px', false, false]);
    // A row's artwork lands after the row and needs no name: with it, the numbers-off rules reach the index cell.
    assert.equal(await page.evaluate(() => {
      const img = document.createElement('img'); img.alt = ''; document.querySelector('#mock-hashed [aria-rowindex="2"] .main-trackList-rowSectionStart').prepend(img);
      const had = document.body.classList.contains('am-no-numbers');document.body.classList.add('am-no-numbers');
      const position = getComputedStyle(document.querySelector('#mock-hashed [aria-rowindex="2"] .main-trackList-rowSectionIndex')).position;
      document.body.classList.toggle('am-no-numbers', had);return position;
    }), 'static');
    // Selecting a row rewrites its class, as React does; the names come back.
    await page.evaluate(() => { const row = document.querySelector('#mock-hashed [aria-rowindex="2"]'); row.firstElementChild.className = 'hashed-selected'; row.setAttribute('aria-selected', 'true'); });
    await page.waitForFunction(() => document.querySelector('#mock-hashed [aria-rowindex="2"] > .main-trackList-trackListRow'));
    // #131: selecting another row rewrites this one's class again while its aria-selected stays "true"; the names
    // (and with them the clean album list's rule) come back all the same, cells included, and no change of our own follows.
    assert.deepEqual(await page.evaluate(async () => {
      const row = document.querySelector('#mock-hashed [aria-rowindex="2"]'), box = row.firstElementChild;
      box.className = 'hashed-selected-again';for (const cell of box.children) cell.className = 'hashed-cell';
      const frames = () => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
      await frames();
      const back = [box.classList.contains('main-trackList-trackListRow'), box.firstElementChild.classList.contains('main-trackList-rowSectionIndex'), row.getAttribute('aria-selected')];
      let changes = 0;const mo = new MutationObserver(r => { changes += r.length; });mo.observe(row, { attributes: true, subtree: true });
      await frames();await frames();mo.disconnect();
      return [...back, changes];
    }), [true, true, 'true', 0]);
    await page.evaluate(() => document.querySelector('#mock-hashed').remove());
    // An older build carries the names on the inner row already: nothing changes there, role="row" least of all.
    assert.deepEqual(await page.evaluate(async () => {
      const section = document.createElement('section');section.id = 'mock-older';
      section.innerHTML = `<div class="main-trackList-trackList main-trackList-indexable" role="grid">
        <div class="main-trackList-trackListHeader" role="presentation"><div class="main-trackList-trackListHeaderRow main-trackList-trackListRowGrid" role="row"><div class="main-trackList-rowSectionIndex" role="columnheader">#</div><div class="main-trackList-rowSectionStart" role="columnheader">Title</div></div></div>
        <div role="presentation"><div role="row" id="mock-older-row"><div class="main-trackList-trackListRow main-trackList-trackListRowGrid" role="presentation"><div class="main-trackList-rowSectionIndex" role="gridcell">1</div><div class="main-trackList-rowSectionStart" role="gridcell"><div class="main-trackList-rowMainContent">Song</div></div></div></div></div></div>`;
      document.querySelector('.am-native-main').append(section);
      await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
      const out = [document.getElementById('mock-older-row').className, section.querySelector('.main-trackList-trackListHeaderRow').classList.contains('main-trackList-trackListRow')];
      section.remove();return out;
    }), ['', false]);
  });

  await check('Now Playing slides in and out, the page column easing with it (#110)', async () => {
    const toggle = () => page.evaluate(() => {
      document.querySelector('#am-player [data-am-button="nowplaying"]').click();
      const pane = document.querySelector('#am-nowplaying');
      return { hidden: pane.hidden, anims: pane.getAnimations().map(a => Math.round(a.effect.getTiming().duration)), easing: pane.getAnimations()[0]?.effect.getTiming().easing, cls: document.body.classList.contains('am-np-anim') };
    });
    const column = () => page.evaluate(() => getComputedStyle(document.querySelector('.am-layout')).gridTemplateColumns.split(' ').pop());
    assert.equal(await page.evaluate(() => document.querySelector('#am-nowplaying').hidden), true);
    // Opening: the pane slides in, the page's right column eases open.
    const opening = await toggle();
    assert.deepEqual([opening.hidden, opening.anims, opening.cls], [false, [240], true], 'the pane animates in');
    assert.equal(opening.easing, 'cubic-bezier(0.32, 0.72, 0, 1)');
    await page.waitForFunction(() => !document.body.classList.contains('am-np-anim'));
    await settingsWindow.pick('npLayout', 'Kenarda');
    assert.notEqual(await column(), '0px', 'the page keeps a right column while the pane is open');
    // Closing: the pane stays mounted while it slides out, then goes; the column eases back to nothing.
    const closing = await toggle();
    assert.deepEqual([closing.hidden, closing.anims], [false, [240]], 'the pane animates out');
    await page.waitForFunction(() => document.querySelector('#am-nowplaying').hidden && getComputedStyle(document.querySelector('.am-layout')).gridTemplateColumns.split(' ').pop() === '0px');
    // Reduced motion switches at once, with no animation (after the closing slide's class has gone, 320ms).
    await page.waitForFunction(() => !document.body.classList.contains('am-np-anim'));
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const still = await toggle();
    assert.deepEqual([still.hidden, still.anims, still.cls], [false, [], false], 'no animation with reduced motion');
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await settingsWindow.pick('npLayout', 'Yüzen kart');
    await page.evaluate(() => document.querySelector('#am-player [data-am-button="nowplaying"]').click());
    await page.waitForFunction(() => document.querySelector('#am-nowplaying').hidden);
  });

  await check('a result\'s menu that opens a cached page closes the live results', async () => {
    // Spotify ignores presses and focus outside its results while a result's menu is open. On a page it has cached the
    // route changes before that menu goes, and the menu hands focus back to the results, which stayed open.
    const back = await page.evaluate(() => Spicetify.Platform.History.location.pathname + Spicetify.Platform.History.location.search);
    const leaveFromMenu = focusMenu => page.evaluate(focusMenu => {
      const root = document.createElement('div'); root.setAttribute('data-tippy-root', ''); root.className = 'mock-result-menu';
      root.innerHTML = '<ul role="menu"><li role="presentation"><a role="menuitem" tabindex="-1" href="#">Go to album</a></li></ul>'; document.body.append(root);
      if (focusMenu) root.querySelector('a').focus();
      Spicetify.Platform.History.push('/collection/tracks');
      setTimeout(() => { const list = document.querySelector('#search-dropdown [data-overlayscrollbars-viewport]'); if (focusMenu && list) { list.tabIndex = -1; list.focus(); } root.remove(); }, 150);
    }, focusMenu);
    await page.fill('#global-nav-bar input', 'sena');
    await leaveFromMenu(true);
    await page.waitForFunction(() => !document.getElementById('search-dropdown'), null, { timeout: 2000 });
    // Focus in the field keeps them, as without the theme.
    await page.fill('#global-nav-bar input', 'sena');
    await leaveFromMenu(false);
    await page.waitForTimeout(400);
    assert.equal(await page.evaluate(() => !!document.getElementById('search-dropdown') && document.activeElement.matches('#global-nav-bar input')), true);
    await page.mouse.click(700, 500);
    await page.waitForFunction(() => !document.getElementById('search-dropdown'));
    await page.evaluate(back => Spicetify.Platform.History.push(back), back);
  });

  await check('Liked Songs: Music\'s Favourite Songs cover, and a star for Recents\' "added" check', async () => {
    const r = await page.evaluate(async () => {
      const host = document.createElement('div'); host.id = 'mock-liked'; host.style.cssText = 'position:fixed;left:0;top:0;width:120px';
      host.innerHTML = '<img src="https://misc.scdn.co/liked-songs/liked-songs-300.png" width="64" height="64"><div><svg data-encore-id="icon" role="img" viewBox="0 0 16 16" width="16" height="16"><path d="M0 8a8 8 0 1 1 16 0A8 8 0 0 1 0 8m11.748-1.97a.75.75 0 0 0-1.06-1.06l-4.47 4.47-1.405-1.406a.75.75 0 1 0-1.061 1.06l2.466 2.467 5.53-5.53z"/></svg></div><button><svg data-encore-id="icon" viewBox="0 0 16 16"><path d="M0 8a8 8 0 1 1 16 0A8 8 0 0 1 0 8m11.748-1.97z"/></svg></button>';
      document.body.append(host);
      const img = host.querySelector('img'), [badge, inButton] = host.querySelectorAll('svg'), cs = n => getComputedStyle(n);
      const out = { content: cs(img).content, mask: cs(badge).maskImage, path: cs(badge.firstChild).display, buttonMask: cs(inButton).maskImage };
      host.remove(); return out;
    });
    assert.match(r.content, /^url\("data:image\/svg\+xml.*fa233b/, 'the cover is the star tile');
    assert.match(r.mask, /svg/, 'the check circle is masked to a star');
    assert.equal(r.path, 'none', "Spotify's check is not drawn");
    assert.equal(r.buttonMask, 'none', 'a save button keeps its own rules');
  });
  await check('window buttons (#200): macOS traffic lights replace Windows\' caption buttons, on Windows only', async () => {
    // Not on macOS (or Linux): no row, no lights, Spotify's buttons untouched.
    assert.equal(await page.evaluate(() => [!!document.getElementById('am-traffic'), document.body.classList.contains('am-windows'), !!Spicetify.Platform.NativeAPI].join()), 'false,false,false');
    assert.equal(await page.evaluate(() => { window.__menuItems.find(i => ['mcloud Ayarları', 'mcloud Settings'].includes(i.name)).onClick(); const r = !!document.querySelector('#am-settings .am-settings-row[data-key="windowButtons"]'); document.querySelector('#am-settings .am-settings-close')?.click(); return r; }), false);
    const win = await browser.newPage({ viewport: { width: 1440, height: 900 } }), winErrors = [], url = pathToFileURL(path.join(here, 'preview.html')).href + '?os=windows';
    win.on('pageerror', e => winErrors.push(e.message));
    const ws = settingsOf(win), box = () => win.evaluate(() => { const b = document.getElementById('am-traffic'); if (!b?.isConnected) return null;
      return { side: b.dataset.side, rects: [...b.children].map(c => { const r = c.getBoundingClientRect(); return [r.left, r.top, r.width, r.height].map(Math.round); }), w: innerWidth, max: b.classList.contains('am-traffic-max'),
        body: ['am-traffic', 'am-traffic-right', 'am-windows'].filter(c => document.body.classList.contains(c)).join(), drag: getComputedStyle(b.firstChild).webkitAppRegion }; });
    const native = () => win.evaluate(() => [window.__win.buttons, window.__win.height, getComputedStyle(document.getElementById('mock-caption')).display]);
    try {
      await win.goto(url);
      await win.waitForSelector('body.am-ready #am-sidebar');
      // Windows' own buttons by default, and nothing sent to Spotify's shell.
      assert.equal(await ws.state('windowButtons'), 'Windows');
      await ws.close();
      assert.deepEqual([await box(), await win.evaluate(() => window.__win.calls.length), await win.evaluate(() => document.body.classList.contains('am-windows'))], [null, 0, true]);
      await ws.pick('windowButtons', 'macOS, solda');
      // Spotify's macOS position: 14px discs 23px apart, centred 32px down and 26px in; the native strip is hidden and 1px.
      let b = await box();
      assert.deepEqual(b.rects, [[19, 25, 14, 14], [42, 25, 14, 14], [65, 25, 14, 14]]);
      assert.equal(b.body, 'am-traffic'); assert.equal(b.drag, 'no-drag');
      assert.deepEqual(await native(), [false, 1, 'none']);
      // #214: the sidebar's drag strip comes after the lights in the document (they were appended first), so a no-drag
      // hole inside it covers them; on the right (and with Windows' buttons) there is none.
      assert.deepEqual(await win.evaluate(() => { const h = document.querySelector('#am-sidebar .am-drag > .am-drag-hole'), r = h.getBoundingClientRect(), d = document.querySelector('#am-traffic').getBoundingClientRect();
        return [getComputedStyle(h).webkitAppRegion, r.left <= d.left && r.top <= d.top && r.right >= d.right && r.bottom >= d.bottom]; }), ['no-drag', true]);
      // #216: under Spotify's modals and our settings window and sheets, over the player.
      assert.deepEqual(await win.evaluate(() => { const z = +getComputedStyle(document.getElementById('am-traffic')).zIndex; return [z > 60, z < 65]; }), [true, true]);
      // Glyphs show on all three while the pointer is over the group.
      const glyph = () => win.evaluate(() => [...document.querySelectorAll('#am-traffic svg')].map(s => getComputedStyle(s).opacity).join());
      assert.equal(await glyph(), '0,0,0');
      await win.hover('#am-traffic .am-traffic-minimize');
      assert.equal(await glyph(), '1,1,1');
      if (shots) await win.screenshot({ path: path.join(shots, 'traffic-lights-hover.png') });
      // Red closes (or hides to tray when closeToTray is on), yellow minimises, green maximises and restores (its arrows turn inward).
      await win.click('#am-traffic .am-traffic-close');
      await win.waitForFunction(() => window.__win.calls.some(c => c[0] === 'close'));
      await win.click('#am-traffic .am-traffic-minimize'); await win.click('#am-traffic .am-traffic-zoom');
      await win.waitForFunction(() => document.getElementById('am-traffic').classList.contains('am-traffic-max'));
      assert.equal(await win.evaluate(() => getComputedStyle(document.querySelector('#am-traffic .am-traffic-in')).display), 'inline');
      await win.click('#am-traffic .am-traffic-zoom');
      await win.waitForFunction(() => !document.getElementById('am-traffic').classList.contains('am-traffic-max'));
      await win.evaluate(() => { window.__win.closeToTray = true; });
      await win.click('#am-traffic .am-traffic-close');
      await win.waitForFunction(() => window.__win.calls.some(c => c[0] === 'state' && c[1] === 4));
      await win.evaluate(() => { window.__win.closeToTray = false; });
      assert.deepEqual(await win.evaluate(() => window.__win.calls.filter(c => c[0] === 'close' || c[0] === 'state')), [['close'], ['state', 3], ['state', 2], ['state', 1], ['state', 4]]);
      // Spotify's own calls (its cinema view shows the buttons again when it closes; a zoom sets the strip) keep them hidden.
      await win.evaluate(() => { Spicetify.Platform.NativeAPI.setWindowButtonsVisibility(true); Spicetify.Platform.ControlMessageAPI.setTitlebarHeight(80); });
      assert.deepEqual(await native(), [false, 1, 'none']);
      // In the background the discs turn grey, as on macOS.
      const fill = () => win.evaluate(() => getComputedStyle(document.querySelector('#am-traffic .am-traffic-close')).backgroundColor);
      await win.mouse.move(700, 500);
      const active = await fill();
      await win.evaluate(() => { document.hasFocus = () => false; dispatchEvent(new Event('blur')); });
      assert.notEqual(await fill(), active); assert.match(await fill(), /rgb\(70, 70, 70\)/);
      await win.evaluate(() => { document.hasFocus = () => true; dispatchEvent(new Event('focus')); });
      if (shots) await win.screenshot({ path: path.join(shots, 'traffic-lights-left.png') });
      // On the right: the toolbar keeps clear of them, in less room than Windows' three buttons.
      await ws.pick('windowButtons', 'macOS, sağda');
      b = await box();
      assert.equal(b.w - b.rects[2][0] - 14, 19);
      assert.equal(b.body, 'am-traffic,am-traffic-right,am-windows');
      assert.equal(await win.evaluate(() => getComputedStyle(document.getElementById('global-nav-bar')).right), '96px');
      assert.equal(await win.evaluate(() => getComputedStyle(document.querySelector('.am-drag-hole')).display), 'none');
      // Back to Windows': the lights go and Spotify's buttons come back at the height it last asked for.
      await ws.pick('windowButtons', 'Windows');
      assert.equal(await box(), null);
      assert.deepEqual(await native(), [true, 80, 'block']);
      assert.equal(await win.evaluate(() => document.body.classList.contains('am-windows')), true);
      // The caption backing as the toolbar's Liquid Glass: two shapes on the frosted capsules' slots, which go.
      await ws.pick('captionGlass', 'Liquid Glass');
      assert.deepEqual(await win.evaluate(() => [...document.querySelectorAll('#am-caption-glass > .am-tglass')].map(g => { const r = g.getBoundingClientRect(); return [r.top, r.height, Math.round(r.width)]; })), [[16, 32, 46], [16, 32, 134]]);
      assert.equal(await win.evaluate(() => document.body.classList.contains('am-caption-liquid')), true);
      await ws.pick('windowButtons', 'macOS, sağda');
      assert.equal(await win.evaluate(() => !!document.getElementById('am-caption-glass')), false);
      await ws.pick('windowButtons', 'Windows');
      await ws.pick('captionGlass', 'Buzlu');
      assert.equal(await win.evaluate(() => !!document.getElementById('am-caption-glass') || document.body.classList.contains('am-caption-liquid')), false);
      // Option C: the strip hidden, our own "…" and minimise/maximise/close (no-drag, under modals), which work as the lights do.
      await ws.pick('windowButtons', 'Windows, mcloud');
      assert.deepEqual(await native(), [false, 1, 'none']);
      assert.deepEqual(await win.evaluate(() => { const c = document.getElementById('am-caption'), z = +getComputedStyle(c).zIndex;
        return [[...c.querySelectorAll('.am-caption-strip button')].map(b => getComputedStyle(b).webkitAppRegion).join(), z > 60 && z < 65, document.body.classList.contains('am-traffic')]; }), ['no-drag,no-drag,no-drag', true, false]);
      const before = await win.evaluate(() => window.__win.calls.length);
      await win.click('#am-caption .am-caption-minimize'); await win.click('#am-caption .am-caption-zoom');
      await win.waitForFunction(() => document.getElementById('am-caption').classList.contains('am-caption-max'));
      await win.click('#am-caption .am-caption-zoom');
      await win.click('#am-caption .am-caption-close');
      await win.waitForFunction(n => window.__win.calls.slice(n).some(c => c[0] === 'close'), before);
      await win.evaluate(() => { window.__win.closeToTray = true; });
      await win.click('#am-caption .am-caption-close');
      await win.waitForFunction(n => window.__win.calls.slice(n).some(c => c[0] === 'state' && c[1] === 4), before);
      await win.evaluate(() => { window.__win.closeToTray = false; });
      assert.deepEqual(await win.evaluate(n => window.__win.calls.slice(n).filter(c => c[0] === 'close' || c[0] === 'state'), before), [['state', 3], ['state', 2], ['state', 1], ['close'], ['state', 4]]);
      await win.click('#am-caption .am-caption-more');
      assert.equal(await win.evaluate(() => !document.getElementById('am-popover').hidden && document.getElementById('am-popover').textContent.includes('mcloud')), true);
      await win.keyboard.press('Escape');
      // Full screen hides them, their glass too, until the pointer reaches them, as it does the lights (#266).
      const drawn = () => win.evaluate(() => { const c = document.getElementById('am-caption'); c.getAnimations().forEach(a => a.finish()); return [getComputedStyle(c).opacity, !!document.getElementById('am-caption-glass'), c.classList.contains('am-caption-max')]; });
      const full = on => win.evaluate(async on => { const done = new Promise(r => document.addEventListener('fullscreenchange', () => requestAnimationFrame(() => requestAnimationFrame(r)), { once: true })); await (on ? document.documentElement.requestFullscreen() : document.exitFullscreen()); await done; }, on);
      await ws.pick('captionGlass', 'Liquid Glass');
      await win.mouse.move(700, 500);
      assert.deepEqual(await drawn(), ['1', true, false]);
      await full(true);
      // "…" still has the keyboard's focus from its menu above, which keeps them in view.
      assert.deepEqual(await drawn(), ['1', false, true]);
      await win.evaluate(() => document.activeElement.blur());
      assert.deepEqual(await drawn(), ['0', false, true]);
      await win.hover('#am-caption .am-caption-zoom');
      assert.deepEqual(await drawn(), ['1', false, true]);
      await win.click('#am-caption .am-caption-zoom'); // restores the window, as it does when maximised
      await win.waitForFunction(() => !document.fullscreenElement);
      await win.mouse.move(700, 500);
      await win.waitForFunction(() => !document.getElementById('am-caption').classList.contains('am-caption-fs') && document.getElementById('am-caption-glass'));
      assert.deepEqual(await drawn(), ['1', true, false]);
      // Picked while already in full screen: the lights and the theme's buttons both start hidden.
      await full(true);
      await ws.pick('windowButtons', 'macOS, sağda'); await win.mouse.move(700, 500);
      assert.equal(await win.evaluate(() => { const t = document.getElementById('am-traffic'); t.getAnimations().forEach(a => a.finish()); return getComputedStyle(t).opacity; }), '0');
      await ws.pick('windowButtons', 'Windows, mcloud'); await win.mouse.move(700, 500);
      assert.equal((await drawn())[0], '0');
      await full(false);
      await ws.pick('captionGlass', 'Buzlu');
      // Docked Now Playing: the artwork starts under the capsule (52px), and under Spotify's grey strip (64px) with its buttons.
      const dockedTop = () => win.evaluate(() => { const b = document.body.classList, had = ['am-np-beside', 'am-np-docked'].filter(c => !b.contains(c));
        b.add(...had); const v = getComputedStyle(document.querySelector('#am-nowplaying .am-np-body')).paddingTop; b.remove(...had); return v; });
      assert.equal(await dockedTop(), '52px');
      await ws.pick('windowButtons', 'Windows');
      assert.equal(await dockedTop(), '64px');
      assert.deepEqual([await win.evaluate(() => !!document.getElementById('am-caption')), await native()], [false, [true, 80, 'block']]);
      // Saved: the lights come back on the next start and hide the buttons again (Spotify starts with them shown).
      await ws.pick('windowButtons', 'macOS, solda');
      await win.goto(url); await win.waitForSelector('#am-traffic');
      assert.deepEqual(await native(), [false, 1, 'none']);
      // A start with Windows' buttons picked after they were hidden (a reload keeps the shell's state) shows them once.
      await win.evaluate(() => localStorage.setItem('mcloud:settings', JSON.stringify({ ...JSON.parse(localStorage.getItem('mcloud:settings')), windowButtons: 'windows' })));
      await win.goto(url); await win.waitForSelector('body.am-ready #am-sidebar');
      assert.deepEqual(await win.evaluate(() => [window.__win.calls.filter(c => c[0] === 'buttons').map(c => c[1]).join(), localStorage.getItem('mcloud:caption-hidden')]), ['true', null]);
      await win.goto(url); await win.waitForSelector('body.am-ready #am-sidebar');
      assert.equal(await win.evaluate(() => window.__win.calls.length), 0);
      assert.deepEqual(winErrors, []);
    } finally { await win.close(); }
  });
  await check('Encore\'s inline tooltips (Home\'s "New release from" card, #199) are glass in 12px text', async () => {
    const r = await page.evaluate(async () => {
      const section = window.mockSpotlight(document.querySelector('.mock-page'), { tooltip: 'save' }), tip = section.querySelector('[role="tooltip"]');
      const out = { filter: getComputedStyle(tip).backdropFilter, font: getComputedStyle(tip.firstElementChild).fontSize, radius: getComputedStyle(tip).borderTopLeftRadius };
      section.remove(); return out;
    });
    assert.match(r.filter, /blur/, 'the inline tooltip is glass');
    assert.equal(r.font, '12px');
    assert.equal(r.radius, '8px');
  });
  await check('Home (#199): the "New release from" card is Music\'s Latest Release, with Apple\'s buttons', async () => {
    const r = await page.evaluate(async () => {
      const section = window.mockSpotlight(document.querySelector('.mock-page')), card = section.querySelector('a[data-encore-id="box"]');
      await new Promise(requestAnimationFrame);
      const cs = (n, p) => getComputedStyle(n)[p], b = document.body.classList;
      const play = card.querySelector('button[data-encore-id="buttonPrimary"] > span'), [save, share] = card.querySelectorAll('button[data-encore-id="buttonTertiary"]');
      const look = () => ({ bg: cs(card, 'backgroundColor'), playBg: cs(play, 'backgroundColor'), playPos: cs(play.closest('[data-encore-id="tooltipTrigger"]'), 'position'),
        saveMask: cs(save.querySelector('svg'), 'maskImage'), shareMask: cs(share.querySelector('svg'), 'maskImage'), title: cs(card.querySelector('#promotion-default-native-title'), 'fontSize') });
      const apple = b.contains('am-home-apple'), out = {}; b.add('am-home-apple'); out.apple = look();
      b.remove('am-home-apple'); out.spotify = look(); b.toggle('am-home-apple', apple);
      section.remove(); return out;
    });
    assert.equal(r.apple.bg, 'rgba(0, 0, 0, 0)', 'no plate behind the card');
    assert.equal(r.apple.playPos, 'absolute', 'play sits on the artwork');
    assert.equal(r.apple.title, '15px', "Music's Latest Release type");
    assert.notEqual(r.apple.playBg, 'rgb(255, 255, 255)', "play is not Spotify's white circle");
    assert.match(r.apple.saveMask, /url\(/, 'save is the star');
    assert.equal(r.apple.shareMask, 'none', 'share keeps its glyph');
    assert.equal(r.spotify.saveMask, 'none', "Spotify's Home style keeps Spotify's buttons");
    assert.equal(r.spotify.playBg, 'rgb(255, 255, 255)');
  });
  await check('Song Suggestions (#250): Recommended and Find more are Music\'s two-column card', async () => {
    // Spotify 1.3.11's markup: the lists hold their height on a size-contained wrapper; Find more's field, a "See all"
    // view's back button and its results are siblings, the results held at 418px.
    await page.evaluate(() => {
      Spicetify.Platform.History.push('/playlist/mock');
      const row = (n, explicit) => `<div role="row"><div class="main-trackList-trackListRow main-trackList-trackListRowGrid" role="presentation"><div class="main-trackList-rowSectionStart" role="gridcell" aria-colindex="1"><div class="mock-art"><img class="main-image-image main-trackList-rowImage" width="40" height="40"></div><div class="main-trackList-rowMainContent"><div class="mock-title">Song ${n}</div><span>${explicit ? '<span data-encore-id="tagIcon" aria-label="Explicit">E</span>' : ''}</span><span class="mock-artist"><a href="/artist/a">Artist</a></span></div></div><div class="main-trackList-rowSectionVariable" role="gridcell" aria-colindex="2"><a href="/album/a">Album</a></div><div class="main-trackList-rowSectionEnd" role="gridcell" aria-colindex="3"><button data-testid="add-to-playlist-button" data-encore-id="buttonSecondary">Add</button></div></div></div>`;
      const list = rows => `<div class="main-trackList-trackListContainer"><div role="grid" class="main-trackList-trackList" style="--grid-template-columns:[first] 4fr [var1] 2fr [last] 1fr"><div class="main-rootlist-wrapper" style="height:560px" data-scroll-size-contained><div class="main-rootlist-topSentinel" role="presentation" style="height:560px"></div><div role="presentation">${rows}</div><div class="main-rootlist-bottomSentinel" role="presentation"></div></div></div></div>`;
      const rows = Array.from({ length: 10 }, (_, i) => row(i + 1, i === 0)).join('');
      document.querySelector('[data-testid="playlist-page"]').insertAdjacentHTML('beforeend', `<div class="mock-suggest">
        <style>.mock-suggest .main-rootlist-wrapper{position:relative;contain:size}.mock-suggest :is(.main-rootlist-topSentinel,.main-rootlist-bottomSentinel){position:absolute}.mock-suggest .main-trackList-trackListRowGrid{display:grid;grid-template-columns:var(--grid-template-columns);gap:16px;padding:0 16px;height:56px;align-items:center}.mock-suggest .main-trackList-rowSectionStart{display:flex;gap:12px;align-items:center}.mock-suggest .main-trackList-rowMainContent{display:grid;grid-template:"title title" "badges subtitle"/auto 1fr}.mock-suggest .main-trackList-rowMainContent > :nth-child(2){grid-area:badges}.mock-suggest .main-trackList-rowMainContent > :last-child{grid-area:subtitle}.mock-suggest .playlist-playlist-playlistInlineCurationSection{display:flex;justify-content:space-between}.mock-suggest .playlist-playlist-playlistInlineCurationBackButton{display:flex;margin:16px 0;border-radius:9999px}</style>
        <div class="playlist-playlist-sectionGrid playlistRecommenderContainer"><div class="playlist-playlist-sectionTitleWrapper"><div class="playlist-playlist-header"><span>Önerilen</span><span class="playlist-playlist-subtitle">Bu listeye göre</span></div></div>${list(rows)}<button data-encore-id="buttonTertiary">Yenile</button></div>
        <section class="playlist-playlist-playlistInlineCurationSection"><div class="playlist-playlist-playlistInlineCurationWrapper"><h2 class="playlist-playlist-playlistInlineCurationTitle">Listen için bir şeyler bulalım</h2><div role="search"><input></div></div><button class="playlist-playlist-playlistInlineCurationCloseButton"><svg viewBox="0 0 24 24" width="24" height="24"></svg></button></section>
        <button class="playlist-playlist-playlistInlineCurationBackButton">Tüm şarkılar</button>
        <div class="playlist-playlist-searchResultListContainer" data-testid="playlist-inline-curation-results" style="min-height:418px">${list(`<div role="row"><div data-testid="playlist-inline-curation-artist" role="presentation">Sanatçı</div></div>` + rows)}</div></div>`);
    });
    const look = () => page.evaluate(() => {
      const card = document.querySelector('.mock-suggest .playlistRecommenderContainer'), rect = e => e.getBoundingClientRect(), cs = getComputedStyle;
      const [a, b] = card.querySelectorAll('.main-trackList-trackListRow'), wrapper = card.querySelector('.main-rootlist-wrapper'), add = a.querySelector('[data-testid="add-to-playlist-button"]');
      const refresh = card.querySelector(':scope > button'), results = document.querySelector('.mock-suggest [data-testid="playlist-inline-curation-results"]'), artist = results.querySelector('[role="row"]');
      const tag = a.querySelector('[data-encore-id="tagIcon"]'), title = a.querySelector('.mock-title'), sub = a.querySelector('.mock-artist');
      return { sameLine: Math.round(rect(a).top) === Math.round(rect(b).top), wrapperFits: Math.abs(rect(wrapper).height - rect(wrapper.children[1]).height) < 1,
        album: cs(a.querySelector('.main-trackList-rowSectionVariable')).display, addFont: cs(add).fontSize, addMask: cs(add, '::before').maskImage.startsWith('url('),
        refreshTop: rect(refresh).bottom < rect(a).top && rect(refresh).right > rect(b).right - 30, badgeInline: rect(tag).top < rect(sub).top && rect(tag).left > rect(title).right - 1,
        artistSpans: Math.round(rect(artist).width) === Math.round(rect(results.querySelector('.main-rootlist-wrapper')).width), resultsFit: cs(results).minHeight,
        cardBg: cs(card).backgroundColor !== 'rgba(0, 0, 0, 0)', backRadius: cs(document.querySelector('.mock-suggest .playlist-playlist-playlistInlineCurationBackButton')).borderTopLeftRadius };
    });
    assert.equal(await settingsWindow.state('suggestStyle'), 'Apple Music');
    assert.deepEqual(await look(), { sameLine: true, wrapperFits: true, album: 'none', addFont: '0px', addMask: true, refreshTop: true, badgeInline: true, artistSpans: true, resultsFit: '0px', cardBg: true, backRadius: '0px' });
    // Spotify's way keeps Spotify's list: one song a row, the album column and the Add pill.
    await settingsWindow.pick('suggestStyle', 'Spotify');
    const spotify = await look();
    assert.equal(spotify.sameLine, false);
    assert.notEqual(spotify.album, 'none');
    assert.notEqual(spotify.addFont, '0px');
    assert.equal(spotify.cardBg, false);
    await settingsWindow.pick('suggestStyle', 'Apple Music');
    assert.equal(await page.evaluate(() => document.body.classList.contains('am-suggest-apple')), true);
    await page.evaluate(() => document.querySelector('.mock-suggest').remove());
  });
  await check('no runtime errors', async () => assert.deepEqual(errors, []));
} finally {
  await browser.close();
}
