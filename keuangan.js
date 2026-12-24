'use strict';
let accountsData={},studentsSnapshot,loadedCash=false;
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
  database.ref('keuangan').on('value',snap=>{accountsData=snap.val()||{};loadedCash=true;refreshLedger();},readError);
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
  for(const a of Object.values(accountsData))for(const b of Object.values(a.bills||{})){
    debt+=b.total-paid(b);
    for(const t of Object.values(b.payments||{})){
      const m=t.date.slice(0,7);
      cash[m]=(cash[m]||0)+t.amount;
      if(m===month)summary[b.kind]+=t.amount;
    }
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
    const v=Object.fromEntries(new FormData(f));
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
  if(!all)return form('Impor siswa aktif','',`<label>Siswa<select name="i">${rows.map((r,i)=>`<option value="${i}">${esc(label(r))}</option>`).join('')}</select></label>`,v=>add(rows[v.i]));
  if(!confirm('Masukkan '+rows.length+' siswa aktif ke daftar angsuran?'))return;
  let failed=[];
  for(const r of rows)try{await add(r);}catch(e){failed.push(codeOf(r)+' '+e.message);}
  alert('Berhasil '+(rows.length-failed.length)+' dari '+rows.length+' siswa.\n'+failed.join('\n'));
}
function renderBills(){
  const dst=el('accounts'),query=el('findBill').value.trim().toLowerCase(),period=el('monthBill').value;
  const byCode=new Map(registered().map(r=>[keyOf(r),r]));
  const actions=[];
  const button=(text,fn)=>`<button data-action="${actions.push(fn)-1}">${text}</button>`;
  const rows=[],list=[];
  for(const [key,a] of Object.entries(accountsData)){
    const r=byCode.get(key),title=label(r||a);
    if(!title.toLowerCase().includes(query)) continue;
    const history=()=>form('Jejak perubahan',title,Object.values(a.log||{}).sort((x,y)=>y.at-x.at).map(e=>`<div class="tile my-2 break-words"><b>${esc(({adjust:'Edit tagihan',correct:'Koreksi pembayaran',pay:'Pembayaran',invoice:'Tagihan',remove:'Keluar',include:'Impor',manual:'Manual',status:'Status'})[e.op])} ${esc(e.bill)} ${esc(e.ref)}</b><small>${esc(new Date(e.at).toLocaleString('id-ID'))} · ${esc(e.uid)}</small>${esc(e.reason)}<br>${esc(JSON.stringify(e.before||e.from||''))} → ${esc(JSON.stringify(e.after||e.to||''))}</div>`).join(''));
    const run=async(op,fields={})=>{if(confirm('Konfirmasi perubahan daftar untuk '+title+'?'))await post(a,op,fields);};
    const enabled=a.included&&(!a.id||r);
    const tools=[button('Riwayat',history)];
    if(enabled){
      tools.unshift(button('+ Tagihan',()=>form('Buat tagihan',title,
        '<label>Jenis<select name="kind"><option value="bulanan">Bulanan / angsuran</option><option value="pendaftaran">Pendaftaran</option></select></label>'+
        input('period','Periode',period||today().slice(0,7),'month')+input('total','Nominal (Rp)','','number')+input('note','Catatan'),v=>post(a,'invoice',v))));
      tools.push(button('Keluarkan',()=>run('remove')));
    }
    if(!a.id){
      if(!a.included&&a.state==='AKTIF')tools.push(button('Masukkan kembali',()=>run('include')));
      tools.push(button('Status',()=>form('Status siswa manual',title,'<select name="state">'+states.map(x=>'<option '+(a.state===x?'selected':'')+'>'+x+'</option>').join('')+'</select>',v=>post(a,'status',v))));
    }
    if(a.included||a.bills||!a.id||Object.values(a.log||{}).some(e=>e.op==='remove'))
      list.push(`<div class="wrap py-2 border-b border-slate-800"><span class="flex-1">${esc(title)}<small>${enabled?'Dalam daftar':'Di luar daftar'} · ${esc(a.id&&!r?'Arsip':studentState(r||a))}</small></span>${tools.join('')}</div>`);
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
