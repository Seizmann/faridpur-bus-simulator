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
  nextStopName: "ভাঙ্গা রাস্তার মোড়",
  nextStopIndex: 2,
  quality: "high",
  nextStopDistanceM: 0,
  progress01: 0,
  clockLabel: "",
  daypart: "",
  isNight: false,
  muted: false,
  autodrive: false,
  offroad: false,
};

function formatDistance(m: number): string {
  if (m >= 1000) return `${toBnDigits((m / 1000).toFixed(1))} km`;
  return `${toBnDigits(Math.round(m))} m`;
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

  return (
    <div className="game">
      <div className="canvas" ref={mountRef} />

      <header className="hud hud-top">
        <div className="title">
          <img src="/app-icon-192.png" alt="" width={44} height={44} />
          <div>
            <h1>{brand.nameBn}</h1>
            <p>
              {brand.nameEn} · বাস চালাও
            </p>
          </div>
        </div>

        <div className="route-box">
          <div className="next-stop">
            <span>পরের স্টপ</span>
            <strong>{hud.nextStopName}</strong>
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
          </div>
        </div>

        <div className="view-box">
          <span className="clock">
            {hud.isNight ? "🌙" : "☀️"} বাংলাদেশ {hud.clockLabel} · {hud.daypart}
          </span>
          <strong>{cameraLabel}</strong>
          <span className="fps">
            {fps} FPS · {hud.quality}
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
        <button className="overview" onClick={() => sceneRef.current?.toggleMute()}>
          {hud.muted ? "শব্দ চালু (N)" : "শব্দ বন্ধ (N)"}
        </button>
      </nav>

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

      <footer className="hud hud-bottom">
        <span>
          <kbd>W</kbd>/<kbd>S</kbd> চালাও/ব্রেক · <kbd>A</kbd>/<kbd>D</kbd> স্টিয়ারিং ·{" "}
          <kbd>Space</kbd> হ্যান্ডব্রেক · <kbd>E</kbd> দরজা · <kbd>H</kbd> হর্ন · <kbd>C</kbd>{" "}
          ক্যামেরা · <kbd>M</kbd> পুরো রুট · <kbd>R</kbd> কাছের স্টপে ফেরো · মোট রুট{" "}
          {totalDistanceKm.toFixed(2)} km
        </span>
        <span className="attribution">{osmAttribution}</span>
      </footer>
    </div>
  );
}
