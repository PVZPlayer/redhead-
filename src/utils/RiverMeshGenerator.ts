import * as THREE from 'three';
import { RiverPath } from '../types/water';

export function generateRiverGeometry(path: RiverPath, segmentsPerNode: number = 10): THREE.BufferGeometry {
  if (path.nodes.length < 2) return new THREE.BufferGeometry();

  const curvePoints = path.nodes.map(n => n.position);
  const curve = new THREE.CatmullRomCurve3(curvePoints, path.closed);
  
  const totalSegments = (path.nodes.length - (path.closed ? 0 : 1)) * segmentsPerNode;
  const vertices: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const colors: number[] = []; // R: Speed, G: Directionality
  const indices: number[] = [];

  for (let i = 0; i <= totalSegments; i++) {
    const t = i / totalSegments;
    const point = curve.getPointAt(t);
    const tangent = curve.getTangentAt(t).normalize();
    
    // 1. Cross-Sectional Leveling Math & 2. Side-to-Side Leveling Enforcement
    // Project tangent onto horizontal plane and enforce 0 degree slope latitudinally
    const flatTangent = new THREE.Vector3(tangent.x, 0, tangent.z).normalize();
    const side = new THREE.Vector3(-flatTangent.z, 0, flatTangent.x);

    // Interpolate width and speed from nodes
    // Find which nodes we are between
    const nodeIndex = t * (path.nodes.length - (path.closed ? 0 : 1));
    const idxA = Math.floor(nodeIndex) % path.nodes.length;
    const idxB = (idxA + 1) % path.nodes.length;
    const localT = nodeIndex - Math.floor(nodeIndex);
    
    const width = THREE.MathUtils.lerp(path.nodes[idxA].width, path.nodes[idxB].width, localT);
    const speed = THREE.MathUtils.lerp(path.nodes[idxA].speed, path.nodes[idxB].speed, localT);

    // Left vertex (Projected outward horizontally, locked to center Y)
    const posL = point.clone().add(side.clone().multiplyScalar(-width / 2));
    posL.y = point.y; // Strict Y-axis lock
    vertices.push(posL.x, posL.y, posL.z);
    normals.push(0, 1, 0);
    uvs.push(0, t * totalSegments * 0.1); // Flow along V
    colors.push(speed, 1, 0, 1);

    // Right vertex (Projected outward horizontally, locked to center Y)
    const posR = point.clone().add(side.clone().multiplyScalar(width / 2));
    posR.y = point.y; // Strict Y-axis lock
    vertices.push(posR.x, posR.y, posR.z);
    normals.push(0, 1, 0);
    uvs.push(1, t * totalSegments * 0.1);
    colors.push(speed, 1, 0, 1);

    if (i < totalSegments) {
      const base = i * 2;
      indices.push(base, base + 1, base + 2);
      indices.push(base + 1, base + 3, base + 2);
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 4));
  geometry.setIndex(indices);

  return geometry;
}
