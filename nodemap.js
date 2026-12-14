const mapGap = 12;
const mapPadding = 80;
const linkPull = 0.08;
const anchorPull = 0.02;
const gravityPull = 0.002;
const simulationSteps = 400;
const widePull = 0.003;
const hullMargin = 40;
const cornerRadius = 16;
const cardMinWidth = 160;
const cardMaxWidth = 380;
const cardFill = 0.8;
const tweetMaxWidth = 200;
const startTop = 40;
const bskyAccounts = { yimiru: 'ph-wa-yimiru.bsky.social' };
const tweetCount = 2;
const moldColors = { hazuqu: '#00F', sian: '#fdcb06', yimiru: '#707070' };
const moldNeutral = '#FFF';
const moldOpacity = 0.4;
const moldWidth = 1;
const moldReach = 40;
const subMoldWidth = 5;
const moldTip = 10;
const moldBlur = 0;
const moldDot = 3;

const headerSlot = document.querySelector('.ヘッダーの置き場');
if (headerSlot) headerSlot.append(document.getElementById("ヘッダー"));

function layoutMap(map, fit = true) {
  const items = new Map([...map.querySelectorAll('.地図のノード')].map(el => {
    const only = el.children.length === 1 && el.firstElementChild;
    el.classList.toggle('リンクのノード', only?.tagName === 'A' && el.textContent.trim() === only.textContent.trim());
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    return [el.dataset.ノード, { el, w, h, r: Math.hypot(w, h) / 2 * (parseFloat(getComputedStyle(el).scale) || 1) }];
  }));
  const all = [...items.values()];
  const cards = all.filter(item => item.el.classList.contains('地図のカード'));
  const fixed = all.filter(item => !cards.includes(item));
  const ownersOf = item => (item.el.dataset.つながり ?? '').split(' ').map(id => items.get(id)).filter(Boolean);
  const links = fixed.flatMap(item => ownersOf(item).map(owner => [owner, item]));
  const home = items.get(document.getElementById('index')?.dataset.ノード) ?? fixed[0];
  const placed = [];

  const settle = (item, x, y) => {
    item.x = x;
    item.y = y;
    placed.push(item);
  };
  const pushOut = (item, from, angle, d = 0) => {
    const x = from.x + Math.cos(angle) * d;
    const y = from.y + Math.sin(angle) * d;
    return placed.every(p => Math.hypot(p.x - x, p.y - y) >= p.r + item.r + mapGap) ? settle(item, x, y) : pushOut(item, from, angle, d + 4);
  };
  const childrenOf = parent => fixed.filter(c => c !== home && ownersOf(c)[0] === parent);
  const mass = item => item.r ** 2
    + cards.reduce((sum, c) => ownersOf(c).includes(item) ? sum + c.r ** 2 / ownersOf(c).length : sum, 0)
    + childrenOf(item).reduce((sum, c) => sum + mass(c), 0);
  const compass = { 上: -90, 右上: -45, 右: 0, 右下: 45, 下: 90, 左下: 135, 左: 180, 左上: -135 };
  const spread = (parent, from, to) => {
    const raw = childrenOf(parent);
    const hint = c => c.el.dataset.向き in compass
      ? compass[c.el.dataset.向き] * Math.PI / 180
      : from + (to - from) * (raw.indexOf(c) + 0.5) / raw.length;
    const turn = a => ((a - from) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI);
    const children = [...raw].sort((a, b) => turn(hint(a)) - turn(hint(b)));
    const sectors = children.reduce((list, c) => {
      const start = list.length ? list.at(-1).end : from;
      return [...list, { c, start, end: start + (to - from) * mass(c) / children.reduce((sum, o) => sum + mass(o), 0) }];
    }, []);
    const offset = parent === home
      ? Math.atan2(...sectors.reduce(([s, k], { c, start, end }) => [s + Math.sin(hint(c) - (start + end) / 2), k + Math.cos(hint(c) - (start + end) / 2)], [0, 0]))
      : 0;
    sectors.forEach(({ c, start, end }) => {
      pushOut(c, parent, (start + end) / 2 + offset);
      spread(c, start + offset, end + offset);
    });
  };
  settle(home, 0, 0);
  spread(home, -Math.PI / 2, Math.PI * 1.5);
  fixed.filter(item => item.x === undefined).forEach((item, i) => pushOut(item, home, i * 2.39996));
  fixed.forEach(item => item.anchor = { x: item.x, y: item.y });

  const crowd = new Map();
  cards.forEach(item => {
    const owners = ownersOf(item);
    const around = owners.length ? owners : [home];
    owners.forEach(owner => links.push([owner, item]));
    const key = item.el.dataset.つながり;
    const k = crowd.get(key) ?? 0;
    crowd.set(key, k + 1);
    const cx = around.reduce((sum, a) => sum + a.x, 0) / around.length;
    const cy = around.reduce((sum, a) => sum + a.y, 0) / around.length;
    const angle = (around[0] === home ? 0 : Math.atan2(cy - home.y, cx - home.x)) + Math.sin(k * 2.39996) * Math.PI / 2;
    const d = around[0].r + item.r + mapGap + k * item.r / 2;
    item.x = cx + Math.cos(angle) * d;
    item.y = cy + Math.sin(angle) * d;
  });

  const move = (item, dx, dy) => {
    if (item === home) return;
    item.x += dx;
    item.y += dy;
  };
  const shares = (a, b) => {
    const weight = (x, other) => x === home || (!cards.includes(x) && cards.includes(other)) ? 0 : 1;
    const wa = weight(a, b);
    const wb = weight(b, a);
    return wa + wb ? [wa / (wa + wb), wb / (wa + wb)] : [0, 0];
  };
  const separate = () => all.forEach((a, i) => all.slice(i + 1).forEach(b => {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const d = Math.hypot(dx, dy) || 0.01;
    const overlap = a.r + b.r + mapGap - d;
    if (overlap <= 0) return;
    const [sa, sb] = shares(a, b);
    move(a, -dx / d * overlap * sa, -dy / d * overlap * sa);
    move(b, dx / d * overlap * sb, dy / d * overlap * sb);
  }));
  const pull = () => {
    links.forEach(([a, b]) => {
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const d = Math.hypot(dx, dy) || 0.01;
      const stretch = (d - a.r - b.r - mapGap) * linkPull;
      const [sa, sb] = shares(a, b);
      move(a, dx / d * stretch * sa, dy / d * stretch * sa);
      move(b, -dx / d * stretch * sb, -dy / d * stretch * sb);
    });
    fixed.forEach(item => move(item, (item.anchor.x - item.x) * anchorPull, (item.anchor.y - item.y) * anchorPull));
    fixed.forEach(item => move(item, -item.x * gravityPull, -item.y * gravityPull));
    all.forEach(item => move(item, 0, -item.y * widePull));
  };
  const simulate = step => {
    if (step >= simulationSteps) return;
    if (step < simulationSteps * 0.8) pull();
    separate();
    simulate(step + 1);
  };
  simulate(0);

  const clear = (item, x, y) => all.every(o => o === item || Math.hypot(o.x - x, o.y - y) >= o.r + item.r + mapGap - 1);
  const escape = (item, from, ring = 0, step = 0) => {
    const pitch = (item.r + mapGap) / 3;
    const d = ring * pitch;
    const count = Math.max(1, Math.ceil(2 * Math.PI * d / pitch));
    if (step >= count) return escape(item, from, ring + 1, 0);
    const angle = step / count * 2 * Math.PI;
    const x = from.x + Math.cos(angle) * d;
    const y = from.y + Math.sin(angle) * d;
    if (!clear(item, x, y)) return escape(item, from, ring, step + 1);
    item.x = x;
    item.y = y;
  };
  cards.forEach(item => clear(item, item.x, item.y) || escape(item, { x: item.x, y: item.y }));

  const left = Math.min(...all.map(p => p.x - (p.r + hullMargin))) - mapPadding;
  const top = Math.min(...all.map(p => p.y - (p.r + hullMargin))) - mapPadding;
  const width = Math.max(...all.map(p => p.x + (p.r + hullMargin))) + mapPadding - left;
  const height = Math.max(...all.map(p => p.y + (p.r + hullMargin))) + mapPadding - top;
  map.style.width = `${width}px`;
  map.style.height = `${height}px`;
  all.forEach(p => {
    p.el.style.left = `${p.x - left - p.w / 2}px`;
    p.el.style.top = `${p.y - top - p.h / 2}px`;
  });

  const rim = all.flatMap(a => Array.from({ length: 16 }, (_, i) => [
    a.x + Math.cos(i / 16 * 2 * Math.PI) * (a.r + hullMargin),
    a.y + Math.sin(i / 16 * 2 * Math.PI) * (a.r + hullMargin),
  ])).sort((p, q) => p[0] - q[0] || p[1] - q[1]);
  const keep = (chain, [x, y]) => {
    const [o, a] = chain.slice(-2);
    return chain.length >= 2 && (a[0] - o[0]) * (y - o[1]) - (a[1] - o[1]) * (x - o[0]) <= 0 ? keep(chain.slice(0, -1), [x, y]) : [...chain, [x, y]];
  };
  const hull = [...rim.reduce(keep, []).slice(0, -1), ...[...rim].reverse().reduce(keep, []).slice(0, -1)];
  const cells = all.map(a => all.reduce((poly, b) => {
    if (b === a) return poly;
    const nx = b.x - a.x;
    const ny = b.y - a.y;
    const c = (b.x * b.x + b.y * b.y - a.x * a.x - a.y * a.y - b.r * b.r + a.r * a.r) / 2;
    return poly.flatMap((p, i) => {
      const q = poly[(i + 1) % poly.length];
      const pv = p[0] * nx + p[1] * ny - c;
      const qv = q[0] * nx + q[1] * ny - c;
      const cut = pv * qv < 0 ? [[p[0] + (q[0] - p[0]) * pv / (pv - qv), p[1] + (q[1] - p[1]) * pv / (pv - qv)]] : [];
      return pv <= 0 ? [p, ...cut] : cut;
    });
  }, hull));

  const svg = map.querySelector('.地図の線');
  svg.setAttribute('width', width);
  svg.setAttribute('height', height);
  const toward = (from, to, ox, oy) => {
    const d = Math.hypot(to[0] - from[0], to[1] - from[1]) || 1;
    const t = Math.min(cornerRadius, d / 2) / d;
    return [from[0] + (to[0] - from[0]) * t - ox, from[1] + (to[1] - from[1]) * t - oy];
  };
  const rounded = (poly, ox, oy) => poly.map((v, i) =>
    `${i ? 'L' : 'M'} ${toward(v, poly[(i - 1 + poly.length) % poly.length], ox, oy)} Q ${v[0] - ox},${v[1] - oy} ${toward(v, poly[(i + 1) % poly.length], ox, oy)}`,
  ).join(' ') + ' Z';
  const familyOf = item => item.el.dataset.ノード in moldColors ? item.el.dataset.ノード : ownersOf(item)[0] ? familyOf(ownersOf(item)[0]) : '';
  const linkColor = ([a, b]) => moldColors[familyOf(a)] ?? moldColors[familyOf(b)] ?? moldNeutral;
  const at = item => [Math.round(item.x - left), Math.round(item.y - top)];
  const webAt = (c, arms) => {
    const [cx, cy] = at(c);
    const spokes = arms.map(({ to, color, reach }) => {
      const angle = Math.atan2(to.y - c.y, to.x - c.x);
      const half = Math.hypot(to.x - c.x, to.y - c.y) / 2;
      const point = r => [cx + Math.cos(angle) * r, cy + Math.sin(angle) * r];
      return { color, angle, tip: point(Math.min(reach * moldTip, half)), base: point(Math.min(reach, half)) };
    }).sort((u, v) => u.angle - v.angle);
    const xy = p => p.map(Math.round).join();
    return spokes.flatMap((s, i) => {
      const n = spokes[(i + 1) % spokes.length];
      const gap = ((n.angle - s.angle) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI);
      if (n === s || n.color !== s.color || gap >= Math.PI) return [];
      const deep = [0, 1].map(k => ([cx, cy][k] + (s.base[k] + n.base[k]) / 2) / 2);
      const side = [0, 1].map(k => (s.base[k] - n.base[k]) / 4);
      return [{ color: s.color, shape: `<path d="M ${cx},${cy} L ${xy(s.tip)} C ${xy(s.base)} ${xy(deep.map((v, k) => v + side[k]))} ${xy(deep)} C ${xy(deep.map((v, k) => v - side[k]))} ${xy(n.base)} ${xy(n.tip)} Z"/>` }];
    });
  };
  svg.innerHTML = `<defs><filter id="光" x="-50%" y="-50%" width="200%" height="200%"><feFlood flood-color="#fff" result="白"/><feComposite in="白" in2="SourceAlpha" operator="in" result="影"/><feGaussianBlur in="影" stdDeviation="30" result="ぼかし"/><feMerge><feMergeNode in="ぼかし"/><feMergeNode in="ぼかし"/><feMergeNode in="SourceGraphic"/></feMerge></filter><filter id="粘菌" filterUnits="userSpaceOnUse" x="0" y="0" width="${width}" height="${height}"><feGaussianBlur stdDeviation="${moldBlur}"/></filter></defs>` + Object.entries(Object.groupBy([
    ...links.map(([a, b]) => ({ color: linkColor([a, b]), shape: `<line x1="${at(a)[0]}" y1="${at(a)[1]}" x2="${at(b)[0]}" y2="${at(b)[1]}"/>` })),
    ...all.flatMap(p => webAt(p, links.filter(link => link.includes(p)).map(link => ({ to: link[0] === p ? link[1] : link[0], color: linkColor(link), reach: moldReach })))),
    ...links.flatMap(([a, b], i) => links.slice(i + 1).flatMap(([c, d]) => {
      const color = linkColor([a, b]);
      if ([a, b].some(e => e === c || e === d) || color !== linkColor([c, d])) return [];
      const den = (b.x - a.x) * (d.y - c.y) - (b.y - a.y) * (d.x - c.x);
      const t = ((c.x - a.x) * (d.y - c.y) - (c.y - a.y) * (d.x - c.x)) / den;
      const u = ((c.x - a.x) * (b.y - a.y) - (c.y - a.y) * (b.x - a.x)) / den;
      if (!(t > 0 && t < 1 && u > 0 && u < 1)) return [];
      return webAt({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }, [a, b, c, d].map(to => ({ to, color, reach: subMoldWidth })));
    })),
    ...all.flatMap(p => Object.entries(Object.groupBy(links.filter(link => link.includes(p)), linkColor))
      .filter(([, own]) => own.length === 1)
      .map(([color]) => ({ color, shape: `<circle cx="${at(p)[0]}" cy="${at(p)[1]}" r="${moldDot}"/>` }))),
  ], m => m.color)).map(([color, list]) => `<g fill="${color}" stroke="${color}" stroke-width="${moldWidth}" stroke-linecap="round" stroke-linejoin="round" opacity="${moldOpacity}" filter="url(#粘菌)">${list.map(m => m.shape).join('')}</g>`).join('') + cells.map((poly, i) => `<path data-ノード="${all[i].el.dataset.ノード}" d="${rounded(poly, left, top)}"/>`).join('');
  cells.forEach((poly, i) => {
    const p = all[i];
    p.el.style.clipPath = `path("${rounded(poly, p.x - p.w / 2, p.y - p.h / 2)}")`;
  });
  map.classList.add('配置済み');
  if (!fit) {
    if (location.search.includes('record')) map.dataset.配置 = JSON.stringify({
      width: map.style.width,
      height: map.style.height,
      svg: svg.innerHTML,
      nodes: Object.fromEntries(all.map((p, i) => [p.el.dataset.ノード, {
        left: p.el.style.left,
        top: p.el.style.top,
        width: p.el.style.width,
        clip: rounded(cells[i], p.x - p.w / 2, p.y - p.h / 2),
        size: `${p.el.offsetWidth} ${p.el.offsetHeight}`,
        link: p.el.classList.contains('リンクのノード'),
      }])),
    });
    return;
  }
  cells.forEach((poly, i) => {
    const p = all[i];
    if (!cards.includes(p)) return;
    const xs = poly.flatMap((v, k) => {
      const w = poly[(k + 1) % poly.length];
      return (v[1] - p.y) * (w[1] - p.y) <= 0 && v[1] !== w[1] ? [v[0] + (w[0] - v[0]) * (p.y - v[1]) / (w[1] - v[1])] : [];
    });
    p.el.style.width = `${Math.min(p.el.classList.contains('ツイート') ? tweetMaxWidth : cardMaxWidth, Math.max(cardMinWidth, (xs.length ? Math.max(...xs) - Math.min(...xs) : p.w) * cardFill))}px`;
  });
  layoutMap(map, false);
}

const mapBox = document.querySelector('.地図の外');
if (mapBox) {
  const map = mapBox.querySelector('.地図');
  const centerOn = (el, behavior, fromTop) => {
    const box = el.getBoundingClientRect();
    const origin = map.getBoundingClientRect();
    mapBox.scrollTo({
      left: box.left - origin.left + box.width / 2 - mapBox.clientWidth / 2,
      top: fromTop ? box.top - origin.top - startTop : box.top - origin.top + box.height / 2 - mapBox.clientHeight / 2,
      behavior,
    });
  };
  const hashTarget = hash => hash && document.getElementById(decodeURIComponent(hash.slice(1)));
  let touched = false;
  const center = () => {
    if (touched) return;
    const target = hashTarget(location.hash);
    const hold = frames => {
      if (touched || frames <= 0) return;
      centerOn(target || document.getElementById('index'), 'auto', !target);
      requestAnimationFrame(() => hold(frames - 1));
    };
    hold(30);
  };
  const baked = map.classList.contains('配置済み');
  if (!baked) layoutMap(map);
  center();
  Promise.all([document.fonts.ready, headerReady, ...Object.entries(bskyAccounts).map(([owner, handle]) =>
    fetch(`https://public.api.bsky.app/xrpc/app.bsky.feed.getAuthorFeed?actor=${handle}&limit=10&filter=posts_no_replies`, { signal: AbortSignal.timeout(5000) })
      .then(res => res.json())
      .then(json => {
        const old = [...map.querySelectorAll(`.ツイート[data-つながり="${owner}"]`)];
        const latest = [
          ...old.filter(el => !el.querySelector('a[href^="https://bsky.app"]')),
          ...json.feed.filter(f => !f.reason).map(({ post }) => {
            const media = post.embed?.media ?? post.embed;
            const [src, size] = [...(media?.images ?? []).map(img => [img.thumb, img.aspectRatio]), ...(media?.items ?? []).map(img => [img.thumbnail, img.aspectRatio]), ...(media?.thumbnail ? [[media.thumbnail, media.aspectRatio]] : [])][0] ?? [];
            const time = Date.parse(post.record.createdAt);
            const el = document.createElement('div');
            el.className = '地図のノード 地図のカード ツイート';
            el.dataset.つながり = owner;
            el.dataset.時刻 = time;
            el.innerHTML = `<a href="https://bsky.app/profile/${handle}/post/${post.uri.split('/').pop()}"><div class="ツイートの見出し 小さい文字"><span>@${handle}</span><span>${new Date(time).toLocaleDateString('ja-JP', { timeZone: 'Asia/Tokyo', month: '2-digit', day: '2-digit' })}</span></div><div class="ツイートの本文"><p></p>${src ? `<img alt="" src="${src}"${size ? ` width="${size.width}" height="${size.height}"` : ''}>` : ''}</div></a>`;
            el.querySelector('p').innerText = post.record.text;
            return el;
          }),
        ].sort((a, b) => b.dataset.時刻 - a.dataset.時刻).slice(0, tweetCount);
        const [now, before] = [latest, old].map(list => list.map(el => el.querySelector('a').href).join());
        if (now === before) return;
        old.forEach(el => el.remove());
        latest.forEach((el, i) => {
          el.dataset.ノード = `tweet-${owner}-${i}`;
          map.append(el);
        });
      })
      .catch(() => {}))]).then(() => {
    const stale = [...map.querySelectorAll('.地図のノード')].some(el => {
      const [w, h] = (el.dataset.寸法 ?? '').split(' ').map(Number);
      return !w || Math.abs(el.offsetWidth - w) > 2 || Math.abs(el.offsetHeight - h) > 2;
    });
    if (!baked || stale || location.search.includes('record')) layoutMap(map);
    requestAnimationFrame(center);
  });
  addEventListener('load', () => requestAnimationFrame(center));
  addEventListener('pageshow', () => requestAnimationFrame(center));
  mapBox.addEventListener('wheel', () => touched = true, { passive: true });
  mapBox.addEventListener('touchstart', () => touched = true, { passive: true });

  mapBox.addEventListener('pointerover', e => {
    const id = e.target.closest('.地図のカード:not(.独り言), .リンクのノード')?.dataset.ノード;
    mapBox.querySelectorAll('.地図の線 > path').forEach(p => {
      p.classList.toggle('光る', p.dataset.ノード === id);
      if (p.dataset.ノード === id) p.parentNode.append(p);
    });
  });

  const onText = (x, y) => {
    const caret = document.caretPositionFromPoint?.(x, y) ?? document.caretRangeFromPoint?.(x, y);
    const node = caret?.offsetNode ?? caret?.startContainer;
    if (node?.nodeType !== Node.TEXT_NODE || !node.textContent.trim()) return false;
    const range = document.createRange();
    range.selectNodeContents(node);
    return [...range.getClientRects()].some(r => x >= r.left && x <= r.right && y >= r.top && y <= r.bottom);
  };

  let drag = null;
  let dragged = false;
  mapBox.addEventListener('pointerdown', e => {
    dragged = false;
    if (e.pointerType !== 'mouse' || e.button || onText(e.clientX, e.clientY)) return;
    drag = { x: e.clientX, y: e.clientY, left: mapBox.scrollLeft, top: mapBox.scrollTop };
    touched = true;
  });
  const dragThreshold = 5;
  const release = () => {
    drag = null;
    mapBox.classList.remove('ドラッグ中');
  };
  addEventListener('pointermove', e => {
    if (!drag) return;
    if (!e.buttons) return release();
    const dx = e.clientX - drag.x;
    const dy = e.clientY - drag.y;
    if (!dragged && Math.hypot(dx, dy) < dragThreshold) return;
    dragged = true;
    mapBox.classList.add('ドラッグ中');
    getSelection().removeAllRanges();
    mapBox.scrollTo(drag.left - dx, drag.top - dy);
  });
  addEventListener('pointerup', release);
  addEventListener('pointercancel', release);
  mapBox.addEventListener('mousedown', e => {
    if (e.detail > 1 && !onText(e.clientX, e.clientY)) e.preventDefault();
  });
  mapBox.addEventListener('dragstart', e => e.preventDefault());
  mapBox.addEventListener('click', e => {
    if (dragged) {
      dragged = false;
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    const a = e.target.closest('a[href^="#"]');
    const target = a && hashTarget(a.hash);
    if (!target) return;
    e.preventDefault();
    touched = true;
    history.replaceState(null, '', a.hash);
    centerOn(target, 'smooth');
  }, true);
}
