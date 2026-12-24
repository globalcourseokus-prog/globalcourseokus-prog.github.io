'use strict';
function initSchedule(){
  const days=['Senin','Selasa','Rabu','Kamis','Jumat','Sabtu','Minggu'];
  const dialog=el('scheduleDialog'),f=el('scheduleForm'),day=el('dayFilter');
  let rows={};
  day.innerHTML='<option value="">Semua hari</option>'+days.map((n,i)=>'<option value="'+(i+1)+'">'+n+'</option>').join('');
  const norm=x=>String(x).normalize('NFKC').trim().replace(/\s+/g,' ').replace(/^kelas\s+/i,'').toUpperCase();
  const key=r=>Spark.canonical(r.code);
  const compare=(a,b)=>a.localeCompare(b,'id',{numeric:true});
  const signature=r=>JSON.stringify([key(r),norm(r.kelas),[...r.days].sort().join(''),r.start,r.end]);
  const box=el('scheduleRows').closest('div');
  box.replaceChildren();
  const css=document.createElement('style');
  css.textContent=`
  #scheduleDialog{width:min(94vw,600px)}
  #scheduleForm .tick{display:flex;align-items:center;gap:9px;cursor:pointer;width:auto;padding:5px;margin:0}
  #scheduleForm .tick input{width:17px;height:17px;accent-color:#0284c7;flex:none}
  .schList{max-height:24vh;overflow:auto;background:#091427;border-radius:10px;padding:6px}
  .schList .tick:has(:checked){background:#123550;border-radius:6px}
  .schHead{display:flex;align-items:center;gap:10px;flex-wrap:wrap;padding:12px;background:#132942;border-radius:12px;margin-top:18px;color:#7dd3fc}
  .schHead strong{font-size:16px;overflow-wrap:anywhere}
  .schHead span{margin-right:auto}
  .schScroll{overflow-x:auto}.schScroll table{width:100%}
  #schedulePrint{display:none}
  @media print{
    @page{size:A4 portrait;margin:14mm}
    body.printSchedule{display:block!important;background:white!important;color:#111!important}
    body.printSchedule > :not(#schedulePrint){display:none!important}
    #schedulePrint{display:block;font:10pt Arial,sans-serif}
    #schedulePrint section+section{break-before:page}
    #schedulePrint h1{font-size:16pt;font-weight:bold;border-bottom:2px solid #16456a;padding-bottom:8pt}
    #schedulePrint h2{font-size:13pt;font-weight:bold;margin:10pt 0}
    #schedulePrint table{width:100%;border-collapse:collapse}
    #schedulePrint th,#schedulePrint td{border:1px solid #94a3b8;padding:6pt;text-align:left;overflow-wrap:anywhere}
    #schedulePrint tr{break-inside:avoid}
  }`;
  document.head.append(css);
  const paper=document.createElement('div');paper.id='schedulePrint';document.body.append(paper);
  function groups(data){
    const result=new Map();
    for(const pair of Object.entries(data)){
      const k=norm(pair[1].kelas);
      if(!result.has(k))result.set(k,[]);
      result.get(k).push(pair);
    }
    for(const list of result.values())list.sort((a,b)=>compare(a[1].nama,b[1].nama)||compare(a[1].start,b[1].start));
    return [...result].sort(([a],[b])=>compare(a,b));
  }
  const count=list=>new Set(list.map(([,r])=>key(r))).size;
  const dayText=r=>[...r.days].map(d=>days[d-1]).join(', ');
  function table(list,print){
    return '<table><thead><tr><th>No.</th><th>Nama siswa</th><th>NISGLC</th><th>Hari</th><th>Jam (WIB)</th>'+(print?'':'<th>Aksi</th>')+'</tr></thead><tbody>'+
      list.map(([,r],i)=>'<tr>'+[i+1,r.nama,r.code,dayText(r),r.start+' – '+r.end].map(x=>'<td>'+esc(x)+'</td>').join('')+(print?'':'<td><button>Edit</button> <button>Hapus</button></td>')+'</tr>').join('')+'</tbody></table>';
  }
  function printClass(only){
    const sets=groups(rows).filter(([k])=>!only||k===only);
    if(!sets.length)return alert('Belum ada jadwal untuk dicetak.');
    paper.innerHTML=sets.map(([k,list])=>'<section><h1>LKP GLOBAL COURSE · JADWAL KURSUS</h1><h2>Kelas '+esc(k)+' · '+count(list)+' siswa</h2>'+table(list,true)+'</section>').join('');
    document.body.classList.add('printSchedule');
    window.print();
  }
  window.addEventListener('afterprint',()=>{document.body.classList.remove('printSchedule');paper.replaceChildren()});
  const printAll=document.createElement('button');printAll.textContent='Cetak semua kelas';printAll.onclick=()=>printClass();
  day.after(printAll);
  function summary(){
    const d=new Date(today()+'T00:00:00Z').getUTCDay()||7;
    const slots=[], totals=[];
    for(const [k,list] of groups(rows)){
      totals.push('<div class="sumline"><span>Kelas '+esc(k)+'</span><strong>'+count(list)+' siswa</strong></div>');
      const times=new Map();
      for(const [,r] of list){
        if(!r.days.includes(String(d)))continue;
        const t=r.start+' – '+r.end;
        if(!times.has(t))times.set(t,new Set());
        times.get(t).add(key(r));
      }
      for(const [t,ids] of times)slots.push({t,k,n:ids.size});
    }
    el('byClass').innerHTML=totals.join('')||'Belum ada kelas terjadwal.';
    el('todaySlots').innerHTML=slots.sort((a,b)=>compare(a.t,b.t)).map(({t,k,n})=>
      '<div class="sumline"><span><strong>'+esc(t)+'</strong> · Kelas '+esc(k)+'</span><small>'+n+' siswa</small></div>').join('')||'Tidak ada jadwal hari ini.';
  }
  window.refreshScheduleSummary=summary;
  function render(){
    const q=el('findSchedule').value.trim().toLowerCase();
    box.replaceChildren();
    for(const [k,list] of groups(rows)){
      const shown=list.filter(([,r])=>r.days.includes(day.value)&&[r.nama,r.code,'Kelas '+k].join(' ').toLowerCase().includes(q));
      if(!shown.length)continue;
      const section=document.createElement('section');
      section.innerHTML='<div class="schHead"><strong>Kelas '+esc(k)+'</strong><span>'+count(list)+' siswa'+(shown.length===list.length?'':' · '+count(shown)+' ditampilkan')+'</span><button>Cetak kelas</button></div><div class="schScroll">'+table(shown,false)+'</div>';
      section.querySelector('button').onclick=()=>printClass(k);
      section.querySelectorAll('tbody tr').forEach((tr,i)=>{
        const [id,r]=shown[i],buttons=tr.querySelectorAll('button');
        buttons[0].onclick=()=>show('edit',id,r);
        buttons[1].onclick=async()=>{
          if(!confirm('Hapus jadwal '+r.nama+' di kelas '+k+'?'))return;
          try{await Spark.transaction('jadwal_kursus',all=>{
            if(all?.[id]?.rev!==r.rev)throw Error('Jadwal berubah. Periksa ulang.');
            delete all[id];return {updated:all,result:true};
          })}catch(e){alert(e.message)}
        };
      });
      box.append(section);
    }
    if(!box.children.length)box.textContent='Belum ada jadwal yang cocok.';
  }
  function show(mode,id,prev={}){
    const multi=mode==='one'||mode==='all';
    const active=registered().filter(r=>studentState(r)==='AKTIF'&&codeOf(r)).sort((a,b)=>compare(label(a),label(b)));
    if(multi&&!active.length)return alert('Belum ada siswa aktif.');
    const fields=multi?'<input id="schFind" type="search" placeholder="Cari nama atau NISGLC"><div class="wrap"><label class="tick"><input type="checkbox" id="schAll">Pilih semua yang tampil</label><strong id="schN" aria-live="polite"></strong></div><div class="schList">'+active.map((r,i)=>'<label class="tick"><input type="checkbox" name="pick" value="'+i+'" '+(mode==='all'?'checked':'')+'>'+esc(label(r))+'</label>').join('')+'</div>':
      input('nama','Nama siswa',prev.nama,'text',120)+input('code','NISGLC',prev.code,'text',100);
    f.innerHTML='<h3 class="text-lg font-bold text-sky-300">Jadwal Kursus</h3>'+fields+input('kelas','Kelas',prev.kelas,'text',80)+
      '<fieldset><legend>Hari kursus</legend><div class="wrap">'+days.map((n,i)=>'<label class="tick"><input type="checkbox" name="day" value="'+(i+1)+'" '+(prev.days?.includes(i+1)?'checked':'')+'>'+n+'</label>').join('')+'</div></fieldset>'+
      '<div class="grid grid-cols-2 gap-3">'+input('start','Jam mulai',prev.start,'time')+input('end','Jam selesai',prev.end,'time')+'</div>'+
      '<div class="wrap mt-4"><button type="button">Batal</button><button type="submit" class="primary">Simpan</button></div>';
    if(multi){
      const picks=[...f.querySelectorAll('[name=pick]')],all=el('schAll'),search=el('schFind');
      const visible=()=>picks.filter(c=>c.parentElement.style.display!=='none');
      function sync(){
        const v=visible(),n=v.filter(c=>c.checked).length;
        all.disabled=!v.length;all.checked=n>0&&n===v.length;all.indeterminate=n>0&&n<v.length;
        el('schN').textContent=picks.filter(c=>c.checked).length+' dipilih';
      }
      all.onchange=()=>{visible().forEach(c=>c.checked=all.checked);sync()};
      search.oninput=()=>{picks.forEach(c=>c.parentElement.style.display=label(active[c.value]).toLowerCase().includes(search.value.toLowerCase().trim())?'':'none');sync()};
      picks.forEach(c=>c.onchange=sync);sync();
    }
    f.querySelector('button').onclick=()=>dialog.close();
    f.onsubmit=async e=>{
      e.preventDefault();
      const data=new FormData(f),v=Object.fromEntries(data),chosen=data.getAll('day').join('');
      const people=multi?data.getAll('pick').map(i=>active[i]):[{nama:v.nama.trim(),code:v.code.trim()}];
      if(!people.length)return alert('Centang minimal satu siswa.');
      if(!chosen||!v.kelas.trim())return alert('Isi kelas dan pilih hari.');
      if(v.start>=v.end)return alert('Jam selesai harus lebih akhir dari jam mulai.');
      if(multi&&people.some(r=>!registered().includes(r)||studentState(r)!=='AKTIF'))return alert('Data siswa berubah. Buka kembali formulir.');
      if(!confirm('Simpan jadwal kelas '+norm(v.kelas)+' untuk '+people.length+' siswa?'))return;
      const btn=f.querySelector('[type=submit]');btn.disabled=true;
      try{
        const items=people.map(r=>({nama:r.nama||r.nama_lengkap||'',code:String(codeOf(r)),kelas:v.kelas.trim(),days:chosen,start:v.start,end:v.end,rev:(prev.rev||0)+1}));
        const added=await Spark.transaction('jadwal_kursus',old=>{
          const all=old||{};
          if(id&&all[id]?.rev!==prev.rev)throw Error('Jadwal sudah berubah.');
          if(id)delete all[id];
          const seen=new Set(Object.values(all).map(signature));
          let count=0;
          for(const r of items){
            if(!Spark.canonical(r.code)||!r.nama)throw Error('Periksa nama dan NISGLC.');
            if(seen.has(signature(r)))continue;
            seen.add(signature(r));all[id||crypto.randomUUID()]=r;count++;
          }
          if(!count)throw Error('Jadwal identik sudah ada.');
          return {updated:all,result:count};
        });
        dialog.close();if(added<items.length)alert(added+' jadwal ditambahkan. Jadwal identik dilewati.');
      }catch(err){alert(err.message);}finally{btn.disabled=false;}
    };
    dialog.showModal();
  }
  el('findSchedule').oninput=day.onchange=render;
  el('oneSchedule').textContent='+ Pilih siswa aktif';
  el('oneSchedule').onclick=()=>show('one');el('allSchedule').onclick=()=>show('all');el('manualSchedule').onclick=()=>show('manual');
  Spark.db.ref('jadwal_kursus').on('value',s=>{rows=s.val()||{};render();summary();},readError);
}
