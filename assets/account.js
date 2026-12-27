/* Both courses use the same tab session. Guest storage is never uploaded on sign in. */
(function () {
  'use strict';
  const authKey = 'study-member-v1';
  const prefix = 'study-copy-v1:';
  const reportURL = document.currentScript?.src ? new URL('../reports.html',document.currentScript.src).href : 'reports.html';
  const local = location.origin === 'http://127.0.0.1:8892';
  const base = (local ? 'http://127.0.0.1:8893' : 'https://sucena-actuary-comments.netlify.app') + '/.netlify/functions/members/';
  const clone = obj => JSON.parse(JSON.stringify(obj));
  const read = (key, session) => {
    try { return JSON.parse((session ? sessionStorage : localStorage).getItem(key)); }
    catch (_) { return null; }
  };
  const session = read(authKey, true);
  let member = session && /^[\w-]{43}$/.test(session.token) && /^[\da-f-]{36}$/.test(session.memberId) ? session : null;
  const initialToken = member?.token;
  let course, adapter, key, copy, debounce, uploading, conflict, switching = false;
  let status = member ? '已登录' : '游客记录只保存在本机';
  const modal = document.createElement('dialog');
  modal.className = 'study-member';
  modal.setAttribute('aria-labelledby', 'study-heading');
  document.body.appendChild(modal);
  const safe = s => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  function setStatus(text, attention = false) {
    status = text;
    for (const button of document.querySelectorAll('[data-study-account]')) {
      button.textContent = member ? member.username + (attention ? ' · 待同步' : '') : '登录 / 注册';
      button.title = text;
      button.classList.toggle('study-alert', attention);
    }
    for (const el of document.querySelectorAll('[data-study-status]')) el.textContent = text;
  }
  function switchSession(next, message) {
    switching = true;
    clearTimeout(debounce);
    if (next) sessionStorage.setItem(authKey, JSON.stringify(next));
    else sessionStorage.removeItem(authKey);
    if (message) sessionStorage.setItem('study-message', message);
    const target = new URL(location.href);
    target.searchParams.delete('question');
    target.hash = '';
    if (location.search === target.search) location.reload();
    else location.replace(target.href);
  }
  async function request(path, body, method, token) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 18000);
    try {
      const headers = {};
      if (token) headers.Authorization = 'Bearer ' + token;
      if (body) headers['Content-Type'] = 'application/json';
      const res = await fetch(base + path, {method: method || (body ? 'POST' : 'GET'),
        headers, body: body ? JSON.stringify(body) : undefined, signal: controller.signal, credentials:'omit',
        cache:'no-store', redirect:'error', referrerPolicy:'no-referrer', keepalive: !!body && JSON.stringify(body).length < 15000});
      const data = await res.json();
      if (!res.ok) throw Object.assign(new Error(data.error || '操作未完成，请稍后重试。'), {status:res.status});
      return data;
    } catch (err) {
      if (err.status) throw err;
      throw new Error('暂时连不上学习账户，请稍后重试。游客仍可练习。');
    } finally { clearTimeout(timer); }
  }
  function sessionRequest(path, body, method) {
    return request(path, body, method, member.token).catch(err => {
      if (err.status === 401 && !switching) switchSession(null,'登录已过期，请重新登录。');
      throw err;
    });
  }
  function storeCopy() {
    try { sessionStorage.setItem(key,JSON.stringify(copy)); }
    catch (_) { setStatus('浏览器空间不足，请在离开前同步。',true); }
  }
  const progressPath = () => 'progress?subject=' + course;
  // Keep completed sheets out of the rolling progress record. Guest archives
  // stay on this device. Pending member uploads are isolated by account and tab.
  const subjects = {am:'actuary-am-progress-v1',probability:'actuary-mobile-400-v1'};
  const archiveKey = (subject,guest=false) => 'study-sheets-v1:'+
    (!member || guest ? 'guest' : member.memberId)+':'+subject;
  function sheets(subject,asGuest=false) {
    const data=read(archiveKey(subject,asGuest),!!member && !asGuest);
    return Array.isArray(data)?data:[];
  }
  function writeSheets(subject,items) {
    try {
      const store=member?sessionStorage:localStorage;
      if (items.length) store.setItem(archiveKey(subject),JSON.stringify(items));
      else store.removeItem(archiveKey(subject));
      return true;
    } catch (_) { setStatus('浏览器空间不足，模考记录可能未保存。',true); return false; }
  }
  function guestHistory(subject) {
    const last=read(subjects[subject])?.exam;
    return [...sheets(subject,true),last].filter(s=>s?.submittedAt!=null);
  }
  // A one-use selection, scoped to this tab and its account. Practice pages
  // still enforce their usual question and daily draw permissions.
  function reviewSet(subject) {
    const batch=read('study-review-set',true);
    if (!batch || batch.subject!==subject || batch.owner!==(member?.memberId||'guest') ||
        !Number.isSafeInteger(batch.created) || Math.abs(Date.now()-batch.created)>600000 ||
        !Array.isArray(batch.ids)) return [];
    sessionStorage.removeItem('study-review-set');
    return [...new Set(batch.ids.filter(Number.isSafeInteger))];
  }
  function remember(subject,exam) {
    if (exam?.submittedAt==null || !Number.isSafeInteger(exam.startedAt)) return;
    const items=sheets(subject);
    if (!items.some(s=>s?.startedAt===exam.startedAt)) writeSheets(subject,[exam,...items]);
  }
  const syncing=new Map();
  async function sendSheets(subject) {
    if (!member || switching) return;
    if (syncing.has(subject)) return syncing.get(subject);
    const task=(async()=>{
      while (!switching) {
        const exam=sheets(subject)[0];
        if (!exam) break;
        await sessionRequest('history?subject='+subject,{exam});
        if (!writeSheets(subject,sheets(subject).filter(s=>s.startedAt!==exam.startedAt))) break;
      }
    })();
    syncing.set(subject,task);
    try { await task; } finally { syncing.delete(subject); }
  }
  function retrySheets() {
    if (!member) return;
    for (const subject of Object.keys(subjects)) {
      if (sheets(subject).length) sendSheets(subject).catch(()=>setStatus('模考成绩待同步，请保持标签页打开，联网后在「我的成绩」重试。',true));
    }
  }
  async function history(subject,startedAt) {
    if (!Object.hasOwn(subjects,subject)) throw new Error('未知科目');
    const matches = s=>s?.submittedAt!=null && (startedAt==null || s.startedAt===startedAt);
    if (!member) return {items:guestHistory(subject).filter(matches),pending:false};
    const local=()=>[...sheets(subject),read(prefix+member.memberId+':'+subject,true)?.data?.exam].filter(matches);
    const items=[];
    // A failed upload must not prevent reading older results from the server.
    if (sheets(subject).length) {
      try { await sendSheets(subject); } catch (_) { /* Include the pending sheet below. */ }
    }
    try {
      let cursor=null;
      do {
        const page=await sessionRequest('history?subject='+subject+
          (startedAt!=null?'&startedAt='+encodeURIComponent(startedAt):cursor?'&before='+cursor:''));
        items.push(...page.items);
        if (cursor && page.nextBefore>=cursor) throw new Error('请重新载入成绩。');
        cursor=page.nextBefore;
      } while (cursor && startedAt==null);
      return {items:items.concat(local()),pending:sheets(subject).length>0};
    } catch (err) {
      const fallback=items.concat(local());
      if (!fallback.length) throw err;
      return {items:fallback,pending:true};
    }
  }
  async function importHistory(subject,exams) {
    if (!member || !Object.hasOwn(subjects,subject)) throw new Error('请先登录。');
    for (const exam of exams) remember(subject,exam);
    await sendSheets(subject);
  }
  function guest() {
    try {
      const raw = localStorage.getItem(adapter.guestKey);
      return raw ? adapter.validate(JSON.parse(raw)) : adapter.blank();
    } catch (_) {
      setStatus('本机记录读取失败，请先备份原浏览器数据。',true);
      return adapter.blank();
    }
  }
  function decoded(remote) {
    return {version:remote.version, data:remote.data ? adapter.validate(remote.data) : adapter.blank(), dirty:false};
  }
  function refreshed() {
    conflict = null;
    storeCopy();
    setStatus('已与云端同步');
  }
  async function connect(subject, options) {
    course = subject;
    adapter = options;
    if (!member) {
      const data=guest();
      remember(course,data.exam);
      return data;
    }
    key = prefix + member.memberId + ':' + course;
    const pending = read(key, true);
    if (pending?.dirty) {
      try { copy = {...pending, data:adapter.validate(pending.data)}; } catch (_) {}
    }
    try {
      const remote = await sessionRequest(progressPath());
      if (copy && !equal(copy.data,remote.data)) {
        if (copy.version !== remote.version) {
          conflict = remote;
          setStatus('其他设备也有更新，请选择要保留的记录。', true);
        } else schedule();
      } else {
        copy = decoded(remote);
        refreshed();
      }
    } catch (_) {
      if (!copy) {
        try { copy = pending ? {...pending, data:adapter.validate(pending.data)} : null; } catch (_) {}
      }
      if (!copy) copy = {version:0,data:adapter.blank(),dirty:false};
      setStatus('暂未读到云端记录，请在账户中重试。',true);
    }
    return clone(copy.data);
  }
  function schedule() {
    clearTimeout(debounce);
    if (conflict || switching) return;
    setStatus('正在同步…');
    debounce = setTimeout(() => flush().catch(() => {}), 600);
  }
  function save(data) {
    if (switching || !adapter) return;
    if (!member) {
      if (data.exam?.submittedAt!=null && data.exam.startedAt!==lastGuestExam) {
        remember(course,data.exam);
        lastGuestExam=data.exam.startedAt;
      }
      try { localStorage.setItem(adapter.guestKey,JSON.stringify(data)); }
      catch (_) { setStatus('本机空间不足，练习记录未保存。',true); }
      return;
    }
    if (!copy) return;
    const clean = adapter.validate(data);
    if (JSON.stringify(copy.data) === JSON.stringify(clean)) return;
    const completed=clean.exam?.submittedAt!=null &&
      (copy.data.exam?.submittedAt==null || copy.data.exam.startedAt!==clean.exam.startedAt);
    if (completed) remember(course,clean.exam);
    copy.data = clone(clean);
    copy.dirty = true;
    storeCopy();
    schedule();
    if (completed) {
      // Flush immediately on submission, even if the next action is another paper.
      flush().then(()=>sendSheets(course)).catch(()=>retrySheets());
    }
  }
  async function flush() {
    clearTimeout(debounce);
    if (uploading) return uploading;
    if (!copy?.dirty || !member || switching || conflict) return;
    uploading = (async () => {
      try {
        while (copy.dirty && !switching) {
          const data = copy.data;
          const result = await sessionRequest(progressPath(), {version:copy.version,data}, 'PUT');
          if (data.exam?.submittedAt!=null && sheets(course).length) {
            // The server persists this sheet in the same transaction as the save.
            writeSheets(course,sheets(course).filter(s=>s.startedAt!==data.exam.startedAt));
          }
          copy.version = result.version;
          copy.dirty = copy.data !== data;
          storeCopy();
        }
        if (!switching) setStatus('已与云端同步');
      } catch (error) {
        if (error.status === 409) {
          setStatus('另一台设备已更新，请在账户中选择保留哪份记录。',true);
          const remote = await sessionRequest(progressPath());
          // A keepalive request can finish after its tab navigates away.
          if (equal(remote.data,copy.data)) {
            copy.version = remote.version;
            copy.dirty = false;
            refreshed();
            return;
          }
          conflict = remote;
        } else setStatus(error.message,true);
        throw error;
      } finally { uploading = null; }
    })();
    return uploading;
  }
  function equal(a,b) {
    if (Object.is(a,b)) return true;
    if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a)!==Array.isArray(b)) return false;
    const keys = Object.keys(a);
    return keys.length === Object.keys(b).length && keys.every(k => Object.hasOwn(b,k) && equal(a[k],b[k]));
  }
  function replaceFromCloud(remote) {
    const clean = decoded(remote);
    copy = clean;
    refreshed();
    // Applying an expired exam may immediately submit it against this version.
    adapter.apply(clone(clean.data));
  }
  function message(text, error=false) {
    const node = modal.querySelector('[role=status]');
    node.textContent = text;
    node.classList.toggle('study-error', error);
  }
  function counts(data) {
    return '已练 ' + Object.keys(data?.stats || {}).length + ' 题，错题 ' + (data?.wrong?.length || 0) + ' 道，收藏 ' + (data?.stars?.length || 0) + ' 道';
  }
  function panel(mode, notice='') {
    const manage = !!member;
    const registering = mode === 'register';
    const title = manage ? '学习账户' : registering ? '注册学习账户' : '登录精算随身练';
    const button = (action, text, cls='') => '<button type="button" class="'+cls+'" data-member="'+action+'">'+text+'</button>';
    const password = (name, label, auto) => '<label>'+label+'<input name="'+name+'" type="password" minlength="10" maxlength="128" autocomplete="'+auto+'" required></label>';
    const form = (action, content, cta) => '<form data-operation="'+action+'">'+content+'<button class="study-solid" type="submit">'+cta+'</button></form>';
    let html = '<div class="study-title"><h2 id="study-heading">'+title+'</h2><button type="button" data-member="close" aria-label="关闭账户窗口">×</button></div>';
    if (!manage) {
      html += '<p>科目一和科目三共用一个账号，学习记录按科目同步。游客记录仍保存在本机。</p>';
      html += form(mode, '<label>用户名<input required name="username" minlength="3" maxlength="24" autocomplete="username" placeholder="3–24 个汉字、字母、数字或下划线"></label>'+
        password('password','密码（10–128 个字符）',registering?'new-password':'current-password')+
        (registering?password('repeat','再次输入密码','new-password')+'<p>无需邮箱，暂不支持找回密码。请妥善保存密码。登录后，作答、草稿、错题和收藏会保存到云端。</p>':''), registering?'注册并登录':'登录');
      html += button(registering?'login':'register',registering?'已有账号，去登录':'还没有账号？免费注册','study-link');
    } else {
      html += '<p><strong>'+safe(member.username)+'</strong> · <span data-study-status>'+safe(status)+'</span></p>';
      if (course && copy) {
        html += '<div class="study-sync"><b>'+(course==='am'?'科目三 · 精算数学':'科目一 · 概率论与数理统计')+'</b><p>'+counts(copy.data)+'</p>';
        if (conflict) {
          html += '<p>云端记录 · '+counts(conflict.data)+'</p><p>两个设备都有更改。选择后会替换另一份记录，包括未完成的练习。</p>'+button('cloud','使用云端记录')+button('local','保留本页并上传');
        } else {
          html += button('sync','立即同步','study-solid');
          if (!Object.keys(copy.data.stats).length && !copy.data.stars.length && !copy.data.session && !copy.data.exam && read(adapter.guestKey)) {
            html += button('guest','导入本机游客记录');
          }
        }
        html += '</div>';
      } else html += '<p>在各科练习页可以同步进度、错题和收藏。</p>';
      html += '<p>本标签页内两科共用登录状态。请在同步完成后再关闭标签页。科目一密钥只保存在本机。</p>';
      html += button('logout','退出登录')+
        '<details><summary>修改密码</summary>'+form('password', password('currentPassword','当前密码','current-password')+
         password('newPassword','新密码（10–128 个字符）','new-password')+password('repeat','再次输入新密码','new-password'),'改密并退出其他设备')+'</details>'+
        '<details><summary>注销学习账户</summary>'+form('delete','<p>永久删除该账户及两科的云端记录。匿名评论和本机游客记录保留。</p>'+password('currentPassword','输入密码以确认','current-password'),'注销并删除学习记录')+'</details>';
    }
    const subject=course || (document.body.dataset?.course==='am'||location.pathname?.includes('/actuarial/')?'am':'probability');
    html += '<a class="study-reports" href="'+safe(reportURL)+'?subject='+subject+'">我的成绩 · 历次模考与知识点正确率</a>';
    modal.innerHTML = html + '<p role="status" aria-live="polite"></p>';
    if (notice) message(notice);
    if (!modal.open) modal.showModal();
    if (!manage) modal.querySelector('[name=username]').focus();
  }
  let busy = false;
  async function guard(action) {
    if (busy) return;
    busy = true;
    const controls = [...modal.querySelectorAll('button')];
    controls.forEach(b => b.disabled = true);
    try { message('请稍候…'); await action(); }
    catch (err) {
      if (conflict) panel();
      message(err.message,true);
    } finally { busy = false; controls.forEach(b => b.disabled = false); }
  }
  async function finishWrites() {
    await flush();
    if (member) for (const subject of Object.keys(subjects)) await sendSheets(subject);
    if (copy?.dirty) throw new Error('本页仍有未同步记录，请先处理同步冲突。');
  }
  modal.addEventListener('submit',event => {
    event.preventDefault();
    const form = event.target;
    const action = form.dataset.operation;
    const fields = Object.fromEntries(new FormData(form));
    guard(async () => {
      if (fields.repeat !== undefined && fields.repeat !== (fields.newPassword || fields.password)) throw new Error('两次输入的密码不一致。');
      delete fields.repeat;
      if (!member) {
        fields.username = fields.username.trim();
        sessionStorage.setItem('study-check','1');
        sessionStorage.removeItem('study-check');
        const result = await request(action,fields);
        switchSession(result);
      } else if (action === 'password') {
        await finishWrites();
        switchSession(await sessionRequest('password',fields),'密码已修改，其他设备需重新登录。');
      } else if (action === 'delete' && confirm('确认永久注销该账户并删除两科云端记录？此操作无法撤销。')) {
        await sessionRequest('delete',fields);
        clearCopies();
        switchSession(null,'学习账户已注销。');
      } else message('');
    });
  });
  function clearCopies() {
    for (const subject of Object.keys(subjects)) sessionStorage.removeItem(archiveKey(subject));
    sessionStorage.removeItem('actuary-study-daily-goal-v1:'+member.memberId);
    for (const subject of ['am','probability']) sessionStorage.removeItem(prefix+member.memberId+':'+subject);
  }
  modal.addEventListener('cancel',e=>{ if(busy) e.preventDefault(); });
  modal.addEventListener('close',()=>modal.replaceChildren());
  modal.addEventListener('click',e => {
    const action = e.target.closest('[data-member]')?.dataset.member;
    if (!action || busy) return;
    if (action === 'close') {modal.close();return;}
    if (['register','login'].includes(action)) {panel(action);return;}
    guard(async () => {
      if (action === 'logout') {
        try { await finishWrites(); } catch (_) { /* Check both subjects below. */ }
        const unsaved = ['am','probability'].filter(subject => sheets(subject).length || (subject===course ?
          copy?.dirty : read(prefix+member.memberId+':'+subject,true)?.dirty));
        if (unsaved.length) {
          const names = unsaved.map(value=>value==='am'?'科目三':'科目一').join('、');
          if (!confirm(names+'还有未同步的记录。取消后可回到该科目同步。仍然退出并丢弃未同步的更改？')) {panel();return;}
        }
        let warning;
        try { await sessionRequest('logout',{},'POST'); }
        catch (_) { warning = '本页已退出，网络异常，云端会话未确认撤销。'; }
        clearCopies();
        switchSession(null,warning);
        return;
      }
      if (action === 'sync') {
        await finishWrites();
        const remote = await sessionRequest(progressPath());
        if (remote.version !== copy.version) replaceFromCloud(remote);
        else setStatus('已与云端同步');
      } else if (action === 'guest') {
        const data = guest();
        if (!confirm('导入该科游客记录到当前账号？'+counts(data)+'。会同时上传练习草稿，本机游客记录仍保留。')) {panel();return;}
        save(data);
        adapter.apply(clone(data));
        await flush();
      } else if (action === 'cloud' && conflict && confirm('用云端版本替换本页记录？')) {
        replaceFromCloud(await sessionRequest(progressPath()));
      } else if (action === 'local' && conflict && confirm('用本页记录覆盖云端版本？')) {
        copy.version = conflict.version;
        conflict = null;
        await flush();
      }
      panel();
    });
  });
  document.addEventListener('click', e => {
    if (e.target.closest('[data-study-account]') && !busy) panel('login');
  });
  function resume() {
    if (read(authKey,true)?.token !== initialToken) { switching = true; location.reload(); }
  }
  window.addEventListener('pageshow',e => {
    if (!e.persisted) return;
    if (course) { switching=true; location.reload(); }
    else resume();
  });
  document.addEventListener('visibilitychange',() => {
    if (document.hidden) flush().catch(()=>{});
    else resume();
  });
  window.addEventListener('online',()=>flush().catch(()=>{}).finally(retrySheets));
  window.addEventListener('storage', event => {
    if (member || switching || !['am','probability'].includes(course) || !adapter || event.key!==adapter.guestKey || !event.newValue) return;
    // Events can be queued while the tab is hidden. Never restore an older answer sheet.
    if (event.newValue===localStorage.getItem(adapter.guestKey)) adapter.apply(guest(),'storage');
  });
  window.addEventListener('pagehide',()=>flush().catch(()=>{}));
  let lastGuestExam;
  window.StudyAccount = Object.freeze({connect, save, history, guestHistory, importHistory, reviewSet, get status(){return status;}, signedIn:!!member, ownerId:member?.memberId, open:()=>panel('login')});
  setStatus(status);
  retrySheets();
  try {
    const notice = sessionStorage.getItem('study-message');
    if (notice) { sessionStorage.removeItem('study-message'); panel('login',notice); }
  } catch (_) {}
})();
