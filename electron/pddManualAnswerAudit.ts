import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { BrowserWindow } from 'electron'
import { bundledProjectRoot } from './bundledProjectRoot'
import { isPddPlatformNotice } from './dialogFrame'
import { watchPddManualAnswer } from './pddManualAnswerOrigin'
import { skimPddWatchNotice } from './pddWatchNotice'
import { PlatformInscribeCoordinator } from './platformInscribeCoordinator'
import { AnswerOrigins } from './answerOrigins'
import { dialogNoticeSchema, conversationMessageOrigins } from '../src/shared/contracts/backend'
import { blendDialogNotice, withDialogBirthplace } from '../src/shared/contracts/dialogNotice'

/** A local merchant-page fixture exercises the real hook without opening a shop. */
export async function pddManualAnswerAudit() {
  const win = new BrowserWindow({
    show: false,
    webPreferences: { offscreen: true, sandbox: true, backgroundThrottling: false },
  })
  const page = win.webContents
  const execute = (code: string): Promise<unknown> => page.executeJavaScript(code)
  const coordinator = new PlatformInscribeCoordinator()
  // 发送回执按 msgId 落盘；产物目录跨次复用，沿用旧文件会把上一次的人工判定
  // 当成本次“平台已确认”，所以本用例自己的回执库单独放临时目录。
  const originsDir = mkdtempSync(path.join(tmpdir(), 'pdd-answer-origin-'))
  const sources = new AnswerOrigins(originsDir)
  const serviceHistory = new Set<string>()
  let historyReads = 0
  const adapter = {
    drainEvents: () => execute('window.__pddWeb.drainEvents({ sinceSeq: 0 })'),
    conversationHistory(uid: string) {
      assert.equal(uid, 'buyer')
      historyReads++
      return Promise.resolve({
        ok: true,
        messages: [...serviceHistory].map((msgId) => ({ msgId, from: 'seller' })),
      })
    },
  }
  // Only this test shim reports the production origin. The browser loads a data URL.
  const fixtureSheet = {
    executeJavaScript: execute,
    isDestroyed: () => page.isDestroyed(),
    getURL: () => 'https://mms.pinduoduo.com/chat-merchant/index.html',
  } as typeof page
  watchPddManualAnswer(
    adapter,
    () => fixtureSheet,
    (receipt) =>
      receipt.channel === 'mobile' ||
      coordinator.canAttributeManualReply('fixture-shop', receipt.startedAt),
    ({ uid, msgId, ts, channel }) =>
      sources.recordConfirmedManualReply('fixture-shop', uid, msgId, ts, channel),
  )
  const message = (msgId: string, uid = 'buyer', storeId = 'fixture-shop', ledger = sources) =>
    ledger.attach([
      {
        uid,
        storeId,
        status: 'closed',
        name: '测试会话',
        messages: [{ from: 'seller', content: '测试', ts: Date.now(), msgId }],
      },
    ])[0].messages[0]
  const source = (msgId: string, uid?: string, storeId?: string) =>
    message(msgId, uid, storeId).replySource
  const click = async () => {
    const previous = await execute('window.lastSubmissionCount')
    page.focus()
    for (const type of ['mouseDown', 'mouseUp'] as const)
      page.sendInputEvent({ type, x: 40, y: 92, button: 'left', clickCount: 1 })
    let count = previous
    for (let index = 0; index < 30 && count === previous; index++) {
      await delay(20)
      count = await execute('window.lastSubmissionCount')
    }
    assert.notEqual(count, previous)
    assert.equal(await execute('window.lastInputTrusted'), true)
  }
  const lingerForOrigin = async (id: string) => {
    for (let index = 0; index < 40; index++) {
      await adapter.drainEvents()
      if (source(id) === 'human') return
      await delay(100)
    }
    assert.equal(source(id), 'human', `确认卖家消息 ${id}`)
  }
  try {
    const html = `<!doctype html><html><body>
      <div id="app"><div class="chat-item-box active" data-random="buyer-1">买家</div></div>
      <textarea style="position:fixed;top:40px;left:20px"></textarea>
      <button style="position:fixed;top:80px;left:20px;width:80px;height:24px">发送</button>
      <div class="middlePanel"><ul class="message-list" style="margin-top:105px"></ul></div>
      <script>
        const input = document.querySelector('textarea');
        const conv = {userInfo:{uid:'buyer'},messageList:[]};
        document.querySelector('#app').__vue__ = {$store:{state:{selectingChatUid:'buyer',
          currentUserInfo:conv,chatList:[conv]},getters:{}}};
        window.echo = (id, role, content, status, options = {}) => {
          const row = document.createElement('li');
          row.id = 'middlePanel_list_' + id;
          row.className = 'clearfix onemsg';
          row.innerHTML = '<div class="merchantMessage"><div class="' +
            (role === 'user' ? 'buyer-item' : 'cs-item') +
            '"><p class="msg-content-box"></p></div></div>';
          row.querySelector('p').textContent = content;
          if (options.mobile) {
            const header = document.createElement('div');
            header.innerHTML = '<span aria-hidden="true"></span>来自手机端';
            row.querySelector('p').before(header);
          }
          if (options.robotBadge) {
            const tag = document.createElement('span');
            tag.className = 'robot-text';
            tag.textContent = '机器人';
            row.querySelector('p').before(tag);
          }
          if (options.cardTitle) {
            const title = document.createElement('span');
            title.className = 'good-name';
            title.textContent = '来自手机端';
            row.querySelector('p').before(title);
          }
          if (status) {
            const receipt = document.createElement('span');
            receipt.textContent = status;
            row.querySelector('.merchantMessage').append(receipt);
          }
          document.querySelector('.message-list').append(row);
          conv.messageList.push({msg_id:id,from:{role},content,ts:options.ts ?? Date.now(),is_aut:options.robot,
            type:options.type,template_name:options.template});
        };
        const submit = (event) => {
          window.lastSubmissionCount = (window.lastSubmissionCount || 0) + 1;
          window.lastInputTrusted = event.isTrusted;
          window.submittedText = input.value;
          input.value = '';
        };
        document.querySelector('button').addEventListener('click', submit);
        input.addEventListener('keydown', (event) => {
          if (event.key === 'Enter') {event.preventDefault();submit(event);}
        });
        window.echo('9001', 'user', '买家问题');
      </script></body></html>`
    await win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html))
    await execute(
      readFileSync(
        path.join(
          bundledProjectRoot,
          'vendor/balong-runtime/desk-v1/src/injections/pdd-web-hook.js',
        ),
        'utf8',
      ),
    )
    assert.equal(
      await execute(`(() => {
        const history = window.__pddWeb.reviewHistory("buyer")
        return history.known && history.messages.some(
          row => row.msgId === '9001' && row.from === 'buyer'
        )
      })()`),
      true,
      '已知买家行作为第 1 类处理',
    )
    await adapter.drainEvents()

    await execute('input.value = "人工点击回复"')
    await click()
    await adapter.drainEvents()
    assert.equal(source('9002'), 'unknown', '点击后没有平台回显')
    await execute('window.echo("9002", "mall_cs", window.submittedText)')
    serviceHistory.add('9002')
    await lingerForOrigin('9002')
    assert.equal(source('9002', 'other'), 'unknown', '不同买家')
    assert.equal(source('9002', 'buyer', 'other-shop'), 'unknown', '不同店铺')

    // 离屏窗口偶发收不到按键（整轮验收里窗口失焦时更常见），按次重试并逐次核对提交结果，
    // 提交成功会清空输入框，所以命中即退出，不会重复提交同一段文字。
    await execute('input.value = "人工回车回复"; input.focus()')
    page.focus()
    for (let attempt = 0; attempt < 20; attempt++) {
      page.sendInputEvent({ type: 'keyDown', keyCode: 'Enter' })
      page.sendInputEvent({ type: 'keyUp', keyCode: 'Enter' })
      await delay(30)
      if ((await execute('window.submittedText')) === '人工回车回复') break
    }
    assert.equal(await execute('window.submittedText'), '人工回车回复', '回车应提交当前草稿')
    await execute('window.echo("9003", "mall_cs", window.submittedText)')
    serviceHistory.add('9003')
    await lingerForOrigin('9003')

    await execute('input.value = "脚本点击"; document.querySelector("button").click()')
    await execute('window.echo("9004", "mall_cs", window.submittedText)')
    await coordinator.exclusive('fixture-shop', async () => {
      await execute('input.value = "巴龙模拟点击"')
      await click()
      await execute('window.echo("9005", "mall_cs", window.submittedText, "未读")')
    })
    await execute('input.value = "发送失败"')
    await click()
    await execute('window.echo("ui-9006", "mall_cs", window.submittedText)')
    await execute('input.value = "重复回显"')
    await click()
    await execute('window.echo("9007", "mall_cs", window.submittedText)')
    await execute('window.echo("9008", "mall_cs", window.submittedText)')
    serviceHistory.add('9007')
    serviceHistory.add('9008')
    await execute('input.value = "平台未确认的数字消息"')
    await click()
    await execute('window.echo("9009", "mall_cs", window.submittedText)')
    await delay(1100)
    await adapter.drainEvents()
    for (const id of ['9004', '9005', 'ui-9006', '9007', '9008', '9009'])
      assert.equal(source(id), 'unknown', id)
    assert.equal(historyReads, 3, '仅人工候选发起平台历史核验')

    // The actual chat can include platform notices outside the chat store and a second editor.
    await execute(`
      const notice = document.createElement('li');
      notice.id = 'middlePanel_list_9010';
      notice.innerHTML = '<p class="msg-content-box">机器人未找到对应的回复，点击添加</p>';
      document.querySelector('.message-list').append(notice);
      const extraEditor = document.createElement('textarea');
      extraEditor.value = '右侧备注草稿';
      document.body.append(extraEditor);
      document.querySelector('button').innerHTML = '<span class="btn-icon" aria-hidden="true" style="position:absolute;inset:0"></span>发送';
      input.value = '';
      input.focus();
      window.__pddWeb.reviewHistory('buyer').reason
    `).then((reason) => assert.equal(reason, 'conversation_identity_unconfirmed'))
    await page.insertText('客服手动确认')
    assert.equal(await execute('input.value'), '客服手动确认')
    await click()
    await execute('window.echo("9011", "mall_cs", window.submittedText, "未读")')
    await lingerForOrigin('9011')
    assert.equal(historyReads, 3, '平台已显示未读回执，无需读取历史接口')

    sources.observe({
      type: 'reply:sent',
      storeId: 'fixture-shop',
      uid: 'buyer',
      msgId: '9005',
      ts: Date.now(),
    })
    assert.equal(source('9005'), 'ai')
    assert.equal(source('9001'), 'unknown', '历史消息')
    assert.equal(source('9002'), 'human')

    await execute(`
      window.echo('9021', 'mall_cs', '手机回复一', '已读', {mobile:true});
      window.echo('9022', 'mall_cs', '手机回复二', '未读', {mobile:true});
      window.echo('9023', 'mall_cs', '手机回复三', '已读', {mobile:true});
      window.echo('9024', 'mall_cs', '来自手机端', '已读');
      window.echo('9025', 'mall_cs', '机器人发送', '已读', {mobile:true,robot:true});
      window.echo('9026', 'mall_cs', '机器人徽标', '已读', {mobile:true,robotBadge:true});
      window.echo('9027', 'user', '买家话语', undefined, {mobile:true});
      window.echo('9028', 'mall_cs', '旧手机消息', '已读', {mobile:true,ts:Date.now()-120000});
      window.echo('9029', 'mall_cs', '普通卖家消息', '未读');
      window.echo('9030', 'mall_cs', '商品卡片消息', '已读', {cardTitle:true});
      document.querySelector('.middlePanel').insertAdjacentHTML('afterbegin', '<span>来自手机端</span>');
    `)
    for (const id of ['9021', '9022', '9023']) {
      await lingerForOrigin(id)
      assert.equal(message(id).replyChannel, 'mobile')
      assert.equal(
        message(id, 'buyer', 'fixture-shop', new AnswerOrigins(originsDir)).replyChannel,
        'mobile',
      )
    }
    for (const id of ['9024', '9025', '9026', '9027', '9028', '9029', '9030'])
      assert.equal(source(id), 'unknown', id)
    assert.equal(source('9021', 'other'), 'unknown')
    assert.equal(source('9021', 'buyer', 'other-shop'), 'unknown')
    assert.equal(historyReads, 3, '手机标签不触发额外平台查询')
    sources.observe({
      type: 'reply:sent',
      storeId: 'fixture-shop',
      uid: 'buyer',
      msgId: '9023',
      ts: Date.now(),
    })
    assert.equal(source('9023'), 'unknown', '同一消息的 AI 与人工证据冲突')
    assert.equal(message('9023').replyChannel, undefined)

    await execute(`
      window.echo('9031', 'mall_cs', '平台已暂停本会话接待', undefined, {
        type:31, template:'mall_robot_man_intervention_and_restart', robot:true,
      });
      window.echo('9032', 'mall_cs',
        '您接待过此消费者，为避免插嘴、抢答，机器人已暂停接待，点此【立即恢复接待】',
        undefined, {robot:true});
      window.echo('9033', 'mall_cs', '平台机器人正文', undefined, {template:'mall_robot_fixture'});
      const fixtureState = document.querySelector('#app').__vue__.$store.state;
      fixtureState.todayChatList = [{
        userInfo:{uid:'buyer'}, messageList:[],
        lastMessage:{msg_id:'9031',from:{role:'mall_cs'},content:'摘要缺失模板',is_aut:true,ts:Date.now()},
      }];
      fixtureState.currentUserInfo.lastMessage = fixtureState.todayChatList[0].lastMessage;
      void 0;
    `)
    const records = dialogNoticeSchema.array().parse(
      await execute(
        `((location) => (${skimPddWatchNotice.toString()})(
        "buyer", (${isPddPlatformNotice.toString()})
      ))({origin:"https://mms.pinduoduo.com"})`,
      ),
    )
    assert.deepEqual(
      records.filter((row) => row.origin === 'platform-robot').map((record) => record.msgId),
      ['9025', '9033'],
    )
    assert.deepEqual(
      records.filter((row) => row.origin === 'platform-notice').map((record) => record.msgId),
      ['9031', '9032'],
    )
    assert.equal(records.find((row) => row.msgId === '9031')?.content, '平台已暂停本会话接待')
    const unified = blendDialogNotice(
      [
        { from: 'buyer', msgId: '9001', content: '买家问题', ts: Date.now() },
        message('9002'),
        message('9005'),
      ].map(withDialogBirthplace),
      records,
    )
    assert.deepEqual(
      [...new Set(unified.map((row) => row.origin))].sort(),
      [...conversationMessageOrigins].sort(),
    )
    assert.equal(source('9005'), 'ai', '第 4 类按巴龙回执保留')
    assert.equal(source('9002'), 'human', '第 5 类按人工回执保留')
  } finally {
    coordinator.dispose()
    win.destroy()
    rmSync(originsDir, { recursive: true, force: true })
  }
}
