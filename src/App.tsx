/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, Suspense, useEffect } from 'react';
import { Canvas } from '@react-three/fiber';
import { Sky, Stars, Environment, PerspectiveCamera, PerformanceMonitor, BakeShadows } from '@react-three/drei';
import { Terrain } from './components/Terrain';
import { FlyControls } from './components/FlyControls';
import { ImportUI } from './components/ImportUI';
import { motion, AnimatePresence } from 'motion/react';
import { WaterNetwork } from './components/WaterNetwork/WaterNetwork';
import { RiverEditorHelper } from './components/WaterNetwork/RiverEditorHelper';
import { RiverPath, WaterZone } from './types/water';
import * as THREE from 'three';
import { useMemo } from 'react';
import { bakeSatelliteTexture } from './utils/TextureBaker';
import {
  DEFAULT_WATER_LEVEL,
  DEFAULT_HEIGHTMAP_URL,
  DEFAULT_TEXTURE_URL,
  DEFAULT_RIVERS
} from './data/defaultConfig';

export default function App() {
  // Hydration utility to ensure real THREE.Vector3 instances for Three.js functions
  const hydrateRivers = (rawRivers: any[]): RiverPath[] => {
    return rawRivers.map(r => ({
      ...r,
      nodes: r.nodes.map((n: any) => ({
        ...n,
        position: new THREE.Vector3(n.position.x, n.position.y, n.position.z)
      }))
    }));
  };

  const [heightmapUrl, setHeightmapUrl] = useState<string | null>(() => {
    // Priority 1: Check if the hardcoded default has been populated (is not null)
    if (DEFAULT_HEIGHTMAP_URL && !DEFAULT_HEIGHTMAP_URL.startsWith('blob:')) {
      return DEFAULT_HEIGHTMAP_URL;
    }
    // Priority 2: Check localStorage (but skip if it's an expired blob URL)
    const saved = localStorage.getItem('rdr2_heightmap_url');
    if (saved && !saved.startsWith('blob:')) return saved;
    
    return DEFAULT_HEIGHTMAP_URL;
  });

  const [textureUrl, setTextureUrl] = useState<string | null>(() => {
    if (DEFAULT_TEXTURE_URL && !DEFAULT_TEXTURE_URL.startsWith('blob:')) {
      return DEFAULT_TEXTURE_URL;
    }
    const saved = localStorage.getItem('rdr2_texture_url');
    if (saved && !saved.startsWith('blob:')) return saved;

    return DEFAULT_TEXTURE_URL;
  });

  const [waterLevel, setWaterLevel] = useState<number>(() => {
    const saved = localStorage.getItem('rdr2_water_level');
    // If we have a hardcoded default that isn't 0, and no saved value, use it
    if (saved === null && DEFAULT_WATER_LEVEL !== 0) return DEFAULT_WATER_LEVEL;
    return saved !== null ? parseFloat(saved) : DEFAULT_WATER_LEVEL;
  });
  
  const [dpr, setDpr] = useState<number>(1.5);
  const [debugMode, setDebugMode] = useState(false);

  const [rivers, setRivers] = useState<RiverPath[]>(() => {
    // Only use saved rivers if we don't have hardcoded ones, or if specifically told
    const saved = localStorage.getItem('rdr2_rivers');
    if (saved && DEFAULT_RIVERS.length === 0) {
      try {
        return hydrateRivers(JSON.parse(saved));
      } catch (e) {
        console.error("Failed to parse saved rivers:", e);
      }
    }
    return hydrateRivers(DEFAULT_RIVERS);
  });
  const [activeRiverId, setActiveRiverId] = useState<string | null>(null);

  const [bakedTextureUrl, setBakedTextureUrl] = useState<string | null>(null);
  const [isBaking, setIsBaking] = useState<boolean>(false);

  // Automatically bake satellite ground texture when heightmap changes
  useEffect(() => {
    if (!heightmapUrl) {
      setBakedTextureUrl(null);
      return;
    }

    setIsBaking(true);
    const img = new Image();
    img.crossOrigin = "Anonymous";
    img.onload = () => {
      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) {
        setIsBaking(false);
        return;
      }
      const size = 1024;
      canvas.width = size;
      canvas.height = size;
      ctx.drawImage(img, 0, 0, size, size);
      const heightPixels = ctx.getImageData(0, 0, size, size).data;
      
      try {
        const bakedUrl = bakeSatelliteTexture(heightPixels, size, size, waterLevel);
        setBakedTextureUrl(bakedUrl);
        // Automatically apply the baked texture as the terrain texture if the user hasn't uploaded one
        if (!textureUrl) {
          setTextureUrl(bakedUrl);
        }
      } catch (err) {
        console.error("Failed to bake satellite texture:", err);
      } finally {
        setIsBaking(false);
      }
    };
    img.src = heightmapUrl;
  }, [heightmapUrl, waterLevel]);

  // Sync state changes back to LocalStorage
  useEffect(() => {
    try {
      // Never save temporary blob URLs to persistent storage
      if (heightmapUrl && !heightmapUrl.startsWith('blob:')) {
        localStorage.setItem('rdr2_heightmap_url', heightmapUrl);
      } else if (!heightmapUrl) {
        localStorage.removeItem('rdr2_heightmap_url');
      }
    } catch (e) { console.warn("Failed to save heightmap to cache:", e); }
  }, [heightmapUrl]);

  useEffect(() => {
    try {
      // Do not cache extremely large base64 strings or temporary blob URLs
      if (textureUrl && !textureUrl.startsWith('data:image/') && !textureUrl.startsWith('blob:')) {
        localStorage.setItem('rdr2_texture_url', textureUrl);
      } else if (!textureUrl) {
        localStorage.removeItem('rdr2_texture_url');
      }
    } catch (e) { console.warn("Failed to save texture to cache:", e); }
  }, [textureUrl]);

  useEffect(() => {
    try {
      localStorage.setItem('rdr2_water_level', waterLevel.toString());
    } catch (e) { console.warn("Failed to save water level to cache:", e); }
  }, [waterLevel]);

  useEffect(() => {
    try {
      const simplifiedRivers = rivers.map(r => ({
        id: r.id,
        closed: r.closed,
        nodes: r.nodes.map(n => ({
          id: n.id,
          position: { x: n.position.x, y: n.position.y, z: n.position.z },
          width: n.width,
          speed: n.speed
        }))
      }));
      localStorage.setItem('rdr2_rivers', JSON.stringify(simplifiedRivers));
    } catch (e) { console.warn("Failed to save rivers to cache:", e); }
  }, [rivers]);

  const handleResetToDefault = () => {
    try {
      localStorage.removeItem('rdr2_heightmap_url');
      localStorage.removeItem('rdr2_texture_url');
      localStorage.removeItem('rdr2_water_level');
      localStorage.removeItem('rdr2_rivers');
    } catch (e) { console.error(e); }

    setHeightmapUrl(DEFAULT_HEIGHTMAP_URL);
    setTextureUrl(DEFAULT_TEXTURE_URL);
    setWaterLevel(DEFAULT_WATER_LEVEL);
    setRivers(hydrateRivers(DEFAULT_RIVERS));
    setBakedTextureUrl(null);
  };

  const handleLoadConfig = (config: { waterLevel: number; heightmapUrl: string | null; textureUrl: string | null; rivers: RiverPath[] }) => {
    setWaterLevel(config.waterLevel);
    setHeightmapUrl(config.heightmapUrl);
    setTextureUrl(config.textureUrl);
    setRivers(hydrateRivers(config.rivers));
  };

  const clearActiveRiver = () => setActiveRiverId(null);
  const exportData = () => {
    console.log(JSON.stringify(rivers, null, 2));
  };

  const zones: WaterZone[] = useMemo(() => [
    {
      id: 'ocean',
      position: new THREE.Vector3(0, 0, 0),
      size: new THREE.Vector3(20000, 10, 20000), // Massive ocean plane
      waterLevel: waterLevel,
      type: 'OCEAN'
    }
  ], [waterLevel]);

  // Handle keyboard shortcuts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'r') setDebugMode(prev => !prev);
      if (e.key === 'c') clearActiveRiver();
      if (e.key === 'e') exportData();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [clearActiveRiver, exportData]);

  return (
    <div className="w-full h-full relative overflow-hidden">
      <ImportUI 
        onHeightmapUpload={setHeightmapUrl} 
        onTextureUpload={setTextureUrl}
        waterLevel={waterLevel}
        onWaterLevelChange={setWaterLevel}
        bakedTextureUrl={bakedTextureUrl}
        isBaking={isBaking}
        rivers={rivers}
        heightmapUrl={heightmapUrl}
        textureUrl={textureUrl}
        onResetToDefault={handleResetToDefault}
        onLoadConfig={handleLoadConfig}
      />


      {/* Editor UI Overlay */}
      {debugMode && (
        <div className="absolute top-6 left-6 z-20 flex flex-col gap-2">
          <div className="bg-black/80 backdrop-blur-md p-4 rounded-lg border border-white/10 text-white font-mono text-xs">
            <h3 className="text-white/60 mb-2 uppercase tracking-widest text-[10px]">River Tool V1.0</h3>
            <p className="mb-1">Active: <span className="text-yellow-400">Node Placement Mode</span></p>
            <ul className="text-white/40 space-y-1">
              <li>• Click on Terrain: <span className="text-white/80">Add Node</span></li>
              <li>• Press [C]: <span className="text-white/80">Close/Next River</span></li>
              <li>• Press [E]: <span className="text-white/80">Export Data</span></li>
              <li>• Press [R]: <span className="text-white/80">Toggle Gizmos</span></li>
            </ul>
          </div>
        </div>
      )}

      <div className="absolute bottom-6 right-6 z-10 text-right pointer-events-none">
        <p className="text-white/40 text-[10px] font-mono uppercase tracking-[0.2em]">Scale: 29 sq miles</p>
        <p className="text-white/20 text-[8px] font-mono mt-1 italic">Click to focus / ESC to exit fly mode</p>
      </div>

      <Canvas shadows dpr={dpr}>
        <PerformanceMonitor onIncline={() => setDpr(2)} onDecline={() => setDpr(1)} />
        <PerspectiveCamera makeDefault position={[0, 400, 2000]} far={20000} />
        
        <Suspense fallback={null}>
          <Sky 
            distance={450000} 
            sunPosition={[100, 20, 100]} 
            inclination={0} 
            azimuth={0.25} 
          />
          <Stars radius={100} depth={50} count={5000} factor={4} saturation={0} fade speed={1} />
          
          <ambientLight intensity={0.5} />
          <directionalLight
            position={[100, 100, 100]}
            intensity={1.5}
            castShadow
            shadow-mapSize={[2048, 2048]}
            shadow-camera-far={15000}
            shadow-camera-left={-5000}
            shadow-camera-right={5000}
            shadow-camera-top={5000}
            shadow-camera-bottom={-5000}
            shadow-bias={-0.0001}
          />

          <Terrain 
            heightmapUrl={heightmapUrl} 
            textureUrl={textureUrl} 
            waterLevel={waterLevel}
          />

          <WaterNetwork rivers={rivers} zones={zones} debug={debugMode} />
          <RiverEditorHelper 
            debugMode={debugMode} 
            rivers={rivers} 
            setRivers={setRivers} 
            activeRiverId={activeRiverId} 
            setActiveRiverId={setActiveRiverId} 
          />
          
          <fog attach="fog" args={['#1a1a1a', 3000, 12000]} />
          
          <FlyControls />
          <Environment preset="night" />
          <BakeShadows />
        </Suspense>
      </Canvas>

      <AnimatePresence>
        {!heightmapUrl && (
          <motion.div 
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="absolute inset-0 flex items-center justify-center pointer-events-none bg-black/40 backdrop-blur-sm"
          >
            <div className="text-center px-6">
              <h2 className="text-white/90 text-2xl font-light tracking-tight mb-2">Ready for Exploration</h2>
              <p className="text-white/40 text-sm max-w-xs mx-auto">Upload a heightmap to generate the world terrain and start your journey.</p>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
