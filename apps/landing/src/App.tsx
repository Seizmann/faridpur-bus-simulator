import { useEffect, useState } from "react";
import { brand, routeStops } from "@fbs/brand";

const bnDigits = (s: string) =>
  s.replace(/\d/g, (d) => "০১২৩৪৫৬৭৮৯"[Number(d)]);

function daypart(hour: number): { label: string; icon: string; line: string } {
  if (hour >= 5 && hour < 12)
    return { label: "সকাল", icon: "☀", line: "এখন ফরিদপুরে সকাল — game-এও সকালের আলো।" };
  if (hour >= 12 && hour < 16)
    return { label: "দুপুর", icon: "☀", line: "এখন ফরিদপুরে দুপুর — game-এও দুপুরের রোদ।" };
  if (hour >= 16 && hour < 19)
    return { label: "বিকেল", icon: "◐", line: "এখন ফরিদপুরে বিকেল — game-এও সূর্য ডোবার আলো।" };
  return { label: "রাত", icon: "☾", line: "এখন ফরিদপুরে রাত — game-এও streetlight আর headlight।" };
}

function useDhakaClock() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(id);
  }, []);
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Dhaka",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).formatToParts(now);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "00";
  const hour = Number(get("hour")) % 24;
  const time = bnDigits(`${get("hour")}:${get("minute")}:${get("second")}`);
  return { time, ...daypart(hour) };
}

const features = [
  {
    title: "আসল map, আসল দূরত্ব",
    body: "ফরিদপুরের আসল রাস্তা হুবহু — ছোট করে আনা দূরত্ব না, সাজানো রুটও না। চেনা মোড়, চেনা landmark।",
  },
  {
    title: "যাত্রী, সময় আর রেস",
    body: "প্রতিটা stop-এ যাত্রী তোলো, ভাড়া কামাও, সময় রাখো। প্রতিদ্বন্দ্বী বাস আগে পৌঁছালে stop ফাঁকা।",
  },
  {
    title: "দুই camera, দুই control",
    body: "C চাপলেই cockpit আর বাইরের view। সহজ mode সবার জন্য, সিমুলেটর mode-এ gear, indicator, mirror।",
  },
  {
    title: "জীবন্ত রাস্তা",
    body: "রিকশা, ব্যাটারি অটো, বাইক, মানুষের ভিড় — আর হেলপারের ডাক: “আলিপুর! আলিপুর! রাজেন্দ্র কলেজ!”",
  },
  {
    title: "বাংলাদেশের আসল সময়",
    body: "সকালে সকাল, বিকেলে বিকেল, রাতে রাত। প্রবাস থেকে খেললেও দেখবে ফরিদপুরে এখন কখন।",
  },
  {
    title: "Trip report card",
    body: "Trip শেষে সময়, কামাই, যাত্রী আর রেসের ফল — ছবি share করে বন্ধুকে challenge: “আমাকে হারাতে পারবে?”",
  },
];

const phases = [
  { name: "Branding", state: "হয়ে গেছে", done: true },
  { name: "Phase 1 — Map আর বাস চালানো", state: "এরপর", done: false },
  { name: "Phase 2 — যাত্রী আর রেস", state: "পরিকল্পনায়", done: false },
  { name: "Phase 3 — জীবন্ত রাস্তা", state: "পরিকল্পনায়", done: false },
  { name: "Phase 4 — Polish আর launch", state: "পরিকল্পনায়", done: false },
];

export default function App() {
  const clock = useDhakaClock();
  const [shared, setShared] = useState(false);

  async function share() {
    const data = {
      title: "ফরিদপুর বাস সিমুলেটর — শীঘ্রই আসছে",
      text: "নিজের জেলার রাস্তায়, আসল রুটে বাস চালাও। ফরিদপুর বাস সিমুলেটর শীঘ্রই আসছে!",
      url: brand.url,
    };
    try {
      if (navigator.share) {
        await navigator.share(data);
      } else {
        await navigator.clipboard.writeText(`${data.text} ${data.url}`);
        setShared(true);
        setTimeout(() => setShared(false), 2500);
      }
    } catch {
      /* user dismissed the share sheet */
    }
  }

  return (
    <div className="page">
      <header className="topbar">
        <a className="brandline" href="/">
          <img src="/app-icon-192.png" alt="" width="40" height="40" />
          <span>{brand.nameBn}</span>
        </a>
        <span className="domain">{brand.domain}</span>
      </header>

      <main>
        <section className="hero">
          <div className="hero-copy">
            <p className="badge">
              <span className="badge-dot" aria-hidden="true" />
              শীঘ্রই আসছে · Coming Soon
            </p>
            <h1>{brand.nameBn}</h1>
            <p className="hero-en">{brand.nameEn}</p>
            <p className="tagline">{brand.tagline}</p>
            <p className="hero-sub">
              নতুন বাস স্ট্যান্ড থেকে আলিপুর — যাত্রী তোলো, সময় রাখো, আর
              প্রতিদ্বন্দ্বী বাসকে প্রতিটা stop-এ হারাও।
            </p>
            <div className="cta-row">
              <a className="cta" href={brand.github} target="_blank" rel="noreferrer">
                GitHub-এ follow করো
              </a>
              <button className="cta ghost" type="button" onClick={share}>
                {shared ? "Link copy হয়েছে ✓" : "বন্ধুকে জানাও"}
              </button>
            </div>
            <div className="clock" role="timer" aria-label="বাংলাদেশের বর্তমান সময়">
              <span className="clock-icon" aria-hidden="true">{clock.icon}</span>
              <div>
                <p className="clock-time">
                  ফরিদপুরে এখন {clock.label} · {clock.time}
                </p>
                <p className="clock-line">{clock.line}</p>
              </div>
            </div>
          </div>

          <div className="hero-art" aria-hidden="true">
            <div className="sun" />
            <div className="skyline" />
            <img className="hero-bus" src="/app-icon-512.png" alt="" width="512" height="512" />
            <div className="road">
              <div className="dashes" />
            </div>
          </div>
        </section>

        <section className="route" aria-labelledby="route-title">
          <h2 id="route-title">রুট</h2>
          <p className="section-sub">
            আটটা চেনা জায়গা, আসল ক্রমে, আসল দূরত্বে।
          </p>
          <ol className="route-line">
            {routeStops.map((stop, i) => (
              <li key={stop.name} style={{ animationDelay: `${i * 0.35}s` }}>
                <span className="stop-dot" aria-hidden="true" />
                <span className="stop-name">{stop.name}</span>
                {stop.note && <span className="stop-note">{stop.note}</span>}
              </li>
            ))}
          </ol>
        </section>

        <section className="features" aria-labelledby="features-title">
          <h2 id="features-title">কী থাকছে</h2>
          <div className="feature-grid">
            {features.map((f) => (
              <article className="feature" key={f.title}>
                <h3>{f.title}</h3>
                <p>{f.body}</p>
              </article>
            ))}
          </div>
        </section>

        <section className="status" aria-labelledby="status-title">
          <h2 id="status-title">কাজ কতদূর</h2>
          <ol className="phase-list">
            {phases.map((p) => (
              <li key={p.name} className={p.done ? "done" : ""}>
                <span className="phase-mark" aria-hidden="true">{p.done ? "✓" : "○"}</span>
                <span className="phase-name">{p.name}</span>
                <span className="phase-state">{p.state}</span>
              </li>
            ))}
          </ol>
          <p className="status-note">
            প্রতিটা phase খেলে দেখে approve করার পর পরেরটা শুরু হয় — তাড়াহুড়ো
            না, ঠিকঠাক বানানোই লক্ষ্য।
          </p>
        </section>
      </main>

      <footer>
        <img src="/app-icon-192.png" alt="" width="44" height="44" />
        <p className="footer-name">{brand.nameBn}</p>
        <p>{brand.domain}</p>
        <p className="footer-pride">ফরিদপুর, বাংলাদেশ — নিজের জেলার জন্য বানানো।</p>
      </footer>
    </div>
  );
}
