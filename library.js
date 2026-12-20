// Blob and index records are separate so rendering the library never reads a song.
let db
function database(){
  return db ??= new Promise((resolve,reject)=>{
    const req=indexedDB.open('vismaad-web',1)
    req.onupgradeneeded=()=>{for (const name of ['tracks','files','settings','scores']) req.result.createObjectStore(name)}
    req.onblocked=()=>reject(Error('Close other Vismaad tabs to finish opening your library.'))
    req.onerror=()=>reject(req.error)
    req.onsuccess=()=>resolve(req.result)
  })
}
async function run(stores,write,action){
  const databaseRef=await database()
  return new Promise((resolve,reject)=>{
    const tx=databaseRef.transaction(stores,write?'readwrite':'readonly')
    tx.onabort=()=>reject(tx.error||Error('Storage unavailable'))
    const request=action(name=>tx.objectStore(name))
    tx.oncomplete=()=>resolve(request?.result)
  })
}
const fetchValue=(store,key)=>run([store],false,s=>s(store).get(key))
export const put=(store,key,value)=>run([store],true,s=>s(store).put(value,key))
export const list=()=>run(['tracks'],false,s=>s('tracks').getAll())
const saveBlob=(track,file)=>run(['tracks','files'],true,s=>{
  s('files').put(file,track.id)
  s('tracks').put(track,track.id)
})
export const remove=id=>run(['tracks','files','scores'],true,s=>{
  for(const name of ['files','tracks','scores'])s(name).delete(id)
})

// Some WebKit profiles refuse to persist Blob values. Keep a byte-backed
// fallback in the same transaction so a track never points at a missing file.
export async function save(track,file){
  try { return await saveBlob(track,file) }
  catch(error){
    if(error.name==='QuotaExceededError')throw error
    const bytes=await file.arrayBuffer()
    return saveBlob(track,{bytes,type:file.type,name:file.name})
  }
}
export async function read(store,key){
  const value=await fetchValue(store,key)
  if(store!=='files'||!value?.bytes||value instanceof Blob)return value
  return value.name?new File([value.bytes],value.name,{type:value.type}):new Blob([value.bytes],{type:value.type})
}
