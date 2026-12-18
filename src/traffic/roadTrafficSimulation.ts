export interface TrafficRoadPath {
  readonly id: string;
  readonly tileKey: string;
  /** Flat [x0, z0, x1, z1, ...] points in local Gera meters */
  readonly points: readonly number[];
  readonly lengthMeters: number;
  readonly speedMps: number;
}

export interface TrafficCarAgent {
  readonly id: number;
  roadId: string;
  tileKey: string;
  distanceAlongMeters: number;
  direction: 1 | -1;
  speedMps: number;
  readonly colorIndex: number;
  x: number;
  z: number;
  headingRad: number;
}

/**
 * Lightweight, deterministic ambient road vehicle simulation for loaded LOD 3 city tiles.
 * Vehicles drive cleanly along real OSM arterial/local road centerlines (right-hand lane offset)
 * and automatically recycle onto currently loaded tiles when the player pans across Gera.
 */
export class RoadTrafficSimulation {
  public readonly maxCars: number;
  public readonly cars: TrafficCarAgent[] = [];
  private readonly roadsById = new Map<string, TrafficRoadPath>();
  private readonly roadIdsByTile = new Map<string, string[]>();
  private nextCarId = 1;

  public constructor(maxCars = 48) {
    this.maxCars = maxCars;
  }

  public addTileRoads(tileKey: string, roads: readonly TrafficRoadPath[]): void {
    const ids: string[] = [];
    for (const r of roads) {
      if (r.lengthMeters < 28 || r.points.length < 4) continue;
      this.roadsById.set(r.id, r);
      ids.push(r.id);
    }
    this.roadIdsByTile.set(tileKey, ids);
    this.refillCarsIfNeeded();
  }

  public removeTileRoads(tileKey: string): void {
    const ids = this.roadIdsByTile.get(tileKey);
    if (ids) {
      for (const id of ids) {
        this.roadsById.delete(id);
      }
      this.roadIdsByTile.delete(tileKey);
    }
    // Remove cars belonging to the unloaded tile; they respawn cleanly on active tiles
    for (let i = this.cars.length - 1; i >= 0; i--) {
      if (this.cars[i]!.tileKey === tileKey) {
        this.cars.splice(i, 1);
      }
    }
    this.refillCarsIfNeeded();
  }

  public step(simDeltaSeconds: number): void {
    if (simDeltaSeconds <= 0 || this.cars.length === 0) {
      return;
    }

    for (const car of this.cars) {
      const road = this.roadsById.get(car.roadId);
      if (!road) continue;

      car.distanceAlongMeters += car.speedMps * car.direction * simDeltaSeconds;
      if (car.distanceAlongMeters >= road.lengthMeters) {
        car.distanceAlongMeters = road.lengthMeters;
        car.direction = -1;
      } else if (car.distanceAlongMeters <= 0) {
        car.distanceAlongMeters = 0;
        car.direction = 1;
      }

      this.updateCarPose(car, road);
    }
  }

  private refillCarsIfNeeded(): void {
    const availableRoads = [...this.roadsById.values()];
    if (availableRoads.length === 0) {
      return;
    }

    while (this.cars.length < this.maxCars) {
      const idx = (this.nextCarId * 7) % availableRoads.length;
      const road = availableRoads[idx]!;
      const direction: 1 | -1 = this.nextCarId % 2 === 0 ? 1 : -1;
      const fraction = ((this.nextCarId * 37) % 100) / 100;
      const car: TrafficCarAgent = {
        id: this.nextCarId,
        roadId: road.id,
        tileKey: road.tileKey,
        distanceAlongMeters: road.lengthMeters * fraction,
        direction,
        speedMps: road.speedMps * (0.85 + ((this.nextCarId * 13) % 30) / 100),
        colorIndex: this.nextCarId % 6,
        x: 0,
        z: 0,
        headingRad: 0,
      };
      this.updateCarPose(car, road);
      this.cars.push(car);
      this.nextCarId++;
    }
  }

  private updateCarPose(car: TrafficCarAgent, road: TrafficRoadPath): void {
    const pts = road.points;
    const count = pts.length / 2;
    const targetDist = Math.max(0, Math.min(road.lengthMeters, car.distanceAlongMeters));
    let traversed = 0;

    for (let i = 0; i < count - 1; i++) {
      const x0 = pts[i * 2]!;
      const z0 = pts[i * 2 + 1]!;
      const x1 = pts[(i + 1) * 2]!;
      const z1 = pts[(i + 1) * 2 + 1]!;
      const dx = x1 - x0;
      const dz = z1 - z0;
      const segLen = Math.hypot(dx, dz);
      if (segLen < 1e-4) continue;

      if (traversed + segLen >= targetDist || i === count - 2) {
        const t = Math.max(0, Math.min(1, (targetDist - traversed) / segLen));
        const heading = Math.atan2(dx * car.direction, dz * car.direction);
        // Offset 1.6 m to the right-hand German driving lane
        const rx = Math.cos(heading) * 1.6;
        const rz = -Math.sin(heading) * 1.6;
        car.x = x0 + dx * t + rx;
        car.z = z0 + dz * t + rz;
        car.headingRad = heading;
        return;
      }
      traversed += segLen;
    }
  }
}
