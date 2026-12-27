import type { RapierRigidBody } from '@react-three/rapier';
import type * as THREE from 'three';

/**
 * Non-reactive registries linking Rapier physics bodies and raycastable Three.js
 * objects to the headless simulation loop without triggering React re-renders
 * or per-frame `scene.traverse()` calls.
 */
export class BodyRegistry {
  private readonly bodies = new Map<string, RapierRigidBody>();
  private readonly fuelMeshes = new Map<string, THREE.Object3D>();
  private readonly placeableSurfaces = new Set<THREE.Object3D>();
  private terrainRoot: THREE.Object3D | null = null;

  setTerrainRoot(obj: THREE.Object3D | null): void {
    this.terrainRoot = obj;
  }

  getTerrainRoot(): THREE.Object3D | null {
    return this.terrainRoot;
  }

  registerBody(fuelId: string, body: RapierRigidBody): void {
    this.bodies.set(fuelId, body);
  }

  unregisterBody(fuelId: string): void {
    this.bodies.delete(fuelId);
  }

  getBody(fuelId: string): RapierRigidBody | undefined {
    return this.bodies.get(fuelId);
  }

  getAllBodies(): ReadonlyMap<string, RapierRigidBody> {
    return this.bodies;
  }

  registerFuelMesh(fuelId: string, obj: THREE.Object3D): void {
    this.fuelMeshes.set(fuelId, obj);
  }

  unregisterFuelMesh(fuelId: string): void {
    this.fuelMeshes.delete(fuelId);
  }

  getFuelMesh(fuelId: string): THREE.Object3D | undefined {
    return this.fuelMeshes.get(fuelId);
  }

  getAllFuelMeshes(): THREE.Object3D[] {
    return Array.from(this.fuelMeshes.values());
  }

  registerPlaceableSurface(obj: THREE.Object3D): void {
    this.placeableSurfaces.add(obj);
  }

  unregisterPlaceableSurface(obj: THREE.Object3D): void {
    this.placeableSurfaces.delete(obj);
  }

  getPlaceableSurfaces(): ReadonlySet<THREE.Object3D> {
    return this.placeableSurfaces;
  }

  clear(): void {
    this.bodies.clear();
    this.fuelMeshes.clear();
    this.placeableSurfaces.clear();
    this.terrainRoot = null;
  }
}

export const bodyRegistry = new BodyRegistry();
