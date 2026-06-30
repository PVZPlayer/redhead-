import * as THREE from 'three';

export interface RiverNode {
  id: string;
  position: THREE.Vector3;
  width: number;
  speed: number;
}

export interface RiverPath {
  id: string;
  nodes: RiverNode[];
  closed: boolean;
}

export interface WaterZone {
  id: string;
  position: THREE.Vector3;
  size: THREE.Vector3; // Bounding box
  waterLevel: number;
  type: 'LAKE' | 'OCEAN';
}

export interface WaterNetworkState {
  rivers: RiverPath[];
  zones: WaterZone[];
}
