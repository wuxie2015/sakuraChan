// Keep the shoe contact region fixed. Ease into the shorter shin and thigh
// above the ankle so cloth rest lengths and picking use the fitted surface.
const ankle=.18, transition=.12, shortening=.19;
export function fittedHeight(y){
  const h=Math.max(0,y-ankle);
  const integral=h<transition?h*h/(2*transition):h-transition/2;
  return y-shortening*integral;
}
export const waistDrop=1.15-fittedHeight(1.15);

export function fitLegSurface(data){
  for(let i=0;i<data.positions.length;i+=3){
    const [x,y,z]=data.positions.slice(i,i+3);
    const t=Math.max(0,Math.min(1,(y-.72)/.33));
    const ease=t*t*(3-2*t),width=1-.16*ease,depth=1-.13*ease;
    const derivative=6*t*(1-t)/.33;
    const heightSlope=1-shortening*Math.max(0,Math.min(1,(y-ankle)/transition));
    const nx=data.normals[i]/width,nz=data.normals[i+2]/depth;
    // Bring the feet together under the knees in the reference stance.
    // Apply to shoe, body and cloth rest coordinates before building constraints.
    const k=Math.max(0,Math.min(1,(y-.16)/.57));
    const inward=Math.sign(x)*.019;
    const offset=-inward*(1-k*k*(3-2*k));
    const offsetSlope=inward*6*k*(1-k)/.57;
    const ny=(data.normals[i+1]-nx*offsetSlope+derivative*(.16*x*nx+.13*z*nz))/heightSlope;
    const length=Math.hypot(nx,ny,nz)||1;
    data.positions[i]=x*width+offset;data.positions[i+1]=fittedHeight(y);data.positions[i+2]=z*depth;
    data.normals[i]=nx/length;data.normals[i+1]=ny/length;data.normals[i+2]=nz/length;
  }
}
