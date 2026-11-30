import * as THREE from 'three';
import {illustratedMaterial} from './toon.js';
import {closedLidHeight} from './face-motion.js';
import {bindFaceCoordinates, faceToon} from './face-toon.js';

// Fine contours follow the real eye and mouth openings of the facial mesh.
export function addFaceDetails(parent,source,geometry){
  const eyes=[], mouthColumns=[], mouthRows=12;
  const count=source.positions.length/3,edges=new Map(),adj=new Map();
  for(let f=0;f<source.indices.length;f+=3)for(let k=0;k<3;k++){
    const a=source.indices[f+k],b=source.indices[f+(k+1)%3],key=Math.min(a,b)*count+Math.max(a,b);
    if(edges.has(key))edges.get(key).count++;else edges.set(key,{a,b,count:1});
  }
  for(const e of edges.values())if(e.count===1)for(const[a,b]of[[e.a,e.b],[e.b,e.a]]){if(!adj.has(a))adj.set(a,[]);adj.get(a).push(b);}
  const loops=[],seen=new Set();
  for(const start of adj.keys()){
    if(seen.has(start))continue;
    const loop=[],queue=[start];seen.add(start);
    for(let j=0;j<queue.length;j++)for(const next of adj.get(queue[j])??[])if(!seen.has(next)){seen.add(next);queue.push(next);}
    let previous=-1,current=start;
    for(let j=0;j<queue.length;j++){loop.push(current);const next=(adj.get(current)??[]).find(i=>i!==previous);previous=current;current=next;if(current===undefined||current===start)break;}
    if(loop.length>12)loops.push(loop);
  }
  const pos=geometry.attributes.position;
  const point=i=>new THREE.Vector3().fromBufferAttribute(pos,i);
  const mean=(loop,c)=>loop.reduce((s,i)=>s+source.positions[i*3+c],0)/loop.length;
  const ink=illustratedMaterial({color:'#342428',roughness:.72,sheen:.1,specularIntensity:.15}),lowerInk=illustratedMaterial({color:'#b88f92',roughness:.78,sheen:.1,specularIntensity:.1}),brow=illustratedMaterial({color:'#6e6272',roughness:.85,sheen:.15,specularIntensity:.1});
  const face=new THREE.Mesh(geometry,new THREE.MeshBasicMaterial({side:THREE.DoubleSide}));face.updateMatrixWorld();
  const ray=new THREE.Raycaster();
  function frontZ(x,y){ray.set(new THREE.Vector3(x,y,.3),new THREE.Vector3(0,0,-1));return (ray.intersectObject(face)[0]?.point.z??.045)+.00065;}
  const lidMaterial=faceToon({noseAccent:0});
  const skinTone=new THREE.Color('#fff3eb');
  const wetRimTone=new THREE.Color('#dcaeae');
  function lidRim(path,upper) {
    const curve=new THREE.CatmullRomCurve3(path);
    const positions=[], colors=[], indices=[];
    const sections=56, rows=5;
    const reverse=(path.at(-1).x>path[0].x)===upper;
    for(let j=0;j<=sections;j++){
      const t=j/sections, p=curve.getPoint(t);
      const taper=Math.sin(Math.PI*t)**.63;
        const width=taper*(upper?.0041:.0018);
      for(let row=0;row<rows;row++){
        const u=row/(rows-1);
        const y=p.y+(upper?1:-1)*width*u;
        const ridge=p.z+taper*(upper?.0011:.00055+(upper?.0014:.0006)*Math.sin(Math.PI*u));
        const contact=frontZ(p.x,y)-.00078;
        const z=THREE.MathUtils.lerp(ridge,contact,THREE.MathUtils.smoothstep(u,.57,1));
        positions.push(p.x,y,z);
        const tint=(1-THREE.MathUtils.smoothstep(u,.10,.82))*taper*(upper?.35:.43);
        colors.push(...skinTone.clone().lerp(wetRimTone,tint));
        if(j && row){
          const i=j*rows+row;
          if(reverse) indices.push(i-rows-1,i-1,i-rows,i-rows,i-1,i);
          else indices.push(i-rows-1,i-rows,i-1,i-rows,i,i-1);
        }
      }
    }
    const geometry=new THREE.BufferGeometry();
    geometry.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
    geometry.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
    bindFaceCoordinates(geometry);
    const mesh=new THREE.Mesh(geometry,lidMaterial);
    mesh.name=upper?'upper-lid-volume':'lower-eyelid-volume';
    parent.add(mesh);
  }
  function contour(points,thickness,material,name,lift=.0026){
    const curve=new THREE.CatmullRomCurve3(points),positions=[],indices=[];
    for(let j=0;j<=80;j++){
      const t=j/80,p=curve.getPoint(t),d=curve.getTangent(t),normal=new THREE.Vector3(-d.y,d.x,0).normalize();if(normal.y<0)normal.negate();
      const weight=name==='upper-eyelid-contour'?.60+.54*Math.sin(t*Math.PI*.75):1;
      const width=weight*thickness*Math.sin(Math.PI*(.06+t*.88))**.55;
      for(const across of [-1,0,1]){
        const q=p.clone().addScaledVector(normal,width*across);
        q.z+=lift+(1-across*across)*width*.42;
        positions.push(...q);
      }
      if(j){for(let k=j*3;k<j*3+2;k++) indices.push(k-3,k-2,k,k-2,k+1,k);}
    }
    const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));g.setIndex(indices);g.computeVertexNormals();const mesh=new THREE.Mesh(g,material);mesh.name=name;parent.add(mesh);return curve;
  }
  const eyeLoops=loops.filter(loop=>mean(loop,2)>.5&&mean(loop,1)>20.6&&mean(loop,1)<21.1&&Math.abs(mean(loop,0))>.25&&Math.abs(mean(loop,0))<.75);
  for(const loop of eyeLoops){
    let inner=0,outer=0;for(let j=0;j<loop.length;j++){if(Math.abs(source.positions[loop[j]*3])<Math.abs(source.positions[loop[inner]*3]))inner=j;if(Math.abs(source.positions[loop[j]*3])>Math.abs(source.positions[loop[outer]*3]))outer=j;}
    const paths=[];for(const step of [-1,1]){const path=[];for(let j=inner;;j=(j+step+loop.length)%loop.length){path.push(point(loop[j]));if(j===outer)break;}paths.push(path);}
    const eye={inner:point(loop[inner]),outer:point(loop[outer])};
    eyes.push(eye);
    paths.sort((a,b)=>b.reduce((s,p)=>s+p.y,0)/b.length-a.reduce((s,p)=>s+p.y,0)/a.length);
    lidRim(paths[0],true);
    lidRim(paths[1],false);
    const upper=contour(paths[0],.00148,ink,'upper-eyelid-contour',.00215);
    const creasePoints=Array.from({length:15},(_,j)=>{
      const p=upper.getPoint(j/14);
      p.y=closedLidHeight(eye,(p.x-eye.inner.x)/(eye.outer.x-eye.inner.x));
      // The compressed eyelid can bring skin from either side of the
      // opening forward. Place the crease over that swept surface.
      p.z=Math.max(p.z,frontZ(p.x,p.y-.008),frontZ(p.x,p.y),frontZ(p.x,p.y+.008));
      return p;
    });
    contour(creasePoints,.00094,ink,'closed-lid-line',.0036);
    parent.children.at(-1).visible=false;
    const lower=paths[1], outerCorner=lower.slice(Math.floor(lower.length*.68));
    contour(outerCorner,.00029,lowerInk,'lower-eyelid-contour',.00194);
    const socketMaterial=illustratedMaterial({color:'#c99a94',roughness:.72,sheen:.2,specularIntensity:.1});
    const crease=paths[0].map((p,i,points)=>{
      const rise=.00347+.00124*Math.sin(i/(points.length-1)*Math.PI);
      return new THREE.Vector3(p.x,p.y+rise,frontZ(p.x,p.y+rise));
    });
    contour(crease.slice(2,-3),.00034,socketMaterial,'eyelid-fold',.00032);
    const sign=Math.sign(mean(loop,0));
    // Root the tapered lash fans on the same curved ridge as the upper lid.
    for(const [t,length,rise] of [[.72,.0012,.00135],[.84,.0029,.00255],[.925,.00365,.00216],[.978,.00325,.00112]]){
      const start=upper.getPoint(t-.035),end=upper.getPoint(Math.min(1,t+.045));
      start.z+=.00255;end.z+=.00255;
      const tip=end.clone().add(new THREE.Vector3(sign*length,rise,.0001));
      const root=start.clone().lerp(end,.5);
      const halfWidth=start.distanceTo(end)*.49;
      const spine=new THREE.QuadraticBezierCurve3(root,root.clone().lerp(tip,.60)
        .add(new THREE.Vector3(sign*length*.18,-rise*.17,.00048)),tip);
      const vertices=[],faces=[],steps=8;
      for(let i=0;i<=steps;i++){
        const u=i/steps,p=spine.getPoint(u),d=spine.getTangent(u);
        const across=new THREE.Vector3(-d.y,d.x,0).normalize();
        const w=halfWidth*Math.max(.015,(1-u)**1.32);
        vertices.push(...p.clone().addScaledVector(across,-w),...p.clone().addScaledVector(across,w));
        if(i){const n=2*i;faces.push(n-2,n-1,n,n-1,n+1,n);}
      }
      const g=new THREE.BufferGeometry();
      g.setAttribute('position',new THREE.Float32BufferAttribute(vertices,3));
      g.setIndex(faces);g.computeVertexNormals();
      const lash=new THREE.Mesh(g,ink);lash.name='tapered-upper-lash';parent.add(lash);
    }
    const duct=paths[1].slice(0,3);
    if(duct.length>1)contour(duct,.00035,lowerInk,'inner-canthus',.0015);
    const browPoints=[];for(let j=0;j<=8;j++){const t=j/8,x=sign*(.021+t*.043),y=1.638+Math.sin(t*Math.PI)*.004-t*.0015;browPoints.push(new THREE.Vector3(x,y,frontZ(x,y)));}contour(browPoints,.00082,brow,'soft-eyebrow');
  }
  const mouth=loops.find(loop=>mean(loop,2)>.75&&mean(loop,1)>20&&mean(loop,1)<20.25);
  if(mouth){
    const boundary=mouth.map(point);
    const xs=boundary.map(p=>p.x),minX=Math.min(...xs),maxX=Math.max(...xs);
    const positions=[],colors=[],indices=[];
    const lipSkin=new THREE.Color('#efd4c6'),upper=new THREE.Color('#da9692');
    const meeting=new THREE.Color('#985a68'),lower=new THREE.Color('#e6a8a2');
    const lowerLipLight=new THREE.Color('#eab4ad');
    const cavity=new THREE.Color('#70394a'),insideLower=new THREE.Color('#ae6271');
    const rows=mouthRows;
    for(let j=0;j<=64;j++){
      const t=(j+.017)/64.034,x=THREE.MathUtils.lerp(minX,maxX,t),crossings=[];
      for(let k=0;k<boundary.length;k++){
        const a=boundary[k],b=boundary[(k+1)%boundary.length];
        if((a.x>x)===(b.x>x))continue;
        crossings.push(a.clone().lerp(b,(x-a.x)/(b.x-a.x)));
      }
      if(crossings.length<2)continue;
      crossings.sort((a,b)=>a.y-b.y);
      const high=crossings.at(-1),low=crossings[0],u=2*t-1;
      const fullness=Math.sin(Math.PI*t)**.76;
      const cupid=.74+.26*Math.exp(-(((Math.abs(u)-.29)/.20)**2));
      const seam=THREE.MathUtils.lerp(low.y,high.y,.56)+.00042*fullness*u*u;
      mouthColumns.push({x,y:seam,fullness,corner:Math.abs(u)});
      const centerLight=Math.exp(-((u/.33)**2));
      const lowerEdge=lower.clone().lerp(lipSkin,.66);
      const cornerFade=THREE.MathUtils.smoothstep(Math.abs(u),.27,.76);
      const path=[
        [high.y+.00135*fullness*cupid,.00012,lipSkin],
        [high.y+.00042*fullness,.00058,upper.clone().lerp(lipSkin,.38)],
        [THREE.MathUtils.lerp(high.y,seam,.42),.00167,upper],
        [THREE.MathUtils.lerp(high.y,seam,.90),.00115,upper.clone().lerp(meeting,.36)],
        [seam,.00102,meeting.clone().lerp(upper,.22+.45*Math.abs(u))],
        [seam,.00069,cavity],
        [seam,.00069,insideLower],
        [seam,.00102,meeting.clone().lerp(lower,.24)],
        [THREE.MathUtils.lerp(seam,low.y,.14),.00131,lower.clone().lerp(meeting,.20)],
        [THREE.MathUtils.lerp(seam,low.y,.75),.00154,lower.clone().lerp(lowerLipLight,.37*centerLight)
          .lerp(lipSkin,.33*Math.abs(u))],
        [low.y-.00044*fullness,.00056,lowerEdge],
        [low.y-.00130*fullness,.00012,lipSkin],
      ];
      for(const [row,[y,depth,tone]] of path.entries()){
        const blend=THREE.MathUtils.clamp((high.y-y)/Math.max(.00001,high.y-low.y),0,1);
        const z=THREE.MathUtils.lerp(high.z,low.z,blend);
        let raised=z+.00030+fullness*(depth+.00063);
        if(row>=rows-2){
          // Seat the outer rim inside the adjacent face so it cannot catch
          // the key light as a raised strip below the lower lip.
          ray.set(new THREE.Vector3(x,y,.3),new THREE.Vector3(0,0,-1));
          const skin=ray.intersectObject(face)[0];
          if(skin){
            const contact=skin.point.z-.00018;
            const rimWeight=row===rows-1?1:cornerFade;
            raised=THREE.MathUtils.lerp(raised,Math.min(raised,contact),rimWeight);
          }
        }
        positions.push(x,y,raised);
        colors.push(...tone.clone().lerp(lipSkin,.45*(1.-fullness)));
      }
      const base=positions.length/3-rows;
      if(base)for(let k=0;k<rows-1;k++)indices.push(base-rows+k,base+k+1,base+k,base-rows+k,base-rows+k+1,base+k+1);
    }
    const lips=new THREE.BufferGeometry();
    lips.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
    lips.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
    lips.setIndex(indices);lips.computeVertexNormals();
    bindFaceCoordinates(lips);
    const lipMesh=new THREE.Mesh(lips,faceToon({roughness:.60,clearcoat:0,sheen:.16,jawShade:0,fringeShadow:0,emissive:'#401d22',emissiveIntensity:.07}));
    lipMesh.receiveShadow=true;
    lipMesh.name='soft-closed-lips';parent.add(lipMesh);
  }
  face.material.dispose();
  return {eyes,mouthColumns,mouthRows};
}
