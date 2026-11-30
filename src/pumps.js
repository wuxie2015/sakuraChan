import * as THREE from 'three';

// Seat the covered arch inside the shoe before creating the cloth rest
// constraints. Keep the exposed instep and the ankle profile intact.
export function fitFootToPump(data) {
  for(let i=0;i<data.positions.length;i+=3){
    const [x,y,z]=data.positions.slice(i,i+3);
    if(y>.15 || z>.035 || z<-.111) continue;
    const belowRim=1-THREE.MathUtils.smoothstep(y,.027-.98*z,.049-.98*z);
    const arch=THREE.MathUtils.smoothstep(z,-.111,-.083)*(1-THREE.MathUtils.smoothstep(z,.005,.035));
    const scale=1-.22*arch*belowRim;
    const axis=Math.sign(x)*.065;
    const q=THREE.MathUtils.clamp((y-.027+.98*z)/.022,0,1);
    const rimDerivative=-6*q*(1-q)/.022;
    const back=THREE.MathUtils.clamp((z+.111)/.028,0,1);
    const front=THREE.MathUtils.clamp((z-.005)/.030,0,1);
    const archDerivative=6*back*(1-back)/.028*(1-THREE.MathUtils.smoothstep(z,.005,.035))
      -THREE.MathUtils.smoothstep(z,-.111,-.083)*6*front*(1-front)/.030;
    const nx=data.normals[i]/scale;
    const ny=data.normals[i+1]+nx*(x-axis)*.22*arch*rimDerivative;
    const nz=data.normals[i+2]+nx*(x-axis)*.22*(archDerivative*belowRim+.98*arch*rimDerivative);
    const length=Math.hypot(nx,ny,nz)||1;
    data.normals[i]=nx/length;data.normals[i+1]=ny/length;data.normals[i+2]=nz/length;
    data.positions[i]=axis+(x-axis)*scale;
  }
}

// Lower the heel seat with the foot inside it. The ball, toe, contact
// plane and calf above the ankle keep their original height.
export function lowerHeelSeat(mesh) {
  for(let i=0;i<mesh.positions.length;i+=3){
    const y=mesh.positions[i+1],z=mesh.positions[i+2];
    if(y>=.25 || z>=.035)continue;
    const t=THREE.MathUtils.clamp((.035-z)/.11,0,1);
    const rear=t*t*(3-2*t);
    const u=THREE.MathUtils.clamp((y-.13)/.12,0,1);
    const ankle=1-u*u*(3-2*u);
    const dydy=1-.21*rear*(ankle-y*6*u*(1-u)/.12);
    const dydz=.21*y*ankle*6*t*(1-t)/.11;
    mesh.positions[i+1]=y*(1-.21*rear*ankle);
    const ny=mesh.normals[i+1]/dydy;
    const nx=mesh.normals[i],nz=mesh.normals[i+2]-dydz*ny;
    const len=Math.hypot(nx,ny,nz)||1;
    mesh.normals[i]=nx/len;mesh.normals[i+1]=ny/len;mesh.normals[i+2]=nz/len;
  }
}

// Rebuild the heel under the original heel seat. Rounded rectangular sections
// transition from the broad seat to a narrower, flat rubber lift at floor level.
export function shapePumpHeel(shoe) {
  const keep=[];
  for(let i=0;i<shoe.indices.length;i+=3){
    const face=shoe.indices.slice(i,i+3);
    if(face.some(j=>shoe.positions[j*3+1]<.064 && shoe.positions[j*3+2]<-.073)) continue;
    keep.push(...face);
  }
  shoe.indices=keep;
  const profile=[[0,.0105,.0086,-.086],[.0016,.0113,.0092,-.086],
    [.004,.0113,.0092,-.086],[.032,.013,.010,-.0855],
    [.057,.016,.0124,-.085],[.067,.019,.016,-.0835],[.081,.019,.016,-.078]];
  for(const sign of [-1,1]){
    const verts=[],idx=[],sides=32;
    for(const [y,w,d,centerZ] of profile){
      for(let i=0;i<sides;i++){
        const a=i*2*Math.PI/sides,c=Math.cos(a),s=Math.sin(a);
        verts.push(sign*.064+Math.sign(c)*Math.abs(c)**.58*w,y,centerZ+Math.sign(s)*Math.abs(s)**.58*d);
      }
    }
    for(let j=1;j<profile.length;j++)for(let i=0;i<sides;i++){
      const prev=(j-1)*sides+i,next=(j-1)*sides+(i+1)%sides;
      idx.push(prev,prev+sides,next,next,prev+sides,next+sides);
    }
    for(let i=1;i<sides-1;i++)idx.push(0,i,i+1);
    const g=new THREE.BufferGeometry();
    g.setAttribute('position',new THREE.Float32BufferAttribute(verts,3));
    g.setIndex(idx);g.computeVertexNormals();
    const base=shoe.positions.length/3;
    shoe.positions.push(...verts);shoe.normals.push(...g.attributes.normal.array);
    for(const i of idx)shoe.indices.push(base+i);
    g.dispose();
  }
}

