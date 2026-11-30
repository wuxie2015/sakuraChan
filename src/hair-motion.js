import * as THREE from 'three';

const {clamp,smoothstep} = THREE.MathUtils;
const channels = [
  {name:'left', stiffness:41, drag:8.4},
  {name:'right', stiffness:32, drag:7.4},
  {name:'back', stiffness:23, drag:6.4},
];

// The roots and ribbons share the rigid head transform. The curved ends
// release into three separate flex fields, evaluated in the posed mesh space.
export function makeHairSway(geometry) {
  const rest=geometry.attributes.position;
  const flow=geometry.attributes.flowCoord;
  const bent=geometry.clone();
  const displaced=bent.attributes.position;
  bent.computeVertexNormals();
  const geometricNormals=bent.attributes.normal.array.slice();

  geometry.morphTargetsRelative=true;
  geometry.morphAttributes.position=[];
  geometry.morphAttributes.normal=[];
  for(const {name} of channels){
    const offsets=new Float32Array(rest.count*3);
    for(let i=0;i<rest.count;i++){
      const x=rest.getX(i),y=rest.getY(i),z=rest.getZ(i);
      const strand=flow.getZ(i), t=flow.getY(i);
      let weight=0;
      if(strand>=40 || (strand>0 && strand<20)){
        const fringe=strand>=40 && z>.035;
        const height=fringe?1.55:1.57;
        const release=(1-smoothstep(y,1.345,height))
          *smoothstep(t,fringe?.45:.55,1);
        const left=1-smoothstep(x,-.060,.031);
        const right=smoothstep(x,-.031,.060);
        const division=name==='left'?left*(strand>=40?1:.64)
          :name==='right'?right*(strand>=40?1:.64):strand<20?1-.56*Math.abs(x)/.17:0;
        weight=release*division;
      }
      const drift=.89+.11*Math.sin(strand*2.31);
      const dx=.038*weight*drift;
      const dz=weight*(name==='back'?.020:.010)*Math.tanh(16*x);
      const dy=weight*(name==='back'?.005:.003)*Math.sin(strand*1.24);
      offsets.set([dx,dy,dz],i*3);
      displaced.setXYZ(i,x+dx,y+dy,z+dz);
    }
    bent.computeVertexNormals();
    const normals=bent.attributes.normal.array.map((value,i)=>value-geometricNormals[i]);
    const target=new THREE.BufferAttribute(offsets,3);
    target.name=name;
    geometry.morphAttributes.position.push(target);
    geometry.morphAttributes.normal.push(new THREE.BufferAttribute(normals,3));
  }
  bent.dispose();
}

export function createHairMotion(mesh) {
  const bindings=channels.map(channel=>({
    ...channel, index:mesh.morphTargetDictionary[channel.name], bend:0, velocity:0,
  }));
  return {
    reset() {
      for(const state of bindings) {
        state.bend=state.velocity=0;
        mesh.morphTargetInfluences[state.index]=0;
      }
    },
    update(dt, force) {
      // Integrate in small steps so a dropped frame cannot kick the tips.
      while(dt>0){
        const step=Math.min(dt,1/120);
        for(const state of bindings){
          const gain=state.name==='back'?.80:state.name==='left'?1:.92;
          const target=clamp(force*gain,-1,1);
          state.velocity+=(state.stiffness*(target-state.bend)-state.drag*state.velocity)*step;
          state.bend+=state.velocity*step;
          mesh.morphTargetInfluences[state.index]=clamp(state.bend,-1,1);
        }
        dt-=step;
      }
    },
  };
}
