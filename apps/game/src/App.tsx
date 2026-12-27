import { useEffect, useRef, useState } from "react";
import { brand } from "@fbs/brand";
import { stops, totalDistanceKm, osmAttribution } from "@fbs/game-data";
import { createScene, type GameScene, type HudState } from "./scene";
import { toBnDigits } from "./daylight";

const initialHud: HudState = {
  speedKmh: 0,
  gear: "N",
  doorOpen: false,
  cameraMode: "chase",
  nextStopName: "নতুন বাস স্ট্যান্ড",
  nextStopIndex: 1,
  quality: "high",
  nextStopDistanceM: 0,
  progress01: 0,
  clockLabel: "",
  daypart: "",
  isNight: false,
  muted: false,
  autodrive: false,
  offroad: false,
  phase: "ready",
  earnings: 0,
  onboard: 0,
  capacity: 45,
  waitingAtNext: 0,
  tripTimeSec: 0,
  scheduleDeltaSec: 0,
  scheduleLabel: "",
  stopsWon: 0,
  stopsLost: 0,
  rivalGapM: 0,
  rivalProgress01: 0,
  helperText: "",
  promptText: "",
  toasts: [],
  result: null,
};

function formatDistance(m: number): string {
  if (m >= 1000) return `${toBnDigits((m / 1000).toFixed(1))} km`;
  return `${toBnDigits(Math.round(m))} m`;
}

function formatTime(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${toBnDigits(m)}:${toBnDigits(String(s).padStart(2, "0"))}`;
}

export default function App() {
  const mountRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<GameScene | null>(null);
  const [hud, setHud] = useState<HudState>(initialHud);
  const [fps, setFps] = useState(0);

  useEffect(() => {
    let cancelled = false;
    const mount = mountRef.current;
    if (!mount) return;
    createScene(mount, {
      onHud: setHud,
      onFps: setFps,
    }).then((scene) => {
      if (cancelled) scene.dispose();
      else sceneRef.current = scene;
    });
    return () => {
      cancelled = true;
      sceneRef.current?.dispose();
      sceneRef.current = null;
    };
  }, []);

  const cameraLabel =
    hud.cameraMode === "cockpit"
      ? "ড্রাইভারের সিট"
      : hud.cameraMode === "overview"
        ? "পুরো রুট"
        : hud.cameraMode === "front"
          ? "সামনে থেকে"
          : "বাসের পেছনে";

  const rivalGapLabel =
    Math.abs(hud.rivalGapM) < 25
      ? "Rival বাস পাশাপাশি!"
      : hud.rivalGapM > 0
        ? `Rival ${formatDistance(hud.rivalGapM)} এগিয়ে`
        : `Rival ${formatDistance(-hud.rivalGapM)} পেছনে`;

  return (
    <div className="game">
      <div className="canvas" ref={mountRef} />

      <header className="hud hud-top">
        <div className="title">
          <img src="/app-icon-192.png" alt="" width={44} height={44} />
          <div>
            <h1>{brand.nameBn}</h1>
            <p>
              {brand.nameEn} · যাত্রী তোলো, rival-কে হারাও
            </p>
          </div>
        </div>

        <div className="route-box">
          <div className="next-stop">
            <span>পরের স্টপ</span>
            <strong>{hud.nextStopName}</strong>
            <span className="waiting">
              {hud.waitingAtNext > 0
                ? `${toBnDigits(hud.waitingAtNext)} জন অপেক্ষায়`
                : ""}
            </span>
            <span className="next-dist">{formatDistance(hud.nextStopDistanceM)}</span>
          </div>
          <div className="progress" aria-hidden>
            <div className="progress-fill" style={{ width: `${hud.progress01 * 100}%` }} />
            {stops.map((stop, i) => (
              <span
                key={stop.order}
                className="progress-dot"
                style={{ left: `${(i / (stops.length - 1)) * 100}%` }}
                title={stop.nameBn}
              />
            ))}
            <span
              className="progress-bus you"
              style={{ left: `${hud.progress01 * 100}%` }}
              title="তুমি"
            />
            <span
              className="progress-bus rival"
              style={{ left: `${hud.rivalProgress01 * 100}%` }}
              title="Rival বাস"
            />
          </div>
          <div className="race-line">
            <span className="race-score">
              স্টপ {toBnDigits(hud.stopsWon)}–{toBnDigits(hud.stopsLost)}
            </span>
            <span>{rivalGapLabel}</span>
            <span className="schedule">{hud.scheduleLabel}</span>
          </div>
        </div>

        <div className="view-box">
          <span className="clock">
            {hud.isNight ? "🌙" : "☀️"} বাংলাদেশ {hud.clockLabel} · {hud.daypart}
          </span>
          <strong>৳{toBnDigits(hud.earnings)}</strong>
          <span className="fps">
            যাত্রী {toBnDigits(hud.onboard)}/{toBnDigits(hud.capacity)} · সময়{" "}
            {formatTime(hud.tripTimeSec)}
          </span>
          <span className="fps">
            {cameraLabel} · {fps} FPS · {hud.quality}
            {hud.autodrive ? " · অটোড্রাইভ" : ""}
            {hud.offroad ? " · রাস্তার বাইরে!" : ""}
          </span>
        </div>
      </header>

      <nav className="hud hud-stops" aria-label="রুটের স্টপ">
        <ol className="stop-list">
          {stops.map((stop, i) => (
            <li
              key={stop.order}
              className={
                i < hud.nextStopIndex ? "passed" : i === hud.nextStopIndex ? "next" : ""
              }
            >
              <span className="num">{stop.order}</span>
              {stop.nameBn}
            </li>
          ))}
        </ol>
        <button className="overview" onClick={() => sceneRef.current?.goOverview()}>
          পুরো রুট (M)
        </button>
        <button className="overview" onClick={() => sceneRef.current?.toggleCamera()}>
          ক্যামেরা (C)
        </button>
        <button className="overview" onClick={() => sceneRef.current?.togglePause()}>
          {hud.phase === "paused" ? "আবার চালাও (P)" : "বিরতি (P)"}
        </button>
        <button className="overview" onClick={() => sceneRef.current?.toggleMute()}>
          {hud.muted ? "শব্দ চালু (N)" : "শব্দ বন্ধ (N)"}
        </button>
      </nav>

      {hud.helperText && <div className="hud helper-call">{hud.helperText}</div>}

      <div className="hud toasts" aria-live="polite">
        {hud.toasts.map((t) => (
          <div key={t.id} className={`toast toast-${t.kind}`}>
            {t.text}
          </div>
        ))}
      </div>

      {hud.promptText && hud.phase === "running" && (
        <div className="hud prompt">{hud.promptText}</div>
      )}

      <div className="hud hud-dash" aria-live="off">
        <div className={`door-state ${hud.doorOpen ? "open" : ""}`}>
          {hud.doorOpen ? "দরজা খোলা" : "দরজা বন্ধ"}
        </div>
        <div className="speedo">
          <span className="speed">{toBnDigits(Math.round(hud.speedKmh))}</span>
          <span className="speed-unit">km/h</span>
          <span className={`gear gear-${hud.gear}`}>{hud.gear}</span>
        </div>
      </div>

      {hud.phase === "ready" && (
        <div className="overlay">
          <div className="panel">
            <img src="/app-icon-192.png" alt="" width={84} height={84} />
            <h2>নতুন বাস স্ট্যান্ড থেকে আলিপুর</h2>
            <p>
              যাত্রী তোলো, ভাড়া কামাও, সময়মতো পৌঁছাও — আর লাল rival বাসটার
              আগে প্রতিটা স্টপে পৌঁছাও, নাহলে যাত্রী ওর!
            </p>
            <ul className="rules">
              <li>ভাড়া ৳১০–৳৩০, পুরো রুট ৳৪০</li>
              <li>সময়মতো স্টপে পৌঁছালে বোনাস ৳২০</li>
              <li>স্টপে থেমে <kbd>E</kbd> চেপে দরজা খোলো</li>
            </ul>
            <button className="big-btn" onClick={() => sceneRef.current?.startTrip()}>
              যাত্রা শুরু (Enter)
            </button>
          </div>
        </div>
      )}

      {hud.phase === "paused" && (
        <div className="overlay dim">
          <div className="panel small">
            <h2>বিরতি</h2>
            <button className="big-btn" onClick={() => sceneRef.current?.togglePause()}>
              আবার চালাও (P)
            </button>
            <button className="ghost-btn" onClick={() => sceneRef.current?.restartTrip()}>
              নতুন করে শুরু
            </button>
          </div>
        </div>
      )}

      {hud.phase === "finished" && hud.result && (
        <div className="overlay">
          <div className="panel result">
            <h2>আলিপুর পৌঁছে গেছো! 🎉</h2>
            <div className="result-grid">
              <div>
                <span>কামাই</span>
                <strong>৳{toBnDigits(hud.result.earnings)}</strong>
              </div>
              <div>
                <span>সময়</span>
                <strong>{formatTime(hud.result.timeSec)}</strong>
              </div>
              <div>
                <span>যাত্রী</span>
                <strong>{toBnDigits(hud.result.passengersCarried)} জন</strong>
              </div>
              <div>
                <span>স্টপ জয়–হার</span>
                <strong>
                  {toBnDigits(hud.result.stopsWon)}–{toBnDigits(hud.result.stopsLost)}
                </strong>
              </div>
              <div>
                <span>সময়মতো স্টপ</span>
                <strong>{toBnDigits(hud.result.onTimeStops)}টি</strong>
              </div>
              <div>
                <span>ধাক্কা</span>
                <strong>{toBnDigits(hud.result.collisions)} বার</strong>
              </div>
            </div>
            <p className="verdict">
              {hud.result.stopsWon > hud.result.stopsLost
                ? "Rival-কে হারিয়েছো! আমাকে হারাতে পারবে?"
                : hud.result.stopsWon === hud.result.stopsLost
                  ? "ড্র! পরের বার rival-কে ছাড়িয়ে যাও।"
                  : "Rival এগিয়ে গেল — আবার চেষ্টা করো!"}
            </p>
            <button className="big-btn" onClick={() => sceneRef.current?.restartTrip()}>
              আবার খেলো (Enter)
            </button>
          </div>
        </div>
      )}

      <footer className="hud hud-bottom">
        <span>
          <kbd>W</kbd>/<kbd>S</kbd> চালাও/ব্রেক · <kbd>A</kbd>/<kbd>D</kbd> স্টিয়ারিং ·{" "}
          <kbd>Space</kbd> হ্যান্ডব্রেক · <kbd>E</kbd> দরজা · <kbd>H</kbd> হর্ন · <kbd>C</kbd>{" "}
          ক্যামেরা · <kbd>P</kbd> বিরতি · <kbd>R</kbd> স্টপে ফেরো · মোট রুট{" "}
          {totalDistanceKm.toFixed(2)} km
        </span>
        <span className="attribution">{osmAttribution}</span>
      </footer>
    </div>
  );
}
