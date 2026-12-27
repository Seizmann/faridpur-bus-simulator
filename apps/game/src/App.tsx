import { useEffect, useRef, useState } from "react";
import { brand } from "@fbs/brand";
import { stops, totalDistanceKm, osmAttribution } from "@fbs/game-data";
import { createScene, type GameScene } from "./scene";

export default function App() {
  const mountRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<GameScene | null>(null);
  const [view, setView] = useState("নতুন বাস স্ট্যান্ড");
  const [fps, setFps] = useState(0);

  useEffect(() => {
    let cancelled = false;
    const mount = mountRef.current;
    if (!mount) return;
    createScene(mount, {
      onViewChange: setView,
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

  return (
    <div className="game">
      <div className="canvas" ref={mountRef} />

      <header className="hud hud-top">
        <div className="title">
          <img src="/app-icon-192.png" alt="" width={44} height={44} />
          <div>
            <h1>{brand.nameBn}</h1>
            <p>
              {brand.nameEn} · Phase 1b — আসল রুট 3D-তে
            </p>
          </div>
        </div>
        <div className="view-box">
          <span className="view-label">এখন দেখছো</span>
          <strong>{view}</strong>
          <span className="fps">{fps} FPS</span>
        </div>
      </header>

      <nav className="hud hud-stops" aria-label="স্টপ">
        {stops.map((stop, i) => (
          <button key={stop.order} onClick={() => sceneRef.current?.goToStop(i)}>
            <span className="num">{stop.order}</span>
            {stop.nameBn}
          </button>
        ))}
        <button className="overview" onClick={() => sceneRef.current?.goOverview()}>
          পুরো রুট
        </button>
      </nav>

      <footer className="hud hud-bottom">
        <span>
          মোট রুট {totalDistanceKm.toFixed(2)} km · mouse টেনে ঘোরাও, scroll-এ zoom ·{" "}
          <kbd>1</kbd>–<kbd>8</kbd> স্টপ, <kbd>M</kbd> পুরো রুট
        </span>
        <span className="attribution">{osmAttribution}</span>
      </footer>
    </div>
  );
}
