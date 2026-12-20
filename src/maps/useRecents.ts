import { useQuery } from '@powersync/react';
import { useEffect } from 'react';
import { db } from '@/db/powersync';
import { latest, legacy, recentRow, unpack, type Recent } from './recentPlaces';
import type { StopPlace } from './stops';

async function write(row:Recent,old=false){
 const {id,user_id,place,selected_at}=row;
 await db.execute(`INSERT OR ${old?'IGNORE':'REPLACE'} INTO recent_places (id,user_id,place,selected_at) VALUES (?,?,?,?)`,[id,user_id,place,selected_at]);
}
export function useRecents(user:string){
 const {data}=useQuery<Recent>('SELECT * FROM recent_places WHERE user_id=? ORDER BY selected_at DESC LIMIT 20',[user]);
 useEffect(()=>{
 if(!user)return;
 const old=legacy(user);
 if(old.length)void Promise.all(old.map(r=>write(r,true))).then(()=>localStorage.removeItem('recent-stops:'+user)).catch(()=>{ /* Retry on next open. */ });
 },[user]);
 return {history:latest(user,[...data,...legacy(user)]).flatMap(unpack),
 remember:(place:StopPlace)=>write(recentRow(user,place))};
}
