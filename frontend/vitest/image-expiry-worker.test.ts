import {beforeEach,test,expect,vi} from 'vitest';
import type {SupabaseClient} from '@supabase/supabase-js';
const storage=vi.hoisted(()=>({listBucket:vi.fn(),removeObject:vi.fn()}));
vi.mock('../apps/admin/lib/storage-r2',()=>storage);
import {expireUnusedImages} from '../apps/admin/lib/image-expiry';
const object={key:'media/covers/abandoned.webp',uploaded:'2020-01-01T00:00Z',contentType:'image/webp'};
function fixture(){
 const rpc=vi.fn().mockResolvedValue({data:true,error:null});
 const order=vi.fn(()=>({limit:vi.fn().mockResolvedValue({data:[{object_key:object.key,claim_id:null}],error:null})}));
 const filter={select:vi.fn(()=>filter),eq:vi.fn(()=>filter),neq:vi.fn(()=>filter),lte:vi.fn(()=>filter),order};
 return {rpc,db:{rpc,from:vi.fn(()=>filter)} as unknown as SupabaseClient};
}
beforeEach(()=>{vi.clearAllMocks();storage.listBucket.mockImplementation(async(bucket:string,prefix:string)=>({state:'ready',complete:true,objects:bucket==='public'&&prefix==='media/'?[object]:[]}));storage.removeObject.mockResolvedValue(true);});
test('uncertain private inventory stops before public mutation/deletion',async()=>{
 storage.listBucket.mockImplementation(async(bucket:string)=>bucket==='private'?{state:'unavailable'}:{state:'ready',complete:true,objects:[object]});
 const {db,rpc}=fixture();await expect(expireUnusedImages(db,false)).rejects.toThrow('incomplete');expect(rpc).not.toHaveBeenCalled();expect(storage.removeObject).not.toHaveBeenCalled();
});
test('dry run observes the unused interval but never claims/deletes',async()=>{
 const {db,rpc}=fixture();await expireUnusedImages(db,true);
 expect(rpc.mock.calls.every(([name])=>name==='image_expiry_observe')).toBe(true);expect(storage.removeObject).not.toHaveBeenCalled();
});
test('reference-check and claim failures never delete storage objects',async()=>{
 const {db,rpc}=fixture();rpc.mockImplementation(async(name:string)=>({data:name!=='image_expiry_claim',error:null}));
 await expireUnusedImages(db,false);expect(storage.removeObject).not.toHaveBeenCalled();
 rpc.mockResolvedValue({data:null,error:{message:'scan incomplete'}});await expect(expireUnusedImages(db,false)).rejects.toThrow('scan');expect(storage.removeObject).not.toHaveBeenCalled();
});
test('finishes metadata only after acknowledged object deletion, retaining exact claim token',async()=>{
 const {db,rpc}=fixture();await expireUnusedImages(db,false);
 const claims=rpc.mock.calls.filter(([name])=>name==='image_expiry_claim');const finishes=rpc.mock.calls.filter(([name])=>name==='image_expiry_finish');
 expect(claims.length).toBeGreaterThan(0);expect(finishes.map(c=>c[1])).toEqual(claims.map(c=>c[1]));
 storage.removeObject.mockResolvedValue(false);rpc.mockClear();const result=await expireUnusedImages(db,false);
 expect(result.failed).toBeGreaterThan(0);expect(rpc.mock.calls.some(([name])=>name==='image_expiry_finish')).toBe(false);
});
