'use strict';
window.courseLedger=(()=>{
  function slots(a){
    const arr=Array.from({length:4},()=>({legacy:0,manual:0,dates:[]}));
    let monthly=0;
    for(const [k,b] of Object.entries(a.bills||{}).sort((x,y)=>String(x[1].period||'').localeCompare(String(y[1].period||''))||x[0].localeCompare(y[0]))){
      const slot=b.kind==='pendaftaran'?0:Math.min(3,++monthly);
      for(const t of Object.values(b.payments||{})){
        arr[slot].legacy+=t.amount;
        if(t.amount>0&&t.date)arr[slot].dates.push(t.date);
      }
    }
    for(const t of Object.values(a.courseReceipts||{})){
      if(!arr[t.slot])continue;
      arr[t.slot].manual+=t.amount;
      if(t.amount>0&&t.date)arr[t.slot].dates.push(t.date);
    }
    return arr.map(x=>({...x,total:x.legacy+x.manual,dates:[...new Set(x.dates)].sort()}));
  }
  const total=a=>slots(a).reduce((n,x)=>n+x.total,0);
  const oldFee=a=>Object.values(a.bills||{}).reduce((n,b)=>n+b.total,0);
  const fee=(a,settings)=>a.included?(settings?.total||oldFee(a)||null):(a.closedFee||oldFee(a)||null);
  return {slots,total,oldFee,fee};
})();
(()=>{
const {get,transaction,hash,canonical,fail,now,admin}=Spark;
const db={get,transaction};
class ClientError extends Error{constructor(status,msg){super(msg);this.status=status;}}
const validDate=v=>{
  if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(v)||!Number.isFinite(Date.parse(v))||new Date(v).toISOString().slice(0,10)!==v||v>new Date(now()+25200000).toISOString().slice(0,10))fail('Tanggal tidak valid.');
  return v;
};
const nameKey=(name,dob)=>hash(JSON.stringify([name.normalize('NFKC').trim().replace(/\s+/gu,' ').toLocaleLowerCase('id-ID'),dob]));
const reject=(message='Data transaksi tidak valid.',code=400)=>{throw new ClientError(code,message)};
const states=['AKTIF','TAMAT','BERHENTI','CALON SISWA'];
const money=n=>Number.isSafeInteger(n)&&n>0&&n<=100000000000;
function field(v,max){
  if(typeof v!=='string'||v.length>max||/[\x00-\x1f]/.test(v)) reject();
  return v.trim();
}
async function finance(db,p,uid){
  const code=field(p.code,100), key=canonical(code), op=p.op, digest=await hash(key);
  if(!key || !/^[A-Za-z0-9 -]+$/.test(code)) reject('Periksa NISGLC.');
  if(await db.get('identitas_v1/ready')!==true) reject('Indeks belum siap.',503);
  const lookup='identitas_v1/kode/'+digest;
  let id=await db.get(lookup);
  if(op==='manual' && !id){
    const name=field(p.nama,120);
    if(!name) reject();
    // Reserve an external number in the same ledger used by registration.
    await db.transaction('identitas_v1/buku',b=>{
      if(!b || !Number.isSafeInteger(b.counter)) reject('Indeks belum siap.',503);
      if(b.assigned?.[digest]) reject('Nomor sedang didaftarkan.',409);
      b.manual??={};
      b.manual[digest]=true;
      return {updated:b,result:true};
    });
    id=await db.get(lookup);
  }
  const row=typeof id==='string'?await db.get('pendaftaran_siswa/'+id):null;
  if(id && (!row||canonical(row.nisglc||row.nisgc)!==key)) reject('Identitas perlu diperiksa.',409);
  const name=row?.nama||row?.nama_lengkap;
  const config=['status','remove','courseEdit','courseCorrect'].includes(op)?await db.get('keuangan/_kursus'):null;
  return db.transaction('keuangan/s_'+key,old=>{
    if(!old && !row && op!=='manual') reject('Siswa tidak ditemukan.',404);
    if(old && (old.id||null)!==(id||null)) reject('Relasi identitas perlu diperiksa.',409);
    if((old?.rev||0)!==p.rev) reject('Data berubah. Periksa kembali sebelum menyimpan.',409);
    const a=old||{code:row?.nisglc||row?.nisgc||code,nama:name||field(p.nama,120),id:id||null,rev:0,included:false};
    if(name) a.nama=name;
    const state=a.state||row?.statusAwal||row?.status_siswa||row?.status;
    const event={op,uid,at:Date.now()};
    if(op==='status'){
      if(!states.includes(p.state)||row?.arsip) reject();
      event.from=state||'-'; event.to=a.state=p.state;
      if(p.state!=='AKTIF'){if(a.included&&courseLedger.fee(a,config))a.closedFee=courseLedger.fee(a,config);a.included=false;}
    }else if(op==='remove'){
      if(!a.included) reject();
      if(courseLedger.fee(a,config))a.closedFee=courseLedger.fee(a,config);
      a.included=false;
    }else if(op==='courseEdit'){
      if(!a.included||row?.arsip||state!=='AKTIF')reject('Masukkan siswa aktif ke daftar dahulu.');
      if(!money(config?.total))reject('Simpan total biaya kursus terlebih dahulu.');
      if(!Array.isArray(p.totals)||p.totals.length!==4||!Array.isArray(p.dates)||p.dates.length!==4||p.totals.some(n=>!Number.isSafeInteger(n)||n<0||n>100000000000))reject('Nominal tidak valid.');
      const slots=courseLedger.slots(a),before=courseLedger.total(a),requested=p.totals.reduce((n,x)=>n+x,0);
      if(requested>config.total&&requested>before)reject('Total pembayaran melebihi biaya kursus.');
      if(p.totals.some((n,i)=>n<slots[i].legacy))reject('Koreksi penerimaan lama melalui Rincian tagihan dan penerimaan lama.');
      if(p.totals.every((n,i)=>n===slots[i].total))reject('Tidak ada perubahan nominal.');
      if(p.totals.some((n,i)=>n<slots[i].total)){
        event.reason=field(p.reason,250);
        if(!event.reason)reject('Isi alasan koreksi nominal.');
      }
      a.courseReceipts??={};
      const prev=JSON.parse(JSON.stringify(a.courseReceipts));
      for(let i=0;i<4;i++){
        let delta=p.totals[i]-slots[i].total;
        if(delta>0){
          const date=validDate(p.dates[i]);
          a.courseReceipts['p'+(a.rev+1)+'_'+i]={slot:i,amount:delta,date};
        }else if(delta<0){
          for(const [ref,t] of Object.entries(a.courseReceipts).filter(([,t])=>t.slot===i).sort((x,y)=>Number(y[0].slice(1).split('_')[0])-Number(x[0].slice(1).split('_')[0]))){
            const take=Math.min(t.amount,-delta);t.amount-=take;delta+=take;if(delta===0)break;
          }
          if(delta!==0)reject('Nominal koreksi tidak dapat diproses.');
        }
      }
      event.before=prev;event.after=JSON.parse(JSON.stringify(a.courseReceipts));
    }else if(op==='courseCorrect'){
      const ref=field(p.ref,40),t=a.courseReceipts?.[ref];
      if(!/^p[0-9]+_[0-3]$/.test(ref)||!t||!Number.isSafeInteger(p.amount)||p.amount<0||p.amount>100000000000)reject('Penerimaan tidak valid.');
      const sum=courseLedger.total(a)-t.amount+p.amount,limit=courseLedger.fee(a,config);
      if(p.amount>t.amount&&(!limit||sum>limit))reject('Pembayaran melebihi biaya kursus.');
      event.reason=field(p.reason,250);if(!event.reason)reject('Isi alasan koreksi.');
      event.ref=ref;event.before={...t};
      a.courseReceipts[ref]={...t,amount:p.amount,date:validDate(p.date)};
      event.after={...a.courseReceipts[ref]};
    }else if(['manual','include','invoice'].includes(op)){
      if(!old&&!row&&op==='manual') a.state='AKTIF';
      if((a.state||state)!=='AKTIF'||row?.arsip) reject('Hanya siswa aktif dapat ditagih.',409);
      if(op==='invoice'){
        if(!a.included) reject('Tambahkan siswa ke daftar terlebih dahulu.',409);
        const period=field(p.period,7);
        if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(period)||!['pendaftaran','bulanan'].includes(p.kind)||!money(p.total)) reject();
        const k=p.kind==='pendaftaran'?'daftar':'m'+period;
        a.bills??={};
        if(a.bills[k]) reject('Tagihan sudah ada.',409);
        a.bills[k]={kind:p.kind,period,total:p.total,note:field(p.note,300)};
        event.bill=k;event.after={...a.bills[k]};
      }else{
        if(a.included) reject('Siswa sudah masuk daftar.',409);
        a.included=true;delete a.closedFee;
      }
    }else{
      const k=field(p.bill,20);
      if(!/^(daftar|m\d{4}-\d{2})$/.test(k)||!a.bills?.[k]) reject();
      const b=a.bills[k];
      event.bill=k;
      if(op==='adjust'||op==='correct'){
        event.reason=field(p.reason,250);
        if(!event.reason) reject('Isi alasan koreksi.');
      }
      if(op==='adjust'){
        if(!money(p.total)) reject();
        const period=field(p.period,7);
        if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(period)) reject();
        if(period!==b.period){
          if(state!=='AKTIF'||!a.included||row?.arsip) reject('Periode terkunci untuk siswa di luar daftar.',409);
          if(b.kind==='bulanan'){
            if(a.bills['m'+period]) reject('Tagihan sudah ada.',409);
            a.bills['m'+period]=b;
            delete a.bills[k];
          }
        }
        event.before={period:b.period,total:b.total,note:b.note||''};
        event.after={period,total:p.total,note:field(p.note,300)};
        Object.assign(b,event.after);
      }else if(op==='pay'||op==='correct'){
        b.payments??={};
        const ref=op==='pay'?'t'+(a.rev+1):field(p.ref,32);
        if(!/^t\d+$/.test(ref)||op==='correct'&&!b.payments[ref]) reject();
        if(!money(p.amount)&&!(op==='correct'&&p.amount===0)) reject();
        event.ref=ref;
        if(op==='correct') event.before=b.payments[ref];
        event.after=b.payments[ref]={amount:p.amount,date:validDate(p.date),note:field(p.note,300)};
      }else reject();
      if(Object.values(b.payments||{}).reduce((v,t)=>v+t.amount,0)>b.total) reject('Pembayaran melebihi tagihan.');
    }
    a.log??={};
    a.log['v'+(++a.rev)]=event;
    return {updated:a,result:{ok:true,rev:a.rev}};
  });
}

async function editStudent(db,p) {
  if (typeof p.id !== 'string' || !p.id || /[.#$\[\]\/\x00-\x1f\x7f]/.test(p.id)) throw new ClientError(400,'ID tidak valid.');
  const path = 'pendaftaran_siswa/' + p.id;
  const check = row => {
    if (!row || row.arsip || (row.revisi || 0) !== p.revisi) throw new ClientError(409,'Data telah berubah. Buka kembali formulir edit.');
  };
  check(await db.get(path));
  const data = {};
  for (const [k,max] of Object.entries({nama:120,nisn:10,whatsapp:20,tempat_lahir:100,tanggal_lahir:10,paket_kelas:80,alamat:600})) {
    if (typeof p[k] !== 'string' || p[k].length > max) throw new ClientError(400,'Isian tidak valid.');
    data[k] = p[k].trim();
  }
  if (!data.nama || !/^\d{10}$/.test(data.nisn)) throw new ClientError(400,'Nama dan NISN 10 digit wajib diisi.');
  validDate(data.tanggal_lahir);
  const nk=await hash(data.nisn), pair=await nameKey(data.nama,data.tanggal_lahir);
  // Retain historical claims. A failed edit may only be resumed by the same student.
  await db.transaction('identitas_v1/buku',ledger => {
    if (!ledger) throw new ClientError(503,'Indeks belum siap.');
    ledger.nisn ??= {}; ledger.namaLahir ??= {};
    const number=ledger.nisn[nk], owner=ledger.namaLahir[pair];
    if ((number && number.studentId!==p.id) || (owner && owner!==p.id)) throw new ClientError(409,'NISN atau nama dan tanggal lahir sudah terdaftar.');
    if (owner && number) return {result:true};
    ledger.nisn[nk] ??= {studentId:p.id};
    ledger.namaLahir[pair] = p.id;
    return {updated:ledger,result:true};
  });
  return db.transaction(path,row => {
    check(row);
    return {updated:{...row,...data,nama_lengkap:data.nama,no_wa:data.whatsapp,hp:data.whatsapp,tgl_lahir:data.tanggal_lahir,program:data.paket_kelas,revisi:p.revisi+1},result:{ok:true}};
  });
}

window.adminOperation=async(action,p)=>{
  if(Spark.auth.currentUser?.uid!==admin)fail('Akses ditolak.');
  if(action==='courseFee'){
    if(!money(p.total)||!Number.isSafeInteger(p.rev)||p.rev<0)reject('Nominal tidak valid.');
    return db.transaction('keuangan/_kursus',old=>{
      if((old?.rev||0)!==p.rev)reject('Biaya berubah. Periksa kembali.',409);
      return {updated:{...old,total:p.total,rev:p.rev+1,uid:admin,updatedAt:now()},result:{ok:true}};
    });
  }
  if(action==='finance')return finance(db,p,admin);
  if(action==='edit')return editStudent(db,p);
  fail('Operasi tidak tersedia.');
};
window.initSparkAdmin=()=>initSchedule();
})();