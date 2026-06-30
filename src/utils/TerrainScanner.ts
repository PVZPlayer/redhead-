/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export interface ScannerConfig {
  resolution: number;
  seaLevel: number;
  maxTargetHeight: number;
  basinDepth: number;
  waterThresholdRaw: number;
}

export interface ScannerResult {
  heightData: Float32Array;
}

export function runTerrainCalibration(
  imgData: Uint8ClampedArray, 
  config: ScannerConfig
): ScannerResult {
  const { resolution, seaLevel, maxTargetHeight, basinDepth, waterThresholdRaw } = config;
  
  const count = imgData.length / 4;
  const heightData = new Float32Array(count);
  
  // 1. Automated Elevation Boundary Scanner
  let minRaw = 255;
  let maxRaw = 0;
  let sumRaw = 0;
  
  for (let i = 0; i < imgData.length; i += 4) {
    const r = imgData[i];
    if (r < minRaw) minRaw = r;
    if (r > maxRaw) maxRaw = r;
    sumRaw += r;
  }
  
  const avgRaw = sumRaw / count;
  
  // 2. Iterative Correction Loop (The "Fix-It" Scanner)
  let amplitudeMultiplier = 1.0;
  let iterations = 0;
  const errorTolerance = 0.001; // 0.1% tolerance
  let isCalibrated = false;
  
  while (!isCalibrated && iterations < 100) {
    let currentMaxY = -Infinity;
    
    // Apply data mapping
    for (let i = 0; i < imgData.length; i += 4) {
      const raw = imgData[i];
      let y = 0;
      
      // 3. Water Baseline & Basin Carving Logic
      if (raw <= waterThresholdRaw) {
        // Clamp underwater vertices to a precise basin depth
        const depthRatio = (waterThresholdRaw - raw) / (waterThresholdRaw - minRaw || 1);
        y = seaLevel - (basinDepth * depthRatio);
        // Strict boundary to prevent dropping below the designed basin floor
        if (y < seaLevel - basinDepth) y = seaLevel - basinDepth;
      } else {
        // Landmass normalization (prevent dropping below designated water plane)
        const landRatio = (raw - waterThresholdRaw) / (maxRaw - waterThresholdRaw || 1);
        y = seaLevel + (landRatio * maxTargetHeight * amplitudeMultiplier);
      }
      
      heightData[i / 4] = y;
      if (y > currentMaxY) currentMaxY = y;
    }
    
    const targetHighPoint = seaLevel + maxTargetHeight;
    const deviation = Math.abs(currentMaxY - targetHighPoint) / targetHighPoint;
    
    if (deviation > errorTolerance) {
      // Recalculate amplitude to fix height scaling dynamically
      amplitudeMultiplier *= (targetHighPoint - seaLevel) / ((currentMaxY - seaLevel) || 1);
      iterations++;
    } else {
      isCalibrated = true;
    }
  }
  
  console.log(`[Terrain Scanner] Calibration completed in ${iterations} iterations.`);
  console.log(`[Terrain Scanner] Raw Stats: Min=${minRaw}, Max=${maxRaw}, Avg=${(avgRaw).toFixed(2)}`);
  console.log(`[Terrain Scanner] Output: Final Peak Y=${(seaLevel + maxTargetHeight * amplitudeMultiplier).toFixed(2)}, Sea Level=${seaLevel}`);

  return { heightData };
}
