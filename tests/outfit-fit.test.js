import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import * as THREE from 'three';
import {fitLegSurface,waistDrop} from '../src/proportions.js';
import {skirtGeometry} from '../src/skirt.js';

test('posed hips and resting hosiery fit inside the skirt above its turned hem',()=>{
  const legs=JSON.parse(readFileSync(new URL('../public/models/stockings.json',import.meta.url)));
  fitLegSurface(legs);
  const skirt=skirtGeometry(),p=skirt.attributes.position,idx=skirt.index.array;
  const bands=new Map();
  for(let i=0;i<idx.length;i+=3){
    const tri=[idx[i],idx[i+1],idx[i+2]],levels=tri.map(j=>Math.floor(p.getY(j)*100));
    for(let h=Math.min(...levels);h<=Math.max(...levels);h++){
      if(!bands.has(h))bands.set(h,[]);
      bands.get(h).push(...tri);
    }
  }
  const material=new THREE.MeshBasicMaterial({side:THREE.DoubleSide});
  const meshes=new Map();
  for(const [h,indices] of bands){
    const geometry=new THREE.BufferGeometry();
    geometry.setAttribute('position',p);geometry.setIndex(indices);
    meshes.set(h,new THREE.Mesh(geometry,material));
  }
  const ray=new THREE.Raycaster(),dir=new THREE.Vector3();
  let checked=0,minClearance=Infinity;
  for(let i=0;i<legs.positions.length;i+=3){
    const x=legs.positions[i],y=legs.positions[i+1]+waistDrop,z=legs.positions[i+2];
    if(y<.697||y>=1.15)continue;
    const radius=dir.set(x,0,z).length();
    ray.set(new THREE.Vector3(0,y,0),dir.normalize());
    const hit=ray.intersectObject(meshes.get(Math.floor(y*100)))[0];
    assert.ok(hit,'skirt must wrap every hip section');
    minClearance=Math.min(minClearance,hit.distance-radius);checked++;
  }
  assert.ok(checked>5000);
  assert.ok(minClearance>.0013,`stocking clearance: ${minClearance}`);
});
