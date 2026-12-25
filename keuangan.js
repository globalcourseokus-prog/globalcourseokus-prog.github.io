'use strict';
let accountsData={},studentsSnapshot,loadedCash=false,courseSettings={},feeDirty=false,feeRevision=0,feeSaving=false;
const slotNames=['Pendaftaran','Angsuran 1','Angsuran 2','Angsuran 3'];

const el=id=>document.getElementById(id);
const codeOf=r=>r.nisglc||r.nisgc||r.code||'';
const keyOf=r=>'s_'+String(codeOf(r)).toLowerCase().replace(/[^a-z0-9]/g,'');
const states=['AKTIF','TAMAT','BERHENTI','CALON SISWA'];
const studentState=r=>{
  const value=accountsData[keyOf(r)]?.state||r.statusAwal||r.status_siswa||r.status;
  return states.includes(value)?value:'Belum ditentukan';
};
const rp=n=>'Rp '+n.toLocaleString('id-ID');
const today=()=>new Date(Date.now()+25200000).toISOString().slice(0,10);
const paid=b=>Object.values(b.payments||{}).reduce((n,t)=>n+t.amount,0);
const adminCall=async(action,data)=>glc(action,data,await firebase.auth().currentUser.getIdToken());
const post=(r,op,fields={})=>adminCall('finance',{code:codeOf(r),rev:r.rev||0,op,...fields});
const registered=()=>Object.values(registrasiDataStore);
const label=r=>(r.nama||r.nama_lengkap||'-')+' · '+codeOf(r);
const picked=new Set();
let saving=false;
function updatePick(){
  const boxes=[...document.querySelectorAll('.pickStudent')];
  const visible=new Set(boxes.filter(c=>!c.closest('tr').hidden).map(c=>c.dataset.id));
  for(const id of picked)if(!visible.has(id))picked.delete(id);
  for(const c of boxes){
    c.checked=picked.has(c.dataset.id);
    c.disabled=saving||!loadedCash;
    c.closest('tr').classList.toggle('chosen',c.checked);
  }
  const n=picked.size,all=el('pickAll');
  all.disabled=saving||!visible.size||!loadedCash;
  all.checked=n>0&&n===visible.size;
  all.indeterminate=n>0&&n<visible.size;
  el('pickCount').textContent=n+' dari '+visible.size+' dipilih';
  el('clearPick').disabled=saving||!n;
  el('bulkSave').disabled=saving||!n||!states.includes(el('bulkState').value);
  for(const c of document.querySelectorAll('.studentState,#bulkState,#statusFilter')){
    c.disabled=saving||!loadedCash;
    c.dataset.state=c.value;
  }
}
async function savePicked(){
  const state=el('bulkState').value;
  if(saving||!loadedCash||!states.includes(state))return;
  updatePick();
  const jobs=[...picked].map(id=>{
    const r=registrasiDataStore[id],a=accountsData[keyOf(r)];
    return {id,code:codeOf(r),rev:a?.rev||0,unchanged:studentState(r)===state};
  });
  const changes=jobs.filter(j=>!j.unchanged);
  if(!changes.length){el('bulkInfo').textContent='Semua siswa pilihan sudah berstatus '+state+'.';return;}
  const warning=state==='AKTIF'?'':' Siswa akan keluar dari daftar angsuran aktif. Riwayat pembayaran tetap tersimpan.';
  if(!confirm('Ubah status '+changes.length+' siswa menjadi '+state+'?'+warning))return;
  saving=true;updatePick();
  const failed=[];
  try{
    for(const [i,j] of changes.entries()){
      el('bulkInfo').textContent='Menyimpan '+(i+1)+' dari '+changes.length+'…';
      try{
        if(!j.code||codeOf(registrasiDataStore[j.id]||{})!==j.code)throw Error('Data siswa berubah.');
        await post(j,'status',{state});
      }catch(e){failed.push(j.code+' — '+e.message);}
    }
  }finally{
    saving=false;picked.clear();el('bulkState').value='';refreshLedger();
  }
  el('bulkInfo').textContent=(changes.length-failed.length)+' berhasil diubah · '+(jobs.length-changes.length)+' sudah sesuai · '+failed.length+' gagal.';
  if(failed.length)alert('Periksa siswa berikut sebelum mencoba kembali.\n'+failed.join('\n'));
}
function initLedger(){
  database.ref('keuangan').on('value',snap=>{
    const all=snap.val()||{};courseSettings=all._kursus||{};
    accountsData=Object.fromEntries(Object.entries(all).filter(([k,a])=>k.startsWith('s_')&&a&&a.code));
    loadedCash=true;
    if(!feeDirty){el('courseFee').value=courseSettings.total||'';feeRevision=courseSettings.rev||0;}
    el('feeInfo').textContent=courseSettings.total?'Tersimpan '+rp(courseSettings.total)+' per siswa dalam daftar':'Belum ditetapkan';
    el('saveFee').disabled=feeSaving;refreshLedger();
  },readError);
  el('courseFee').oninput=()=>{if(!feeDirty)feeRevision=courseSettings.rev||0;feeDirty=true;};
  el('feeForm').onsubmit=async e=>{
    e.preventDefault();
    const total=Number(el('courseFee').value);
    if(!loadedCash||feeSaving||!Number.isSafeInteger(total)||total<=0||total>100000000000)return;
    if(!confirm('Terapkan total biaya '+rp(total)+' untuk semua siswa dalam daftar? Nominal bayar lama tetap tersimpan.'))return;
    feeSaving=true;el('saveFee').disabled=true;
    try{
      await adminCall('courseFee',{total,rev:feeRevision});
      feeDirty=false;feeRevision=courseSettings.rev||0;el('courseFee').value=courseSettings.total||total;
      el('feeInfo').textContent='Biaya berhasil disimpan.';
    }catch(e){alert(e.message);feeDirty=false;feeRevision=courseSettings.rev||0;el('courseFee').value=courseSettings.total||'';}
    finally{feeSaving=false;el('saveFee').disabled=false;}
  };
  el('payList').onchange=renderBills;
  el('printBills').onclick=()=>paymentOutput(false);
  el('exportBills').onclick=()=>paymentOutput(true);
  el('statusFilter').onchange=()=>{picked.clear();refreshLedger()};
  el('pickAll').onchange=e=>{
    picked.clear();
    if(e.target.checked)for(const c of document.querySelectorAll('.pickStudent'))if(!c.closest('tr').hidden)picked.add(c.dataset.id);
    updatePick();
  };
  el('registrasiTableBody').addEventListener('change',e=>{
    const c=e.target;
    if(!c.matches('.pickStudent')||saving)return;
    if(c.checked)picked.add(c.dataset.id);else picked.delete(c.dataset.id);
    updatePick();
  });
  el('bulkState').onchange=updatePick;
  el('clearPick').onclick=()=>{picked.clear();updatePick()};
  el('bulkSave').onclick=savePicked;
  el('findBill').oninput=el('monthBill').onchange=renderBills;
  el('clearBill').onclick=()=>{el('monthBill').value='';renderBills();};
  el('importOne').onclick=()=>importStudents(false);
  el('importAll').onclick=()=>importStudents(true);
  el('manual').onclick=()=>form('Tambah siswa aktif manual','',input('nama','Nama', '', 'text',120)+input('code','NISGLC','','text',100),
    v=>post(accountsData[keyOf(v)]||v,'manual',v));
  el('kindBill').onchange=renderBills;
}
function refreshLedger(){
  if(!studentsSnapshot||!loadedCash)return;
  let serial=0;
  for(const select of document.querySelectorAll('.studentState')){
    const r=registrasiDataStore[select.dataset.id],state=studentState(r),a=accountsData[keyOf(r)]||{code:codeOf(r)};
    const tr=select.closest('tr'),filter=el('statusFilter').value;
    tr.hidden=!!filter&&filter!==state;
    if(!tr.hidden)tr.querySelector('.serial').textContent=++serial;
    select.innerHTML='<option disabled>Belum ditentukan</option>'+states.map(x=>'<option data-state="'+x+'">'+x+'</option>').join('');
    select.value=state;
    select.onchange=async()=>{
      const next=select.value;
      select.value=state;
      if(saving||!confirm('Ubah status '+label(r)+' menjadi '+next+'?'+(a.included&&next!=='AKTIF'?' Siswa akan keluar dari daftar angsuran aktif. Riwayat tetap tersimpan.':'')))return;
      try{await post(a,'status',{state:next});}catch(e){alert(e.message);}
    };
  }
  updatePick();dashboardView();renderBills();
}
function monthOf(r){
  if(r.terdaftarPada)return new Date(r.terdaftarPada+25200000).toISOString().slice(0,7);
  const t=String(r.tanggal_daftar||r.timestamp||'');
  const m=t.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})/);
  return m?m[3]+'-'+m[2].padStart(2,'0'):/^\d{4}-\d\d/.test(t)?t.slice(0,7):'';
}
function dashboardView(){
  const month=today().slice(0,7), students=registered(),cash={},growth={},summary={pendaftaran:0,bulanan:0};
  let debt=0;
  for(const r of students){const m=monthOf(r);if(m)growth[m]=(growth[m]||0)+1;}
  const receive=(t,kind)=>{
    if(!t.amount||!t.date)return;
    const m=t.date.slice(0,7);
    cash[m]=(cash[m]||0)+t.amount;
    if(m===month)summary[kind]+=t.amount;
  };
  for(const a of Object.values(accountsData)){
    const fee=courseLedger.fee(a,courseSettings);
    if(fee!==null)debt+=Math.max(0,fee-courseLedger.total(a));
    for(const b of Object.values(a.bills||{}))for(const t of Object.values(b.payments||{}))receive(t,b.kind);
    for(const t of Object.values(a.courseReceipts||{}))receive(t,t.slot===0?'pendaftaran':'bulanan');
  }
  const months=Array.from({length:6},(_,i)=>{const d=new Date(month+'-01T00:00:00Z');d.setUTCMonth(d.getUTCMonth()-5+i);return d.toISOString().slice(0,7);});
  function chart(title,series,format){
    const max=Math.max(1,...months.map(m=>series[m]||0));
    return `<div class="tile"><b>${title}</b>${months.map(m=>`<div class="flex items-center gap-3 mt-2 text-xs"><span>${m}</span><div class="flex-1 bg-slate-800 rounded"><div class="bg-sky-400 h-2 rounded" style="width:${100*(series[m]||0)/max}%"></div></div>${format(series[m]||0)}</div>`).join('')}</div>`;
  }
  const tiles=[...states.map(x=>[x==='TAMAT'?'Alumni / tamat':x,students.filter(r=>studentState(r)===x).length]),['Pendapatan '+month,rp(cash[month]||0)],['Total tunggakan',rp(debt)]];
  el('dashboard').innerHTML=`<div class="stats">${tiles.map(([k,v])=>`<div class="tile"><small data-state="${k==='Alumni / tamat'?'TAMAT':k}">${k}</small><strong class="text-lg text-sky-300">${v}</strong></div>`).join('')}</div>
  <p class="my-3">Kas bulan ini · Pendaftaran ${rp(summary.pendaftaran)} · Bulanan ${rp(summary.bulanan)} · Status belum ditentukan ${students.filter(r=>!states.includes(studentState(r))).length}</p>
  <div class="grid md:grid-cols-2 gap-3">${chart('Siswa baru per bulan',growth,String)}${chart('Pendapatan per bulan',cash,rp)}</div>`;
}
function input(name,title,value='',type='text',max=300){
  return `<label>${title}<input name="${name}" type="${type}" value="${esc(value)}" maxlength="${max}" ${name==='note'?'':'required'} ${type==='number'?'min="0" step="1"':''} ${type==='date'?'max="'+today()+'"':''}></label>`;
}
function form(title,subtitle,fields,submit){
  const dialog=el('cashDialog'),f=el('cashForm');
  f.innerHTML=`<h3 class="text-lg font-bold text-sky-300">${esc(title)}</h3><p>${esc(subtitle)}</p>${fields}<div class="wrap mt-4"><button type="button" id="cancelCash">Tutup</button>${submit?'<button class="primary" type="submit">Simpan</button>':''}</div>`;
  el('cancelCash').onclick=()=>dialog.close();
  f.onsubmit=async e=>{
    e.preventDefault();
    if(!submit)return;
    const data=new FormData(f),v=Object.fromEntries(data);v.picks=data.getAll("pick");
    for(const k of ['amount','total'])if(k in v)v[k]=Number(v[k]);
    if(!confirm(title+' · '+(subtitle||v.nama||'')+'?'))return;
    const btn=f.querySelector('[type=submit]');btn.disabled=true;
    try{await submit(v);dialog.close();}catch(err){alert(err.message);}finally{btn.disabled=false;}
  };
  if(f.elements.kind&&el('kindBill').value)f.elements.kind.value=el('kindBill').value;
  dialog.showModal();
}
async function importStudents(all){
  const rows=registered().filter(r=>studentState(r)==='AKTIF'&&!accountsData[keyOf(r)]?.included&&codeOf(r)&&(!all||!Object.values(accountsData[keyOf(r)]?.log||{}).some(e=>e.op==='remove')));
  if(!rows.length)return alert('Tidak ada siswa aktif yang perlu diimpor.');
  const add=r=>post(accountsData[keyOf(r)]||{code:codeOf(r)},'include');
  if(!all){
    form('Impor siswa aktif','Centang siswa yang akan dimasukkan ke daftar pembayaran.',
      '<input id="paySearch" type="search" placeholder="Cari siswa"><label class="payTick"><input type="checkbox" id="payAll">Pilih semua yang tampil <span id="payPicked"></span></label><div class="payPickList">'+rows.map((r,i)=>'<label class="payTick"><input type="checkbox" name="pick" value="'+i+'">'+esc(label(r))+'</label>').join('')+'</div>',async v=>{
        const chosen=v.picks.map(i=>rows[i]);if(!chosen.length)throw Error('Centang minimal satu siswa.');
        await addMany(chosen);
      });
    const picks=[...el('cashForm').querySelectorAll('[name=pick]')],visible=()=>picks.filter(c=>c.parentElement.style.display!=='none'),check=el('payAll');
    function sync(){const shown=visible(),n=shown.filter(c=>c.checked).length;check.checked=!!n&&n===shown.length;check.indeterminate=n>0&&n<shown.length;check.disabled=!shown.length;el('payPicked').textContent=picks.filter(c=>c.checked).length+' dipilih';}
    check.onchange=()=>{visible().forEach(c=>c.checked=check.checked);sync()};
    el('paySearch').oninput=e=>{picks.forEach(c=>c.parentElement.style.display=label(rows[c.value]).toLowerCase().includes(e.target.value.toLowerCase().trim())?'':'none');sync()};
    picks.forEach(c=>c.onchange=sync);sync();return;
  }
  if(!confirm('Masukkan '+rows.length+' siswa aktif ke daftar angsuran?'))return;
  await addMany(rows);
  async function addMany(list){
    const failed=[];
    for(const r of list)try{await add(r);}catch(e){failed.push(codeOf(r)+' '+e.message);}
    alert('Berhasil '+(list.length-failed.length)+' dari '+list.length+' siswa.\n'+failed.join('\n'));
  }
}
function renderLegacyBills(){
  const dst=el('legacyAccounts'),query=el('findBill').value.trim().toLowerCase(),period=el('monthBill').value;
  const byCode=new Map(registered().map(r=>[keyOf(r),r]));
  const actions=[];
  const button=(text,fn)=>`<button data-action="${actions.push(fn)-1}">${text}</button>`;
  const rows=[],list=[];
  for(const [key,a] of Object.entries(accountsData)){
    if(!Object.keys(a.bills||{}).length)continue;
    const r=byCode.get(key),title=label(r||a);
    if(!title.toLowerCase().includes(query)) continue;
    const history=()=>form('Jejak perubahan',title,Object.values(a.log||{}).sort((x,y)=>y.at-x.at).map(e=>`<div class="tile my-2 break-words"><b>${esc(({adjust:'Edit tagihan',correct:'Koreksi pembayaran',pay:'Pembayaran',invoice:'Tagihan',remove:'Keluar',include:'Impor',manual:'Manual',status:'Status'})[e.op])} ${esc(e.bill)} ${esc(e.ref)}</b><small>${esc(new Date(e.at).toLocaleString('id-ID'))} · ${esc(e.uid)}</small>${esc(e.reason)}<br>${esc(JSON.stringify(e.before||e.from||''))} → ${esc(JSON.stringify(e.after||e.to||''))}</div>`).join(''));
    const run=async(op,fields={})=>{if(confirm('Konfirmasi perubahan daftar untuk '+title+'?'))await post(a,op,fields);};
    if(a.included||a.bills||!a.id||Object.values(a.log||{}).some(e=>e.op==='remove'))
      list.push(`<div class="wrap py-2 border-b border-slate-800"><span class="flex-1">${esc(title)}</span>${button('Riwayat lama',history)}</div>`);
    for(const [bill,b] of Object.entries(a.bills||{})){
      if(period&&b.period!==period||el('kindBill').value&&el('kindBill').value!==b.kind)continue;
      const sum=paid(b),left=b.total-sum,info=title+' · '+b.kind+' '+b.period;
      const reason=input('reason','Alasan koreksi','','text',250);
      const payment=(ref,t)=>form(ref?'Koreksi pembayaran':'Catat pembayaran',info,
        input('amount',ref?'Jumlah benar (0 untuk batalkan)':'Diterima (Rp)',t?.amount??left,'number')+
        input('date','Tanggal diterima',t?.date||today(),'date')+input('note','Catatan',t?.note)+(ref?reason:''),
        v=>post(a,ref?'correct':'pay',{...v,bill,ref}));
      const edit=()=>form('Edit tagihan',info,input('period','Periode',b.period,'month')+input('total','Nominal (Rp)',b.total,'number')+input('note','Catatan',b.note)+reason,v=>post(a,'adjust',{...v,bill}));
      const receipts=Object.entries(b.payments||{}).map(([ref,t])=>`<div class="my-1">${esc(t.date)} · ${rp(t.amount)} ${esc(t.note)} ${button('Koreksi',()=>payment(ref,t))}</div>`);
      rows.push(`<tr><td>${esc(title)}<small>${esc(b.note)}</small></td><td>${esc(b.kind)}<small>${esc(b.period)}</small></td><td>${rp(b.total)}</td><td>${rp(sum)}</td><td>${rp(left)}</td><td class="text-sky-300">${!left?'Lunas':sum?'Cicilan':'Belum Bayar'}</td><td>${left?button('Bayar',()=>payment()):''} ${button('Edit',edit)}</td><td>${receipts.join('')||'—'}</td></tr>`);
    }
  }
  dst.innerHTML=`<details open><summary>Daftar siswa dan riwayat (${list.length})</summary>${list.join('')||'Gunakan tombol + untuk menambah siswa.'}</details>
    <div class="overflow-x-auto mt-4"><table class="w-full"><thead><tr>${['Nama · NISGLC','Periode','Tagihan','Dibayar','Sisa','Status','Tindakan','Tanggal dan riwayat penerimaan'].map(x=>'<th>'+x+'</th>').join('')}</tr></thead><tbody>${rows.join('')}</tbody></table></div>${rows.length?'':'Belum ada tagihan untuk pilihan ini.'}`;
  dst.onclick=async e=>{
    const b=e.target.closest('button[data-action]');if(!b)return;
    try{b.disabled=true;await actions[b.dataset.action]();}catch(err){alert(err.message);}finally{b.disabled=false;}
  };
}

function displayedAccounts(){
  const byCode=new Map(registered().map(r=>[keyOf(r),r]));
  const q=el('findBill').value.trim().toLowerCase(),view=el('payList').value;
  return Object.entries(accountsData).filter(([,a])=>a.included||a.bills||a.courseReceipts||!a.id||a.closedFee||Object.values(a.log||{}).some(e=>['remove','include','manual'].includes(e.op)))
    .map(([k,a])=>({a,r:byCode.get(k),included:a.included&&(!a.id||byCode.has(k))}))
    .filter(x=>(view==='all'||(view==='included'?x.included:!x.included))&&label(x.r||x.a).toLowerCase().includes(q))
    .sort((x,y)=>label(x.r||x.a).localeCompare(label(y.r||y.a),'id',{numeric:true}));
}
function paymentMetrics(a){
  const slots=courseLedger.slots(a),total=slots.reduce((n,s)=>n+s.total,0),fee=courseLedger.fee(a,courseSettings);
  return {slots,total,fee,left:fee===null?null:fee-total,status:fee===null?'BELUM DITETAPKAN':total>=fee?'LUNAS':'BELUM LUNAS'};
}
function editCourse(a,r){
  if(!courseSettings.total)return alert('Simpan total biaya kursus terlebih dahulu.');
  const {slots,fee}=paymentMetrics(a);
  form('Edit pembayaran',label(r||a)+' · Biaya kursus '+rp(fee),
    '<p class="my-2 text-slate-300">Isi total nominal yang telah dibayar pada setiap tahap. Tanggal dipakai untuk tambahan pembayaran baru. Pengurangan nominal memerlukan alasan dan hanya mengoreksi penerimaan baru.</p>'+
    slots.map((s,i)=>'<div class="tile my-2"><strong>'+slotNames[i]+'</strong>'+
      input('total'+i,'Total dibayar (Rp)',s.total,'number')+
      input('date'+i,'Tanggal tambahan pembayaran',today(),'date')+
      '<small>Sudah tercatat '+rp(s.total)+(s.legacy?' · Penerimaan lama '+rp(s.legacy):'')+'</small></div>').join('')+
    '<label>Alasan koreksi (jika mengurangi pembayaran)<input name="reason" maxlength="250"></label>',
    v=>post(a,'courseEdit',{totals:slots.map((s,i)=>Number(v['total'+i])),dates:slots.map((s,i)=>v['date'+i]),reason:v.reason||''}));
}
function showCourseHistory(a,r){
  const entries=Object.entries(a.courseReceipts||{}).sort((x,y)=>y[1].date.localeCompare(x[1].date));
  const log=Object.values(a.log||{}).filter(e=>['courseEdit','courseCorrect','remove','include','manual','status'].includes(e.op)).sort((x,y)=>y.at-x.at);
  const history=entries.map(([ref,t],i)=>'<div class="tile my-2"><strong>'+esc(slotNames[t.slot]||'Pembayaran')+'</strong><div>'+rp(t.amount)+' · '+esc(t.date)+'</div><button type="button" data-receipt="'+i+'">Koreksi nominal / tanggal</button></div>').join('');
  form('Riwayat pembayaran',label(r||a),
    '<p>Penerimaan pada tabel baru</p>'+(history||'<p>Belum ada penerimaan baru.</p>')+
    '<details class="mt-3"><summary>Jejak perubahan</summary>'+log.map(e=>'<div class="tile my-2 break-words"><b>'+esc(({courseEdit:'Edit pembayaran',courseCorrect:'Koreksi penerimaan',remove:'Keluar daftar',include:'Masuk daftar',manual:'Siswa manual',status:'Status'})[e.op]||e.op)+'</b><small>'+esc(new Date(e.at).toLocaleString('id-ID'))+'</small>'+esc(e.reason||'')+'<br>'+esc(JSON.stringify(e.before||e.from||''))+' → '+esc(JSON.stringify(e.after||e.to||''))+'</div>').join('')+'</details>'+
    '<p class="mt-3 text-xs">Penerimaan yang berasal dari sistem tagihan sebelumnya tersedia pada bagian rincian tagihan lama.</p>');
  for(const b of el('cashForm').querySelectorAll('[data-receipt]'))b.onclick=()=>{
    const [ref,t]=entries[Number(b.dataset.receipt)];
    el('cashDialog').close();
    form('Koreksi pembayaran',label(r||a)+' · '+slotNames[t.slot],
      input('amount','Nominal benar (0 untuk batal)',t.amount,'number')+
      input('date','Tanggal pembayaran',t.date,'date')+input('reason','Alasan koreksi','','text',250),
      v=>post(a,'courseCorrect',{ref,amount:v.amount,date:v.date,reason:v.reason}));
  };
}
const courseHeaders=['No.','Nama siswa / NISGLC','Pendaftaran','Angsuran 1','Angsuran 2','Angsuran 3','Total dibayar','Sisa angsuran','Status'];
function courseTable(items,print=false){
  const tasks=[];
  const button=(title,fn)=>'<button type="button" data-job="'+(tasks.push(fn)-1)+'">'+title+'</button>';
  const body=items.map(({a,r,included},i)=>{
    const m=paymentMetrics(a);
    const actions=[button('Riwayat',()=>showCourseHistory(a,r))];
    if(included){
      actions.unshift(button('Edit',()=>editCourse(a,r)));
      actions.push(button('Hapus',async()=>{if(confirm('Keluarkan '+label(r||a)+' dari daftar? Riwayat pembayaran dan data siswa tetap tersimpan.'))await post(a,'remove')}));
    }else if((!a.id||r)&&studentState(r||a)==='AKTIF'){
      actions.push(button('Masukkan kembali',async()=>{if(confirm('Masukkan kembali '+label(r||a)+'?'))await post(a,'include')}));
    }
    if(!a.id)actions.push(button('Status',()=>form('Status siswa manual',label(a),'<select name="state">'+states.map(x=>'<option '+(a.state===x?'selected':'')+'>'+x+'</option>').join('')+'</select>',v=>post(a,'status',v))));
    const left=m.left===null?'—':m.left<0?'Lebih '+rp(-m.left):rp(m.left);
    return '<tr><td>'+(i+1)+'</td><td><strong>'+esc((r||a).nama||(r||a).nama_lengkap||'-')+'</strong><small>'+esc(codeOf(r||a))+'</small><small>Biaya '+(m.fee===null?'—':rp(m.fee))+(included?'':' · Di luar daftar')+'</small></td>'+
      m.slots.map(s=>'<td>'+rp(s.total)+(s.dates.length?'<small class="slotDate">'+esc(s.dates.join(', '))+'</small>':'')+'</td>').join('')+
      '<td class="paidTotal">'+rp(m.total)+'</td><td class="leftTotal '+(m.status==='LUNAS'?'lunas':'')+'">'+left+'</td><td style="color:'+(m.status==='LUNAS'?'#16a34a':m.status==='BELUM LUNAS'?'#f87171':'#64748b')+';font-weight:700">'+m.status+'</td>'+
      (print?'':'<td><div class="wrap">'+actions.join('')+'</div></td>')+'</tr>';
  }).join('');
  return {html:'<table id="'+(print?'coursePrintTable':'courseTable')+'" class="w-full"><thead><tr>'+courseHeaders.map(x=>'<th>'+x+'</th>').join('')+(print?'':'<th>Aksi</th>')+'</tr></thead><tbody>'+body+'</tbody></table>',tasks};
}
function renderBills(){
  const dst=el('accounts'),items=displayedAccounts(),{html,tasks}=courseTable(items);
  const metrics=items.map(x=>paymentMetrics(x.a));
  const received=metrics.reduce((n,m)=>n+m.total,0),remaining=metrics.reduce((n,m)=>n+Math.max(0,m.left||0),0),unknown=metrics.filter(m=>m.left===null).length;
  dst.innerHTML='<div class="wrap mb-3"><strong>'+items.length+' siswa</strong><span>· Total dibayar <strong class="text-emerald-400">'+rp(received)+'</strong></span><span>· Sisa terhitung <strong class="text-rose-300">'+rp(remaining)+'</strong></span>'+(unknown?'<span>'+unknown+' biaya belum ditetapkan</span>':'')+'</div>'+
    '<div class="overflow-x-auto">'+html+'</div>'+(items.length?'':'<p class="py-4 text-slate-400">Belum ada siswa pada pilihan daftar ini.</p>');
  dst.onclick=async e=>{const b=e.target.closest('[data-job]');if(!b)return;try{b.disabled=true;await tasks[Number(b.dataset.job)]();}catch(err){alert(err.message);}finally{b.disabled=false;}};
  renderLegacyBills();
}
function paymentOutput(excel){
  if(!loadedCash)return alert('Data masih dimuat.');
  const items=displayedAccounts();if(!items.length)return alert('Belum ada daftar pembayaran untuk pilihan ini.');
  if(excel){
    if(typeof XLSX==='undefined')return alert('Komponen Excel belum tersedia. Coba muat ulang.');
    const data=items.map(({a,r,included},i)=>{
      const m=paymentMetrics(a),out={'No.':i+1,'Nama':(r||a).nama||(r||a).nama_lengkap||'-','NISGLC':codeOf(r||a),'Biaya kursus':m.fee??''};
      m.slots.forEach((s,i)=>{out[slotNames[i]]=s.total;out['Tanggal '+slotNames[i]]=s.dates.join(', ')});
      return {...out,'Total dibayar':m.total,'Sisa angsuran':m.left===null?'':Math.max(0,m.left),'Kelebihan bayar':m.left===null?'':Math.max(0,-m.left),'Status':m.status,'Daftar':included?'Dalam daftar':'Di luar daftar'};
    });
    const wb=XLSX.utils.book_new(),ws=XLSX.utils.json_to_sheet(data);ws['!cols']=Object.keys(data[0]).map(k=>({wch:k==='Nama'?28:k.startsWith('Tanggal')?24:18}));XLSX.utils.book_append_sheet(wb,ws,'Pembayaran siswa');XLSX.writeFile(wb,'Pembayaran_LKP_'+today()+'.xlsx');return;
  }
  let paper=el('paymentPrint');
  if(!paper){paper=document.createElement('div');paper.id='paymentPrint';document.body.append(paper);}
  paper.innerHTML='<h1>LKP GLOBAL COURSE · REKAP PEMBAYARAN SISWA</h1><p>Tanggal cetak '+today()+' · Biaya umum '+(courseSettings.total?rp(courseSettings.total):'Belum ditetapkan')+' · '+items.length+' siswa</p>'+courseTable(items,true).html;
  document.body.classList.add('printPayment');window.print();
}
window.addEventListener('afterprint',()=>{document.body.classList.remove('printPayment');el('paymentPrint')?.replaceChildren()});
