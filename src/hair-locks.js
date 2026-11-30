import * as THREE from 'three';

// Follow the underlying coiffure so the locks keep their depth in profile.
export function addHairLocks(parent, surface, material) {
  // Limit ray tests to triangles in the sample's XY tile. A full hair mesh
  // scan for each sample would block the first frame on smaller devices.
  const tiles = new Map(), tileSize = .018;
  const tile = x => Math.floor(x / tileSize);
  const positions3D = surface.attributes.position, index = surface.index.array;
  const materialForPicking = new THREE.MeshBasicMaterial({side:THREE.DoubleSide});
  for(let i=0;i<index.length;i+=3){
    const face=[index[i],index[i+1],index[i+2]];
    const x=face.map(k=>tile(positions3D.getX(k))),y=face.map(k=>tile(positions3D.getY(k)));
    for(let ix=Math.min(...x);ix<=Math.max(...x);ix++)
      for(let iy=Math.min(...y);iy<=Math.max(...y);iy++){
        const key=ix+','+iy;
        if(!tiles.has(key))tiles.set(key,[]);
        tiles.get(key).push(...face);
      }
  }
  const patches = new Map();
  function project(x,y){
    const key=tile(x)+','+tile(y);
    if(!tiles.has(key))return;
    if(!patches.has(key)){
      const g=new THREE.BufferGeometry();
      g.setAttribute('position',positions3D);g.setAttribute('normal',surface.attributes.normal);
      g.setIndex(tiles.get(key));patches.set(key,new THREE.Mesh(g,materialForPicking));
    }
    ray.set(new THREE.Vector3(x,y,.25),forward);
    return ray.intersectObject(patches.get(key))[0];
  }
  const ray = new THREE.Raycaster();
  const forward = new THREE.Vector3(0, 0, -1);
  const locks = [
    // Start point, two control points, tip and maximum half-width in head space.
    [[-.010,1.755],[-.034,1.747],[-.053,1.699],[-.063,1.640],.0040],
    [[-.002,1.752],[-.025,1.734],[-.038,1.677],[-.034,1.637],.0050],
    [[.005,1.751],[-.006,1.724],[-.014,1.670],[-.017,1.634],.0044],
    [[.010,1.751],[.017,1.729],[.024,1.694],[.018,1.653],.0038],
    [[.016,1.750],[.036,1.731],[.049,1.679],[.057,1.639],.0055],
    [[.026,1.748],[.052,1.735],[.071,1.691],[.070,1.646],.0032],
  ];
  for (const [start, first, second, end, width] of locks) {
    const curve = new THREE.CubicBezierCurve(...[start, first, second, end].map(p => new THREE.Vector2(...p)));
    const positions = [], indices = [], colors = [], normals = [];
    const rows = 44, columns = 6;
    let previous = -1;
    for (let j = 0; j <= rows; j++) {
      const t = j / rows, p = curve.getPoint(t), tangent = curve.getTangent(t);
      const hit = project(p.x,p.y);
      if (!hit) { previous = -1; continue; }
      const normal = hit.normal || hit.face.normal;
      const side = new THREE.Vector3(-tangent.y,tangent.x,0).projectOnPlane(normal).normalize();
      const offset = positions.length / 3;
      const envelope = Math.sin(Math.PI*t)**.72;
      for(let k=0;k<=columns;k++){
        const u=k/columns, arch=Math.sin(Math.PI*u);
        const vertex=hit.point.clone().addScaledVector(side,(2*u-1)*width*envelope);
        const sample=project(vertex.x,vertex.y) || hit;
        const localNormal=sample.normal || sample.face.normal;
        vertex.copy(sample.point).addScaledVector(localNormal,.00020+.0009*arch*envelope);
        normals.push(...localNormal.clone().addScaledVector(side,(u-.5)*.34).normalize());
        positions.push(...vertex);
        const value=.83+.21*arch;
        colors.push(value,value,.98+.02*arch);
        if(k && previous>=0) {
          const a=previous+k-1,b=offset+k-1;
          indices.push(a,b,b+1,a,b+1,a+1);
        }
      }
      previous=offset;
    }
    const g=new THREE.BufferGeometry();
    g.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
    g.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
    g.setAttribute('normal',new THREE.Float32BufferAttribute(normals,3));g.setIndex(indices);
    const mesh=new THREE.Mesh(g,material);mesh.name='fringe-lock';parent.add(mesh);
  }
  for(const mesh of patches.values())mesh.geometry.dispose();
  materialForPicking.dispose();
}
