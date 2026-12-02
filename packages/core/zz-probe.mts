import { planTrip } from './src/index';
import places from '../../data/gyeongju/places.json';
import m from '../../data/gyeongju/drive-matrix.json';
import trip from '../../data/gyeongju/trip-2026-12-05.json';
const T={travelTable:{source:m.source,minutes:m.minutes,meters:m.meters}} as any;
const base={maxWalkMin:10,maxWaitMin:null,hasCar:true,likes:[],mood:[]};
const blank=(o:any={})=>({city:'경주',startDate:'2026-12-05',endDate:'2026-12-06',party:{count:2,withElder:false},budgetPerPerson:null,stayId:null,mustVisit:[],fixed:[],...o});
const scen:[string,any,any][]=[
 ['blank',blank(),base],['blankElder',blank({party:{count:2,withElder:true}}),base],['day',blank({endDate:'2026-12-05'}),base],
 ['nocar',blank(),{...base,hasCar:false}],['family',trip.request,base],['stay',blank({stayId:'gj-hwangnamgwan'}),base],['3d',blank({endDate:'2026-12-07'}),base]];
const sig=(p:any)=>JSON.stringify([p.days.map((d:any)=>d.items.map((i:any)=>[i.placeId,i.start,i.legFromPrev?.mode,i.legFromPrev?.minutes,i.alternatives.map((a:any)=>a.placeId)])),p.totals]);
const tags=[...new Set((places as any[]).filter(p=>p.category!=='stay').flatMap(p=>p.tags))];
const cnt=(t:string)=>(places as any[]).filter(p=>p.category!=='stay'&&p.tags.includes(t)).length;
for(const t of tags){const ch=scen.filter(([n,r,p])=>sig(planTrip(r,p,places as any,T))!==sig(planTrip(r,{...p,likes:[t]},places as any,T))).map(s=>s[0]);console.log(t,cnt(t),ch.join(','));}
console.log('--walk');
for(const [n,r,p] of scen){const out:any={};for(const w of [5,10,15,20,30,45,60,null]){const pl=planTrip(r,{...p,maxWalkMin:w},places as any,T);const s=sig(pl);(out[s]??=[]).push(w)}console.log(n,Object.values(out).map((v:any)=>v.join('/')).join(' | '));}
const pl=planTrip(trip.request as any,base,places as any,T);
for(const d of pl.days){console.log(d.date);for(const i of d.items)console.log(' ',i.start,i.end,i.name,i.category,i.mine,i.fixed,i.status,i.legFromPrev?.mode,i.legFromPrev?.minutes,i.alternatives.map(a=>a.name+JSON.stringify(a.delta)).join(';'))}
console.log(pl.totals,pl.warnings);
