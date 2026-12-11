import { useMemo } from "react";
import { LANDMARKS, type Destination } from "../game/chart";
import { WORLD_HALF, ROADS } from "../game/terrain";
import { Modal } from "./Panels";
import type { Game } from "../game/Game";
const point = (x: number) => 500 + (x / WORLD_HALF) * 500;
export function FlightChart({
  game,
  onClose,
}: {
  game: Game;
  onClose: () => void;
}) {
  const bg = useMemo(() => game.chartTexture(), [game]),
    p = game.position;
  const choose = (wp: Destination) => {
    game.destination = wp;
    onClose();
  };
  return (
    <Modal title="Island flight chart" icon="⌖" onClose={onClose}>
      <svg
        className="island-chart"
        viewBox="0 0 1000 1000"
        aria-label="Island map. Choose a landmark or set a custom waypoint."
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          choose({
            name: "Map pin",
            x: ((e.clientX - r.left) / r.width - 0.5) * 2 * WORLD_HALF,
            z: ((e.clientY - r.top) / r.height - 0.5) * 2 * WORLD_HALF,
          });
        }}
      >
        <image href={bg} width="1000" height="1000" />
        {Object.entries(ROADS).map(([key, pts]) => (
          <polyline
            key={key}
            points={pts.map(([x, z]) => point(x) + "," + point(z)).join(" ")}
            fill="none"
            stroke="#e2ce9c"
            strokeWidth="3"
          />
        ))}
        {LANDMARKS.map((w) => (
          <g
            key={w.name}
            className="map-marker"
            onClick={(e) => {
              e.stopPropagation();
              choose(w);
            }}
          >
            <circle
              cx={point(w.x)}
              cy={point(w.z)}
              r="10"
              fill="#fbe4a9"
              stroke="#193c3b"
              strokeWidth="4"
            />
            <title>{w.name}</title>
          </g>
        ))}
        <circle
          cx={point(p.x)}
          cy={point(p.z)}
          r="9"
          fill="#dc5546"
          stroke="#fff8e7"
          strokeWidth="3"
        />
        {game.destination && (
          <circle
            cx={point(game.destination.x)}
            cy={point(game.destination.z)}
            r="18"
            stroke="#ffe48b"
            strokeWidth="4"
            fill="none"
          />
        )}
      </svg>
      <div className="chart-list">
        {LANDMARKS.map((w) => (
          <button key={w.name} onClick={() => choose(w)}>
            {w.name}
          </button>
        ))}
        <button
          onClick={() => {
            game.destination = null;
            onClose();
          }}
        >
          Clear course
        </button>
      </div>
    </Modal>
  );
}
