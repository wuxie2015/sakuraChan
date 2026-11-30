import * as THREE from 'three';

// Keep an upright, graceful posture (eliminating forward-head slouch).
export const headRestRotation = new THREE.Quaternion().setFromEuler(new THREE.Euler(-.006,-.042,-.032));
const pivot = new THREE.Vector3(0,1.482,-.016);
export function poseHeadGeometry(geometry, groupHeight=0) {
  const positions=geometry.attributes.position, normals=geometry.attributes.normal;
  const targets=geometry.morphAttributes.position ?? [];
  const p=new THREE.Vector3(), n=new THREE.Vector3(), rotation=new THREE.Quaternion();
  for(let i=0;i<positions.count;i++){
    p.fromBufferAttribute(positions,i);
    p.y+=groupHeight;
    const weight=THREE.MathUtils.smoothstep(p.y,1.465,1.526);
    rotation.identity().slerp(headRestRotation,weight);
    p.sub(pivot).applyQuaternion(rotation).add(pivot);
    positions.setXYZ(i,p.x,p.y-groupHeight,p.z);
    for(const target of targets){
      n.fromBufferAttribute(target,i).applyQuaternion(rotation);
      target.setXYZ(i,n.x,n.y,n.z);
    }
    if(normals){
      n.fromBufferAttribute(normals,i).applyQuaternion(rotation);
      normals.setXYZ(i,n.x,n.y,n.z);
    }
  }
  geometry.computeBoundingSphere();
}
