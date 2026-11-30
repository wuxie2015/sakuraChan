import * as THREE from 'three';

// Shared by sleeve construction and the offline weighted hand pose.
export function wristFrame(sign){
  return {
    wrist:new THREE.Vector3(sign*.245,1.033,.045),
    axis:new THREE.Vector3(sign*.45,-.89,.076).normalize(),
  };
}

// A flattened cloth ribbon, with a curved centerline and a slight rolled edge.
export function ribbonGeometry(points,width=.005,style="flat"){
  const curve=new THREE.CatmullRomCurve3(points.map(p=>new THREE.Vector3(...p)));
  const positions=[],uv=[],indices=[],steps=48,rows=6;
  for(let j=0;j<=steps;j++){
    const t=j/steps,p=curve.getPoint(t),tangent=curve.getTangent(t);
    const across=new THREE.Vector3(-tangent.y,tangent.x,0).normalize();
    const bow=style==='bow',tail=style==='tail';
    const spread=bow?.36+.74*Math.sin(Math.PI*t)**.7:tail?.45+.55*Math.sin(t*Math.PI/2):1;
    const twist=bow?.85*Math.cos(t*Math.PI*2):tail?.50*Math.cos(t*Math.PI):0;
    across.multiplyScalar(Math.cos(twist));across.z=Math.sin(twist);
    for(let i=0;i<=rows;i++){
      const a=i/rows-.5,q=p.clone().addScaledVector(across,a*width*2*spread);
      q.z+=Math.cos(a*Math.PI)*(bow?.0021:.0008);
      positions.push(...q);uv.push(i/rows,t);
      if(i&&j){const k=j*(rows+1)+i,b=k-rows-1;indices.push(k-1,b,b-1,k-1,k,b);}
    }
  }
  if(style!=='flat'){
    const vertexCount=positions.length/3,faceCount=indices.length;
    for(let i=0;i<vertexCount;i++){
      positions.push(positions[3*i],positions[3*i+1],positions[3*i+2]-.00055);
      uv.push(uv[2*i],uv[2*i+1]);
    }
    for(let i=0;i<faceCount;i+=3)
      indices.push(vertexCount+indices[i+2],vertexCount+indices[i+1],vertexCount+indices[i]);
    function hem(a,b){indices.push(a,b,a+vertexCount,b,b+vertexCount,a+vertexCount);}
    for(let j=0;j<steps;j++){
      const a=j*(rows+1),b=a+rows+1;
      hem(a,b);hem(b+rows,a+rows);
    }
    for(let i=0;i<rows;i++){hem(i+1,i);hem(vertexCount-rows-1+i,vertexCount-rows+i);}
  }
  const geometry=new THREE.BufferGeometry();geometry.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));geometry.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));geometry.setIndex(indices);geometry.computeVertexNormals();return geometry;
}

export function sleeveGeometry(points,radii){
  const curve=new THREE.CatmullRomCurve3(points.map(p=>new THREE.Vector3(...p)));
  const frames=curve.computeFrenetFrames(96,false),positions=[],colors=[],uv=[],indices=[],steps=96,sides=40;
  const radiusCurve=new THREE.CatmullRomCurve3(radii.map((r,i)=>new THREE.Vector3(r,i/(radii.length-1),0)));
  for(let j=0;j<=steps;j++){
    const t=j/steps,p=curve.getPointAt(t),radius=radiusCurve.getPoint(curve.getUtoTmapping(t)).x;
    for(let i=0;i<=sides;i++){
      const angle=i/sides*Math.PI*2;
      const radial=frames.normals[j].clone().multiplyScalar(Math.cos(angle))
        .addScaledVector(frames.binormals[j],Math.sin(angle));
      const outer=Math.sign(p.x)*radial.x,front=(1+radial.z)*.5;
      const gather=Math.exp(-(((t-.23)/.14)**2))*.0012+Math.exp(-(((t-.94)/.09)**2))*.0042;
      // A pair of opposing diagonal compression folds breaks at the bent elbow.
      const inner=.30+.70*(1-outer)*.5;
      const elbow=inner*Math.exp(-(((t-.53-.075*Math.cos(angle+.2))/.042)**2))
        +.52*inner*Math.exp(-(((t-.64+.056*Math.cos(angle-.55))/.047)**2));
      const cuffFold=Math.exp(-(((t-.85-.025*Math.sin(angle))/.03)**2));
      const cap=Math.exp(-(((t-.14)/.125)**2));
      const diagonal=Math.cos(angle*5+t*9);
      const dart=t-.51+.09*outer;
      const draw=front*(.0044*Math.exp(-((dart/.029)**2))
        -.0035*Math.exp(-(((dart-.037)/.027)**2)));
      const cuffPinch=.0024*Math.exp(-(((t-.84)/.1)**2))*Math.sin(angle*4+.7);
      const back=Math.max(0,-radial.z);
      const seamT=t-.56-.068*outer;
      const backElbow=back*(.0042*Math.exp(-((seamT/.045)**2))
        -.0034*Math.exp(-(((seamT-.048)/.033)**2)));
      const r=radius+backElbow+draw+cuffPinch+.0029*cap*diagonal-.0041*elbow-.0018*cuffFold+gather*(.68*Math.cos(angle*7+t*10)+.32*Math.sin(angle*4-t*7))+.0005*Math.sin(angle*5-t*17);
      const q=p.clone().addScaledVector(frames.normals[j],Math.cos(angle)*r).addScaledVector(frames.binormals[j],Math.sin(angle)*r*.96);
      const crease=back*.074*Math.exp(-(((seamT-.048)/.033)**2))+.055*elbow+.10*cuffFold+.08*cap*(.5-.5*diagonal);
      colors.push(1-crease,1-1.15*crease,1-.88*crease);
      positions.push(...q);uv.push(i/sides,t);
      if(i&&j){const k=j*(sides+1)+i,b=k-sides-1;indices.push(k-1,b-1,b,k-1,b,k);}
    }
  }
  const geometry=new THREE.BufferGeometry();geometry.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));geometry.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));geometry.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));geometry.setIndex(indices);geometry.computeVertexNormals();return geometry;
}
