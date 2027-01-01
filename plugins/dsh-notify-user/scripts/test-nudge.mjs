import assert from 'node:assert/strict';

import {
  createNudgeController, createNudgeMessage, hasProse, nudgeSummary, renderManualNudge, renderNudge,
} from '../src/nudge.ts';

let passed = 0;
let total = 0;
function test(label, fn) {
  total += 1;
  try {
    fn();
    passed += 1;
    console.log(`  ok   ${label}`);
  } catch (error) {
    console.error(`  FAIL ${label}: ${error.message}`);
    throw error;
  }
}

const session = () => ({ header: { id: 'main' } });

function controller(readThreshold, readEnabled = () => true, readSummaryOnly = () => false) {
  const nudge = createNudgeController({ readThreshold, readSummaryOnly, readEnabled });
  return { ...nudge, toolCall: who => nudge.toolCall(who, 'native') };
}

test('满阈值催一条，正文带次数与来源标记', () => {
  const nudge = controller(() => 8);
  const who = session();
  for (let index = 0; index < 8; index += 1) nudge.toolCall(who);
  const notice = nudge.step(who, false);
  assert.ok(notice !== null);
  assert.equal(notice.source.kind, 'notify-user-nudge');
  assert.equal(notice.source.form, 'notice');
  assert.equal(notice.source.summary, '8 tool calls without a notify_user update');
  assert.match(notice.content[0].text, /8 tool calls without a notify_user update/);
  assert.match(notice.content[0].text, /notify_user/);
});

test('只报摘要时只要一行标题', () => {
  const text = renderNudge(3, true);
  assert.match(text, /3 tool calls without a notify_user update/);
  assert.match(text, /one-line title/);
  assert.doesNotMatch(text, /structured, chat-style message/);
});

test('只报摘要的状态机注入同样短的文案', () => {
  const nudge = controller(() => 2, () => true, () => true);
  const who = session();
  for (let index = 0; index < 2; index += 1) nudge.toolCall(who);
  const notice = nudge.step(who, false);
  assert.ok(notice !== null);
  assert.doesNotMatch(notice.content[0].text, /structured, chat-style message/);
});

test('催办不再重复格式说明和不实断言', () => {
  const text = renderNudge(3);
  assert.match(text, /Call notify_user now with a short progress update/);
  assert.doesNotMatch(text, /the user has seen no progress/);
  assert.doesNotMatch(text, /blank line between paragraphs/);
  assert.doesNotMatch(text, /single newline is not a paragraph break/);
  assert.doesNotMatch(text, /start each bullet point with "- "/);
  assert.doesNotMatch(text, /structured, chat-style message/);
});

test('催过就清零，再满阈值才再催', () => {
  const nudge = controller(() => 3);
  const who = session();
  for (let index = 0; index < 3; index += 1) nudge.toolCall(who);
  assert.ok(nudge.step(who, false) !== null);
  for (let index = 0; index < 2; index += 1) nudge.toolCall(who);
  assert.equal(nudge.step(who, false), null);
  nudge.toolCall(who);
  assert.ok(nudge.step(who, false) !== null);
});

test('散文消息总是清零计数', () => {
  const nudge = controller(() => 3);
  const who = session();
  for (let index = 0; index < 3; index += 1) nudge.toolCall(who);
  nudge.prose(who);
  assert.equal(nudge.step(who, false), null);
});

test('新回合清零，插话等中途输入不清零', () => {
  const nudge = controller(() => 3);
  const who = session();
  for (let index = 0; index < 3; index += 1) nudge.toolCall(who);
  assert.equal(nudge.step(who, true), null);
  for (let index = 0; index < 2; index += 1) nudge.toolCall(who);
  assert.equal(nudge.step(who, false), null);
});

test('阈值 0 关闭催办', () => {
  const nudge = controller(() => 0);
  const who = session();
  for (let index = 0; index < 100; index += 1) nudge.toolCall(who);
  assert.equal(nudge.step(who, false), null);
});

test('阈值现读：改小之后下一步就按新值算', () => {
  let threshold = 8;
  const nudge = controller(() => threshold);
  const who = session();
  for (let index = 0; index < 3; index += 1) nudge.toolCall(who);
  assert.equal(nudge.step(who, false), null);
  threshold = 3;
  assert.ok(nudge.step(who, false) !== null);
});

test('每个 agent 各记各的', () => {
  const nudge = controller(() => 2);
  const first = session();
  const second = session();
  nudge.toolCall(first);
  nudge.toolCall(second);
  assert.equal(nudge.step(first, false), null);
  nudge.toolCall(first);
  assert.ok(nudge.step(first, false) !== null);
  assert.equal(nudge.step(second, false), null);
});

test('关掉的会话满阈值也不催', () => {
  const nudge = controller(() => 3, () => false);
  const who = session();
  for (let index = 0; index < 10; index += 1) nudge.toolCall(who);
  assert.equal(nudge.step(who, false), null);
});

test('关掉时计数清零：重新打开从零开始，不会一开就催', () => {
  let enabled = true;
  const nudge = controller(() => 3, () => enabled);
  const who = session();
  for (let index = 0; index < 3; index += 1) nudge.toolCall(who);
  enabled = false;
  assert.equal(nudge.step(who, false), null);
  enabled = true;
  assert.equal(nudge.step(who, false), null, '重新打开时不该立刻催');
  for (let index = 0; index < 2; index += 1) nudge.toolCall(who);
  assert.equal(nudge.step(who, false), null, '重新计数后 2 次还不够');
  nudge.toolCall(who);
  assert.ok(nudge.step(who, false) !== null, '重新计数满 3 次应当催');
});

test('开关按会话各自现读', () => {
  const off = session();
  const on = session();
  const nudge = controller(() => 2, who => who !== off);
  for (let index = 0; index < 2; index += 1) nudge.toolCall(off);
  for (let index = 0; index < 2; index += 1) nudge.toolCall(on);
  assert.equal(nudge.step(off, false), null, '关掉的会话不催');
  assert.ok(nudge.step(on, false) !== null, '开着的会话照常催');
});

test('散文判定只认非空白的 text 块', () => {
  assert.equal(hasProse([{ type: 'text', text: 'hi' }]), true);
  assert.equal(hasProse([{ type: 'reasoning', text: 'thinking' }]), false);
  assert.equal(hasProse([{ type: 'text', text: '   \n\t' }]), false);
  assert.equal(hasProse([{ type: 'tool-call', id: 'c1', name: 'read', arguments: '{}' }]), false);
  assert.equal(hasProse([{ type: 'reasoning', text: 'think' }, { type: 'text', text: 'hi' }]), true);
});

test('文案随次数变，摘要不超过一行', () => {
  assert.match(renderNudge(12), /12 tool calls/);
  assert.equal(nudgeSummary(12), '12 tool calls without a notify_user update');
  assert.ok(nudgeSummary(12).length <= 120);
});

test('手动催办只要求现在汇报', () => {
  assert.match(renderManualNudge(), /The user asked for a progress update/);
  assert.match(renderManualNudge(), /short progress update/);
  assert.match(renderManualNudge(true), /one-line title/);
  assert.doesNotMatch(renderManualNudge(true), /short progress update/);
});

test('自动催办带次数，手动催办带 manual 标记，来源仍是 notice', () => {
  const auto = createNudgeMessage(7, false);
  assert.equal(auto.source.kind, 'notify-user-nudge');
  assert.equal(auto.source.form, 'notice');
  assert.equal(auto.source.count, 7);
  assert.equal(auto.source.manual, undefined);
  assert.equal(auto.source.summary, '7 tool calls without a notify_user update');
  const manual = createNudgeMessage(0, true, true);
  assert.equal(manual.source.kind, 'notify-user-nudge');
  assert.equal(manual.source.form, 'notice');
  assert.equal(manual.source.manual, true);
  assert.equal(manual.source.count, undefined);
  assert.equal(manual.source.summary, 'manual reminder');
  assert.match(manual.content[0].text, /The user asked for a progress update/);
});

console.log(`${passed}/${total} passed`);
