// web/src/Setup/WelcomePage.jsx — step 1 of 3 (Welcome). Fits one screen (dvh) on desktop; scrolls only on small phones.
import { useEffect, useState } from "react";
import { useNavigate } from "react-router";
import { ArrowRight, Info, Check, Play, Monitor, Smartphone, Film, Folder } from "lucide-react";
import { Brand, Button, Nudge, DocsModal, FitBox, FluxStyles, cx } from "./SetupUI";
import { useSetupStatus } from "./SetupGate";

export function ProgressSegments({ step, className }) {
    const items = ["1. Welcome", "2. Introduction", "3. Setup"];
    return (
        <div className={cx("grid grid-cols-3 gap-2 sm:grid-cols-[repeat(3,104px)] sm:gap-4", className)} role="progressbar" aria-valuemin={1} aria-valuemax={3} aria-valuenow={step} aria-label="Setup progress">
            {items.map((t, i) => (
                <div key={t} className="min-w-0">
                    <div className={cx("h-1 rounded-full transition-colors duration-300", i < step ? "bg-primary" : "bg-base-content/12")} />
                    <p className={cx("mt-2 truncate text-[12px] font-semibold sm:text-[13px]", i === step - 1 ? "text-base-content" : "text-base-content/50")}>{t}</p>
                </div>
            ))}
        </div>
    );
}

const nav = ["Home", "Movies", "Series", "Anime", "Folders"];
// Artwork drawn on a 625×604 board (measured from the design) and scaled to fit by <FitBox>.
function HeroArt() {
    return (
        <div aria-hidden="true">
            <div className="absolute left-[34px] top-0 h-[410px] w-[591px] overflow-hidden rounded-2xl border border-base-content/12 bg-base-200 shadow-2xl shadow-black/50">
                <div className="flex items-center gap-2 border-b border-base-content/10 px-4 py-3">
                    {[0, 1, 2].map((i) => (
                        <span key={i} className="h-2.5 w-2.5 rounded-full bg-base-content/15" />
                    ))}
                    <span className="mx-auto -translate-x-3 rounded-md border border-base-content/10 bg-base-100 px-8 py-1 font-mono text-[12px] text-base-content/70">flux.local</span>
                </div>
                <div className="flex h-[360px]">
                    <div className="w-[118px] space-y-1 border-r border-base-content/10 p-2.5 text-[13px]">
                        {nav.map((n, i) => (
                            <div key={n} className={cx("flex items-center gap-2 rounded-lg px-3 py-2", i === 0 ? "bg-base-300 text-base-content" : "text-base-content/60")}>
                                {i === 0 ? <Monitor size={14} className="text-primary" /> : i === 4 ? <Folder size={14} /> : <Film size={14} />}
                                {n}
                            </div>
                        ))}
                    </div>
                    <div className="min-w-0 flex-1 p-4">
                        <div className="rounded-lg border border-base-content/10 px-3 py-2.5 text-[13px] text-base-content/50">Search your library</div>
                        <div className="mt-3 flex h-[148px] flex-col justify-end rounded-xl bg-primary/20 p-4">
                            <div className="h-2.5 w-28 rounded bg-base-content/80" />
                            <div className="mt-2 h-1.5 w-44 rounded bg-base-content/30" />
                            <div className="mt-3 flex gap-2">
                                <span className="rounded-md bg-primary px-3 py-1.5 text-[12px] font-bold text-primary-content">Resume 42:18</span>
                                <span className="rounded-md border border-base-content/15 px-3 py-1.5 text-[12px]">Details</span>
                            </div>
                        </div>
                        <p className="mt-4 text-[13px] font-bold">Continue watching</p>
                        <div className="mt-2 grid grid-cols-4 gap-2">
                            {["bg-warning/25", "bg-info/25", "bg-success/25", "bg-base-content/15"].map((c) => (
                                <div key={c} className={cx("h-[70px] rounded-md", c)} />
                            ))}
                        </div>
                    </div>
                </div>
            </div>
            <div className="flux-float absolute left-[430px] top-[47px] flex items-center gap-3 rounded-xl border border-base-content/12 bg-base-200 px-4 py-3 shadow-xl shadow-black/40">
                <Check size={18} className="text-success" />
                <div>
                    <p className="text-[13px] font-bold leading-tight">Library scanned</p>
                    <p className="text-[12px] leading-tight text-base-content/60">3 folders, ready</p>
                </div>
            </div>
            <div className="absolute left-[130px] top-[343px] h-[261px] w-[452px] overflow-hidden rounded-2xl border border-base-content/12 bg-gradient-to-b from-info/25 from-55% to-base-200 to-55% shadow-2xl shadow-black/50">
                <div className="flex justify-between p-3 text-[12px]">
                    <span className="rounded-md border border-base-content/10 bg-base-100/70 px-2.5 py-1 font-mono">Gestures on</span>
                    <span className="rounded-md border border-base-content/10 bg-base-100/70 px-2.5 py-1 font-mono">1.25x · CC</span>
                </div>
                <div className="relative flex h-[130px] items-center justify-center">
                    <Monitor size={14} className="absolute left-4 top-0 text-base-content/70" />
                    <Smartphone size={14} className="absolute right-4 top-0 text-base-content/70" />
                    <span className="absolute left-5 top-6 h-[88px] w-1.5 rounded bg-base-content/20"><span className="absolute bottom-0 h-1/2 w-full rounded bg-base-content/70" /></span>
                    <span className="absolute right-5 top-6 h-[88px] w-1.5 rounded bg-base-content/20"><span className="absolute bottom-0 h-3/4 w-full rounded bg-base-content/70" /></span>
                    <span className="absolute left-3 top-[118px] font-mono text-[10px] text-base-content/60">62%</span>
                    <span className="absolute right-3 top-[118px] font-mono text-[10px] text-base-content/60">80%</span>
                    <div className="flex h-[78px] w-[78px] flex-col items-center justify-center rounded-full border border-base-content/20 bg-base-100/60 text-[17px] font-bold">
                        +10s
                        <ArrowRight size={13} className="text-primary" />
                    </div>
                </div>
                <div className="px-6">
                    <span className="mb-2 ml-[calc(38%-34px)] inline-block rounded-md border border-base-content/12 bg-base-100/80 px-2.5 py-1 font-mono text-[11px]">00:42:18</span>
                    <div className="relative h-1.5 rounded-full bg-base-content/15">
                        <span className="absolute inset-y-0 left-0 w-[38%] rounded-full bg-primary" />
                        <span className="absolute left-[38%] top-1/2 h-4 w-4 -translate-y-1/2 rounded-full bg-white" />
                    </div>
                </div>
            </div>
            <div className="absolute left-0 top-[420px] flex items-center gap-3 rounded-xl border border-base-content/12 bg-base-200 px-4 py-3 shadow-xl shadow-black/40">
                <Play size={16} className="text-primary" />
                <div>
                    <p className="text-[13px] font-bold leading-tight">Direct play</p>
                    <p className="text-[12px] leading-tight text-base-content/60">No conversion needed</p>
                </div>
            </div>
        </div>
    );
}

export default function WelcomePage() {
    const nav = useNavigate();
    const { data } = useSetupStatus();
    const [docs, setDocs] = useState(false);
    const next = () => nav("/setup/introduction");
    useEffect(() => {
        const h = (e) => e.key === "Enter" && !docs && !(e.target instanceof HTMLButtonElement || e.target instanceof HTMLAnchorElement) && next();
        window.addEventListener("keydown", h);
        return () => window.removeEventListener("keydown", h);
    });
    return (
        <div className="min-h-dvh overflow-x-hidden bg-base-100 text-base-content lg:h-dvh lg:overflow-hidden">
            <FluxStyles />
            <div className="mx-auto flex min-h-dvh max-w-[1280px] flex-col px-5 py-5 sm:px-10 lg:h-dvh lg:min-h-0 lg:px-[72px] lg:py-[clamp(20px,5dvh,44px)]">
                <header className="flex shrink-0 items-center justify-between gap-4">
                    <Brand version={data?.version} />
                    <button onClick={() => setDocs(true)} className="cursor-pointer rounded-md px-1 text-[14px] text-base-content/60 transition-colors hover:text-base-content focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary">
                        Documentation
                    </button>
                </header>
                <main className="flex min-h-0 flex-1 flex-col gap-8 py-8 lg:grid lg:grid-cols-[minmax(0,560px)_minmax(0,1fr)] lg:items-center lg:gap-6 lg:py-[clamp(8px,2dvh,24px)]">
                    <div className="flux-rise">
                        <h1 className="font-semibold leading-none text-base-content/55" style={{ fontSize: "clamp(24px, min(7.4vw, 4.4dvh), 36px)" }}>
                            Welcome to
                        </h1>
                        <p className="font-black leading-[.88] tracking-[-.045em] text-primary" style={{ fontSize: "clamp(60px, min(18.5dvh, 27vw), 134px)", marginTop: "clamp(2px,1dvh,10px)" }}>
                            FLUX
                        </p>
                        <p className="mt-[clamp(14px,4dvh,36px)] text-[clamp(17px,2.7dvh,22px)] font-semibold leading-snug">Your personal media server. Your library. Your experience.</p>
                        <p className="mt-3 max-w-[520px] text-[clamp(14px,2.1dvh,17px)] leading-relaxed text-base-content/55">Organize and stream your own movies, series and anime from your own server, to every screen you own.</p>
                        <div className="mt-[clamp(16px,3.6dvh,32px)] flex flex-wrap items-center gap-x-4 gap-y-3">
                            <Button onClick={next} className="h-[50px] px-7 text-[15px]">
                                Let's Get Started
                                <Nudge>
                                    <ArrowRight size={17} />
                                </Nudge>
                            </Button>
                            <span className="hidden text-[13px] text-base-content/50 sm:inline">
                                or press <kbd className="ml-1 rounded-md border border-base-content/15 px-2 py-1 font-mono text-[11px]">Enter</kbd>
                            </span>
                        </div>
                        <div className="mt-[clamp(16px,3.6dvh,32px)] flex max-w-[480px] items-start gap-4 rounded-xl border border-base-content/10 bg-base-200 p-4">
                            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary/15 text-primary">
                                <Info size={17} />
                            </span>
                            <p className="text-[14px] leading-relaxed text-base-content/70">FLUX does not provide any movies, series, anime or illegal content. It is only a streaming tool for the media you own.</p>
                        </div>
                    </div>
                    <FitBox baseW={625} baseH={604} className="hidden h-full lg:flex">
                        <HeroArt />
                    </FitBox>
                </main>
                <footer className="shrink-0 pt-2">
                    <ProgressSegments step={1} />
                </footer>
            </div>
            {docs && <DocsModal onClose={() => setDocs(false)} />}
        </div>
    );
}
