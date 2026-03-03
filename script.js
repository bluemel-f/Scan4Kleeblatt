(function(){
  const VERSION='v1.0.0';
  const $ = sel => document.querySelector(sel);

  const csvInput = $('#csvInput');
  const btnStart = $('#btnStart');
  const btnStop = $('#btnStop');
  const btnExport = $('#btnExport');
  const btnImport = $('#btnImport');
  const importScans = $('#importScans');
  const restrictList = $('#restrictList');
  const beep = $('#beep');
  const video = $('#video');
  const statusBox = $('#status');
  const manual = $('#manual');
  const btnManual = $('#btnManual');
  const badgeCounts = $('#badgeCounts');
  const supportMsg = $('#supportMsg');
  const logBody = document.querySelector('#logTable tbody');
  const appVersion = $('#appVersion');

  appVersion.textContent = 'Version '+VERSION;

  let allowed = new Set();
  let scannedFirstTime = new Set();
  let scanLog = []; // {time, code, state}
  let stream = null;
  let detector = null;
  let scanning = false;
  let rafId = null;

  function updateBadge(){
    badgeCounts.textContent = `${allowed.size} in Liste • ${scannedFirstTime.size} gescannt`;
    btnExport.disabled = scanLog.length === 0;
  }

  function parseCSV(text){
    const lines = text.split(/\r?\n/);
    const out = [];
    for (let i=0;i<lines.length;i++){
      let line = lines[i].trim();
      if(!line) continue;
      let cell = line.split(/[,;\t]/)[0].trim();
      if(!cell || cell.toLowerCase()==='barcode') continue;
      out.push(cell);
    }
    return out;
  }

  function setStatus(text, type){
    statusBox.textContent = text;
    statusBox.className = 'status ' + (type||'');
  }

  function ping(type){
    if(!beep.checked) return;
    try{ navigator.vibrate && navigator.vibrate(type==='ok'? [40] : type==='dup'? [80,40]: [60]); }catch(e){}
    try{
      const ctx = new (window.AudioContext||window.webkitAudioContext)();
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type='sine';
      o.frequency.value = type==='ok'? 880 : (type==='dup'? 220 : 440);
      o.connect(g); g.connect(ctx.destination);
      g.gain.setValueAtTime(0.0001, ctx.currentTime);
      g.gain.exponentialRampToValueAtTime(0.2, ctx.currentTime+0.01);
      o.start();
      o.stop(ctx.currentTime+0.12);
    }catch(e){}
  }

  function logScan(code, state){
    const t = new Date();
    const row = document.createElement('tr');
    row.innerHTML = `<td>${t.toLocaleString()}</td><td>${escapeHTML(code)}</td><td>${state}</td>`;
    if(state==='BEREITS GESCANNT') row.style.color = '#ff8080';
    if(state==='NEU') row.style.color = '#1ac486';
    if(state==='UNBEKANNT') row.style.color = '#f7b500';
    logBody.prepend(row);
    scanLog.push({time: t.toISOString(), code, state});
    updateBadge();
  }

  function escapeHTML(s){
    return String(s).replace(/[&<>\"]/g, c=>({"&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;"}[c]));
  }

  function handleCode(raw){
    const code = String(raw||'').trim();
    if(!code) return;
    let state = 'NEU';

    const isInList = allowed.size===0 ? true : allowed.has(code);
    if(!isInList && restrictList.checked){
      state = 'UNBEKANNT';
      setStatus('UNBEKANNT – nicht in Liste', 'warn');
      ping('warn');
      logScan(code, state);
      return;
    }

    if(scannedFirstTime.has(code)){
      state = 'BEREITS GESCANNT';
      setStatus('BEREITS GESCANNT', 'dup');
      ping('dup');
    } else {
      scannedFirstTime.add(code);
      state = 'NEU';
      setStatus('NEU', 'ok');
      ping('ok');
    }
    logScan(code, state);
  }

  async function startCamera(){
    if(scanning) return;
    if(!('mediaDevices' in navigator) || !navigator.mediaDevices.getUserMedia){
      setStatus('Kamera nicht verfügbar (unsicherer Kontext oder Browserbeschränkung)', 'warn');
      return;
    }
    try{
      stream = await navigator.mediaDevices.getUserMedia({video:{facingMode:'environment'}});
      video.srcObject = stream; await video.play();
      scanning = true;
      btnStart.disabled = true; btnStop.disabled = false;
      scanLoop();
    }catch(e){
      setStatus('Kamera nicht verfügbar: '+ (e && e.message ? e.message : e), 'warn');
    }
  }

  function stopCamera(){
    scanning = false; btnStart.disabled = false; btnStop.disabled = true;
    if(rafId) cancelAnimationFrame(rafId);
    if(stream){ stream.getTracks().forEach(t=>t.stop()); stream=null; }
  }

  async function scanLoop(){
    if(!scanning) return;
    try{
      if(detector){
        const barcodes = await detector.detect(video);
        if(barcodes && barcodes.length){
          const best = barcodes[0];
          handleCode(best.rawValue || best.rawValueText || '');
          await new Promise(r=>setTimeout(r, 350));
        }
      }
    }catch(e){ }
    rafId = requestAnimationFrame(scanLoop);
  }

  // Event wiring
  csvInput.addEventListener('change', async (e)=>{
    const file = e.target.files && e.target.files[0];
    if(!file) return;
    const text = await file.text();
    const list = parseCSV(text);
    allowed = new Set(list);
    setStatus(`${allowed.size} Barcodes geladen.`, '');
    btnStart.disabled = false;
    updateBadge();
  });

  btnStart.addEventListener('click', startCamera);
  btnStop.addEventListener('click', stopCamera);

  manual.addEventListener('keydown', (e)=>{
    if(e.key==='Enter') { e.preventDefault(); handleCode(manual.value); manual.select(); }
  });
  btnManual.addEventListener('click', ()=>{ handleCode(manual.value); manual.select(); });

  btnExport.addEventListener('click', ()=>{
    const header = 'timestamp,barcode,status\n';
    const rows = scanLog.map(x=>`${x.time},${JSON.stringify(x.code).slice(1,-1)},${x.state}`);
    const blob = new Blob([header+rows.join('\n')], {type:'text/csv'});
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = 'scans.csv';
    document.body.appendChild(a); a.click(); a.remove();
  });

  btnImport.addEventListener('click', ()=> importScans.click());
  importScans.addEventListener('change', async (e)=>{
    const file = e.target.files && e.target.files[0];
    if(!file) return;
    const text = await file.text();
    const lines = text.split(/\r?\n/).slice(1);
    let added=0;
    for(const ln of lines){
      if(!ln.trim()) continue;
      const [ts,code,state] = ln.split(',');
      if(code){
        const c = code.replace(/^\"|\"$/g,'');
        if(state==='NEU') scannedFirstTime.add(c);
        scanLog.push({time: ts || new Date().toISOString(), code:c, state: state||''});
        added++;
      }
    }
    updateBadge();
    setStatus(`Importiert: ${added} Zeilen`, '');
  });

  (async function(){
    if('BarcodeDetector' in window){
      try{
        const formats = [
          'qr_code','ean_13','ean_8','code_128','code_39','itf','upc_a','upc_e','codabar','data_matrix','pdf417','aztec'
        ];
        detector = new BarcodeDetector({formats});
        supportMsg.textContent = 'Kamera-Scan unterstützt (BarcodeDetector aktiv).';
      }catch(e){
        detector = null;
        supportMsg.textContent = 'BarcodeDetector nicht initialisierbar. Manuelle Eingabe verwenden.';
      }
    } else {
      supportMsg.textContent = 'Kein BarcodeDetector im Browser. Manuelle Eingabe verfügbar.';
    }
    updateBadge();
  })();
})();