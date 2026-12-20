import { useMemo, useState } from 'react';
import { ExternalLink, Monitor, RotateCcw, SlidersHorizontal } from 'lucide-react';

export type PreviewData = {
  title: string;
  headline: string;
  subtext: string;
  cta: string;
  nav: string[];
  bg: string;
  fg: string;
  accent: string;
};

export type SimInputs = {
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

type Props = {
  domain: string;
  url: string;
  originalScore: number;
  originalBreakdown: { name: string; score: number }[];
  preview: PreviewData;
  initialSim: SimInputs;
  onSimScoreChange: (score: number, verdict: 'Human-Coded' | 'Coded by Both' | 'VibeCoded') => void;
};

const COPY_CLICHES = /\b(supercharge|unleash|unlock the power|elevate your|revolutionize|seamless(?:ly)?|next-generation|cutting-edge|game-changer|built for the future|transform your workflow|empower your)\b/gi;
const clamp = (n: number) => Math.max(0, Math.min(100, Math.round(n)));
const countCliches = (s: string) => [...new Set((s.match(COPY_CLICHES) || []).map((m) => m.toLowerCase()))];

const verdictFor = (score: number): 'Human-Coded' | 'Coded by Both' | 'VibeCoded' =>
  score >= 65 ? 'VibeCoded' : score >= 38 ? 'Coded by Both' : 'Human-Coded';

const scoreBundle = (sim: SimInputs, copyCountDelta: number, baseCopyScore: number) => {
  const utility = clamp((sim.utilityPct / 100) * 115 + (sim.hasShadcn ? 16 : 0) - (sim.hasCanvas ? 18 : 0));
  const builder = sim.hasBuilderTag
    ? 86
    : sim.visualBuilderBoost
      ? 55
      : clamp(22 + (sim.hasDefaultFont ? 18 : 0) - (sim.hasCustomFonts && !sim.hasDefaultFont ? 12 : 0));
  const copy = clamp(baseCopyScore + copyCountDelta * 16);
  const craft = clamp(
    52 -
      (sim.hasCanvas ? 22 : 0) -
      (sim.hasRichSvgs ? 10 : 0) -
      (sim.hasCustomStyles ? 6 : 0) +
      (sim.utilityPct > 65 ? 18 : 0) +
      (sim.lowScriptSmallDom ? 10 : 0)
  );
  return {
    total: clamp(utility * 0.34 + builder * 0.3 + copy * 0.16 + craft * 0.2),
    utility,
    builder,
    copy,
    craft,
  };
};

const safeHref = (raw: string) => {
  try {
    const u = new URL(raw);
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.toString() : '';
  } catch {
    return '';
  }
};

export default function PreviewLab({
  domain,
  url,
  originalScore,
  originalBreakdown,
  preview,
  initialSim,
  onSimScoreChange,
}: Props) {
  const [mode, setMode] = useState<'edit' | 'live'>('edit');
  const [headline, setHeadline] = useState(preview.headline);
  const [subtext, setSubtext] = useState(preview.subtext);
  const [cta, setCta] = useState(preview.cta);
  const [sim, setSim] = useState<SimInputs>(initialSim);

  const baseCopyScore = originalBreakdown.find((b) => b.name === 'Copy Patterns')?.score ?? 18;
  const origCliches = useMemo(
    () => countCliches(`${preview.headline} ${preview.subtext} ${preview.cta}`),
    [preview]
  );
  const draftCliches = useMemo(
    () => countCliches(`${headline} ${subtext} ${cta}`),
    [headline, subtext, cta]
  );

  const origBundle = useMemo(() => scoreBundle(initialSim, 0, baseCopyScore), [initialSim, baseCopyScore]);
  const current = useMemo(() => {
    const bundle = scoreBundle(sim, draftCliches.length - origCliches.length, baseCopyScore);
    const score = clamp(originalScore + (bundle.total - origBundle.total));
    return { ...bundle, score, delta: score - originalScore, verdict: verdictFor(score) };
  }, [sim, draftCliches.length, origCliches.length, baseCopyScore, origBundle.total, originalScore]);

  const emit = (nextSim: SimInputs, nextHeadline = headline, nextSubtext = subtext, nextCta = cta) => {
    const nextCliches = countCliches(`${nextHeadline} ${nextSubtext} ${nextCta}`);
    const nextBundle = scoreBundle(nextSim, nextCliches.length - origCliches.length, baseCopyScore);
    const nextScore = clamp(originalScore + (nextBundle.total - origBundle.total));
    onSimScoreChange(nextScore, verdictFor(nextScore));
  };

  const updateSim = <K extends keyof SimInputs>(key: K, value: SimInputs[K]) => {
    const next = { ...sim, [key]: value };
    setSim(next);
    emit(next);
  };

  const resetAll = () => {
    setHeadline(preview.headline);
    setSubtext(preview.subtext);
    setCta(preview.cta);
    setSim(initialSim);
    onSimScoreChange(originalScore, verdictFor(originalScore));
  };

  const isDirty =
    headline !== preview.headline ||
    subtext !== preview.subtext ||
    cta !== preview.cta ||
    JSON.stringify(sim) !== JSON.stringify(initialSim);

  const isDarkPreview = preview.bg.toLowerCase() === '#111111';
  const toggles: { key: keyof SimInputs; label: string; hint: string }[] = [
    { key: 'hasBuilderTag', label: 'AI builder tags', hint: 'Raises score' },
    { key: 'hasShadcn', label: 'Default UI kit (shadcn/Lucide)', hint: 'Raises score' },
    { key: 'hasDefaultFont', label: 'Default font (Inter/Geist)', hint: 'Raises score' },
    { key: 'hasCanvas', label: 'Custom Canvas / WebGL hero', hint: 'Lowers score' },
    { key: 'hasRichSvgs', label: 'Hand-crafted inline SVGs', hint: 'Lowers score' },
  ];

  const liveUrl = safeHref(url);

  return (
    <section aria-label="Interactive site preview" className="w-full max-w-4xl border border-outline-variant rounded-xl bg-surface-container overflow-hidden text-left">
      {/* Browser-style Toolbar */}
      <div className="px-4 py-2.5 bg-surface-container-low border-b border-outline-variant flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0 font-mono text-xs text-on-surface-variant">
          <span className="truncate max-w-[180px] sm:max-w-[260px] text-on-surface">{domain}</span>
          <span aria-hidden="true">·</span>
          <span className="tabular-nums whitespace-nowrap">
            {current.score}% AI
            {current.delta !== 0 && (
              <span className={current.delta > 0 ? 'text-error ml-1' : 'text-tertiary ml-1'}>
                ({current.delta > 0 ? `+${current.delta}` : current.delta})
              </span>
            )}
          </span>
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setMode('edit')}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
              mode === 'edit' ? 'bg-surface-container text-on-surface border border-outline-variant' : 'text-on-surface-variant hover:text-on-surface'
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Editable preview</span>
          </button>
          <button
            type="button"
            onClick={() => setMode('live')}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
              mode === 'live' ? 'bg-surface-container text-on-surface border border-outline-variant' : 'text-on-surface-variant hover:text-on-surface'
            }`}
          >
            <Monitor className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Live frame</span>
          </button>
        </div>
      </div>

      {mode === 'live' ? (
        <div className="flex flex-col">
          <div className="px-4 py-2 text-xs font-mono text-on-surface-variant border-b border-outline-variant flex flex-wrap items-center justify-between gap-2">
            <span>Some sites block iframe embedding via security headers.</span>
            {liveUrl && (
              <a
                href={liveUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-on-surface underline underline-offset-4 hover:opacity-70 whitespace-nowrap"
              >
                <span>Open directly</span>
                <ExternalLink className="w-3 h-3" aria-hidden="true" />
              </a>
            )}
          </div>
          {liveUrl ? (
            <iframe
              title={`Live preview of ${domain}`}
              src={liveUrl}
              sandbox="allow-scripts allow-forms"
              referrerPolicy="no-referrer"
              className="w-full h-[380px] sm:h-[440px] bg-white border-0"
            />
          ) : (
            <p className="p-8 text-sm text-on-surface-variant">Unable to embed this URL.</p>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12">
          {/* Editable Mockup Canvas */}
          <div
            className="lg:col-span-7 p-5 sm:p-7 flex flex-col justify-between gap-6 border-b lg:border-b-0 lg:border-r border-outline-variant min-h-[300px] transition-colors"
            style={{
              backgroundColor: preview.bg,
              color: preview.fg,
              fontFamily: sim.hasDefaultFont ? 'ui-sans-serif, system-ui, sans-serif' : '"Plus Jakarta Sans", Georgia, serif',
            }}
          >
            {/* Extracted mini navbar */}
            <div className="flex items-center justify-between gap-3 text-xs opacity-75">
              <span className="font-semibold truncate">{domain}</span>
              <div className="flex items-center gap-3 overflow-hidden">
                {preview.nav.slice(0, 3).map((n) => (
                  <span key={n} className="truncate whitespace-nowrap">{n}</span>
                ))}
              </div>
            </div>

            {/* Directly editable hero content */}
            <div className="flex flex-col gap-3">
              {sim.hasCanvas && (
                <div
                  aria-hidden="true"
                  className="h-16 rounded-lg border border-current/15 flex items-center justify-center font-mono text-[11px] opacity-75"
                  style={{
                    backgroundImage: isDarkPreview
                      ? 'radial-gradient(circle at 25% 40%, rgba(15,118,110,0.45), transparent 60%), radial-gradient(circle at 75% 60%, rgba(255,255,255,0.14), transparent 55%)'
                      : 'radial-gradient(circle at 25% 40%, rgba(15,118,110,0.2), transparent 60%), radial-gradient(circle at 75% 60%, rgba(17,17,17,0.08), transparent 55%)',
                  }}
                >
                  Interactive Canvas / WebGL layer
                </div>
              )}

              <label className="block">
                <span className="sr-only">Preview headline</span>
                <input
                  type="text"
                  value={headline}
                  onChange={(e) => {
                    setHeadline(e.target.value);
                    emit(sim, e.target.value, subtext, cta);
                  }}
                  className="w-full bg-transparent text-xl sm:text-2xl font-bold tracking-tight leading-tight border border-dashed border-current/25 hover:border-current/45 focus:border-current rounded-md px-2 py-1 -mx-2 focus:outline-none"
                />
              </label>

              <label className="block">
                <span className="sr-only">Preview description</span>
                <textarea
                  rows={2}
                  value={subtext}
                  onChange={(e) => {
                    setSubtext(e.target.value);
                    emit(sim, headline, e.target.value, cta);
                  }}
                  className="w-full bg-transparent text-sm leading-relaxed opacity-85 border border-dashed border-current/20 hover:border-current/40 focus:border-current rounded-md px-2 py-1 -mx-2 resize-none focus:outline-none"
                />
              </label>

              <div className="flex flex-wrap items-center gap-3 pt-1">
                <label className="inline-flex">
                  <span className="sr-only">Preview button label</span>
                  <input
                    type="text"
                    value={cta}
                    onChange={(e) => {
                      setCta(e.target.value);
                      emit(sim, headline, subtext, e.target.value);
                    }}
                    style={{
                      backgroundColor: preview.fg,
                      color: preview.bg,
                      borderRadius: sim.hasShadcn ? '8px' : '2px',
                    }}
                    className="px-3.5 py-1.5 text-xs font-semibold w-auto max-w-[180px] focus:outline-none focus:ring-2 focus:ring-current/50"
                  />
                </label>
                {sim.hasRichSvgs && (
                  <svg width="26" height="26" viewBox="0 0 26 26" fill="none" aria-hidden="true" className="opacity-75">
                    <circle cx="13" cy="13" r="10" stroke="currentColor" strokeWidth="1.25" />
                    <path d="M5 13c4-6 12-6 16 0-4 6-12 6-16 0Z" stroke="currentColor" strokeWidth="1.25" />
                    <circle cx="13" cy="13" r="2.5" fill="currentColor" />
                  </svg>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono opacity-65 pt-2 border-t border-current/15">
              <span>Edit text above directly to test copy impact</span>
              {draftCliches.length > 0 ? (
                <span>AI copy phrases: {draftCliches.slice(0, 3).join(', ')}</span>
              ) : (
                <span>No cliché phrases detected</span>
              )}
            </div>
          </div>

          {/* Signal Controls */}
          <div className="lg:col-span-5 p-5 flex flex-col gap-4 bg-surface-container">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-on-surface">Adjust signals</h3>
              {isDirty && (
                <button
                  type="button"
                  onClick={resetAll}
                  className="inline-flex items-center gap-1 font-mono text-xs text-on-surface-variant hover:text-on-surface cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" aria-hidden="true" />
                  <span>Reset</span>
                </button>
              )}
            </div>

            <label className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="text-on-surface">Utility class density</span>
                <span className="font-mono text-on-surface-variant tabular-nums">{sim.utilityPct}%</span>
              </div>
              <input
                type="range"
                min={0}
                max={100}
                value={sim.utilityPct}
                onChange={(e) => updateSim('utilityPct', Number(e.target.value))}
                className="w-full accent-primary cursor-pointer"
              />
            </label>

            <div className="divide-y divide-outline-variant/70 border-y border-outline-variant/70">
              {toggles.map((item) => {
                const checked = Boolean(sim[item.key]);
                return (
                  <label key={item.key} className="flex items-center justify-between gap-3 py-2.5 cursor-pointer">
                    <span className="flex flex-col min-w-0">
                      <span className="text-xs font-medium text-on-surface">{item.label}</span>
                      <span className="font-mono text-[11px] text-on-surface-variant">{item.hint}</span>
                    </span>
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={(e) => updateSim(item.key, e.target.checked as SimInputs[typeof item.key])}
                      className="w-4 h-4 accent-primary rounded cursor-pointer shrink-0"
                    />
                  </label>
                );
              })}
            </div>

            <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-xs font-mono text-on-surface-variant pt-0.5">
              <span className="flex justify-between">
                <span>Utility</span>
                <span className="text-on-surface tabular-nums">{current.utility}%</span>
              </span>
              <span className="flex justify-between">
                <span>Builder</span>
                <span className="text-on-surface tabular-nums">{current.builder}%</span>
              </span>
              <span className="flex justify-between">
                <span>Copy</span>
                <span className="text-on-surface tabular-nums">{current.copy}%</span>
              </span>
              <span className="flex justify-between">
                <span>Craft</span>
                <span className="text-on-surface tabular-nums">{current.craft}%</span>
              </span>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
