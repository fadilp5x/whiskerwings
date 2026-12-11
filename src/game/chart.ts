import {
  RUNWAY,
  PASTURE,
  LAKE,
  WINDMILL,
  LUCKY_CAT,
  LIGHTHOUSE_ISLE,
  PALM_ISLE,
} from "./terrain";
export const LANDMARKS = [
  { name: "Runway", x: RUNWAY.x1 - 30, z: RUNWAY.z },
  { name: "Village Plaza", x: 0, z: 0 },
  { name: "Lake", ...LAKE },
  { name: "Pasture", ...PASTURE },
  { name: "Windmill Farm", ...WINDMILL },
  { name: "Lucky Cat", ...LUCKY_CAT },
  { name: "Lighthouse Isle", ...LIGHTHOUSE_ISLE },
  { name: "Palm Isle", ...PALM_ISLE },
];
export type Destination = { name: string; x: number; z: number };
