/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useRef, useMemo } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';

interface WaterProps {
    mapScale: number;
    waterLevel: number;
    riverWaterDepth?: number;
    heightTexture: THREE.DataTexture | null;
    splatTexture?: THREE.DataTexture | null;
    colorTexture?: THREE.Texture | null;
    waveSpeed?: number;
    waterOpacity?: number;
    wireframe?: boolean;
}

export function Water({ 
    mapScale, 
    waterLevel, 
    riverWaterDepth = 1.5,
    heightTexture, 
    splatTexture, 
    colorTexture,
    waveSpeed = 1.5,
    waterOpacity = 0.85,
    wireframe = false
}: WaterProps) {
    const materialRef = useRef<THREE.ShaderMaterial>(null);
    
    useFrame(({ clock }) => {
        if (materialRef.current) {
            materialRef.current.uniforms.uTime.value = clock.getElapsedTime();
        }
    });
    
    const uniforms = useMemo(() => {
        return {
            uTime: { value: 0 },
            uWaterLevel: { value: waterLevel },
            uRiverWaterDepth: { value: riverWaterDepth },
            uWaveSpeed: { value: waveSpeed },
            uWaterOpacity: { value: waterOpacity },
            uMapScale: { value: mapScale },
            uWaterColorDeep: { value: new THREE.Color('#0a2e3f') },
            uWaterColorShallow: { value: new THREE.Color('#4cb5ad') },
            uFoamColor: { value: new THREE.Color('#ffffff') },
            uHeightTexture: { value: heightTexture },
            uSplatTexture: { value: splatTexture },
            uColorTexture: { value: colorTexture }
        };
    }, [waterLevel, riverWaterDepth, waveSpeed, waterOpacity, mapScale, heightTexture, splatTexture, colorTexture]);
    
    const vertexShader = `
        uniform float uTime;
        uniform float uMapScale;
        uniform float uWaterLevel;
        uniform float uRiverWaterDepth;
        uniform float uWaveSpeed;
        
        #ifdef USE_HEIGHTMAP
        uniform sampler2D uHeightTexture;
        uniform sampler2D uSplatTexture;
        #endif
        
        varying vec2 vUv;
        varying vec3 vWorldPosition;
        varying float vDepth;
        
        void main() {
            vUv = uv;
            vec3 pos = position;
            
            #ifdef USE_HEIGHTMAP
                // Map UV for heightmap and water mask mapping
                vec2 mapUv = uv;
                float originalHeight = texture2D(uHeightTexture, mapUv).r;
                float landWeight = texture2D(uSplatTexture, mapUv).g;
                float waterWeight = 1.0 - landWeight; // 1.0 at map water (rivers/lakes), 0.0 at land
                
                // The water surface matches the UNCARVED original height from the map!
                // This correctly forms downhill flowing rivers following the heightmap exactly.
                float inlandTarget = originalHeight;
                
                // The water surface is either the inland river level or the global sea level (whichever is higher)
                float waterSurface = max(inlandTarget, uWaterLevel);
                
                // Smoothly pull the water geometry down to the terrain bed on land,
                // so it intersects the terrain slope cleanly instead of creating a vertical cliff.
                float bedElevation = originalHeight - 20.0; // 20.0 is the basin depth
                float elevationBlend = smoothstep(0.0, 0.2, waterWeight);
                
                float targetElevation = mix(bedElevation - 5.0, waterSurface, elevationBlend);
                
                float depth = targetElevation - bedElevation; 
                vDepth = depth;
                
                // Dampen waves near shoreline to snap smoothly to river banks
                float shoreMask = clamp(depth / 4.0, 0.0, 1.0) * waterWeight;
                pos.z = targetElevation;
            #else
                vDepth = 10.0;
                float shoreMask = 1.0;
                pos.z = uWaterLevel;
            #endif
            
            // Realistic Gerstner wave dynamics
            float wave1 = sin(pos.x * 0.05 + uTime * uWaveSpeed * 1.5) * 1.5;
            float wave2 = cos(pos.y * 0.03 + uTime * uWaveSpeed * 1.0) * 1.0;
            
            pos.z += (wave1 + wave2) * shoreMask;
            
            vec4 worldPosition = modelMatrix * vec4(pos, 1.0);
            vWorldPosition = worldPosition.xyz;
            gl_Position = projectionMatrix * viewMatrix * worldPosition;
        }
    `;
    
    const fragmentShader = `
        uniform float uTime;
        uniform float uWaterOpacity;
        uniform vec3 uWaterColorDeep;
        uniform vec3 uWaterColorShallow;
        uniform vec3 uFoamColor;
        
        #ifdef USE_COLORMAP
        uniform sampler2D uColorTexture;
        #endif
        
        varying vec2 vUv;
        varying vec3 vWorldPosition;
        varying float vDepth;
        
        void main() {
            // Snip water fragments that are below terrain bed
            if (vDepth <= 0.05) discard;
            
            float depthFactor = clamp(vDepth / 20.0, 0.0, 1.0);
            
            // Soft shoreline foam based on depth
            float foamMask = 1.0 - clamp(vDepth / 1.5, 0.0, 1.0);
            foamMask = smoothstep(0.0, 1.0, foamMask);
            
            vec2 rippleUv = vUv * 150.0;
            float ripple1 = sin(rippleUv.x + uTime * 2.0) * cos(rippleUv.y + uTime * 1.5);
            float ripple2 = sin(rippleUv.x * 0.5 - uTime) * cos(rippleUv.y * 0.5 - uTime);
            float combinedRipple = (ripple1 + ripple2) * 0.15;
            
            // Add foam detail from ripples near shore
            float foam = foamMask + (combinedRipple * foamMask * 2.0);
            foam = clamp(foam, 0.0, 1.0);
            
            vec3 normal = normalize(vec3(combinedRipple, 1.0, combinedRipple));
            vec3 viewDir = normalize(cameraPosition - vWorldPosition);
            vec3 lightDir = normalize(vec3(0.5, 1.0, 0.5));
            
            vec3 halfVector = normalize(lightDir + viewDir);
            float spec = pow(max(dot(normal, halfVector), 0.0), 128.0) * 1.5;
            float fresnel = pow(1.0 - max(dot(viewDir, normal), 0.0), 3.0);
            
            #ifdef USE_COLORMAP
            vec3 mapColor = texture2D(uColorTexture, vUv).rgb;
            vec3 albedo = mix(mapColor, uWaterColorDeep, 0.25); // Blend map color with deep water
            #else
            vec3 albedo = mix(uWaterColorShallow, uWaterColorDeep, depthFactor);
            #endif
            
            albedo = mix(albedo, vec3(0.8, 0.9, 1.0), fresnel * 0.5); 
            
            // Blend in shoreline foam
            vec3 finalColor = mix(albedo, uFoamColor, foam);
            finalColor += vec3(1.0) * spec * (1.0 - foam); // less specular on foam
            
            float alpha = mix(uWaterOpacity * 0.7, uWaterOpacity, depthFactor); 
            alpha = mix(alpha, 1.0, foam); // Foam is opaque
            
            gl_FragColor = vec4(finalColor, alpha);
        }
    `;
    
    return (
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, 0]} receiveShadow frustumCulled={false}>
            <planeGeometry args={[mapScale, mapScale, 1024, 1024]} />
            <shaderMaterial 
                ref={materialRef}
                uniforms={uniforms}
                vertexShader={vertexShader}
                fragmentShader={fragmentShader}
                transparent={true}
                depthWrite={false}
                side={THREE.DoubleSide}
                wireframe={wireframe}
                defines={{
                    USE_HEIGHTMAP: !!heightTexture && !!splatTexture,
                    USE_COLORMAP: !!colorTexture
                }}
            />
        </mesh>
    );
}
