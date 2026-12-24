'use strict';
window.Spark=(()=>{
  const firebaseConfig = {
            apiKey: "AIzaSyCe7o7XvCfQiMOn0dlBO20AK8IzQbz6nJw",
            authDomain: "lkp-global-course.firebaseapp.com",
            databaseURL: "https://lkp-global-course-default-rtdb.firebaseio.com",
            projectId: "lkp-global-course",
            storageBucket: "lkp-global-course.firebasestorage.app",
            messagingSenderId: "95358874758",
            appId: "1:95358874758:web:83c12f2d1cbbac3f53faa7",
            measurementId: "G-MPG8SQDEWB"
        };
  const admin='DvSwLTPXePNudeYneqeG9QvknCs1';
  const local=['localhost','127.0.0.1','[::1]'].includes(location.hostname);
  const app=firebase.initializeApp(local?{projectId:'demo-glc',apiKey:'demo-key',authDomain:'localhost',databaseURL:'https://demo-glc-default-rtdb.firebaseio.com'}:firebaseConfig);
  const auth=app.auth(),db=app.database();
  if(local){auth.useEmulator('http://127.0.0.1:9099');db.useEmulator('127.0.0.1',9000);}
  const ready=auth.setPersistence(firebase.auth.Auth.Persistence.SESSION);
  const get=async path=>(await db.ref(path).once('value')).val();
  let offset=0;
  db.ref('.info/serverTimeOffset').on('value',s=>offset=s.val()||0);
  const now=()=>Date.now()+offset;
  const hash=async v=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(v))),x=>x.toString(16).padStart(2,'0')).join('');
  const canonical=v=>String(v||'').toLowerCase().replace(/[^a-z0-9]/g,'');
  function fail(message,status=400){throw Object.assign(Error(message),{status});}
  // Keep a listener while transacting so retries operate on authoritative snapshots.
  async function transaction(path,change){
    const ref=db.ref(path),watch=()=>{};
    ref.on('value',watch,()=>{});
    try{
      await ref.once('value');
      let result,err;
      await ref.transaction(value=>{
        try{const next=change(value);result=next.result;return next.updated;}
        catch(e){err=e;return;}
      },undefined,false);
      if(err)throw err;
      return result;
    }finally{ref.off('value',watch);}
  }
  const stamp=firebase.database.ServerValue.TIMESTAMP;
  window.glc=async(action,p={})=>{
    await ready;
    if(auth.currentUser?.uid!==admin)fail('Akses ditolak.');
    if(action==='admin-session'){await get('identitas_v1/ready');return {ok:true};}
    return window.adminOperation(action,p);
  };
  return {admin,ready,auth,db,get,transaction,now,hash,canonical,fail};
})();

