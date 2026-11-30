import * as THREE from 'three';

const {clamp, lerp, smoothstep} = THREE.MathUtils;
const lipOpening = [.30,.55,.85,1,1,.72,-.64,-1,-1,-.80,-.54,-.34];

export function closedLidHeight({inner,outer}, phase) {
  const t = clamp(phase,0,1);
  return lerp(inner.y,outer.y,t)-.002-.0017*Math.sin(Math.PI*t);
}

function addTarget(mesh, name, deform, write = false) {
  const geometry = mesh.geometry;
  const rest = geometry.attributes.position;
  const offsets = new Float32Array(rest.count * 3);
  for (let i = 0; i < rest.count; i++) {
    const x=rest.getX(i), y=rest.getY(i), z=rest.getZ(i);
    if(write) deform(x,y,z,i,offsets);
    else offsets[i * 3 + 1] = deform(x,y,z,i);
  }
  const target = new THREE.BufferAttribute(offsets, 3);
  target.name = name;
  geometry.morphTargetsRelative = true;
  (geometry.morphAttributes.position ??= []).push(target);
}

export function prepareFacialMotion(head, {eyes, mouthColumns, mouthRows}) {
  const facialMeshes = head.children.filter(mesh => mesh.isMesh && (
    ['head-Face', 'head-Eye', 'head-Eyewhite', 'soft-eyebrow'].includes(mesh.name)
    || /eyelid|upper-lash|upper-lid-volume|canthus/.test(mesh.name)
  ));
  const openEyeMeshes = facialMeshes.filter(mesh=>!['head-Face','soft-eyebrow'].includes(mesh.name));
  const closedLids = head.children.filter(mesh=>mesh.name==='closed-lid-line');
  function closeLid(x, y, z) {
    const eye = eyes.find(({inner}) => Math.sign(inner.x) === Math.sign(x));
    if (!eye) return 0;
    const span = eye.outer.x - eye.inner.x;
    const side = (x - eye.inner.x) / span;
    const line = closedLidHeight(eye,side);
    const dx = Math.max(0,-side,side-1) * Math.abs(span);
    const dy = y - line;
    const influence = (1-smoothstep(dx,.003,.015))
      * (1-smoothstep(Math.abs(dy),.017,.029)) * smoothstep(z,.016,.037);
    return -dy * influence;
  }
  for (const mesh of facialMeshes) {
    if (mesh.name === 'soft-eyebrow') {
      addTarget(mesh,'brow',(x)=>.0032*(1-smoothstep(Math.abs(x),.026,.065)));
    } else {
      addTarget(mesh,'blink',closeLid);
    }
  }

  const lips = head.getObjectByName('soft-closed-lips');
  if (lips && mouthColumns.length) {
    const left = mouthColumns[0].x, right = mouthColumns.at(-1).x;
    const face = head.getObjectByName('head-Face');
    addTarget(lips,'open',(_x,_y,_z,i)=>{
      const weight = lipOpening[i % mouthRows];
      return (weight > 0 ? .0015 : .0042) * weight * mouthColumns[Math.floor(i/mouthRows)].fullness;
    });
    addTarget(lips,'smile',(_x,_y,_z,i)=>{
      const {corner} = mouthColumns[Math.floor(i/mouthRows)];
      return .0025 * smoothstep(corner,.18,.9);
    });
    addTarget(face,'open',(x,y,z)=>{
      const u=clamp((x-left)/(right-left),0,1);
      const seam=mouthColumns[Math.round(u*(mouthColumns.length-1))].y;
      const dy=y-seam;
      const mask=Math.sin(Math.PI*u)**.8 * (1-smoothstep(Math.abs(dy),.004,.019)) * smoothstep(z,.042,.061);
      return Math.tanh(dy/.0018) * (dy > 0 ? .0012 : .0040) * mask;
    });
    addTarget(face,'smile',(x,y,z)=>{
      const column=mouthColumns[Math.round(clamp((x-left)/(right-left),0,1)*(mouthColumns.length-1))];
      const mask=(1-smoothstep(Math.abs(x),Math.max(-left,right),.029))
        *(1-smoothstep(Math.abs(y-column.y),.002,.014))*smoothstep(z,.043,.061);
      return .0025 * smoothstep(column.corner,.18,.9) * mask;
    });
    // Move the surrounding muzzle with the lip rim so the lip patch and
    // face remain joined in profile when the mouth rounds or spreads.
    const center=(left+right)/2, halfWidth=(right-left)/2;
    for(const mesh of [lips,face]) {
      for(const [name,width,depth] of [['round',-.32,.0027],['spread',.27,-.00045]]) {
        addTarget(mesh,name,(x,y,z,i,offsets)=>{
          const lateral=x-center;
          const u=clamp((x-left)/(right-left),0,1);
          const column=mouthColumns[Math.round(u*(mouthColumns.length-1))];
          const mask=mesh===lips?1:(1-smoothstep(Math.abs(lateral),halfWidth,.028))
            *(1-smoothstep(Math.abs(y-column.y),.003,.017))*smoothstep(z,.040,.057);
          offsets[i*3]=lateral*width*mask;
          offsets[i*3+2]=depth*mask*(1-.37*Math.abs(u*2-1));
        },true);
      }
    }
    facialMeshes.push(lips);
  }

  const bindings=facialMeshes.map(mesh=>{
    mesh.updateMorphTargets();
    return [mesh.morphTargetInfluences,Object.entries(mesh.morphTargetDictionary)];
  });
  return weights => {
    // At full contact the lashes lie along the closed crease, and the
    // cornea and rims are occluded behind it.
    const closed = weights.blink > .91 && closedLids.length === eyes.length;
    for (const mesh of closedLids) mesh.visible = closed;
    for (const mesh of openEyeMeshes) mesh.visible = !closed;
    for (const [influences,targets] of bindings) {
      for (const [name,index] of targets) influences[index] = weights[name] ?? 0;
    }
  };
}
