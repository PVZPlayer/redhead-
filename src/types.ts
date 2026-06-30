/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export interface TerrainData {
  heightmapUrl: string | null;
  textureUrl: string | null;
  maskUrl: string | null;
  scale: number;
  heightScale: number;
}

export interface MovementState {
  forward: boolean;
  backward: boolean;
  left: boolean;
  right: boolean;
  up: boolean;
  down: boolean;
  sprint: boolean;
}
