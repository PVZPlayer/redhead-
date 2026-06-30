/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Satellite Ground Texture Baker Utility
 * Analyzes grayscale heightmap values and slopes to procedurally bake 
 * a highly detailed, 3D shaded relief satellite diffuse texture.
 */
export function bakeSatelliteTexture(
  heightPixels: Uint8ClampedArray,
  width: number,
  height: number,
  waterLevel: number
): string {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  const imgData = ctx.createImageData(width, height);
  const data = imgData.data;

  // Helper to get height of pixel (x, y) cleanly with bounds clamping
  const getHeight = (x: number, y: number): number => {
    const px = Math.max(0, Math.min(width - 1, x));
    const py = Math.max(0, Math.min(height - 1, y));
    return heightPixels[(py * width + px) * 4] / 255.0; // 0.0 to 1.0
  };

  // Light source for Hillshade: Coming from Top-Left (West-Northwest)
  // Sun altitude: ~45 degrees, Azimuth: ~315 degrees
  const sunX = -0.5;
  const sunY = -0.5;
  const sunZ = 0.707;
  const sunLen = Math.sqrt(sunX * sunX + sunY * sunY + sunZ * sunZ);

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = (y * width + x) * 4;
      const h = getHeight(x, y); // Grayscale height value (0.0 to 1.0)

      // 1. Exact Geometric Alignment: Calculate terrain slopes using central differences
      const hL = getHeight(x - 1, y);
      const hR = getHeight(x + 1, y);
      const hT = getHeight(x, y - 1);
      const hB = getHeight(x, y + 1);

      // Height multiplier for slope calculations
      const heightScale = 40.0;
      const dzdx = (hR - hL) * heightScale; 
      const dzdy = (hB - hT) * heightScale; 
      const slope = Math.sqrt(dzdx * dzdx + dzdy * dzdy);

      // Calculate the surface normal vector for Hillshading
      const len = Math.sqrt(dzdx * dzdx + dzdy * dzdy + 1.0);
      const nx = -dzdx / len;
      const ny = -dzdy / len;
      const nz = 1.0 / len;

      // Compute shaded relief (hillshade) factor by taking dot product of surface normal and light vector
      const dot = (nx * sunX + ny * sunY + nz * sunZ) / sunLen;
      // Map shaded factor to 0.35 - 1.2 range for nice ambient shadows and bright ridge highlights
      const hillshade = 0.45 + Math.max(-0.2, Math.min(0.9, dot)) * 0.75;

      // High-frequency detail noise (granular texture simulation)
      const seed1 = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453;
      const noise = (seed1 - Math.floor(seed1)) * 0.16 - 0.08;

      const seed2 = Math.sin(x * 54.342 + y * 23.832) * 23485.234;
      const fineNoise = (seed2 - Math.floor(seed2)) * 0.10 - 0.05;

      let r = 0, g = 0, b = 0;

      // 2. Material/Biome Baking Rules
      if (h < 0.08) {
        // Deep water channels (near-black riverbeds)
        const t = h / 0.08;
        // Deep mud / riverbed bed: rgb(15, 20, 24) to wet gravel: rgb(55, 50, 45)
        r = 15 + t * 40;
        g = 20 + t * 30;
        b = 24 + t * 21;
        
        // Add subtle waterbed gravel variation
        r += noise * 10;
        g += noise * 8;
        b += noise * 6;
      } else if (h < 0.16) {
        // Sandy/muddy riverbanks directly bordering the riverbeds
        const t = (h - 0.08) / 0.08;
        // From wet gravel: rgb(55, 50, 45) to rich tan sand: rgb(170, 145, 115)
        r = 55 + t * 115;
        g = 50 + t * 95;
        b = 45 + t * 70;

        // Add high-frequency sand texture noise
        r += noise * 30;
        g += noise * 25;
        b += noise * 20;
      } else if (h < 0.42) {
        // Grassy / plains biome (New Hanover lowlands)
        const t = (h - 0.16) / 0.26;
        // Warm field green: rgb(112, 128, 84) to fertile grasslands: rgb(86, 105, 62)
        r = 112 - t * 26;
        g = 128 - t * 23;
        b = 84 - t * 22;

        // If the slope is steep, bake clay/dirt cliffs (Roanoke ridge style red clay)
        if (slope > 0.15) {
          const slopeT = Math.min(1.0, (slope - 0.15) / 0.25);
          // Exposed iron-rich red-brown clay: rgb(150, 110, 80)
          r = r * (1.0 - slopeT) + 150.0 * slopeT;
          g = g * (1.0 - slopeT) + 110.0 * slopeT;
          b = b * (1.0 - slopeT) + 80.0 * slopeT;
        }

        // Leafy and grassy noise
        r += noise * 25 + fineNoise * 15;
        g += noise * 20 + fineNoise * 12;
        b += noise * 25 + fineNoise * 15;
      } else if (h < 0.72) {
        // Deep green coniferous forests (Cumberland Forest / Roanoke Ridge foothills)
        const t = (h - 0.42) / 0.30;
        // Deep coniferous forest green: rgb(35, 58, 38)
        r = 86 - t * 51;
        g = 105 - t * 47;
        b = 62 - t * 24;

        // Steep forest slopes become rocky dark cliffs: rgb(90, 88, 85)
        if (slope > 0.20) {
          const slopeT = Math.min(1.0, (slope - 0.20) / 0.30);
          r = r * (1.0 - slopeT) + 90.0 * slopeT;
          g = g * (1.0 - slopeT) + 88.0 * slopeT;
          b = b * (1.0 - slopeT) + 85.0 * slopeT;
        }

        // Heavy forest canopy cluster noise (simulates groups of conifers)
        r += noise * 35;
        g += noise * 45;
        b += noise * 35;
      } else {
        // Rocky, snow-dusted, alpine peaks (Ambarino/Grizzlies East)
        const t = (h - 0.72) / 0.28;
        
        // Rocky granite: rgb(110, 110, 112)
        // Snow cover: rgb(242, 246, 248)
        // Snow accumulates heavily in flat valleys (low slope) and extremely high elevations
        const snowFactor = Math.max(0.0, Math.min(1.0, t * 1.6 - slope * 2.8));

        r = 110 * (1.0 - snowFactor) + 242 * snowFactor;
        g = 110 * (1.0 - snowFactor) + 246 * snowFactor;
        b = 112 * (1.0 - snowFactor) + 248 * snowFactor;

        // Rock roughness and snow noise
        if (snowFactor < 0.5) {
          r += noise * 30 + fineNoise * 10;
          g += noise * 30 + fineNoise * 10;
          b += noise * 32 + fineNoise * 10;
        } else {
          // Soft snow wind ripples
          r += fineNoise * 8;
          g += fineNoise * 8;
          b += fineNoise * 8;
        }
      }

      // Bake Shaded Relief (Hillshading + ambient occlusion)
      r = Math.max(0, Math.min(255, r * hillshade));
      g = Math.max(0, Math.min(255, g * hillshade));
      b = Math.max(0, Math.min(255, b * hillshade));

      data[idx] = r;
      data[idx + 1] = g;
      data[idx + 2] = b;
      data[idx + 3] = 255; // Fully opaque
    }
  }

  ctx.putImageData(imgData, 0, 0);
  return canvas.toDataURL('image/png');
}
