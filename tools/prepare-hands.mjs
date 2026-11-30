import {wristFrame} from '../src/garment-geometry.js';
import fs from 'node:fs/promises';
import {gunzipSync} from 'node:zlib';
import * as THREE from 'three';
import {MMDParser} from 'three/addons/libs/mmdparser.module.js';

const bytes=gunzipSync(await fs.readFile(new URL('../.local-assets/Rio_Uniform_Free_v1.0.pmx.gz',import.meta.url)));
const data=new MMDParser.Parser().parsePmx(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength),true);
const root=new THREE.Group(),bones=data.bones.map(()=>new THREE.Bone());
for(let i=0;i<bones.length;i++){
  const source=data.bones[i],bone=bones[i];bone.name=source.name;
  bone.position.fromArray(source.position);
  if(source.parentIndex>=0){bone.position.sub(new THREE.Vector3().fromArray(data.bones[source.parentIndex].position));bones[source.parentIndex].add(bone);}else root.add(bone);
  const finger=source.name.match(/^([左右])(人指|中指|薬指|小指)([１２３])$/);
  if(finger){
    const sign=finger[1]==='左'?1:-1;
    // The authored knuckles span the Z axis. Flex toward the palm with
    // progressively greater curl toward the little finger.
    const flex=sign>0
      ? {人指:[4,11,6],中指:[6,16,9],薬指:[10,20,12],小指:[14,19,13]}
      : {人指:[5,12,8],中指:[8,15,8],薬指:[12,20,12],小指:[15,20,10]};
    const joint='１２３'.indexOf(finger[3]);
    bone.rotation.z=-sign*THREE.MathUtils.degToRad(flex[finger[2]][joint]);
    if(joint===0){
      const fan=sign>0?{人指:2,中指:1,薬指:-8,小指:-13}:{人指:6,中指:-1,薬指:-10,小指:-17};
      bone.rotation.y=sign*THREE.MathUtils.degToRad(fan[finger[2]]);
    }
  }
  const thumb=source.name.match(/^([左右])親指([０１２])$/);
  if(thumb){
    const sign=thumb[1]==='左'?1:-1, joint='０１２'.indexOf(thumb[2]);
    bone.rotation.z=-sign*THREE.MathUtils.degToRad((sign>0?[5,8,8]:[6,7,10])[joint]);
    bone.rotation.y=sign*THREE.MathUtils.degToRad([3,-4,0][joint]);
  }
}
root.updateMatrixWorld(true);
const skinMatrices=bones.map((bone,i)=>bone.matrixWorld.clone().multiply(new THREE.Matrix4().makeTranslation(...data.bones[i].position.map(v=>-v))));
let start=0;const bodyFaces=[];
for(const material of data.materials){if(material.name==='Body')bodyFaces.push(...data.faces.slice(start,start+material.faceCount));start+=material.faceCount;}
const result=[];
for(const sign of [-1,1]){
  const side=sign>0?'左':'右',wrist=data.bones.find(b=>b.name===`${side}手首`).position;
  const direction=new THREE.Vector3(sign*(sign>0?.34:.28),-.935,sign>0?.13:.15).normalize();
  const fingerTip=data.bones.find(b=>b.name===`${side}中指end`).position;
  const restDirection=new THREE.Vector3().fromArray(fingerTip).sub(new THREE.Vector3().fromArray(wrist)).normalize();
  const rotation=new THREE.Quaternion().setFromUnitVectors(restDirection,direction);
  const knuckle=name=>new THREE.Vector3().fromArray(data.bones.find(b=>b.name===side+name).position);
  const across=knuckle('人指１').sub(knuckle('小指１')).applyQuaternion(rotation).projectOnPlane(direction).normalize();
  const desiredAcross=new THREE.Vector3(-sign*.56,0,.83).projectOnPlane(direction).normalize();
  const twist=Math.atan2(direction.dot(across.clone().cross(desiredAcross)),across.dot(desiredAcross));
  rotation.premultiply(new THREE.Quaternion().setFromAxisAngle(direction,twist));
  // Sculpt the hand before posing. Landmarks follow the PMX joints, so
  // the knuckle domes, palmar pads and tendons move with their own digits.
  const wristPoint=new THREE.Vector3().fromArray(wrist);
  const fingerAxis=knuckle('中指１').sub(wristPoint).normalize();
  const transverse=knuckle('人指１').sub(knuckle('小指１')).projectOnPlane(fingerAxis).normalize();
  const dorsal=transverse.clone().cross(fingerAxis).normalize().multiplyScalar(sign);
  const landmarks=[];
  function feature(center,length,width,height,palmar=false) {
    landmarks.push({center,length,width,height,palmar});
  }
  for(const digit of ['人指','中指','薬指','小指']){
    const base=knuckle(digit+'１');
    feature(base,.192,.105,.043);
    feature(base.clone().lerp(wristPoint,.36),.27,.066,.014);
    for(const joint of ['２','３']){
      const point=knuckle(digit+joint);
      feature(point,.143,.084,.012);
      feature(point.clone().addScaledVector(fingerAxis,-.076),.070,.062,-.003);
      feature(point.clone().addScaledVector(fingerAxis,.142),.144,.073,.009,true);
    }
  }
  // The dorsal interosseous valleys are triangular: deepest at the web
  // and shallow toward the wrist. Preserve the convex metacarpals between.
  const webSpaces=[];
  for(const [a,b] of [['人指','中指'],['中指','薬指'],['薬指','小指']]){
    const web=knuckle(a+'１').lerp(knuckle(b+'１'),.50);
    webSpaces.push({center:web,length:.195,width:.075,strength:.19});
    feature(web,.185,.070,-.034);
  }
  const thumbRoot=knuckle('親指１');
  webSpaces.push({center:thumbRoot.clone().lerp(knuckle('人指１'),.59),length:.245,width:.090,strength:.13});
  feature(thumbRoot.clone().lerp(wristPoint,.28),.35,.21,.127,true);
  feature(thumbRoot.clone().lerp(knuckle('人指１'),.54),.19,.17,.050);
  feature(knuckle('小指１').lerp(wristPoint,.47),.30,.16,.064,true);
  feature(knuckle('中指１').lerp(wristPoint,.53),.28,.18,-.020,true);
  const tips=['親指','人指','中指','薬指','小指'].map((digit,i)=>{
    const start=knuckle(digit+(i===0?'２':'３')),end=knuckle(digit+'end');
    const axis=end.clone().sub(start),length=axis.length();axis.normalize();
    const width=transverse.clone().projectOnPlane(axis).normalize();
    const back=dorsal.clone().projectOnPlane(axis).projectOnPlane(width).normalize();
    return {start,axis,length,width,back,radius:[.107,.095,.102,.091,.080][i]};
  });
  const delta=new THREE.Vector3();
  function sculpt(vertex){
    const point=new THREE.Vector3().fromArray(vertex.position);
    const normal=new THREE.Vector3().fromArray(vertex.normal);
    const facing=normal.dot(dorsal);
    let displacement=0, warmth=0, occlusion=0;
    for(const f of landmarks){
      delta.copy(point).sub(f.center);
      const u=delta.dot(fingerAxis)/f.length,v=delta.dot(transverse)/f.width;
      const weight=THREE.MathUtils.smoothstep(f.palmar?-facing:facing,.02,.8);
      const influence=Math.exp(-u*u-v*v)*weight;
      displacement+=(f.palmar?-1:1)*f.height*influence;
      if(f.height>.025)warmth+=influence*(f.palmar?.030:.042);
      if(f.height<0)occlusion+=influence*.038;
    }
    for(const web of webSpaces){
      delta.copy(point).sub(web.center);
      const u=delta.dot(fingerAxis)/web.length,v=delta.dot(transverse)/web.width;
      occlusion+=web.strength*Math.exp(-u*u-v*v)*THREE.MathUtils.smoothstep(facing,-.28,.64);
    }
    point.addScaledVector(dorsal,displacement);
    // Shape the pulp and lateral walls in each distal phalanx's own frame.
    // Keep both the nail plate and the bed on one smooth, rounded fingertip.
    for(const tip of tips){
      delta.copy(point).sub(tip.start);
      const t=delta.dot(tip.axis)/tip.length;
      if(t<-.3||t>1.38)continue;
      const lateral=delta.dot(tip.width),depth=delta.dot(tip.back);
      const distance=(lateral*lateral+depth*depth)/(tip.radius*tip.radius);
      const influence=Math.exp(-.72*distance*distance);
      const tipMask=THREE.MathUtils.smoothstep(t,.34,.81)*influence;
      const sideTaper=.064*THREE.MathUtils.smoothstep(t,.55,1.10);
      point.addScaledVector(tip.width,-lateral*sideTaper*tipMask);
      // Round the end across both the width and the thickness. Restrict
      // the curvature to the distal end so the joint and nail bed stay full.
      const cap=THREE.MathUtils.smoothstep(t,.63,1.04);
      const corner=THREE.MathUtils.clamp(.65*(lateral/tip.radius)**2+.90*(depth/tip.radius)**2,0,1);
      point.addScaledVector(tip.axis,-tipMask*(.125*cap*corner+.014*cap));
      const pulp=.045*Math.exp(-(((t-.80)/.31)**2))*influence;
      point.addScaledVector(tip.back,-pulp*THREE.MathUtils.smoothstep(-normal.dot(tip.back),.02,.78));
      warmth+=.075*tipMask;
    }
    return {point,color:[1-.63*occlusion,1-warmth-occlusion,1-.79*warmth-.90*occlusion]};
  }
  const target=wristFrame(sign).wrist;
  const positions=[],colors=[],indices=[],map=new Map();
  for(const face of bodyFaces){
    if(!face.indices.every(i=>data.vertices[i].position[0]*sign>Math.abs(wrist[0])-.12))continue;
    for(const index of face.indices){
      if(!map.has(index)){
        map.set(index,map.size);const vertex=data.vertices[index],p=new THREE.Vector3(),{point:rest,color}=sculpt(vertex);
        colors.push(...color.map(c=>Math.round(255*Math.max(0,Math.min(1,c)))));
        for(let j=0;j<vertex.skinIndices.length;j++)p.addScaledVector(rest.clone().applyMatrix4(skinMatrices[vertex.skinIndices[j]]),vertex.skinWeights[j]);
        p.sub(new THREE.Vector3().fromArray(wrist)).multiplyScalar(.075*.79).applyQuaternion(rotation).add(target);positions.push(...p);
      }
      indices.push(map.get(index));
    }
  }
  // The authored nail plates are separate connected shells at the fingertips.
  // Keep their triangles in a second primitive so the viewer can shade keratin.
  const parent=Array.from({length:map.size},(_,i)=>i);
  function root(i){while(parent[i]!==i)i=parent[i]=parent[parent[i]];return i;}
  for(let i=0;i<indices.length;i+=3){
    const a=root(indices[i]);parent[root(indices[i+1])]=a;parent[root(indices[i+2])]=a;
  }
  const counts=new Map();
  for(let i=0;i<map.size;i++){const k=root(i);counts.set(k,(counts.get(k)||0)+1);}
  const skinIndices=[],nailIndices=[];
  for(let f=0;f<indices.length;f+=3){
    const i=indices[f];
    const distal=positions[3*i+1]<target.y-.025;
    const dest=counts.get(root(i))<300 && distal?nailIndices:skinIndices;
    dest.push(i,indices[f+1],indices[f+2]);
  }
  // Parametrize each authored nail shell in the fingertip frame. Some plates
  // use several connected components, so measure them together by digit.
  const nailVertices=new Set(nailIndices);
  const nailUV=new Uint8Array(map.size*2);
  const plates=tips.map(()=>({points:[],loU:Infinity,hiU:-Infinity,loV:Infinity,hiV:-Infinity}));
  for(const [sourceIndex,targetIndex] of map){
    if(!nailVertices.has(targetIndex))continue;
    const source=new THREE.Vector3().fromArray(data.vertices[sourceIndex].position);
    let nearest=0,minDistance=Infinity;
    for(let i=0;i<tips.length;i++){
      const tip=tips[i];
      delta.copy(source).sub(tip.start).addScaledVector(tip.axis,-tip.length*.78);
      if(delta.lengthSq()<minDistance){nearest=i;minDistance=delta.lengthSq();}
    }
    const tip=tips[nearest], plate=plates[nearest];
    delta.copy(source).sub(tip.start);
    const u=delta.dot(tip.width),v=delta.dot(tip.axis);
    plate.points.push([targetIndex,u,v]);
    plate.loU=Math.min(plate.loU,u);plate.hiU=Math.max(plate.hiU,u);
    plate.loV=Math.min(plate.loV,v);plate.hiV=Math.max(plate.hiV,v);
  }
  for(const [digit,plate] of plates.entries())for(const [index,u,v] of plate.points){
    nailUV[index*2]=Math.round(255*(u-plate.loU)/Math.max(1e-6,plate.hiU-plate.loU));
    const lengthFraction=(v-plate.loV)/Math.max(1e-6,plate.hiV-plate.loV);
    nailUV[index*2+1]=Math.round(255*lengthFraction);
    // Set the nail's free edge back into the rounded pulp by a small
    // amount. Move along the posed fingertip axis to retain the nail bed.
    const sideDigit=['親指','人指','中指','薬指','小指'][digit];
    const joint=data.bones.findIndex(b=>b.name===side+sideDigit+(digit===0?'２':'３'));
    const axis=tips[digit].axis.clone().transformDirection(skinMatrices[joint]).applyQuaternion(rotation);
    const setback=.00108*THREE.MathUtils.smoothstep(lengthFraction,.26,1);
    positions[index*3]-=axis.x*setback;
    positions[index*3+1]-=axis.y*setback;
    positions[index*3+2]-=axis.z*setback;
  }
  result.push({name:sign>0?'left-hand':'right-hand',positions,colors,nailUV:[...nailUV],indices:skinIndices.concat(nailIndices),nailStart:skinIndices.length});
}
// The neck is continuous artist geometry, not a capped primitive cylinder.
const positions=[],indices=[],map=new Map();
for(const face of bodyFaces){
  if(!face.indices.every(i=>data.vertices[i].position[1]>18.45&&Math.abs(data.vertices[i].position[0])<1.8))continue;
  for(const index of face.indices){if(!map.has(index)){map.set(index,map.size);const p=data.vertices[index].position;let y=p[1]*.075+.00467018,z=p[2]*.075;const blend=THREE.MathUtils.smoothstep(y,1.475,1.518);y+=.021*blend;z+=.016*blend+.032*(1-blend);positions.push(p[0]*.075,y,z);}indices.push(map.get(index));}
}
result.push({name:'neck-shoulder-skin',positions,indices});
await fs.writeFile(new URL('../public/models/hands.json',import.meta.url),JSON.stringify({source:'MissQing / Rio free model Body mesh; posed local hands and neck',parts:result}));
console.log(result.map(p=>({name:p.name,vertices:p.positions.length/3,faces:p.indices.length/3})));
