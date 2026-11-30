import assert from 'node:assert/strict';
import test from 'node:test';
import {BufferGeometry,Float32BufferAttribute,Mesh} from 'three';
import {createHairMotion,makeHairSway} from '../src/hair-motion.js';

test('crown stays pinned while the side and rear locks follow and settle separately',()=>{
  const geometry=new BufferGeometry();
  geometry.setAttribute('position',new Float32BufferAttribute([0,1.7,-.03,-.09,1.35,-.06,.09,1.35,-.06],3));
  geometry.setAttribute('flowCoord',new Float32BufferAttribute([0,.1,3,0,.97,3,0,.97,11],3));
  geometry.computeVertexNormals();
  makeHairSway(geometry);
  const [left,right,back]=geometry.morphAttributes.position;
  for(const channel of [left,right,back]) assert.equal(channel.getX(0),0);
  assert.ok(left.getX(1)>left.getX(2));
  assert.ok(right.getX(2)>right.getX(1));
  assert.ok(back.getX(1)>0 && back.getX(2)>0);
  const mesh=new Mesh(geometry);
  const motion=createHairMotion(mesh);
  for(let i=0;i<24;i++)motion.update(1/90,1);
  assert.ok(mesh.morphTargetInfluences[0]>mesh.morphTargetInfluences[2]);
  for(let i=0;i<360;i++)motion.update(1/90,0);
  assert.ok(mesh.morphTargetInfluences.every(value=>Math.abs(value)<.001));
  motion.reset();
  assert.deepEqual(mesh.morphTargetInfluences,[0,0,0]);
});
