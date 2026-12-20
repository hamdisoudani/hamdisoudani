#!/usr/bin/env node
/**
 * Operator console generator — bento metrics dashboard for the profile README.
 * Renders assets/console.svg (stat cards, contribution heatmap, tech pills,
 * language donut) and assets/habits.svg (isometric contribution city +
 * proof rings) from live GitHub GraphQL data. Run by GitHub Actions daily;
 * locally: node scripts/generate-console.js --fixture <fixture.json>
 */
const fs = require('fs');
const path = require('path');

const USERNAME = 'hamdisoudani';
const OUT = path.join(__dirname, '..', 'assets');

const C = {
  bg: '#060908', panel: '#0B0F0D', panel2: '#0D120F', line: '#1E2A24',
  mint: '#34F5A5', amber: '#FFB454', white: '#E9F2EC', muted: '#8A968F', faint: '#55645B',
};
const MONO = "ui-monospace,'JetBrains Mono','Fira Code',Menlo,Consolas,monospace";
const SANS = "-apple-system,'Segoe UI',Helvetica,Arial,sans-serif";
const esc = (s) => String(s).replace(/[<>&'"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' }[c]));
const fmt = (n) => n.toLocaleString('en-US');

const LEVEL_FILL = ['#121A15', '#0E4429', '#006D32', '#26A641', '#39D353'];
function levelOf(count) {
  if (count === 0) return 0;
  if (count <= 2) return 1;
  if (count <= 5) return 2;
  if (count <= 12) return 3;
  return 4;
}

/* ---------------- data ---------------- */

const QUERY = `
query($username: String!) {
  user(login: $username) {
    createdAt
    publicRepos: repositories(privacy: PUBLIC, ownerAffiliations: OWNER) { totalCount }
    ownRepos: repositories(first: 100, ownerAffiliations: OWNER, isFork: false) {
      nodes { primaryLanguage { name color } }
    }
    contributionsCollection {
      contributionCalendar {
        totalContributions
        weeks { contributionDays { date contributionCount } }
      }
    }
  }
}`;

async function fetchData() {
  const token = process.env.TOKEN || process.env.GITHUB_TOKEN;
  if (!token) { console.error('No GitHub token (TOKEN or GITHUB_TOKEN).'); process.exit(1); }
  const res = await fetch('https://api.github.com/graphql', {
    method: 'POST',
    headers: { Authorization: `bearer ${token}`, 'Content-Type': 'application/json', 'User-Agent': 'operator-console' },
    body: JSON.stringify({ query: QUERY, variables: { username: USERNAME } }),
  });
  const json = await res.json();
  if (json.errors) throw new Error(JSON.stringify(json.errors));
  const u = json.data.user;
  const cal = u.contributionsCollection.contributionCalendar;
  const days = cal.weeks.flatMap((w) => w.contributionDays.map((d) => ({ date: d.date, count: d.contributionCount })));
  const langMap = new Map();
  for (const r of u.ownRepos.nodes) {
    if (!r.primaryLanguage) continue;
    const cur = langMap.get(r.primaryLanguage.name) || { name: r.primaryLanguage.name, color: r.primaryLanguage.color, count: 0 };
    cur.count += 1;
    langMap.set(cur.name, cur);
  }
  return {
    totalContributions: cal.totalContributions,
    publicRepos: u.publicRepos.totalCount,
    sinceYear: new Date(u.createdAt).getUTCFullYear(),
    days,
    languages: [...langMap.values()].sort((a, b) => b.count - a.count).slice(0, 6),
  };
}

function stats(days) {
  const active = days.filter((d) => d.count > 0);
  const sum = days.reduce((a, d) => a + d.count, 0);
  let longest = 0, run = 0;
  for (const d of days) { run = d.count > 0 ? run + 1 : 0; longest = Math.max(longest, run); }
  let current = 0;
  for (let i = days.length - 1; i >= 0; i--) { if (days[i].count > 0) current++; else if (i < days.length - 1) break; }
  return {
    sum, activeDays: active.length,
    peak: Math.max(...days.map((d) => d.count)),
    avgActive: active.length ? (sum / active.length) : 0,
    longest, current,
  };
}

/* ---------------- console.svg ---------------- */

function heatmap(days) {
  // Align to weeks starting Sunday, like GitHub.
  const first = new Date(days[0].date + 'T00:00:00Z');
  const offset = first.getUTCDay();
  const cells = [];
  days.forEach((d, i) => {
    const idx = i + offset;
    const col = Math.floor(idx / 7), row = idx % 7;
    cells.push({ ...d, col, row });
  });
  const cols = Math.max(...cells.map((c) => c.col)) + 1;
  const cell = 16, gap = 3, step = cell + gap;
  const gridW = cols * step - gap;
  const x0 = 32 + (1136 - gridW) / 2 + 14, y0 = 252;
  const months = [];
  let lastMonth = -1;
  for (const c of cells) {
    const m = new Date(c.date + 'T00:00:00Z').getUTCMonth();
    if (c.row === 0 && m !== lastMonth) {
      months.push({ x: x0 + c.col * step, label: ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][m] });
      lastMonth = m;
    }
  }
  const rects = cells.map((c) =>
    `<rect x="${x0 + c.col * step}" y="${y0 + c.row * step}" width="${cell}" height="${cell}" rx="3" fill="${LEVEL_FILL[levelOf(c.count)]}"><title>${c.count} contributions on ${c.date}</title></rect>`
  ).join('');
  const monthLabels = months.map((m) => `<text x="${m.x}" y="${y0 - 12}" font-size="12" fill="${C.faint}">${m.label}</text>`).join('');
  const dayLabels = [[1, 'Mon'], [3, 'Wed'], [5, 'Fri']].map(([r, t]) =>
    `<text x="${x0 - 10}" y="${y0 + r * step + 13}" font-size="11" fill="${C.faint}" text-anchor="end">${t}</text>`).join('');
  const legendX = x0 + gridW - 150, legendY = y0 + 7 * step + 22;
  const legend = `<text x="${legendX - 8}" y="${legendY + 11}" font-size="11" fill="${C.faint}" text-anchor="end">Less</text>` +
    LEVEL_FILL.map((f, i) => `<rect x="${legendX + i * 20}" y="${legendY}" width="14" height="14" rx="3" fill="${f}"/>`).join('') +
    `<text x="${legendX + 106}" y="${legendY + 11}" font-size="11" fill="${C.faint}">More</text>`;
  return monthLabels + dayLabels + rects + legend;
}

function donut(languages, cx, cy) {
  const total = languages.reduce((a, l) => a + l.count, 0) || 1;
  const r = 82, sw = 34, circ = 2 * Math.PI * r;
  let acc = 0;
  const segs = languages.map((l) => {
    const frac = l.count / total;
    const seg = `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="${l.color || C.mint}" stroke-width="${sw}" stroke-dasharray="${Math.max(frac * circ - 3, 1)} ${circ}" stroke-dashoffset="${-acc * circ}" transform="rotate(-90 ${cx} ${cy})"/>`;
    acc += frac;
    return seg;
  }).join('');
  const legend = languages.map((l, i) => {
    const y = cy - 78 + i * 32;
    const pct = Math.round((l.count / total) * 100);
    return `<circle cx="${cx + 140}" cy="${y - 5}" r="6" fill="${l.color || C.mint}"/>
      <text x="${cx + 158}" y="${y}" font-size="15" fill="${C.white}">${esc(l.name)}</text>
      <text x="${cx + 268}" y="${y}" font-size="15" fill="${C.muted}" text-anchor="end">${pct}%</text>`;
  }).join('');
  return segs +
    `<text x="${cx}" y="${cy - 2}" font-size="26" font-weight="700" fill="${C.white}" text-anchor="middle">${languages.length} langs</text>
     <text x="${cx}" y="${cy + 24}" font-size="12" fill="${C.faint}" text-anchor="middle">by repository</text>` + legend;
}

const PILLS = [
  ['Rust', '#DEA584'], ['Go', '#00ADD8'], ['Python', '#E3B341'], ['TypeScript', '#2F81F7'],
  ['LangGraph', C.mint], ['MCP', C.mint], ['LLM-as-a-Judge', C.amber], ['OWASP LLM Top 10', '#F85149'],
  ['Burp Suite Pro', '#FF6633'], ['Docker', '#2496ED'], ['PostgreSQL', '#4169E1'], ['Redis', '#DC382D'],
  ['NestJS', '#E0234E'], ['FastAPI', '#009688'], ['Tauri', '#FFC131'], ['Linux', '#FCC624'],
];
function pills(x, y, maxW) {
  let cx = x, cy = y, out = '';
  for (const [label, color] of PILLS) {
    const w = label.length * 8.6 + 42;
    if (cx + w > x + maxW) { cx = x; cy += 48; }
    out += `<rect x="${cx}" y="${cy}" width="${w}" height="36" rx="18" fill="${C.panel2}" stroke="${C.line}"/>
      <circle cx="${cx + 20}" cy="${cy + 18}" r="5" fill="${color}"/>
      <text x="${cx + 34}" y="${cy + 23}" font-size="14.5" fill="${C.white}">${esc(label)}</text>`;
    cx += w + 12;
  }
  return out;
}

function consoleSvg(data, st) {
  const cards = [
    [fmt(data.totalContributions), 'CONTRIBUTIONS', 'last 12 months'],
    [fmt(data.publicRepos), 'PUBLIC REPOS', `shipping since ${data.sinceYear}`],
    [fmt(st.activeDays), 'ACTIVE DAYS', `${st.avgActive.toFixed(1)} per active day`],
    [fmt(st.peak), 'PEAK DAY', 'contributions in 24h'],
  ];
  const cardSvg = cards.map(([v, label, sub], i) => {
    const x = 32 + i * (272 + 16);
    return `<rect x="${x}" y="32" width="272" height="112" rx="14" fill="${C.panel}" stroke="${C.line}"/>
      <rect x="${x}" y="32" width="272" height="3" fill="${C.mint}" opacity="${i === 0 ? 1 : 0.35}"/>
      <text x="${x + 136}" y="92" font-size="42" font-weight="700" fill="${C.white}" text-anchor="middle" font-family="${MONO}">${v}</text>
      <text x="${x + 136}" y="116" font-size="12" letter-spacing="2.5" fill="${C.muted}" text-anchor="middle">${label}</text>
      <text x="${x + 136}" y="134" font-size="12" fill="${C.faint}" text-anchor="middle">${sub}</text>`;
  }).join('');

  return `<svg width="1200" height="800" viewBox="0 0 1200 800" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="GitHub console: ${fmt(data.totalContributions)} contributions, ${data.publicRepos} public repos, contribution heatmap, core technologies and language breakdown">
  <style>text { font-family: ${SANS}; }</style>
  <rect width="1200" height="800" rx="18" fill="${C.bg}"/>
  ${cardSvg}
  <rect x="32" y="164" width="1136" height="292" rx="14" fill="${C.panel}" stroke="${C.line}"/>
  <text x="64" y="202" font-size="19" font-weight="700" fill="${C.white}">Contributions</text>
  <text x="1136" y="202" font-size="14" fill="${C.muted}" text-anchor="end">Total: <tspan fill="${C.mint}" font-weight="700">${fmt(data.totalContributions)}</tspan> · last 52 weeks</text>
  ${heatmap(data.days)}
  <rect x="32" y="476" width="560" height="292" rx="14" fill="${C.panel}" stroke="${C.line}"/>
  <text x="64" y="516" font-size="13" letter-spacing="3" fill="${C.faint}">CORE TECHNOLOGIES</text>
  ${pills(64, 540, 496)}
  <rect x="608" y="476" width="560" height="292" rx="14" fill="${C.panel}" stroke="${C.line}"/>
  <text x="640" y="516" font-size="13" letter-spacing="3" fill="${C.faint}">LANGUAGE BREAKDOWN</text>
  ${donut(data.languages, 760, 636)}
</svg>`;
}

/* ---------------- habits.svg ---------------- */

function isoCity(days) {
  const weeks = [];
  const first = new Date(days[0].date + 'T00:00:00Z');
  const offset = first.getUTCDay();
  days.forEach((d, i) => {
    const idx = i + offset;
    weeks.push({ ...d, col: Math.floor(idx / 7), row: idx % 7 });
  });
  const maxCol = Math.max(...weeks.map((w) => w.col));
  const shown = weeks.filter((w) => w.col > maxCol - 40).map((w) => ({ ...w, col: w.col - (maxCol - 39) }));
  const ox = 150, oy = 134, tw = 12, th = 6;
  const shades = [
    ['#121A15', '#0D120F', '#10160F'],
    ['#14532D', '#0E3A20', '#11452A'],
    ['#15803D', '#116332', '#146C37'],
    ['#22C55E', '#1B9E4B', '#1FAD54'],
    ['#4ADE80', '#35C468', '#3FD174'],
  ];
  const sorted = shown.sort((a, b) => (a.col + a.row) - (b.col + b.row));
  return sorted.map((d) => {
    const x = ox + (d.col - d.row) * tw;
    const y = oy + (d.col + d.row) * th;
    const h = d.count === 0 ? 0 : 4 + Math.sqrt(d.count) * 6;
    const [top, left, right] = shades[levelOf(d.count)];
    const cube = h === 0
      ? `<polygon points="${x},${y} ${x + tw},${y + th} ${x},${y + 2 * th} ${x - tw},${y + th}" fill="${top}" stroke="#1A241E" stroke-width="0.5"/>`
      : `<polygon points="${x - tw},${y + th - h} ${x},${y + 2 * th - h} ${x},${y + 2 * th} ${x - tw},${y + th}" fill="${left}"/>
         <polygon points="${x + tw},${y + th - h} ${x},${y + 2 * th - h} ${x},${y + 2 * th} ${x + tw},${y + th}" fill="${right}"/>
         <polygon points="${x},${y - h} ${x + tw},${y + th - h} ${x},${y + 2 * th - h} ${x - tw},${y + th - h}" fill="${top}"/>`;
    return `<g><title>${d.count} contributions on ${d.date}</title>${cube}</g>`;
  }).join('');
}

function ring(cx, cy, pct, value, label, color) {
  const r = 46, circ = 2 * Math.PI * r;
  return `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="#16201A" stroke-width="9"/>
    <circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="${color}" stroke-width="9" stroke-linecap="round"
      stroke-dasharray="${(pct / 100) * circ} ${circ}" transform="rotate(-90 ${cx} ${cy})"/>
    <text x="${cx}" y="${cy + 8}" font-size="24" font-weight="700" fill="${C.white}" text-anchor="middle" font-family="${MONO}">${value}</text>
    <text x="${cx}" y="${cy + 72}" font-size="12.5" fill="${C.muted}" text-anchor="middle">${label}</text>`;
}

function habitsSvg(data, st) {
  return `<svg width="1200" height="560" viewBox="0 0 1200 560" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Isometric contribution city and proof rings: kappa 0.904, 93 percent Hit at 5, 100 percent precision, 0.933 MRR">
  <style>text { font-family: ${SANS}; }</style>
  <rect width="1200" height="560" rx="18" fill="${C.bg}"/>
  <rect x="32" y="32" width="700" height="420" rx="14" fill="${C.panel}" stroke="${C.line}"/>
  <text x="64" y="72" font-size="13" letter-spacing="3" fill="${C.faint}">CONTRIBUTION CITY</text>
  <text x="700" y="72" font-size="13" fill="${C.muted}" text-anchor="end">isometric · last 40 weeks</text>
  ${isoCity(data.days)}
  <rect x="748" y="32" width="420" height="420" rx="14" fill="${C.panel}" stroke="${C.line}"/>
  <text x="780" y="72" font-size="13" letter-spacing="3" fill="${C.faint}">PROOF RINGS</text>
  ${ring(853, 168, 90, '0.904', 'κ judge agreement', C.mint)}
  ${ring(1063, 168, 93, '93%', 'RAG Hit@5', C.mint)}
  ${ring(853, 336, 100, '100%', 'red-team precision', C.amber)}
  ${ring(1063, 336, 93, '0.933', 'RAG MRR', C.mint)}
  <rect x="32" y="468" width="1136" height="60" rx="14" fill="${C.panel}" stroke="${C.line}"/>
  <text x="600" y="505" font-size="16" fill="${C.muted}" text-anchor="middle" font-family="${MONO}">longest streak <tspan fill="${C.mint}" font-weight="700">${st.longest}d</tspan> · current streak <tspan fill="${C.mint}" font-weight="700">${st.current}d</tspan> · avg <tspan fill="${C.mint}" font-weight="700">${st.avgActive.toFixed(1)}</tspan>/active day · peak <tspan fill="${C.amber}" font-weight="700">${st.peak}</tspan> · total <tspan fill="${C.white}" font-weight="700">${fmt(data.totalContributions)}</tspan></text>
</svg>`;
}

/* ---------------- main ---------------- */

(async () => {
  let data;
  const fixtureIdx = process.argv.indexOf('--fixture');
  if (fixtureIdx !== -1) {
    data = JSON.parse(fs.readFileSync(process.argv[fixtureIdx + 1], 'utf8'));
  } else {
    data = await fetchData();
  }
  data.days.sort((a, b) => a.date.localeCompare(b.date));
  const st = stats(data.days);
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, 'console.svg'), consoleSvg(data, st));
  fs.writeFileSync(path.join(OUT, 'habits.svg'), habitsSvg(data, st));
  console.log(`console.svg + habits.svg written (${fmt(data.totalContributions)} contributions, ${st.activeDays} active days)`);
})().catch((e) => { console.error(e); process.exit(1); });
