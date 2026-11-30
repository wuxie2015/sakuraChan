import {makeHairSway} from './hair-motion.js';
import * as THREE from "three";
import { applyWrapDiffuse, illustratedMaterial, outlinedMesh } from "./toon.js";
import {ribbonGeometry} from './garment-geometry.js';
import {poseHeadGeometry} from './head-pose.js';
import {addTempleHair} from './temple-hair.js';
import {addFlowingHairCards} from './hair-cards.js';
import {addFaceDetails} from './face-details.js';
import {bindFaceCoordinates, faceToon} from './face-toon.js';
import {prepareFacialMotion} from './face-motion.js';
import {loadRealisticHeadGlb} from './head-glb.js';

// Carry the artist's smoothed normals through the deformation. A UV seam may
// split a vertex into several indices even where the visible surface is smooth.
function transferSculptNormals(geometry,part){
  const rest=new THREE.BufferGeometry();
  rest.setAttribute('position',new THREE.Float32BufferAttribute(part.positions,3));
  rest.setIndex(geometry.index);rest.computeVertexNormals();
  const source=rest.attributes.normal,target=geometry.attributes.normal;
  const before=new THREE.Vector3(),after=new THREE.Vector3(),painted=new THREE.Vector3(),turn=new THREE.Quaternion();
  for(let i=0;i<target.count;i++){
    before.fromBufferAttribute(source,i);after.fromBufferAttribute(target,i);
    painted.fromArray(part.normals,i*3).normalize();
    if(before.lengthSq()<.5 || after.lengthSq()<.5 || painted.dot(before)<.1)continue;
    turn.setFromUnitVectors(before,after);painted.applyQuaternion(turn);
    target.setXYZ(i,painted.x,painted.y,painted.z);
  }
  rest.dispose();
}

// Artist-authored facial topology from the same local study model as the legs.
// No flattened face decal: sclera, iris, eyelid strips, nose and lips are meshes.
export async function createDetailedHead() {
  const glbHead = await loadRealisticHeadGlb();
  if (glbHead) return glbHead;
  const response = await fetch("/models/head.json");
  if (!response.ok)
    throw new Error("缺少头部网格，请运行 node tools/prepare-head.mjs");
  const data = await response.json();
  const group = new THREE.Group();
  group.name = "detailed-head";
  group.position.y = -0.034;
  const skin=faceToon();
  const sclera=faceToon({lit:'#efeaf0',roughness:.24,clearcoat:.75,clearcoatRoughness:.07,sheen:0,jawShade:0,fringeShadow:0,emissive:'#cfc8d8',emissiveIntensity:.10});
  const iris=new THREE.MeshPhysicalMaterial({
    color:'#ffffff',
    roughness:.04,
    metalness:0,
    clearcoat:1.0,
    clearcoatRoughness:.015,
    ior:1.42,
    specularIntensity:1.0,
    envMapIntensity:2.3,
    emissive:new THREE.Color('#5a3e1a'),
    emissiveIntensity:.46,
  });
  const hair=illustratedMaterial({
    color:'#9ca7c8',
    vertexColors:true,
    roughness:.62,
    metalness:.0,
    sheen:.12,
    sheenRoughness:.72,
    sheenColor:'#ccd6f5',
    clearcoat:.0,
    specularIntensity:.14,
    envMapIntensity:.42,
    side:THREE.FrontSide,
  });
  // Physical silky hair fibres, subtle strand grooves, and realistic crown sheen.
  hair.onBeforeCompile = shader => {
    applyWrapDiffuse(shader, .22, 'vec3(0.76, 0.80, 0.96)');
    shader.vertexShader='attribute vec3 restPosition; attribute vec3 flowCoord; varying vec3 fibreUV; varying vec3 hairPoint;\n'+shader.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\nhairPoint=restPosition; fibreUV=flowCoord;');
    shader.fragmentShader='varying vec3 hairPoint; varying vec3 fibreUV;\n'+shader.fragmentShader.replace('#include <color_fragment>',`#include <color_fragment>
      vec2 delta=vec2(hairPoint.z+.025,hairPoint.y-1.633);
      float radius=length(delta);
      float theta=atan(delta.x,max(delta.y,.0001))+.25*sin(radius*30.+1.7*delta.x);
      float fan=smoothstep(.055,.079,abs(hairPoint.x))*smoothstep(-.004,.017,delta.y)
               *(1.-smoothstep(.058,.105,radius))*(1.-smoothstep(.020,.052,hairPoint.z));
      float front=smoothstep(.026,.068,hairPoint.z);
      float scalpAngle=atan(hairPoint.x-.003,max(.016,hairPoint.z+.016));
      float fibrePhase=scalpAngle*112.+1.8*sin(scalpAngle*6.+hairPoint.y*17.);
      float coverage=1.-smoothstep(.5,2.5,fwidth(fibrePhase));
      float fibre=cos(fibrePhase)+.42*cos(1.83*fibrePhase+.8);
      diffuseColor.rgb*=1.+front*coverage*(.045*fibre+.020*cos(.44*fibrePhase));
      // Subtle translucent warmth toward the hair tips.
      float tipGlow=1.-smoothstep(1.36,1.56,hairPoint.y);
      diffuseColor.rgb=mix(diffuseColor.rgb,diffuseColor.rgb*vec3(1.06,1.03,1.08),tipGlow*.4);
      // Gentle gathered-hair shading near the side ties (without zebra striping).
      diffuseColor.rgb=mix(diffuseColor.rgb,diffuseColor.rgb*vec3(.88,.87,.95),fan*.22);
      if(fibreUV.z>.5){
        float u=fibreUV.x, t=fibreUV.y, seed=fibreUV.z;
        float fibres=u*34.+.85*sin(t*7.+seed)+seed;
        float mask=1.-smoothstep(.6,2.7,fwidth(fibres));
        float strands=cos(fibres)*.045+.022*cos(fibres*1.73-.70*t);
        float crest=exp(-pow((u+.22+.12*sin(t*5.+seed))/.32,2.));
        float sideShade=smoothstep(.50,.96,abs(u))*smoothstep(.05,.35,t);
        diffuseColor.rgb*=1.+mask*strands+crest*.12-sideShade*.22;
      }`).replace('#include <roughnessmap_fragment>',`#include <roughnessmap_fragment>
      if(fibreUV.z>.5){
        float rFibres=cos(fibreUV.x*34.+.85*sin(fibreUV.y*7.+fibreUV.z)+fibreUV.z);
        roughnessFactor=clamp(roughnessFactor-.07*rFibres,0.20,0.58);
      }`);
  };
  hair.customProgramCacheKey=()=>'silk-pbr-hair-v1';
  const skinBase = new THREE.Color("#f5e1d5"),
    cheek = new THREE.Color("#d97e76"),
    socketShade = new THREE.Color("#b57d76"),
    lips = new THREE.Color("#bf6e76");

  // Iris texture is analytic and uses the actual curved iris mesh UV projection.
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 1024;
  const ctx = canvas.getContext("2d"),
    s = 1024;
  const irisGradient=ctx.createLinearGradient(0,25,0,1000);
  for(const [at,tone] of [[0,'#2e2436'],[.24,'#5a3e3c'],[.47,'#9e6c3f'],[.71,'#e5b14c'],[1,'#ffea9e']])
    irisGradient.addColorStop(at,tone);
  ctx.fillStyle=irisGradient;ctx.fillRect(0,0,s,s);
  // Translucent lower amber glow crescent for anime depth.
  const lowerGlow=ctx.createRadialGradient(512,670,24,512,665,275);
  lowerGlow.addColorStop(0,'rgba(255,244,186,.62)');
  lowerGlow.addColorStop(.58,'rgba(248,196,92,.26)');
  lowerGlow.addColorStop(1,'rgba(248,196,92,0)');
  ctx.fillStyle=lowerGlow;ctx.fillRect(0,0,s,s);
  // Fine radial stroma sits underneath the pupil and the single shared
  // key-light reflection. Restrict the amber bounce to the lower crescent.
  for(let i=0;i<103;i++){
    const a=i*2.399963, radius=197+62*Math.sin(i*1.73);
    const end=364+105*Math.cos(i*.43);
    ctx.strokeStyle=Math.sin(a)>0?'rgba(255,231,164,.39)':'rgba(62,34,47,.29)';
    ctx.lineWidth=3+2*Math.sin(i*.67);
    ctx.beginPath();ctx.moveTo(504+Math.cos(a)*radius,492+Math.sin(a)*radius);
    ctx.quadraticCurveTo(504+Math.cos(a+.03)*(radius+50),492+Math.sin(a+.03)*(radius+50),
      504+Math.cos(a)*end,492+Math.sin(a)*end);ctx.stroke();
  }
  // Short amber wedges collect on the lower rim, separated by quieter
  // intervals so the iris still reads as one curved translucent surface.
  for(const [angle,radius,span] of [[.54,363,.15],[.98,392,.22],[1.32,355,.14],[1.79,392,.20],[2.12,365,.17],[2.52,400,.11]]){
    ctx.strokeStyle='rgba(255,231,158,.58)';ctx.lineWidth=13;
    ctx.beginPath();ctx.arc(508,480,radius,angle,angle+span);ctx.stroke();
  }
  const pupil=ctx.createRadialGradient(507,460,35,507,466,174);
  pupil.addColorStop(0,'#322932');pupil.addColorStop(.68,'#47343a');
  pupil.addColorStop(.90,'#674633');pupil.addColorStop(1,'rgba(116,75,42,0)');
  ctx.save();ctx.translate(507,460);ctx.scale(.91,1.17);ctx.translate(-507,-460);
  ctx.fillStyle=pupil;ctx.fillRect(305,265,402,402);ctx.restore();
  const rim=ctx.createRadialGradient(512,512,380,512,512,509);
  rim.addColorStop(0,'rgba(48,34,39,0)');rim.addColorStop(.68,'rgba(52,36,41,.32)');
  rim.addColorStop(1,'#38282f');ctx.fillStyle=rim;ctx.fillRect(0,0,s,s);
  // Subtle upper-eyelid cast shadow across the top of the iris for realistic socket depth.
  const lidShadow=ctx.createLinearGradient(0,0,0,460);
  lidShadow.addColorStop(0,'rgba(24,18,28,.62)');
  lidShadow.addColorStop(.55,'rgba(36,26,38,.28)');
  lidShadow.addColorStop(1,'rgba(36,26,38,0)');
  ctx.fillStyle=lidShadow;ctx.fillRect(0,0,s,460);
  // Crisp twin softbox catchlights complementing the live physical cornea reflection.
  ctx.fillStyle='rgba(255,253,248,.92)';ctx.beginPath();ctx.ellipse(354,386,58,40,-.45,0,Math.PI*2);ctx.fill();
  ctx.fillStyle='rgba(255,250,238,.78)';ctx.beginPath();ctx.ellipse(454,376,20,14,-.45,0,Math.PI*2);ctx.fill();
  ctx.fillStyle='rgba(255,235,183,.62)';ctx.beginPath();
  ctx.ellipse(685,703,48,22,-.50,0,Math.PI*2);ctx.fill();
  ctx.strokeStyle='rgba(255,204,116,.38)';ctx.lineWidth=7;ctx.beginPath();
  ctx.ellipse(508,485,310,328,0,.48,2.50);ctx.stroke();
  const irisMap = new THREE.CanvasTexture(canvas);
  irisMap.colorSpace = THREE.SRGBColorSpace;
  irisMap.anisotropy = 8;
  iris.map = irisMap;
  iris.emissiveMap = irisMap;

  let faceGeometry,faceSource;
  for (const part of data.parts) {
    if(!['Face','Eye','Eyewhite'].includes(part.name)) continue;
    const positions = Float32Array.from(part.positions),
      color = new Float32Array(positions.length),
      uv = Float32Array.from(part.uv);
    const eyeBounds = [
      { minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity },
      { minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity },
    ];
    if (part.name === "Eye")
      for (let i = 0; i < positions.length; i += 3) {
        const b = eyeBounds[positions[i] < 0 ? 0 : 1];
        b.minX = Math.min(b.minX, positions[i]);
        b.maxX = Math.max(b.maxX, positions[i]);
        b.minY = Math.min(b.minY, positions[i + 1]);
        b.maxY = Math.max(b.maxY, positions[i + 1]);
      }
    for (let i = 0; i < positions.length; i += 3) {
      const rawX=positions[i],rawY=positions[i+1],rawZ=positions[i+2];
      let sx=rawX,sy=rawY,sz=rawZ;
      const front=THREE.MathUtils.smoothstep(rawZ,.25,.62);
      const eyeRegion=Math.exp(-(((Math.abs(rawX)-.47)/.45)**4)-(((rawY-20.83)/.34)**2))*front;
      // Open, softly arched semi-realistic eyes matching the reference:
      // reveals full luminous iris without sleepy drooping lids or outer gap.
      sy+=(rawY-20.81)*.48*eyeRegion;
      sy-=.022*Math.exp(-(((rawY-20.70)/.12)**2))*eyeRegion;
      sx+=(rawX-Math.sign(rawX)*.47)*.09*eyeRegion;
      sy-=.075*THREE.MathUtils.smoothstep(Math.abs(rawX),.55,.88)*eyeRegion;
      sy+=.058*Math.exp(-(((Math.abs(rawX)-.28)/.18)**2))*eyeRegion;
      if(part.name==='Face'){
        const lidSpan=Math.exp(-(((Math.abs(rawX)-.465)/.27)**4))*front;
        const upperLid=Math.exp(-(((rawY-20.955)/.106)**2));
        const lowerLid=Math.exp(-(((rawY-20.675)/.103)**2));
        sy+=lidSpan*(.034*lowerLid+.018*upperLid);
      } else {
        // Seat the iris and sclera together snugly beneath the eyelid rim.
        sz-=.005*eyeRegion;
      }
      // Use the orbit as the upper anchor. Lengthen the maxilla from the
      // orbit to the base of the nose, then allow more height for the mandible.
      // At the sides, fade toward the ear and the hinge behind the cheek.
      const lowerFace=Math.max(0,20.80-rawY);
      const mandible=Math.max(0,20.34-rawY);
      const facialDepth=THREE.MathUtils.smoothstep(rawZ,-.24,.56);
      const orbitalRamp=THREE.MathUtils.smoothstep(rawY,20.80,21.08);
      sy-=facialDepth*(.055*lowerFace+.075*mandible*THREE.MathUtils.smoothstep(mandible,0,.19));
      const lateralJaw=Math.exp(-(((Math.abs(rawX)-.56)/.30)**2)-(((rawY-20.05)/.37)**2));
      sy-=.063*lateralJaw*(1-facialDepth)*THREE.MathUtils.smoothstep(rawZ,-.50,-.06);
      const cranialBack=(1-THREE.MathUtils.smoothstep(rawZ,-1.04,-.36))*orbitalRamp;
      sz-=.045*cranialBack;
      const cheekRegion=Math.exp(-(((rawY-20.3)/.65)**4));
      sx*=1+.032*cheekRegion;
      // Start the taper below the cheekbones and preserve a small rounded
      // base. Blend the lift out before it reaches the mouth.
      const chinBase=1-THREE.MathUtils.smoothstep(rawY,19.71,20.02);
      const chinCenter=Math.exp(-((rawX/.38)**2));
      sy+=.127*chinBase*chinCenter*facialDepth;
      const jawTaper=1-THREE.MathUtils.smoothstep(rawY,19.77,20.31);
      sx-=rawX*.025*jawTaper*facialDepth;
      const jawBody=Math.exp(-(((Math.abs(rawX)-.38)/.25)**2)-(((rawY-20.04)/.24)**2));
      sx+=rawX*.126*jawBody*facialDepth;
      if(part.name==='Face'){
        const underJaw=Math.exp(-((rawX/.55)**4)-(((rawY-19.83)/.20)**2)-(((rawZ-.16)/.38)**2));
        sy+=.045*underJaw;
        sz-=.061*underJaw;
      }

      const nose=Math.exp(-((rawX/.22)**4)-(((rawY-20.42)/.34)**4))*front;
      // Preserve the bridge and tip in profile. Keep a concavity beneath
      // the brow and a shallow, broad transition onto the cheek plane.
      sz+=.057*nose*Math.exp(-((rawX/.18)**2));
      const bridge=Math.exp(-((rawX/.115)**2)-(((rawY-20.64)/.24)**2));
      const alar=Math.exp(-(((Math.abs(rawX)-.104)/.056)**2)-(((rawY-20.44)/.066)**2));
      sz+=front*(.022*bridge+.021*alar);
      const nasalTip=Math.exp(-((rawX/.145)**2)-(((rawY-20.422)/.083)**2));
      const nasalBase=Math.exp(-((rawX/.095)**2)-(((rawY-20.348)/.065)**2));
      const upperLipHollow=Math.exp(-((rawX/.163)**2)-(((rawY-20.248)/.064)**2));
      sz+=front*(.024*nasalTip+.012*nasalBase-.016*upperLipHollow);
      // Blend a shallow chin into the lower lip and underside over a
      // wider area. This keeps the profile from forming a second tip.
      const chinVolume=Math.exp(-((rawX/.42)**2)-(((rawY-19.87)/.25)**2));
      sz+=front*.047*chinVolume;
      const browRoot=Math.exp(-((rawX/.21)**2)-(((rawY-21.045)/.21)**2));
      sz+=.025*browRoot*front;
      const orbit=Math.exp(-(((Math.abs(rawX)-.47)/.36)**2)-(((rawY-20.93)/.19)**2));
      const cheekbone=Math.exp(-(((Math.abs(rawX)-.57)/.32)**2)-(((rawY-20.53)/.24)**2));
      sz+=front*(.043*cheekbone-.029*orbit);
      const mouthArea=Math.exp(-((rawX/.36)**2)-(((rawY-20.12)/.25)**2))*front;
      // Widen and softly plump the mouth to match the semi-realistic reference lips.
      sx+=rawX*.34*mouthArea;
      sy-=(rawY-20.136)*.36*mouthArea;
      const philtrum=Math.exp(-(((Math.abs(rawX)-.042)/.032)**2)-(((rawY-20.245)/.11)**2));
      sz+=front*.014*philtrum;
      sz+=.028*mouthArea*Math.exp(-(((rawY-20.172)/.058)**2));
      sz+=.048*mouthArea*Math.exp(-(((rawY-20.072)/.068)**2));
      const corner=Math.exp(-(((Math.abs(rawX)-.185)/.085)**2)-(((rawY-20.125)/.094)**2));
      sy+=.038*corner*front;
      if(part.name==='Eye'){
        const bounds=eyeBounds[rawX<0?0:1],cx=(bounds.minX+bounds.maxX)/2*(1+.035*cheekRegion);
        sx=cx+(sx-cx)*1.38-Math.sign(rawX)*.024;
        sy=20.82+(sy-20.82)*1.12-.008;
      }

      const x=sx*.075, y=sy*.075+.05467018, z=sz*.075;
      positions[i] = x;
      positions[i + 1] = y;
      positions[i + 2] = z;
      const c = skinBase.clone();
      if (part.name === "Face") {
        const front = THREE.MathUtils.smoothstep(z, 0.014, 0.04);
        // Natural semi-realistic facial contouring & makeup matching the reference:
        // soft orbital socket shading, nose bridge flank depth, delicate nose-tip
        // warmth, under-eye aegyo-sal tint, rosy cheeks, and chin/jawline framing.
        const blush =
          Math.exp(
            -(((Math.abs(x) - 0.041) / 0.025) ** 2) -
              ((rawY - 20.47) / .22) ** 2,
          ) *
          0.30 *
          front;
        const eyeSocket =
          Math.exp(
            -(((Math.abs(x) - 0.032) / 0.026) ** 2) -
              ((rawY - 20.93) / .17) ** 2,
          ) *
          0.26 *
          front;
        const noseFlank =
          Math.exp(
            -(((Math.abs(x) - 0.0115) / 0.0075) ** 2) -
              ((rawY - 20.66) / .24) ** 2,
          ) *
          0.22 *
          front;
        const noseBaseShade =
          Math.exp(-((x / 0.010) ** 2) - ((rawY - 20.335) / .055) ** 2) *
          0.24 *
          front;
        const lowerEyeWarmth =
          Math.exp(
            -(((Math.abs(x) - 0.036) / 0.022) ** 2) -
              ((rawY - 20.66) / .085) ** 2,
          ) *
          0.16 *
          front;
        const jawFrame =
          THREE.MathUtils.smoothstep(Math.abs(x), 0.046, 0.072) *
          (1 - THREE.MathUtils.smoothstep(rawY, 20.05, 20.65)) *
          0.18 *
          front;
        const lip =
          Math.exp(-((rawX / .23) ** 4) - ((rawY - 20.105) / .076) ** 2) *
          .42 *
          front;
        // The concha sits behind the antihelix. Local colour separates these
        // shallow planes when the broad facial key light hits the ear edge-on.
        const earMask=THREE.MathUtils.smoothstep(Math.abs(rawX),.82,.96)*(1-THREE.MathUtils.smoothstep(rawZ,-.035,.05));
        const ey=(rawY-20.65)/.218, ez=(rawZ+.207)/.151;
        const bowl=Math.exp(-2.2*(ey*ey+ez*ez));
        const rim=Math.exp(-(((Math.hypot(ey,ez)-.70)/.16)**2));
        c.lerp(cheek,earMask*(.55*bowl+.18*rim));
        const browShadow=.14*Math.exp(-(((Math.abs(x)-.042)/.039)**4)-(((y-1.639)/.009)**2))*front;
        const noseTint=.16*Math.exp(-((x/.0075)**2)-(((rawY-20.41)/.048)**2))*front;
        const underLip=.14*Math.exp(-((rawX/.145)**2)-(((rawY-20.005)/.036)**2))*front;
        c.lerp(socketShade,eyeSocket+noseFlank+noseBaseShade+jawFrame+underLip)
         .lerp(cheek,blush+lowerEyeWarmth+noseTint+browShadow)
         .lerp(lips,lip);
      } else if(part.name==='Eyewhite'){
        // Soft natural upper-eyelid cast shadow + delicate warm corner shading
        // so sclera integrates naturally into the semi-realistic eye socket.
        const shade=THREE.MathUtils.smoothstep(rawY,20.75,20.925);
        const corner=THREE.MathUtils.smoothstep(Math.abs(rawX-.47*Math.sign(rawX)),.16,.34);
        c.setRGB(1-.44*shade-.06*corner,1-.48*shade-.12*corner,1-.36*shade-.12*corner);
      }
      c.toArray(color, i);
      if (part.name === "Eye") {
        const b = eyeBounds[sx < 0 ? 0 : 1];
        uv[(i / 3) * 2] = (rawX - b.minX) / (b.maxX - b.minX);
        uv[(i / 3) * 2 + 1] = (rawY - b.minY) / (b.maxY - b.minY);
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute(
      "normal",
      new THREE.Float32BufferAttribute(part.normals, 3),
    );
    geometry.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
    geometry.setAttribute("color", new THREE.BufferAttribute(color, 3));
    geometry.setIndex(part.indices);
    geometry.computeVertexNormals();
    if(part.name==='Face'){
      transferSculptNormals(geometry,part);
      // Smoothly weld midline normals across X=0 (nose bridge, philtrum, chin)
      // to eliminate any vertical center-seam shading split.
      const nAttr=geometry.attributes.normal, pAttr=geometry.attributes.position;
      const v=new THREE.Vector3();
      for(let k=0;k<nAttr.count;k++){
        const ax=Math.abs(pAttr.getX(k));
        if(ax<.0042){
          const blend=1-THREE.MathUtils.smoothstep(ax,0,.0042);
          v.fromBufferAttribute(nAttr,k);
          v.x*=(1-blend);
          v.normalize();
          nAttr.setXYZ(k,v.x,v.y,v.z);
        }
      }
    }
    if(part.name!=='Eye')bindFaceCoordinates(geometry);
    if(part.name==='Face'){faceGeometry=geometry;faceSource=part;}
    let material = skin;
    if (part.name === "Eyewhite") material = sclera;
    else if (part.name === "Eye") material = iris;
    outlinedMesh(group,geometry,material,{name:`head-${part.name}`,castShadow:part.name==='Face',receiveShadow:part.name==='Face'});
  }
  addTempleHair(group,hair);
  addFlowingHairCards(group);
  const landmarks=addFaceDetails(group,faceSource,faceGeometry);
  group.userData.face=prepareFacialMotion(group,landmarks);
  const ribbon=illustratedMaterial({color:'#1d1a22',roughness:.66,sheen:.42,sheenRoughness:.62,sheenColor:'#666074',specularIntensity:.20,envMapIntensity:.50});
  const ribbonKnot=new THREE.SphereGeometry(1,24,16);
  for(const sign of [-1,1]){
    const x=sign*.105,y=1.630,z=-.019;
    // Fully inflated, symmetric twin-loop 3D bows seated cleanly OUTSIDE the outer hair.
    const paths=[
      [[0,0,0],[.008,.011,-.008],[.017,.012,-.017],[.012,.001,-.016],[0,0,0]],
      [[0,0,0],[.010,.011,.008],[.019,.012,.017],[.013,.001,.016],[0,0,0]],
      [[.003,-.002,.003],[.010,-.018,.009],[.014,-.036,.014]],
      [[.002,-.002,-.003],[.009,-.018,-.009],[.013,-.036,-.014]],
    ];
    paths.forEach((points,i)=>{
      const scaled=points.map(([dx,dy,dz])=>[x+sign*dx,y+dy,z+dz]);
      outlinedMesh(group,ribbonGeometry(scaled,i<2?.0062:.0058,i<2?'bow':'tail'),ribbon,{name:'side-hair-ribbon',castShadow:false,receiveShadow:false});
    });
    const knotMesh=new THREE.Mesh(ribbonKnot,ribbon);
    knotMesh.name='side-hair-ribbon-knot';
    knotMesh.scale.set(.0048,.0056,.0050);
    knotMesh.position.set(x+sign*.003,y-.001,z);
    group.add(knotMesh);
  }
  const surfaces=new Set();
  group.traverse(mesh=>{
    if(!mesh.isMesh)return;
    if(mesh.material===hair)
      mesh.geometry.setAttribute('restPosition',mesh.geometry.attributes.position.clone());
    surfaces.add(mesh.geometry);
  });
  for(const geometry of surfaces)poseHeadGeometry(geometry,group.position.y);
  const locks=group.getObjectByName('temple-and-shoulder-length-locks');
  makeHairSway(locks.geometry);
  locks.updateMorphTargets();
  const locksOutline=group.getObjectByName('temple-and-shoulder-length-locks-outline');
  if(locksOutline){
    locksOutline.updateMorphTargets();
    locksOutline.morphTargetInfluences=locks.morphTargetInfluences;
  }
  return group;
}
