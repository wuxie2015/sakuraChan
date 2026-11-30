import * as THREE from 'three';
import {outlinedMesh} from './toon.js';

// Closed, lens-shaped cross sections let the edge of a lock turn into shade
// as the viewer moves around it. Dimensions use the head group's local space.
export function addTempleHair(parent, hair) {
  const positions=[], colors=[], indices=[], flow=[];
  const sections=76, sides=14;
  // A single smooth scalp under the overlapping locks closes the crown and
  // temples. Its hairline rises under the fringe and descends at the nape.
  const meridians=96, rings=36;
  for(let row=0;row<=rings;row++){
    for(let col=0;col<=meridians;col++){
      const az=THREE.MathUtils.lerp(-Math.PI,Math.PI,col/meridians);
      const temple=THREE.MathUtils.smoothstep(Math.abs(az),.78,1.72);
      const leftFringeRoot=.14*Math.exp(-(((az+.48)/.24)**2));
      const hairline=1.19+.65*temple+.34*THREE.MathUtils.smoothstep(Math.abs(az),1.72,2.65)+leftFringeRoot;
      const polar=hairline*row/rings;
      const sine=Math.sin(polar);
      positions.push(.098*sine*Math.sin(az),1.641+.115*Math.cos(polar),-.012+.100*sine*Math.cos(az));
      const crownShade=.78+.12*THREE.MathUtils.smoothstep(polar,.05,.38);
      colors.push(crownShade,crownShade,crownShade*1.04);flow.push(0,0,0);
      if(row&&col){
        const i=row*(meridians+1)+col,prior=i-meridians-1;
        indices.push(prior-1,i-1,i,prior-1,i,prior);
      }
    }
  }
  for(const kind of ['temple','tie'])for(const sign of [-1,1]){
    for(let layer=0;layer<3;layer++){
      const offset=layer*.005;
      const anchors=kind==='temple' ? [
        [.043+offset,1.700,.018-offset],
        [.065+offset,1.679,.040-offset],
        [.075+offset,1.624,.047-offset],
        [.070+offset,1.554,.048-offset],
        [.073+offset,1.487,.058-offset],
        [.058+offset,1.444,.078-offset],
        [.061+offset*2,1.413+layer*.010,.089-offset],
      ] : [
        // Smooth waist-length side locks flowing cleanly alongside the back hair
        // (eliminates the two awkward mid-back curled hook projections).
        [.087,1.637,-.028],[.094+offset,1.590,-.034-offset],
        [.098+offset,1.515,-.048-offset],[.112+offset,1.425,-.062-offset],
        [.132+offset,1.335,-.072-offset],[.148+offset,1.245,-.078-offset],
        [.156+offset,1.165+layer*.014,-.080-offset],
        [.152+offset,1.105+layer*.018,-.078-offset],
      ];
      // The cheek lock and its two lighter companions share a root. Their
      // paths separate over the cheek and meet again above the collar.
      const cheekSweep=[
        [0,0,0,0,.001,.002,.001],
        [0,.001,.004,.010,.012,.008,.003],
        [0,-.001,-.004,-.008,-.013,-.006,.003]
      ];
      const path=anchors.map(([x,y,z],k)=>{
        if(kind==='tie')return new THREE.Vector3(sign*x,y,z);
        const sideDrift=cheekSweep[layer][k]*(sign>0?.88:1);
        const lift=layer===1?.0025*k:layer===2?-.001*k:0;
        const depth=layer===2?.004*Math.sin(k*Math.PI/6):0;
        return new THREE.Vector3(sign*(x+sideDrift),y+lift,z+depth);
      });
      const curve=new THREE.CatmullRomCurve3(path);
      const start=positions.length/3;
      for(let j=0;j<=sections;j++){
        const t=j/sections,center=curve.getPoint(t),tangent=curve.getTangent(t);
        const across=new THREE.Vector3(-tangent.y,tangent.x,0).normalize();
        const forward=new THREE.Vector3().crossVectors(tangent,across).normalize();
        const body=kind==='temple'?[.0125,.0059,.0033][layer]:(layer===0?.019:.010);
        const width=body*(.018+Math.sin(Math.PI*t)**(layer===0?.70:.90));
        for(let i=0;i<sides;i++){
          const a=i/sides*Math.PI*2, u=Math.cos(a);
          const p=center.clone().addScaledVector(across,width*u)
            .addScaledVector(forward,width*(kind==='temple'?.38:.66)*Math.sin(a));
          positions.push(...p);
          flow.push(u,t,40+layer);
          const shine=.84+.22*Math.exp(-((u+.28)**2)/.07);
          colors.push(shine,shine,.95+.08*shine);
          if(j){const n=start+j*sides+i,m=start+j*sides+(i+1)%sides;
            indices.push(n-sides,m,n,m,n-sides,m-sides);}
        }
      }
    }
  }
  // Long flowing waist-length rear hair matching the semi-realistic reference:
  // sweeps over the shoulders and fans gracefully outward toward the waist.
  const backProfile=new THREE.CatmullRomCurve3([
    new THREE.Vector3(.0006,1.755,.0006),new THREE.Vector3(.020,1.754,.024),new THREE.Vector3(.044,1.745,.052),
    new THREE.Vector3(.073,1.721,.083),new THREE.Vector3(.086,1.675,.096),
    new THREE.Vector3(.092,1.606,.101),new THREE.Vector3(.098,1.515,.096),
    new THREE.Vector3(.126,1.410,.105),new THREE.Vector3(.158,1.290,.108),
    new THREE.Vector3(.176,1.175,.102),new THREE.Vector3(.168,1.080,.090)
  ]);
  // The first layer closes the nape. Above it, wider sections travel past
  // one another at different depths before curling back toward the shoulders.
  // Angles below describe root, middle and tip around the back of the skull.
  const rearCuts=[
    [-1.52,-1.53,-1.34,.23,.023,.002],[-1.22,-1.27,-1.38,.23,.016,.002],
    [-.93,-.83,-.49,.24,.008,.003],[-.59,-.68,-.43,.25,-.001,.003],
    [-.24,-.22,.04,.26,-.010,.003],[.10,.07,.25,.26,-.006,.002],
    [.45,.54,.32,.27,-.003,.003],[.82,.86,.65,.25,.012,.003],
    [1.14,1.21,1.06,.24,.020,.002],[1.49,1.55,1.44,.23,.031,.003],
    [-1.05,-.92,-.33,.31,-.006,.015],[-.40,-.58,-.82,.25,.024,.011],
    [.04,.28,.91,.29,.014,.015],[.69,.72,.15,.32,-.015,.019],
    [1.28,1.19,.99,.24,.033,.013],
    [-1.27,-1.19,-1.03,.094,.051,.017],
    [-.78,-.69,-.25,.103,.015,.021],
    [.27,.49,.37,.078,-.003,.020],
    [.96,.89,.72,.118,.026,.021],
  ];
  for(const [index,[root,middle,tip,spread,cut,lift]] of rearCuts.entries()){
    const start=positions.length/3;
    for(let j=0;j<=sections;j++){
      const t=j/sections, shape=backProfile.getPoint(t);
      const angle=THREE.MathUtils.lerp(root,middle,THREE.MathUtils.smoothstep(t,0,.65))
        +(tip-middle)*THREE.MathUtils.smoothstep(t,.48,1);
      const taper=1-.993*THREE.MathUtils.smoothstep(t,.58+.12*Math.sin(index*2.),1);
      const smallLock=index>=15;
      const overlap=lift*THREE.MathUtils.smoothstep(t,smallLock?.43:.10,smallLock?.81:.55)
        *(smallLock?1-.32*THREE.MathUtils.smoothstep(t,.90,1):1);
      const tipCurl=(index%2?1:-1)*.004*Math.sin(t*Math.PI)*(smallLock?1:.5);
      const separation=(index>=10?.004:0)*Math.sin(Math.PI*THREE.MathUtils.smoothstep(t,.42,1));
      const width=shape.x*spread*(index<10?1.32:1.08)*taper;
      for(let k=0;k<sides;k++){
        const section=k/sides*Math.PI*2,u=Math.cos(section),v=Math.sin(section);
        const a=angle+u*width/shape.x;
        const radius=overlap+width*.22*v+tipCurl+separation;
        positions.push((shape.x+radius)*Math.sin(a),shape.y+cut*t**2,-.014-(shape.z+radius)*Math.cos(a));
        flow.push(u,t,index+1);
        // Smooth cohesive shading across inner/outer rear locks with soft
        // darkened edges to prevent any bright 1px silhouette aliasing seams.
        const lockBody=index<10?.85+.020*Math.cos(index*1.8):.91+.030*Math.sin(index*1.7);
        const crest=.05*Math.exp(-((u+.18)**2)/.26);
        const edgeFade=.12*THREE.MathUtils.smoothstep(Math.abs(u),.68,1.0);
        const flux=lockBody+crest-edgeFade;
        colors.push(flux,flux,flux*1.012);
        if(j){const n=start+j*sides+k,m=start+j*sides+(k+1)%sides;
          indices.push(n-sides,n,m,n-sides,m,m-sides);}
      }
    }
  }

  // Multi-layered lush-yet-airy Japanese bangs:
  // 1) Soft fuller inner curtain covering the forehead hairline organically
  // 2) 38 slender feathery outer strands creating airy tips near the brows.
  const fringeCuts=[];
  for(let i=0;i<16;i++){
    const u=(i+.5)/16*2-1;
    const root=u*1.36;
    const tip=u*1.30+.03*Math.sin(i*1.9);
    const spread=.165+.025*Math.cos(i*2.1);
    const length=1.55+.050*Math.abs(u)**1.5+.032*Math.sin(i*2.5);
    const lift=.0006;
    const bend=(u<0?-1:1)*(.04+.04*Math.abs(u));
    fringeCuts.push([root,tip,spread,length,lift,bend]);
  }
  for(let i=0;i<24;i++){
    const u=i/23*2-1; // -1..1 across forehead
    const root=u*1.42;
    const tip=u*1.36+.04*Math.sin(i*2.1);
    const spread=.092+.024*Math.sin(i*1.7);
    const length=1.60+.055*Math.abs(u)**1.6+.038*Math.cos(i*2.7);
    const lift=.0022+.0010*(i%2);
    const bend=(u<0?-1:1)*(.06+.05*Math.abs(u));
    fringeCuts.push([root,tip,spread,length,lift,bend]);
  }
  // Delicate wispy top overlay strands softening the brow line.
  for(let i=0;i<14;i++){
    const u=(i+.5)/14*2-1;
    const root=u*1.12;
    const tip=u*1.04+.06*Math.cos(i*1.9);
    const spread=.062+.018*Math.cos(i*2.3);
    const length=1.61+.048*Math.abs(u)**1.4+.034*Math.sin(i*3.1);
    const lift=.0045+.0014*(i%2);
    const bend=(u<0?-1:1)*(.08+.06*Math.abs(u));
    fringeCuts.push([root,tip,spread,length,lift,bend]);
  }
  for(const [index,[root,tip,spread,length,lift,bend]] of fringeCuts.entries()){
    const branches=[13,14,18].includes(index)?[false,true]:[false];
    for(const branch of branches){
      const start=positions.length/3;
      const rows=branch?24:sections;
      for(let j=0;j<=rows;j++){
        const local=j/rows, t=branch?.69+.31*local:local;
        const fork=branch?THREE.MathUtils.smoothstep(local,.12,1):0;
        const progress=THREE.MathUtils.smoothstep(t,0,1);
        const center=THREE.MathUtils.lerp(root,tip,progress)
          +bend*Math.sin(Math.PI*t)**1.25+.047*Math.sin(Math.PI*2*t+index*.7)*Math.sin(Math.PI*t);
        // Airy, finely tapered bang tips (eliminates thick clay-spike look).
        const split=index===14 || index===17;
        const taperStart=(split?.40:.46)+.065*Math.sin(index*1.31);
        const taper=1-(split?.94:.90)*THREE.MathUtils.smoothstep(t,taperStart,.965);
        const capStart=.925+.020*Math.sin(index*1.6);
        const end=THREE.MathUtils.clamp((t-capStart)/(1-capStart),0,1);
        const rounded=Math.sqrt(Math.max(.0001,1.-end*end));
        const bulge=Math.sin(Math.PI*t)**.66;
        for(let k=0;k<sides;k++){
          const section=k/sides*Math.PI*2,u=Math.cos(section),v=Math.sin(section);
          const side=(index%2?1:-1);
          const stem=branch?.067*side+.045*fork*side:0;
          const span=branch?.31*Math.sin(Math.PI*local)**.48:1.;
          const a=center+stem+spread*u*taper*rounded*span*(index<12?1.12:.95);
          const bias=(.015+.008*Math.sin(index*2.1))*Math.sign(bend);
          const polar=.112+(length-.112)*t+bias*u*t**4*rounded-.065*fork;
          const loft=lift*bulge*.78+.0012*v*taper*rounded*bulge*span+(branch?.0006*fork:0);
          const ring=Math.sin(polar),x=(.100+loft)*ring*Math.sin(a);
          const y=1.639+(.115+loft)*Math.cos(polar);
          const z=-.012+(.102+loft)*ring*Math.cos(a);
          positions.push(x,y,z);
          flow.push(u,t,index+20);
          const flux=.95+.063*Math.exp(-((u+.26)**2)/.13);
          colors.push(flux,flux,flux*1.008);
          if(j){const n=start+j*sides+k,m=start+j*sides+(k+1)%sides;
            indices.push(n-sides,m,n,m,n-sides,m-sides);}
        }
      }
    }
  }
  // Full layered temple coverage bridging smoothly from the bangs over the
  // bare temple area to the side locks in front of and around the ears.
  for(const sign of [-1,1]){
    for(const [offX,offZ,topY,len,w] of [
      [.076,.024,1.695,.125,.0115],
      [.084,.012,1.690,.145,.0125],
      [.090,-.002,1.682,.155,.0120],
      [.093,-.016,1.672,.150,.0110],
    ]){
      const curve=new THREE.CatmullRomCurve3([
        new THREE.Vector3(sign*(offX-.014),topY,offZ+.008),
        new THREE.Vector3(sign*offX,topY-.038,offZ),
        new THREE.Vector3(sign*(offX+.004),topY-.038-len*.52,offZ-.005),
        new THREE.Vector3(sign*(offX-.003),topY-.038-len,offZ+.002),
      ]);
      const start=positions.length/3, rows=28;
      for(let j=0;j<=rows;j++){
        const t=j/rows, center=curve.getPoint(t), tangent=curve.getTangent(t);
        const across=new THREE.Vector3(-tangent.y,tangent.x,0).normalize();
        const forward=new THREE.Vector3().crossVectors(tangent,across).normalize();
        const width=w*(.06+Math.sin(Math.PI*t)**.68);
        for(let i=0;i<sides;i++){
          const a=i/sides*Math.PI*2, u=Math.cos(a);
          const p=center.clone().addScaledVector(across,width*u).addScaledVector(forward,width*.44*Math.sin(a));
          positions.push(...p);
          flow.push(u,t,45);
          const shine=.87+.12*Math.exp(-((u+.22)**2)/.11);
          colors.push(shine,shine,.97+.04*shine);
          if(j){const n=start+j*sides+i,m=start+j*sides+(i+1)%sides;
            indices.push(n-sides,m,n,m,n-sides,m-sides);}
        }
      }
    }
  }
  const g=new THREE.BufferGeometry();
  g.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  g.setAttribute('flowCoord',new THREE.Float32BufferAttribute(flow,3));
  g.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
  g.setIndex(indices);g.computeVertexNormals();
  // Blend the tangent fields of front and rear locks at their shared roots.
  // In profile a discontinuous normal here reads as a dark rectangular notch.
  const normal=g.attributes.normal, tint=g.attributes.color;
  const scalp=new THREE.Vector3(),smooth=new THREE.Vector3();
  for(let i=0;i<normal.count;i++){
    const x=positions[i*3],y=positions[i*3+1],z=positions[i*3+2];
    const root=THREE.MathUtils.smoothstep(y,1.657,1.706);
    if(!root)continue;
    scalp.set(x/.098**2,(y-1.639)/.114**2,(z+.012)/.101**2).normalize();
    smooth.fromBufferAttribute(normal,i).lerp(scalp,.96*root).normalize();
    normal.setXYZ(i,smooth.x,smooth.y,smooth.z);
    const dye=THREE.MathUtils.lerp(tint.getX(i),.97,root*.85);
    tint.setXYZ(i,dye,dye,dye*1.006);
  }
  // Disable harsh shadow-map self-acne on fine hair locks; soft forehead shadow
  // is rendered analytically in face-toon.js for clean studio portrait lighting.
  outlinedMesh(parent,g,hair,{name:'temple-and-shoulder-length-locks',castShadow:false,receiveShadow:false});
}
