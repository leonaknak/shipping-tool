/* 转换核心：Clash YAML / sing-box JSON / 分享链接 / base64 订阅 -> v2rayN / v2rayNG / Shadowrocket / Xray */
if(typeof setMsg!=="function"){ window.setMsg=function(){}; }
/* ---------- 工具函数 ---------- */
function b64utf8(s){
  const bytes = new TextEncoder().encode(s);
  let bin = ''; for (let i=0;i<bytes.length;i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}
function fromB64(s){
  try{
    const bin = atob(s.replace(/\s/g,''));
    const bytes = new Uint8Array(bin.length);
    for(let i=0;i<bin.length;i++) bytes[i]=bin.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  }catch(e){ return null; }
}
function esc(s){
  let v=String(s==null?'':s).trim();
  if(v.length>=2 && ((v[0]==='"'&&v[v.length-1]==='"')||(v[0]==="'"&&v[v.length-1]==="'")))
    v=v.slice(1,-1).trim();
  return v;
}
function qs(o){
  return Object.keys(o).filter(k=>o[k]!==''&&o[k]!=null&&o[k]!==false)
    .map(k=>encodeURIComponent(k)+'='+encodeURIComponent(o[k])).join('&');
}
/* ---------- 解析：Clash YAML ---------- */
function parseClashYAML(s){
  const lines=s.split(/\r?\n/);
  let i=0, inProxies=false, cur=null, sub='', nodes=[];
  while(i<lines.length){
    const line=lines[i]; i++;
    if(/^\s*#/.test(line)||!line.trim()) continue;
    const indent = line.length - line.replace(/^ +/,'').length;
    const t = line.trim();

    if(indent===0 && /^proxies\s*:/.test(t)){ inProxies=true; cur=null; continue; }
    if(indent===0 && inProxies && /^[A-Za-z][\w-]*\s*:/.test(t)){ inProxies=false; if(cur) nodes.push(cur); cur=null; continue; }
    if(!inProxies) continue;

    if(indent===0 && t.startsWith('- ')){
      if(cur) nodes.push(cur);
      cur={};
      const kv=t.slice(2);
      const p=kv.indexOf(':');
      if(p>-1) cur[esc(kv.slice(0,p))]=esc(kv.slice(p+1));
      sub='';
      continue;
    }
    if(!cur) continue;
    if(indent<=2 && t.indexOf(':')>-1){
      const p=t.indexOf(':');
      const k=esc(t.slice(0,p)), v=esc(t.slice(p+1));
      if(v===''){ sub=k; if(!cur[sub]) cur[sub]={}; }
      else { cur[k]=v; sub=''; }
      continue;
    }
    if(indent>=4 && sub && t.indexOf(':')>-1){
      const p=t.indexOf(':');
      if(typeof cur[sub]!=='object') cur[sub]={};
      cur[sub][esc(t.slice(0,p))]=esc(t.slice(p+1));
    }
  }
  if(cur) nodes.push(cur);
  return nodes.map(fromClash);
}
function fromClash(p){
  const n={ name:p.name||'node', proto:(p.type||'vless').toLowerCase(),
    server:p.server||'', port:p.port||'443', uuid:p.uuid||p.password||'',
    flow:p.flow||'', sni:p.servername||p.sni||'', fp:p['client-fingerprint']||'chrome',
    network:p.network||'tcp', tls:String(p.tls||'').toLowerCase()==='true',
    packetEncoding:p['packet-encoding']||'', udp:String(p.udp||'').toLowerCase()==='true',
    path:p.path||'', host:p.host||'', method:p.cipher||p.method||'', alpn:p.alpn||'' };
  const r=p['reality-opts']||p.reality||{};
  n.pbk = r['public-key']||r.public_key||'';
  n.sid = r['short-id']||r.short_id||'';
  n.reality = String(r.enabled||'').toLowerCase()==='true' || !!n.pbk;
  if(n.proto==='hysteria2'||n.proto==='hy2') n.proto='hysteria2';
  return n;
}

/* ---------- 解析：sing-box JSON ---------- */
function parseSingbox(s){
  const d=JSON.parse(s);
  const obs = d.outbounds||d.outbound||[];
  return obs.filter(o=>['vless','vmess','trojan','shadowsocks','ss','hysteria2','tuic'].indexOf(o.type)>-1)
    .map(o=>{
      const tls=o.tls||{}, r=tls.reality||{}, u=tls.utls||{};
      const tr=o.transport||{};
      return {
        name:o.tag||'node', proto:(o.type==='shadowsocks'?'ss':o.type),
        server:o.server||'', port:o.server_port||o.port||'443',
        uuid:o.uuid||o.password||'', flow:o.flow||'',
        sni:tls.server_name||tls.sni||'', fp:u.fingerprint||'chrome',
        pbk:r.public_key||'', sid:r.short_id||'',
        reality:tls.enabled&&r.enabled, tls:!!tls.enabled,
        network:tr.type||'tcp', path:tr.path||'', host:tr.headers&&tr.headers.Host||'',
        method:o.method||'', packetEncoding:o.packet_encoding||'', udp:!!o.udp
      };
    });
}

/* ---------- 解析：分享链接 / base64 订阅 ---------- */
function parseShareLine(line){
  const s=line.trim();
  const m=s.match(/^([a-z0-9]+):\/\//i);
  if(!m) return null;
  const proto=m[1].toLowerCase();
  let name='node', raw=s;
  const h=s.lastIndexOf('#');
  if(h>-1){ name=decodeURIComponent(s.slice(h+1)); raw=s.slice(0,h); }
  if(proto==='vmess'){
    try{ const j=JSON.parse(fromB64(raw.slice(8)));
      return {name:j.ps||name,proto:'vmess',server:j.add||'',port:j.port||'443',uuid:j.id||'',
        network:j.net||'tcp',path:j.path||'',host:j.host||'',sni:j.sni||'',tls:!!(j.tls==='tls'),alpn:j.alpn||'',aid:j.aid||'0'};
    }catch(e){ return null; }
  }
  const u=new URL(raw);
  const q=Object.fromEntries(u.searchParams.entries());
  const n={ name, proto:proto==='hy2'?'hysteria2':proto, server:u.hostname, port:u.port||'443',
    uuid:decodeURIComponent(u.username||'')||'', flow:q.flow||'', sni:q.sni||q.peer||'',
    fp:q.fp||'chrome', pbk:q.pbk||'', sid:q.sid||'', reality:q.security==='reality', tls:['tls','reality'].indexOf(q.security)>-1,
    network:q.type||'tcp', path:q.path||'', host:q.host||'', method:q.method||'',
    alpn:q.alpn||'', packetEncoding:q.packetEncoding||'' };
  if(u.password && !n.uuid) n.uuid=decodeURIComponent(u.password);
  if(proto==='ss'){
    let cred=u.username;
    try{ cred=fromB64(decodeURIComponent(u.username)); }catch(e){}
    const p=cred.indexOf(':'); if(p>-1){ n.method=cred.slice(0,p); n.uuid=cred.slice(p+1); }
  }
  return n;
}
/* ---------- 节点名脱敏：只保留地区专线名称 ---------- */
function cleanName(s){
  let v=String(s==null?'':s);
  v=v.replace(/快哉|quiczi|跨境工具箱|可乐|七喜|如意|Leo/gi,'');
  v=v.replace(/^[\s\-_·|｜/\\:：\[\]【】()（）,，]+|[\s\-_·|｜/\\:：\[\]【】()（）,，]+$/g,'')
     .replace(/\s{2,}/g,' ').replace(/-{2,}/g,'-');
  return v||'专线';
}
function sanitizeNodes(arr){ return arr.map(function(n){ n.name=cleanName(n.name); return n; }); }

function parseInput(s){
  s=s.trim();
  if(!s) throw new Error('内容为空');
  if(s.charAt(0)==='{') return sanitizeNodes(parseSingbox(s));
  if(/^(vless|vmess|trojan|ss|ssr|hysteria2|hy2|tuic):\/\//i.test(s)){
    const arr=s.split(/\r?\n/).map(parseShareLine).filter(Boolean);
    if(arr.length) return sanitizeNodes(arr);
  }
  if(/^[A-Za-z0-9+/=\r\n]+$/.test(s) && !s.includes(':')){
    const dec=fromB64(s);
    if(dec && /:\/\//.test(dec)){
      const arr=dec.split(/\r?\n/).map(parseShareLine).filter(Boolean);
      if(arr.length) return sanitizeNodes(arr);
    }
  }
  const nodes=parseClashYAML(s);
  if(!nodes.length) throw new Error('没识别出节点，检查粘贴的内容是否完整');
  return sanitizeNodes(nodes);
}

/* ---------- 生成：分享链接 ---------- */
function toShare(n){
  const nm=cleanName(n.name);
  const frag='#'+encodeURIComponent(nm);
  const p=n.proto;
  if(p==='vmess'){
    const j={v:'2',ps:nm,add:n.server,port:String(n.port),id:n.uuid,aid:String(n.aid||'0'),
      net:n.network||'tcp',type:'none',host:n.host||'',path:n.path||'',tls:n.tls?'tls':'',sni:n.sni||'',alpn:n.alpn||''};
    return 'vmess://'+b64utf8(JSON.stringify(j));
  }
  if(p==='trojan'){
    return 'trojan://'+encodeURIComponent(n.uuid)+'@'+n.server+':'+n.port+'?'+
      qs({security:n.reality?'reality':(n.tls?'tls':'none'),sni:n.sni,fp:n.fp,
        type:n.network,path:n.path,host:n.host,alpn:n.alpn})+frag;
  }
  if(p==='ss'){
    return 'ss://'+b64utf8((n.method||'aes-128-gcm')+':'+n.uuid)+'@'+n.server+':'+n.port+frag;
  }
  if(p==='hysteria2'||p==='tuic'){
    return p+'://'+encodeURIComponent(n.uuid)+'@'+n.server+':'+n.port+'?'+
      qs({sni:n.sni,alpn:n.alpn,obfs:n.path})+frag;
  }
  return 'vless://'+n.uuid+'@'+n.server+':'+n.port+'?'+
    qs({encryption:'none',security:n.reality?'reality':(n.tls?'tls':'none'),
      flow:n.flow,type:n.network||'tcp',sni:n.sni,fp:n.fp,pbk:n.pbk,sid:n.sid,
      packetEncoding:n.packetEncoding,path:n.path,host:n.host,alpn:n.alpn})+frag;
}

/* ---------- 生成：Xray / v2ray JSON 配置 ---------- */
function toXrayConfig(n){
  const ob={tag:'proxy',protocol:n.proto};
  if(n.proto==='vless'||n.proto==='vmess'){
    const user={id:n.uuid,encryption:'none'};
    if(n.flow) user.flow=n.flow;
    ob.settings={vnext:[{address:n.server,port:Number(n.port),users:[user]}]};
  }else if(n.proto==='trojan'){
    ob.settings={servers:[{address:n.server,port:Number(n.port),password:n.uuid}]};
  }else{
    ob.settings={servers:[{address:n.server,port:Number(n.port),method:n.method||'aes-128-gcm',password:n.uuid}]};
  }
  const ss={network:n.network||'tcp'};
  if(n.tls||n.reality) ss.security=n.reality?'reality':'tls';
  if(n.reality){
    ss.realitySettings={serverName:n.sni,fingerprint:n.fp||'chrome',publicKey:n.pbk,shortId:n.sid||''};
  }else if(n.tls){
    ss.tlsSettings={serverName:n.sni,allowInsecure:false};
  }
  if(n.network==='ws') ss.wsSettings={path:n.path||'/',headers:n.host?{Host:n.host}:{}};
  if(n.network==='grpc') ss.grpcSettings={serviceName:n.path||''};
  ob.streamSettings=ss;
  return JSON.stringify({
    log:{loglevel:'warning'},
    inbounds:[
      {tag:'socks',port:10808,listen:'127.0.0.1',protocol:'socks',settings:{auth:'noauth',udp:true}},
      {tag:'http',port:10809,listen:'127.0.0.1',protocol:'http'}
    ],
    outbounds:[ob,{tag:'direct',protocol:'freedom'},{tag:'block',protocol:'blackhole'}],
    routing:{rules:[{type:'field',outboundTag:'direct',ip:['geoip:private','geoip:cn']}]}
  },null,2);
}

/* ---------- 二维码（渐进增强，CDN 挂了不影响主功能） ---------- */
let qrReady=false, qrTried=false;
function loadQR(cb){
  if(qrReady){cb(true);return}
  if(qrTried){cb(false);return}
  qrTried=true;
  const urls=['https://cdn.jsdelivr.net/npm/qrcodejs@1.0.0/qrcode.min.js',
              'https://cdnjs.cloudflare.com/ajax/libs/qrcodejs/1.0.0/qrcode.min.js'];
  let idx=0;
  function next(){
    if(idx>=urls.length){cb(false);return}
    const sc=document.createElement('script'); sc.src=urls[idx++];
    sc.onload=function(){ qrReady=typeof QRCode!=='undefined'; cb(qrReady); };
    sc.onerror=next; document.head.appendChild(sc);
  }
  next();
}
function makeQR(box,text){
  loadQR(function(ok){
    if(!ok) return;
    box.innerHTML='';
    try{
      const holder=document.createElement('div'); box.appendChild(holder);
      new QRCode(holder,{text:text,width:168,height:168,colorDark:'#17131f',colorLight:'#ffffff',correctLevel:QRCode.CorrectLevel.M});
      const cap=document.createElement('div'); cap.className='cap'; cap.textContent='扫码导入'; box.appendChild(cap);
      box.classList.add('on');
    }catch(e){ box.classList.remove('on'); }
  });
}

/* ---------- 复制 ---------- */
function copyTxt(t,btn){
  const done=function(){ const o=btn.textContent; btn.textContent='已复制 ✓'; setTimeout(()=>btn.textContent=o,1500); };
  if(navigator.clipboard&&window.isSecureContext){
    navigator.clipboard.writeText(t).then(done).catch(()=>fallback());
  }else fallback();
  function fallback(){
    const ta=document.createElement('textarea'); ta.value=t; ta.style.position='fixed'; ta.style.opacity='0';
    document.body.appendChild(ta); ta.select();
    try{document.execCommand('copy');done()}catch(e){ setMsg('复制失败，手动选中文本框内容复制','err'); }
    document.body.removeChild(ta);
  }
}

/* ---------- 渲染结果卡片 ---------- */
function card(title,badge,desc,value,qrText){
  const d=document.createElement('div'); d.className='card';
  const h=document.createElement('h3'); h.innerHTML=title+'<span class="b">'+badge+'</span>';
  const p=document.createElement('div'); p.className='d'; p.textContent=desc;
  const ta=document.createElement('textarea'); ta.readOnly=true; ta.value=value;
  const ops=document.createElement('div'); ops.className='ops';
  const b=document.createElement('button'); b.className='btn sm'; b.textContent='复制';
  b.onclick=()=>copyTxt(value,b);
  ops.appendChild(b);
  if(qrText){
    const b2=document.createElement('button'); b2.className='btn gh sm'; b2.textContent='下载为 .txt';
    b2.onclick=()=>download(value,title.replace(/[^\w\u4e00-\u9fa5-]/g,'')+'.txt');
    ops.appendChild(b2);
  }
  d.appendChild(h); d.appendChild(p); d.appendChild(ta); d.appendChild(ops);
  if(qrText){
    const q=document.createElement('div'); q.className='qrbox'; d.appendChild(q);
    makeQR(q,qrText);
  }
  return d;
}
function download(t,fn){
  const b=new Blob([t],{type:'text/plain;charset=utf-8'});
  const a=document.createElement('a'); a.href=URL.createObjectURL(b); a.download=fn; a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href),2000);
}

/* ---------- 主流程 ---------- */
function render(nodes){
  const shares=nodes.map(toShare);
  const sub=b64utf8(shares.join('\n'));
  const single=shares[0];
  const xray=toXrayConfig(nodes[0]);
  const box=document.getElementById('cards'); box.innerHTML='';
  document.getElementById('cnt').textContent='· 识别到 '+nodes.length+' 个节点 / 协议 '+(nodes[0].proto||'').toUpperCase();
  box.appendChild(card('v2rayN','Windows','订阅文本（base64）或单条配置，粘贴后 Ctrl+V 从剪贴板导入',sub,single));
  box.appendChild(card('v2rayNG','Android','同 v2rayN 格式，可复制订阅文本，也可扫码导入单条配置',sub,single));
  box.appendChild(card('Shadowrocket','iOS','一键唤起 App，或复制配置 / 扫码导入','shadowrocket://add/'+encodeURIComponent(single),single));
  box.appendChild(card('v2ray / Xray','核心配置','完整 config.json，含本地 socks 10808 / http 10809 入口',xray,null));
  document.getElementById('results').style.display='';
}
function convert(s){
  const nodes=parseInput(s);
  if(!nodes.length) throw new Error('没识别出节点');
  render(nodes);
  setMsg('转换完成 · 共 '+nodes.length+' 个节点','ok');
}
