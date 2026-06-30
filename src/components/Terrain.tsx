/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useRef, useMemo, useEffect, useState } from 'react';
import * as THREE from 'three';
import { useLoader, useThree, useFrame } from '@react-three/fiber';

interface TerrainProps {
  heightmapUrl: string | null;
  textureUrl: string | null;
  maskUrl?: string | null;
  waterLevel?: number;
}

import { runTerrainCalibration } from '../utils/TerrainScanner';
import { importTerrainData } from '../utils/TerrainImporter';

const MAP_SIZE = 8660; 
const CHUNKS_AXIS = 8; // 64 chunks total for LOD
const CHUNK_SIZE = MAP_SIZE / CHUNKS_AXIS;
const MAX_HEIGHT = 500;

interface ChunkData {
  id: string;
  position: [number, number, number];
  highGeo: THREE.PlaneGeometry;
  lowGeo: THREE.PlaneGeometry;
}

// Procedural detail texture for close-up terrain rendering (High-frequency noise)
const generateDetailTexture = () => {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const imgData = ctx.createImageData(size, size);
    for (let i = 0; i < imgData.data.length; i += 4) {
      // Create high-frequency granular noise (dirt/gravel feel)
      const noise = (Math.random() * 255); 
      // Add some subtle lower-frequency structure via a simple cellular or blurred approach
      // For performance, simple white noise with high contrast works well when tiled heavily
      imgData.data[i] = noise;
      imgData.data[i + 1] = noise;
      imgData.data[i + 2] = noise;
      imgData.data[i + 3] = 255;
    }
    ctx.putImageData(imgData, 0, 0);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  // Use linear filtering for crisp micro-details
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = true;
  return tex;
};

// LOD Chunk Component
function TerrainChunk({ data, material }: { data: ChunkData, material: THREE.Material }) {
  const { camera } = useThree();
  const [isHighRes, setIsHighRes] = useState(false);
  const meshRef = useRef<THREE.Mesh>(null);
  
  // Basic LOD distance check and shader update
  useFrame(() => {
    if (!meshRef.current) return;
    const dist = camera.position.distanceTo(meshRef.current.position);
    // Switch to low-res geometry when farther than 2500m
    const shouldBeHighRes = dist < 2500; 
    if (shouldBeHighRes !== isHighRes) {
      setIsHighRes(shouldBeHighRes);
    }
    
    // Update cameraPos in shader if this chunk uses the custom material
    // We only need to update it once, but since material is shared, 
    // updating it here updates it for all chunks which is fine because camera is global.
    const mat = material as THREE.Material & { userData: { shader?: any } };
    if (mat.userData.shader && mat.userData.shader.uniforms.cameraPos) {
       mat.userData.shader.uniforms.cameraPos.value.copy(camera.position);
    }
  });
  
  return (
    <mesh 
      ref={meshRef}
      name="TerrainMesh"
      position={data.position} 
      geometry={isHighRes ? data.highGeo : data.lowGeo} 
      material={material}
      receiveShadow 
      castShadow 
    />
  );
}

export function Terrain({ heightmapUrl, textureUrl, maskUrl, waterLevel = 40 }: TerrainProps) {
  const { gl } = useThree();
  const [chunks, setChunks] = useState<ChunkData[]>([]);
  const [calibratedTex, setCalibratedTex] = useState<THREE.DataTexture | null>(null);
  const [splatTex, setSplatTex] = useState<THREE.DataTexture | null>(null);
  
  const texture = textureUrl ? useLoader(THREE.TextureLoader, textureUrl) : null;
  const detailTexture = useMemo(() => generateDetailTexture(), []);

  useEffect(() => {
    if (texture) {
      texture.anisotropy = gl.capabilities.getMaxAnisotropy();
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.generateMipmaps = true;
      texture.minFilter = THREE.LinearMipmapLinearFilter;
      texture.magFilter = THREE.LinearFilter;
      texture.wrapS = THREE.RepeatWrapping;
      texture.wrapT = THREE.RepeatWrapping;
      texture.needsUpdate = true;
    }
    
    // Apply anisotropy to the procedural detail texture for crispness at grazing angles
    if (detailTexture) {
      detailTexture.anisotropy = gl.capabilities.getMaxAnisotropy();
      detailTexture.needsUpdate = true;
    }
  }, [texture, detailTexture, gl]);

  // Custom shader material for detail mapping and CDLOD Geomorphing
  const material = useMemo(() => {
    const mat = new THREE.MeshStandardMaterial({
      color: texture ? 0xffffff : 0x4a5d23,
      map: texture || null, // We will override map reading in shader
      roughness: 0.85,
      metalness: 0.05,
      transparent: true,
      side: THREE.DoubleSide,
    });
    
    mat.defines = { USE_UV: '', USE_SPLAT: splatTex ? '' : undefined };

    mat.onBeforeCompile = (shader) => {
      shader.uniforms.detailMap = { value: detailTexture };
      // detailScale is removed, we use a constant multiplier in the shader
      shader.uniforms.cameraPos = { value: new THREE.Vector3() }; // Updated in useFrame
      if (splatTex) shader.uniforms.splatMap = { value: splatTex };
      
      // Store shader reference to update uniforms on frame
      mat.userData.shader = shader;
      
      // Add defines
      if (detailTexture) {
        shader.defines = shader.defines || {};
        shader.defines.USE_DETAILMAP = "";
      }

      // --- VERTEX SHADER ---
      shader.vertexShader = `
        uniform vec3 cameraPos;
        attribute vec3 morphPosition;
        varying vec3 vWorldPos;
        varying vec3 vWorldNormal;
        varying float vDistance;
      \n` + shader.vertexShader;

      shader.vertexShader = shader.vertexShader.replace(
        '#include <begin_vertex>',
        `
        #include <begin_vertex>
        
        // --- CDLOD GEOMORPHING ---
        // Calculate world position of the current vertex
        vec4 worldPositionCalc = modelMatrix * vec4(position, 1.0);
        float distToCam = distance(worldPositionCalc.xyz, cameraPos);
        
        // Morph zone: start morphing at 1500m, complete at 2500m
        float morphFactor = clamp((distToCam - 1500.0) / 1000.0, 0.0, 1.0);
        
        // If morphPosition is provided (high-res mesh), smoothly flatten to low-res
        #ifdef USE_MORPH_TARGETS
          transformed = mix(position, morphPosition, morphFactor);
        #else
          // If no morph attribute (like on the low-res mesh fallback), fallback to manual morph if needed
          // But we will use the morphPosition attribute
        #endif
        
        // We will just interpolate the Y height
        transformed.y = mix(position.y, morphPosition.y, morphFactor);
        
        vDistance = distToCam;
        `
      );

      shader.vertexShader = shader.vertexShader.replace(
        '#include <worldpos_vertex>',
        `
        #include <worldpos_vertex>
        vWorldPos = worldPosition.xyz;
        
        // Calculate global normal properly
        vec3 objectNormalCustom = normal;
        #ifdef USE_TANGENT
          vec3 objectTangentCustom = vec3( tangent.xyz );
        #endif
        
        vWorldNormal = normalize((modelMatrix * vec4(objectNormalCustom, 0.0)).xyz);
        `
      );

      // --- FRAGMENT SHADER ---
      shader.fragmentShader = `
        uniform sampler2D detailMap;
        uniform float detailScale;
        varying vec3 vWorldPos;
        varying vec3 vWorldNormal;
        varying float vDistance;
        #ifdef USE_SPLAT
        uniform sampler2D splatMap;
        #endif
      \n` + shader.fragmentShader;

      // Inject View Space Normal Bump Mapping
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <normal_fragment_begin>',
        `
        #include <normal_fragment_begin>
        
        #ifdef USE_DETAILMAP
        // Lerp factor for normal perturbation: full strength up to 30m, fade out by 100m for anti-aliasing
        float detailFadeN = 1.0 - smoothstep(30.0, 100.0, vDistance);
        
        if (detailFadeN > 0.0) {
           // 1/3.0 = repeat every 3 meters
           float detailFreq = 0.33333;
           vec2 uvXN = vWorldPos.zy * detailFreq + 0.5;
           vec2 uvYN = vWorldPos.xz * detailFreq + 0.5;
           vec2 uvZN = vWorldPos.xy * detailFreq + 0.5;
           
           // Read noise texture as height
           float hX = texture2D(detailMap, uvXN).r;
           float hY = texture2D(detailMap, uvYN).r;
           float hZ = texture2D(detailMap, uvZN).r;
           
           // triBlendWeights is defined in map_fragment which runs before this chunk
           float detailHeight = hX * triBlendWeights.x + hY * triBlendWeights.y + hZ * triBlendWeights.z;
           
           // Compute derivatives in view space to perturb normal (Screen-space derivatives bump mapping)
           vec3 dPdx = dFdx(-vViewPosition);
           vec3 dPdy = dFdy(-vViewPosition);
           
           // Extremely sharp bump strength (e.g. 50.0) for high-definition micro-shadows
           float bumpStrength = 50.0;
           float dHdx = dFdx(detailHeight) * bumpStrength; 
           float dHdy = dFdy(detailHeight) * bumpStrength;
           
           // Calculate surface gradient and apply Reoriented Normal Mapping approach via derivatives
           vec3 surf_grad = normalize(cross(dPdy, normal) * dHdx + cross(normal, dPdx) * dHdy);
           vec3 perturbedNormal = normalize(normal - surf_grad);
           
           normal = mix(normal, perturbedNormal, detailFadeN);
        }
        #endif
        `
      );

      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <map_fragment>',
        `
        // Disable default map reading since we are doing Triplanar
        vec4 texelColor = vec4(1.0);
        
        // --- TRIPLANAR MAPPING ---
        vec3 triBlendWeights = abs(vWorldNormal);
        triBlendWeights = pow(triBlendWeights, vec3(4.0));
        triBlendWeights /= dot(triBlendWeights, vec3(1.0));
        
        float macroScale = 1.0 / 8660.0; // Fit the whole map
        
        vec2 uvX = vWorldPos.zy * macroScale + 0.5;
        vec2 uvY = vWorldPos.xz * macroScale + 0.5; // Ground plane
        vec2 uvZ = vWorldPos.xy * macroScale + 0.5;
        
        // Ensure texture maps the same way as the default UVs for Y (ground)
        uvY.y = 1.0 - uvY.y;
        
        #ifdef USE_SPLAT
          vec4 splat = texture2D(splatMap, uvY);
          float isWater = splat.g < 0.5 ? 1.0 : 0.0;
        #endif
        
        #ifdef USE_MAP
          vec4 colX = texture2D(map, uvX);
          vec4 colY = texture2D(map, uvY);
          vec4 colZ = texture2D(map, uvZ);
          texelColor = colX * triBlendWeights.x + colY * triBlendWeights.y + colZ * triBlendWeights.z;
        #endif
        
        #ifdef USE_SPLAT
          // Override texture color to a dark bed color where water is
          // but do NOT discard the geometry, so it writes to depth buffer!
          if (isWater > 0.5) {
              texelColor.rgb = vec3(0.05, 0.08, 0.1); // Deep water bed color
          }
        #endif
        
        // --- DISTANCE-BASED DETAIL MAPPING ---
        #ifdef USE_DETAILMAP
        // Lerp blending: 1.0 at 0m, 0.0 at 150m (keep it tight to prevent moire patterns at distance)
        float detailFade = 1.0 - smoothstep(10.0, 150.0, vDistance);
        
        if (detailFade > 0.0) {
          // Triplanar detail texture tiling at 1 repeat every 3 meters
          float detailFreq = 0.33333;
          vec2 dUvX = vWorldPos.zy * detailFreq + 0.5;
          vec2 dUvY = vWorldPos.xz * detailFreq + 0.5;
          vec2 dUvZ = vWorldPos.xy * detailFreq + 0.5;
          
          vec4 detX = texture2D(detailMap, dUvX);
          vec4 detY = texture2D(detailMap, dUvY);
          vec4 detZ = texture2D(detailMap, dUvZ);
          vec4 detailColor = detX * triBlendWeights.x + detY * triBlendWeights.y + detZ * triBlendWeights.z;
          
          // Blend detail into macro texture using Overlay blend mode for crisp color integration
          // We convert the linear noise (0.0 to 1.0) to centered (-0.5 to +0.5) to maintain overall brightness
          float detailIntensity = (detailColor.r - 0.5) * 1.5; 
          vec3 blendedColor = texelColor.rgb + (texelColor.rgb * detailIntensity);
          
          texelColor.rgb = mix(texelColor.rgb, clamp(blendedColor, 0.0, 1.0), detailFade);
        }
        #endif
        
        diffuseColor *= texelColor;
        `
      );
    };
    return mat;
  }, [texture, detailTexture, splatTex]);

  useEffect(() => {
    if (!heightmapUrl) return;

    const resolution = 1024;
    const img = new Image();
    const maskImg = new Image();
    const textureImg = new Image();
    img.crossOrigin = "Anonymous";
    maskImg.crossOrigin = "Anonymous";
    textureImg.crossOrigin = "Anonymous";

    let heightPixels: Uint8ClampedArray | null = null;
    let maskPixels: Uint8ClampedArray | null = null;

    const process = () => {
      if (!heightPixels) return;
      if (maskUrl && !maskPixels) return;
      if (textureUrl && !maskPixels && !maskUrl) return;

      // 1. Real-World Scaling Parameters & 2. Floating-Point Height Remapping
      const { heightData: calibratedData, uncarvedData, isWaterMask } = importTerrainData(heightPixels, maskPixels, {
        worldWidth: MAP_SIZE,
        worldLength: MAP_SIZE,
        maxHeight: MAX_HEIGHT,
        waterTableY: waterLevel,
        basinDepth: 20
      });

      // Fast Box Blur Smoothing (fixes 8-bit stair-stepping for smooth slopes)
      let currentData = calibratedData;
      let nextData = new Float32Array(calibratedData.length);
      
      let currentUncarved = uncarvedData;
      let nextUncarved = new Float32Array(uncarvedData.length);
      
      for (let iter = 0; iter < 1; iter++) {
        for (let y = 0; y < resolution; y++) {
          for (let x = 0; x < resolution; x++) {
            let sum = 0;
            let sumU = 0;
            let count = 0;
            const yMin = Math.max(0, y - 1);
            const yMax = Math.min(resolution - 1, y + 1);
            const xMin = Math.max(0, x - 1);
            const xMax = Math.min(resolution - 1, x + 1);
            
            for (let ny = yMin; ny <= yMax; ny++) {
              const rowOffset = ny * resolution;
              for (let nx = xMin; nx <= xMax; nx++) {
                sum += currentData[rowOffset + nx];
                sumU += currentUncarved[rowOffset + nx];
                count++;
              }
            }
            nextData[y * resolution + x] = sum / count;
            nextUncarved[y * resolution + x] = sumU / count;
          }
        }
        const temp = currentData;
        currentData = nextData;
        nextData = temp;
        
        const tempU = currentUncarved;
        currentUncarved = nextUncarved;
        nextUncarved = tempU;
      }

      // Generate flipped buffers for correct UV mapping in THREE.DataTexture (flipY equivalent)
      const calibFlipped = new Float32Array(currentUncarved.length);
      const splatData = new Uint8Array(resolution * resolution * 4);
      
      for (let y = 0; y < resolution; y++) {
        for (let x = 0; x < resolution; x++) {
          const srcIdx = y * resolution + x;
          const destIdx = (resolution - 1 - y) * resolution + x; // Flip vertically
          
          calibFlipped[destIdx] = currentUncarved[srcIdx];
          
          splatData[destIdx * 4] = 255; // Red: land weight
          // Green: Mask (1 = land, 0 = water) used for stencil/discard
          // Using strict water mask from importer
          splatData[destIdx * 4 + 1] = isWaterMask[srcIdx] === 1 ? 0 : 255;
          splatData[destIdx * 4 + 2] = 0;
          splatData[destIdx * 4 + 3] = 255;
        }
      }
      
      const calibTex = new THREE.DataTexture(calibFlipped, resolution, resolution, THREE.RedFormat, THREE.FloatType);
      calibTex.minFilter = THREE.LinearFilter;
      calibTex.magFilter = THREE.LinearFilter;
      calibTex.generateMipmaps = false;
      calibTex.needsUpdate = true;
      setCalibratedTex(calibTex);

      const splatT = new THREE.DataTexture(splatData, resolution, resolution, THREE.RGBAFormat);
      splatT.minFilter = THREE.LinearFilter;
      splatT.magFilter = THREE.LinearFilter;
      splatT.generateMipmaps = false;
      splatT.needsUpdate = true;
      setSplatTex(splatT);

      // Generate LOD Chunks
      const newChunks: ChunkData[] = [];
      const chunkRes = resolution / CHUNKS_AXIS; // 128 segments per chunk
      
      for (let cz = 0; cz < CHUNKS_AXIS; cz++) {
        for (let cx = 0; cx < CHUNKS_AXIS; cx++) {
          const highGeo = new THREE.PlaneGeometry(CHUNK_SIZE, CHUNK_SIZE, chunkRes, chunkRes);
          highGeo.rotateX(-Math.PI / 2);
          const lowGeo = new THREE.PlaneGeometry(CHUNK_SIZE, CHUNK_SIZE, 16, 16);
          lowGeo.rotateX(-Math.PI / 2);
          
          const updateGeo = (geo: THREE.PlaneGeometry, segments: number, isHighRes: boolean) => {
            const pos = geo.attributes.position.array as Float32Array;
            const uv = geo.attributes.uv.array as Float32Array;
            
            let morphPos: Float32Array = new Float32Array(pos.length);
            
            for (let i = 0; i <= segments; i++) {
              for (let j = 0; j <= segments; j++) {
                // Map local chunk vertex to global heightmap pixel
                const globalX = Math.round((cx * chunkRes) + (j / segments) * chunkRes);
                const globalZ = Math.round((cz * chunkRes) + (i / segments) * chunkRes);
                
                // Safe bounds
                const safeX = Math.min(globalX, resolution - 1);
                const safeZ = Math.min(globalZ, resolution - 1);
                
                const heightIndex = safeZ * resolution + safeX;
                const h = currentData[heightIndex];
                
                const vertexIndex = (i * (segments + 1) + j);
                pos[vertexIndex * 3 + 1] = h; // Set Y elevation
                
                if (isHighRes) {
                  // For geomorphing, calculate the height on the low-res (16x16) grid
                  const lowSegments = 16;
                  // Ratio of current position
                  const rx = (j / segments) * lowSegments;
                  const rz = (i / segments) * lowSegments;
                  
                  // Nearest lower index on 16x16 grid
                  const lx0 = Math.floor(rx);
                  const lz0 = Math.floor(rz);
                  const lx1 = Math.min(lx0 + 1, lowSegments);
                  const lz1 = Math.min(lz0 + 1, lowSegments);
                  
                  // Get heights at the 4 corners of the low-res cell
                  const getH = (lx: number, lz: number) => {
                    const gx = Math.min(Math.round((cx * chunkRes) + (lx / lowSegments) * chunkRes), resolution - 1);
                    const gz = Math.min(Math.round((cz * chunkRes) + (lz / lowSegments) * chunkRes), resolution - 1);
                    return currentData[gz * resolution + gx];
                  };
                  
                  const h00 = getH(lx0, lz0);
                  const h10 = getH(lx1, lz0);
                  const h01 = getH(lx0, lz1);
                  const h11 = getH(lx1, lz1);
                  
                  // Bilinear interpolation
                  const tx = rx - lx0;
                  const tz = rz - lz0;
                  
                  const h0 = h00 * (1 - tx) + h10 * tx;
                  const h1 = h01 * (1 - tx) + h11 * tx;
                  const morphedHeight = h0 * (1 - tz) + h1 * tz;
                  
                  morphPos[vertexIndex * 3] = pos[vertexIndex * 3]; // X is same
                  morphPos[vertexIndex * 3 + 1] = morphedHeight;
                  morphPos[vertexIndex * 3 + 2] = pos[vertexIndex * 3 + 2]; // Z is same
                } else {
                  morphPos[vertexIndex * 3] = pos[vertexIndex * 3];
                  morphPos[vertexIndex * 3 + 1] = h;
                  morphPos[vertexIndex * 3 + 2] = pos[vertexIndex * 3 + 2];
                }
                
                // Set global UVs so the texture spans the entire terrain
                uv[vertexIndex * 2] = safeX / resolution;
                uv[vertexIndex * 2 + 1] = 1.0 - (safeZ / resolution); 
              }
            }
            
            geo.setAttribute('morphPosition', new THREE.BufferAttribute(morphPos, 3));
            geo.computeVertexNormals();
            geo.computeBoundingBox();
            geo.computeBoundingSphere();
          };
          
          updateGeo(highGeo, chunkRes, true);
          updateGeo(lowGeo, 16, false);
          
          const posX = (cx - CHUNKS_AXIS/2 + 0.5) * CHUNK_SIZE;
          const posZ = (cz - CHUNKS_AXIS/2 + 0.5) * CHUNK_SIZE;
          
          newChunks.push({
            id: `${cx}-${cz}`,
            position: [posX, 0, posZ],
            highGeo,
            lowGeo
          });
        }
      }
      setChunks(newChunks);
    };

    img.onload = () => {
      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) return;
      canvas.width = resolution;
      canvas.height = resolution;
      ctx.drawImage(img, 0, 0, resolution, resolution);
      heightPixels = ctx.getImageData(0, 0, resolution, resolution).data;
      process();
    };

    if (maskUrl) {
      maskImg.onload = () => {
        const canvas = document.createElement('canvas');
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) return;
        canvas.width = resolution;
        canvas.height = resolution;
        ctx.drawImage(maskImg, 0, 0, resolution, resolution);
        maskPixels = ctx.getImageData(0, 0, resolution, resolution).data;
        process();
      };
      maskImg.src = maskUrl;
    } else if (textureUrl) {
      textureImg.onload = () => {
        const canvas = document.createElement('canvas');
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) return;
        canvas.width = resolution;
        canvas.height = resolution;
        ctx.drawImage(textureImg, 0, 0, resolution, resolution);
        const colorData = ctx.getImageData(0, 0, resolution, resolution).data;
        
        maskPixels = new Uint8ClampedArray(colorData.length);
        for (let i = 0; i < colorData.length; i += 4) {
          const r = colorData[i];
          const g = colorData[i+1];
          const b = colorData[i+2];
          
          // Improved water detection for typical map textures (Teal, Blue, Dark Grey/Reflective)
          const isBlueDominant = b > r * 1.1 && b > g * 0.9;
          const isTealDominant = g > r * 1.1 && b > r * 1.1 && Math.abs(g - b) < 60;
          const isDeepDark = r < 50 && g < 55 && b < 65 && (b > r || g > r);
          
          if (isBlueDominant || isTealDominant || isDeepDark) {
             maskPixels[i] = 255;
             maskPixels[i+1] = 255;
             maskPixels[i+2] = 255;
          } else {
             maskPixels[i] = 0;
             maskPixels[i+1] = 0;
             maskPixels[i+2] = 0;
          }
          maskPixels[i+3] = 255;
        }
        process();
      };
      textureImg.src = textureUrl;
    }

    img.src = heightmapUrl;
  }, [heightmapUrl, textureUrl, maskUrl, waterLevel]);

  return (
    <group>
      {chunks.map((chunk) => (
        <TerrainChunk key={chunk.id} data={chunk} material={material} />
      ))}
    </group>
  );
}
