import * as THREE from 'three';
import {addSkirt} from './skirt.js';
import {poseHeadGeometry} from './head-pose.js';
import {createDetailedHead} from './head.js';
import {applyWrapDiffuse, fabricNormalMap, illustratedMaterial, outlinedMesh, skinPoreBump} from './toon.js';
import {ribbonGeometry,sleeveGeometry,wristFrame} from './garment-geometry.js';

// Tiny paired warp/weft ridges. Mip filtering averages the weave at full-body
// distance so the shirt reads as soft broad value changes, without stipple.
function cottonWeave(){
  const size=64, pixels=new Uint8Array(size*size*4);
  for(let y=0;y<size;y++)for(let x=0;x<size;x++){
    const over=((x>>2)+(y>>2))%2===0;
    const ridge=(over?x:y)%4;
    const value=[246,250,255,252][ridge];
    const i=(y*size+x)*4;
    pixels.set([value,value,Math.min(255,value+1),255],i);
  }
  const map=new THREE.DataTexture(pixels,size,size);
  map.colorSpace=THREE.SRGBColorSpace;
  map.wrapS=map.wrapT=THREE.RepeatWrapping;
  map.repeat.set(11,8);map.magFilter=THREE.LinearFilter;
  map.minFilter=THREE.LinearMipmapLinearFilter;map.generateMipmaps=true;
  map.anisotropy=4;map.needsUpdate=true;
  return map;
}

export function createUpperBody(){
  const group=new THREE.Group();group.name='reference-upper-body';
  const weave=cottonWeave();
  const cottonNormal=fabricNormalMap(26,20);
  const ivory=illustratedMaterial({color:'#e5e0d8',map:weave,normalMap:cottonNormal,normalScale:.42,vertexColors:true,roughness:.84,sheen:.40,sheenRoughness:.74,sheenColor:'#f5f1ec',specularIntensity:.16});
  const sleeveCloth=illustratedMaterial({color:'#e5e0d8',map:weave,normalMap:cottonNormal,normalScale:.42,vertexColors:true,roughness:.84,sheen:.40,sheenRoughness:.74,sheenColor:'#f5f1ec',specularIntensity:.16});
  const collarCloth=illustratedMaterial({color:'#eae5dd',normalMap:cottonNormal,normalScale:.28,roughness:.78,sheen:.34,sheenRoughness:.72,sheenColor:'#f7f3ee',specularIntensity:.20});
  const pearlButton=illustratedMaterial({color:'#f2ede7',roughness:.18,clearcoat:.92,clearcoatRoughness:.08,specularIntensity:.9,envMapIntensity:1.1,sheen:0});
  const seam=illustratedMaterial({color:'#c8bec4',roughness:.88,sheen:.2});
  const black=illustratedMaterial({color:'#1d1922',roughness:.58,sheen:.55,sheenRoughness:.52,sheenColor:'#665f74',specularIntensity:.28,envMapIntensity:.68});
  const neckSkin=illustratedMaterial({color:'#eed3c5',bumpMap:skinPoreBump(),bumpScale:.00028,roughness:.50,sheen:.28,sheenRoughness:.74,sheenColor:'#ffc8b4',specularIntensity:.32,envMapIntensity:.72});
  // Cast a soft chin shadow onto the upper throat so head and neck read as one figure.
  neckSkin.onBeforeCompile=shader=>{
    applyWrapDiffuse(shader,.38,'vec3(0.95, 0.56, 0.48)');
    shader.vertexShader='varying vec3 vNeckPos;\n'+shader.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\nvNeckPos=position;');
    shader.fragmentShader='varying vec3 vNeckPos;\n'+shader.fragmentShader.replace('#include <color_fragment>',`#include <color_fragment>
      float chinDrop=smoothstep(1.455,1.522,vNeckPos.y);
      float throatCenter=.72+.28*exp(-pow(vNeckPos.x/.048,2.))*smoothstep(-.035,.045,vNeckPos.z);
      float chinShadow=chinDrop*throatCenter;
      diffuseColor.rgb*=mix(vec3(1.),vec3(.72,.58,.60),chinShadow*.68);`);
  };
  neckSkin.customProgramCacheKey=()=>'silk-pbr-neck-v4';
  const sphere=new THREE.SphereGeometry(1,16,12);
  const add=(name,geometry,material,width=.00035)=>outlinedMesh(group,geometry,material,{name,width,color:'#827580'});
  const torsoRings=[[1.187,.086],[1.205,.091],[1.221,.100],[1.251,.105],[1.275,.110],[1.335,.119],[1.385,.126],[1.414,.117],[1.438,.081],[1.461,.044],[1.477,.031]];
  function radiusAt(y,rings=torsoRings){
    for(let i=1;i<rings.length;i++)if(y<=rings[i][0]){
      const [lo,r0]=rings[i-1],[hi,r1]=rings[i],span=hi-lo;
      const t=THREE.MathUtils.clamp((y-lo)/span,0,1);
      const slope=j=>{
        if(j===0||j===rings.length-1)return (r1-r0)/span;
        const left=(rings[j][1]-rings[j-1][1])/(rings[j][0]-rings[j-1][0]);
        const right=(rings[j+1][1]-rings[j][1])/(rings[j+1][0]-rings[j][0]);
        return left*right<=0?0:2*left*right/(left+right);
      };
      return (1-t)**2*((1+2*t)*r0+t*span*slope(i-1))
        +t*t*((3-2*t)*r1+(t-1)*span*slope(i));
    }
    return rings.at(-1)[1];
  }
  function necklineOffset(y){return -.012*THREE.MathUtils.smoothstep(y,1.429,1.477);}
  function chestDrape(y,x){
    // Anatomically natural teardrop bust lowered to mid-upper-arm level (y~1.298):
    // gentle flat slope below the collarbone, fuller gravity weight in the lower hemisphere.
    const cross=Math.exp(-(((Math.abs(x)-.043)/.056)**2));
    const apex=1.298;
    const dy=y-apex;
    const slopeBand=dy>0?.072:.044;
    const teardrop=Math.exp(-((dy/slopeBand)**2))*(1-.18*THREE.MathUtils.smoothstep(y,1.335,1.410));
    const underBust=Math.exp(-(((y-1.242)/.032)**2));
    return .026*cross*teardrop-.0032*cross*underBust;
  }
  function frontAt(y,x=0){const r=radiusAt(y);return r*.65*Math.sqrt(Math.max(.05,1-(x/r)**2))+.003+necklineOffset(y)+chestDrape(y,x);}
  function shell(name,rings,depth,fold,material){
    const positions=[],uv=[],indices=[],colors=[],ny=100,nx=128,y0=rings[0][0],y1=rings.at(-1)[0];
    for(let j=0;j<=ny;j++){
      const t=j/ny,y=THREE.MathUtils.lerp(y0,y1,t),r=radiusAt(y,rings);
      for(let i=0;i<=nx;i++){
        const a=i/nx*Math.PI*2,amplitude=fold*(1-t)**1.1;
        const waistFold=Math.exp(-(((t-.11-.085*Math.sin(3*a+.5))/.050)**2));
        const upperFold=Math.exp(-(((t-.36-.14*Math.cos(2*a))/.046)**2));
        const tuck=name==='tailored-blouse'?(.005*waistFold+.0028*upperFold)*(.18+.82*Math.sin(a*2)**2):0;
        const backAngle=Math.atan2(Math.sin(a-Math.PI),Math.cos(a-Math.PI));
        const back=name==='tailored-blouse'?Math.max(0,-Math.cos(a)):0;
        // Clean, tailored back darts without noisy crumpled-tissue wrinkles.
        const dart=(Math.abs(backAngle)-(.47+.16*t))/.16;
        const gather=back*Math.exp(-(((t-.27)/.28)**2));
        const centerPleat=back*Math.exp(-(((t-.60)/.24)**2))
          *(.0010*Math.exp(-(((Math.abs(backAngle)-.125)/.11)**2))
            -.0008*Math.exp(-((backAngle/.095)**2)));
        const dartValley=gather*Math.exp(-((dart/.72)**2));
        const dartRidge=gather*Math.exp(-(((dart+.90)/1.15)**2));
        const crossover=back*Math.exp(-(((Math.abs(backAngle)-.82)/.40)**2))
          *Math.exp(-(((t-.26-.13*Math.abs(backAngle))/.065)**2));
        const backFold=.0022*dartRidge-.0015*dartValley+.0010*crossover+centerPleat;
        const pleat=backFold-tuck*.55+Math.sin(a*16+.11)*amplitude*.45+.32*Math.sin(a*7+.5)*amplitude*.55;
        const x=Math.sin(a)*(r+pleat),front=Math.max(0,Math.cos(a));
        const bust=name==='tailored-blouse'?chestDrape(y,x)*front**1.3:0;
        // Soft clean AO at waistband and subtle tailored back darts.
        const occlusion=name==='tailored-blouse'
          ?.028*dartValley+.010*crossover+.038*(1-THREE.MathUtils.smoothstep(t,.025,.12))+.022*tuck/.0078:0;
        colors.push(1-occlusion,1-occlusion*1.18,1-occlusion*.88);
        positions.push(x,y,Math.cos(a)*(r*depth+pleat)+necklineOffset(y)+bust);uv.push(i/nx,t);
        if(i&&j){const k=j*(nx+1)+i,b=k-nx-1;indices.push(k-1,b-1,b,k-1,b,k);}
      }
    }
    const geometry=new THREE.BufferGeometry();geometry.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));geometry.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));geometry.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));geometry.setIndex(indices);geometry.computeVertexNormals();return add(name,geometry,material);
  }
  // Across the set-in sleeve seam both sides turn over the same deltoid.
  // Blend only its cap; keep the underarm and hanging sleeve independently shaded.
  function softenShoulders(mesh){
    const pts=mesh.geometry.attributes.position,normals=mesh.geometry.attributes.normal;
    const n=new THREE.Vector3(),cap=new THREE.Vector3();
    for(let i=0;i<pts.count;i++){
      const x=pts.getX(i),y=pts.getY(i),z=pts.getZ(i);
      const side=THREE.MathUtils.smoothstep(Math.abs(x),.075,.106);
      const weight=side*THREE.MathUtils.smoothstep(y,1.338,1.399);
      if(!weight)continue;
      cap.set((x-Math.sign(x)*.101)/.045**2,(y-1.372)/.061**2,(z+.003)/.046**2).normalize();
      n.fromBufferAttribute(normals,i).lerp(cap,weight*.97).normalize();
      normals.setXYZ(i,n.x,n.y,n.z);
    }
  }
  const blouse=shell('tailored-blouse',torsoRings,.65,.0018,ivory);
  softenShoulders(blouse);
  const needle=new THREE.Raycaster(),towardCloth=new THREE.Vector3(0,0,-1);
  function stitchDepth(x,y){
    needle.set(new THREE.Vector3(x,y,.25),towardCloth);
    return needle.intersectObject(blouse)[0]?.point.z??frontAt(y,x);
  }
  group.userData.skirt=addSkirt(group);
  shell('collar-stand',[[1.458,.045],[1.469,.037],[1.480,.033],[1.481,.030]],.79,0,collarCloth);
  // The yoke seam wraps around the back between the two shoulder blades.
  const yoke=[];
  for(let i=0;i<=48;i++){
    const a=Math.PI*(.57+.86*i/48),y=1.404-.019*Math.sin(Math.PI*i/48),r=radiusAt(y);
    yoke.push(new THREE.Vector3(Math.sin(a)*(r+.001),y,Math.cos(a)*(.65*r+.001)));
  }
  add('back-yoke-seam',new THREE.TubeGeometry(new THREE.CatmullRomCurve3(yoke),48,.00055,6,false),seam,0);
  for(const sign of [-1,1]){
    const {wrist:end,axis}=wristFrame(sign);
    const cuffLength=.054;
    const cuffTop=end.clone().addScaledVector(axis,-cuffLength);
    const path=[[sign*.080,1.418,-.004],[sign*.112,1.404,-.003],[sign*.132,1.360,.000],
      [sign*.150,1.302,.003],[sign*.172,1.254,.008],[sign*.185,1.224,.012],
      [sign*.203,1.171,.026],[...cuffTop.clone().addScaledVector(axis,-.025)],
      [...cuffTop.clone().addScaledVector(axis,-.009)], [...cuffTop.clone().addScaledVector(axis,.003)]];
    softenShoulders(add('gathered-sleeve',sleeveGeometry(path,[.015,.030,.034,.030,.030,.032,.035,.039,.034,.026]),sleeveCloth,0));
    // A tapered cuff wraps the forearm. Button placement uses its local frame.
    const orientation=new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0,1,0),axis);
    const outward=new THREE.Vector3(sign*.37,0,.93).projectOnPlane(axis).normalize();
    const cuffCenter=end.clone().addScaledVector(axis,-cuffLength*.5);
    const cuff=new THREE.CylinderGeometry(.022,.029,cuffLength,56,4,true);
    cuff.applyQuaternion(orientation);cuff.translate(...cuffCenter);
    add('folded-cuff',cuff,collarCloth,.0004);
    // Turn the cotton back inside the opening. Keep the narrow gap around
    // the wrist shaded when the arm is seen from below.
    const facing=new THREE.LatheGeometry([
      new THREE.Vector2(.022,.0000),new THREE.Vector2(.0213,.00045),
      new THREE.Vector2(.0202,.00012),new THREE.Vector2(.019,-.007)
    ],56);
    facing.applyQuaternion(orientation);facing.translate(...end);
    add('inside-cuff-fold',facing,seam,0);
    for(const [along,r] of [[-cuffLength+.002,.0288],[-.002,.0223]]){
      const ring=new THREE.TorusGeometry(r,.00042,6,56);
      ring.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0,0,1),axis));
      ring.translate(...end.clone().addScaledVector(axis,along));add('cuff-topstitch',ring,seam,0);
    }
    for(let n=0;n<2;n++){
      const button=new THREE.Mesh(sphere,collarCloth);
      button.scale.set(.0027,.0027,.0010);
      button.quaternion.setFromUnitVectors(new THREE.Vector3(0,0,1),outward);
      button.position.copy(end).addScaledVector(axis,-.040+n*.025).addScaledVector(outward,.0272-n*.0032);
      group.add(button);
      const thread=new THREE.Mesh(sphere,seam);
      thread.quaternion.copy(button.quaternion);thread.scale.set(.0004,.0008,.00024);
      thread.position.copy(button.position).addScaledVector(outward,.00092);group.add(thread);
    }
  }
  for(const sign of [-1,1]){
    const shape=new THREE.Shape();shape.moveTo(sign*.002,1.464);shape.bezierCurveTo(sign*.013,1.478,sign*.032,1.477,sign*.042,1.465);shape.bezierCurveTo(sign*.056,1.455,sign*.066,1.438,sign*.052,1.429);shape.quadraticCurveTo(sign*.031,1.427,sign*.006,1.444);shape.closePath();
    const collar=new THREE.ExtrudeGeometry(shape,{depth:.0014,bevelEnabled:true,bevelSize:.0006,bevelThickness:.0005,bevelSegments:5,curveSegments:64});const p=collar.attributes.position;for(let i=0;i<p.count;i++)p.setZ(i,p.getZ(i)+frontAt(p.getY(i),p.getX(i))+.002);collar.computeVertexNormals();add('peter-pan-collar',collar,collarCloth,.0004);
  }
  // Two rows of fine topstitching turn over with the collar.
  for(const sign of [-1,1]){
    const edge=new THREE.CubicBezierCurve(
      new THREE.Vector2(.049,1.455),new THREE.Vector2(.063,1.423),
      new THREE.Vector2(.042,1.427),new THREE.Vector2(.009,1.444));
    const points=edge.getPoints(32).map(p=>new THREE.Vector3(sign*p.x,p.y,frontAt(p.y,p.x)+.0037));
    add('collar-topstitch',new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points),32,.00029,5,false),seam,0);
  }
  // Narrow paired tucks release below the yoke and disappear just above the waist.
  for(const sign of [-1,1])for(const spacing of [.014,.021]){
    const ridge=[],ditch=[];
    for(let j=0;j<=32;j++){
      const t=j/32,y=1.226+.2*t,x=sign*(spacing+.003*Math.sin(Math.PI*t));
      ridge.push(new THREE.Vector3(x,y,stitchDepth(x,y)+.00043));
      ditch.push(new THREE.Vector3(x+sign*.00072,y,stitchDepth(x+sign*.00072,y)+.00025));
    }
    add('blouse-pintuck',new THREE.TubeGeometry(new THREE.CatmullRomCurve3(ridge),32,.00088,6,false),collarCloth,0);
    add('blouse-pintuck-stitch',new THREE.TubeGeometry(new THREE.CatmullRomCurve3(ditch),32,.00038,5,false),seam,0);
  }
  const placketPoints=[];for(let y=1.205;y<=1.445;y+=.005)placketPoints.push([0,y,frontAt(y)+.001]);add('button-placket',ribbonGeometry(placketPoints,.005),collarCloth,.00015);
  const seamPath=placketPoints.map(([x,y,z])=>new THREE.Vector3(x+.0045,y,z+.00045));
  add('placket-edge',new THREE.TubeGeometry(new THREE.CatmullRomCurve3(seamPath),70,.00032,5,false),seam,0);
  for(const y of [1.248,1.291,1.334,1.377]){
    const geometry=new THREE.CylinderGeometry(.0031,.00335,.0012,28);geometry.rotateX(Math.PI/2);geometry.translate(0,y,frontAt(y)+.004);add('mother-of-pearl-button',geometry,pearlButton,.00031);
    const rim=new THREE.TorusGeometry(.00265,.00026,5,28);
    rim.translate(0,y,frontAt(y)+.00465);add('engraved-button-rim',rim,seam,0);
    for(const x of [-.00078,.00078]){const hole=new THREE.Mesh(sphere,seam);hole.scale.set(.00042,.00042,.00017);hole.position.set(x,y,frontAt(y)+.00474);group.add(hole);}
  }
  for(const sign of [-1,1]){
    add('neck-ribbon-loop',ribbonGeometry([[0,1.438,frontAt(1.438)+.005],[sign*.026,1.451,frontAt(1.451,.026)+.010],[sign*.044,1.443,frontAt(1.443,.044)+.010],[sign*.027,1.428,frontAt(1.428,.027)+.009],[0,1.438,frontAt(1.438)+.006]],.0052,'bow'),black,.00018);
    add('neck-ribbon-tail',ribbonGeometry([[sign*.004,1.436,frontAt(1.436)+.006],[sign*.009,1.402,frontAt(1.402)+.005],[sign*(sign>0?.021:.015),1.348+(sign>0?.006:0),frontAt(1.348)+.006]],.0056,'tail'),black,.00018);
  }
  const knot=new THREE.Mesh(new THREE.SphereGeometry(1,16,12),black);knot.scale.set(.0062,.0072,.0038);knot.position.set(0,1.438,frontAt(1.438)+.0088);knot.castShadow=knot.receiveShadow=true;group.add(knot);
  const handSkin=illustratedMaterial({color:'#f2d6c8',roughness:.58,sheen:.30,sheenRoughness:.78,sheenColor:'#ffd0be',specularIntensity:.18,envMapIntensity:.52,vertexColors:true});
  handSkin.emissive=new THREE.Color('#38201e');
  handSkin.emissiveIntensity=.08;
  handSkin.onBeforeCompile=shader=>{applyWrapDiffuse(shader,.58,'vec3(1.0, 0.76, 0.74)');};
  handSkin.customProgramCacheKey=()=>'silk-pbr-hand-v1';
  const nail=illustratedMaterial({color:'#ebd0ce',roughness:.24,clearcoat:.95,clearcoatRoughness:.09,specularIntensity:.85,envMapIntensity:1.15,sheen:0});
  // Render the nail bed, soft lateral folds, and physical glossy plate.
  nail.onBeforeCompile=shader=>{
    shader.vertexShader='varying vec2 vNailUv;\n'+shader.vertexShader.replace('#include <uv_vertex>','#include <uv_vertex>\nvNailUv=uv;');
    shader.fragmentShader='varying vec2 vNailUv;\n'+shader.fragmentShader.replace('#include <color_fragment>',`#include <color_fragment>
      vec2 plate=clamp(vNailUv,0.,1.);
      float lateral=abs(2.*plate.x-1.);
      float rim=smoothstep(.77,.99,lateral);
      float cuticle=1.-smoothstep(.065,.25,plate.y-.14*lateral*lateral);
      diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.56,.34,.36),.16*rim+.24*cuticle);
      diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.98,.92,.90),.28*smoothstep(.86,.99,plate.y));`);
  };
  nail.customProgramCacheKey=()=>'silk-pbr-nail-v1';
  const readyHands=fetch('/models/hands.json').then(r=>{if(!r.ok)throw new Error('缺少双手网格，请运行 node tools/prepare-hands.mjs');return r.json();}).then(data=>{
    for(const part of data.parts){const geometry=new THREE.BufferGeometry();geometry.setAttribute('position',new THREE.Float32BufferAttribute(part.positions,3));geometry.setIndex(part.indices);geometry.computeVertexNormals();if(part.nailStart!==undefined){
        // The baked colours are anchored to each joint and palmar pad.
        const tints=part.colors??new Uint8Array(part.positions.length).fill(255);
        geometry.setAttribute('color',new THREE.Uint8BufferAttribute(tints,3,true));
        if(part.nailUV)geometry.setAttribute('uv',new THREE.Uint8BufferAttribute(part.nailUV,2,true));
        geometry.addGroup(0,part.nailStart,0);
        geometry.addGroup(part.nailStart,part.indices.length-part.nailStart,1);
        add(part.name,geometry,[handSkin,nail],.00012);
      }else {
        const neck=geometry.attributes.position;
        for(let i=0;i<neck.count;i++){
          const y=neck.getY(i),z=neck.getZ(i);
          const waist=Math.exp(-(((y-1.492)/.027)**2));
          neck.setX(i,neck.getX(i)*(1-.071*waist));
          neck.setZ(i,z-.003*waist*THREE.MathUtils.smoothstep(z,-.012,.043));
        }
        geometry.computeVertexNormals();
        poseHeadGeometry(geometry);
        outlinedMesh(group,geometry,neckSkin,{name:part.name,castShadow:true,receiveShadow:false});
      }}
  });
  group.userData.ready=Promise.all([createDetailedHead().then(head=>group.add(head)),readyHands]);return group;
}
