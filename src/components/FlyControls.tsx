/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { PointerLockControls } from '@react-three/drei';
import * as THREE from 'three';
import { MovementState } from '../types';

export function FlyControls() {
  const { camera } = useThree();
  const movement = useRef<MovementState>({
    forward: false,
    backward: false,
    left: false,
    right: false,
    up: false,
    down: false,
    sprint: false,
  });

  const speed = 250; // Base speed (m/s)
  const sprintMultiplier = 4;
  const velocity = useRef(new THREE.Vector3());

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      switch (e.code) {
        case 'KeyW': movement.current.forward = true; break;
        case 'KeyS': movement.current.backward = true; break;
        case 'KeyA': movement.current.left = true; break;
        case 'KeyD': movement.current.right = true; break;
        case 'Space': movement.current.up = true; break;
        case 'KeyC': movement.current.down = true; break;
        case 'ShiftLeft': movement.current.sprint = true; break;
      }
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      switch (e.code) {
        case 'KeyW': movement.current.forward = false; break;
        case 'KeyS': movement.current.backward = false; break;
        case 'KeyA': movement.current.left = false; break;
        case 'KeyD': movement.current.right = false; break;
        case 'Space': movement.current.up = false; break;
        case 'KeyC': movement.current.down = false; break;
        case 'ShiftLeft': movement.current.sprint = false; break;
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
    };
  }, []);

  useFrame((state, delta) => {
    const move = movement.current;
    const dir = new THREE.Vector3();
    const side = new THREE.Vector3();
    
    camera.getWorldDirection(dir);
    side.crossVectors(camera.up, dir).normalize();
    
    let currentSpeed = speed * delta;
    if (move.sprint) currentSpeed *= sprintMultiplier;
    
    if (move.forward) camera.position.addScaledVector(dir, currentSpeed);
    if (move.backward) camera.position.addScaledVector(dir, -currentSpeed);
    if (move.left) camera.position.addScaledVector(side, currentSpeed);
    if (move.right) camera.position.addScaledVector(side, -currentSpeed);
    if (move.up) camera.position.y += currentSpeed;
    if (move.down) camera.position.y -= currentSpeed;
  });

  return <PointerLockControls />;
}
