import React, { useState, useEffect } from 'react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../App'

const CORR_LABELS = { korekta_inwentury:'Korekta inwentury', uszkodzenie:'Uszkodzenie', reklamacja:'Reklamacja', inne:'Inne' }

export default function MagazynWG() {
  const { profile } = useAuth()
  const canEdit = true
  const isAdmin = profile?.role === 'admin'

  const [goods, setGoods] = useState([])      // merged finished_goods + available
  const [wzDocs, setWzDocs] = useState([])
  const [loading, setLoading] = useState(true)
  const [section, setSection] = useState('polprodukt')
  const [expanded, setExpanded] = useState(null)
  const [search, setSearch] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  const [wzModal, setWzModal] = useState(false)
  const [wzGood, setWzGood] = useState(null)
  const [wzForm, setWzForm] = useState({})
  const [corrModal, setCorrModal] = useState(false)
  const [corrGood, setCorrGood] = useState(null)
  const [corrForm, setCorrForm] = useState({ correction_type:'korekta_inwentury', delta_kg:'', reason:'', event_date:new Date().toISOString().slice(0,10) })

  // Edycja / usuwanie WZ
  const [editWz, setEditWz] = useState(null)
  const [editWzForm, setEditWzForm] = useState({})
  const [editWzSaving, setEditWzSaving] = useState(false)
  const [editWzErr, setEditWzErr] = useState('')
  const [delWz, setDelWz] = useState(null)

  // Wydanie Zewnętrzne — wiele pozycji (1 WZ, kilka towarów dla klienta)
  const [mwzModal, setMwzModal] = useState(false)
  const [mwzHead, setMwzHead] = useState({ issue_date:'', recipient:'', carrier:'', notes:'' })
  const [mwzLines, setMwzLines] = useState([])
  const [mwzSaving, setMwzSaving] = useState(false)
  const [mwzErr, setMwzErr] = useState('')
  const [delWzGroup, setDelWzGroup] = useState(null)
  const [expandedWz, setExpandedWz] = useState(null)

  useEffect(() => { load() }, [])

  async function load() {
    setLoading(true)
    const [{ data: vfg }, { data: fgx }, { data: wz }] = await Promise.all([
      supabase.from('v_finished_goods').select('*'),
      supabase.from('finished_goods').select('id,bb_code,lot_code,order_id,quantity_kg,unit_count,unit_weight_kg,orders(order_number,bom(code_ext))'),
      supabase.from('wz_documents').select('*, finished_goods(lot_code, production_batches(recipes(code,name)), orders(order_number, bom(code_ext)))').order('created_at',{ascending:false}).limit(50),
    ])
    const xmap={}; (fgx||[]).forEach(x=>{xmap[x.id]=x})
    const merged=(vfg||[]).map(g=>{ const x=xmap[g.id]||{}; return { ...g, bb_code:x.bb_code, lot_code:x.lot_code, order_id:x.order_id, order_number:x.orders?.order_number||g.order_number, bom_code:x.orders?.bom?.code_ext||null, packed_qty_kg:x.quantity_kg, unit_count:x.unit_count??g.unit_count, unit_weight_kg:x.unit_weight_kg??g.unit_weight_kg } })
    setGoods(merged); setWzDocs(wz||[]); setLoading(false)
  }

  const num = v => { const n=parseFloat(String(v==null?'':v).replace(',','.')); return isNaN(n)?0:n }
  const fmt = v => parseFloat(v||0).toLocaleString('pl-PL',{maximumFractionDigits:3})

  const avail = g => parseFloat(g.available_kg||0)
  const luz = goods.filter(g => (g.form!=='spakowane') && avail(g)>0.001)
  const spak = goods.filter(g => g.form==='spakowane' && avail(g)>0.001)

  function group(list, keyFn, labelFn) {
    const m={}
    list.forEach(g=>{ const k=keyFn(g)||'—'; if(!m[k]) m[k]={ key:k, label:labelFn(g), available:0, items:[] }; m[k].available+=avail(g); m[k].items.push(g) })
    return Object.values(m).sort((a,b)=>String(a.key).localeCompare(String(b.key)))
  }
  const q=search.toLowerCase()
  const luzGroups = group(luz, g=>g.recipe_code, g=>`${g.recipe_code} — ${g.recipe_name}`).filter(gr=>!q||gr.key.toLowerCase().includes(q)||gr.label.toLowerCase().includes(q))
  const spakGroups = group(spak, g=>g.bom_code||g.recipe_code, g=>g.bom_code?`${g.bom_code}`:`${g.recipe_code} — ${g.recipe_name}`).filter(gr=>!q||gr.key.toLowerCase().includes(q)||gr.label.toLowerCase().includes(q))
  // WZ pogrupowane po numerze (1 WZ może mieć kilka pozycji)
  const wzGroups = Object.values((wzDocs||[]).reduce((m,w)=>{ if(!m[w.wz_number]) m[w.wz_number]={ wz_number:w.wz_number, issue_date:w.issue_date, recipient:w.recipient, rows:[], total:0 }; m[w.wz_number].rows.push(w); m[w.wz_number].total+=parseFloat(w.quantity_kg||0); return m },{}))

  // ── Korekta ──
  function openCorr(g){ setCorrGood(g); setCorrForm({ correction_type:'korekta_inwentury', delta_kg:'', reason:'', event_date:new Date().toISOString().slice(0,10) }); setError(''); setCorrModal(true) }
  async function saveCorr(){
    const delta=num(corrForm.delta_kg)
    if (!delta) { setError('Podaj wartość korekty (± kg)'); return }
    setSaving(true); setError('')
    const { error: err } = await supabase.from('fg_corrections').insert({ finished_good_id:corrGood.id, correction_type:corrForm.correction_type, delta_kg:delta, reason:corrForm.reason||null, event_date:corrForm.event_date, approved_by:profile?.id })
    setSaving(false); if (err) { setError(err.message); return }
    setCorrModal(false); load()
  }

  // ── WZ ──
  async function genWz(){ const y=new Date().getFullYear(); const { data }=await supabase.from('wz_documents').select('wz_number').ilike('wz_number',`WZ-${y}-%`).order('wz_number',{ascending:false}).limit(1); let n=1; if(data&&data.length){n=(parseInt(data[0].wz_number.split('-')[2])||0)+1} return `WZ-${y}-${String(n).padStart(4,'0')}` }
  function openWz(g){ setWzGood(g); setWzForm({ issue_date:new Date().toISOString().slice(0,10), quantity_kg:avail(g).toFixed(3), recipient:g.client||'', carrier:'', notes:'', unit_type:g.unit_type||'worek', pallets:g.pallets??'', unit_count:g.unit_count??'', unit_weight_kg:g.unit_weight_kg??'' }); setError(''); setWzModal(true) }
  async function saveWz(){
    const qty=num(wzForm.quantity_kg)
    if (!(qty>0)) { setError('Podaj ilość do wydania'); return }
    if (qty>avail(wzGood)+0.001) { setError(`Za dużo — dostępne ${avail(wzGood).toFixed(3)} kg`); return }
    setSaving(true); setError('')
    const wzNumber=await genWz()
    const { error: err } = await supabase.from('wz_documents').insert({ wz_number:wzNumber, finished_good_id:wzGood.id, order_id:wzGood.order_id||null, issue_date:wzForm.issue_date, quantity_kg:qty, recipient:wzForm.recipient||null, carrier:wzForm.carrier||null, notes:wzForm.notes||null, unit_type:wzForm.unit_type||null, pallets:wzForm.pallets===''?null:parseInt(wzForm.pallets), unit_count:wzForm.unit_count===''?null:parseInt(wzForm.unit_count), unit_weight_kg:wzForm.unit_weight_kg===''?null:num(wzForm.unit_weight_kg), issued_by:profile?.id })
    if (err) { setError(err.message); setSaving(false); return }
    // pełne wydanie zlecenia -> status wyslane
    if (wzGood.order_id && qty+0.001>=avail(wzGood)) await supabase.from('orders').update({ status:'wyslane', updated_at:new Date().toISOString() }).eq('id', wzGood.order_id)
    setSaving(false); setWzModal(false); printWz(wzNumber, wzGood, { ...wzForm, quantity_kg:qty }); load()
  }

  function printWz(wzNumber, good, form){
    const qty=parseFloat(form.quantity_kg).toFixed(3)
    const html=`<!DOCTYPE html><html lang="pl"><head><meta charset="UTF-8"><title>WZ ${wzNumber}</title><style>*{box-sizing:border-box;margin:0;padding:0}body{font-family:Arial,sans-serif;font-size:11px;padding:16px}.header{display:flex;justify-content:space-between;border-bottom:2px solid #0F6E56;padding-bottom:10px;margin-bottom:14px}.company{font-size:16px;font-weight:bold;color:#0F6E56}.wz-number{font-size:18px;font-weight:bold;color:#0F6E56;margin-top:4px}.info-grid{display:grid;grid-template-columns:1fr 1fr 1fr;gap:8px;margin-bottom:14px}.info-box{border:1px solid #D3D1C7;border-radius:4px;padding:6px 10px}.info-label{font-size:9px;color:#888;text-transform:uppercase;margin-bottom:2px}.info-value{font-size:13px;font-weight:bold}table{width:100%;border-collapse:collapse;margin-bottom:14px}th{background:#0F6E56;color:#fff;padding:6px;font-size:9px;text-align:left;border:1px solid #085041}td{padding:6px;border:1px solid #D3D1C7;font-size:11px}.total td{background:#E1F5EE;font-weight:bold}.sig-grid{display:grid;grid-template-columns:1fr 1fr 1fr;gap:24px;margin-top:16px}.sig-line{border-bottom:1px solid #333;margin-top:28px;margin-bottom:4px}.sig-label{font-size:9px;color:#888;text-transform:uppercase}@media print{@page{margin:10mm;size:A4}}</style></head><body><div class="header"><div><div class="company">InstantMix Pro</div><div style="font-size:13px;font-weight:bold;margin-top:3px">Wydanie Zewnętrzne (WZ)</div><div class="wz-number">${wzNumber}</div></div><div style="text-align:right;font-size:10px;color:#555">Data wydania: <strong>${form.issue_date}</strong><br>Wystawił: <strong>${profile?.full_name||'—'}</strong></div></div><div class="info-grid"><div class="info-box"><div class="info-label">Odbiorca</div><div class="info-value">${form.recipient||'—'}</div></div><div class="info-box"><div class="info-label">Przewoźnik</div><div class="info-value">${form.carrier||'—'}</div></div><div class="info-box"><div class="info-label">Nr zlecenia</div><div class="info-value">${good.order_number||'—'}</div></div><div class="info-box"><div class="info-label">Wyrób (BOM)</div><div class="info-value">${good.bom_code||good.recipe_code}</div></div><div class="info-box"><div class="info-label">LOT</div><div class="info-value">${good.lot_code||'—'}</div></div><div class="info-box"><div class="info-label">Produkt</div><div class="info-value">${good.recipe_code} — ${good.recipe_name}</div></div></div><table><thead><tr><th>Lp.</th><th>Wyrób</th><th>LOT</th><th style="text-align:right">Palety</th><th style="text-align:right">Opakowań</th><th style="text-align:right">Ilość (kg)</th></tr></thead><tbody><tr><td>1</td><td>${good.bom_code||good.recipe_name}</td><td>${good.lot_code||'—'}</td><td style="text-align:right">${form.pallets||'—'}</td><td style="text-align:right">${form.unit_count||'—'}</td><td style="text-align:right;font-weight:bold">${qty}</td></tr><tr class="total"><td colspan="5" style="text-align:right">RAZEM:</td><td style="text-align:right">${qty} kg</td></tr></tbody></table>${form.notes?`<div style="font-size:10px;color:#555;margin-bottom:10px"><strong>Uwagi:</strong> ${form.notes}</div>`:''}<div class="sig-grid"><div><div class="sig-label">Wydał (magazyn)</div><div class="sig-line"></div><div class="sig-label">Imię, nazwisko i podpis</div></div><div><div class="sig-label">Odebrał</div><div class="sig-line"></div><div class="sig-label">Imię, nazwisko i podpis</div></div><div><div class="sig-label">Zatwierdził</div><div class="sig-line"></div><div class="sig-label">Imię, nazwisko i podpis</div></div></div><script>window.onload=function(){window.print()}</script></body></html>`
    const w=window.open('','_blank'); w.document.write(html); w.document.close()
  }

  // ── Wydanie Zewnętrzne (wiele pozycji) ──
  function openMultiWz(){
    setMwzHead({ issue_date:new Date().toISOString().slice(0,10), recipient:'', carrier:'', notes:'' })
    setMwzLines([{ finished_good_id:'', quantity_kg:'', pallets:'', unit_count:'' }])
    setMwzErr(''); setMwzModal(true)
  }
  const mwLine=(i,k,v)=>setMwzLines(p=>p.map((r,idx)=>idx===i?{...r,[k]:v}:r))
  function mwPick(i,gid){ const g=spak.find(x=>x.id===gid); setMwzLines(p=>p.map((r,idx)=>idx===i?{ finished_good_id:gid, quantity_kg:g?avail(g).toFixed(3):'', pallets:g?.pallets??'', unit_count:g?.unit_count??'' }:r)) }
  const mwAdd=()=>setMwzLines(p=>[...p,{ finished_good_id:'', quantity_kg:'', pallets:'', unit_count:'' }])
  const mwRm=i=>setMwzLines(p=>p.filter((_,idx)=>idx!==i))
  async function saveMultiWz(){
    const lines=mwzLines.filter(l=>l.finished_good_id && num(l.quantity_kg)>0)
    if(lines.length===0){ setMwzErr('Dodaj co najmniej jedną pozycję z ilością'); return }
    const perGood={}; lines.forEach(l=>{ perGood[l.finished_good_id]=(perGood[l.finished_good_id]||0)+num(l.quantity_kg) })
    for(const [gid,qsum] of Object.entries(perGood)){ const g=spak.find(x=>x.id===gid); if(!g){ setMwzErr('Nieznany towar na liście'); return } if(qsum>avail(g)+0.001){ setMwzErr(`Za dużo dla ${g.bom_code||g.lot_code}: dostępne ${avail(g).toFixed(3)} kg`); return } }
    setMwzSaving(true); setMwzErr('')
    const wzNumber=await genWz()
    const rows=lines.map(l=>{ const g=spak.find(x=>x.id===l.finished_good_id); return { wz_number:wzNumber, finished_good_id:g.id, order_id:g.order_id||null, issue_date:mwzHead.issue_date, quantity_kg:num(l.quantity_kg), recipient:mwzHead.recipient||null, carrier:mwzHead.carrier||null, notes:mwzHead.notes||null, unit_type:g.unit_type||'worek', pallets:l.pallets===''?null:parseInt(l.pallets), unit_count:l.unit_count===''?null:parseInt(l.unit_count), unit_weight_kg:g.unit_weight_kg??null, issued_by:profile?.id } })
    const { error }=await supabase.from('wz_documents').insert(rows)
    if(error){ setMwzErr(error.message); setMwzSaving(false); return }
    for(const [gid,qsum] of Object.entries(perGood)){ const g=spak.find(x=>x.id===gid); if(g.order_id && qsum+0.001>=avail(g)) await supabase.from('orders').update({ status:'wyslane', updated_at:new Date().toISOString() }).eq('id', g.order_id) }
    setMwzSaving(false); setMwzModal(false)
    printWzMulti(wzNumber, mwzHead, lines.map(l=>{ const g=spak.find(x=>x.id===l.finished_good_id); return { bom:g.bom_code||g.recipe_code, name:g.recipe_name, lot:g.lot_code, qty:num(l.quantity_kg), pallets:l.pallets, unit_count:l.unit_count } }))
    load()
  }
  function printWzMulti(wzNumber, head, items){
    const rowsHtml=items.map((it,i)=>`<tr><td>${i+1}</td><td>${it.bom||'—'}${it.name?` — ${it.name}`:''}</td><td>${it.lot||'—'}</td><td style="text-align:right">${it.pallets||'—'}</td><td style="text-align:right">${it.unit_count||'—'}</td><td style="text-align:right;font-weight:bold">${parseFloat(it.qty).toFixed(3)}</td></tr>`).join('')
    const total=items.reduce((s,it)=>s+parseFloat(it.qty||0),0)
    const html=`<!DOCTYPE html><html lang="pl"><head><meta charset="UTF-8"><title>WZ ${wzNumber}</title><style>*{box-sizing:border-box;margin:0;padding:0}body{font-family:Arial,sans-serif;font-size:11px;padding:16px}.header{display:flex;justify-content:space-between;border-bottom:2px solid #0F6E56;padding-bottom:10px;margin-bottom:14px}.company{font-size:16px;font-weight:bold;color:#0F6E56}.wz-number{font-size:18px;font-weight:bold;color:#0F6E56;margin-top:4px}.info-grid{display:grid;grid-template-columns:1fr 1fr 1fr;gap:8px;margin-bottom:14px}.info-box{border:1px solid #D3D1C7;border-radius:4px;padding:6px 10px}.info-label{font-size:9px;color:#888;text-transform:uppercase;margin-bottom:2px}.info-value{font-size:13px;font-weight:bold}table{width:100%;border-collapse:collapse;margin-bottom:14px}th{background:#0F6E56;color:#fff;padding:6px;font-size:9px;text-align:left;border:1px solid #085041}td{padding:6px;border:1px solid #D3D1C7;font-size:11px}.total td{background:#E1F5EE;font-weight:bold}.sig-grid{display:grid;grid-template-columns:1fr 1fr 1fr;gap:24px;margin-top:16px}.sig-line{border-bottom:1px solid #333;margin-top:28px;margin-bottom:4px}.sig-label{font-size:9px;color:#888;text-transform:uppercase}@media print{@page{margin:10mm;size:A4}}</style></head><body><div class="header"><div><div class="company">InstantMix Pro</div><div style="font-size:13px;font-weight:bold;margin-top:3px">Wydanie Zewnętrzne (WZ)</div><div class="wz-number">${wzNumber}</div></div><div style="text-align:right;font-size:10px;color:#555">Data wydania: <strong>${head.issue_date}</strong><br>Wystawił: <strong>${profile?.full_name||'—'}</strong></div></div><div class="info-grid"><div class="info-box"><div class="info-label">Odbiorca</div><div class="info-value">${head.recipient||'—'}</div></div><div class="info-box"><div class="info-label">Przewoźnik</div><div class="info-value">${head.carrier||'—'}</div></div><div class="info-box"><div class="info-label">Pozycji</div><div class="info-value">${items.length}</div></div></div><table><thead><tr><th>Lp.</th><th>Wyrób (BOM)</th><th>LOT</th><th style="text-align:right">Palety</th><th style="text-align:right">Opakowań</th><th style="text-align:right">Ilość (kg)</th></tr></thead><tbody>${rowsHtml}<tr class="total"><td colspan="5" style="text-align:right">RAZEM:</td><td style="text-align:right">${total.toFixed(3)} kg</td></tr></tbody></table>${head.notes?`<div style="font-size:10px;color:#555;margin-bottom:10px"><strong>Uwagi:</strong> ${head.notes}</div>`:''}<div class="sig-grid"><div><div class="sig-label">Wydał (magazyn)</div><div class="sig-line"></div><div class="sig-label">Imię, nazwisko i podpis</div></div><div><div class="sig-label">Odebrał</div><div class="sig-line"></div><div class="sig-label">Imię, nazwisko i podpis</div></div><div><div class="sig-label">Zatwierdził</div><div class="sig-line"></div><div class="sig-label">Imię, nazwisko i podpis</div></div></div><script>window.onload=function(){window.print()}</script></body></html>`
    const w=window.open('','_blank'); w.document.write(html); w.document.close()
  }
  function printWzGroupRows(rows){
    const head={ issue_date:rows[0].issue_date, recipient:rows[0].recipient, carrier:rows[0].carrier, notes:rows[0].notes }
    const items=rows.map(w=>{ const fg=w.finished_goods||{}; return { bom:fg.orders?.bom?.code_ext||fg.production_batches?.recipes?.code||'—', name:fg.production_batches?.recipes?.name||'', lot:fg.lot_code, qty:w.quantity_kg, pallets:w.pallets, unit_count:w.unit_count } })
    printWzMulti(rows[0].wz_number, head, items)
  }
  async function deleteWzGroup(rows){
    const ids=rows.map(r=>r.id)
    const res=await supabase.from('wz_documents').delete().in('id', ids).select('id')
    if(res.error){ setDelWzGroup(null); alert('Błąd: '+res.error.message); return }
    if(!res.data||res.data.length===0){ setDelWzGroup(null); alert('Nie usunięto — brak uprawnień (RLS). Uruchom etap14.'); return }
    setDelWzGroup(null); load()
  }

  function openEditWz(w){
    setEditWz(w)
    setEditWzForm({ issue_date:w.issue_date||'', quantity_kg:w.quantity_kg??'', recipient:w.recipient||'', carrier:w.carrier||'', notes:w.notes||'', pallets:w.pallets??'', unit_count:w.unit_count??'', unit_weight_kg:w.unit_weight_kg??'' })
    setEditWzErr('')
  }
  async function saveEditWz(){
    const qty=num(editWzForm.quantity_kg)
    if(!(qty>0)){ setEditWzErr('Podaj ilość (kg)'); return }
    setEditWzSaving(true); setEditWzErr('')
    const res=await supabase.from('wz_documents').update({
      issue_date:editWzForm.issue_date||null, quantity_kg:qty, recipient:editWzForm.recipient||null, carrier:editWzForm.carrier||null,
      notes:editWzForm.notes||null, pallets:editWzForm.pallets===''?null:parseInt(editWzForm.pallets),
      unit_count:editWzForm.unit_count===''?null:parseInt(editWzForm.unit_count), unit_weight_kg:editWzForm.unit_weight_kg===''?null:num(editWzForm.unit_weight_kg),
    }).eq('id', editWz.id).select('id')
    if(res.error){ setEditWzErr(res.error.message); setEditWzSaving(false); return }
    if(!res.data||res.data.length===0){ setEditWzErr('Nie zapisano — brak uprawnień (RLS). Uruchom etap14.'); setEditWzSaving(false); return }
    setEditWzSaving(false); setEditWz(null); load()
  }
  async function deleteWz(w){
    const res=await supabase.from('wz_documents').delete().eq('id', w.id).select('id')
    if(res.error){ setDelWz(null); alert('Błąd: '+res.error.message); return }
    if(!res.data||res.data.length===0){ setDelWz(null); alert('Nie usunięto — brak uprawnień (RLS). Uruchom etap14.'); return }
    setDelWz(null); load()
  }

  function printWzDoc(w){
    const fg=w.finished_goods||{}
    const good={ recipe_code:fg.production_batches?.recipes?.code||'', recipe_name:fg.production_batches?.recipes?.name||'', bom_code:fg.orders?.bom?.code_ext||null, lot_code:fg.lot_code||null, order_number:fg.orders?.order_number||null }
    const form={ issue_date:w.issue_date, recipient:w.recipient, carrier:w.carrier, notes:w.notes, pallets:w.pallets, unit_count:w.unit_count, quantity_kg:w.quantity_kg }
    printWz(w.wz_number, good, form)
  }

  const renderGroups = (groups, kind) => (
    <div style={{ background:'#fff', border:'0.5px solid #D3D1C7', borderRadius:8, overflowX:'auto' }}>
      <table style={{ minWidth:720 }}>
        <thead><tr><th style={{width:32}}></th><th>{kind==='luz'?'Produkt':'Kod BOM'}</th><th>{kind==='luz'?'':'Produkt'}</th><th style={{textAlign:'center'}}>Pozycji</th><th style={{textAlign:'right'}}>Dostępne (kg)</th></tr></thead>
        <tbody>
          {loading && <tr><td colSpan={5} style={{textAlign:'center',padding:24,color:'#888'}}>Ładowanie...</td></tr>}
          {!loading && groups.length===0 && <tr><td colSpan={5} style={{textAlign:'center',padding:24,color:'#888'}}>Brak</td></tr>}
          {groups.map(gr=>(
            <React.Fragment key={gr.key}>
              <tr>
                <td style={{textAlign:'center'}}><button onClick={()=>setExpanded(expanded===kind+gr.key?null:kind+gr.key)} style={{background:'none',border:'none',cursor:'pointer',color:'#5F5E5A'}}>{expanded===kind+gr.key?'▲':'▼'}</button></td>
                <td><span className="lot">{gr.key}</span></td>
                <td style={{fontSize:12}}>{kind==='luz'?'':gr.items[0]?.recipe_name}</td>
                <td style={{textAlign:'center'}}>{gr.items.length}</td>
                <td style={{textAlign:'right',fontWeight:700,color:'#0F6E56'}}>{fmt(gr.available)}</td>
              </tr>
              {expanded===kind+gr.key && (
                <tr><td colSpan={5} style={{padding:0,background:'#F9F8F5'}}>
                  <div style={{padding:'8px 16px 12px 40px'}}>
                    <table style={{width:'auto',minWidth:560}}>
                      <thead><tr>{kind==='luz'?<th>Kod bigbaga</th>:<th>Zlecenie</th>}<th>LOT</th><th style={{textAlign:'right'}}>Dostępne (kg)</th><th></th></tr></thead>
                      <tbody>
                        {gr.items.map(g=>(
                          <tr key={g.id}>
                            <td style={{fontSize:11}}>{kind==='luz'?<span className="lot">{g.bb_code||'—'}</span>:(g.order_number||'—')}</td>
                            <td><span className="lot" style={{fontSize:11}}>{g.lot_code||'—'}</span>
                              {kind==='spakowane' && parseFloat(g.unit_weight_kg||0)>0 && (() => {
                                const a=avail(g), w=parseFloat(g.unit_weight_kg), full=Math.floor(a/w+0.0001), rem=parseFloat((a-full*w).toFixed(3))
                                return rem>0.001 ? <span className="badge b-warn" style={{fontSize:9,marginLeft:6}} title={`W stanie 1 worek niepełny: ${fmt(rem)} kg`}>niepełny worek ({fmt(rem)} kg)</span> : null
                              })()}
                            </td>
                            <td style={{textAlign:'right',fontWeight:600}}>{fmt(avail(g))}
                              {kind==='spakowane' && parseFloat(g.unit_weight_kg||0)>0 && (() => {
                                const a=avail(g), w=parseFloat(g.unit_weight_kg), full=Math.floor(a/w+0.0001), rem=parseFloat((a-full*w).toFixed(3))
                                return <span className="muted" style={{fontSize:10,display:'block'}}>{full} pełnych × {fmt(w)} kg{rem>0.001?` + ${fmt(rem)} kg`:''}</span>
                              })()}
                            </td>
                            <td><div className="flex" style={{gap:4}}>
                              {kind==='spakowane' && canEdit && <button className="btn btn-sm btn-primary" onClick={()=>openWz(g)}>WZ</button>}
                              {canEdit && <button className="btn btn-sm" onClick={()=>openCorr(g)}>Korekta</button>}
                            </div></td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </td></tr>
              )}
            </React.Fragment>
          ))}
        </tbody>
      </table>
    </div>
  )

  return (
    <div>
      <div className="page-header">
        <div><div className="page-title">Magazyn wyrobów gotowych</div><div className="page-sub">Półprodukt (bigbagi) i wyrób spakowany (wg BOM) · WZ i korekty</div></div>
        <div className="flex" style={{gap:8}}>
          <input className="search" placeholder="Szukaj..." value={search} onChange={e=>setSearch(e.target.value)} style={{width:200}} />
          <button className="btn btn-sm" onClick={load}>↻</button>
        </div>
      </div>

      <div className="flex" style={{gap:6,marginBottom:10}}>
        {[['polprodukt','Półprodukt (bigbagi)'],['spakowane','Wyrób spakowany']].map(([v,l])=>(
          <button key={v} className="btn btn-sm" onClick={()=>{setSection(v);setExpanded(null)}} style={{background:section===v?'#1D9E75':undefined,color:section===v?'#fff':undefined,borderColor:section===v?'#1D9E75':undefined}}>{l}</button>
        ))}
      </div>

      {section==='polprodukt' ? renderGroups(luzGroups,'luz') : renderGroups(spakGroups,'spakowane')}

      <div className="flex" style={{justifyContent:'space-between',alignItems:'center',margin:'18px 0 8px'}}>
        <div style={{fontSize:13,fontWeight:600,color:'#5F5E5A'}}>Ostatnie WZ ({wzGroups.length})</div>
        {canEdit && <button className="btn btn-sm btn-primary" onClick={openMultiWz}>+ Wydanie Zewnętrzne (wiele pozycji)</button>}
      </div>
      <div style={{background:'#fff',border:'0.5px solid #D3D1C7',borderRadius:8,overflowX:'auto'}}>
        <table style={{minWidth:760}}>
          <thead><tr><th style={{width:32}}></th><th>Nr WZ</th><th>Data</th><th>Odbiorca</th><th style={{textAlign:'center'}}>Pozycji</th><th style={{textAlign:'right'}}>Suma (kg)</th><th></th></tr></thead>
          <tbody>
            {wzGroups.length===0 && <tr><td colSpan={7} style={{textAlign:'center',padding:16,color:'#888'}}>Brak</td></tr>}
            {wzGroups.map(gr=>{ const open=expandedWz===gr.wz_number; return (
              <React.Fragment key={gr.wz_number}>
                <tr>
                  <td style={{textAlign:'center'}}><button onClick={()=>setExpandedWz(open?null:gr.wz_number)} style={{background:'none',border:'none',cursor:'pointer',color:'#5F5E5A'}}>{open?'▲':'▼'}</button></td>
                  <td><span className="lot">{gr.wz_number}</span></td>
                  <td className="muted" style={{fontSize:11}}>{gr.issue_date}</td>
                  <td style={{fontSize:12}}>{gr.recipient||'—'}</td>
                  <td style={{textAlign:'center'}}>{gr.rows.length}</td>
                  <td style={{textAlign:'right',fontWeight:600}}>{fmt(gr.total)}</td>
                  <td><div className="flex" style={{gap:4}}>
                    <button className="btn btn-sm" onClick={()=>printWzGroupRows(gr.rows)}>🖨 PDF</button>
                    {isAdmin && <button className="btn btn-sm btn-danger" style={{fontSize:10,padding:'2px 7px'}} onClick={()=>setDelWzGroup(gr)}>Usuń WZ</button>}
                  </div></td>
                </tr>
                {open && <tr><td colSpan={7} style={{padding:0,background:'#F9F8F5'}}>
                  <div style={{padding:'8px 16px 10px 40px'}}>
                    <table style={{width:'auto',minWidth:620}}>
                      <thead><tr><th>Produkt</th><th>LOT</th><th style={{textAlign:'right'}}>Ilość (kg)</th>{isAdmin && <th>Akcje</th>}</tr></thead>
                      <tbody>
                        {gr.rows.map(w=>{const fg=w.finished_goods||{};const prod=fg.orders?.bom?.code_ext||fg.production_batches?.recipes?.code||'—';const nm=fg.production_batches?.recipes?.name||'';return(
                          <tr key={w.id}>
                            <td style={{fontSize:12,fontWeight:500}}>{prod}{nm&&<span className="muted" style={{fontSize:10}}> — {nm}</span>}</td>
                            <td><span className="lot" style={{fontSize:11}}>{fg.lot_code||'—'}</span></td>
                            <td style={{textAlign:'right',fontWeight:500}}>{fmt(w.quantity_kg)}</td>
                            {isAdmin && <td><div className="flex" style={{gap:4}}>
                              <button className="btn btn-sm" style={{fontSize:10,padding:'2px 7px',background:'#E6F1FB',color:'#0C447C',border:'0.5px solid #B5D4F4'}} onClick={()=>openEditWz(w)}>Edytuj</button>
                              <button className="btn btn-sm btn-danger" style={{fontSize:10,padding:'2px 7px'}} onClick={()=>setDelWz(w)}>Usuń</button>
                            </div></td>}
                          </tr>)})}
                      </tbody>
                    </table>
                  </div>
                </td></tr>}
              </React.Fragment>
            )})}
          </tbody>
        </table>
      </div>

      {/* Modal Wydanie Zewnętrzne — wiele pozycji */}
      <div className={`modal-overlay ${mwzModal?'open':''}`} onClick={e=>e.target===e.currentTarget && setMwzModal(false)}>
        <div className="modal" style={{maxWidth:820}}>
          <div className="modal-title">Wydanie Zewnętrzne — wiele pozycji (1 WZ dla klienta)</div>
          {mwzErr && <div className="err-box">{mwzErr}</div>}
          <div className="fr3">
            <div style={{gridColumn:'span 1'}}><label>Odbiorca *</label><input value={mwzHead.recipient} onChange={e=>setMwzHead(h=>({...h,recipient:e.target.value}))} placeholder="nazwa klienta" /></div>
            <div><label>Data wydania</label><input type="date" value={mwzHead.issue_date} onChange={e=>setMwzHead(h=>({...h,issue_date:e.target.value}))} /></div>
            <div><label>Przewoźnik</label><input value={mwzHead.carrier} onChange={e=>setMwzHead(h=>({...h,carrier:e.target.value}))} /></div>
          </div>
          <div style={{margin:'6px 0'}}><label>Uwagi</label><input value={mwzHead.notes} onChange={e=>setMwzHead(h=>({...h,notes:e.target.value}))} placeholder="opcjonalne" /></div>

          <div style={{fontSize:12,fontWeight:600,color:'#0F6E56',margin:'8px 0 4px'}}>Pozycje (towary spakowane)</div>
          <div style={{maxHeight:'40vh',overflowY:'auto'}}>
            <table style={{width:'100%'}}>
              <thead><tr><th>Wyrób (BOM) · LOT</th><th style={{width:120}}>Ilość (kg)</th><th style={{width:70}}>Palety</th><th style={{width:80}}>Opakowań</th><th style={{width:40}}></th></tr></thead>
              <tbody>
                {mwzLines.map((l,i)=>{ const g=spak.find(x=>x.id===l.finished_good_id); return (
                  <tr key={i}>
                    <td><select value={l.finished_good_id} onChange={e=>mwPick(i,e.target.value)} style={{minWidth:300}}>
                      <option value="">— wybierz towar —</option>
                      {spak.map(s=><option key={s.id} value={s.id}>{s.bom_code||s.recipe_code} · LOT {s.lot_code} · dost. {fmt(avail(s))} kg</option>)}
                    </select></td>
                    <td><input type="text" inputMode="decimal" value={l.quantity_kg} onChange={e=>mwLine(i,'quantity_kg',e.target.value)} style={{width:100}} />{g && <div className="muted" style={{fontSize:9}}>max {fmt(avail(g))}</div>}</td>
                    <td><input type="text" inputMode="numeric" value={l.pallets} onChange={e=>mwLine(i,'pallets',e.target.value)} style={{width:60}} /></td>
                    <td><input type="text" inputMode="numeric" value={l.unit_count} onChange={e=>mwLine(i,'unit_count',e.target.value)} style={{width:70}} /></td>
                    <td><button className="btn btn-sm btn-danger" style={{padding:'2px 7px'}} onClick={()=>mwRm(i)}>✕</button></td>
                  </tr>
                )})}
              </tbody>
            </table>
          </div>
          <button className="btn btn-sm" onClick={mwAdd} style={{marginTop:6}}>+ Dodaj pozycję</button>
          <div className="muted" style={{fontSize:12,marginTop:6}}>Razem: <b>{fmt(mwzLines.reduce((s,l)=>s+num(l.quantity_kg),0))}</b> kg · pozycji: <b>{mwzLines.filter(l=>l.finished_good_id&&num(l.quantity_kg)>0).length}</b></div>
          <div className="modal-footer">
            <button className="btn" onClick={()=>setMwzModal(false)}>Anuluj</button>
            <button className="btn btn-primary" onClick={saveMultiWz} disabled={mwzSaving}>{mwzSaving?'Zapisywanie...':'Wystaw WZ + drukuj'}</button>
          </div>
        </div>
      </div>

      {/* Modal usuwania całego WZ */}
      <div className={`modal-overlay ${delWzGroup?'open':''}`} onClick={e=>e.target===e.currentTarget && setDelWzGroup(null)}>
        <div className="modal" style={{maxWidth:440}}>
          <div className="modal-title">Usuń całe WZ</div>
          <div className="warn-box">
            Usunąć dokument <b>{delWzGroup?.wz_number}</b> ({delWzGroup?.rows?.length} pozycji, {fmt(delWzGroup?.total)} kg)?<br/><br/>
            Wszystkie wydane ilości wrócą na stan magazynu. Operacja nieodwracalna.
          </div>
          <div className="modal-footer">
            <button className="btn" onClick={()=>setDelWzGroup(null)}>Anuluj</button>
            <button className="btn btn-danger" onClick={()=>deleteWzGroup(delWzGroup.rows)}>Tak, usuń całe WZ</button>
          </div>
        </div>
      </div>

      {/* Modal edycji WZ */}
      <div className={`modal-overlay ${editWz?'open':''}`} onClick={e=>e.target===e.currentTarget && setEditWz(null)}>
        <div className="modal" style={{maxWidth:540}}>
          <div className="modal-title">Edycja WZ — {editWz?.wz_number}</div>
          <div className="info-box" style={{marginBottom:10,fontSize:12}}>Edycja dostępna dla Admina. Zmiana ilości koryguje stan magazynowy.</div>
          {editWzErr && <div className="err-box">{editWzErr}</div>}
          <div className="fr">
            <div style={{flex:2}}><label>Odbiorca</label><input value={editWzForm.recipient||''} onChange={e=>setEditWzForm(f=>({...f,recipient:e.target.value}))} /></div>
            <div><label>Data wydania</label><input type="date" value={editWzForm.issue_date||''} onChange={e=>setEditWzForm(f=>({...f,issue_date:e.target.value}))} /></div>
          </div>
          <div className="fr3">
            <div><label>Ilość (kg) *</label><input type="text" inputMode="decimal" value={editWzForm.quantity_kg||''} onChange={e=>setEditWzForm(f=>({...f,quantity_kg:e.target.value}))} /></div>
            <div><label>Palety</label><input type="text" inputMode="numeric" value={editWzForm.pallets||''} onChange={e=>setEditWzForm(f=>({...f,pallets:e.target.value}))} /></div>
            <div><label>Opakowań</label><input type="text" inputMode="numeric" value={editWzForm.unit_count||''} onChange={e=>setEditWzForm(f=>({...f,unit_count:e.target.value}))} /></div>
          </div>
          <div className="fr">
            <div><label>Przewoźnik</label><input value={editWzForm.carrier||''} onChange={e=>setEditWzForm(f=>({...f,carrier:e.target.value}))} /></div>
            <div><label>Uwagi</label><input value={editWzForm.notes||''} onChange={e=>setEditWzForm(f=>({...f,notes:e.target.value}))} /></div>
          </div>
          <div className="modal-footer">
            <button className="btn" onClick={()=>setEditWz(null)}>Anuluj</button>
            <button className="btn btn-primary" onClick={saveEditWz} disabled={editWzSaving}>{editWzSaving?'Zapisywanie...':'Zapisz zmiany'}</button>
          </div>
        </div>
      </div>

      {/* Modal usuwania WZ */}
      <div className={`modal-overlay ${delWz?'open':''}`} onClick={e=>e.target===e.currentTarget && setDelWz(null)}>
        <div className="modal" style={{maxWidth:440}}>
          <div className="modal-title">Usuń WZ</div>
          <div className="warn-box">
            Usunąć dokument <b>{delWz?.wz_number}</b> ({fmt(delWz?.quantity_kg)} kg, odbiorca: {delWz?.recipient||'—'})?<br/><br/>
            Wydana ilość wróci na stan magazynu wyrobu. Operacja nieodwracalna — zrób to tylko w razie pomyłki.
          </div>
          <div className="modal-footer">
            <button className="btn" onClick={()=>setDelWz(null)}>Anuluj</button>
            <button className="btn btn-danger" onClick={()=>deleteWz(delWz)}>Tak, usuń WZ</button>
          </div>
        </div>
      </div>

      {/* Modal WZ */}
      <div className={`modal-overlay ${wzModal?'open':''}`} onClick={e=>e.target===e.currentTarget && setWzModal(false)}>
        <div className="modal" style={{maxWidth:540}}>
          <div className="modal-title">Wydanie (WZ) — {wzGood?.bom_code||wzGood?.recipe_code}</div>
          {wzGood && <div style={{background:'#F1EFE8',borderRadius:8,padding:10,marginBottom:10,fontSize:13}}>LOT: <b>{wzGood.lot_code}</b> · zlecenie: {wzGood.order_number||'—'} · dostępne: <b>{fmt(avail(wzGood))}</b> kg</div>}
          {error && <div className="err-box">{error}</div>}
          <div className="fr">
            <div><label>Data wydania</label><input type="date" value={wzForm.issue_date||''} onChange={e=>setWzForm(f=>({...f,issue_date:e.target.value}))} /></div>
            <div><label>Ilość (kg) *</label><input type="text" inputMode="decimal" value={wzForm.quantity_kg||''} onChange={e=>setWzForm(f=>({...f,quantity_kg:e.target.value}))} /></div>
          </div>
          <div className="fr">
            <div style={{flex:2}}><label>Odbiorca</label><input value={wzForm.recipient||''} onChange={e=>setWzForm(f=>({...f,recipient:e.target.value}))} /></div>
            <div><label>Przewoźnik</label><input value={wzForm.carrier||''} onChange={e=>setWzForm(f=>({...f,carrier:e.target.value}))} /></div>
          </div>
          <div className="fr">
            <div><label>Palety</label><input type="number" value={wzForm.pallets||''} onChange={e=>setWzForm(f=>({...f,pallets:e.target.value}))} /></div>
            <div><label>Opakowań</label><input type="number" value={wzForm.unit_count||''} onChange={e=>setWzForm(f=>({...f,unit_count:e.target.value}))} /></div>
          </div>
          <div><label>Uwagi</label><input value={wzForm.notes||''} onChange={e=>setWzForm(f=>({...f,notes:e.target.value}))} /></div>
          <div className="modal-footer">
            <button className="btn" onClick={()=>setWzModal(false)}>Anuluj</button>
            <button className="btn btn-primary" onClick={saveWz} disabled={saving}>{saving?'Zapisywanie...':'Wydaj i drukuj WZ'}</button>
          </div>
        </div>
      </div>

      {/* Modal korekta */}
      <div className={`modal-overlay ${corrModal?'open':''}`} onClick={e=>e.target===e.currentTarget && setCorrModal(false)}>
        <div className="modal" style={{maxWidth:440}}>
          <div className="modal-title">Korekta — {corrGood?.lot_code||corrGood?.bb_code}</div>
          {error && <div className="err-box">{error}</div>}
          <div className="fr">
            <div><label>Typ</label><select value={corrForm.correction_type} onChange={e=>setCorrForm(f=>({...f,correction_type:e.target.value}))}>{Object.entries(CORR_LABELS).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></div>
            <div><label>Korekta (± kg) *</label><input type="text" inputMode="decimal" value={corrForm.delta_kg} onChange={e=>setCorrForm(f=>({...f,delta_kg:e.target.value}))} placeholder="np. -2 lub 1,5" /></div>
          </div>
          <div><label>Data</label><input type="date" value={corrForm.event_date} onChange={e=>setCorrForm(f=>({...f,event_date:e.target.value}))} /></div>
          <div><label>Powód</label><input value={corrForm.reason} onChange={e=>setCorrForm(f=>({...f,reason:e.target.value}))} /></div>
          <div className="modal-footer">
            <button className="btn" onClick={()=>setCorrModal(false)}>Anuluj</button>
            <button className="btn btn-primary" onClick={saveCorr} disabled={saving}>{saving?'Zapisywanie...':'Zapisz korektę'}</button>
          </div>
        </div>
      </div>
    </div>
  )
}
