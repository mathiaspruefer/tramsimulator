import { describe, expect, it } from 'vitest';
import { RoadTrafficSimulation } from './roadTrafficSimulation';

describe('RoadTrafficSimulation (Ambient Instanced Traffic)', () => {
  it('spawns cars along loaded tile roads, steps smoothly, and cleans up when tiles unload', () => {
    const sim = new RoadTrafficSimulation(10);
    sim.addTileRoads('0_0', [
      { id: 'r1', tileKey: '0_0', points: [0, 0, 0, 120], lengthMeters: 120, speedMps: 10 },
      { id: 'r2', tileKey: '0_0', points: [20, 0, 140, 0], lengthMeters: 120, speedMps: 8 },
    ]);

    expect(sim.cars).toHaveLength(10);
    const firstCar = sim.cars[0]!;
    const beforeX = firstCar.x;
    const beforeZ = firstCar.z;

    sim.step(1.0);
    expect(Math.hypot(firstCar.x - beforeX, firstCar.z - beforeZ)).toBeGreaterThan(2);

    // Unloading tile cleans up its cars cleanly
    sim.removeTileRoads('0_0');
    expect(sim.cars).toHaveLength(0);
  });
});
