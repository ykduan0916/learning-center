// Force-layout contract used by the knowledge graph; runtime is locked to 3.0.6.
declare module "d3-force-3d" {
  export interface N {
    id: string;
    x: number;
    y: number;
    z: number;
    domain: string;
    tier?: number;
    vx?: number;
    vy?: number;
    vz?: number;
  }
  export interface L {
    kind?: string;
    source: string | N;
    target: string | N;
  }
  interface F {
    strength(value: number | ((n: N) => number)): F;
  }
  interface LF {
    id(fn: (n: N) => string): LF;
    distance(fn: number | ((l: L) => number)): LF;
    strength(fn: number | ((l: L) => number)): LF;
  }
  interface Simulation {
    force(name: string, f: unknown): Simulation;
    alphaDecay(decay: number): Simulation;
    stop(): Simulation;
    tick(n: number): Simulation;
  }
  export function forceSimulation(nodes: N[], dimensions: number): Simulation;
  export function forceLink(links: L[]): LF;
  export function forceManyBody(): F;
  export function forceCollide(radius: number | ((n: N) => number)): F;
  export function forceCenter(x: number, y: number, z: number): F;
  export function forceX(fn: (n: N) => number): F;
  export function forceY(fn: (n: N) => number): F;
  export function forceZ(fn: (n: N) => number): F;
}
