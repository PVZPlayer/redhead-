import React, { useCallback, useEffect } from 'react';
import { useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { RiverPath, RiverNode } from '../../types/water';

interface RiverEditorHelperProps {
  debugMode: boolean;
  rivers: RiverPath[];
  setRivers: React.Dispatch<React.SetStateAction<RiverPath[]>>;
  activeRiverId: string | null;
  setActiveRiverId: React.Dispatch<React.SetStateAction<string | null>>;
}

export const RiverEditorHelper: React.FC<RiverEditorHelperProps> = ({
  debugMode,
  rivers,
  setRivers,
  activeRiverId,
  setActiveRiverId
}) => {
  const { raycaster, camera, scene, gl } = useThree();

  const addNodeToActiveRiver = useCallback((position: THREE.Vector3) => {
    if (!activeRiverId) {
      const newId = `river-${Date.now()}`;
      const newNode: RiverNode = {
        id: `node-${Date.now()}`,
        position: position.clone(),
        width: 40,
        speed: 1.0
      };
      setRivers(prev => [...prev, { id: newId, nodes: [newNode], closed: false }]);
      setActiveRiverId(newId);
    } else {
      setRivers(prev => prev.map(r => {
        if (r.id === activeRiverId) {
          return {
            ...r,
            nodes: [...r.nodes, {
              id: `node-${Date.now()}`,
              position: position.clone(),
              width: 40,
              speed: 1.0
            }]
          };
        }
        return r;
      }));
    }
  }, [activeRiverId, setRivers, setActiveRiverId]);

  useEffect(() => {
    if (!debugMode) return;

    const handlePointerDown = (e: PointerEvent) => {
      if (e.button !== 0) return; // Only left click
      
      const rect = gl.domElement.getBoundingClientRect();
      const x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      const y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      
      raycaster.setFromCamera(new THREE.Vector2(x, y), camera);

      const terrain = scene.getObjectByName('TerrainMesh');
      if (!terrain) return;

      const intersects = raycaster.intersectObject(terrain, true);
      
      if (intersects.length > 0) {
        addNodeToActiveRiver(intersects[0].point);
      }
    };

    gl.domElement.addEventListener('pointerdown', handlePointerDown);
    return () => {
      gl.domElement.removeEventListener('pointerdown', handlePointerDown);
    };
  }, [debugMode, raycaster, camera, scene, gl.domElement, addNodeToActiveRiver]);

  return null;
};
