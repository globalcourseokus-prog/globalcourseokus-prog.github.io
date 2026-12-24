'use strict';
function initSchedule(){
  const days=['Senin','Selasa','Rabu','Kamis','Jumat','Sabtu','Minggu'];
  const dialog=el('scheduleDialog'),f=el('scheduleForm'),day=el('dayFilter');
  let rows={};
  day.innerHTML='<option value="">Semua hari</option>'+days.map((n,i)=>'<option value="'+(i+1)+'">'+n+'</option>').join('');
  function render(){
    const q=el('findSchedule').value.trim().toLowerCase(),body=el('scheduleRows');
    body.replaceChildren();
    let n=0;
    for(const [id,r] of Object.entries(rows).sort((a,b)=>a[1].start.localeCompare(b[1].start))){
      if(!r.days.includes(day.value)||![r.nama,r.code,r.kelas].join(' ').toLowerCase().includes(q))continue;
      const tr=body.insertRow();
      for(const v of [++n,r.nama,r.code,r.kelas,[...r.days].map(d=>days[d-1]).join(', '),r.start,r.end])tr.insertCell().textContent=v;
      const cell=tr.insertCell();cell.innerHTML='<button>Edit</button> <button>Hapus</button>';
      cell.firstChild.onclick=()=>show('edit',id,r);
      cell.lastChild.onclick=async()=>{
        if(!confirm('Hapus jadwal '+r.nama+' untuk '+r.kelas+'?'))return;
        try{await Spark.db.ref('jadwal_kursus/'+id).transaction(old=>{
          if(old?.rev!==r.rev)return;
          return null;
        },undefined,false).then(t=>{if(!t.committed)throw Error('Jadwal berubah. Periksa ulang.');});}
        catch(e){alert(e.message);}
      };
    }
    if(!n)body.innerHTML='<tr><td colspan="8">Belum ada jadwal yang cocok.</td></tr>';
  }
  function show(mode,id,prev={}){
    const active=registered().filter(r=>studentState(r)==='AKTIF'&&codeOf(r));
    if(['one','all'].includes(mode)&&!active.length)return alert('Belum ada siswa aktif.');
    const fields=mode==='one'?'<label>Siswa<select name="i">'+active.map((r,i)=>'<option value="'+i+'">'+esc(label(r))+'</option>').join('')+'</select></label>':
      mode==='all'?'<p>'+active.length+' siswa aktif akan memakai jadwal ini.</p>':
      input('nama','Nama siswa',prev.nama,'text',120)+input('code','NISGLC',prev.code,'text',100);
    f.innerHTML='<h3 class="text-lg text-sky-300 font-bold">Jadwal Kursus</h3>'+fields+input('kelas','Kelas',prev.kelas,'text',80)+
      '<fieldset><legend>Hari kursus</legend><div class="wrap">'+days.map((n,i)=>'<label style="width:auto"><input style="display:inline;width:auto" type="checkbox" name="day" value="'+(i+1)+'" '+(prev.days?.includes(i+1)?'checked':'')+'> '+n+'</label>').join('')+'</div></fieldset>'+
      input('start','Jam mulai',prev.start,'time')+input('end','Jam selesai',prev.end,'time')+
      '<div class="wrap mt-4"><button type="button">Batal</button><button type="submit" class="primary">Simpan</button></div>';
    f.querySelector('button').onclick=()=>dialog.close();
    f.onsubmit=async e=>{
      e.preventDefault();
      const data=new FormData(f),v=Object.fromEntries(data),chosen=data.getAll('day').join('');
      if(!chosen||v.start>=v.end||!v.kelas.trim())return alert('Isi kelas, hari dan jam yang benar.');
      const people=mode==='all'?active:mode==='one'?[active[v.i]]:[{nama:v.nama.trim(),code:v.code.trim()}];
      if(!confirm('Simpan jadwal '+people.length+' siswa?'))return;
      const btn=f.querySelector('[type=submit]');btn.disabled=true;
      try{
        const items=people.map(r=>({nama:r.nama||r.nama_lengkap||'',code:String(codeOf(r)),kelas:v.kelas.trim(),days:chosen,start:v.start,end:v.end,rev:(prev.rev||0)+1}));
        const signature=r=>JSON.stringify([Spark.canonical(r.code),r.kelas.normalize('NFKC').trim().toLowerCase().replace(/\s+/g,' '),r.days,r.start,r.end]);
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
  el('oneSchedule').onclick=()=>show('one');el('allSchedule').onclick=()=>show('all');el('manualSchedule').onclick=()=>show('manual');
  Spark.db.ref('jadwal_kursus').on('value',s=>{rows=s.val()||{};render();},readError);
}
