/* 跨境工作台 · 配置页「账号管理」面板（复用 ToolboxAuth 账号库；管理员可改账密/管用户，普通用户只读） */
(function () {
  'use strict';
  var A = window.ToolboxAuth;
  if (!A) return;

  function esc(v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  var lastRoot = null;
  document.addEventListener('toolbox:auth-change', function () {
    if (lastRoot && lastRoot.isConnected) render(lastRoot);
  });

  function render(root) {
    if (!root || !A) return;
    lastRoot = root;
    var u = A.session ? A.session() : null;
    if (!u) { root.innerHTML = '<div class="tbs-lock">未登录或会话已过期，请刷新页面重新登录。</div>'; return; }
    var isAdmin = u.role === 'admin';
    var html = '';

    html += '<div class="tbs-card">' +
      '<h2>当前账号</h2>' +
      '<div class="tbs-me">' +
        '<div class="tbs-me-item"><span>手机号</span><b>' + esc(u.phone) + '</b></div>' +
        '<div class="tbs-me-item"><span>姓名</span><b>' + esc(u.name || '—') + '</b></div>' +
        '<div class="tbs-me-item"><span>角色</span><span class="tbs-role ' + (isAdmin ? 'admin' : 'user') + '">' + (isAdmin ? '管理员' : '普通用户') + '</span></div>' +
      '</div>';
    if (!isAdmin) {
      html += '<div class="tbs-lock" style="margin-top:14px">普通用户无法修改账号与密码。如需变更手机号或密码，请联系管理员在其设备的「配置 → 账号管理」中处理。</div>';
    }
    html += '</div>';

    if (isAdmin) {
      html += '<div class="tbs-card">' +
        '<h2>修改登录手机号 <span class="tbs-tag">管理员</span></h2>' +
        '<div id="accPhoneMsg"></div>' +
        '<div class="tbs-row">' +
          '<div class="tbs-field"><label>新手机号</label><input class="tbs-input" id="accNewPhone" maxlength="11" inputmode="numeric" placeholder="11 位手机号"></div>' +
          '<div class="tbs-field"><label>当前密码（验证身份）</label><input class="tbs-input" id="accPhonePass" type="password" placeholder="当前登录密码"></div>' +
          '<button class="tbs-btn" id="accSavePhone" type="button">保存手机号</button>' +
        '</div>' +
        '<p class="tbs-hint">保存后当前登录状态自动切到新手机号，下次登录请使用新手机号。</p>' +
      '</div>';

      html += '<div class="tbs-card">' +
        '<h2>修改登录密码 <span class="tbs-tag">管理员</span></h2>' +
        '<div id="accPassMsg"></div>' +
        '<div class="tbs-row">' +
          '<div class="tbs-field"><label>当前密码</label><input class="tbs-input" id="accOldPass" type="password"></div>' +
          '<div class="tbs-field"><label>新密码（至少 6 位）</label><input class="tbs-input" id="accNewPass" type="password"></div>' +
          '<div class="tbs-field"><label>确认新密码</label><input class="tbs-input" id="accNewPass2" type="password"></div>' +
          '<button class="tbs-btn" id="accSavePass" type="button">保存密码</button>' +
        '</div>' +
      '</div>';

      html += '<div class="tbs-card">' +
        '<h2>用户管理 <span class="tbs-tag">管理员</span></h2>' +
        '<div id="accUserMsg"></div>' +
        '<div style="overflow-x:auto"><table class="tbs-table"><thead><tr><th>手机号</th><th>姓名</th><th>角色</th><th>操作</th></tr></thead>' +
        '<tbody id="accUsers">' + userRows(u) + '</tbody></table></div>' +
        '<div class="tbs-row" style="margin-top:16px">' +
          '<div class="tbs-field"><label>新用户手机号</label><input class="tbs-input" id="accAddPhone" maxlength="11" inputmode="numeric" placeholder="11 位手机号"></div>' +
          '<div class="tbs-field"><label>姓名</label><input class="tbs-input" id="accAddName" placeholder="如：小李"></div>' +
          '<div class="tbs-field"><label>初始密码（至少 6 位）</label><input class="tbs-input" id="accAddPass" type="password"></div>' +
          '<div class="tbs-field" style="flex:0 0 120px"><label>角色</label><select class="tbs-input" id="accAddRole"><option value="user">普通用户</option><option value="admin">管理员</option></select></div>' +
          '<button class="tbs-btn" id="accAddBtn" type="button">添加用户</button>' +
        '</div>' +
        '<p class="tbs-hint">普通用户只能登录使用工具，无法修改任何账号与密码；如需改密码，由管理员在这里点「重置密码」。</p>' +
      '</div>';

      html += '<div class="tbs-card">' +
        '<h2>账号配置迁移 <span class="tbs-tag">管理员</span></h2>' +
        '<div id="accCfgMsg"></div>' +
        '<div class="tbs-actions">' +
          '<button class="tbs-btn outline" id="accExportCfg" type="button">导出账号配置</button>' +
          '<button class="tbs-btn outline" id="accImportCfgBtn" type="button">导入账号配置</button>' +
          '<input type="file" id="accCfgFile" accept=".json,application/json" hidden>' +
        '</div>' +
        '<p class="tbs-hint">账号库存于本机浏览器（仅存密码加盐哈希）。换电脑或给同事用时：在管理员设备点「导出账号配置」得到 JSON 文件，到对方电脑这里点「导入账号配置」即可同步全部账号与密码。</p>' +
      '</div>';
    }

    root.innerHTML = html;
    if (isAdmin) bindAdmin(root, u);
  }

  function userRows(me) {
    return A.users().map(function (u) {
      var isMe = u.phone === me.phone;
      var roleBtn = isMe
        ? '<button class="tbs-btn outline sm" disabled>当前账号</button>'
        : '<button class="tbs-btn outline sm" data-act="role" data-phone="' + esc(u.phone) + '" data-role="' + (u.role === 'admin' ? 'user' : 'admin') + '">' + (u.role === 'admin' ? '设为普通' : '设为管理员') + '</button>';
      var delBtn = isMe ? '' : '<button class="tbs-btn danger sm" data-act="del" data-phone="' + esc(u.phone) + '">删除</button>';
      var resetBtn = '<button class="tbs-btn outline sm" data-act="reset" data-phone="' + esc(u.phone) + '">重置密码</button>';
      return '<tr>' +
        '<td><b>' + esc(u.phone) + '</b>' + (isMe ? ' <span class="tbs-hint">（我）</span>' : '') + '</td>' +
        '<td>' + esc(u.name || '—') + '</td>' +
        '<td><span class="tbs-role ' + (u.role === 'admin' ? 'admin' : 'user') + '">' + (u.role === 'admin' ? '管理员' : '普通用户') + '</span></td>' +
        '<td><div class="tbs-actions">' + resetBtn + roleBtn + delBtn + '</div></td>' +
        '</tr>';
    }).join('');
  }

  function bindAdmin(root, me) {
    var q = function (id) { return root.querySelector('#' + id); };
    function showMsg(id, type, text) {
      var el = q(id);
      if (!el) return;
      el.innerHTML = text ? '<div class="tbs-msg ' + type + ' show">' + esc(text) + '</div>' : '';
    }

    var btnPhone = q('accSavePhone');
    if (btnPhone) btnPhone.addEventListener('click', function () {
      var np = q('accNewPhone').value.trim();
      var cp = q('accPhonePass').value;
      btnPhone.disabled = true;
      A.changeOwnPhone(np, cp).then(function (v) {
        render(root);
        showMsg('accPhoneMsg', 'ok', '手机号已修改为 ' + v + '，下次登录请使用新手机号');
        var errEl = q('accNewPhone'); if (errEl) errEl.value = '';
      }).catch(function (e) {
        showMsg('accPhoneMsg', 'err', (e && e.message) || '修改失败');
      }).then(function () { btnPhone.disabled = false; });
    });

    var btnPass = q('accSavePass');
    if (btnPass) btnPass.addEventListener('click', function () {
      var o = q('accOldPass').value;
      var n1 = q('accNewPass').value;
      var n2 = q('accNewPass2').value;
      if (n1 !== n2) { showMsg('accPassMsg', 'err', '两次输入的新密码不一致'); return; }
      btnPass.disabled = true;
      A.changeOwnPassword(o, n1).then(function () {
        showMsg('accPassMsg', 'ok', '密码已修改，下次登录请使用新密码');
        ['accOldPass', 'accNewPass', 'accNewPass2'].forEach(function (id) { var el = q(id); if (el) el.value = ''; });
      }).catch(function (e) { showMsg('accPassMsg', 'err', (e && e.message) || '修改失败'); })
        .then(function () { btnPass.disabled = false; });
    });

    var btnAdd = q('accAddBtn');
    if (btnAdd) btnAdd.addEventListener('click', function () {
      var phone = q('accAddPhone').value.trim();
      var name = q('accAddName').value.trim();
      var pass = q('accAddPass').value;
      var role = q('accAddRole').value;
      btnAdd.disabled = true;
      A.addUser({ phone: phone, name: name, pass: pass, role: role }).then(function (u) {
        render(root);
        showMsg('accUserMsg', 'ok', '已添加用户 ' + u.phone + '（' + (u.role === 'admin' ? '管理员' : '普通用户') + '）');
      }).catch(function (e) { showMsg('accUserMsg', 'err', (e && e.message) || '添加失败'); })
        .then(function () { btnAdd.disabled = false; });
    });

    var tbody = q('accUsers');
    if (tbody) tbody.addEventListener('click', function (ev) {
      var btn = ev.target.closest ? ev.target.closest('button[data-act]') : null;
      if (!btn) return;
      var act = btn.dataset.act, phone = btn.dataset.phone;
      if (act === 'reset') {
        var np = window.prompt('为 ' + phone + ' 设置新密码（至少 6 位）');
        if (np == null) return;
        A.resetPassword(phone, np).then(function () {
          showMsg('accUserMsg', 'ok', '已重置 ' + phone + ' 的密码');
        }).catch(function (e) { showMsg('accUserMsg', 'err', (e && e.message) || '重置失败'); });
      } else if (act === 'role') {
        A.setRole(phone, btn.dataset.role).then(function () {
          render(root);
          showMsg('accUserMsg', 'ok', '已更新 ' + phone + ' 的角色');
        }).catch(function (e) { showMsg('accUserMsg', 'err', (e && e.message) || '操作失败'); });
      } else if (act === 'del') {
        if (!window.confirm('确定删除账号 ' + phone + ' ？')) return;
        A.removeUser(phone).then(function () {
          render(root);
          showMsg('accUserMsg', 'ok', '已删除 ' + phone);
        }).catch(function (e) { showMsg('accUserMsg', 'err', (e && e.message) || '删除失败'); });
      }
    });

    var expBtn = q('accExportCfg');
    if (expBtn) expBtn.addEventListener('click', function () {
      try {
        var txt = A.exportConfig();
        var blob = new Blob([txt], { type: 'application/json' });
        var a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = '跨境工具箱_账号配置.json';
        document.body.appendChild(a);
        a.click();
        setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 300);
        showMsg('accCfgMsg', 'ok', '账号配置已导出（含全部账号的密码哈希，请勿外传）');
      } catch (e) { showMsg('accCfgMsg', 'err', (e && e.message) || '导出失败'); }
    });

    var impBtn = q('accImportCfgBtn');
    var fileEl = q('accCfgFile');
    if (impBtn && fileEl) {
      impBtn.addEventListener('click', function () { fileEl.value = ''; fileEl.click(); });
      fileEl.addEventListener('change', function () {
        var f = fileEl.files && fileEl.files[0];
        if (!f) return;
        var rd = new FileReader();
        rd.onload = function () {
          try {
            var n = A.importConfig(String(rd.result || ''));
            showMsg('accCfgMsg', 'ok', '已导入 ' + n + ' 个账号，请重新登录后生效');
            setTimeout(function () { location.reload(); }, 900);
          } catch (e) { showMsg('accCfgMsg', 'err', (e && e.message) || '导入失败'); }
        };
        rd.onerror = function () { showMsg('accCfgMsg', 'err', '文件读取失败'); };
        rd.readAsText(f);
      });
    }

  }

  window.TKLAccountPanel = { render: render };
})();
