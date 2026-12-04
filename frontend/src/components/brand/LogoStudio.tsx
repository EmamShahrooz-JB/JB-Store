"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { Component, useCallback, useEffect, useState, type ReactNode } from "react";
import styles from "./LogoStudio.module.css";

const PlushTile = dynamic(() => import("@/components/originkit/ui/plush-tile"), { ssr: false });
const LOGO = "/brand/jb-store-logo-512.png";
const SCENES = [
  { name: "آلویی", background: "#160d26", fur: "#e9def5", dot: "#9f78d4" },
  { name: "نیمه‌شب", background: "#090b12", fur: "#e6e5ee", dot: "#4d5573" },
  { name: "بنفش", background: "#24133e", fur: "#e8d9ff", dot: "#8f50e9" },
] as const;

class CanvasBoundary extends Component<{ children: ReactNode; onFailure: () => void }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch() { this.props.onFailure(); }
  render() { return this.state.failed ? null : this.props.children; }
}

function Arrow({ back = false }: { back?: boolean }) {
  return <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d={back ? "M5 12h14m-6-6 6 6-6 6" : "M19 12H5m6-6-6 6 6 6"} stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>;
}

export function LogoStudio() {
  const [scene, setScene] = useState(0);
  const [live, setLive] = useState(true);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const [compact, setCompact] = useState(false);
  const [reduced, setReduced] = useState(false);
  const palette = SCENES[scene];
  const renderState = useCallback((value: boolean) => { setReady(value); if (!value) setFailed(true); }, []);
  const onFailure = useCallback(() => { setFailed(true); setReady(false); }, []);

  useEffect(() => {
    const small = window.matchMedia("(max-width: 700px)");
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const sync = () => { setCompact(small.matches); setReduced(motion.matches); };
    sync();
    small.addEventListener("change", sync);
    motion.addEventListener("change", sync);
    return () => { small.removeEventListener("change", sync); motion.removeEventListener("change", sync); };
  }, []);

  const interactive = live && !failed;
  const toggleLive = (value: boolean) => { setReady(false); setLive(value); };

  return (
    <div className={styles.studio} style={{ background: palette.background }}>
      <header className={styles.header}>
        <Link href="/" className={styles.wordmark} aria-label="جی‌بی استور؛ صفحهٔ اصلی">
          <img src="/brand/jb-store-logo-96.webp" width="42" height="42" alt="" />
          <span dir="ltr">JB<span className={styles.wordmarkDash}>—</span>STORE<span className={styles.wordmarkDot}>®</span></span>
        </Link>
        <span className={styles.headerLabel}>استودیوی هویت بصری</span>
        <Link href="/" className={styles.back}>بازگشت به فروشگاه <Arrow back /></Link>
      </header>

      <main id="main" tabIndex={-1} className={styles.main}>
        <section className={styles.copy} aria-labelledby="logo-title">
          <div className={styles.eyebrow}><span /> نشان ما، در بُعدی تازه <span className={styles.edition} dir="ltr">VOL. 01</span></div>
          <h1 id="logo-title">همان نشان.<br /><span>حسی تازه.</span></h1>
          <p className={styles.description}>لوگوی جی‌بی استور، این بار با بافتی نرم و زنده.<br className={styles.desktopBreak} /> نشانگر را روی لوگو حرکت بدهید و جزئیاتش را لمس کنید.</p>
          <div className={styles.controls}>
            <div className={styles.mode} role="group" aria-label="نوع نمایش لوگو">
              <button type="button" aria-pressed={live} onClick={() => toggleLive(true)} className={live ? styles.selected : ""}><span className={styles.liveDot} />نمای تعاملی</button>
              <button type="button" aria-pressed={!live} onClick={() => toggleLive(false)} className={!live ? styles.selected : ""}>لوگوی اصلی</button>
            </div>
            <div className={styles.scenes} role="group" aria-label="رنگ فضای نمایش">
              {SCENES.map((item, i) => <button type="button" key={item.name} title={item.name} aria-label={`فضای ${item.name}`} aria-pressed={scene === i} onClick={() => setScene(i)} className={scene === i ? styles.activeSwatch : ""} style={{ background: item.dot }} />)}
            </div>
          </div>
          <a className={styles.download} href={LOGO} download="JB-Store-logo.png">دریافت لوگوی اصلی <Arrow /></a>
          <div className={styles.signature}><span className={styles.signatureLine} /><span dir="ltr">FAST. SECURE. RELIABLE.</span></div>
        </section>

        <section className={styles.artSection} aria-label="نمایش لوگوی جی‌بی استور با بافت مخملی">
          <div className={styles.artMeta}><span dir="ltr">JB / PLUSH EDITION</span><span className={styles.metaDot} /> نشانِ جی‌بی استور</div>
          <div className={styles.art} role="img" aria-label={live && ready ? "لوگوی سه‌بعدی جی‌بی استور با بافت پرزدار و واکنش به نشانگر" : "لوگوی اصلی جی‌بی استور"}>
            {interactive && <div className={styles.canvas} style={{ opacity: ready ? 1 : 0 }} aria-hidden="true">
              <CanvasBoundary onFailure={onFailure}>
                <PlushTile image={LOGO} background={palette.background} furColor={palette.fur}
                  artwork={{ fit: "contain", size: 85, offsetY: 0 }}
                  scale={94} radius={48} puff={5.5}
                  fur={{ density: compact ? 2 : 3.5, length: 2.6, lift: 5, frizz: 3.5, flow: "art" }}
                  placement={{ x: 0, y: 1, angle: -7, tilt: 4 }}
                  response={{ reach: 5, strength: reduced ? 0 : 6, parallax: reduced ? 0 : 3 }}
                  entrance={{ animate: !reduced, delay: 0, duration: 1.1 }}
                  breeze={0}
                  advanced={{ lightColor: "#fff8ff", lightAngle: 110, lightHeight: 65, keyFalloff: 20, rootShade: 25, depthShade: 20, rimLight: 80, emboss: 38, colorJitter: 10, glow: 35, sheen: 48 }}
                  onRenderStateChange={renderState} />
              </CanvasBoundary>
            </div>}
            {(!interactive || !ready) && <div className={styles.fallback}><img src={LOGO} width="512" height="512" alt="" fetchPriority="high" draggable={false} /></div>}
          </div>
          <p className={styles.artHint} role="status"><span aria-hidden="true">✧</span> {failed ? "مرورگر شما نمای سه‌بعدی را پشتیبانی نمی‌کند؛ لوگوی اصلی نمایش داده می‌شود." : live ? "برای لمس بافت، نشانگر را روی لوگو حرکت دهید" : "نسخهٔ اصلی؛ با تمام جزئیات"}</p>
        </section>
      </main>

      <footer className={styles.footer}>
        <div><span className={styles.footerDot} /> سریع. امن. مطمئن.</div>
        <span className={styles.footerMiddle}>هویت آشنا، تجربه‌ای متفاوت</span>
        <span dir="ltr">JB—STORE <span className={styles.muted}>/ BRAND STUDIO</span></span>
      </footer>
    </div>
  );
}
