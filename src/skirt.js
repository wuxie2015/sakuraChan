import * as THREE from 'three';
import {fabricNormalMap, illustratedMaterial, outlinedMesh} from './toon.js';

const waist=1.19, hem=.688;
const tau=2*Math.PI;

// Each gore is cut on the bias. The texture stays at the same physical scale
// at the hip and at the hem, and the folded returns carry their own shadow.
function checkedWool(){
  const size=512,canvas=document.createElement('canvas');
  canvas.width=canvas.height=size;
  const ctx=canvas.getContext('2d'),pixels=ctx.createImageData(size,size);
  for(let y=0;y<size;y++)for(let x=0;x<size;x++){
    let value=0;
    for(const phase of [(x+y)%size,(x-y+size)%size]){
      if(phase<61)value-=7;
      if(phase<12)value-=5;
      if(phase>78 && phase<89)value+=57;
      if(phase>99 && phase<104)value+=18;
      if(phase>296 && phase<310)value+=12;
      if(phase>324 && phase<328)value-=19;
    }
    const thread=((x+2*y)%7<3?1:-1)*2;
    const i=(y*size+x)*4;
    pixels.data.set([151+value+thread,144+value+thread,161+value+thread,255],i);
  }
  ctx.putImageData(pixels,0,0);
  const texture=new THREE.CanvasTexture(canvas);texture.colorSpace=THREE.SRGBColorSpace;
  texture.wrapS=texture.wrapT=THREE.RepeatWrapping;texture.anisotropy=8;
  return texture;
}

// Back-panel darts open at different heights as the cloth passes the seat.
// Each return has a broad outward roll and a narrower underfold in its lee.
const rearDarts=[
  {axis:-.95,start:.18,end:.89,depth:.015,width:.18,slant:-.085},
  {axis:-.49,start:.045,end:.79,depth:.025,width:.22,slant:.11},
  {axis:.025,start:.39,end:.96,depth:.012,width:.145,slant:-.09},
  {axis:.46,start:.10,end:.82,depth:.024,width:.20,slant:-.075},
  {axis:1.00,start:.30,end:.94,depth:.016,width:.16,slant:.07},
];
function rearDrape(t,a){
  const backAngle=Math.atan2(Math.sin(a-Math.PI),Math.cos(a-Math.PI));
  let lift=0,turn=0,occlusion=0,hemHeight=0;
  if(Math.abs(backAngle)>1.58)return {lift,turn,occlusion,hemHeight};
  for(const dart of rearDarts){
    const release=THREE.MathUtils.smoothstep(t,dart.start,dart.end);
    const axis=dart.axis+dart.slant*(1-t)+.025*Math.sin(Math.PI*t+dart.axis);
    const path=(backAngle-axis)/dart.width;
    const valley=Math.exp(-((path/.49)**2)),roll=Math.exp(-(((path+.90)/.85)**2));
    lift+=dart.depth*release*(roll-.72*valley);
    turn+=.027*release*(roll-valley);
    occlusion+=release*(.275*valley+.055*Math.exp(-(((path-.42)/.9)**2))-.025*roll);
    hemHeight+=t**3*(.0040*valley-.0035*roll);
  }
  return {lift,turn,occlusion,hemHeight};
}

// The two long knife returns spring open immediately below the waistband.
// Their lips turn back over the inset on either edge of the broad front gore.
function frontDrape(t,angle){
  const axis=.55+.09*t+.025*Math.sin(t*Math.PI);
  const d=Math.abs(angle)-axis;
  const open=.66*THREE.MathUtils.smoothstep(t,.005,.12)
    +.34*THREE.MathUtils.smoothstep(t,.12,.7);
  const width=.081+.040*t;
  const returnWall=Math.exp(-((d/width)**2));
  const lip=Math.exp(-(((d+width*1.39)/(width*1.12))**2));
  const shoulder=Math.exp(-(((d-width*2.10)/(width*1.58))**2));
  const relief=.023*lip-.011*returnWall+.007*shoulder;
  const turn=.020*open*Math.sign(angle)*(returnWall-lip);
  const occlusion=open*(.49*returnWall+.088*Math.exp(-(((d-.11)/.18)**2))-.054*lip);
  return {lift:open*relief,turn,occlusion,hem:t*t*(.0043*returnWall-.004*lip)};
}

function skirtPoint(t,a,inset=0){
  const wave=10*a+.65*Math.sin(3*a)+.24*t+.16*t*Math.sin(2*a);
  const returnFold=Math.exp(-((Math.sin(wave/2)/.31)**2));
  const fullness=.023*THREE.MathUtils.smoothstep(t,.025,.78);
  const angle=Math.atan2(Math.sin(a),Math.cos(a));
  const frontPanel=1-THREE.MathUtils.smoothstep(Math.abs(angle),.55,.84);
  const rear=rearDrape(t,a),backWeight=THREE.MathUtils.smoothstep(-Math.cos(a),.05,.8);
  const fold=rear.lift+fullness*(1-.80*backWeight)*(1-.9*frontPanel)*(.67*Math.cos(wave-.72)-.72*returnFold);
  const hipEase=.018*THREE.MathUtils.smoothstep(t,.018,.34)*(1-t)**1.6;
  // The forward quarter-panels pass across the bent thigh. Release the
  // inward-facing pleat here without widening its fixed waist or hem.
  const thighEase=.008*Math.exp(-(((t-.42)/.16)**2)-(((Math.abs(angle)-.96)/.51)**2));
  const radius=thighEase+.092+.151*(.87*t+.13*Math.sin(t*Math.PI/2))+hipEase;
  const seatAllowance=.007*Math.exp(-(((t-.19)/.12)**2))*Math.max(0,-Math.cos(a));
  const centerDrop=.005*frontPanel*(1-.20*Math.min(1,(angle/.40)**2));
  const dip=t**2*(.0042*Math.cos(wave)+.0036*Math.sin(3*a+.4)-centerDrop);
  const front=frontDrape(t,angle);
  const crest=front.lift,displacedAngle=a+rear.turn+front.turn;
  return [Math.sin(displacedAngle)*(radius+fold+crest-inset),waist-(waist-hem)*t+dip+rear.hemHeight+front.hem,
    Math.cos(displacedAngle)*((.665+.10*THREE.MathUtils.smoothstep(t,0,.4))*radius+fold+crest-inset)-.007*Math.sin(t*Math.PI)-seatAllowance];
}

export function skirtGeometry(){
  const positions=[],uv=[],indices=[],colors=[],panels=8,rows=60,cols=36;
  for(let panel=0;panel<panels;panel++){
    const start=positions.length/3;
    for(let j=0;j<=rows;j++){
      const t=j/rows, points=[], arc=[0];
      for(let i=0;i<=cols;i++){
        const a=tau*(panel+i/cols-.5)/panels;
        const p=new THREE.Vector3(...skirtPoint(t,a));points.push(p);
        if(i)arc.push(arc[i-1]+p.distanceTo(points[i-1]));
      }
      for(let i=0;i<=cols;i++){
        const u=i/cols,a=tau*(panel+u-.5)/panels;
        positions.push(...points[i]);
        // Measure the fabric on the folded surface before matching adjacent gores.
        const unfolded=arc[i]-.5*arc[cols], radius=.092+.151*t;
        const angle=(u-.5)*tau/panels;
        uv.push((panel%2?-1:1)*unfolded/.052,(t*(waist-hem)+.10*angle*angle*radius)/.052);
        const panelValley=frontDrape(t,Math.atan2(Math.sin(a),Math.cos(a))).occlusion;
        const backWeight=THREE.MathUtils.smoothstep(-Math.cos(a),.05,.8);
        const shadow=(panelValley+rearDrape(t,a).occlusion+(1-.85*backWeight)*Math.exp(-((Math.sin((10*a+.65*Math.sin(3*a)+.24*t+.16*t*Math.sin(2*a))/2)/.29)**2))*(.08+.13*t))*1.18;
        const hemStitch=j===rows-1?.035:0;
        colors.push(1-shadow-hemStitch,1-shadow-hemStitch,1-shadow*.86-hemStitch);
        if(i&&j){const n=start+j*(cols+1)+i,b=n-cols-1;
          indices.push(n-1,b,b-1,n-1,n,b);}
      }
    }
  }
  const g=new THREE.BufferGeometry();
  g.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
  g.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
  g.setIndex(indices);g.computeVertexNormals();
  return g;
}

// The waist stays attached. Windward/leeward panels open and close by
// different amounts, while the lower edge lags the body. The outer shell,
// hem turn-up, outline and picking mesh share the same deformation.
function addDrapeTarget(geometry){
  const position=geometry.getAttribute('position'), delta=new Float32Array(position.count*3);
  for(let i=0;i<position.count;i++){
    const x=position.getX(i), y=position.getY(i), z=position.getZ(i);
    const t=THREE.MathUtils.smoothstep((waist-y)/(waist-hem),.08,1);
    const angle=Math.atan2(x,z/.765);
    const release=t*t;
    const breathing=.0034*release*Math.cos(angle)*Math.sin(5*angle+.35);
    delta[3*i]=.009*release+breathing*Math.sin(angle);
    delta[3*i+1]=.0023*release*Math.sin(angle);
    delta[3*i+2]=breathing*Math.cos(angle);
  }
  const target=new THREE.Float32BufferAttribute(delta,3);
  geometry.morphTargetsRelative=true;
  geometry.morphAttributes.position=[target];
  const bent=geometry.clone(), bentPos=bent.getAttribute('position');
  for(let i=0;i<delta.length;i++)bentPos.array[i]+=delta[i];
  bent.computeVertexNormals();
  const rest=geometry.getAttribute('normal').array, normalDelta=bent.getAttribute('normal');
  for(let i=0;i<rest.length;i++)normalDelta.array[i]-=rest[i];
  geometry.morphAttributes.normal=[normalDelta];
  bent.dispose();
  return geometry;
}

export function addSkirt(group){
  const woolNormal=fabricNormalMap(22,22);
  const outer=outlinedMesh(group,addDrapeTarget(skirtGeometry()),illustratedMaterial({
    color:'#dfd9e4',map:checkedWool(),normalMap:woolNormal,normalScale:.55,
    vertexColors:true,roughness:.88,sheen:.60,sheenRoughness:.78,sheenColor:'#d2c9dc',specularIntensity:.15,
  }),{name:'bias-cut-skirt',castShadow:false,receiveShadow:true});
  // Fold the cloth inward and turn it up with visible tailored wool hem thickness.
  const edge=[],faces=[];
  for(let i=0;i<=288;i++){
    const a=tau*i/288;
    for(const [t,inset] of [[1,0],[1.003,.0018],[1,.0042],[.965,.0046]]){
      const p=skirtPoint(Math.min(t,1),a,inset);
      if(t>1)p[1]-=.0018;
      edge.push(...p);
    }
    if(i)for(let k=0;k<3;k++){const n=i*4+k;faces.push(n-4,n-3,n,n,n-3,n+1);}
  }
  const facing=new THREE.BufferGeometry();facing.setAttribute('position',new THREE.Float32BufferAttribute(edge,3));
  facing.setIndex(faces);facing.computeVertexNormals();
  const inner=outlinedMesh(group,addDrapeTarget(facing),illustratedMaterial({color:'#6e6476',roughness:.90,sheen:.32}),{name:'turned-skirt-hem',castShadow:false,receiveShadow:true});
  // Bind the waist after the darts have been taken up. Follow the skirt surface
  // around the hips to keep the lower edge of the band free of intersections.
  const band=[],bandFaces=[],profile=[[-.033,-.0015],[-.032,.0018],[-.030,.0025],[.012,.0025],[.014,.001]];
  for(let i=0;i<=288;i++){
    const a=tau*i/288;
    for(const [t,inset] of profile){
      const p=skirtPoint(Math.max(t,0),a,-inset);
      if(t<0)p[1]=waist-t*(waist-hem);
      band.push(...p);
    }
    if(i)for(let k=0;k<profile.length-1;k++){
      const n=i*profile.length+k,b=n-profile.length;bandFaces.push(b,b+1,n,n,b+1,n+1);
    }
  }
  const binding=new THREE.BufferGeometry();
  binding.setAttribute('position',new THREE.Float32BufferAttribute(band,3));binding.setIndex(bandFaces);binding.computeVertexNormals();
  outlinedMesh(group,binding,illustratedMaterial({color:'#3b3542',roughness:.78,sheen:.35,sheenColor:'#7e7688'}),{name:'fitted-waistband'});
  const outline=group.getObjectByName('bias-cut-skirt-outline');
  let offset=0,velocity=0;
  outer.userData.resetDrape=()=>{offset=0;velocity=0;outer.userData.updateDrape(0,0);};
  outer.userData.updateDrape=(dt,force)=>{
    const step=Math.min(.04,Math.max(0,dt));
    velocity+=((force-offset)*9-4.6*velocity)*step;
    offset+=velocity*step;
    for(const mesh of [outer,inner,outline])if(mesh)mesh.morphTargetInfluences[0]=offset;
  };
  return outer;
}
