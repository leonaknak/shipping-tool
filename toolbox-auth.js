/* 跨境工具箱 · 登录门禁
 * 手机号 + 密码登录；账号库存本机 localStorage（密码只存加盐 SHA-256 哈希）。
 * 管理员在「账号设置」页可改账密 / 管用户；普通用户只读。
 */
(function () {
  'use strict';

  var AUTH_KEY = 'toolbox_auth_v1';
  var SESSION_KEY = 'toolbox_session_v1';
  var DEFAULT_ADMIN = { phone: '13000000000', pass: 'tkl8888', name: '管理员', role: 'admin' };
  var SESSION_TTL = 30 * 24 * 3600 * 1000;
  var LOCK_CLASS = 'tba-locked';

  function lsGet(k) {
    try { var raw = localStorage.getItem(k); return raw ? JSON.parse(raw) : null; } catch (e) { return null; }
  }
  function lsSet(k, v) {
    try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; }
  }
  function lsDel(k) { try { localStorage.removeItem(k); } catch (e) { /* ignore */ } }

  function loadStore() {
    var st = lsGet(AUTH_KEY);
    return (st && Array.isArray(st.users) && st.users.length) ? st : null;
  }
  function saveStore(st) { lsSet(AUTH_KEY, st); }

  function randSalt() {
    var out = '';
    try {
      var a = new Uint8Array(8);
      crypto.getRandomValues(a);
      for (var i = 0; i < a.length; i++) out += a[i].toString(16).padStart(2, '0');
    } catch (e) {
      for (var j = 0; j < 16; j++) out += Math.floor(Math.random() * 16).toString(16);
    }
    return out;
  }

  function sha256(text) {
    if (window.crypto && window.crypto.subtle && window.TextEncoder) {
      return window.crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)).then(function (buf) {
        return Array.prototype.map.call(new Uint8Array(buf), function (b) { return b.toString(16).padStart(2, '0'); }).join('');
      }).catch(function () { return fallbackHash(text); });
    }
    return Promise.resolve(fallbackHash(text));
  }
  function fallbackHash(text) {
    var h1 = 0x811c9dc5, h2 = 0x1000193;
    for (var i = 0; i < text.length; i++) {
      var c = text.charCodeAt(i);
      h1 = Math.imul(h1 ^ c, 16777619) >>> 0;
      h2 = (Math.imul(h2 ^ c, 2246822519)) >>> 0;
    }
    return 'fb' + h1.toString(16).padStart(8, '0') + h2.toString(16).padStart(8, '0');
  }

  function ensureStore() {
    var st = loadStore();
    if (st) return Promise.resolve(st);
    var salt = randSalt();
    return sha256(salt + ':' + DEFAULT_ADMIN.pass).then(function (hash) {
      var fresh = {
        version: 1,
        users: [{ phone: DEFAULT_ADMIN.phone, name: DEFAULT_ADMIN.name, role: 'admin', salt: salt, hash: hash, created_at: new Date().toISOString() }],
      };
      saveStore(fresh);
      return fresh;
    });
  }

  function session() {
    var ss = lsGet(SESSION_KEY);
    if (!ss || !ss.phone || !ss.ts) return null;
    if (Date.now() - Number(ss.ts) > SESSION_TTL) { lsDel(SESSION_KEY); return null; }
    var st = loadStore();
    if (!st) return null;
    var u = null;
    for (var i = 0; i < st.users.length; i++) { if (st.users[i].phone === ss.phone) { u = st.users[i]; break; } }
    if (!u) { lsDel(SESSION_KEY); return null; }
    return { phone: u.phone, name: u.name || '', role: u.role || 'user' };
  }
  function isLoggedIn() { return !!session(); }
  function isAdmin() { var s = session(); return !!(s && s.role === 'admin'); }
  function startSession(u) { lsSet(SESSION_KEY, { phone: u.phone, name: u.name, role: u.role, ts: Date.now() }); }

  function verify(phone, pass) {
    return ensureStore().then(function (st) {
      var u = null;
      for (var i = 0; i < st.users.length; i++) { if (st.users[i].phone === String(phone).trim()) { u = st.users[i]; break; } }
      if (!u) return null;
      return sha256(u.salt + ':' + String(pass)).then(function (h) {
        if (h !== u.hash) return null;
        return { phone: u.phone, name: u.name || '', role: u.role || 'user' };
      });
    });
  }

  function emit() {
    try { document.dispatchEvent(new CustomEvent('toolbox:auth-change', { detail: { user: session() } })); } catch (e) { /* ignore */ }
  }

  function login(phone, pass) {
    return verify(phone, pass).then(function (u) {
      if (!u) throw new Error('手机号或密码不正确');
      startSession(u);
      emit();
      return u;
    });
  }
  function logout() {
    lsDel(SESSION_KEY);
    emit();
    setTimeout(function () { try { location.reload(); } catch (e) { /* ignore */ } }, 30);
  }

  function requireAdmin() {
    var s = session();
    if (!s) throw new Error('未登录');
    if (s.role !== 'admin') throw new Error('仅管理员可操作，普通用户无法修改账号与密码');
    return s;
  }
  function pub(u) { return { phone: u.phone, name: u.name || '', role: u.role || 'user' }; }
  function users() {
    var st = loadStore();
    return st ? st.users.map(pub) : [];
  }

  function addUser(opt) {
    opt = opt || {};
    return Promise.resolve().then(function () {
      requireAdmin();
      var phone = String(opt.phone || '').trim();
      var name = String(opt.name || '').trim();
      var role = opt.role === 'admin' ? 'admin' : 'user';
      var pass = String(opt.pass || '');
      if (!/^1\d{10}$/.test(phone)) throw new Error('手机号需为 11 位数字');
      if (pass.length < 6) throw new Error('密码至少 6 位');
      return ensureStore().then(function (st) {
        if (st.users.some(function (u) { return u.phone === phone; })) throw new Error('该手机号已存在');
        var salt = randSalt();
        return sha256(salt + ':' + pass).then(function (hash) {
          st.users.push({ phone: phone, name: name || ('用户' + phone.slice(-4)), role: role, salt: salt, hash: hash, created_at: new Date().toISOString() });
          saveStore(st);
          emit();
          return pub(st.users[st.users.length - 1]);
        });
      });
    });
  }

  function removeUser(phone) {
    return Promise.resolve().then(function () {
      var me = requireAdmin();
      var st = loadStore();
      if (!st) throw new Error('账号库为空');
      if (phone === me.phone) throw new Error('不能删除当前登录的账号');
      var idx = -1;
      for (var i = 0; i < st.users.length; i++) { if (st.users[i].phone === phone) { idx = i; break; } }
      if (idx < 0) throw new Error('用户不存在');
      var admins = st.users.filter(function (u) { return u.role === 'admin'; }).length;
      if (st.users[idx].role === 'admin' && admins <= 1) throw new Error('至少保留一个管理员账号');
      st.users.splice(idx, 1);
      saveStore(st);
      emit();
      return true;
    });
  }

  function setRole(phone, role) {
    return Promise.resolve().then(function () {
      requireAdmin();
      var st = loadStore();
      if (!st) throw new Error('账号库为空');
      var u = null;
      for (var i = 0; i < st.users.length; i++) { if (st.users[i].phone === phone) { u = st.users[i]; break; } }
      if (!u) throw new Error('用户不存在');
      var next = role === 'admin' ? 'admin' : 'user';
      var admins = st.users.filter(function (x) { return x.role === 'admin'; }).length;
      if (u.role === 'admin' && next === 'user' && admins <= 1) throw new Error('至少保留一个管理员账号');
      u.role = next;
      saveStore(st);
      emit();
      return true;
    });
  }

  function resetPassword(phone, newPass) {
    return Promise.resolve().then(function () {
      requireAdmin();
      newPass = String(newPass || '');
      if (newPass.length < 6) throw new Error('新密码至少 6 位');
      var st = loadStore();
      if (!st) throw new Error('账号库为空');
      var u = null;
      for (var i = 0; i < st.users.length; i++) { if (st.users[i].phone === phone) { u = st.users[i]; break; } }
      if (!u) throw new Error('用户不存在');
      var salt = randSalt();
      return sha256(salt + ':' + newPass).then(function (hash) {
        u.salt = salt;
        u.hash = hash;
        saveStore(st);
        emit();
        return true;
      });
    });
  }

  /* 管理员修改自己的账号（需验证当前密码） */
  function changeOwnPhone(newPhone, currentPass) {
    return Promise.resolve().then(function () {
      var me = requireAdmin();
      newPhone = String(newPhone || '').trim();
      if (!/^1\d{10}$/.test(newPhone)) throw new Error('新手机号需为 11 位数字');
      if (newPhone === me.phone) throw new Error('新手机号与当前手机号相同');
      var st = loadStore();
      if (st.users.some(function (u) { return u.phone === newPhone; })) throw new Error('该手机号已被其他账号使用');
      var u = null;
      for (var i = 0; i < st.users.length; i++) { if (st.users[i].phone === me.phone) { u = st.users[i]; break; } }
      if (!u) throw new Error('账号不存在');
      return sha256(u.salt + ':' + String(currentPass || '')).then(function (h) {
        if (h !== u.hash) throw new Error('当前密码不正确');
        u.phone = newPhone;
        saveStore(st);
        lsSet(SESSION_KEY, { phone: newPhone, name: u.name, role: u.role, ts: Date.now() });
        emit();
        return newPhone;
      });
    });
  }

  function changeOwnPassword(oldPass, newPass) {
    return Promise.resolve().then(function () {
      var me = requireAdmin();
      newPass = String(newPass || '');
      if (newPass.length < 6) throw new Error('新密码至少 6 位');
      if (newPass === String(oldPass || '')) throw new Error('新密码不能与当前密码相同');
      var st = loadStore();
      var u = null;
      for (var i = 0; i < st.users.length; i++) { if (st.users[i].phone === me.phone) { u = st.users[i]; break; } }
      if (!u) throw new Error('账号不存在');
      return sha256(u.salt + ':' + String(oldPass || '')).then(function (h) {
        if (h !== u.hash) throw new Error('当前密码不正确');
        var salt = randSalt();
        return sha256(salt + ':' + newPass).then(function (nh) {
          u.salt = salt;
          u.hash = nh;
          saveStore(st);
          emit();
          return true;
        });
      });
    });
  }

  function exportConfig() {
    requireAdmin();
    var st = loadStore() || { version: 1, users: [] };
    return JSON.stringify({ app: '跨境工具箱账号配置', version: 1, exported_at: new Date().toISOString(), auth: st }, null, 2);
  }
  function importConfig(text) {
    requireAdmin();
    var obj;
    try { obj = JSON.parse(text); } catch (e) { throw new Error('配置文件不是有效的 JSON'); }
    var auth = obj && (obj.auth || obj);
    if (!auth || !Array.isArray(auth.users) || !auth.users.length) throw new Error('配置文件里没有账号数据');
    auth.users.forEach(function (u) {
      if (!u || !u.phone || !u.hash || !u.salt) throw new Error('账号数据不完整，无法导入');
    });
    saveStore({ version: 1, users: auth.users });
    emit();
    return auth.users.length;
  }

  /* ---------------- 登录界面 ---------------- */
  function pageName() {
    var t = String(document.title || '').split('|')[0].trim();
    return t || '跨境工具箱';
  }

  function mountGate() {
    if (document.getElementById('tbaMask')) return;
    var host = document.body || document.documentElement;
    var mask = document.createElement('div');
    mask.id = 'tbaMask';
    mask.innerHTML =
      '<div class="tba-card">' +
        '<div class="tba-head">' +
          '<div class="tba-logo">🧰</div>' +
          '<div><div class="tba-title">跨境工具箱</div><div class="tba-title2">' + pageName() + '</div></div>' +
        '</div>' +
        '<div class="tba-sub">该工具需要登录后使用，请输入手机号与密码</div>' +
        '<div class="tba-err" id="tbaErr"></div>' +
        '<form id="tbaForm" autocomplete="off" novalidate>' +
          '<div class="tba-field"><label for="tbaPhone">手机号</label>' +
            '<input class="tba-input" id="tbaPhone" inputmode="numeric" maxlength="11" placeholder="请输入 11 位手机号" autocomplete="username"></div>' +
          '<div class="tba-field"><label for="tbaPass">密码</label>' +
            '<input class="tba-input" id="tbaPass" type="password" placeholder="请输入密码" autocomplete="current-password"></div>' +
          '<button class="tba-btn" type="submit" id="tbaBtn">登 录</button>' +
        '</form>' +
        '<div class="tba-tip">首次使用默认管理员：手机号 <b>13000000000</b> · 密码 <b>tkl8888</b><br>' +
          '登录后请到「账号设置」修改手机号与密码；换电脑使用时，先在管理员设备上「导出账号配置」，再到本机导入。</div>' +
      '</div>';
    host.appendChild(mask);

    var form = mask.querySelector('#tbaForm');
    var phoneEl = mask.querySelector('#tbaPhone');
    var passEl = mask.querySelector('#tbaPass');
    var btn = mask.querySelector('#tbaBtn');
    var errEl = mask.querySelector('#tbaErr');
    function showErr(msg) { errEl.textContent = msg; errEl.className = 'tba-err show'; }
    setTimeout(function () { try { phoneEl.focus(); } catch (e) { /* ignore */ } }, 60);

    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var phone = phoneEl.value.trim();
      var pass = passEl.value;
      if (!/^1\d{10}$/.test(phone)) { showErr('请输入 11 位手机号'); return; }
      if (!pass) { showErr('请输入密码'); return; }
      errEl.className = 'tba-err';
      btn.disabled = true;
      btn.textContent = '登录中…';
      login(phone, pass).then(function () {
        mask.remove();
        document.documentElement.classList.remove(LOCK_CLASS);
      }).catch(function (err) {
        showErr((err && err.message) || '登录失败');
        btn.disabled = false;
        btn.textContent = '登 录';
      });
    });
  }

  function init() {
    if (window.__tbaInited) return;
    window.__tbaInited = true;
    if (!session()) {
      document.documentElement.classList.add(LOCK_CLASS);
      if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mountGate);
      else mountGate();
    }
  }
  init();

  window.ToolboxAuth = {
    session: session, isLoggedIn: isLoggedIn, isAdmin: isAdmin,
    login: login, logout: logout, verify: verify,
    users: users, addUser: addUser, removeUser: removeUser, setRole: setRole, resetPassword: resetPassword,
    changeOwnPhone: changeOwnPhone, changeOwnPassword: changeOwnPassword,
    exportConfig: exportConfig, importConfig: importConfig,
    DEFAULT_ADMIN: { phone: DEFAULT_ADMIN.phone },
  };
})();
