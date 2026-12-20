import { type FormEvent, useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  Bookmark,
  Check,
  Code2,
  Copy,
  ExternalLink,
  Globe,
  Loader2,
  Mail,
  MessageCircle,
  Send,
  Share2,
  Trash2,
} from 'lucide-react';
import PreviewLab, { type PreviewData, type SimInputs } from './PreviewLab';

type SignalItem = { label: string; detail: string; lean: 'ai' | 'human' | 'neutral' };
type BreakdownItem = { name: string; score: number };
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
  preview?: PreviewData;
  sim?: SimInputs;
  scannedAt: string;
  durationMs: number;
};

const STORAGE_KEY = 'check-vibecode-history-v1';
const BOOKMARK_KEY = 'check-vibecode-bookmarked';
const QUICK_SITES = ['linear.app', 'v0.dev', 'stripe.com', 'github.com'];
const EXAMPLES = [
  { domain: 'stripe.com', note: 'Custom canvas visuals, bespoke typography, and hand-authored interactive code.' },
  { domain: 'v0.dev', note: 'App shell paired with utility-first Tailwind styling and generated UI blocks.' },
  { domain: 'linear.app', note: 'Precision dark interface with custom CSS variables and tuned motion.' },
];
const METHODOLOGY = [
  { num: '01', title: 'Structure & CSS', text: 'Measures utility-class density against semantic naming, inline SVGs, and document weight.' },
  { num: '02', title: 'Builder Markers', text: 'Checks public HTML and headers for v0, Lovable, Bolt, Replit, Framer, Next.js, and Vite signals.' },
  { num: '03', title: 'Copy & Typography', text: 'Spots common boilerplate hero phrases alongside default vs. custom font pairings.' },
];

const safeExternalUrl = (raw: string): string => {
  try {
    const u = new URL(raw);
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.toString() : '#';
  } catch {
    return '#';
  }
};

const verdictTone = (v: AnalysisResult['verdict']) =>
  v === 'Human-Coded' ? 'text-tertiary' : v === 'VibeCoded' ? 'text-error' : 'text-warning';

const barTone = (score: number) =>
  score >= 65 ? 'bg-error' : score >= 38 ? 'bg-warning' : 'bg-tertiary';

const buildShareText = (r: AnalysisResult) =>
  `${r.domain}: ${r.score}% AI (${r.verdict}) — ${r.stack.join(', ')}. Checked with Check vibecode.`;

const shareLinks = (r: AnalysisResult, pageUrl: string) => {
  const text = buildShareText(r);
  const encText = encodeURIComponent(text);
  const encUrl = encodeURIComponent(pageUrl);
  const encCombined = encodeURIComponent(`${text} ${pageUrl}`);
  return [
    { label: 'X', href: `https://x.com/intent/tweet?text=${encText}&url=${encUrl}`, icon: Share2 },
    { label: 'WhatsApp', href: `https://wa.me/?text=${encCombined}`, icon: MessageCircle },
    { label: 'Telegram', href: `https://t.me/share/url?url=${encUrl}&text=${encText}`, icon: Send },
    { label: 'LinkedIn', href: `https://www.linkedin.com/sharing/share-offsite/?url=${encUrl}`, icon: ExternalLink },
    { label: 'Email', href: `mailto:?subject=${encodeURIComponent(`${r.domain} — Check vibecode report`)}&body=${encCombined}`, icon: Mail },
  ];
};

type Suggestion = { title: string; detail: string };

const buildSuggestions = (r: AnalysisResult): Suggestion[] => {
  const tips: Suggestion[] = [];
  const sim = r.sim;
  const copyScore = r.breakdown.find((b) => b.name === 'Copy Patterns')?.score ?? 0;

  if (sim?.hasBuilderTag) {
    tips.push({
      title: 'Clean up starter tags',
      detail: 'This page still has leftover clues from an AI website builder. Remove unused starter meta tags and files so your project feels like your own.',
    });
  }
  if ((sim?.utilityPct ?? 0) >= 45) {
    tips.push({
      title: 'Group repeated styles',
      detail: 'Lots of small CSS classes appear over and over. Put repeated styles into reusable components or simple CSS classes so the code is easier to read.',
    });
  }
  if (sim?.hasShadcn) {
    tips.push({
      title: 'Change default button and icon styles',
      detail: 'Standard UI kits are easy to spot. Try updating the colors, rounded corners, and spacing to give your site its own look.',
    });
  }
  if (sim?.hasDefaultFont) {
    tips.push({
      title: 'Pick a less common font',
      detail: 'Fonts like Inter, Geist, and Space Grotesk are used on almost every starter template. Choosing a different font makes the page stand out right away.',
    });
  }
  if (copyScore > 25) {
    tips.push({
      title: 'Use simpler, clearer words',
      detail: 'Phrases like "supercharge" or "seamless" sound automated. Say what your website actually does in plain, everyday sentences.',
    });
  }
  if (sim && !sim.hasCanvas && !sim.hasRichSvgs) {
    tips.push({
      title: 'Add a simple custom graphic',
      detail: 'A small hand-made logo, illustration, or chart adds personality and helps your site look less like a copied template.',
    });
  }
  if (tips.length === 0) {
    tips.push({
      title: 'Keep your custom style',
      detail: 'This site already looks hand-made. Keep your text short and your code clean as you add new pages.',
    });
    tips.push({
      title: 'Double-check mobile view',
      detail: 'Test your buttons, links, and headings on a small phone screen so everything stays easy to read and tap.',
    });
  }
  if (tips.length === 1) {
    tips.push({
      title: 'Keep headlines short and clear',
      detail: 'One clear sentence telling visitors what your site does is better than long marketing text.',
    });
  }
  return tips.slice(0, 4);
};

const loadHistory = (): AnalysisResult[] => {
  try {
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]');
    return Array.isArray(parsed) ? parsed.slice(0, 12) : [];
  } catch {
    return [];
  }
};

export default function App() {
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<AnalysisResult | null>(null);
  const [history, setHistory] = useState<AnalysisResult[]>(loadHistory);
  const [bookmarked, setBookmarked] = useState(() => localStorage.getItem(BOOKMARK_KEY) === '1');
  const [copied, setCopied] = useState<'url' | 'report' | null>(null);
  const [simScore, setSimScore] = useState<{ score: number; verdict: AnalysisResult['verdict'] } | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const resultRef = useRef<HTMLElement>(null);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(history));
    } catch {
      // ignore storage quota failures
    }
  }, [history]);

  useEffect(() => {
    if (!copied) return;
    const t = window.setTimeout(() => setCopied(null), 1800);
    return () => window.clearTimeout(t);
  }, [copied]);

  const analyze = async (raw: string) => {
    const cleaned = raw.trim();
    if (!cleaned || !cleaned.includes('.')) {
      setError('Enter a valid public domain or URL (for example, linear.app).');
      setResult(null);
      return;
    }
    setError('');
    setInput(cleaned.replace(/^https?:\/\//i, '').replace(/\/$/, ''));
    setLoading(true);
    try {
      const res = await fetch(`/api/analyze?url=${encodeURIComponent(cleaned)}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not inspect that URL.');
      const next = data as AnalysisResult;
      setResult(next);
      setSimScore(null);
      setHistory((prev) => [next, ...prev.filter((h) => h.domain !== next.domain)].slice(0, 12));
      requestAnimationFrame(() => resultRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }));
    } catch (err) {
      setResult(null);
      setError(err instanceof Error ? err.message : 'Unable to reach that website right now.');
    } finally {
      setLoading(false);
    }
  };

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    void analyze(input);
  };

  const copyText = (kind: 'url' | 'report', text: string) => {
    navigator.clipboard?.writeText(text).then(() => setCopied(kind)).catch(() => {});
  };

  const toggleBookmark = () => {
    const next = !bookmarked;
    setBookmarked(next);
    try {
      localStorage.setItem(BOOKMARK_KEY, next ? '1' : '0');
    } catch {
      // ignore
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-surface text-on-surface">
      {/* Minimal Header */}
      <header className="w-full border-b border-outline-variant/60">
        <div className="max-w-4xl mx-auto px-5 sm:px-8 h-16 flex items-center justify-between gap-4">
          <a
            href="#top"
            className="inline-flex items-center gap-2 text-on-surface font-semibold text-[15px] tracking-tight whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-primary rounded-sm"
          >
            <Code2 className="w-[18px] h-[18px]" aria-hidden="true" />
            <span>Check vibecode</span>
          </a>

          <nav aria-label="Page sections" className="hidden sm:flex items-center gap-6 text-sm text-on-surface-variant">
            <a href="#examples" className="hover:text-on-surface transition-colors whitespace-nowrap shrink-0">Examples</a>
            <a href="#methodology" className="hover:text-on-surface transition-colors whitespace-nowrap shrink-0">How it works</a>
            {history.length > 0 && (
              <a href="#history" className="hover:text-on-surface transition-colors whitespace-nowrap shrink-0">History</a>
            )}
          </nav>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => copyText('url', window.location.href)}
              aria-label="Share link"
              title={copied === 'url' ? 'Link copied' : 'Copy page link'}
              className="inline-flex items-center justify-center w-9 h-9 rounded-full text-on-surface-variant hover:bg-surface-container-low hover:text-on-surface transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
            >
              {copied === 'url' ? <Check className="w-[17px] h-[17px] text-tertiary" /> : <Share2 className="w-[17px] h-[17px]" />}
            </button>
            <button
              type="button"
              onClick={toggleBookmark}
              aria-label={bookmarked ? 'Remove bookmark' : 'Bookmark this tool'}
              aria-pressed={bookmarked}
              className="inline-flex items-center justify-center w-9 h-9 rounded-full text-on-surface-variant hover:bg-surface-container-low hover:text-on-surface transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
            >
              <Bookmark className="w-[17px] h-[17px]" fill={bookmarked ? 'currentColor' : 'none'} />
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main id="top" className="flex-1 w-full max-w-4xl mx-auto px-5 sm:px-8 py-14 sm:py-20 flex flex-col gap-16">
        {/* Hero */}
        <section aria-labelledby="hero-heading" className="flex flex-col items-center text-center gap-6">
          <div className="flex flex-col items-center gap-4 max-w-2xl">
            <h1
              id="hero-heading"
              className="text-[clamp(2rem,5vw,3.125rem)] leading-[1.12] tracking-[-0.03em] font-bold text-on-surface text-balance"
            >
              Is it coded by a Human, AI, or both?
            </h1>
            <p className="text-base sm:text-[17px] leading-relaxed text-on-surface-variant max-w-xl text-pretty">
              Enter any website URL to inspect its live HTML structure, CSS patterns, and stack signals in seconds.
            </p>
          </div>

          <form onSubmit={onSubmit} noValidate className="w-full max-w-xl flex flex-col sm:flex-row items-stretch gap-2.5 pt-1">
            <label className="relative flex-1 flex items-center text-left">
              <span className="sr-only">Enter a website URL</span>
              <Globe className="w-[18px] h-[18px] text-on-surface-variant absolute left-3.5 pointer-events-none" aria-hidden="true" />
              <input
                ref={inputRef}
                type="url"
                inputMode="url"
                autoComplete="url"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder="Enter a website URL..."
                aria-invalid={Boolean(error)}
                className="w-full h-12 pl-11 pr-4 rounded-xl bg-surface-container border border-outline-variant font-mono text-sm text-on-surface placeholder:text-on-surface-variant focus:border-primary focus:ring-1 focus:ring-primary focus:outline-none transition-colors"
              />
            </label>
            <button
              type="submit"
              disabled={loading}
              className="h-12 px-6 rounded-xl bg-primary text-on-primary text-sm font-semibold inline-flex items-center justify-center gap-2 hover:opacity-90 active:scale-[0.99] disabled:opacity-60 transition cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
            >
              {loading ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                  <span>Inspecting</span>
                </>
              ) : (
                <>
                  <span>Analyze</span>
                  <ArrowRight className="w-4 h-4" aria-hidden="true" />
                </>
              )}
            </button>
          </form>

          {error && (
            <p role="alert" className="font-mono text-[13px] text-error max-w-xl">
              {error}
            </p>
          )}

          <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-2 text-[13px] font-mono text-on-surface-variant">
            <span>Try:</span>
            {QUICK_SITES.map((domain, i) => (
              <span key={domain} className="inline-flex items-center gap-3">
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => void analyze(domain)}
                  className="hover:text-on-surface underline decoration-outline underline-offset-4 hover:decoration-on-surface transition-colors disabled:opacity-50 cursor-pointer"
                >
                  {domain}
                </button>
                {i < QUICK_SITES.length - 1 && <span aria-hidden="true" className="text-outline">·</span>}
              </span>
            ))}
          </div>

          {/* Live Analysis Result */}
          {result && (
            <article
              ref={resultRef}
              className="w-full max-w-2xl mt-2 p-5 sm:p-6 rounded-xl bg-surface-container border border-outline-variant text-left flex flex-col gap-5"
            >
              <header className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-outline-variant">
                <div className="flex flex-col gap-1 min-w-0">
                  <span className="font-mono text-xs text-on-surface-variant">Analyzed domain</span>
                  <div className="flex items-center gap-2 min-w-0">
                    <h2 className="font-mono text-lg font-medium text-on-surface truncate">{result.domain}</h2>
                    <a
                      href={safeExternalUrl(result.url)}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={`Open ${result.domain}`}
                      className="text-on-surface-variant hover:text-on-surface shrink-0"
                    >
                      <ExternalLink className="w-4 h-4" />
                    </a>
                  </div>
                </div>
                <div className="flex sm:flex-col sm:items-end items-baseline gap-2 sm:gap-0.5 shrink-0">
                  <span className={`font-mono text-xl font-medium tabular-nums ${verdictTone(simScore?.verdict ?? result.verdict)}`}>
                    {simScore?.score ?? result.score}% AI
                  </span>
                  <span className="text-xs font-medium text-on-surface">
                    {simScore?.verdict ?? result.verdict}
                    {simScore && simScore.score !== result.score && (
                      <span className="text-on-surface-variant font-mono ml-1">(sim)</span>
                    )}
                  </span>
                </div>
              </header>

              {/* Meter & Summary */}
              <div className="flex flex-col gap-3">
                <div className="w-full h-1.5 rounded-full bg-surface-container-low overflow-hidden" aria-hidden="true">
                  <div
                    className={`h-full transition-transform duration-300 origin-left ${barTone(simScore?.score ?? result.score)}`}
                    style={{ transform: `scaleX(${Math.max(0.03, (simScore?.score ?? result.score) / 100)})` }}
                  />
                </div>
                <p className="text-sm leading-relaxed text-on-surface">{result.summary}</p>
                <p className="font-mono text-xs text-on-surface-variant">
                  {result.stack.join(' · ')}
                </p>
              </div>

              {/* Category Breakdown */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-1">
                {result.breakdown.map((item) => (
                  <div key={item.name} className="flex flex-col gap-1 py-2.5 border-t border-outline-variant">
                    <span className="text-xs text-on-surface-variant">{item.name}</span>
                    <span className="font-mono text-sm font-medium text-on-surface tabular-nums">{item.score}%</span>
                  </div>
                ))}
              </div>

              {/* Signals */}
              <ul className="flex flex-col gap-2.5 border-t border-outline-variant pt-4">
                {result.signals.map((sig) => (
                  <li key={sig.label} className="flex items-start gap-2.5 text-sm">
                    <span
                      aria-hidden="true"
                      className={`font-mono text-xs leading-5 shrink-0 w-3 ${
                        sig.lean === 'ai' ? 'text-error' : sig.lean === 'human' ? 'text-tertiary' : 'text-on-surface-variant'
                      }`}
                    >
                      {sig.lean === 'ai' ? '+' : sig.lean === 'human' ? '-' : '·'}
                    </span>
                    <div className="flex flex-col gap-0.5 min-w-0">
                      <span className="font-mono text-[13px] text-on-surface">{sig.label}</span>
                      <span className="text-xs text-on-surface-variant">{sig.detail}</span>
                    </div>
                  </li>
                ))}
              </ul>

              <footer className="flex flex-col gap-3 pt-3 border-t border-outline-variant text-xs font-mono text-on-surface-variant">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="tabular-nums">
                    {result.stats.htmlKb} KB · {result.stats.classes} classes · {result.stats.scripts} scripts · {(result.durationMs / 1000).toFixed(1)}s
                  </span>
                  <div className="flex items-center gap-4">
                    <button
                      type="button"
                      onClick={() => copyText('report', `${buildShareText(result)} ${window.location.href}`)}
                      className="inline-flex items-center gap-1.5 text-on-surface hover:opacity-70 transition-opacity cursor-pointer"
                    >
                      {copied === 'report' ? <Check className="w-3.5 h-3.5 text-tertiary" /> : <Copy className="w-3.5 h-3.5" />}
                      <span>{copied === 'report' ? 'Copied' : 'Copy'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setResult(null);
                        setSimScore(null);
                        setInput('');
                        inputRef.current?.focus();
                      }}
                      className="text-on-surface underline underline-offset-4 hover:opacity-70 transition-opacity cursor-pointer"
                    >
                      Check another
                    </button>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-2 pt-2.5 border-t border-outline-variant/60">
                  <span className="text-on-surface-variant">Share report:</span>
                  {shareLinks(result, typeof window !== 'undefined' ? window.location.href : '').map((link) => {
                    const Icon = link.icon;
                    return (
                      <a
                        key={link.label}
                        href={link.href}
                        target={link.label === 'Email' ? undefined : '_blank'}
                        rel={link.label === 'Email' ? undefined : 'noopener noreferrer'}
                        className="inline-flex items-center gap-1 text-on-surface hover:opacity-70 transition-opacity whitespace-nowrap"
                      >
                        <Icon className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>{link.label}</span>
                      </a>
                    );
                  })}
                  {typeof navigator !== 'undefined' && typeof navigator.share === 'function' && (
                    <button
                      type="button"
                      onClick={() => {
                        void navigator.share({
                          title: `${result.domain} — Check vibecode report`,
                          text: buildShareText(result),
                          url: window.location.href,
                        }).catch(() => {});
                      }}
                      className="inline-flex items-center gap-1 text-on-surface hover:opacity-70 transition-opacity cursor-pointer whitespace-nowrap"
                    >
                      <Share2 className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>More</span>
                    </button>
                  )}
                </div>
              </footer>
            </article>
          )}

          {result && (
            <section
              aria-labelledby="suggestions-heading"
              className="w-full max-w-2xl p-5 sm:p-6 rounded-xl bg-surface-container border border-outline-variant text-left flex flex-col gap-4"
            >
              <div className="flex flex-col gap-0.5">
                <h2 id="suggestions-heading" className="text-[15px] font-semibold text-on-surface">
                  Simple suggestions to improve
                </h2>
                <p className="text-xs text-on-surface-variant">
                  Easy tips based on this report — try them in the preview below.
                </p>
              </div>
              <ol className="divide-y divide-outline-variant/70 border-t border-outline-variant/70">
                {buildSuggestions(result).map((tip, i) => (
                  <li key={tip.title} className="py-3 flex items-start gap-3">
                    <span className="font-mono text-xs text-on-surface-variant tabular-nums pt-0.5 shrink-0">
                      {i + 1}.
                    </span>
                    <div className="flex flex-col gap-0.5 min-w-0">
                      <span className="text-sm font-medium text-on-surface">{tip.title}</span>
                      <p className="text-sm leading-relaxed text-on-surface-variant">{tip.detail}</p>
                    </div>
                  </li>
                ))}
              </ol>
            </section>
          )}

          {result && result.preview && result.sim && (
            <PreviewLab
              key={`${result.domain}-${result.scannedAt}`}
              domain={result.domain}
              url={result.url}
              originalScore={result.score}
              originalBreakdown={result.breakdown}
              preview={result.preview}
              initialSim={result.sim}
              onSimScoreChange={(score, verdict) => setSimScore({ score, verdict })}
            />
          )}
        </section>

        {/* Live Examples Grid */}
        <section id="examples" aria-labelledby="examples-heading" className="flex flex-col gap-4 pt-8 border-t border-outline-variant">
          <div className="flex items-baseline justify-between gap-4">
            <h2 id="examples-heading" className="text-[15px] font-semibold text-on-surface">
              Inspect a Live Example
            </h2>
            <span className="font-mono text-xs text-on-surface-variant">Click to scan</span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-stretch">
            {EXAMPLES.map((item) => (
              <button
                key={item.domain}
                type="button"
                disabled={loading}
                onClick={() => void analyze(item.domain)}
                className="text-left h-full p-4 rounded-xl bg-surface-container border border-outline-variant flex flex-col justify-between gap-3 hover:border-outline hover:bg-surface-container-low transition-colors cursor-pointer disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-[13px] font-medium text-on-surface">{item.domain}</span>
                  <ArrowRight className="w-3.5 h-3.5 text-on-surface-variant shrink-0" aria-hidden="true" />
                </div>
                <p className="text-sm leading-relaxed text-on-surface-variant">{item.note}</p>
              </button>
            ))}
          </div>
        </section>

        {/* Recently Checked (persisted real scans only) */}
        {history.length > 0 && (
          <section id="history" aria-labelledby="history-heading" className="flex flex-col gap-4 pt-8 border-t border-outline-variant">
            <div className="flex items-baseline justify-between gap-4">
              <h2 id="history-heading" className="text-[15px] font-semibold text-on-surface">
                Recently Checked
              </h2>
              <button
                type="button"
                onClick={() => setHistory([])}
                className="inline-flex items-center gap-1.5 font-mono text-xs text-on-surface-variant hover:text-on-surface transition-colors cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Clear</span>
              </button>
            </div>
            <div className="divide-y divide-outline-variant border-y border-outline-variant">
              {history.map((item) => (
                <button
                  key={item.domain}
                  type="button"
                  onClick={() => {
                    setResult(item);
                    setSimScore(null);
                    setInput(item.domain);
                    requestAnimationFrame(() => resultRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }));
                  }}
                  className="w-full py-3 flex items-center justify-between gap-4 text-left hover:bg-surface-container-low/70 px-2 -mx-2 rounded-md transition-colors cursor-pointer"
                >
                  <div className="flex flex-col sm:flex-row sm:items-center gap-0.5 sm:gap-3 min-w-0">
                    <span className="font-mono text-[13px] font-medium text-on-surface truncate">{item.domain}</span>
                    <span className="font-mono text-xs text-on-surface-variant truncate">{item.stack.slice(0, 3).join(' · ')}</span>
                  </div>
                  <span className={`font-mono text-xs tabular-nums shrink-0 ${verdictTone(item.verdict)}`}>
                    {item.score}% AI · {item.verdict}
                  </span>
                </button>
              ))}
            </div>
          </section>
        )}

        {/* How It Works */}
        <section id="methodology" aria-labelledby="methodology-heading" className="flex flex-col gap-5 pt-8 border-t border-outline-variant">
          <h2 id="methodology-heading" className="text-[15px] font-semibold text-on-surface">
            How It Scores
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {METHODOLOGY.map((step) => (
              <div key={step.num} className="flex flex-col gap-1.5">
                <span className="font-mono text-xs text-on-surface-variant tabular-nums">{step.num}.</span>
                <h3 className="text-sm font-semibold text-on-surface">{step.title}</h3>
                <p className="text-sm leading-relaxed text-on-surface-variant">{step.text}</p>
              </div>
            ))}
          </div>
        </section>
      </main>

      {/* Footer */}
      <footer className="w-full py-7 border-t border-outline-variant/60">
        <div className="max-w-4xl mx-auto px-5 sm:px-8 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs font-mono text-on-surface-variant">
          <span>Check vibecode — Human, AI, or both?</span>
          <span>Public URLs only · No code stored</span>
        </div>
      </footer>
    </div>
  );
}
