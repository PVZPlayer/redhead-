/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export interface ImporterConfig {
  worldWidth: number;
  worldLength: number;
  maxHeight: number;
  waterTableY: number;
  basinDepth: number;
}

export interface ImportResult {
  heightData: Float32Array;
  uncarvedData: Float32Array;
  isWaterMask: Uint8Array;
}

/**
 * Terrain Importer Utility
 * Maps grayscale heightmaps and shoreline masks to strict real-world dimensions.
 */
export function importTerrainData(
  heightPixels: Uint8ClampedArray,
  maskPixels: Uint8ClampedArray | null,
  config: ImporterConfig
): ImportResult {
  const { maxHeight, waterTableY, basinDepth } = config;
  const count = heightPixels.length / 4;
  const heightData = new Float32Array(count);
  const uncarvedData = new Float32Array(count);
  const isWaterMask = new Uint8Array(count);

  for (let i = 0; i < count; i++) {
    const pixelIndex = i * 4;
    
    // 2. Floating-Point Height Remapping
    const pixelValue = heightPixels[pixelIndex] / 255.0;
    const originalY = pixelValue * maxHeight;
    let finalY = originalY;

    // 3. Shoreline Flattening & Basin Carving
    let isWater = false;
    if (maskPixels) {
      const maskValue = maskPixels[pixelIndex] / 255.0;
      if (maskValue > 0.1) {
        isWater = true;
        // Carve river/lake basin strictly into the terrain.
        // We push the bed down by basinDepth to make room for the water shader.
        finalY = Math.max(0, finalY - basinDepth);
      }
    } else {
      // Fallback to height-based water detection if no mask
      if (finalY <= waterTableY && waterTableY > 0) {
        isWater = true;
        // Also carve the bed down for height-based water
        finalY = Math.max(0, finalY - basinDepth * 0.5);
      }
    }

    heightData[i] = finalY;
    uncarvedData[i] = originalY;
    isWaterMask[i] = isWater ? 1 : 0;
  }

  return { heightData, uncarvedData, isWaterMask };
}
