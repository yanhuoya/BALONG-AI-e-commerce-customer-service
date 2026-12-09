/**
 * 页面 hook（开源实现）：只用 DOM 标准 API，不依赖任何厂商注入件。
 *
 * 这套脚本由宿主通过 CDP 的 `Page.addScriptToEvaluateOnNewDocument` 注入到平台页面，
 * 在页面里暴露一个固定对象 `window.__ltHook`，宿主用 `Runtime.evaluate` 调用它。
 * 页面与宿主之间不建私有 socket、不改页面网络栈、不读 cookie。
 *
 * 平台差异全部收敛到 `PageProfile.selectors`；选择器由外部 JSON/profile 提供，
 * 换平台版本时改配置而不是改协议。
 */
export interface PageSelectors {
  conversationItem: string
  conversationTitle: string
  conversationUnread: string
  messageList: string
  messageItem: string
  messageText: string
  messageSelf: string
  messageOther: string
  messageTime: string
  messageId: string
  input: string
  sendButton: string
  imageInput: string
  headerTitle: string
}

export interface PageProfile {
  id: string
  name: string
  selectors: PageSelectors
}

/** 页面 hook 的固定对象名；改它等于改协议，必须同步升 BCP_HOOK_VERSION。 */
export const PAGE_HOOK_GLOBAL = '__ltHook'

/**
 * 生成可注入的 IIFE 源码。返回的字符串可以：
 * - 交给 `Page.addScriptToEvaluateOnNewDocument({ source })`；
 * - 或直接 `Runtime.evaluate` 注入到已加载页面。
 */
export function buildPageHook(profile: PageProfile): string {
  const serialized = JSON.stringify(profile).replace(/</g, '\\u003c')
  return `(function () {
  var PROFILE = ${serialized};
  var VERSION = 1;
  var POLL_MS = 800;
  var SWEEP_WAIT_MS = 450;
  var CONFIRM_TIMEOUT_MS = 6000;
  var MAX_EVENTS = 400;
  var MAX_MESSAGES_PER_UID = 200;

  var existing = window.${PAGE_HOOK_GLOBAL};
  if (existing && existing.version === VERSION && existing.profileId === PROFILE.id) {
    return;
  }

  var S = PROFILE.selectors || {};
  var state = {
    profileId: PROFILE.id,
    events: [],
    known: {},
    messages: {},
    conversations: [],
    items: {},
    currentUid: '',
    sentLog: [],
    aiEnabled: false,
    seq: 0,
    busy: false,
    lastScanAt: 0,
    errors: [],
  };

  function textOf(node) {
    if (!node) return '';
    var raw = typeof node.textContent === 'string' ? node.textContent : '';
    return raw.replace(/\\s+/g, ' ').trim();
  }

  function attrOf(node, name) {
    if (!node || !node.getAttribute) return '';
    var value = node.getAttribute(name);
    return value ? String(value).trim() : '';
  }

  function dataOf(node, keys) {
    if (!node || !node.dataset) return '';
    for (var i = 0; i < keys.length; i++) {
      var value = node.dataset[keys[i]];
      if (value) return String(value).trim();
    }
    return '';
  }

  function q(selector, root) {
    if (!selector) return null;
    try {
      return (root || document).querySelector(selector);
    } catch (error) {
      record(error);
      return null;
    }
  }

  function qa(selector, root) {
    if (!selector) return [];
    try {
      return Array.prototype.slice.call((root || document).querySelectorAll(selector));
    } catch (error) {
      record(error);
      return [];
    }
  }

  function visible(node) {
    if (!node || !node.isConnected) return false;
    try {
      var style = window.getComputedStyle(node);
      if (!style) return true;
      return style.display !== 'none' && style.visibility !== 'hidden';
    } catch (error) {
      return true;
    }
  }

  function record(error) {
    if (state.errors.length > 20) state.errors.shift();
    state.errors.push(String((error && error.message) || error).slice(0, 200));
  }

  function hash(value) {
    var h = 5381;
    var text = String(value || '');
    for (var i = 0; i < text.length; i++) h = (h * 33) ^ text.charCodeAt(i);
    return (h >>> 0).toString(36);
  }

  function nowMs() {
    return Date.now();
  }

  function pushEvent(name, data) {
    state.events.push({ seq: ++state.seq, name: name, data: data, ts: nowMs() });
    if (state.events.length > MAX_EVENTS) state.events.shift();
  }

  function matchSelf(node) {
    if (S.messageSelf) {
      try {
        if (node.matches && node.matches(S.messageSelf)) return true;
        if (node.closest && node.closest(S.messageSelf)) return true;
      } catch (error) {
        record(error);
      }
    }
    return false;
  }

  function matchOther(node) {
    if (S.messageOther) {
      try {
        if (node.matches && node.matches(S.messageOther)) return true;
        if (node.closest && node.closest(S.messageOther)) return true;
      } catch (error) {
        record(error);
      }
    }
    return false;
  }

  function directionOf(node) {
    var declared = attrOf(node, 'data-from') || attrOf(node, 'data-direction');
    if (declared === 'seller' || declared === 'self') return 'seller';
    if (declared === 'buyer' || declared === 'other') return 'buyer';
    if (declared === 'system') return 'system';
    if (matchSelf(node)) return 'seller';
    if (matchOther(node)) return 'buyer';
    var cls = String(node.className || '').toLowerCase();
    if (/self|mine|right|seller|outgoing|send/.test(cls)) return 'seller';
    if (/other|left|buyer|incoming|receive/.test(cls)) return 'buyer';
    return 'buyer';
  }

  function timeOf(node) {
    var keys = ['ts', 'time', 'timestamp', 'sendTime'];
    for (var i = 0; i < keys.length; i++) {
      var raw = attrOf(node, 'data-' + keys[i].toLowerCase());
      var parsed = Number(raw);
      if (Number.isFinite(parsed) && parsed > 0) return parsed < 100000000000 ? parsed * 1000 : parsed;
    }
    var holder = S.messageTime ? q(S.messageTime, node) : null;
    var label = textOf(holder);
    var clock = label.match(/^(\\d{1,2}):(\\d{2})$/);
    if (clock) {
      var day = new Date();
      day.setHours(Number(clock[1]), Number(clock[2]), 0, 0);
      return day.getTime();
    }
    return nowMs();
  }

  function msgIdOf(node, index, content) {
    var keys = ['msgId', 'messageId', 'msgid', 'id'];
    var declared = dataOf(node, keys);
    if (declared) return declared;
    if (S.messageId) {
      var holder = q(S.messageId, node);
      var fromHolder = dataOf(holder, keys) || textOf(holder);
      if (fromHolder) return fromHolder;
    }
    return 'lt:' + hash(content + '#' + index);
  }

  function readMessages() {
    var list = S.messageList ? q(S.messageList) : document;
    var nodes = qa(S.messageItem, list || document).filter(visible);
    var out = [];
    for (var i = 0; i < nodes.length; i++) {
      var node = nodes[i];
      var holder = S.messageText ? q(S.messageText, node) : node;
      var content = textOf(holder || node).slice(0, 20000);
      if (!content) continue;
      out.push({
        msgId: msgIdOf(node, i, content),
        from: directionOf(node),
        type: 'text',
        content: content,
        ts: timeOf(node),
      });
    }
    return out;
  }

  function remember(uid, messages) {
    var kept = state.messages[uid] || [];
    var known = state.known[uid] || (state.known[uid] = {});
    var fresh = [];
    for (var i = 0; i < messages.length; i++) {
      var message = messages[i];
      if (known[message.msgId]) continue;
      known[message.msgId] = true;
      kept.push(message);
      fresh.push(message);
      if (message.from === 'seller') {
        state.sentLog.push({ uid: uid, message: message });
        if (state.sentLog.length > 200) state.sentLog.shift();
        pushEvent('sent', { uid: uid, message: message });
      } else {
        pushEvent('message', { uid: uid, message: message });
      }
    }
    if (kept.length > MAX_MESSAGES_PER_UID) kept = kept.slice(kept.length - MAX_MESSAGES_PER_UID);
    state.messages[uid] = kept;
    return fresh;
  }

  function uidOf(item, index) {
    var keys = ['uid', 'conversationId', 'conversationid', 'sessionId', 'chatId', 'id'];
    var declared = dataOf(item, keys);
    if (declared) return declared;
    var titleNode = S.conversationTitle ? q(S.conversationTitle, item) : null;
    var title = textOf(titleNode || item);
    return 't:' + hash(title + '#' + index);
  }

  function unreadOf(item) {
    if (!S.conversationUnread) return 0;
    var badge = q(S.conversationUnread, item);
    var raw = textOf(badge).replace(/[^0-9]/g, '');
    var count = Number(raw);
    return Number.isFinite(count) && count > 0 ? count : 0;
  }

  function scanConversations() {
    var items = qa(S.conversationItem).filter(visible);
    var next = [];
    var map = {};
    for (var i = 0; i < items.length; i++) {
      var item = items[i];
      var uid = uidOf(item, i);
      var titleNode = S.conversationTitle ? q(S.conversationTitle, item) : null;
      var row = {
        uid: uid,
        title: textOf(titleNode || item).slice(0, 200),
        unread: unreadOf(item),
        item: item,
      };
      next.push(row);
      map[uid] = item;
    }
    state.conversations = next;
    state.items = map;
    var header = S.headerTitle ? textOf(q(S.headerTitle)) : '';
    if (header) {
      for (var k = 0; k < next.length; k++) {
        if (next[k].title && header.indexOf(next[k].title) >= 0) {
          state.currentUid = next[k].uid;
          break;
        }
      }
    }
    return next;
  }

  function click(node) {
    if (!node) return false;
    try {
      if (typeof node.click === 'function') {
        node.click();
        return true;
      }
      node.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window }));
      return true;
    } catch (error) {
      record(error);
      return false;
    }
  }

  function delay(ms) {
    return new Promise(function (resolve) {
      setTimeout(resolve, ms);
    });
  }

  function openUid(uid) {
    if (!uid || uid === state.currentUid) return Promise.resolve(true);
    var item = state.items[uid] || (scanConversations(), state.items[uid]);
    if (!item) return Promise.resolve(false);
    click(item);
    state.currentUid = uid;
    return delay(SWEEP_WAIT_MS).then(function () {
      return true;
    });
  }

  function scanCurrent() {
    scanConversations();
    if (!state.currentUid && state.conversations.length) state.currentUid = state.conversations[0].uid;
    if (!state.currentUid) return;
    remember(state.currentUid, readMessages());
    state.lastScanAt = nowMs();
  }

  function sweep(options) {
    var max = Math.max(1, Math.min(Number((options && options.max) || 6), 20));
    if (state.busy) return Promise.resolve({ ok: false, reason: 'input_busy', rows: [] });
    state.busy = true;
    scanConversations();
    var origin = state.currentUid;
    var queue = state.conversations.filter(function (row) {
      return row.unread > 0 && row.uid !== state.currentUid;
    }).slice(0, max);
    var rows = [];
    var chain = Promise.resolve();
    queue.forEach(function (row) {
      chain = chain.then(function () {
        return openUid(row.uid).then(function () {
          var fresh = remember(row.uid, readMessages());
          var buyers = fresh.filter(function (message) {
            return message.from === 'buyer';
          });
          if (!buyers.length) return;
          rows.push({
            uid: row.uid,
            messages: buyers,
            username: row.title,
          });
        });
      });
    });
    return chain.then(function () {
      if (origin && origin !== state.currentUid) return openUid(origin);
      return true;
    }).then(function () {
      state.busy = false;
      return { ok: true, rows: rows };
    }).catch(function (error) {
      state.busy = false;
      record(error);
      return { ok: false, reason: 'internal', rows: rows };
    });
  }

  function setValue(field, text) {
    if ('value' in field) {
      var proto = Object.getPrototypeOf(field);
      var desc = proto ? Object.getOwnPropertyDescriptor(proto, 'value') : null;
      if (desc && desc.set) desc.set.call(field, text);
      else field.value = text;
    } else {
      field.textContent = text;
    }
    field.dispatchEvent(new Event('input', { bubbles: true }));
    field.dispatchEvent(new Event('change', { bubbles: true }));
  }

  function pressEnter(field) {
    field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', keyCode: 13, bubbles: true }));
    field.dispatchEvent(new KeyboardEvent('keyup', { key: 'Enter', keyCode: 13, bubbles: true }));
  }

  function waitFor(predicate, timeoutMs) {
    var deadline = nowMs() + Math.max(500, Math.min(timeoutMs || CONFIRM_TIMEOUT_MS, 30000));
    function loop() {
      return Promise.resolve()
        .then(predicate)
        .then(function (hit) {
          if (hit) return true;
          if (nowMs() >= deadline) return false;
          return delay(120).then(loop);
        });
    }
    return loop();
  }

  function lastText(direction) {
    for (var i = state.conversations.length - 1; i >= 0; i--) {
      var uid = state.conversations[i].uid;
      var list = state.messages[uid] || [];
      for (var j = list.length - 1; j >= 0; j--) {
        if (list[j].from === direction) return list[j].content;
      }
    }
    return '';
  }

  function sendText(args) {
    var uid = String(args.uid || '');
    var text = String(args.text || '');
    if (!text.trim()) return Promise.resolve({ ok: false, reason: 'input_not_found', detail: 'empty_text' });
    return openUid(uid).then(function (opened) {
      if (!opened) return { ok: false, reason: 'input_not_found', detail: 'conversation_missing' };
      var field = q(S.input);
      if (!field || !visible(field)) {
        return { ok: false, reason: 'input_not_found', detail: 'input_missing' };
      }
      if (field.__ltBusy) return { ok: false, reason: 'input_busy' };
      field.__ltBusy = true;
      var before = (state.messages[uid] || []).length;
      try {
        setValue(field, text);
        var button = S.sendButton ? q(S.sendButton) : null;
        if (button && !button.disabled) click(button);
        else pressEnter(field);
      } finally {
        setTimeout(function () {
          field.__ltBusy = false;
        }, 1200);
      }
      return waitFor(function () {
        remember(uid, readMessages());
        var list = state.messages[uid] || [];
        if (list.length > before) {
          for (var i = list.length - 1; i >= before; i--) {
            if (list[i].from === 'seller' && list[i].content.indexOf(text.slice(0, 20)) >= 0) return true;
          }
        }
        return lastText('seller') === text;
      }, args.timeoutMs).then(function (confirmed) {
        if (!confirmed) return { ok: false, reason: 'send_unconfirmed' };
        return { ok: true, msgId: 'lt:' + (++state.seq) };
      });
    });
  }

  function toFile(args) {
    if (args.base64) {
      var binary = atob(String(args.base64));
      var bytes = new Uint8Array(binary.length);
      for (var i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
      return new File([bytes], String(args.filename || 'image.png'), { type: 'image/png' });
    }
    if (args.url) {
      return fetch(String(args.url)).then(function (response) {
        return response.blob();
      }).then(function (blob) {
        return new File([blob], String(args.filename || 'image.png'), { type: blob.type || 'image/png' });
      });
    }
    return null;
  }

  function attachFile(field, file) {
    if (!field || !file) return Promise.resolve(false);
    if (typeof DataTransfer === 'undefined') {
      field.dispatchEvent(new Event('change', { bubbles: true }));
      return Promise.resolve(true);
    }
    var transfer = new DataTransfer();
    transfer.items.add(file);
    field.files = transfer.files;
    field.dispatchEvent(new Event('change', { bubbles: true }));
    return Promise.resolve(true);
  }

  function sendImage(args) {
    var uid = String(args.uid || '');
    return openUid(uid).then(function (opened) {
      if (!opened) return { ok: false, reason: 'input_not_found', detail: 'conversation_missing' };
      var field = S.imageInput ? q(S.imageInput) : null;
      if (!field) return { ok: false, reason: 'input_not_found', detail: 'image_input_missing' };
      var before = (state.messages[uid] || []).length;
      return Promise.resolve(toFile(args)).then(function (file) {
        return attachFile(field, file);
      }).then(function (attached) {
        if (!attached) return { ok: false, reason: 'input_not_found', detail: 'image_decode_failed' };
        return waitFor(function () {
          remember(uid, readMessages());
          return (state.messages[uid] || []).length > before;
        }, args.timeoutMs).then(function (confirmed) {
          if (!confirmed) return { ok: false, reason: 'send_unconfirmed' };
          return { ok: true };
        });
      });
    });
  }

  function snapshot() {
    return {
      ready: !!state.currentUid || state.conversations.length > 0,
      currentUid: state.currentUid,
      conversations: state.conversations.map(function (row) {
        return { uid: row.uid, title: row.title, unread: row.unread };
      }),
      aiEnabled: state.aiEnabled,
      errors: state.errors.slice(-5),
    };
  }

  function selfTest() {
    var checks = {
      conversationItem: qa(S.conversationItem).length,
      messageItem: qa(S.messageItem).length,
      input: q(S.input) ? 1 : 0,
      sendButton: S.sendButton && q(S.sendButton) ? 1 : 0,
      imageInput: S.imageInput && q(S.imageInput) ? 1 : 0,
      headerTitle: S.headerTitle && q(S.headerTitle) ? 1 : 0,
    };
    return { ok: true, profileId: PROFILE.id, checks: checks, errors: state.errors.slice(-5) };
  }

  function configure(patch) {
    if (!patch || typeof patch !== 'object') return selfTest();
    if (patch.selectors) {
      for (var key in patch.selectors) {
        if (Object.prototype.hasOwnProperty.call(patch.selectors, key)) {
          S[key] = String(patch.selectors[key] || '');
        }
      }
    }
    return selfTest();
  }

  function history(args) {
    var uid = String((args && args.uid) || '');
    var limit = Math.max(1, Math.min(Number((args && args.limit) || 50), 200));
    if (uid === state.currentUid) remember(uid, readMessages());
    var list = (state.messages[uid] || []).slice(-limit);
    return { ok: true, messages: list };
  }

  function drain() {
    var events = state.events;
    state.events = [];
    return events;
  }

  function sent() {
    var rows = state.sentLog;
    state.sentLog = [];
    return rows;
  }

  var api = {
    version: VERSION,
    profileId: PROFILE.id,
    profileName: PROFILE.name,
    ready: function () {
      return snapshot().ready;
    },
    snapshot: snapshot,
    selfTest: selfTest,
    configure: configure,
    sweep: sweep,
    history: history,
    snapshotMessages: readMessages,
    open: function (args) {
      return openUid(String((args && args.uid) || '')).then(function (opened) {
        return opened ? { ok: true } : { ok: false, reason: 'input_not_found' };
      });
    },
    sendText: sendText,
    sendImage: sendImage,
    sendVideo: sendImage,
    aiEnabled: function (args) {
      state.aiEnabled = !!(args && args.enabled);
      if (document.documentElement) {
        document.documentElement.setAttribute('data-lt-ai', state.aiEnabled ? 'on' : 'off');
      }
      return { ok: true, enabled: state.aiEnabled };
    },
    drain: drain,
    sent: sent,
    stats: function () {
      return {
        conversations: state.conversations.length,
        currentUid: state.currentUid,
        pendingEvents: state.events.length,
        errors: state.errors.slice(-5),
        lastScanAt: state.lastScanAt,
      };
    },
    destroy: function () {
      if (window.${PAGE_HOOK_GLOBAL} === api) delete window.${PAGE_HOOK_GLOBAL};
      return { ok: true };
    },
  };

  window.${PAGE_HOOK_GLOBAL} = api;

  function alive() {
    return window.${PAGE_HOOK_GLOBAL} === api;
  }

  var observer = null;
  var timer = null;

  try {
    observer = new MutationObserver(function () {
      if (!alive() || state.busy) return;
      try {
        scanCurrent();
      } catch (error) {
        record(error);
      }
    });
    observer.observe(document.documentElement || document.body, { childList: true, subtree: true });
    timer = setInterval(function () {
      if (!alive()) {
        clearInterval(timer);
        if (observer) observer.disconnect();
        return;
      }
      if (state.busy) return;
      try {
        scanCurrent();
      } catch (error) {
        record(error);
      }
    }, POLL_MS);
  } catch (error) {
    record(error);
  }

  try {
    scanCurrent();
  } catch (error) {
    record(error);
  }
})();`
}
