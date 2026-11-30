import * as THREE from 'three';
import {fittedHeight, fitLegSurface} from './proportions.js';
import {applyWrapDiffuse, fabricWeaveBump, leatherMaps, outlinedMesh} from './toon.js';

export const sockTop = fittedHeight(.402);
const cuffHeight = .019;
const footAxis = .047;
const {smoothstep, lerp} = THREE.MathUtils;

export function fitSchoolFoot(data) {
  fitLegSurface(data);
  for (let i=0;i<data.positions.length;i+=3) {
    let x=data.positions[i], y=data.positions[i+1], z=data.positions[i+2];
    const center=Math.sign(x)*footAxis;
    const dx=x-center;

    // 1. Straighten the slight forward knee bend in side profile so the leg
    //    stands tall and upright like the 3-view anatomical reference.
    const kneeStraighten=Math.exp(-(((y-.48)/.16)**2));
    z-=.022*kneeStraighten;

    // 2. Slim down bulky upper-knee/back-of-thigh & sculpt subtle patella (kneecap)
    //    on the front and gentle popliteal fossa (back-of-knee hollow) on the rear.
    const thighSlim=Math.exp(-(((y-.52)/.14)**2));
    x=center+dx*(1-.085*thighSlim);
    if(z>0){
      const patella=Math.exp(-((dx/.019)**2)-(((y-.475)/.030)**2));
      const besidePatella=Math.exp(-(((Math.abs(dx)-.026)/.011)**2)-(((y-.468)/.034)**2));
      const belowPatella=Math.exp(-((dx/.022)**2)-(((y-.432)/.022)**2));
      z+=.0038*patella-.0022*besidePatella-.0018*belowPatella;
    } else {
      const kneeHollow=Math.exp(-((dx/.024)**2)-(((y-.480)/.032)**2));
      z+=.0055*kneeHollow+.005*thighSlim*smoothstep(-z,.02,.08);
    }

    // 3. Natural gastrocnemius calf curve on the rear mid-calf (y~0.30..0.41).
    const calfCurve=Math.exp(-(((y-.34)/.068)**2))*smoothstep(-z,.022,.075);
    z-=.0055*calfCurve;

    // 4. Relax the high-heel arch below the calf.
    const depth=smoothstep(-z,.005,.112);
    const weight=1-smoothstep(y,.113,.215);
    const dy=depth*weight*.075;
    const footY=y-dy;

    // 5. Slender, upright human ankle & straight Achilles tendon matching the
    //    3-view reference: narrows cleanly from calf into a slim cylindrical
    //    ankle above the loafer collar with zero backward hoof drag.
    const ankleBand=1-smoothstep(footY,.060,.195);
    const achillesSmooth=Math.exp(-(((footY-.105)/.055)**2));
    const zPivot=-.022;
    if(z<zPivot){
      const rearDist=zPivot-z;
      const pullRatio=1-.34*ankleBand-.24*achillesSmooth;
      z=zPivot-rearDist*Math.max(.42,pullRatio);
    }
    // Slight lateral ankle taper right above the shoe collar (y~0.08..0.14).
    const ankleSlim=Math.exp(-(((footY-.105)/.048)**2));
    const seat=THREE.MathUtils.clamp((footY-.050)/.060,0,1);
    const width=lerp(.76,1,seat*seat*(3-2*seat))*(1-.095*ankleSlim);
    x=center+(x-center)*width;

    data.positions[i]=x;
    data.positions[i+1]=footY;
    data.positions[i+2]=z;
  }
  const g=new THREE.BufferGeometry();
  g.setAttribute('position',new THREE.Float32BufferAttribute(data.positions,3));
  g.setIndex(data.indices);
  g.computeVertexNormals();
  const n=g.attributes.normal.array;
  for(let i=0;i<n.length;i++) data.normals[i]=n[i];
  g.dispose();
  return data;
}

function stockingMaterial() {
  const material = new THREE.MeshPhysicalMaterial({
    color: '#eccbbd',
    roughness: 0.56,
    metalness: 0.0,
    sheen: 0.36,
    sheenRoughness: 0.78,
    sheenColor: new THREE.Color('#ffddd2'),
    bumpMap: fabricWeaveBump(28, 36),
    bumpScale: 0.00055,
    specularIntensity: 0.24,
    envMapIntensity: 0.62,
    side: THREE.FrontSide,
  });
  material.onBeforeCompile = shader => {
    applyWrapDiffuse(shader, 0.28, 'vec3(0.95, 0.62, 0.54)');
    Object.assign(shader.uniforms, {
      sockTop: { value: sockTop },
      cuffHeight: { value: cuffHeight },
      sockColor: { value: new THREE.Color('#dcd8cf') },
    });
    shader.vertexShader = 'varying vec3 vLeg; varying vec3 vLegNormal;\n' + shader.vertexShader.replace(
      '#include <begin_vertex>',
      '#include <begin_vertex>\nvLeg = position; vLegNormal = normal;',
    );
    shader.fragmentShader = `
      varying vec3 vLeg; varying vec3 vLegNormal;
      uniform float sockTop, cuffHeight;
      uniform vec3 sockColor;
    ` + shader.fragmentShader.replace(
      '#include <color_fragment>',
      `#include <color_fragment>
      float collarAlongFoot = clamp((vLeg.z+.032)/.046,-1.,1.);
      float openingFloor = .044 + .020*pow(max(collarAlongFoot,0.),1.35) + .006*max(-collarAlongFoot,0.);
      if(vLeg.y < openingFloor) discard;
      float edge = max(fwidth(vLeg.y)*.64,.00035);
      float sock = 1.-smoothstep(sockTop-edge,sockTop+edge,vLeg.y);
      float cuff = smoothstep(sockTop-.026,sockTop-.021,vLeg.y);
      float yarn = atan(vLegNormal.z,vLegNormal.x)*132.;
      float rib = cos(yarn)*(1.-smoothstep(.65,2.5,fwidth(yarn)));
      // Delicate horizontal cotton sock creases just above the ankle/shoe collar.
      float ankleCrease = sin(vLeg.y*260.+sin(yarn*.06)*1.2)*exp(-pow((vLeg.y-.078)/.022,2.));
      float topHem = exp(-pow(abs(vLeg.y-(sockTop-.0020))/.0016,2.));
      vec3 cotton = sockColor * (1.-.028*cuff + (.010+.036*cuff)*rib + .018*ankleCrease - .022*topHem);
      // Strong natural contact shadow where the sock enters the leather collar.
      float shoeCollarAO = 1.-.40*(1.-smoothstep(openingFloor+.001,openingFloor+.028,vLeg.y));
      cotton *= shoeCollarAO;
      // Anatomical knee shading: subtle rosy patella warmth, soft recesses beside
      // kneecap & back-of-knee hollow, plus smooth skirt-hem falloff.
      float legDx = abs(abs(vLeg.x) - .047);
      float frontKnee = smoothstep(.005,.030,vLeg.z);
      float backKnee = smoothstep(-.005,-.030,vLeg.z);
      float patellaWarm = frontKnee * exp(-pow(legDx/.020,2.)-pow((vLeg.y-.475)/.034,2.));
      float kneeDimple = frontKnee * exp(-pow((legDx-.025)/.012,2.)-pow((vLeg.y-.466)/.036,2.));
      float kneeHollow = backKnee * exp(-pow(legDx/.026,2.)-pow((vLeg.y-.482)/.034,2.));
      float skinAboveSock = 1.-.16*exp(-pow((vLeg.y-(sockTop+.0028))/.0055,2.));
      vec3 legSkin = diffuseColor.rgb * mix(.76,1.,1.-smoothstep(.42,.64,vLeg.y)) * skinAboveSock;
      legSkin = mix(legSkin, legSkin*vec3(1.03,.92,.91), patellaWarm*.45);
      legSkin *= (1. - .09*kneeDimple - .11*kneeHollow);
      diffuseColor.rgb = mix(legSkin, cotton, sock);`,
    ).replace(
      '#include <roughnessmap_fragment>',
      `#include <roughnessmap_fragment>
      float sockMaskRough = 1.-smoothstep(sockTop-.001,sockTop+.001,vLeg.y);
      roughnessFactor = mix(roughnessFactor, 0.90, sockMaskRough);`,
    );
  };
  material.customProgramCacheKey = () => 'silk-pbr-socks-v3';
  return material;
}

function meshGeometry(positions, indices, uvs) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  if (uvs) geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

function addLegs(root,data) {
  const geometry = new THREE.BufferGeometry();
  const positions = Float32Array.from(data.positions);
  for(let i=0;i<positions.length;i+=3) {
    const y=positions[i+1];
    // Flat, crisp tailored elastic sock cuff (2.5cm ribbed band stepping cleanly
    // ~1.3mm proud of the skin — NO bulky rubber-ring tube!).
    const sockBody=1-smoothstep(y,sockTop-.0012,sockTop+.0018);
    const cuffBand=smoothstep(y,sockTop-.027,sockTop-.021)
      *(1-smoothstep(y,sockTop-.0010,sockTop+.0014));
    const swell=.0011*sockBody+.0007*cuffBand;
    positions[i]+=swell*data.normals[i];
    positions[i+2]+=swell*data.normals[i+2];
  }
  geometry.setAttribute('position',new THREE.BufferAttribute(positions,3));
  geometry.setAttribute('normal',new THREE.Float32BufferAttribute(data.normals,3));
  geometry.setIndex(data.indices);
  const mesh=new THREE.Mesh(geometry,stockingMaterial());
  mesh.name='legs-with-cotton-calf-socks';
  mesh.castShadow=true;
  mesh.receiveShadow=true;
  root.add(mesh);
}

function makeLoafer(sign, materials, leg) {
  const shoe=new THREE.Group();
  const axis=sign*footAxis;
  // Classic Japanese student penny loafer matching the 3-view reference:
  // heel aligned cleanly under the straight Achilles (-0.076 m), rounded low
  // toe box (+0.106 m), crisp arch waist cutout, and distinct 1.7cm block heel.
  const zHeel=-.076, zToe=.106;
  const centerZ=(zHeel+zToe)*.5, halfLen=(zToe-zHeel)*.5;
  const sides=84;
  const signedPower=(value,power)=>Math.sign(value)*Math.abs(value)**power;
  const footprint=a=>{
    const c=Math.cos(a), s=Math.sin(a);
    const z=centerZ+halfLen*signedPower(c,.94);
    const u=THREE.MathUtils.clamp((z-zHeel)/(zToe-zHeel),0,1);
    const ball=Math.exp(-(((u-.68)/.24)**2));
    const arch=Math.exp(-(((u-.34)/.15)**2));
    const toeTaper=1-.08*smoothstep(u,.82,1);
    const halfWidth=(.0295+.0088*ball-.0036*arch)*toeTaper;
    const medial=s*sign<0;
    const asym=medial?.97:1.03;
    const toeCurve=signedPower(s,lerp(.84,.58,smoothstep(u,.52,1)));
    const xOffset=sign*.0015*Math.sin(u*Math.PI);
    return [axis+xOffset+halfWidth*asym*toeCurve, z];
  };
  const collarTriangles=[];
  for(let i=0;i<leg.indices.length;i+=3){
    const corners=leg.indices.slice(i,i+3).map(index=>leg.positions.slice(index*3,index*3+3));
    if(corners[0][0]*sign>0 && Math.min(...corners.map(p=>p[1]))<.075 && Math.max(...corners.map(p=>p[1]))>.040)
      collarTriangles.push(corners);
  }
  const collarCenter=-.032;
  const collarProfile=Array.from({length:sides+1},(_,i)=>{
    const angle=lerp(-Math.PI,Math.PI,i/sides);
    const dx=Math.sin(angle), dz=Math.cos(angle);
    // Classic low-cut loafer topline: dips cleanly below the ankle bones on
    // the sides, rises gently at the heel counter, and climbs into the tongue.
    const tongue=Math.max(dz,0)**2.2;
    const heelRise=Math.max(-dz,0)**1.8;
    const y=.0465+.0105*heelRise+.0205*tongue;
    let radius=0;
    for(const sliceY of [Math.max(y,.046), .054]){
      for(const corners of collarTriangles){
        const crossings=[];
        for(let j=0;j<3;j++){
          const a=corners[j],b=corners[(j+1)%3];
          if((a[1]>sliceY)===(b[1]>sliceY))continue;
          const t=(sliceY-a[1])/(b[1]-a[1]);
          crossings.push([lerp(a[0],b[0],t)-axis,lerp(a[2],b[2],t)-collarCenter]);
        }
        if(crossings.length!==2)continue;
        const [a,b]=crossings;
        const sideA=a[0]*dz-a[1]*dx,sideB=b[0]*dz-b[1]*dx;
        if((sideA>0)===(sideB>0))continue;
        const t=sideA/(sideA-sideB);
        radius=Math.max(radius,lerp(a[0],b[0],t)*dx+lerp(a[1],b[1],t)*dz);
      }
    }
    const clearance=.0040;
    // Let the front tongue extend slightly forward over the instep.
    const tongueReach=.013*tongue;
    return [axis+dx*(radius+clearance),collarCenter+dz*(radius+clearance)+tongueReach,y];
  });
  const opening=a=>{
    const row=THREE.MathUtils.clamp((a+Math.PI)/(2*Math.PI)*sides,0,sides);
    const index=Math.min(sides-1,Math.floor(row));
    return collarProfile[index].map((value,coordinate)=>lerp(value,collarProfile[index+1][coordinate],row-index));
  };
  // Sculpt an authentic loafer upper: upright rounded toe wall, low flat-arched
  // vamp rising smoothly to the tongue, and snug curved quarter/heel counter.
  const soleBaseY=z=>{
    const toeSpring=.0045*smoothstep(z,.032,zToe)**1.6;
    const archLift=.0022*Math.exp(-(((z+.044)/.024)**2));
    return .013+toeSpring+archLift;
  };
  const upperPoint=(t,a)=>{
    const [x,z]=footprint(a);
    const [rimX,rimZ,rimY]=opening(a);
    const c=Math.cos(a);
    const toe=smoothstep(c,-.08,.78);
    // Forefoot: rounded, softly curving toe dome rising into a sleek vamp.
    const vampSweep=smoothstep(t,.06,1)**1.38;
    const sideContour=t**1.32;
    const xyBlend=lerp(sideContour,vampSweep,toe);
    const toeBoxHeight=lerp(soleBaseY(z),rimY,.40*Math.pow(t,.56)+.60*smoothstep(t,.18,1)**1.22);
    const quarterHeight=lerp(soleBaseY(z),rimY,t**.96);
    const px=lerp(x,rimX,xyBlend);
    const pz=lerp(z,rimZ,xyBlend);
    // Subtle outward fullness on the heel counter and side quarters.
    const quarterBelly=(1-toe)*Math.sin(Math.PI*t)*.0018;
    // Integrated sculpted moccasin apron ridge along the forefoot perimeter
    // (replaces floating tube with authentic stitched-leather contour).
    const apronSpan=1-smoothstep(Math.abs(a),1.05,1.32);
    const apronRidge=apronSpan*Math.exp(-(((t-.34)/.032)**2))*.00145;
    const apronGroove=apronSpan*Math.exp(-(((t-.385)/.020)**2))*.00065;
    const yOut=lerp(quarterHeight,toeBoxHeight,toe)+apronRidge-apronGroove;
    return new THREE.Vector3(px+Math.sin(a)*(quarterBelly+apronRidge*.35),yOut,pz+Math.cos(a)*(quarterBelly+apronRidge*.35));
  };
  function surface(name, point, material, rows, start, end, segments, close=false) {
    const positions=[], uvs=[], indices=[];
    for(let j=0;j<=rows;j++) for(let i=0;i<=segments;i++){
      const v=j/rows, u=i/segments;
      const pointOnShoe=point(v,lerp(start,end,u));
      positions.push(...pointOnShoe);
      uvs.push(u*2.2, v*1.2);
      if(j&&i){
        const k=j*(segments+1)+i,p=k-segments-1;
        indices.push(p-1,p,k-1,p,k,k-1);
      }
    }
    if(close){
      const top=rows*(segments+1);
      for(let i=1;i<segments-1;i++) indices.push(0,i+1,i,top,top+i,top+i+1);
    }
    const mesh=outlinedMesh(shoe,meshGeometry(positions,indices,uvs),material,{name});
    mesh.castShadow=mesh.receiveShadow=true;
  }
  // Thin tailored outsole with crisp arch waist cutout and gentle toe spring.
  surface('rounded-rubber-outsole',(t,a)=>{
    const profile=[[0,.96],[.002,1.032],[.007,1.042],[.010,1.015]];
    const [dy,scale]=profile[Math.round(t*(profile.length-1))];
    const [x,z]=footprint(a);
    const toeSpring=.0042*smoothstep(z,.042,zToe)**1.6;
    // Clear midfoot arch recess between forefoot tread and separate block heel.
    const archLift=.0065*Math.exp(-(((z+.016)/.022)**2));
    const floorDrop=.005*smoothstep(z,-.005,.045)*(1-t);
    const base=.005+toeSpring+archLift-floorDrop;
    return [axis+(x-axis)*scale,base+dy,z];
  },materials.sole,3,-Math.PI,Math.PI,sides,true);
  // Goodyear welt lip sitting cleanly where the leather upper meets the sole.
  const weltLoop=new THREE.CatmullRomCurve3(Array.from({length:64},(_,i)=>{
    const a=lerp(-Math.PI,Math.PI,i/64);
    const [x,z]=footprint(a);
    return new THREE.Vector3(axis+(x-axis)*1.022,soleBaseY(z)+.0005,z);
  }),true);
  const welt=new THREE.Mesh(new THREE.TubeGeometry(weltLoop,72,.0011,6,true),materials.welt);
  welt.name='goodyear-welt';
  welt.castShadow=welt.receiveShadow=true;
  shoe.add(welt);
  // Crisp, stepped 1.7cm low block heel flush with the rear heel counter.
  surface('low-block-heel',(t,a)=>{
    const profile=[[0,.94],[.002,.99],[.015,1.00],[.017,.97]];
    const [y,scale]=profile[Math.round(t*(profile.length-1))];
    const c=Math.cos(a), s=Math.sin(a);
    const hx=axis+.0255*signedPower(s,.64);
    const hz=-.048+.0232*signedPower(c,.45);
    return [axis+(hx-axis)*scale,y,hz];
  },materials.sole,3,-Math.PI,Math.PI,48,true);
  surface('leather-upper',upperPoint,materials.leather,32,-Math.PI,Math.PI,sides,false);
  // Real 3D rolled leather piping around the collar rim so the edge has true thickness.
  const collarLoop=new THREE.CatmullRomCurve3(Array.from({length:64},(_,i)=>{
    const a=lerp(-Math.PI,Math.PI,i/64);
    const [x,z,y]=opening(a);
    return new THREE.Vector3(x,y-.0004,z);
  }),true);
  const piping=new THREE.Mesh(new THREE.TubeGeometry(collarLoop,72,.00135,8,true),materials.strap);
  piping.name='rolled-collar-piping';
  piping.castShadow=piping.receiveShadow=true;
  shoe.add(piping);
  // Separate sculpted loafer tongue stepping visibly 5mm proud behind the penny saddle.
  surface('loafer-tongue',(t,a)=>{
    const base=upperPoint(lerp(.66,1.0,t),a);
    const arch=Math.cos(a/.54*Math.PI*.5);
    const lift=(.0020+.0046*t)*Math.max(0,arch);
    return new THREE.Vector3(base.x,base.y+lift,base.z+.0026*t);
  },materials.leather,10,-.48,.48,20);
  // Deep interior leather lining cup closing the collar cleanly against the sock.
  surface('rolled-leather-shoe-opening',(t,a)=>{
    const [x,z,y]=opening(a);
    return [lerp(x,axis,t*.26),y-.018*t,lerp(z,collarCenter,t*.18)];
  },materials.lining,6,-Math.PI,Math.PI,sides);
  // Classic penny-loafer saddle strap spanning the instep with a crisp diamond slot.
  const strapPoint=(t,a)=>upperPoint(t,a).add(new THREE.Vector3(.0014*Math.sin(a),.0018,.0014*Math.cos(a)));
  for(const [low,high,start,end] of [
    [.56,.74,-1.28,-.24],[.56,.74,.24,1.28],
    [.56,.622,-.24,.24],[.682,.74,-.24,.24],
  ]) surface('penny-saddle', (t,a)=>strapPoint(lerp(low,high,t),a),materials.strap,4,start,end,14);
  return shoe;
}

export function addSchoolFootwear(root,data) {
  addLegs(root,fitSchoolFoot(data));
  const {normalMap, bumpMap, roughnessMap} = leatherMaps();
  const materials={
    // Soft satin-matte calfskin leather (no harsh cheap patent plastic glare).
    leather:new THREE.MeshPhysicalMaterial({
      color:'#1a1719',
      roughness:0.48,
      roughnessMap,
      normalMap,
      normalScale:new THREE.Vector2(0.50, 0.50),
      clearcoat:0.14,
      clearcoatRoughness:0.42,
      specularIntensity:0.44,
      envMapIntensity:0.72,
      side:THREE.DoubleSide,
    }),
    strap:new THREE.MeshPhysicalMaterial({
      color:'#211d20',
      roughness:0.54,
      roughnessMap,
      normalMap,
      normalScale:new THREE.Vector2(0.55, 0.55),
      clearcoat:0.10,
      clearcoatRoughness:0.48,
      specularIntensity:0.36,
      envMapIntensity:0.68,
      side:THREE.DoubleSide,
    }),
    welt:new THREE.MeshStandardMaterial({
      color:'#241c1d',
      roughness:0.64,
      side:THREE.DoubleSide,
    }),
    lining:new THREE.MeshStandardMaterial({
      color:'#231714',
      roughness:0.86,
      side:THREE.DoubleSide,
    }),
    sole:new THREE.MeshStandardMaterial({
      color:'#131114',
      roughness:0.86,
      bumpMap,
      bumpScale:0.0006,
      side:THREE.DoubleSide,
    }),
  };
  for(const sign of [-1,1]) root.add(makeLoafer(sign,materials,data));
}
