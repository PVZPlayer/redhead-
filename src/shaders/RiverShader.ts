import * as THREE from 'three';

export const RiverShader = {
  uniforms: {
    uTime: { value: 0 },
    uDepthTexture: { value: null },
    uResolution: { value: new THREE.Vector2(1, 1) },
    uCameraNear: { value: 0.1 },
    uCameraFar: { value: 10000 },
    uWaterColor: { value: new THREE.Color('#336699') },
    uDeepWaterColor: { value: new THREE.Color('#001122') },
    uFoamColor: { value: new THREE.Color('#ffffff') },
    uFlowSpeed: { value: 1.0 },
    uNormalMap: { value: null },
    uEnvMap: { value: null },
    uIsOcean: { value: 0.0 },
    uProjectionMatrixInverse: { value: new THREE.Matrix4() },
    uViewMatrixInverse: { value: new THREE.Matrix4() }
  },
  vertexShader: `
    varying vec2 vUv;
    varying vec3 vWorldPosition;
    varying vec3 vNormal;
    varying vec4 vColor;
    varying vec4 vScreenPos;

    void main() {
      vUv = uv;
      #ifdef USE_COLOR
      vColor = vec4(color.rgb, 1.0);
      #else
      vColor = vec4(1.0); // Default speed is 1.0 in R channel
      #endif
      vNormal = normalize(normalMatrix * normal);
      vec4 worldPosition = modelMatrix * vec4(position, 1.0);
      vWorldPosition = worldPosition.xyz;
      
      vec4 mvPosition = viewMatrix * worldPosition;
      gl_Position = projectionMatrix * mvPosition;
      vScreenPos = gl_Position;
    }
  `,
  fragmentShader: `
    uniform float uTime;
    uniform sampler2D uDepthTexture;
    uniform vec2 uResolution;
    uniform float uCameraNear;
    uniform float uCameraFar;
    uniform vec3 uWaterColor;
    uniform vec3 uDeepWaterColor;
    uniform vec3 uFoamColor;
    uniform sampler2D uNormalMap;
    uniform samplerCube uEnvMap;
    uniform float uIsOcean;
    
    varying vec2 vUv;
    varying vec3 vWorldPosition;
    varying vec3 vNormal;
    varying vec4 vColor;
    varying vec4 vScreenPos;

    float getLinearDepth(float fragCoordZ) {
      float z = fragCoordZ * 2.0 - 1.0;
      return (2.0 * uCameraNear * uCameraFar) / (uCameraFar + uCameraNear - z * (uCameraFar - uCameraNear));
    }

    float rand(vec2 n) { 
      return fract(sin(dot(n, vec2(12.9898, 78.233))) * 43758.5453);
    }

    void main() {
      // 1. Flow Animation
      float flowSpeed = vColor.r; // Speed from vertex color
      vec2 flowUv;
      
      if (uIsOcean > 0.5) {
        // World space mapping for massive bodies of water to prevent stretching
        flowUv = vWorldPosition.xz * 0.005;
        flowUv += vec2(uTime * 0.02, uTime * 0.015); // Gentle omnidirectional drift
      } else {
        // UV mapping along the curve for rivers
        flowUv = vUv;
        flowUv.y -= uTime * 0.15 * flowSpeed;
      }
      
      // Layered normals for better detail
      vec3 normalA = texture2D(uNormalMap, flowUv * 4.0).rgb * 2.0 - 1.0;
      vec3 normalB = texture2D(uNormalMap, flowUv * 8.0 + vec2(uTime * 0.05, 0.0)).rgb * 2.0 - 1.0;
      vec3 combinedNormal = normalize(normalA + normalB);
      
      // 2. Depth Softening
      vec2 screenUv = gl_FragCoord.xy / uResolution;
      float sceneDepth = texture2D(uDepthTexture, screenUv).r;
      
      // Linearize depths
      float linearSceneDepth = getLinearDepth(sceneDepth);
      float linearWaterDepth = getLinearDepth(gl_FragCoord.z);
      float depthDiff = linearSceneDepth - linearWaterDepth;
      
      // Handle terrain behind water
      if (depthDiff < 0.0) {
        // This can happen due to precision or if the water mesh is slightly below terrain
        // but we want to avoid hard discards if possible. 
        depthDiff = 0.0;
      }

      // 3. Shoreline Foam & Transparency
      // Procedural noise for shoreline foam (high frequency)
      float noise = fract(sin(dot(floor(vWorldPosition.xz * 15.0) - uTime * 2.0, vec2(12.9898, 78.233))) * 43758.5453);
      float foamNoise = mix(0.3, 1.0, noise);

      // foamFactor is highest near the shore, but not at the exact 0-depth intersection
      float foamThreshold = 2.5;
      float foamFactor = clamp(1.0 - (depthDiff / foamThreshold), 0.0, 1.0);
      foamFactor = smoothstep(0.2, 1.0, foamFactor * foamNoise);

      // Fade out completely at the very edge to prevent hard jagged lines
      float edgeFade = clamp(depthDiff / 0.3, 0.0, 1.0);
      
      // Smoothly fade alpha to 0 at the shore
      float alpha = clamp(depthDiff / 1.5, 0.0, 1.0);
      alpha = mix(alpha, 1.0, foamFactor); // Foam adds opacity
      alpha *= edgeFade; // Multiply by edge fade to ensure 0 opacity at the exact intersection
      
      // 4. Color Blending
      // Shallow water is lighter, deep water is darker
      vec3 baseColor = mix(uDeepWaterColor, uWaterColor, clamp(depthDiff / 15.0, 0.0, 1.0));
      
      // Add foam
      vec3 finalColor = mix(baseColor, uFoamColor, foamFactor);
      
      // 5. Specular / Reflection
      vec3 viewDir = normalize(vWorldPosition - cameraPosition);
      vec3 worldNormal = normalize(vNormal + combinedNormal * 0.05);
      vec3 reflectDir = reflect(viewDir, worldNormal);
      
      // Simple environment reflection (fake or use cube map)
      float fresnel = pow(1.0 + dot(viewDir, worldNormal), 4.0);
      vec3 reflection = vec3(0.5, 0.7, 1.0) * 0.2; // Sky color fallback
      
      finalColor = mix(finalColor, reflection, fresnel * 0.4);

      gl_FragColor = vec4(finalColor, alpha);
    }
  `
};
