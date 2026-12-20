import type { Tables } from '@/types/database';
import { locationId, visiblePlace } from './locationIdentity';
import type { StopPlace } from './stops';

export type Recent = Tables<'recent_places'>;
export function recentRow(user:string,p:StopPlace,time=new Date().toISOString()):Recent{
 const identity=p.placeId?'google:'+p.placeId:p.locationId;
 return {id:locationId('recent:'+user+':'+identity),user_id:user,place:JSON.stringify(p),selected_at:time};
}
export function latest(user:string,rows:Recent[]) {
 const unique=new Map<string,Recent>();
 for(const row of rows){
   if(row.user_id!==user)continue;
   const older=unique.get(row.id);
   if(!older||Date.parse(row.selected_at)>Date.parse(older.selected_at))unique.set(row.id,row);
 }
 return [...unique.values()].sort((a,b)=>Date.parse(b.selected_at)-Date.parse(a.selected_at));
}
export function unpack(row:Recent):StopPlace[] {
 try{
   const p:StopPlace=JSON.parse(row.place);
   if(!p.locationId||!p.name||!visiblePlace(p))return [];
   return [p];
 }catch{return []}
}
export function legacy(user:string):Recent[]{
 try{
 const old:StopPlace[]=JSON.parse(localStorage.getItem('recent-stops:'+user)??'[]');
 return old.filter(p=>p.locationId&&visiblePlace(p)).map((p,i)=>recentRow(user,p,new Date(10000-i).toISOString()));
 }catch{return []}
}
