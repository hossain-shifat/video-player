// web/src/Setup/IntroductionPage.jsx — step 2 of 3 (Introduction). One screen on desktop (dvh), scrolls on phones.
import { useState } from "react";
import { useNavigate } from "react-router";
import { ArrowLeft, ArrowRight, Info, Folder, Play, Search, Server, Smartphone, ShieldCheck, Monitor, ChevronRight } from "lucide-react";
import { Brand, Button, Nudge, DocsModal, FluxStyles } from "./SetupUI";
import { ProgressSegments } from "./WelcomePage";
import { useSetupStatus } from "./SetupGate";

const CARDS = [
    { icon: Folder, tone: "text-primary", title: "Folder-first library", body: "Add any folder, local or on your network. FLUX scans it and builds your library. No heavy database to manage." },
    { icon: Play, tone: "text-primary", title: "A player built for comfort", body: "Swipe to seek, change volume and brightness. Speed control, subtitles, audio tracks and resume." },
    { icon: Search, tone: "text-warning", title: "A smart library", body: "Posters and descriptions from TMDB. Movies and series kept apart, with fast search." },
    { icon: Server, tone: "text-info", title: "Plays everything", body: "Direct play when your device can. Automatic streaming conversion when it cannot." },
    { icon: Smartphone, tone: "text-success", title: "Every screen", body: "The same library on the web and on the Android app." },
    { icon: ShieldCheck, tone: "text-primary", title: "Yours to control", body: "Runs on your hardware. You decide who gets in and what they can see." },
];

export default function IntroductionPage() {
    const nav = useNavigate();
    const { data } = useSetupStatus();
    const [docs, setDocs] = useState(false);
    return (
        <div className="flex min-h-dvh flex-col overflow-x-hidden bg-base-100 text-base-content lg:h-dvh lg:overflow-hidden">
            <FluxStyles />
            <div className="mx-auto flex min-h-0 w-full max-w-[1280px] flex-1 flex-col px-5 pt-5 sm:px-10 lg:px-[72px] lg:pt-[clamp(18px,4.5dvh,40px)]">
                <header className="flex shrink-0 items-center justify-between gap-4">
                    <Brand version={data?.version} />
                    <button onClick={() => setDocs(true)} className="cursor-pointer rounded-md px-1 text-[14px] text-base-content/60 transition-colors hover:text-base-content focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary">
                        Documentation
                    </button>
                </header>
                <main className="flex min-h-0 flex-1 flex-col gap-8 py-7 lg:grid lg:grid-cols-[minmax(0,480px)_minmax(0,1fr)] lg:items-center lg:gap-10 lg:overflow-y-auto lg:overflow-x-hidden lg:py-[clamp(8px,2dvh,20px)]">
                    <div className="flux-rise">
                        <p className="font-mono text-[12px] font-semibold uppercase tracking-[0.16em] text-primary/90">Step 2 of 3 · Introduction</p>
                        <h1 className="mt-3 font-black leading-none tracking-[-0.03em]" style={{ fontSize: "clamp(34px, 6.4dvh, 46px)" }}>
                            Meet <span className="text-primary">FLUX</span>
                        </h1>
                        <p className="mt-[clamp(10px,2.4dvh,20px)] text-[clamp(16px,2.4dvh,20px)] font-semibold leading-snug">A media server that feels like a streaming app, and belongs to you.</p>
                        <p className="mt-3 text-[clamp(14px,2dvh,16px)] leading-relaxed text-base-content/55">Keep your movies, series and anime where they already are. FLUX turns those folders into a polished library you can watch anywhere.</p>
                        <div className="mt-[clamp(14px,3dvh,28px)] rounded-xl border border-base-content/10 bg-base-200 p-4 sm:p-5">
                            <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-base-content/55">How it works</p>
                            <div className="mt-4 flex items-start justify-between gap-1">
                                {[
                                    { i: Folder, c: "text-primary", t: "Your folders" },
                                    { i: Server, c: "text-info", t: "FLUX server" },
                                    { i: Monitor, c: "text-success", t: "Your screens" },
                                ].map((s, k) => (
                                    <div key={s.t} className="flex min-w-0 flex-1 items-start">
                                        <div className="flex flex-1 flex-col items-center gap-2 text-center">
                                            <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-base-300">
                                                <s.i size={20} className={s.c} />
                                            </span>
                                            <span className="text-[13px] font-bold leading-tight">{s.t}</span>
                                        </div>
                                        {k < 2 && <ChevronRight size={15} className="mt-[17px] shrink-0 text-base-content/35" />}
                                    </div>
                                ))}
                            </div>
                        </div>
                        <div className="mt-3 flex items-start gap-3 rounded-xl border border-base-content/10 bg-base-200 p-4">
                            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary/15 text-primary">
                                <Info size={15} />
                            </span>
                            <p className="text-[13px] leading-relaxed text-base-content/70">FLUX does not provide any movies, series, anime or illegal content. It is only a streaming tool for the media you own.</p>
                        </div>
                    </div>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4 lg:content-center [@media(min-width:1024px)_and_(max-height:800px)]:gap-3">
                        {CARDS.map((c, i) => (
                            <div key={c.title} style={{ animationDelay: `${60 * i}ms` }} className="flux-rise group flex min-w-0 flex-col rounded-xl border border-base-content/10 bg-base-200 p-5 transition-all duration-200 hover:-translate-y-0.5 hover:border-base-content/20 hover:bg-base-200/80 lg:p-[clamp(14px,2.3dvh,22px)] [@media(min-width:1024px)_and_(max-height:800px)]:flex-row [@media(min-width:1024px)_and_(max-height:800px)]:gap-3 [@media(min-width:1024px)_and_(max-height:800px)]:p-3.5">
                                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-base-300 transition-colors group-hover:bg-base-100 [@media(min-width:1024px)_and_(max-height:800px)]:h-9 [@media(min-width:1024px)_and_(max-height:800px)]:w-9">
                                    <c.icon size={19} className={c.tone} />
                                </span>
                                <div className="min-w-0">
                                    <h2 className="mt-[clamp(8px,1.8dvh,16px)] text-[15px] font-bold [@media(min-width:1024px)_and_(max-height:800px)]:mt-0">{c.title}</h2>
                                    <p className="mt-1.5 text-[13px] leading-relaxed text-base-content/60 [@media(min-width:1024px)_and_(max-height:800px)]:mt-1 [@media(min-width:1024px)_and_(max-height:800px)]:text-[12.5px] [@media(min-width:1024px)_and_(max-height:800px)]:leading-snug">{c.body}</p>
                                </div>
                            </div>
                        ))}
                    </div>
                </main>
            </div>
            <footer className="shrink-0 border-t border-base-content/10">
                <div className="mx-auto flex w-full max-w-[1280px] items-center justify-between gap-3 px-5 py-4 sm:px-10 lg:px-[72px] lg:py-[clamp(12px,2.6dvh,24px)]">
                    <Button variant="ghost" onClick={() => nav("/setup")}>
                        <ArrowLeft size={16} /> <span className="hidden sm:inline">Back</span>
                    </Button>
                    <ProgressSegments step={2} className="hidden sm:grid" />
                    <Button onClick={() => nav("/setup/wizard")} className="px-7">
                        Next
                        <Nudge>
                            <ArrowRight size={16} />
                        </Nudge>
                    </Button>
                </div>
            </footer>
            {docs && <DocsModal onClose={() => setDocs(false)} />}
        </div>
    );
}
