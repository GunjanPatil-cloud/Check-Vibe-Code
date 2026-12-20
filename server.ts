import dns from 'node:dns/promises';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 3000;
const MAX_BYTES = 1_500_000;
const TIMEOUT_MS = 6_000;
const MAX_REDIRECTS = 4;

type SignalItem = { label: string; detail: string; lean: 'ai' | 'human' | 'neutral' };
type BreakdownItem = { name: string; score: number };
type PreviewData = {
  title: string;
  headline: string;
  subtext: string;
  cta: string;
  nav: string[];
  bg: string;
  fg: string;
  accent: string;
};
type SimInputs = {
  utilityPct: number;
  hasBuilderTag: boolean;
  hasShadcn: boolean;
  hasDefaultFont: boolean;
  hasCustomFonts: boolean;
  hasCanvas: boolean;
  hasRichSvgs: boolean;
  hasCustomStyles: boolean;
  lowScriptSmallDom: boolean;
  visualBuilderBoost: boolean;
};
type AnalysisResult = {
  domain: string;
  url: string;
  score: number;
  verdict: 'Human-Coded' | 'Coded by Both' | 'VibeCoded';
  summary: string;
  stack: string[];
  breakdown: BreakdownItem[];
  signals: SignalItem[];
  stats: { htmlKb: number; classes: number; scripts: number; svgs: number };
  preview: PreviewData;
  sim: SimInputs;
  scannedAt: string;
  durationMs: number;
};

const isPrivateIpv4 = (ip: string): boolean => {
  const p = ip.split('.').map(Number);
  if (p.length !== 4 || p.some((n) => Number.isNaN(n) || n < 0 || n > 255)) return true;
  const [a, b] = p;
  return (
    a === 0 || a === 10 || a === 127 || a >= 224 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && (b === 0 || b === 168)) ||
    (a === 198 && (b === 18 || b === 19 || (b === 51 && p[2] === 100))) ||
    (a === 203 && b === 0 && p[2] === 113)
  );
};

const isPrivateIp = (ip: string): boolean => {
  const lower = ip.toLowerCase();
  if (net.isIPv4(lower)) return isPrivateIpv4(lower);
  if (!net.isIPv6(lower)) return true;
  if (lower.startsWith('::ffff:')) {
    const mapped = lower.slice(7);
    if (net.isIPv4(mapped)) return isPrivateIpv4(mapped);
    return true;
  }
  return (
    lower === '::' || lower === '::1' ||
    lower.startsWith('fc') || lower.startsWith('fd') ||
    lower.startsWith('fe8') || lower.startsWith('fe9') ||
    lower.startsWith('fea') || lower.startsWith('feb') ||
    lower.startsWith('ff')
  );
};

const parseAndGuardUrl = async (raw: string): Promise<URL> => {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 2048) throw new Error('Enter a valid public website URL.');
  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  let u: URL;
  try {
    u = new URL(withScheme);
  } catch {
    throw new Error('Invalid URL format. Try a domain like linear.app.');
  }
  if (!['http:', 'https:'].includes(u.protocol)) throw new Error('Only http and https URLs are supported.');
  if (u.username || u.password) throw new Error('URLs with embedded credentials are not allowed.');
  if (u.port && u.port !== '80' && u.port !== '443') throw new Error('Only standard web ports (80/443) are allowed.');

  const host = u.hostname.toLowerCase();
  if (!host.includes('.') || host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) {
    throw new Error('Please enter a public domain name (for example, stripe.com).');
  }

  if (net.isIP(host)) {
    if (isPrivateIp(host)) throw new Error('Private or local network addresses are blocked.');
  } else {
    const records = await dns.lookup(host, { all: true }).catch(() => []);
    if (!records.length) throw new Error(`Could not resolve host "${host}".`);
    if (records.some((r) => isPrivateIp(r.address))) {
      throw new Error('Target resolves to a restricted network address.');
    }
  }
  return u;
};

const readCappedText = async (res: Response): Promise<string> => {
  const reader = res.body?.getReader();
  if (!reader) return '';
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_BYTES) {
      chunks.push(value.subarray(0, MAX_BYTES - (total - value.byteLength)));
      await reader.cancel();
      break;
    }
    chunks.push(value);
  }
  const merged = new Uint8Array(Math.min(total, MAX_BYTES));
  let offset = 0;
  for (const c of chunks) {
    merged.set(c, offset);
    offset += c.byteLength;
  }
  return new TextDecoder().decode(merged);
};

const fetchSafeHtml = async (raw: string) => {
  let current = await parseAndGuardUrl(raw);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    for (let i = 0; i <= MAX_REDIRECTS; i++) {
      const res = await fetch(current, {
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          'user-agent': 'Mozilla/5.0 (compatible; checkvibecode/1.0)',
          accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.1',
        },
      });
      if (res.status >= 300 && res.status < 400) {
        const loc = res.headers.get('location');
        if (!loc || i === MAX_REDIRECTS) throw new Error('Too many redirects from target site.');
        current = await parseAndGuardUrl(new URL(loc, current).toString());
        continue;
      }
      if (!res.ok) throw new Error(`Site returned HTTP ${res.status}. Some sites block automated checks.`);
      const ct = (res.headers.get('content-type') || '').toLowerCase();
      if (!ct.includes('text/html') && !ct.includes('application/xhtml')) {
        throw new Error('Target URL did not return an HTML webpage.');
      }
      const html = await readCappedText(res);
      return { url: current, headers: res.headers, html };
    }
    throw new Error('Redirect limit exceeded.');
  } finally {
    clearTimeout(timer);
  }
};

const TW_RE = /^(?:(?:sm|md|lg|xl|2xl|hover|focus|dark|active):)*(?:flex|inline-flex|grid|block|hidden|relative|absolute|fixed|sticky|items-|justify-|gap-|p[xytrbl]?-|m[xytrbl]?-|w-|h-|min-|max-|text-|font-|leading-|tracking-|bg-|border|rounded|shadow|opacity-|transition|duration-|z-|overflow-|space-[xy]-|col-span-|shrink|grow|ring-)/;
const AI_BUILDERS: [string, RegExp][] = [
  ['Lovable', /lovable\.app|lovableproject\.com|gptengineer/i],
  ['v0 by Vercel', /v0\.dev|v0\.app|__v0/i],
  ['Bolt.new', /bolt\.new|stackblitz|webcontainer/i],
  ['Replit', /replit\.com|replit-badge|__replit/i],
  ['Framer', /framerusercontent|framer\.com|data-framer/i],
  ['Webflow', /webflow\.com|data-wf-site|w-mod-js/i],
];
const FRAMEWORKS: [string, RegExp][] = [
  ['Next.js', /__next|_next\/static|next-route-announcer/i],
  ['Vite', /\/@vite\/|vite-plugin|type="module"[^>]+assets\/index-[a-z0-9_-]+\.js/i],
  ['Astro', /astro-island|data-astro-cid/i],
  ['Remix', /__remixContext/i],
  ['Nuxt', /__NUXT__|_nuxt\//i],
  ['Shopify', /cdn\.shopify\.com|Shopify\.theme/i],
  ['WordPress', /wp-content|wp-includes/i],
  ['Tailwind CSS', /tailwindcss|--tw-/i],
];
const COPY_CLICHES = /\b(supercharge|unleash|unlock the power|elevate your|revolutionize|seamless(?:ly)?|next-generation|cutting-edge|game-changer|built for the future|transform your workflow|empower your)\b/gi;
const clamp = (n: number) => Math.max(0, Math.min(100, Math.round(n)));
const cleanText = (s: string, max = 140) =>
  s
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&#x27;/gi, "'")
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);

const safeHex = (val: string | undefined, fallback: string) =>
  val && /^#[0-9a-f]{3,6}$/i.test(val) ? val : fallback;

const extractPreview = (html: string, domain: string): PreviewData => {
  const noScript = html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ');
  const title = cleanText(/<title[^>]*>([\s\S]*?)<\/title>/i.exec(noScript)?.[1] || domain, 70) || domain;
  const metaDesc = cleanText(
    /<meta[^>]+(?:name=["']description["']|property=["']og:description["'])[^>]+content=["']([^"']+)["']/i.exec(html)?.[1] ||
    /<meta[^>]+content=["']([^"']+)["'][^>]+(?:name=["']description["']|property=["']og:description["'])/i.exec(html)?.[1] || '',
    180
  );
  const h1 = cleanText(/<h1[^>]*>([\s\S]*?)<\/h1>/i.exec(noScript)?.[1] || '', 110);
  const firstP = cleanText(/<p[^>]*>([\s\S]*?)<\/p>/i.exec(noScript)?.[1] || '', 180);
  const ctaRaw = [...noScript.matchAll(/<(?:button|a)[^>]*>([\s\S]*?)<\/(?:button|a)>/gi)]
    .map((m) => cleanText(m[1], 28))
    .find((t) => t.length >= 3 && t.length <= 24 && !/skip|cookie|menu|close/i.test(t));
  const navBlock = /<nav[^>]*>([\s\S]*?)<\/nav>/i.exec(noScript)?.[1] || '';
  const nav = [...new Set([...navBlock.matchAll(/<a[^>]*>([\s\S]*?)<\/a>/gi)].map((m) => cleanText(m[1], 18)).filter((t) => t.length >= 2 && t.length <= 16))].slice(0, 4);
  const themeColor = /<meta[^>]+name=["']theme-color["'][^>]+content=["'](#[0-9a-f]{3,6})["']/i.exec(html)?.[1];
  const isDark = /class=["'][^"']*\bdark\b|bg-(?:black|slate-950|zinc-950|neutral-950|gray-950)/i.test(html.slice(0, 6000)) || (themeColor && /^#[0-3]/i.test(themeColor));
  return {
    title,
    headline: h1 || title,
    subtext: metaDesc || firstP || `Public preview extracted from ${domain}. Edit copy or toggles to test score changes.`,
    cta: ctaRaw || 'Get started',
    nav: nav.length ? nav : ['Product', 'Docs', 'Pricing'],
    bg: isDark ? '#111111' : '#FFFFFF',
    fg: isDark ? '#FAFAFA' : '#111111',
    accent: safeHex(themeColor, isDark ? '#FFFFFF' : '#111111'),
  };
};

const analyzeHtml = (url: URL, headers: Headers, html: string, durationMs: number): AnalysisResult => {
  const lower = html.toLowerCase();
  const stack: string[] = [];
  const signals: SignalItem[] = [];

  let builderHits = 0;
  for (const [name, re] of AI_BUILDERS) {
    if (re.test(html)) {
      stack.push(name);
      if (['Lovable', 'v0 by Vercel', 'Bolt.new', 'Replit'].includes(name)) {
        builderHits += 1;
        signals.push({ label: `${name} fingerprint`, detail: `Detected generator marker tied to ${name}.`, lean: 'ai' });
      } else {
        signals.push({ label: `${name} visual builder`, detail: `Built on ${name} managed markup and runtime.`, lean: 'neutral' });
      }
    }
  }
  for (const [name, re] of FRAMEWORKS) {
    if (re.test(html) && !stack.includes(name)) stack.push(name);
  }
  if (headers.get('x-vercel-id') && !stack.includes('Vercel')) stack.push('Vercel');
  if (headers.get('cf-ray') && !stack.includes('Cloudflare')) stack.push('Cloudflare');
  const powered = headers.get('x-powered-by');
  if (powered && !stack.includes(powered)) stack.push(powered.slice(0, 24));

  const classAttrs = [...html.matchAll(/\bclass(?:Name)?=["']([^"']+)["']/gi)].map((m) => m[1]);
  const tokens = classAttrs.flatMap((c) => c.split(/\s+/).filter(Boolean));
  const twCount = tokens.filter((t) => TW_RE.test(t)).length;
  const twRatio = tokens.length ? twCount / tokens.length : 0;
  const hasTw = twRatio > 0.35 || lower.includes('--tw-');
  if (hasTw && !stack.includes('Tailwind CSS')) stack.push('Tailwind CSS');

  const scripts = (html.match(/<script\b/gi) || []).length;
  const svgs = (html.match(/<svg\b/gi) || []).length;
  const styles = (html.match(/<style\b/gi) || []).length;
  const hasCustomFonts = /@font-face|typekit|fonts\.gstatic|preload[^>]+font/i.test(html);
  const usesInterOrGeist = /family=(Inter|Geist|Space\+Grotesk)/i.test(html);
  const hasCanvasOrWebgl = /<canvas\b|webgl|three\.js/i.test(html);
  const hasRadixOrShadcn = /data-radix|data-slot=|lucide-/i.test(html);
  const hasCustomMetaGen = /<meta[^>]+name=["']generator["'][^>]+content=["']([^"']+)["']/i.exec(html)?.[1];
  if (hasCustomMetaGen && !stack.includes(hasCustomMetaGen)) stack.push(hasCustomMetaGen.slice(0, 32));

  const visibleText = html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .slice(0, 12000);
  const cliches = [...new Set((visibleText.match(COPY_CLICHES) || []).map((s) => s.toLowerCase()))];

  const utilityPct = tokens.length < 15 ? 36 : Math.round(twRatio * 100);
  const visualBuilderBoost = stack.some((s) => ['Framer', 'Webflow'].includes(s));
  const sim: SimInputs = {
    utilityPct,
    hasBuilderTag: builderHits > 0,
    hasShadcn: hasRadixOrShadcn,
    hasDefaultFont: usesInterOrGeist,
    hasCustomFonts,
    hasCanvas: hasCanvasOrWebgl,
    hasRichSvgs: svgs >= 8,
    hasCustomStyles: styles >= 2,
    lowScriptSmallDom: scripts <= 2 && html.length < 30_000,
    visualBuilderBoost,
  };

  // Category scores (0 = strongly human, 100 = strongly AI/generated)
  const utilityScore = tokens.length < 15 ? 42 : clamp(twRatio * 115 + (hasRadixOrShadcn ? 16 : 0) - (hasCanvasOrWebgl ? 18 : 0));
  const builderScore = builderHits > 0 ? clamp(72 + builderHits * 14) : visualBuilderBoost ? 55 : clamp(22 + (usesInterOrGeist ? 18 : 0) - (hasCustomFonts && !usesInterOrGeist ? 12 : 0));
  const copyScore = clamp(18 + cliches.length * 16);
  const craftScore = clamp(52 - (hasCanvasOrWebgl ? 22 : 0) - (svgs >= 8 ? 10 : 0) - (styles >= 2 ? 6 : 0) + (twRatio > 0.65 ? 18 : 0) + (scripts <= 2 && html.length < 30_000 ? 10 : 0));

  const score = clamp(utilityScore * 0.34 + builderScore * 0.3 + copyScore * 0.16 + craftScore * 0.2);

  if (twRatio >= 0.45 && tokens.length >= 20) {
    signals.push({
      label: `High utility-class density (${Math.round(twRatio * 100)}%)`,
      detail: `${twCount} of ${tokens.length} class tokens match Tailwind utility patterns.`,
      lean: 'ai',
    });
  } else if (tokens.length >= 20 && twRatio < 0.25) {
    signals.push({
      label: `Custom semantic CSS (${Math.round(twRatio * 100)}% utility)`,
      detail: 'Most class names look hand-authored or CSS-Module scoped rather than raw utilities.',
      lean: 'human',
    });
  }

  if (hasRadixOrShadcn) {
    signals.push({ label: 'shadcn / Radix / Lucide markers', detail: 'Common default primitive and icon kit favored by AI code generators.', lean: 'ai' });
  }
  if (usesInterOrGeist) {
    signals.push({ label: 'Default AI font pairing', detail: 'Loads Inter, Geist, or Space Grotesk via Google Fonts.', lean: 'ai' });
  } else if (hasCustomFonts) {
    signals.push({ label: 'Bespoke font loading', detail: 'Uses preloaded or custom @font-face typography assets.', lean: 'human' });
  }
  if (hasCanvasOrWebgl) {
    signals.push({ label: 'Canvas / WebGL rendering', detail: 'Custom interactive graphics pipeline rarely emitted by boilerplate prompts.', lean: 'human' });
  }
  if (cliches.length > 0) {
    signals.push({
      label: `${cliches.length} template copy phrase${cliches.length > 1 ? 's' : ''}`,
      detail: `Matched: ${cliches.slice(0, 4).join(', ')}.`,
      lean: 'ai',
    });
  }
  if (svgs >= 6) {
    signals.push({ label: `${svgs} inline SVG elements`, detail: 'Rich inline vector markup included directly in the document.', lean: 'neutral' });
  }
  if (!signals.length) {
    signals.push({ label: 'Minimal initial HTML payload', detail: 'Site likely renders most UI client-side via JavaScript bundles.', lean: 'neutral' });
  }

  const verdict: AnalysisResult['verdict'] =
    score >= 65 ? 'VibeCoded' : score >= 38 ? 'Coded by Both' : 'Human-Coded';

  const summary =
    verdict === 'VibeCoded'
      ? 'Heavy AI-builder fingerprints, dense utility classes, and common generated layout patterns.'
      : verdict === 'Coded by Both'
        ? 'Combines custom site architecture with standard component libraries or utility-first patterns.'
        : 'Shows bespoke styling, custom asset pipelines, and minimal off-the-shelf generator markers.';

  const domain = url.hostname.replace(/^www\./, '');
  return {
    domain,
    url: url.origin + url.pathname,
    score,
    verdict,
    summary,
    stack: stack.length ? stack.slice(0, 6) : ['Custom HTML'],
    breakdown: [
      { name: 'Utility Density', score: utilityScore },
      { name: 'Builder Signals', score: builderScore },
      { name: 'Copy Patterns', score: copyScore },
      { name: 'DOM Craft', score: craftScore },
    ],
    signals: signals.slice(0, 6),
    stats: { htmlKb: Math.max(1, Math.round(html.length / 1024)), classes: tokens.length, scripts, svgs },
    preview: extractPreview(html, domain),
    sim,
    scannedAt: new Date().toISOString(),
    durationMs,
  };
};

// Lightweight per-IP rate limit (20 requests / minute)
const hits = new Map<string, number[]>();
const allowRate = (ip: string): boolean => {
  const now = Date.now();
  if (hits.size > 500) {
    for (const [k, times] of hits) {
      const kept = times.filter((t) => now - t < 60_000);
      if (kept.length) hits.set(k, kept);
      else hits.delete(k);
    }
  }
  const recent = (hits.get(ip) || []).filter((t) => now - t < 60_000);
  if (recent.length >= 20) return false;
  recent.push(now);
  hits.set(ip, recent);
  return true;
};

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);

app.get('/api/analyze', async (req, res) => {
  const ip = req.ip || 'unknown';
  if (!allowRate(ip)) return res.status(429).json({ error: 'Too many requests. Please wait a minute.' });
  const raw = typeof req.query.url === 'string' ? req.query.url : '';
  const started = Date.now();
  try {
    const { url, headers, html } = await fetchSafeHtml(raw);
    return res.json(analyzeHtml(url, headers, html, Date.now() - started));
  } catch (err) {
    const msg = err instanceof Error
      ? (err.name === 'AbortError' ? 'Request timed out while fetching the site.' : err.message)
      : 'Could not analyze that URL.';
    return res.status(400).json({ error: msg });
  }
});

const isProd = process.env.NODE_ENV === 'production';
if (isProd) {
  const distDir = path.resolve(__dirname, 'dist');
  app.use(express.static(distDir));
  app.get('*', (_req, res) => res.sendFile(path.join(distDir, 'index.html')));
} else {
  const { createServer } = await import('vite');
  const vite = await createServer({ server: { middlewareMode: true }, appType: 'spa' });
  app.use(vite.middlewares);
}

app.listen(PORT, '0.0.0.0', () => {
  console.log(`check vibecode listening on http://localhost:${PORT}`);
});
