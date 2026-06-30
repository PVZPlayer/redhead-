import React, { useMemo, useRef, useState, useEffect } from 'react';
import * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';
import { useDepthBuffer, useTexture, CatmullRomLine } from '@react-three/drei';
import { RiverPath, WaterZone, RiverNode } from '../../types/water';
import { generateRiverGeometry } from '../../utils/RiverMeshGenerator';
import { RiverShader } from '../../shaders/RiverShader';

interface WaterNetworkProps {
  rivers: RiverPath[];
  zones: WaterZone[];
  debug?: boolean;
}

export const WaterNetwork: React.FC<WaterNetworkProps> = ({ rivers, zones, debug }) => {
  const { camera, size, gl } = useThree();
  const depthBuffer = useDepthBuffer();
  const normalMap = useTexture('https://raw.githubusercontent.com/mrdoob/three.js/master/examples/textures/waternormals.jpg');
  normalMap.wrapS = normalMap.wrapT = THREE.RepeatWrapping;

  const uniforms = useMemo(() => ({
    ...RiverShader.uniforms,
    uDepthTexture: { value: depthBuffer },
    uResolution: { value: new THREE.Vector2(size.width * gl.getPixelRatio(), size.height * gl.getPixelRatio()) },
    uNormalMap: { value: normalMap },
    uCameraNear: { value: camera.near },
    uCameraFar: { value: camera.far },
  }), [depthBuffer, normalMap, size, gl, camera]);

  useFrame((state) => {
    uniforms.uTime.value = state.clock.getElapsedTime();
    uniforms.uResolution.value.set(
      state.size.width * state.gl.getPixelRatio(), 
      state.size.height * state.gl.getPixelRatio()
    );
  });

  return (
    <group name="WaterNetwork">
      {/* Rivers */}
      {rivers.map((river) => (
        <RiverComponent key={river.id} path={river} uniforms={uniforms} />
      ))}

      {/* Static Water Zones (Lakes/Oceans) */}
      {zones.map((zone) => (
        <WaterZoneComponent key={zone.id} zone={zone} uniforms={uniforms} />
      ))}
      
      {/* Debug Spline Handles */}
      {debug && rivers.map(river => (
        <group key={`debug-${river.id}`}>
          {river.nodes.map(node => (
            <mesh key={node.id} position={node.position}>
              <sphereGeometry args={[2, 8, 8]} />
              <meshBasicMaterial color="red" />
            </mesh>
          ))}
          <CatmullRomLine 
            points={river.nodes.map(n => n.position)} 
            color="yellow" 
            lineWidth={2}
          />
        </group>
      ))}
    </group>
  );
};

const RiverComponent: React.FC<{ path: RiverPath, uniforms: any }> = ({ path, uniforms }) => {
  const geometry = useMemo(() => generateRiverGeometry(path), [path]);
  
  return (
    <mesh geometry={geometry}>
      <shaderMaterial 
        vertexShader={RiverShader.vertexShader}
        fragmentShader={RiverShader.fragmentShader}
        uniforms={uniforms}
        transparent
        depthWrite={false}
        vertexColors={true}
      />
    </mesh>
  );
};

const WaterZoneComponent: React.FC<{ zone: WaterZone, uniforms: any }> = ({ zone, uniforms }) => {
  // A simple plane for the lake/ocean
  const zoneUniforms = useMemo(() => {
    return {
      ...uniforms,
      uIsOcean: { value: 1.0 }
    };
  }, [uniforms]);

  return (
    <mesh position={[zone.position.x, zone.waterLevel, zone.position.z]} rotation={[-Math.PI / 2, 0, 0]}>
      <planeGeometry args={[zone.size.x, zone.size.z]} />
      <shaderMaterial 
        vertexShader={RiverShader.vertexShader}
        fragmentShader={RiverShader.fragmentShader}
        uniforms={zoneUniforms}
        transparent
        depthWrite={false}
      />
    </mesh>
  );
};
