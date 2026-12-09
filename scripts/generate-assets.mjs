import fs from 'node:fs';
import path from 'node:path';

const USERNAME = process.env.GITHUB_USERNAME || 'RajG1205';
const GITHUB_TOKEN = process.env.GITHUB_TOKEN || '';
const ASSETS_DIR = path.resolve(process.cwd(), 'assets');

const LANG_COLORS = {
  TypeScript: '#38bdf8',
  JavaScript: '#facc15',
  Python: '#4ade80',
  PLpgSQL: '#c084fc',
  SQL: '#a855f7',
  CSS: '#f472b6',
  HTML: '#fb923c',
  PowerShell: '#60a5fa',
  Shell: '#34d399',
  Dockerfile: '#22d3ee',
  'C++': '#f43f5e',
  Java: '#fb923c',
};

function apiHeaders(extra = {}) {
  const headers = {
    'User-Agent': `${USERNAME}-profile-generator`,
    Accept: 'application/vnd.github+json',
    ...extra,
  };
  if (GITHUB_TOKEN) {
    headers.Authorization = `Bearer ${GITHUB_TOKEN}`;
  }
  return headers;
}

function esc(str) {
  return String(str)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function fmtNum(n) {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
  if (n >= 10_000) return `${(n / 1_000).toFixed(1).replace(/\.0$/, '')}K`;
  return n.toLocaleString('en-US');
}

function fmtShortDate(iso) {
  if (!iso) return '—';
  const d = new Date(`${iso}T00:00:00Z`);
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
}

async function fetchGitHubProfile() {
  const cachePath = path.resolve(process.cwd(), 'scripts', 'profile-cache.json');
  try {
    const userRes = await fetch(`https://api.github.com/users/${USERNAME}`, {
      headers: apiHeaders(),
      signal: AbortSignal.timeout(15000),
    });
    if (!userRes.ok) throw new Error(`GitHub user API failed: ${userRes.status}`);
    const user = await userRes.json();

    const reposRes = await fetch(`https://api.github.com/users/${USERNAME}/repos?per_page=100&type=owner`, {
      headers: apiHeaders(),
      signal: AbortSignal.timeout(15000),
    });
    if (!reposRes.ok) throw new Error(`GitHub repos API failed: ${reposRes.status}`);
    const repos = await reposRes.json();

    let totalStars = 0;
    let totalForks = 0;
    let partialLangFailure = false;
    const langBytes = new Map();

    for (const repo of repos) {
      totalStars += repo.stargazers_count || 0;
      totalForks += repo.forks_count || 0;
      if (repo.fork) continue;
      try {
        const langRes = await fetch(repo.languages_url, {
          headers: apiHeaders(),
          signal: AbortSignal.timeout(10000),
        });
        if (langRes.ok) {
          const langs = await langRes.json();
          for (const [lang, bytes] of Object.entries(langs)) {
            if (lang === 'Mermaid') continue;
            langBytes.set(lang, (langBytes.get(lang) || 0) + bytes);
          }
        } else {
          partialLangFailure = true;
        }
      } catch {
        partialLangFailure = true;
      }
    }

    if (partialLangFailure && fs.existsSync(cachePath)) {
      console.warn('GitHub language endpoint partially rate-limited; using cached profile snapshot.');
      return JSON.parse(fs.readFileSync(cachePath, 'utf8'));
    }

    const totalBytes = [...langBytes.values()].reduce((a, b) => a + b, 0) || 1;
    const topLanguages = [...langBytes.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([name, bytes]) => ({
        name,
        bytes,
        pct: (bytes / totalBytes) * 100,
        color: LANG_COLORS[name] || '#94a3b8',
      }));

    const profileData = {
      name: user.name || USERNAME,
      login: user.login || USERNAME,
      publicRepos: user.public_repos ?? repos.length,
      followers: user.followers ?? 0,
      following: user.following ?? 0,
      totalStars,
      totalForks,
      topLanguages,
    };

    fs.writeFileSync(cachePath, JSON.stringify(profileData, null, 2) + '\n', 'utf8');
    return profileData;
  } catch (err) {
    if (fs.existsSync(cachePath)) {
      console.warn(`GitHub API unavailable (${err.message}); using cached profile snapshot.`);
      return JSON.parse(fs.readFileSync(cachePath, 'utf8'));
    }
    throw err;
  }
}

async function fetchContributions() {
  const res = await fetch(`https://github.com/users/${USERNAME}/contributions`, {
    headers: { 'User-Agent': 'Mozilla/5.0' },
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) throw new Error(`Contributions page failed: ${res.status}`);
  const html = await res.text();

  const totalMatch = html.match(/([\d,]+)\s+contributions?\s+in\s+the\s+last\s+year/i);
  const yearTotal = totalMatch ? Number(totalMatch[1].replaceAll(',', '')) : 0;

  const tipMap = new Map();
  const tipRegex = /for="([^"]+)"[^>]*>([^<]+)<\/tool-tip>/g;
  for (const m of html.matchAll(tipRegex)) {
    const id = m[1];
    const text = m[2].trim();
    const numMatch = text.match(/^(\d+)\s+contribution/i);
    tipMap.set(id, numMatch ? Number(numMatch[1]) : 0);
  }

  const days = [];
  const tdRegex = /data-date="(\d{4}-\d{2}-\d{2})"[^>]*id="([^"]+)"[^>]*data-level="(\d)"/g;
  for (const m of html.matchAll(tdRegex)) {
    const date = m[1];
    const id = m[2];
    const level = Number(m[3]);
    const count = tipMap.has(id) ? tipMap.get(id) : level;
    days.push({ date, level, count });
  }

  days.sort((a, b) => a.date.localeCompare(b.date));

  // Compute streaks
  let longestStreak = 0;
  let longestStart = '';
  let longestEnd = '';
  let run = 0;
  let runStart = '';

  for (const d of days) {
    if (d.count > 0 || d.level > 0) {
      if (run === 0) runStart = d.date;
      run += 1;
      if (run > longestStreak) {
        longestStreak = run;
        longestStart = runStart;
        longestEnd = d.date;
      }
    } else {
      run = 0;
    }
  }

  // Current streak (allow today to be 0 if day isn't over yet, check up to yesterday)
  let currentStreak = 0;
  let currentStart = '';
  let currentEnd = '';
  if (days.length > 0) {
    let idx = days.length - 1;
    if (days[idx].count === 0 && days[idx].level === 0 && idx > 0) {
      idx -= 1;
    }
    while (idx >= 0 && (days[idx].count > 0 || days[idx].level > 0)) {
      if (currentStreak === 0) currentEnd = days[idx].date;
      currentStart = days[idx].date;
      currentStreak += 1;
      idx -= 1;
    }
  }

  const activeDays = days.filter((d) => d.count > 0 || d.level > 0).length;
  const computedTotal = yearTotal || days.reduce((s, d) => s + d.count, 0);

  return {
    yearTotal: computedTotal,
    activeDays,
    currentStreak,
    currentStart,
    currentEnd,
    longestStreak,
    longestStart,
    longestEnd,
    days,
    firstDate: days[0]?.date || '',
    lastDate: days[days.length - 1]?.date || '',
  };
}

function auroraCardDefs(idPrefix) {
  return `
  <defs>
    <linearGradient id="${idPrefix}-bg" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#090d16"/>
      <stop offset="50%" stop-color="#0d1322"/>
      <stop offset="100%" stop-color="#0a0e18"/>
    </linearGradient>
    <radialGradient id="${idPrefix}-glow1" cx="15%" cy="15%" r="60%">
      <stop offset="0%" stop-color="#14b8a6" stop-opacity="0.16"/>
      <stop offset="100%" stop-color="#14b8a6" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="${idPrefix}-glow2" cx="85%" cy="85%" r="65%">
      <stop offset="0%" stop-color="#8b5cf6" stop-opacity="0.18"/>
      <stop offset="100%" stop-color="#8b5cf6" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="${idPrefix}-border" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#38bdf8" stop-opacity="0.35"/>
      <stop offset="50%" stop-color="#334155" stop-opacity="0.45"/>
      <stop offset="100%" stop-color="#a855f7" stop-opacity="0.35"/>
    </linearGradient>
  </defs>`;
}

function cardFrame(idPrefix, width, height) {
  return `
  <rect x="0.5" y="0.5" width="${width - 1}" height="${height - 1}" rx="16" fill="url(#${idPrefix}-bg)" stroke="url(#${idPrefix}-border)"/>
  <rect x="1" y="1" width="${width - 2}" height="${height - 2}" rx="15" fill="url(#${idPrefix}-glow1)"/>
  <rect x="1" y="1" width="${width - 2}" height="${height - 2}" rx="15" fill="url(#${idPrefix}-glow2)"/>`;
}

const FONT_SANS = `'Segoe UI', -apple-system, BlinkMacSystemFont, 'Inter', Roboto, Helvetica, Arial, sans-serif`;
const FONT_MONO = `'Cascadia Code', 'Fira Code', ui-monospace, SFMono-Regular, Menlo, Consolas, monospace`;

function generateOverviewSvg(profile, contrib) {
  const W = 440;
  const H = 188;
  const items = [
    { label: 'REPOS', value: fmtNum(profile.publicRepos), color: '#38bdf8', bar: 76 },
    { label: 'STARS', value: fmtNum(profile.totalStars), color: '#2dd4bf', bar: 52 },
    { label: 'FOLLOWERS', value: fmtNum(profile.followers), color: '#c084fc', bar: 64 },
    { label: 'CONTRIBS', value: fmtNum(contrib.yearTotal), color: '#4ade80', bar: 86 },
  ];

  const tiles = items
    .map((item, i) => {
      const x = 22 + i * 100;
      return `
      <g transform="translate(${x}, 72)">
        <rect width="92" height="82" rx="10" fill="#0b1120" fill-opacity="0.85" stroke="#1e293b"/>
        <text x="12" y="23" fill="#94a3b8" font-family="${FONT_SANS}" font-size="9.5" font-weight="600" letter-spacing="0.6">${item.label}</text>
        <text x="12" y="54" fill="${item.color}" font-family="${FONT_SANS}" font-size="22" font-weight="700">${esc(item.value)}</text>
        <rect x="12" y="67" width="68" height="3.5" rx="2" fill="#172033"/>
        <rect x="12" y="67" width="${Math.round((68 * item.bar) / 100)}" height="3.5" rx="2" fill="${item.color}"/>
      </g>`;
    })
    .join('\n');

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" fill="none">
  ${auroraCardDefs('ov')}
  ${cardFrame('ov', W, H)}
  <text x="24" y="34" fill="#f8fafc" font-family="${FONT_SANS}" font-size="16" font-weight="700">GitHub Overview</text>
  <text x="24" y="52" fill="#94a3b8" font-family="${FONT_SANS}" font-size="11">Public footprint across @${esc(profile.login)}</text>
  <circle cx="${W - 28}" cy="29" r="3.5" fill="#4ade80"/>
  ${tiles}
  <text x="${W - 22}" y="${H - 12}" text-anchor="end" fill="#475569" font-family="${FONT_MONO}" font-size="9.5">github.com/${esc(profile.login)}</text>
</svg>
`;
}

function generateStreakSvg(profile, contrib) {
  const W = 440;
  const H = 188;
  const totalRange = `${fmtShortDate(contrib.firstDate)} – Present`;
  const curRange = contrib.currentStreak > 0
    ? `${fmtShortDate(contrib.currentStart)} – ${fmtShortDate(contrib.currentEnd)}`
    : 'Ready to build';
  const longRange = contrib.longestStreak > 0
    ? `${fmtShortDate(contrib.longestStart)} – ${fmtShortDate(contrib.longestEnd)}`
    : '—';
  const ringFill = contrib.currentStreak > 0
    ? Math.min(214, Math.max(48, Math.round((contrib.currentStreak / Math.max(contrib.longestStreak, 7)) * 214)))
    : 32;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" fill="none">
  <defs>
    <linearGradient id="st-bg" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#090d16"/>
      <stop offset="50%" stop-color="#0d1322"/>
      <stop offset="100%" stop-color="#0a0e18"/>
    </linearGradient>
    <radialGradient id="st-glow1" cx="15%" cy="15%" r="60%">
      <stop offset="0%" stop-color="#14b8a6" stop-opacity="0.16"/>
      <stop offset="100%" stop-color="#14b8a6" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="st-glow2" cx="85%" cy="85%" r="65%">
      <stop offset="0%" stop-color="#8b5cf6" stop-opacity="0.18"/>
      <stop offset="100%" stop-color="#8b5cf6" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="st-border" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#38bdf8" stop-opacity="0.35"/>
      <stop offset="50%" stop-color="#334155" stop-opacity="0.45"/>
      <stop offset="100%" stop-color="#a855f7" stop-opacity="0.35"/>
    </linearGradient>
    <linearGradient id="st-ring" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#38bdf8"/>
      <stop offset="50%" stop-color="#a855f7"/>
      <stop offset="100%" stop-color="#ec4899"/>
    </linearGradient>
  </defs>
  ${cardFrame('st', W, H)}

  <!-- Dividers -->
  <line x1="146" y1="30" x2="146" y2="158" stroke="#1e293b" stroke-width="1"/>
  <line x1="294" y1="30" x2="294" y2="158" stroke="#1e293b" stroke-width="1"/>

  <!-- Left: Total Contributions -->
  <text x="73" y="74" text-anchor="middle" fill="#f8fafc" font-family="${FONT_SANS}" font-size="28" font-weight="800">${esc(fmtNum(contrib.yearTotal))}</text>
  <text x="73" y="102" text-anchor="middle" fill="#cbd5e1" font-family="${FONT_SANS}" font-size="11.5" font-weight="600">Total Contributions</text>
  <text x="73" y="122" text-anchor="middle" fill="#64748b" font-family="${FONT_SANS}" font-size="10">${esc(totalRange)}</text>

  <!-- Center: Current Streak -->
  <circle cx="220" cy="70" r="34" stroke="#1e293b" stroke-width="4.5" fill="#0b1120" fill-opacity="0.6"/>
  <circle cx="220" cy="70" r="34" stroke="url(#st-ring)" stroke-width="4.5" stroke-linecap="round" stroke-dasharray="${ringFill} 214" transform="rotate(-90 220 70)"/>
  <path d="M220 27c1.8 3.2 4.2 5.1 4.2 8.1a4.2 4.2 0 1 1-8.4 0c0-1.9.9-3.6 2.1-5.1.3 1.3 1.1 2.1 2.1 2.4-.5-1.8-.3-3.6 0-5.4z" fill="#c084fc"/>
  <text x="220" y="79" text-anchor="middle" fill="#f8fafc" font-family="${FONT_SANS}" font-size="26" font-weight="800">${contrib.currentStreak}</text>
  <text x="220" y="126" text-anchor="middle" fill="#c084fc" font-family="${FONT_SANS}" font-size="12" font-weight="700">Current Streak</text>
  <text x="220" y="144" text-anchor="middle" fill="#64748b" font-family="${FONT_SANS}" font-size="10">${esc(curRange)}</text>

  <!-- Right: Longest Streak -->
  <text x="367" y="74" text-anchor="middle" fill="#f8fafc" font-family="${FONT_SANS}" font-size="28" font-weight="800">${contrib.longestStreak}</text>
  <text x="367" y="102" text-anchor="middle" fill="#cbd5e1" font-family="${FONT_SANS}" font-size="11.5" font-weight="600">Longest Streak</text>
  <text x="367" y="122" text-anchor="middle" fill="#64748b" font-family="${FONT_SANS}" font-size="10">${esc(longRange)}</text>

  <text x="${W - 22}" y="${H - 12}" text-anchor="end" fill="#475569" font-family="${FONT_MONO}" font-size="9.5">github.com/${esc(profile.login)}</text>
</svg>
`;
}

function generateLanguageStackSvg(profile) {
  const W = 900;
  const langs = profile.topLanguages;
  const rowH = 34;
  const startY = 86;
  const H = Math.max(255, startY + langs.length * rowH + 34);
  const trackX = 315;
  const trackW = 550;

  const rows = langs
    .map((lang, idx) => {
      const y = startY + idx * rowH;
      const fillW = Math.max(14, Math.round((trackW * lang.pct) / 100));
      return `
      <g transform="translate(28, ${y})">
        <circle cx="6" cy="0" r="5" fill="${lang.color}"/>
        <text x="20" y="4" fill="#e2e8f0" font-family="${FONT_SANS}" font-size="13.5" font-weight="600">${esc(lang.name)}</text>
        <text x="255" y="4" text-anchor="end" fill="#94a3b8" font-family="${FONT_MONO}" font-size="12">${lang.pct.toFixed(1)}%</text>
        <rect x="${trackX - 28}" y="-5" width="${trackW}" height="10" rx="5" fill="#131c31"/>
        <rect x="${trackX - 28}" y="-5" width="${fillW}" height="10" rx="5" fill="${lang.color}" fill-opacity="0.92"/>
      </g>`;
    })
    .join('\n');

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" fill="none">
  ${auroraCardDefs('ls')}
  ${cardFrame('ls', W, H)}
  <text x="28" y="38" fill="#f8fafc" font-family="${FONT_SANS}" font-size="19" font-weight="700">Language Stack</text>
  <text x="28" y="58" fill="#94a3b8" font-family="${FONT_SANS}" font-size="12">Most used languages across public source repositories</text>

  <rect x="${W - 142}" y="22" width="114" height="24" rx="12" fill="#0f172a" stroke="#1e293b"/>
  <circle cx="${W - 127}" cy="34" r="3.5" fill="#38bdf8"/>
  <text x="${W - 117}" y="38" fill="#cbd5e1" font-family="${FONT_SANS}" font-size="11" font-weight="600">${profile.publicRepos} Repositories</text>

  ${rows}

  <text x="${W - 26}" y="${H - 14}" text-anchor="end" fill="#475569" font-family="${FONT_MONO}" font-size="10">github.com/${esc(profile.login)}</text>
</svg>
`;
}

function generateProfileSignalSvg(profile, contrib) {
  const W = 900;
  const H = 196;
  const metrics = [
    { label: 'TOTAL STARS', value: fmtNum(profile.totalStars), color: '#38bdf8', bar: Math.min(100, Math.max(20, profile.totalStars * 15)) },
    { label: 'CONTRIBUTIONS (1Y)', value: fmtNum(contrib.yearTotal), color: '#2dd4bf', bar: Math.min(100, Math.max(25, Math.round(contrib.yearTotal / 2))) },
    { label: 'REPOSITORIES', value: fmtNum(profile.publicRepos), color: '#c084fc', bar: Math.min(100, Math.max(25, profile.publicRepos * 10)) },
    { label: 'ACTIVE DAYS (1Y)', value: fmtNum(contrib.activeDays), color: '#4ade80', bar: Math.min(100, Math.max(22, Math.round((contrib.activeDays / 120) * 100))) },
  ];

  const cards = metrics
    .map((m, i) => {
      const x = 28 + i * 214;
      const barW = Math.round((166 * m.bar) / 100);
      return `
      <g transform="translate(${x}, 74)">
        <rect width="200" height="90" rx="12" fill="#0b1120" fill-opacity="0.88" stroke="#1e293b"/>
        <text x="16" y="24" fill="#94a3b8" font-family="${FONT_SANS}" font-size="10.5" font-weight="600" letter-spacing="0.6">${m.label}</text>
        <text x="16" y="59" fill="${m.color}" font-family="${FONT_SANS}" font-size="27" font-weight="800">${esc(m.value)}</text>
        <rect x="16" y="73" width="166" height="4" rx="2" fill="#172033"/>
        <rect x="16" y="73" width="${barW}" height="4" rx="2" fill="${m.color}"/>
      </g>`;
    })
    .join('\n');

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" fill="none">
  ${auroraCardDefs('ps')}
  ${cardFrame('ps', W, H)}
  <text x="28" y="38" fill="#f8fafc" font-family="${FONT_SANS}" font-size="19" font-weight="700">Profile Signal</text>
  <text x="28" y="57" fill="#94a3b8" font-family="${FONT_SANS}" font-size="12">Key engineering metrics across public activity</text>

  <rect x="${W - 146}" y="22" width="118" height="24" rx="12" fill="#0f172a" stroke="#1e293b"/>
  <circle cx="${W - 131}" cy="34" r="3.5" fill="#4ade80"/>
  <text x="${W - 121}" y="38" fill="#cbd5e1" font-family="${FONT_SANS}" font-size="11" font-weight="600">${profile.followers} Followers</text>

  ${cards}

  <text x="${W - 26}" y="${H - 12}" text-anchor="end" fill="#475569" font-family="${FONT_MONO}" font-size="10">github.com/${esc(profile.login)}</text>
</svg>
`;
}

function generateContributionActivitySvg(profile, contrib) {
  const W = 900;
  const H = 224;
  const levelColors = ['#131c31', '#1e3a5f', '#0284c7', '#38bdf8', '#a855f7'];

  // Pad front so the first cell aligns to Sunday (day 0)
  const days = contrib.days;
  const firstDow = days.length > 0 ? new Date(`${days[0].date}T00:00:00Z`).getUTCDay() : 0;
  const padded = [
    ...Array.from({ length: firstDow }, () => null),
    ...days,
  ];
  const totalWeeks = Math.ceil(padded.length / 7);
  const cellSize = 12.2;
  const gap = 3.6;
  const step = cellSize + gap;
  const gridWidth = totalWeeks * step - gap;
  const startX = Math.round((W - gridWidth) / 2);
  const startY = 82;

  const cells = [];
  for (let i = 0; i < padded.length; i += 1) {
    const d = padded[i];
    if (!d) continue;
    const col = Math.floor(i / 7);
    const row = i % 7;
    const x = (startX + col * step).toFixed(1);
    const y = (startY + row * step).toFixed(1);
    const lvl = Math.min(4, Math.max(0, d.level));
    const fill = levelColors[lvl];
    const stroke = lvl === 0 ? ' stroke="#1c2742" stroke-width="0.6"' : '';
    cells.push(`<rect x="${x}" y="${y}" width="${cellSize}" height="${cellSize}" rx="2.5" fill="${fill}"${stroke}/>`);
  }

  const legendBoxes = levelColors
    .map((c, idx) => `<rect x="${W - 134 + idx * 15}" y="29" width="11" height="11" rx="2.5" fill="${c}"${idx === 0 ? ' stroke="#1c2742" stroke-width="0.6"' : ''}/>`)
    .join('');

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" fill="none">
  ${auroraCardDefs('ca')}
  ${cardFrame('ca', W, H)}
  <text x="28" y="38" fill="#f8fafc" font-family="${FONT_SANS}" font-size="19" font-weight="700">Contribution Activity</text>
  <text x="28" y="57" fill="#94a3b8" font-family="${FONT_SANS}" font-size="12">${esc(fmtNum(contrib.yearTotal))} contributions in the last year · ${contrib.activeDays} active days</text>

  <text x="${W - 142}" y="38" text-anchor="end" fill="#64748b" font-family="${FONT_SANS}" font-size="10.5">Less</text>
  ${legendBoxes}
  <text x="${W - 28}" y="38" text-anchor="end" fill="#64748b" font-family="${FONT_SANS}" font-size="10.5">More</text>

  ${cells.join('\n  ')}

  <text x="${W - 26}" y="${H - 12}" text-anchor="end" fill="#475569" font-family="${FONT_MONO}" font-size="10">github.com/${esc(profile.login)}</text>
</svg>
`;
}

async function main() {
  fs.mkdirSync(ASSETS_DIR, { recursive: true });
  const [profile, contrib] = await Promise.all([
    fetchGitHubProfile(),
    fetchContributions(),
  ]);

  const files = {
    'github-overview.svg': generateOverviewSvg(profile, contrib),
    'streak-stats.svg': generateStreakSvg(profile, contrib),
    'language-stack.svg': generateLanguageStackSvg(profile),
    'profile-signal.svg': generateProfileSignalSvg(profile, contrib),
    'contribution-activity.svg': generateContributionActivitySvg(profile, contrib),
  };

  for (const [filename, svg] of Object.entries(files)) {
    fs.writeFileSync(path.join(ASSETS_DIR, filename), svg, 'utf8');
    console.log(`Generated assets/${filename}`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
