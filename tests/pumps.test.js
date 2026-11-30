import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {fitFootToPump, lowerHeelSeat, shapePumpHeel} from '../src/pumps.js';

const model = name => JSON.parse(readFileSync(new URL('../public/models/'+name+'.json',import.meta.url)));

test('both dress heels have a flat contact patch level with their forefoot',()=>{
  const shoes=model('shoes');
  shapePumpHeel(shoes);
  lowerHeelSeat(shoes);
  for(const side of [-1,1]){
    let ball=Infinity;
    const heel=[];
    for(const index of new Set(shoes.indices)){
      const [x,y,z]=shoes.positions.slice(index*3,index*3+3);
      if(x*side<=0)continue;
      if(z>.005)ball=Math.min(ball,y);
      if(z<-.07&&y<.0001)heel.push(x);
    }
    assert.ok(Math.abs(ball)<.001);
    assert.ok(Math.max(...heel)-Math.min(...heel)>.019);
  }
});

test('the shoe fit narrows only the covered foot and keeps its normals normalized',()=>{
  const data=model('stockings'),rest=data.positions.slice();
  fitFootToPump(data);
  let moved=0;
  for(let i=0;i<rest.length;i+=3){
    if(data.positions[i]===rest[i])continue;
    moved++;
    assert.ok(rest[i+1]<.15);
    assert.ok(Math.abs(Math.hypot(...data.normals.slice(i,i+3))-1)<1e-6);
  }
  assert.ok(moved>0);
});
